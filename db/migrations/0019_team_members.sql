-- Team members with chosen areas of work.
--
-- Owners and branch admins can do everything in their institute or branch. A team member, or a teacher
-- who was given more to do, gets only the areas that were ticked for them. A team member without
-- a branch works for all branches.

create type staff_area as enum ('enquiries', 'admissions', 'fees', 'teaching', 'salaries');

alter table memberships add column areas staff_area[] not null default '{}';
alter table memberships drop constraint memberships_check;
alter table memberships add constraint memberships_branch_check
  check (case role when 'owner' then branch_id is null when 'team' then true else branch_id is not null end);
alter table memberships add constraint memberships_areas_check
  check (case role when 'team' then cardinality(areas) > 0 when 'teacher' then true else areas = '{}' end);
grant update (areas) on memberships to lms_app;

alter table invitations add column areas staff_area[] not null default '{}';
alter table invitations alter column branch_id drop not null;
alter table invitations add constraint invitations_branch_check check (branch_id is not null or role = 'team');
alter table invitations add constraint invitations_areas_check check ((role = 'team') = (cardinality(areas) > 0));
grant select (areas) on invitations to lms_app;
drop index invitations_one_open_idx;
create unique index invitations_one_open_idx on invitations (institute_id, branch_id, email) nulls not distinct
  where accepted_at is null and revoked_at is null;

-- Who is asking -------------------------------------------------------------------

-- Branches in which the person may do this kind of work.
create function app_private.branches_for(p_area staff_area) returns setof uuid
language sql stable security definer set search_path = public, pg_temp
as $$
  select app_private.managed_branches()
  union
  select b.id from memberships m join branches b on b.institute_id = m.institute_id and (m.branch_id is null or b.id = m.branch_id)
  where m.user_id = app_private.user_id() and m.status = 'active' and p_area = any (m.areas)
$$;

create function app_private.can(p_institute_id uuid, p_branch_id uuid, p_area staff_area) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select app_private.can_manage(p_institute_id, p_branch_id) or exists (
    select 1 from memberships
    where institute_id = p_institute_id and (branch_id is null or branch_id = p_branch_id)
      and user_id = app_private.user_id() and status = 'active' and p_area = any (areas))
$$;

-- Institutes where the person teaches or runs the teaching, and so may see the question bank.
create function app_private.teaching_institutes() returns setof uuid
language sql stable security definer set search_path = public, pg_temp
as $$
  select institute_id from memberships
  where user_id = app_private.user_id() and status = 'active'
    and (role in ('owner', 'branch_admin', 'teacher') or 'teaching' = any (areas))
$$;

-- Team members of the whole institute know all its branches.
create function app_private.team_institutes() returns setof uuid
language sql stable security definer set search_path = public, pg_temp
as $$
  select institute_id from memberships
  where user_id = app_private.user_id() and status = 'active' and role = 'team' and branch_id is null
$$;

-- The people someone needs for their work: students for admissions, students and teachers for teaching,
-- and everyone who is paid for salaries. Branch admins and owners are left out.
create function app_private.known_colleagues() returns setof uuid
language sql stable security definer set search_path = public, pg_temp
as $$
  select id from memberships where role = 'student' and branch_id in (select app_private.branches_for('admissions'))
  union
  select id from memberships where role in ('student', 'teacher') and branch_id in (select app_private.branches_for('teaching'))
  union
  select id from memberships where role in ('teacher', 'team') and branch_id in (select app_private.branches_for('salaries'))
$$;

create function app_private.punch_selfies() returns setof uuid
language sql stable security definer set search_path = public, pg_temp
as $$
  select selfie_id from staff_punches
  where selfie_id is not null and branch_id in (select app_private.branches_for('salaries'))
$$;

revoke execute on all functions in schema public, app_private from public;
grant execute on function
  app_private.branches_for(staff_area), app_private.can(uuid, uuid, staff_area), app_private.teaching_institutes(),
  app_private.team_institutes(), app_private.known_colleagues(), app_private.punch_selfies()
to lms_app;

create or replace function app_private.led_batches() returns setof uuid
language sql stable security definer set search_path = public, pg_temp
as $$
  select id from batches where branch_id in (select app_private.branches_for('teaching'))
  union
  select bm.batch_id from batch_members bm join memberships m on m.id = bm.membership_id
  where bm.is_active and m.user_id = app_private.user_id() and m.status = 'active' and m.role = 'teacher'
$$;

create or replace function app_private.can_pay(p_institute_id uuid, p_branch_id uuid, p_membership_id uuid, p_owner_only boolean)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select app_private.is_owner(p_institute_id)
    or (not p_owner_only and app_private.can(p_institute_id, p_branch_id, 'salaries')
        and not exists (select 1 from memberships where id = p_membership_id and user_id = app_private.user_id()))
$$;

-- People --------------------------------------------------------------------------

alter policy branches_read on branches
  using (app_private.is_owner(institute_id) or app_private.is_branch_member(id)
    or institute_id in (select app_private.team_institutes()));

alter policy memberships_read on memberships
  using (user_id = app_private.user_id() or app_private.is_owner(institute_id) or app_private.is_branch_admin(branch_id)
    or id in (select app_private.known_colleagues()));
alter policy memberships_update on memberships
  using (user_id <> app_private.user_id() and (
    (app_private.is_owner(institute_id) and role <> 'owner')
    or (app_private.is_branch_admin(branch_id) and role in ('teacher', 'student', 'team'))));

create or replace view member_directory with (security_barrier) as
  select m.id, m.institute_id, m.branch_id, m.user_id, m.role, m.status, m.created_at, u.name, u.email, m.areas
  from memberships m
  join auth."user" u on u.id = m.user_id
  where m.user_id = app_private.user_id()
    or app_private.is_owner(m.institute_id)
    or app_private.is_branch_admin(m.branch_id)
    or m.id in (select app_private.known_colleagues());

alter policy invitations_read on invitations
  using (app_private.is_owner(institute_id) or app_private.is_branch_admin(branch_id)
    or (role = 'student' and branch_id in (select app_private.branches_for('admissions'))));
alter policy invitations_insert on invitations
  with check (
    invited_by = app_private.user_id()
    and expires_at <= now() + interval '14 days'
    and (branch_id is null or app_private.is_active_branch(branch_id))
    and (app_private.is_owner(institute_id)
      or (app_private.is_branch_admin(branch_id) and role in ('teacher', 'student', 'team'))
      or (role = 'student' and app_private.can(institute_id, branch_id, 'admissions'))));
alter policy invitations_update on invitations
  using (accepted_at is null
    and (app_private.is_owner(institute_id)
      or (app_private.is_branch_admin(branch_id) and role in ('teacher', 'student', 'team'))
      or (role = 'student' and app_private.can(institute_id, branch_id, 'admissions'))));

create or replace function get_invitation(p_token_hash text)
returns table (institute_name text, branch_name text, role member_role, email text, state text)
language sql stable security definer set search_path = public, pg_temp
as $$
  select i.name, b.name, v.role, v.email,
    case
      when v.accepted_at is not null then 'accepted'
      when v.revoked_at is not null then 'revoked'
      when v.expires_at <= now() then 'expired'
      else 'open'
    end
  from invitations v
  join institutes i on i.id = v.institute_id
  left join branches b on b.id = v.branch_id
  where v.token_hash = p_token_hash
$$;

create or replace function accept_invitation(p_token_hash text) returns text
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_user auth."user";
  v_inv invitations;
  v_member uuid;
begin
  select * into v_user from auth."user" where id = app_private.user_id();
  select * into v_inv from invitations where token_hash = p_token_hash for update;

  if v_inv.id is null or v_inv.accepted_at is not null or v_inv.revoked_at is not null
     or v_inv.expires_at <= now() then
    raise exception 'invitation_not_open';
  end if;
  if v_user.id is null or not v_user.email_verified or lower(v_user.email) <> v_inv.email then
    raise exception 'invitation_wrong_person';
  end if;
  -- An invitation stops working when its sender loses the right to send it,
  -- or when the branch closes.
  if (v_inv.branch_id is not null and not app_private.is_active_branch(v_inv.branch_id)) or not exists (
    select 1 from memberships m
    where m.user_id = v_inv.invited_by and m.institute_id = v_inv.institute_id and m.status = 'active'
      and (m.role = 'owner'
        or (m.role = 'branch_admin' and m.branch_id = v_inv.branch_id and v_inv.role in ('teacher', 'student', 'team'))
        or ('admissions' = any (m.areas) and (m.branch_id is null or m.branch_id = v_inv.branch_id) and v_inv.role = 'student'))
  ) then
    raise exception 'invitation_not_open';
  end if;
  if exists (
    select 1 from memberships
    where institute_id = v_inv.institute_id and user_id = v_user.id and branch_id is not distinct from v_inv.branch_id
  ) then
    raise exception 'already_member';
  end if;

  insert into memberships (institute_id, branch_id, user_id, role, areas)
    values (v_inv.institute_id, v_inv.branch_id, v_user.id, v_inv.role, v_inv.areas)
    returning id into v_member;
  update invitations set accepted_at = now() where id = v_inv.id;

  if v_inv.role = 'student' then
    update admissions set membership_id = v_member, updated_at = now()
      where branch_id = v_inv.branch_id and email = v_inv.email and membership_id is null;
    insert into batch_members (institute_id, branch_id, batch_id, membership_id)
      select distinct a.institute_id, a.branch_id, a.batch_id, v_member
      from admissions a join batches b on b.id = a.batch_id and b.is_active
      where a.membership_id = v_member;
  end if;
  return (select slug from institutes where id = v_inv.institute_id);
end
$$;

-- Teaching ------------------------------------------------------------------------

alter policy batches_read on batches
  using (app_private.can(institute_id, branch_id, 'teaching') or app_private.can(institute_id, branch_id, 'admissions')
    or app_private.can(institute_id, branch_id, 'fees') or app_private.in_batch(id));
alter policy batches_insert on batches
  with check (created_by = app_private.user_id() and app_private.is_active_branch(branch_id) and app_private.is_active_course(course_id)
    and (app_private.can(institute_id, branch_id, 'teaching') or app_private.is_branch_teacher(branch_id)));
alter policy batches_update on batches
  using (app_private.can(institute_id, branch_id, 'teaching') or app_private.teaches_batch(id));
-- Admitting someone who already has a login puts them in a batch at once.
alter policy batch_members_read on batch_members
  using (batch_id in (select app_private.led_batches())
    or branch_id in (select app_private.branches_for('admissions')) or branch_id in (select app_private.branches_for('fees'))
    or membership_id in (select m.id from memberships m where m.user_id = app_private.user_id()));
alter policy batch_members_insert on batch_members
  with check (((app_private.can(institute_id, branch_id, 'teaching') or app_private.can(institute_id, branch_id, 'admissions')) and app_private.can_join_batch(membership_id))
    or (app_private.teaches_batch(batch_id) and app_private.teaches_student(membership_id)));
alter policy batch_members_update on batch_members
  using (app_private.can(institute_id, branch_id, 'teaching') or app_private.can(institute_id, branch_id, 'admissions'));
alter policy batch_notes_insert on batch_notes
  with check ((app_private.can(institute_id, branch_id, 'teaching') or app_private.teaches_batch(batch_id))
    and (topic_id is null or app_private.is_batch_topic(batch_id, topic_id)));
alter policy batch_notes_update on batch_notes
  using (app_private.can(institute_id, branch_id, 'teaching') or app_private.teaches_batch(batch_id));
alter policy topic_progress_insert on topic_progress
  with check ((app_private.can(institute_id, branch_id, 'teaching') or app_private.teaches_batch(batch_id))
    and app_private.is_batch_topic(batch_id, topic_id));
alter policy topic_progress_update on topic_progress
  using (app_private.can(institute_id, branch_id, 'teaching') or app_private.teaches_batch(batch_id));
alter policy certificates_update on certificates using (app_private.can(institute_id, branch_id, 'teaching'));
alter policy questions_read on questions using (institute_id in (select app_private.teaching_institutes()));
alter policy questions_insert on questions
  with check (created_by = app_private.user_id() and institute_id in (select app_private.teaching_institutes())
    and (topic_id is null or app_private.is_subject_topic(subject_id, topic_id)));
alter policy questions_update on questions
  using (institute_id in (select app_private.owned_institutes())
    or (created_by = app_private.user_id() and institute_id in (select app_private.teaching_institutes())));

-- Enquiries and admissions ----------------------------------------------------------

alter policy enquiries_read on enquiries
  using (branch_id in (select app_private.branches_for('enquiries')) or branch_id in (select app_private.branches_for('admissions')));
alter policy enquiries_insert on enquiries
  with check (app_private.can(institute_id, branch_id, 'enquiries') and app_private.is_active_branch(branch_id));
-- Admitting someone closes their enquiry.
alter policy enquiries_update on enquiries
  using (app_private.can(institute_id, branch_id, 'enquiries') or app_private.can(institute_id, branch_id, 'admissions'));
alter policy enquiry_calls_read on enquiry_calls using (branch_id in (select app_private.branches_for('enquiries')));
alter policy enquiry_calls_insert on enquiry_calls
  with check (app_private.can(institute_id, branch_id, 'enquiries') and called_by = app_private.user_id());
create or replace view enquiry_call_log with (security_barrier) as
  select c.id, c.enquiry_id, c.outcome, c.note, c.next_call_on, c.created_at, u.name as caller
  from enquiry_calls c
  join auth."user" u on u.id = c.called_by
  where c.branch_id in (select app_private.branches_for('enquiries'));
alter policy enquiry_forms_read on enquiry_forms using (branch_id in (select app_private.branches_for('enquiries')));
alter policy enquiry_forms_insert on enquiry_forms
  with check (app_private.can(institute_id, branch_id, 'enquiries') and app_private.is_active_branch(branch_id));
alter policy enquiry_forms_update on enquiry_forms using (app_private.can(institute_id, branch_id, 'enquiries'));
alter policy lead_accounts_read on lead_accounts using (branch_id in (select app_private.branches_for('enquiries')));
alter policy lead_events_read on lead_events using (branch_id in (select app_private.branches_for('enquiries')));

alter policy offers_read on offers
  using (case when branch_id is null
    then institute_id in (select institute_id from branches where id in (select app_private.branches_for('enquiries')))
      or institute_id in (select app_private.owned_institutes())
    else branch_id in (select app_private.branches_for('enquiries')) end);
alter policy offers_insert on offers
  with check (case when branch_id is null then app_private.is_owner(institute_id)
    else app_private.can(institute_id, branch_id, 'enquiries') and app_private.is_active_branch(branch_id) end);
alter policy offers_update on offers
  using (case when branch_id is null then app_private.is_owner(institute_id) else app_private.can(institute_id, branch_id, 'enquiries') end);

alter policy admissions_read on admissions
  using (branch_id in (select app_private.branches_for('admissions')) or branch_id in (select app_private.branches_for('fees'))
    or membership_id in (select app_private.own_memberships()));
alter policy admissions_insert on admissions
  with check (app_private.can(institute_id, branch_id, 'admissions') and app_private.is_active_branch(branch_id));
alter policy admissions_update on admissions using (app_private.can(institute_id, branch_id, 'admissions'));

alter policy messages_read on messages
  using (branch_id in (select app_private.managed_branches())
    or (branch_id is null and institute_id in (select app_private.owned_institutes()))
    or (enquiry_id is not null and branch_id in (select app_private.branches_for('enquiries')))
    or (admission_id is not null and branch_id in (select app_private.branches_for('admissions')))
    or (admission_id is not null and branch_id in (select app_private.branches_for('fees'))));

-- Fees ------------------------------------------------------------------------------

alter policy fee_plans_read on fee_plans
  using (branch_id in (select app_private.branches_for('fees')) or admission_id in (select app_private.own_admissions()));
alter policy fee_plans_insert on fee_plans with check (app_private.can(institute_id, branch_id, 'fees'));
alter policy fee_plans_update on fee_plans using (app_private.can(institute_id, branch_id, 'fees'));
alter policy payments_read on payments
  using (branch_id in (select app_private.branches_for('fees')) or admission_id in (select app_private.own_admissions()));
alter policy payments_insert on payments with check (app_private.can(institute_id, branch_id, 'fees'));
alter policy payments_update on payments using (app_private.can(institute_id, branch_id, 'fees'));
alter policy online_payments_read on online_payments
  using (branch_id in (select app_private.branches_for('fees')) or admission_id in (select app_private.own_admissions())
    or (purpose = 'subscription' and (institute_id in (select app_private.owned_institutes()) or (select app_private.is_inveon()))));
alter policy payment_settings_read on payment_settings
  using (institute_id in (select b.institute_id from branches b where b.id in (select app_private.branches_for('fees')))
    or institute_id in (select app_private.owned_institutes()));

-- Staff times and salaries -------------------------------------------------------------

alter policy selfies_read on selfies
  using (branch_id in (select app_private.managed_branches()) or membership_id in (select app_private.own_memberships())
    or id in (select app_private.led_selfies()) or id in (select app_private.punch_selfies()));
alter policy staff_punches_read on staff_punches
  using (branch_id in (select app_private.branches_for('salaries')) or membership_id in (select app_private.own_memberships()));
alter policy staff_punches_insert_managed on staff_punches
  with check (method = 'manual' and app_private.can(institute_id, branch_id, 'salaries')
    and membership_id not in (select app_private.own_memberships()));
alter policy staff_punches_update on staff_punches
  using (app_private.can(institute_id, branch_id, 'salaries') and membership_id not in (select app_private.own_memberships()));

alter policy staff_pay_read on staff_pay
  using (institute_id in (select app_private.owned_institutes())
    or (not owner_only and branch_id in (select app_private.branches_for('salaries'))));
alter policy salaries_read on salaries
  using (institute_id in (select app_private.owned_institutes())
    or (not owner_only and branch_id in (select app_private.branches_for('salaries')))
    or (status <> 'draft' and membership_id in (select app_private.own_memberships())));

-- Functions and views that only need another check ---------------------------------------

do $$
declare
  v record;
  v_old text;
begin
  for v in select * from (values
    ('write_punch', 'role in (''teacher'', ''branch_admin'')', 'role in (''teacher'', ''branch_admin'', ''team'')'),
    ('issue_certificates', 'app_private.can_manage(v_batch.institute_id, v_batch.branch_id)', 'app_private.can(v_batch.institute_id, v_batch.branch_id, ''teaching'')'),
    ('queue_invitation', 'app_private.can_manage(a.institute_id, a.branch_id)', 'app_private.can(a.institute_id, a.branch_id, ''admissions'')'),
    ('send_offer', 'app_private.managed_branches()', 'app_private.branches_for(''enquiries'')'),
    ('sort_lead', 'app_private.managed_branches()', 'app_private.branches_for(''enquiries'')'),
    ('sort_online_payment', 'app_private.managed_branches()', 'app_private.branches_for(''fees'')'),
    ('start_fee_payment', 'app_private.can_manage(a.institute_id, a.branch_id)', 'app_private.can(a.institute_id, a.branch_id, ''fees'')')
  ) as x (name, old, new) loop
    select pg_get_functiondef(p.oid) into strict v_old from pg_proc p where p.pronamespace in ('public'::regnamespace, 'app_private'::regnamespace) and p.proname = v.name;
    if position(v.old in v_old) = 0 then
      raise exception '% does not contain the check to replace', v.name;
    end if;
    execute replace(v_old, v.old, v.new);
  end loop;
end
$$;

create or replace view salary_costs with (security_barrier) as
  select s.id as salary_id, s.institute_id, s.name, s.month, s.status, s.branch_id as paid_by_branch_id,
         (x.item ->> 'branch_id')::uuid as branch_id, x.item ->> 'branch' as branch,
         (x.item ->> 'percent')::numeric as percent, (x.item ->> 'amount')::bigint as amount_paise
  from salaries s cross join lateral jsonb_array_elements(s.shares) as x (item)
  where s.status = 'paid' and (
    s.institute_id in (select app_private.owned_institutes())
    or (not s.owner_only and (x.item ->> 'branch_id')::uuid in (select app_private.branches_for('salaries')))
  );

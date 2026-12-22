-- Enquiries, follow-up calls and admission.
--
-- Owners and branch admins work with these records. A visitor without an account can
-- only read the name of a form and send one enquiry through it, by way of the two
-- functions at the end. An admission is a student's place on a course. It exists before
-- the student has a login, so that fees can be recorded on the first day.

create type enquiry_source as enum ('walk_in', 'phone', 'online_form', 'qr_code', 'referral', 'other');
create type enquiry_status as enum ('open', 'admitted', 'lost');
create type call_outcome as enum ('interested', 'call_later', 'no_answer', 'not_interested');

-- One link and QR code. Without a course, the visitor chooses one.
create table enquiry_forms (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  branch_id uuid not null,
  course_id uuid,
  name text not null check (length(btrim(name)) between 2 and 120),
  code text not null unique check (code ~ '^[a-z2-9]{8,20}$'),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (institute_id, branch_id, id),
  foreign key (institute_id, branch_id) references branches (institute_id, id),
  foreign key (institute_id, course_id) references courses (institute_id, id)
);
create index enquiry_forms_branch_idx on enquiry_forms (branch_id);

create table enquiries (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  branch_id uuid not null,
  course_id uuid,
  form_id uuid,
  name text not null check (length(btrim(name)) between 2 and 120),
  phone text not null check (length(phone) between 7 and 20),
  -- The last ten digits, so that +91 98765 43210 and 09876543210 are the same person.
  phone_key text generated always as (right(regexp_replace(phone, '\D', '', 'g'), 10)) stored,
  email text check (email = lower(btrim(email)) and email like '%_@_%' and length(email) <= 254),
  message text check (length(message) <= 1000),
  source enquiry_source not null,
  status enquiry_status not null default 'open',
  next_call_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (institute_id, branch_id, id),
  foreign key (institute_id, branch_id) references branches (institute_id, id),
  foreign key (institute_id, course_id) references courses (institute_id, id),
  foreign key (institute_id, branch_id, form_id) references enquiry_forms (institute_id, branch_id, id)
);
create index enquiries_branch_idx on enquiries (branch_id, status, next_call_on);
create index enquiries_phone_idx on enquiries (institute_id, phone_key);
create index enquiries_form_idx on enquiries (form_id, created_at);

create table enquiry_calls (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  branch_id uuid not null,
  enquiry_id uuid not null,
  outcome call_outcome not null,
  note text check (length(note) <= 1000),
  next_call_on date,
  called_by text not null references auth."user" (id),
  created_at timestamptz not null default now(),
  foreign key (institute_id, branch_id, enquiry_id) references enquiries (institute_id, branch_id, id)
);
create index enquiry_calls_enquiry_idx on enquiry_calls (enquiry_id);

-- Proves that an admission's first batch is for the same course.
alter table batches add unique (institute_id, branch_id, course_id, id);

create table admissions (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  branch_id uuid not null,
  course_id uuid not null,
  batch_id uuid,
  enquiry_id uuid unique,
  -- Empty until the student has a login.
  membership_id uuid,
  admission_no text not null,
  number integer not null,
  name text not null check (length(btrim(name)) between 2 and 120),
  phone text not null check (length(phone) between 7 and 20),
  email text check (email = lower(btrim(email)) and email like '%_@_%' and length(email) <= 254),
  guardian_name text check (length(guardian_name) <= 120),
  guardian_phone text check (length(guardian_phone) between 7 and 20),
  admitted_on date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (branch_id, number),
  unique (institute_id, branch_id, id),
  foreign key (institute_id, branch_id) references branches (institute_id, id),
  foreign key (institute_id, course_id) references courses (institute_id, id),
  constraint admissions_batch_fkey foreign key (institute_id, branch_id, course_id, batch_id)
    references batches (institute_id, branch_id, course_id, id),
  foreign key (institute_id, branch_id, enquiry_id) references enquiries (institute_id, branch_id, id),
  foreign key (branch_id, membership_id) references memberships (branch_id, id)
);
create index admissions_membership_idx on admissions (membership_id);
create index admissions_email_idx on admissions (branch_id, email);

-- Gives each branch its own running numbers, such as PUNE-0001.
create function app_private.number_admission() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_code text;
begin
  -- The lock makes two admissions at the same moment take turns.
  select code into v_code from branches where id = new.branch_id for no key update;
  select coalesce(max(number), 0) + 1 into new.number from admissions where branch_id = new.branch_id;
  new.admission_no := v_code || '-' || lpad(new.number::text, greatest(4, length(new.number::text)), '0');
  return new;
end
$$;
create trigger admissions_number before insert on admissions
  for each row execute function app_private.number_admission();

-- Who may see and change what ------------------------------------------------

create function app_private.managed_branches() returns setof uuid
language sql stable security definer set search_path = public, pg_temp
as $$
  select id from branches where institute_id in (select app_private.owned_institutes())
  union
  select app_private.administered_branches()
$$;

create function app_private.own_memberships() returns setof uuid
language sql stable security definer set search_path = public, pg_temp
as $$ select id from memberships where user_id = app_private.user_id() and status = 'active' $$;

alter table enquiry_forms enable row level security;
alter table enquiries enable row level security;
alter table enquiry_calls enable row level security;
alter table admissions enable row level security;

create policy enquiry_forms_read on enquiry_forms for select to lms_app
  using (branch_id in (select app_private.managed_branches()));
create policy enquiry_forms_insert on enquiry_forms for insert to lms_app
  with check (app_private.can_manage(institute_id, branch_id) and app_private.is_active_branch(branch_id));
create policy enquiry_forms_update on enquiry_forms for update to lms_app
  using (app_private.can_manage(institute_id, branch_id));

create policy enquiries_read on enquiries for select to lms_app
  using (branch_id in (select app_private.managed_branches()));
create policy enquiries_insert on enquiries for insert to lms_app
  with check (app_private.can_manage(institute_id, branch_id) and app_private.is_active_branch(branch_id));
create policy enquiries_update on enquiries for update to lms_app
  using (app_private.can_manage(institute_id, branch_id));

create policy enquiry_calls_read on enquiry_calls for select to lms_app
  using (branch_id in (select app_private.managed_branches()));
create policy enquiry_calls_insert on enquiry_calls for insert to lms_app
  with check (app_private.can_manage(institute_id, branch_id) and called_by = app_private.user_id());

create policy admissions_read on admissions for select to lms_app
  using (
    branch_id in (select app_private.managed_branches())
    or membership_id in (select app_private.own_memberships())
  );
create policy admissions_insert on admissions for insert to lms_app
  with check (app_private.can_manage(institute_id, branch_id) and app_private.is_active_branch(branch_id));
create policy admissions_update on admissions for update to lms_app
  using (app_private.can_manage(institute_id, branch_id));

grant select, insert on enquiry_forms, enquiries, enquiry_calls, admissions to lms_app;
grant update (name, is_active, updated_at) on enquiry_forms to lms_app;
grant update (name, phone, email, course_id, message, status, next_call_on, updated_at) on enquiries to lms_app;
grant update (name, phone, email, guardian_name, guardian_phone, membership_id, updated_at) on admissions to lms_app;

-- Names of the staff who made each call.
create view enquiry_call_log with (security_barrier) as
  select c.id, c.enquiry_id, c.outcome, c.note, c.next_call_on, c.created_at, u.name as caller
  from enquiry_calls c
  join auth."user" u on u.id = c.called_by
  where c.branch_id in (select app_private.managed_branches());
grant select on enquiry_call_log to lms_app;

-- Change record ---------------------------------------------------------------

-- The name of what was changed, as it was at that moment.
alter table audit_log add column subject text;

-- A table's trigger now names its own kind of record: record_change('enquiry'). A record
-- without a name of its own also gives its parent: ('enquiry_call', 'enquiries', 'enquiry_id').
create or replace function app_private.record_change() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_new jsonb := to_jsonb(new) - array['token_hash', 'updated_at'];
  v_old jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) - array['token_hash', 'updated_at'] end;
  v_changes jsonb;
  v_subject text;
begin
  if tg_op = 'INSERT' then
    v_changes := v_new;
  else
    select jsonb_object_agg(n.key, jsonb_build_object('from', v_old -> n.key, 'to', n.value))
      into v_changes
      from jsonb_each(v_new) n
      where n.value is distinct from v_old -> n.key;
    if v_changes is null then
      return null;
    end if;
  end if;

  if tg_nargs = 3 then
    execute format('select name from public.%I where id = $1', tg_argv[1])
      into v_subject using (v_new ->> tg_argv[2])::uuid;
  elsif tg_nargs = 1 then
    v_subject := v_new ->> 'name';
  end if;

  insert into audit_log (institute_id, branch_id, actor_user_id, action, entity_type, entity_id, changes, subject)
  values (
    case tg_table_name when 'institutes' then new.id else (v_new ->> 'institute_id')::uuid end,
    case tg_table_name when 'branches' then new.id else (v_new ->> 'branch_id')::uuid end,
    app_private.user_id(),
    case tg_op when 'INSERT' then 'created' else 'updated' end,
    case when tg_nargs > 0 then tg_argv[0] else
      case tg_table_name
        when 'institutes' then 'institute' when 'branches' then 'branch'
        when 'memberships' then 'member' when 'invitations' then 'invitation'
        when 'courses' then 'course' when 'subjects' then 'subject'
        when 'course_subjects' then 'course_subject' when 'chapters' then 'chapter'
        when 'topics' then 'topic' when 'batches' then 'batch'
        when 'batch_members' then 'batch_member' when 'topic_progress' then 'topic_progress'
        when 'batch_notes' then 'batch_note' end
    end,
    new.id,
    v_changes,
    v_subject
  );
  return null;
end
$$;

create trigger enquiry_forms_audit after insert or update on enquiry_forms
  for each row execute function app_private.record_change('enquiry_form');
create trigger enquiries_audit after insert or update on enquiries
  for each row execute function app_private.record_change('enquiry');
create trigger enquiry_calls_audit after insert on enquiry_calls
  for each row execute function app_private.record_change('enquiry_call', 'enquiries', 'enquiry_id');
create trigger admissions_audit after insert or update on admissions
  for each row execute function app_private.record_change('admission');

create or replace view audit_entries with (security_barrier) as
  select a.id, a.institute_id, a.branch_id, a.action, a.entity_type, a.entity_id, a.changes, a.created_at,
         u.name as actor_name,
         -- The person or thing the change was made to.
         coalesce(a.subject, mu.name, v.email, b.name, co.name, su.name, csu.name, ch.name, t.name, ba.name,
                  bmu.name, tpt.name, bn.title) as subject,
         -- The batch, course or subject it belongs to.
         coalesce(csc.name, chs.name, ts.name, bmb.name, tpb.name, bnb.name) as context
  from audit_log a
  left join auth."user" u on u.id = a.actor_user_id
  left join memberships m on a.entity_type = 'member' and m.id = a.entity_id
  left join auth."user" mu on mu.id = m.user_id
  left join invitations v on a.entity_type = 'invitation' and v.id = a.entity_id
  left join branches b on a.entity_type = 'branch' and b.id = a.entity_id
  left join courses co on a.entity_type = 'course' and co.id = a.entity_id
  left join subjects su on a.entity_type = 'subject' and su.id = a.entity_id
  left join course_subjects cs on a.entity_type = 'course_subject' and cs.id = a.entity_id
  left join subjects csu on csu.id = cs.subject_id
  left join courses csc on csc.id = cs.course_id
  left join chapters ch on a.entity_type = 'chapter' and ch.id = a.entity_id
  left join subjects chs on chs.id = ch.subject_id
  left join topics t on a.entity_type = 'topic' and t.id = a.entity_id
  left join subjects ts on ts.id = t.subject_id
  left join batches ba on a.entity_type = 'batch' and ba.id = a.entity_id
  left join batch_members bm on a.entity_type = 'batch_member' and bm.id = a.entity_id
  left join memberships bmm on bmm.id = bm.membership_id
  left join auth."user" bmu on bmu.id = bmm.user_id
  left join batches bmb on bmb.id = bm.batch_id
  left join topic_progress tp on a.entity_type = 'topic_progress' and tp.id = a.entity_id
  left join topics tpt on tpt.id = tp.topic_id
  left join batches tpb on tpb.id = tp.batch_id
  left join batch_notes bn on a.entity_type = 'batch_note' and bn.id = a.entity_id
  left join batches bnb on bnb.id = bn.batch_id
  where a.institute_id in (select app_private.owned_institutes())
    or a.branch_id in (select app_private.administered_branches());

-- Joining after admission -------------------------------------------------------

-- Same as before, and now also connects the new student to their admissions.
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
  if not app_private.is_active_branch(v_inv.branch_id) or not exists (
    select 1 from memberships m
    where m.user_id = v_inv.invited_by and m.institute_id = v_inv.institute_id and m.status = 'active'
      and (m.role = 'owner'
        or (m.role = 'branch_admin' and m.branch_id = v_inv.branch_id and v_inv.role in ('teacher', 'student')))
  ) then
    raise exception 'invitation_not_open';
  end if;
  if exists (
    select 1 from memberships
    where institute_id = v_inv.institute_id and user_id = v_user.id and branch_id = v_inv.branch_id
  ) then
    raise exception 'already_member';
  end if;

  insert into memberships (institute_id, branch_id, user_id, role)
    values (v_inv.institute_id, v_inv.branch_id, v_user.id, v_inv.role)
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

-- The public form ---------------------------------------------------------------

-- What a visitor sees. Nothing is returned once the form, branch or course is closed.
create function get_enquiry_form(p_code text)
returns table (institute_name text, brand_color text, branch_name text, address text, phone text,
               course_name text, courses jsonb)
language sql stable security definer set search_path = public, pg_temp
as $$
  select i.name, i.brand_color, b.name, b.address, b.phone, c.name,
    case when f.course_id is null then coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name) order by o.name)
      from courses o where o.institute_id = f.institute_id and o.is_active
    ), '[]') else '[]' end
  from enquiry_forms f
  join institutes i on i.id = f.institute_id
  join branches b on b.id = f.branch_id
  left join courses c on c.id = f.course_id
  where f.code = p_code and f.is_active and b.is_active and (f.course_id is null or c.is_active)
$$;

create function submit_enquiry(
  p_code text, p_name text, p_phone text, p_email text, p_course_id uuid, p_message text, p_from_qr boolean
) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_form enquiry_forms;
  v_today date;
begin
  select f.* into v_form from enquiry_forms f
    join branches b on b.id = f.branch_id and b.is_active
    left join courses c on c.id = f.course_id
    where f.code = p_code and f.is_active and (f.course_id is null or c.is_active);
  if v_form.id is null then
    raise exception 'form_not_open';
  end if;
  -- Stops a script from filling the list.
  if (select count(*) from enquiries where form_id = v_form.id and created_at > now() - interval '1 hour') >= 300 then
    raise exception 'form_too_busy';
  end if;
  if v_form.course_id is null and p_course_id is not null and not exists (
    select 1 from courses where id = p_course_id and institute_id = v_form.institute_id and is_active
  ) then
    raise exception 'course_not_open';
  end if;
  -- Sending the same form twice in a day is one enquiry.
  if exists (
    select 1 from enquiries
    where form_id = v_form.id and created_at > now() - interval '1 day' and status = 'open'
      and lower(btrim(name)) = lower(btrim(p_name))
      and phone_key = right(regexp_replace(p_phone, '\D', '', 'g'), 10)
  ) then
    return;
  end if;
  select (now() at time zone timezone)::date into v_today from institutes where id = v_form.institute_id;
  insert into enquiries (institute_id, branch_id, course_id, form_id, name, phone, email, message, source, next_call_on)
  values (v_form.institute_id, v_form.branch_id, coalesce(v_form.course_id, p_course_id), v_form.id,
          btrim(p_name), p_phone, p_email, p_message,
          case when p_from_qr then 'qr_code' else 'online_form' end::enquiry_source, v_today);
end
$$;

revoke execute on all functions in schema public, app_private from public;
grant execute on function
  app_private.managed_branches(), app_private.own_memberships(),
  get_enquiry_form(text), submit_enquiry(text, text, text, text, uuid, text, boolean)
  to lms_app;

-- Salaries of teachers and branch admins.
--
-- A person has a monthly salary, which one branch can pay alone or several branches can share.
-- Each month the salaries are prepared as drafts, where money can be added or taken away. A salary
-- that is paid gets a slip with a number. Like a receipt, a slip never changes. It can only be cancelled.

create type salary_status as enum ('draft', 'paid', 'cancelled');

create table staff_pay (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  -- The branch that pays and prints the slip.
  branch_id uuid not null,
  membership_id uuid not null unique,
  user_id text not null references auth."user" (id),
  name text not null,
  -- Only the owner sees and changes the pay of a branch admin.
  owner_only boolean not null,
  -- Zero means that no salary is prepared any more.
  monthly_paise bigint not null check (monthly_paise between 0 and 100000000000),
  -- [{"branch_id": "…", "percent": 60}], adding up to 100.
  shares jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (institute_id, user_id),
  foreign key (institute_id, branch_id) references branches (institute_id, id),
  foreign key (branch_id, membership_id) references memberships (branch_id, id)
);

create table salaries (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  branch_id uuid not null,
  membership_id uuid not null,
  month date not null check (extract(day from month) = 1),
  name text not null,
  role member_role not null,
  owner_only boolean not null,
  monthly_paise bigint not null,
  -- What is added or taken away: [{"label": "Extra classes", "amount": 200000}], less than zero for a deduction.
  lines jsonb not null default '[]',
  net_paise bigint not null check (net_paise >= 0),
  -- [{"branch_id": "…", "branch": "Pune", "percent": 60, "amount": 1500000}], adding up to net_paise.
  shares jsonb not null,
  status salary_status not null default 'draft',
  number integer,
  slip_no text,
  paid_on date,
  method payment_method,
  reference text check (length(reference) <= 100),
  paid_by_name text,
  cancel_reason text check (length(btrim(cancel_reason)) between 2 and 200),
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (branch_id, number),
  check ((status = 'draft') = (number is null)),
  check ((status = 'draft') = (paid_on is null)),
  check ((status = 'cancelled') = (cancelled_at is not null)),
  foreign key (institute_id, branch_id) references branches (institute_id, id),
  foreign key (branch_id, membership_id) references memberships (branch_id, id)
);
-- One salary for a person and month, unless an earlier one was cancelled.
create unique index salaries_month_key on salaries (membership_id, month) where status <> 'cancelled';
create index salaries_branch_idx on salaries (branch_id, month);
create index salaries_institute_idx on salaries (institute_id, month);

-- Rules -------------------------------------------------------------------------

-- An owner pays everyone. A branch admin pays the teachers of the branch, and never themselves.
create function app_private.can_pay(p_institute_id uuid, p_branch_id uuid, p_membership_id uuid, p_owner_only boolean)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select app_private.is_owner(p_institute_id)
    or (not p_owner_only and app_private.is_branch_admin(p_branch_id)
        and not exists (select 1 from memberships where id = p_membership_id and user_id = app_private.user_id()))
$$;

-- Divides an amount by the percentages. The first branch takes the paise that are left over.
create function app_private.divide_salary(p_net bigint, p_shares jsonb) returns jsonb
language sql stable security definer set search_path = public, pg_temp
as $$
  with parts as (
    select s.place, (s.item ->> 'branch_id')::uuid as branch_id, (s.item ->> 'percent')::numeric as percent,
           floor(p_net * (s.item ->> 'percent')::numeric / 100)::bigint as amount
    from jsonb_array_elements(p_shares) with ordinality as s (item, place)
  )
  select jsonb_agg(jsonb_build_object(
           'branch_id', p.branch_id, 'branch', b.name, 'percent', p.percent,
           'amount', p.amount + case when p.place = 1 then p_net - (select sum(amount) from parts) else 0 end
         ) order by p.place)
  from parts p join branches b on b.id = p.branch_id
$$;

create function set_staff_pay(p_membership_id uuid, p_monthly_paise bigint, p_shares jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_member memberships;
  v_old staff_pay;
  v_owner boolean;
begin
  select * into v_member from memberships where id = p_membership_id and role in ('teacher', 'branch_admin') for no key update;
  if v_member.id is null
     or not app_private.can_pay(v_member.institute_id, v_member.branch_id, v_member.id, v_member.role <> 'teacher') then
    raise insufficient_privilege;
  end if;
  v_owner := app_private.is_owner(v_member.institute_id);
  select * into v_old from staff_pay where institute_id = v_member.institute_id and user_id = v_member.user_id;
  if v_old.membership_id <> v_member.id then
    raise exception 'paid_elsewhere';
  end if;
  if jsonb_typeof(p_shares) <> 'array' or jsonb_array_length(p_shares) not between 1 and 20
     or (select sum((s ->> 'percent')::numeric) <> 100
           or bool_or((s ->> 'percent')::numeric <= 0 or scale((s ->> 'percent')::numeric) > 2)
           or count(distinct s ->> 'branch_id') <> count(*)
         from jsonb_array_elements(p_shares) s) then
    raise exception 'shares_wrong';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_shares) s
    where not exists (select 1 from branches b where b.id = (s ->> 'branch_id')::uuid and b.institute_id = v_member.institute_id)
  ) then
    raise exception 'shares_wrong';
  end if;
  -- Only the owner can make another branch pay, or change such an arrangement.
  if not v_owner and exists (
    select 1 from jsonb_array_elements(p_shares || coalesce(v_old.shares, '[]')) s
    where (s ->> 'branch_id')::uuid <> v_member.branch_id
  ) then
    raise exception 'owner_shares';
  end if;
  insert into staff_pay (institute_id, branch_id, membership_id, user_id, name, owner_only, monthly_paise, shares)
    values (v_member.institute_id, v_member.branch_id, v_member.id, v_member.user_id,
            app_private.member_name(v_member.id), v_member.role <> 'teacher', p_monthly_paise, p_shares)
  on conflict (membership_id) do update set
    name = excluded.name, monthly_paise = excluded.monthly_paise, shares = excluded.shares, updated_at = now();
end
$$;

-- Writes the drafts of a month for everyone the asking person may pay, and leaves existing ones alone.
create function prepare_salaries(p_institute_id uuid, p_month date) returns integer
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_count integer;
begin
  if p_month > app_private.local_now(p_institute_id)::date then
    raise exception 'month_in_future';
  end if;
  insert into salaries (institute_id, branch_id, membership_id, month, name, role, owner_only, monthly_paise, net_paise, shares)
    select p.institute_id, p.branch_id, p.membership_id, date_trunc('month', p_month)::date, app_private.member_name(m.id), m.role,
           p.owner_only, p.monthly_paise, p.monthly_paise, app_private.divide_salary(p.monthly_paise, p.shares)
    from staff_pay p join memberships m on m.id = p.membership_id
    where p.institute_id = p_institute_id and p.monthly_paise > 0
      and app_private.can_pay(p.institute_id, p.branch_id, p.membership_id, p.owner_only)
    on conflict (membership_id, month) where status <> 'cancelled' do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end
$$;

-- The draft, locked, for someone who may pay it.
create function app_private.open_salary(p_salary_id uuid, p_status salary_status) returns salaries
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_salary salaries;
begin
  select * into v_salary from salaries where id = p_salary_id for update;
  if v_salary.id is null
     or not app_private.can_pay(v_salary.institute_id, v_salary.branch_id, v_salary.membership_id, v_salary.owner_only) then
    raise insufficient_privilege;
  end if;
  if v_salary.status <> p_status then
    raise exception 'salary_changed';
  end if;
  return v_salary;
end
$$;

create function change_salary(p_salary_id uuid, p_lines jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_salary salaries := app_private.open_salary(p_salary_id, 'draft');
  v_net bigint;
begin
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 12 or exists (
    select 1 from jsonb_array_elements(p_lines) l
    where length(btrim(l ->> 'label')) not between 2 and 80 or coalesce((l ->> 'amount')::bigint, 0) = 0
  ) then
    raise exception 'lines_wrong';
  end if;
  v_net := v_salary.monthly_paise + coalesce((select sum((l ->> 'amount')::bigint) from jsonb_array_elements(p_lines) l), 0);
  if v_net < 0 then
    raise exception 'less_than_zero';
  end if;
  update salaries set lines = p_lines, net_paise = v_net, shares = app_private.divide_salary(v_net, v_salary.shares), updated_at = now()
    where id = v_salary.id;
end
$$;

-- p_net is the amount on the person's screen, so that nobody pays a salary that was changed meanwhile.
create function pay_salary(p_salary_id uuid, p_net bigint, p_paid_on date, p_method payment_method, p_reference text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_salary salaries := app_private.open_salary(p_salary_id, 'draft');
  v_code text;
  v_number integer;
begin
  if v_salary.net_paise <> p_net then
    raise exception 'salary_changed';
  end if;
  if p_paid_on > app_private.local_now(v_salary.institute_id)::date then
    raise exception 'paid_in_future';
  end if;
  -- The lock makes two payments at the same moment take turns.
  select code into v_code from branches where id = v_salary.branch_id for no key update;
  select coalesce(max(number), 0) + 1 into v_number from salaries where branch_id = v_salary.branch_id;
  update salaries set
    status = 'paid', number = v_number,
    slip_no = v_code || '-S' || lpad(v_number::text, greatest(4, length(v_number::text)), '0'),
    paid_on = p_paid_on, method = p_method, reference = p_reference,
    paid_by_name = (select name from auth."user" where id = app_private.user_id()), updated_at = now()
  where id = v_salary.id;
end
$$;

create function cancel_salary(p_salary_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_salary salaries := app_private.open_salary(p_salary_id, 'paid');
begin
  update salaries set status = 'cancelled', cancel_reason = btrim(p_reason), cancelled_at = now(), updated_at = now()
    where id = v_salary.id and p_reason is not null;
end
$$;

create function remove_draft_salary(p_salary_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_salary salaries := app_private.open_salary(p_salary_id, 'draft');
begin
  delete from salaries where id = v_salary.id;
end
$$;

-- Who may see what ----------------------------------------------------------------

alter table staff_pay enable row level security;
alter table salaries enable row level security;

create policy staff_pay_read on staff_pay for select to lms_app
  using (institute_id in (select app_private.owned_institutes())
    or (not owner_only and branch_id in (select app_private.administered_branches())));
-- People see their own salary once it is paid.
create policy salaries_read on salaries for select to lms_app
  using (institute_id in (select app_private.owned_institutes())
    or (not owner_only and branch_id in (select app_private.administered_branches()))
    or (status <> 'draft' and membership_id in (select app_private.own_memberships())));
grant select on staff_pay, salaries to lms_app;

-- What each branch pays. An admin sees the part of their own branch, also for a teacher who is paid by another one.
create view salary_costs with (security_barrier) as
  select s.id as salary_id, s.institute_id, s.name, s.month, s.status, s.branch_id as paid_by_branch_id,
         (x.item ->> 'branch_id')::uuid as branch_id, x.item ->> 'branch' as branch,
         (x.item ->> 'percent')::numeric as percent, (x.item ->> 'amount')::bigint as amount_paise
  from salaries s cross join lateral jsonb_array_elements(s.shares) as x (item)
  where s.status = 'paid' and (
    s.institute_id in (select app_private.owned_institutes())
    or (not s.owner_only and (x.item ->> 'branch_id')::uuid in (select app_private.administered_branches()))
  );
grant select on salary_costs to lms_app;

-- Change record ---------------------------------------------------------------------

-- Same as before, except that a record marked owner_only is kept out of the branch's own list of changes.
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
    case when tg_table_name = 'branches' then new.id
         when v_new ->> 'owner_only' is distinct from 'true' then (v_new ->> 'branch_id')::uuid end,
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

create trigger staff_pay_audit after insert or update on staff_pay
  for each row execute function app_private.record_change('staff_pay');
create trigger salaries_audit after update on salaries
  for each row when (new.status <> old.status) execute function app_private.record_change('salary');

revoke execute on all functions in schema public, app_private from public;
grant execute on function
  set_staff_pay(uuid, bigint, jsonb), prepare_salaries(uuid, date), change_salary(uuid, jsonb),
  pay_salary(uuid, bigint, date, payment_method, text), cancel_salary(uuid, text), remove_draft_salary(uuid)
  to lms_app;

-- Pay by hour, by class or by a share of the fees, next to the monthly pay. Leave, advances and part payments.
--
-- The database works out what a month is worth and keeps it with the salary as `basis`. Until the salary is
-- paid, it can be worked out again. What was paid never changes.

-- staff_pay and salaries may now pay a team member who works for every branch, and so has no branch of their own.
alter table staff_pay
  drop constraint staff_pay_branch_id_membership_id_fkey,
  add foreign key (membership_id) references memberships (id),
  add column hour_paise bigint not null default 0 check (hour_paise between 0 and 100000000),
  add column class_paise bigint not null default 0 check (class_paise between 0 and 100000000),
  -- Of what students of the person's batches paid in the month, without GST and refunds.
  add column fee_percent numeric(5, 2) not null default 0 check (fee_percent between 0 and 100);
alter table salaries
  drop constraint salaries_branch_id_membership_id_fkey,
  add foreign key (membership_id) references memberships (id),
  -- [{"kind": "hours", "quantity": 1230, "rate": 30000, "amount": 615000}], quantity in minutes, classes, days or paise.
  add column basis jsonb not null default '[]',
  -- What was not paid yet and moves to the next salary. net_paise is without it.
  add column later_paise bigint not null default 0 check (later_paise >= 0);
update salaries set basis = jsonb_build_array(jsonb_build_object('kind', 'monthly', 'amount', monthly_paise));

create type leave_status as enum ('waiting', 'paid', 'unpaid', 'declined', 'withdrawn');
create table leave_requests (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  -- Empty for someone who works for all branches.
  branch_id uuid,
  membership_id uuid not null references memberships (id),
  user_id text not null references auth."user" (id),
  name text not null,
  owner_only boolean not null,
  from_on date not null,
  to_on date not null,
  half_day boolean not null default false,
  reason text not null check (length(btrim(reason)) between 2 and 500),
  status leave_status not null default 'waiting',
  decided_by_name text,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (institute_id, branch_id) references branches (institute_id, id),
  check (to_on between from_on and from_on + 180),
  check (not half_day or from_on = to_on)
);
create index leave_requests_user_idx on leave_requests (institute_id, user_id, from_on);

create table staff_advances (
  id uuid primary key,
  institute_id uuid not null,
  branch_id uuid not null,
  membership_id uuid not null references memberships (id),
  name text not null,
  owner_only boolean not null,
  amount_paise bigint not null check (amount_paise between 1 and 100000000000),
  -- What each salary takes back. Empty means as much as possible at once.
  monthly_paise bigint check (monthly_paise > 0),
  given_on date not null,
  method payment_method not null,
  reference text check (length(reference) <= 100),
  note text check (length(note) <= 200),
  made_by_name text not null,
  cancel_reason text check (length(btrim(cancel_reason)) between 2 and 200),
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (institute_id, branch_id) references branches (institute_id, id),
  check ((cancelled_at is null) = (cancel_reason is null))
);
create index staff_advances_member_idx on staff_advances (membership_id, given_on);

-- What a month is worth -------------------------------------------------------------------------

-- Minutes between paired start and finish times of a person, the same way as on the attendance page.
create function app_private.worked_minutes(p_institute_id uuid, p_user_id text, p_from date, p_to date) returns integer
language sql stable security definer set search_path = public, pg_temp
as $$
  with times as (
    select p.day, p.kind, p.punched_at,
           count(*) filter (where p.kind = 'out') over (partition by p.day order by p.punched_at, p.id rows between unbounded preceding and 1 preceding) as part
    from staff_punches p join memberships m on m.id = p.membership_id
    where m.user_id = p_user_id and p.institute_id = p_institute_id and p.status = 'approved' and p.day >= p_from and p.day < p_to
  ), parts as (
    select min(punched_at) filter (where kind = 'in') as started, max(punched_at) filter (where kind = 'out') as ended
    from times group by day, part
  )
  select coalesce(sum(floor(extract(epoch from ended - started) / 60)), 0)::integer from parts where ended > started
$$;

-- Classes whose attendance the person took and finished.
create function app_private.classes_taken(p_institute_id uuid, p_user_id text, p_from date, p_to date) returns integer
language sql stable security definer set search_path = public, pg_temp
as $$
  select count(*)::integer from class_sessions
  where institute_id = p_institute_id and opened_by = p_user_id and closed_at is not null and held_on >= p_from and held_on < p_to
$$;

-- What the students in the person's batches paid for those courses, without GST and refunds.
create function app_private.fees_of_batches(p_institute_id uuid, p_user_id text, p_from date, p_to date) returns bigint
language sql stable security definer set search_path = public, pg_temp
as $$
  with own as (
    select t.id, t.course_id from batches t join batch_members b on b.batch_id = t.id and b.is_active
    join memberships m on m.id = b.membership_id
    where m.user_id = p_user_id and m.institute_id = p_institute_id and m.role <> 'student'
  ), students as (
    select a.id from admissions a
    where a.institute_id = p_institute_id and case when a.membership_id is null then a.batch_id in (select id from own)
      else exists (select 1 from own o join batch_members s on s.batch_id = o.id and s.is_active
                   where s.membership_id = a.membership_id and o.course_id = a.course_id) end
  )
  select greatest(0,
    coalesce((select sum(coalesce(taxable_paise, amount_paise)) from payments
              where admission_id in (select id from students) and cancelled_at is null and paid_on >= p_from and paid_on < p_to), 0)
    - coalesce((select sum(coalesce(taxable_paise, amount_paise)) from refunds
              where admission_id in (select id from students) and payment_id is not null and cancelled_at is null
                and refunded_on >= p_from and refunded_on < p_to), 0))::bigint
$$;

create function app_private.basis_sum(p_basis jsonb, p_kind text default null) returns bigint
language sql immutable
as $$ select coalesce(sum((x ->> 'amount')::bigint), 0)::bigint from jsonb_array_elements(p_basis) x where p_kind is null or x ->> 'kind' = p_kind $$;

-- Works out one month for one person. p_salary_id is the draft that is being worked out, which does not count as a salary yet.
create function app_private.salary_basis(p staff_pay, p_month date, p_salary_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v_next date := (p_month + interval '1 month')::date;
  v_days integer := v_next - p_month;
  v_list jsonb := '[]';
  v_count bigint;
  v_leave numeric;
  v_total bigint;
  v_back bigint;
  v_given bigint;
begin
  if p.monthly_paise > 0 then
    v_list := v_list || jsonb_build_object('kind', 'monthly', 'amount', p.monthly_paise);
    -- Days off without pay, counted against all days of the month.
    select coalesce(sum(case when half_day then 0.5 else least(to_on, v_next - 1) - greatest(from_on, p_month) + 1 end), 0) into v_leave
      from leave_requests where institute_id = p.institute_id and user_id = p.user_id and status = 'unpaid' and from_on < v_next and to_on >= p_month;
    if v_leave > 0 then
      v_list := v_list || jsonb_build_object('kind', 'leave', 'quantity', v_leave, 'amount', -round(p.monthly_paise * v_leave / v_days));
    end if;
  end if;
  if p.hour_paise > 0 then
    v_count := app_private.worked_minutes(p.institute_id, p.user_id, p_month, v_next);
    v_list := v_list || jsonb_build_object('kind', 'hours', 'quantity', v_count, 'rate', p.hour_paise, 'amount', round(v_count * p.hour_paise / 60.0));
  end if;
  if p.class_paise > 0 then
    v_count := app_private.classes_taken(p.institute_id, p.user_id, p_month, v_next);
    v_list := v_list || jsonb_build_object('kind', 'classes', 'quantity', v_count, 'rate', p.class_paise, 'amount', v_count * p.class_paise);
  end if;
  if p.fee_percent > 0 then
    v_count := app_private.fees_of_batches(p.institute_id, p.user_id, p_month, v_next);
    v_list := v_list || jsonb_build_object('kind', 'fees', 'quantity', v_count, 'rate', p.fee_percent, 'amount', floor(v_count * p.fee_percent / 100));
  end if;

  -- What earlier salaries left open, less what other salaries already took over.
  select coalesce(sum(later_paise) filter (where status = 'paid' and month <= p_month), 0) - coalesce(sum(app_private.basis_sum(basis, 'pending')), 0)
    into v_count from salaries where membership_id = p.membership_id and status <> 'cancelled' and id is distinct from p_salary_id;
  if v_count > 0 then
    v_list := v_list || jsonb_build_object('kind', 'pending', 'amount', v_count);
  end if;

  -- Advances are taken back in the order they were given, and never more than the salary is worth.
  select -coalesce(sum(app_private.basis_sum(basis, 'advance')), 0) into v_given
    from salaries where membership_id = p.membership_id and status <> 'cancelled' and id is distinct from p_salary_id;
  select coalesce(sum(least(a.rest, coalesce(a.monthly_paise, a.rest))), 0) into v_back from (
    select monthly_paise, least(amount_paise, greatest(0,
      sum(amount_paise) over (order by given_on, created_at, id) - v_given)) as rest
    from staff_advances where membership_id = p.membership_id and cancelled_at is null and given_on < v_next
  ) a;
  v_total := app_private.basis_sum(v_list);
  v_back := least(v_back, greatest(v_total, 0));
  if v_back > 0 then
    v_list := v_list || jsonb_build_object('kind', 'advance', 'amount', -v_back);
  end if;
  return v_list;
end
$$;

-- Setting the pay ----------------------------------------------------------------------------------

drop function set_staff_pay(uuid, bigint, jsonb);
create function set_staff_pay(p_membership_id uuid, p_monthly_paise bigint, p_hour_paise bigint, p_class_paise bigint, p_fee_percent numeric, p_shares jsonb)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_member memberships;
  v_old staff_pay;
  v_owner boolean;
  v_owner_only boolean;
begin
  select * into v_member from memberships where id = p_membership_id and role in ('teacher', 'branch_admin', 'team') for no key update;
  -- Only the owner pays branch admins, and people who work for every branch.
  v_owner_only := v_member.role = 'branch_admin' or v_member.branch_id is null;
  if v_member.id is null or not app_private.can_pay(v_member.institute_id, v_member.branch_id, v_member.id, v_owner_only) then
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
  insert into staff_pay (institute_id, branch_id, membership_id, user_id, name, owner_only, monthly_paise, hour_paise, class_paise, fee_percent, shares)
    values (v_member.institute_id, coalesce(v_member.branch_id, (p_shares -> 0 ->> 'branch_id')::uuid), v_member.id, v_member.user_id,
            app_private.member_name(v_member.id), v_owner_only, p_monthly_paise, p_hour_paise, p_class_paise, p_fee_percent, p_shares)
  on conflict (membership_id) do update set
    name = excluded.name, branch_id = excluded.branch_id, monthly_paise = excluded.monthly_paise, hour_paise = excluded.hour_paise,
    class_paise = excluded.class_paise, fee_percent = excluded.fee_percent, shares = excluded.shares, updated_at = now();
end
$$;

-- Preparing, changing and paying -------------------------------------------------------------------

create or replace function prepare_salaries(p_institute_id uuid, p_month date) returns integer
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_month date := date_trunc('month', p_month)::date;
  v_count integer := 0;
  v_basis jsonb;
  v_net bigint;
  v_pay staff_pay;
begin
  if p_month > app_private.local_now(p_institute_id)::date then
    raise exception 'month_in_future';
  end if;
  for v_pay in
    -- The lock makes two people who prepare at the same moment take turns.
    select p.* from staff_pay p
    where p.institute_id = p_institute_id and (p.monthly_paise > 0 or p.hour_paise > 0 or p.class_paise > 0 or p.fee_percent > 0)
      and app_private.can_pay(p.institute_id, p.branch_id, p.membership_id, p.owner_only)
    order by p.id for no key update
  loop
    continue when exists (select 1 from salaries where membership_id = v_pay.membership_id and month = v_month and status <> 'cancelled');
    v_basis := app_private.salary_basis(v_pay, v_month, null);
    v_net := app_private.basis_sum(v_basis);
    insert into salaries (institute_id, branch_id, membership_id, month, name, role, owner_only, monthly_paise, basis, net_paise, shares)
      select v_pay.institute_id, v_pay.branch_id, v_pay.membership_id, v_month, app_private.member_name(m.id), m.role,
             v_pay.owner_only, v_pay.monthly_paise, v_basis, v_net, app_private.divide_salary(v_net, v_pay.shares)
      from memberships m where m.id = v_pay.membership_id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end
$$;

create or replace function change_salary(p_salary_id uuid, p_lines jsonb) returns void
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
  v_net := app_private.basis_sum(v_salary.basis) + app_private.basis_sum(p_lines);
  if v_net < 0 then
    raise exception 'less_than_zero';
  end if;
  update salaries set lines = p_lines, net_paise = v_net, shares = app_private.divide_salary(v_net, v_salary.shares), updated_at = now()
    where id = v_salary.id;
end
$$;

-- Works out a draft again, for example after late approvals, a leave or a changed rate. Lines added by hand stay.
create function refresh_salary(p_salary_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_salary salaries := app_private.open_salary(p_salary_id, 'draft');
  v_pay staff_pay;
  v_basis jsonb;
  v_net bigint;
begin
  select * into v_pay from staff_pay where membership_id = v_salary.membership_id for no key update;
  v_basis := app_private.salary_basis(v_pay, v_salary.month, v_salary.id);
  v_net := app_private.basis_sum(v_basis) + app_private.basis_sum(v_salary.lines);
  if v_net < 0 then
    raise exception 'less_than_zero';
  end if;
  update salaries set basis = v_basis, monthly_paise = v_pay.monthly_paise, net_paise = v_net,
    shares = app_private.divide_salary(v_net, v_pay.shares), updated_at = now() where id = v_salary.id;
end
$$;

-- What the page shows next to a draft: the work of the month, and whether the salary would come out differently now.
create function get_salary_facts(p_salary_id uuid) returns table (days integer, minutes integer, classes integer, is_old boolean)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  s salaries;
  v_pay staff_pay;
  v_next date;
begin
  select * into s from salaries where id = p_salary_id;
  if s.id is null or not app_private.can_pay(s.institute_id, s.branch_id, s.membership_id, s.owner_only) then
    raise insufficient_privilege;
  end if;
  select * into v_pay from staff_pay where membership_id = s.membership_id;
  v_next := (s.month + interval '1 month')::date;
  return query select
    (select count(distinct p.day)::integer from staff_punches p join memberships m on m.id = p.membership_id
      where m.user_id = v_pay.user_id and p.institute_id = s.institute_id and p.kind = 'in' and p.status = 'approved' and p.day >= s.month and p.day < v_next),
    app_private.worked_minutes(s.institute_id, v_pay.user_id, s.month, v_next),
    app_private.classes_taken(s.institute_id, v_pay.user_id, s.month, v_next),
    s.status = 'draft' and s.basis <> app_private.salary_basis(v_pay, s.month, s.id);
end
$$;

-- p_net is the amount on the person's screen, so that nobody pays a salary that was changed meanwhile.
-- When p_now is less than that, the rest moves to the next salary.
drop function pay_salary(uuid, bigint, date, payment_method, text);
create function pay_salary(p_salary_id uuid, p_net bigint, p_now bigint, p_paid_on date, p_method payment_method, p_reference text) returns void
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
  if p_now is null or p_now > p_net or p_now < least(p_net, 1) then
    raise exception 'pay_wrong';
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
    net_paise = p_now, later_paise = p_net - p_now, shares = app_private.divide_salary(p_now, v_salary.shares),
    paid_on = p_paid_on, method = p_method, reference = p_reference,
    paid_by_name = (select name from auth."user" where id = app_private.user_id()), updated_at = now()
  where id = v_salary.id;
end
$$;

create or replace function cancel_salary(p_salary_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_salary salaries := app_private.open_salary(p_salary_id, 'paid');
begin
  -- The rest of this salary may already be part of a later one.
  if v_salary.later_paise > 0 and exists (
    select 1 from salaries where membership_id = v_salary.membership_id and id <> v_salary.id and status <> 'cancelled'
      and app_private.basis_sum(basis, 'pending') > 0 and created_at > v_salary.created_at
  ) then
    raise exception 'rest_used';
  end if;
  update salaries set status = 'cancelled', cancel_reason = btrim(p_reason), cancelled_at = now(), updated_at = now()
    where id = v_salary.id and p_reason is not null;
end
$$;

-- Advances --------------------------------------------------------------------------------------------

-- The page chooses the id, so sending a form twice gives one advance.
create function give_advance(p_id uuid, p_membership_id uuid, p_amount bigint, p_monthly bigint, p_on date, p_method payment_method, p_reference text, p_note text)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  p staff_pay;
begin
  select * into p from staff_pay where membership_id = p_membership_id for no key update;
  if p.id is null then
    raise exception 'no_pay';
  end if;
  if not app_private.can_pay(p.institute_id, p.branch_id, p.membership_id, p.owner_only) then
    raise insufficient_privilege;
  end if;
  if p_on > app_private.local_now(p.institute_id)::date then
    raise exception 'paid_in_future';
  end if;
  insert into staff_advances (id, institute_id, branch_id, membership_id, name, owner_only, amount_paise, monthly_paise, given_on, method, reference, note, made_by_name)
    values (p_id, p.institute_id, p.branch_id, p.membership_id, p.name, p.owner_only, p_amount, p_monthly, p_on, p_method, p_reference, p_note,
            (select name from auth."user" where id = app_private.user_id()))
  on conflict (id) do nothing;
end
$$;

create function cancel_advance(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  a staff_advances;
begin
  select * into a from staff_advances where id = p_id;
  if a.id is null or not app_private.can_pay(a.institute_id, a.branch_id, a.membership_id, a.owner_only) then
    raise insufficient_privilege;
  end if;
  perform 1 from staff_pay where membership_id = a.membership_id for no key update;
  -- Salaries must not have taken back more than was given.
  if (select coalesce(sum(amount_paise), 0) from staff_advances where membership_id = a.membership_id and cancelled_at is null and id <> a.id)
     < -(select coalesce(sum(app_private.basis_sum(basis, 'advance')), 0) from salaries where membership_id = a.membership_id and status <> 'cancelled') then
    raise exception 'advance_used';
  end if;
  update staff_advances set cancel_reason = btrim(p_reason), cancelled_at = now() where id = a.id and cancelled_at is null;
end
$$;

-- What each person still has to give back.
create view advance_balances with (security_invoker) as
  select a.institute_id, a.membership_id, a.name, a.given::bigint as given_paise, greatest(0, a.given - coalesce(s.back, 0))::bigint as open_paise
  from (select institute_id, membership_id, max(name) as name, sum(amount_paise) as given from staff_advances where cancelled_at is null group by 1, 2) a
  left join (
    select membership_id, -sum((x.item ->> 'amount')::bigint) as back
    from salaries cross join lateral jsonb_array_elements(basis) as x (item)
    where status = 'paid' and x.item ->> 'kind' = 'advance' group by 1
  ) s on s.membership_id = a.membership_id;
grant select on advance_balances to lms_app;

-- Leave --------------------------------------------------------------------------------------------------

create function ask_leave(p_membership_id uuid, p_from date, p_to date, p_half boolean, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  m memberships;
begin
  -- The lock makes two requests at the same moment take turns.
  select * into m from memberships
    where id = p_membership_id and user_id = app_private.user_id() and status = 'active' and role in ('teacher', 'branch_admin', 'team') for no key update;
  if m.id is null then
    raise insufficient_privilege;
  end if;
  if p_from < app_private.local_now(m.institute_id)::date - 31 then
    raise exception 'leave_too_old';
  end if;
  if exists (select 1 from leave_requests where institute_id = m.institute_id and user_id = m.user_id
             and status in ('waiting', 'paid', 'unpaid') and from_on <= p_to and to_on >= p_from) then
    raise exception 'leave_twice';
  end if;
  insert into leave_requests (institute_id, branch_id, membership_id, user_id, name, owner_only, from_on, to_on, half_day, reason)
    values (m.institute_id, m.branch_id, m.id, m.user_id, app_private.member_name(m.id), m.role = 'branch_admin' or m.branch_id is null,
            p_from, p_to, p_half, btrim(p_reason));
end
$$;

create function decide_leave(p_id uuid, p_status leave_status) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  l leave_requests;
begin
  select * into l from leave_requests where id = p_id for update;
  if l.id is null then
    raise insufficient_privilege;
  end if;
  if p_status = 'withdrawn' then
    if l.user_id <> app_private.user_id() then
      raise insufficient_privilege;
    end if;
    if l.status <> 'waiting' then
      raise exception 'leave_changed';
    end if;
  elsif not app_private.can_pay(l.institute_id, l.branch_id, l.membership_id, l.owner_only) then
    raise insufficient_privilege;
  elsif p_status = 'waiting' or l.status = 'withdrawn' then
    raise exception 'leave_changed';
  end if;
  update leave_requests set status = p_status, decided_at = now(),
    decided_by_name = (select name from auth."user" where id = app_private.user_id()) where id = l.id;
end
$$;

-- Who may see what ------------------------------------------------------------------------------------------

alter table leave_requests enable row level security;
alter table staff_advances enable row level security;
create policy leave_requests_read on leave_requests for select to lms_app
  using (user_id = app_private.user_id() or institute_id in (select app_private.owned_institutes())
    or (not owner_only and branch_id in (select app_private.branches_for('salaries'))));
create policy staff_advances_read on staff_advances for select to lms_app
  using (institute_id in (select app_private.owned_institutes())
    or (not owner_only and branch_id in (select app_private.branches_for('salaries')))
    or membership_id in (select app_private.own_memberships()));
grant select on leave_requests, staff_advances to lms_app;

create trigger leave_requests_audit after insert or update on leave_requests
  for each row execute function app_private.record_change('leave');
create trigger staff_advances_audit after insert or update on staff_advances
  for each row execute function app_private.record_change('advance');

revoke execute on all functions in schema public, app_private from public;
grant execute on function
  app_private.basis_sum(jsonb, text), set_staff_pay(uuid, bigint, bigint, bigint, numeric, jsonb), refresh_salary(uuid), get_salary_facts(uuid),
  pay_salary(uuid, bigint, bigint, date, payment_method, text), give_advance(uuid, uuid, bigint, bigint, date, payment_method, text, text),
  cancel_advance(uuid, text), ask_leave(uuid, date, date, boolean, text), decide_leave(uuid, leave_status)
  to lms_app;

-- Fees, payments and receipts.
--
-- Money is stored in paise, as whole numbers. A fee plan holds the total, the discount
-- and the instalments of one admission. A payment is a receipt: once written it can only
-- be cancelled, with a reason. What a student still owes is always worked out from the
-- plan and the payments, and never stored, so the two cannot disagree.

create type payment_method as enum ('cash', 'upi', 'card', 'bank_transfer', 'cheque');

-- True when the instalments are in date order and add up to exactly the amount to pay.
-- Each one looks like {"due_on": "2027-01-04", "amount": 500000}.
create function app_private.valid_instalments(p_list jsonb, p_net bigint) returns boolean
language plpgsql immutable set search_path = pg_catalog, pg_temp
as $$
declare
  v_item jsonb;
  v_day date;
  v_last date;
  v_sum bigint := 0;
begin
  if jsonb_typeof(p_list) <> 'array' or jsonb_array_length(p_list) > 36 then
    return false;
  end if;
  for v_item in select value from jsonb_array_elements(p_list) loop
    if jsonb_typeof(v_item) <> 'object'
       or coalesce(v_item ->> 'due_on', '') !~ '^\d{4}-\d{2}-\d{2}$'
       or coalesce(v_item ->> 'amount', '') !~ '^[1-9]\d{0,11}$' then
      return false;
    end if;
    v_day := make_date(
      substr(v_item ->> 'due_on', 1, 4)::int, substr(v_item ->> 'due_on', 6, 2)::int, substr(v_item ->> 'due_on', 9, 2)::int
    );
    if v_day <= v_last then
      return false;
    end if;
    v_last := v_day;
    v_sum := v_sum + (v_item ->> 'amount')::bigint;
  end loop;
  return v_sum = p_net;
end
$$;

create table fee_plans (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  branch_id uuid not null,
  admission_id uuid not null unique,
  total_paise bigint not null check (total_paise between 1 and 100000000000),
  discount_paise bigint not null default 0,
  discount_reason text check (length(btrim(discount_reason)) between 2 and 200),
  instalments jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (institute_id, branch_id, admission_id) references admissions (institute_id, branch_id, id),
  check (discount_paise between 0 and total_paise),
  check ((discount_paise > 0) = (discount_reason is not null)),
  constraint fee_plans_instalments_check
    check (app_private.valid_instalments(instalments, total_paise - discount_paise))
);
create index fee_plans_branch_idx on fee_plans (branch_id);

create table payments (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  branch_id uuid not null,
  admission_id uuid not null,
  amount_paise bigint not null check (amount_paise > 0),
  method payment_method not null,
  -- UPI or bank reference, or cheque number.
  reference text check (length(reference) <= 100),
  paid_on date not null,
  -- The rest is filled in by the database, and shows on the receipt as it was that day.
  number integer not null,
  receipt_no text not null,
  student_name text not null,
  course_name text not null,
  balance_paise bigint not null,
  received_by text not null references auth."user" (id),
  received_by_name text not null,
  cancel_reason text check (length(btrim(cancel_reason)) between 2 and 200),
  cancelled_by text references auth."user" (id),
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (branch_id, number),
  foreign key (institute_id, branch_id, admission_id) references admissions (institute_id, branch_id, id),
  check ((cancelled_at is null) = (cancel_reason is null) and (cancelled_at is null) = (cancelled_by is null))
);
create index payments_admission_idx on payments (admission_id);
create index payments_branch_day_idx on payments (branch_id, paid_on);

create function app_private.write_receipt() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_net bigint;
  v_paid bigint;
  v_code text;
begin
  -- The lock makes two payments for the same student take turns.
  select total_paise - discount_paise into v_net from fee_plans where admission_id = new.admission_id for update;
  if v_net is null then
    raise exception 'fees_not_set';
  end if;
  select coalesce(sum(amount_paise), 0) into v_paid
    from payments where admission_id = new.admission_id and cancelled_at is null;
  if v_paid + new.amount_paise > v_net then
    raise exception 'more_than_due';
  end if;
  if new.paid_on > (select (now() at time zone timezone)::date from institutes where id = new.institute_id) then
    raise exception 'paid_in_future';
  end if;

  select code into v_code from branches where id = new.branch_id for no key update;
  select coalesce(max(number), 0) + 1 into new.number from payments where branch_id = new.branch_id;
  new.receipt_no := v_code || '-R' || lpad(new.number::text, greatest(4, length(new.number::text)), '0');
  select a.name, c.name into new.student_name, new.course_name
    from admissions a join courses c on c.id = a.course_id where a.id = new.admission_id;
  new.balance_paise := v_net - v_paid - new.amount_paise;
  new.received_by := app_private.user_id();
  select name into new.received_by_name from auth."user" where id = new.received_by;
  new.cancel_reason := null;
  new.cancelled_by := null;
  new.cancelled_at := null;
  new.created_at := now();
  return new;
end
$$;
create trigger payments_receipt before insert on payments
  for each row execute function app_private.write_receipt();

-- Giving a reason is what cancels a receipt. It cannot be undone or reworded.
create function app_private.cancel_receipt() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if old.cancelled_at is not null then
    raise exception 'already_cancelled';
  end if;
  new.cancelled_by := app_private.user_id();
  new.cancelled_at := now();
  return new;
end
$$;
create trigger payments_cancel before update on payments
  for each row execute function app_private.cancel_receipt();

-- The fees cannot drop below what has been paid already.
create function app_private.guard_fee_plan() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if new.total_paise - new.discount_paise < (
    select coalesce(sum(amount_paise), 0) from payments
    where admission_id = new.admission_id and cancelled_at is null
  ) then
    raise exception 'less_than_paid';
  end if;
  return new;
end
$$;
create trigger fee_plans_guard before update on fee_plans
  for each row execute function app_private.guard_fee_plan();

-- Who may see and change what ------------------------------------------------

create function app_private.own_admissions() returns setof uuid
language sql stable security definer set search_path = public, pg_temp
as $$ select id from admissions where membership_id in (select app_private.own_memberships()) $$;

-- A student may see the name of a course from admission on, before they are in a batch.
create function app_private.admitted_courses() returns setof uuid
language sql stable security definer set search_path = public, pg_temp
as $$ select course_id from admissions where membership_id in (select app_private.own_memberships()) $$;
create policy courses_read_admitted on courses for select to lms_app
  using (id in (select app_private.admitted_courses()));

alter table fee_plans enable row level security;
alter table payments enable row level security;

create policy fee_plans_read on fee_plans for select to lms_app
  using (
    branch_id in (select app_private.managed_branches())
    or admission_id in (select app_private.own_admissions())
  );
-- A closed branch can still collect what it is owed.
create policy fee_plans_insert on fee_plans for insert to lms_app
  with check (app_private.can_manage(institute_id, branch_id));
create policy fee_plans_update on fee_plans for update to lms_app
  using (app_private.can_manage(institute_id, branch_id));

create policy payments_read on payments for select to lms_app
  using (
    branch_id in (select app_private.managed_branches())
    or admission_id in (select app_private.own_admissions())
  );
create policy payments_insert on payments for insert to lms_app
  with check (app_private.can_manage(institute_id, branch_id));
create policy payments_update on payments for update to lms_app
  using (app_private.can_manage(institute_id, branch_id));

grant select, insert on fee_plans, payments to lms_app;
grant update (total_paise, discount_paise, discount_reason, instalments, updated_at) on fee_plans to lms_app;
grant update (cancel_reason) on payments to lms_app;

-- Every instalment with how much of it is paid. Payments fill the oldest one first.
-- The view uses the reader's own rights, so the policies above apply to it.
create view fee_instalments with (security_invoker) as
  select i.institute_id, i.branch_id, i.admission_id, i.position, i.due_on, i.amount_paise,
         least(i.amount_paise, greatest(0, coalesce(p.paid, 0) - i.before))::bigint as paid_paise
  from (
    select f.institute_id, f.branch_id, f.admission_id, e.position::int as position,
           (e.item ->> 'due_on')::date as due_on,
           (e.item ->> 'amount')::bigint as amount_paise,
           coalesce(sum((e.item ->> 'amount')::bigint)
             over (partition by f.admission_id order by e.position rows between unbounded preceding and 1 preceding), 0) as before
    from fee_plans f
    cross join lateral jsonb_array_elements(f.instalments) with ordinality as e (item, position)
  ) i
  left join (
    select admission_id, sum(amount_paise) as paid from payments where cancelled_at is null group by admission_id
  ) p on p.admission_id = i.admission_id;
grant select on fee_instalments to lms_app;

create trigger fee_plans_audit after insert or update on fee_plans
  for each row execute function app_private.record_change('fee_plan', 'admissions', 'admission_id');
create trigger payments_audit after insert or update on payments
  for each row execute function app_private.record_change('payment', 'admissions', 'admission_id');

revoke execute on all functions in schema public, app_private from public;
grant execute on function
  app_private.own_admissions(), app_private.admitted_courses(), app_private.valid_instalments(jsonb, bigint)
  to lms_app;

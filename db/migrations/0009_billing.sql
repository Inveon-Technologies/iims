-- Online payment of fees, and the subscriptions that institutes pay to Inveon.
--
-- Both use payment links. The app writes an online payment down, asks the payment provider
-- for a link, and later asks the provider whether it was paid. Only the provider's own answer
-- counts, never what a browser says. Fees go straight into the institute's own account, and
-- subscriptions into Inveon's.

alter type payment_method add value 'online';
alter type message_kind add value 'subscription';

-- Students who have left -----------------------------------------------------------

-- Someone without a login has no access to stop, so their admission says when they left.
alter table admissions add column left_on date;
grant update (left_on) on admissions to lms_app;

-- Same as before, and now without the students who have left.
create or replace function app_private.queue_for_student(
  p_admission_id uuid, p_kind message_kind, p_key text, p_details jsonb, p_whatsapp boolean, p_now timestamptz
) returns void
language sql security definer set search_path = public, pg_temp
as $$
  insert into messages (institute_id, branch_id, admission_id, kind, channel, recipient, name, details, dedupe_key, next_try_at)
  select a.institute_id, a.branch_id, a.id, p_kind, c.channel, c.recipient, a.name,
         p_details || jsonb_build_object('has_login', a.membership_id is not null), p_key || ':' || c.channel, p_now
  from admissions a
  cross join lateral (values
    ('email'::message_channel, case when a.email_ok then a.email end),
    ('whatsapp', case when a.whatsapp_ok and p_whatsapp then coalesce(a.guardian_phone, a.phone) end)
  ) as c (channel, recipient)
  where a.id = p_admission_id and a.left_on is null and c.recipient is not null
  on conflict (dedupe_key) do nothing
$$;

-- Inveon's staff, plans and subscriptions --------------------------------------------

-- Filled with "npm run inveon:staff", never from a screen.
create table inveon_staff (
  user_id text primary key references auth."user" (id),
  created_at timestamptz not null default now()
);

create function app_private.is_inveon() returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select exists (select 1 from inveon_staff where user_id = app_private.user_id()) $$;

-- A price change counts from the next payment. What was already bought stays as it was.
create table plans (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(btrim(name)) between 2 and 60),
  student_limit integer not null check (student_limit between 1 and 1000000),
  monthly_paise bigint not null check (monthly_paise between 100 and 10000000000),
  yearly_paise bigint check (yearly_paise between 100 and 100000000000),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table trial_settings (
  only_row boolean primary key default true check (only_row),
  days integer not null default 30 check (days between 1 and 365),
  student_limit integer not null default 100 check (student_limit between 1 and 1000000),
  updated_at timestamptz not null default now()
);
insert into trial_settings default values;

-- Without a plan it is the free trial.
create table subscriptions (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null unique references institutes (id),
  plan_id uuid references plans (id),
  student_limit integer not null,
  -- What one month cost, to carry unused days over to another plan.
  monthly_paise bigint not null default 0,
  -- The last day it covers.
  until date not null,
  note text check (length(note) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create function app_private.start_trial() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  insert into subscriptions (institute_id, student_limit, until)
    select new.id, student_limit, (now() at time zone new.timezone)::date + days from trial_settings;
  return null;
end
$$;
create trigger institutes_trial after insert on institutes
  for each row execute function app_private.start_trial();
insert into subscriptions (institute_id, student_limit, until)
  select i.id, t.student_limit, (now() at time zone i.timezone)::date + t.days from institutes i, trial_settings t;

-- Everyone with a student login, and those who were admitted but have not signed in yet.
create function app_private.student_count(p_institute_id uuid) returns integer
language sql stable security definer set search_path = public, pg_temp
as $$
  select ((select count(distinct user_id) from memberships
           where institute_id = p_institute_id and role = 'student' and status = 'active')
        + (select count(distinct (lower(name), right(regexp_replace(phone, '\D', '', 'g'), 10))) from admissions
           where institute_id = p_institute_id and membership_id is null and left_on is null))::integer
$$;

-- Limits start to count when Inveon offers its first plan. An institute that has run out keeps
-- all its data and its daily work. It only cannot add students.
create function app_private.check_room(p_institute_id uuid, p_adding integer) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  s record;
begin
  if not exists (select 1 from plans where is_active) then
    return;
  end if;
  -- The lock makes two people who add students at the same moment take turns.
  select x.student_limit, x.until < (now() at time zone i.timezone)::date as ended into s
    from subscriptions x join institutes i on i.id = x.institute_id
    where x.institute_id = p_institute_id for update of x;
  if s.ended then
    raise exception 'subscription_ended';
  end if;
  if app_private.student_count(p_institute_id) + p_adding > s.student_limit then
    raise exception 'student_limit';
  end if;
end
$$;

create function app_private.check_new_admissions() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  -- One check for the whole list when many students are imported.
  perform app_private.check_room(institute_id, 0) from (select distinct institute_id from added where membership_id is null) x;
  return null;
end
$$;
create trigger admissions_room after insert on admissions
  referencing new table as added
  for each statement execute function app_private.check_new_admissions();

create function app_private.check_returning_student() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  perform app_private.check_room(new.institute_id, 0);
  return null;
end
$$;
create trigger admissions_return after update of left_on on admissions
  for each row when (old.left_on is not null and new.left_on is null)
  execute function app_private.check_returning_student();
create trigger memberships_return after update of status on memberships
  for each row when (new.role = 'student' and old.status = 'suspended' and new.status = 'active')
  execute function app_private.check_returning_student();

-- An invitation to someone who was already admitted adds nobody.
create function app_private.check_student_invitation() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1 from admissions where branch_id = new.branch_id and email = new.email and membership_id is null and left_on is null
  ) then
    perform app_private.check_room(new.institute_id, 1);
  end if;
  return null;
end
$$;
create trigger invitations_room after insert on invitations
  for each row when (new.role = 'student') execute function app_private.check_student_invitation();

-- Online payments --------------------------------------------------------------------

create table payment_settings (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null unique references institutes (id),
  -- Empty while online payment is off.
  key_id text check (key_id ~ '^rzp_(test|live)_[A-Za-z0-9]{6,40}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- The secret key, encrypted by the app. Kept apart so that no screen or activity entry can show it.
create table payment_secrets (
  institute_id uuid primary key references institutes (id),
  sealed text not null check (length(sealed) <= 4000),
  updated_at timestamptz not null default now()
);

create type online_purpose as enum ('fee', 'subscription');
-- new: the link is being made. open: it can be paid. closed: it can no longer be paid.
create type online_status as enum ('new', 'open', 'paid', 'closed');

create table online_payments (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references institutes (id),
  purpose online_purpose not null,
  branch_id uuid,
  admission_id uuid,
  plan_id uuid references plans (id),
  months integer check (months in (1, 12)),
  student_limit integer,
  amount_paise bigint not null check (amount_paise >= 100),
  -- The institute's account that the link belongs to.
  key_id text,
  status online_status not null default 'new',
  link_id text unique,
  url text,
  expires_at timestamptz not null,
  next_check_at timestamptz not null default now(),
  checked_at timestamptz,
  -- The provider's number for the payment itself.
  reference text,
  paid_at timestamptz,
  -- Something a person has to look at, such as money that came in after the fee was already paid.
  problem text,
  sorted_at timestamptz,
  sorted_by text references auth."user" (id),
  created_by text not null references auth."user" (id),
  created_at timestamptz not null default now(),
  foreign key (institute_id, branch_id, admission_id) references admissions (institute_id, branch_id, id),
  check (case purpose
    when 'fee' then admission_id is not null and branch_id is not null and plan_id is null
    else admission_id is null and plan_id is not null and months is not null and student_limit is not null end),
  check (status not in ('open', 'paid') or link_id is not null)
);
-- One link at a time, so that nobody pays the same thing twice.
create unique index online_payments_one_fee_idx on online_payments (admission_id)
  where purpose = 'fee' and status in ('new', 'open');
create unique index online_payments_one_subscription_idx on online_payments (institute_id)
  where purpose = 'subscription' and status in ('new', 'open');
create index online_payments_check_idx on online_payments (next_check_at) where status in ('new', 'open');
create index online_payments_problem_idx on online_payments (institute_id) where problem is not null and sorted_at is null;
create index online_payments_paid_idx on online_payments (institute_id, paid_at desc) where purpose = 'subscription' and status = 'paid';

create function app_private.fee_balance(p_admission_id uuid) returns bigint
language sql stable security definer set search_path = public, pg_temp
as $$
  select f.total_paise - f.discount_paise - coalesce((
    select sum(amount_paise) from payments where admission_id = p_admission_id and cancelled_at is null), 0)
  from fee_plans f where f.admission_id = p_admission_id
$$;

-- Tells a student whether to show the button. Test keys move no real money, so only staff can use them.
create function takes_online_payments(p_institute_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select app_private.is_member(p_institute_id) and exists (
    select 1 from payment_settings where institute_id = p_institute_id and key_id like 'rzp_live_%')
$$;

-- Finds the link that is still open, or writes down a new payment for the app to make a link for.
-- An open link that is not the same comes back too, and the app must close it first.
create function start_fee_payment(p_admission_id uuid, p_everything boolean)
returns table (id uuid, status online_status, amount bigint, url text, description text, expires_at timestamptz, same boolean, key_id text, sealed text)
language plpgsql security definer set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  a admissions;
  v_day date;
  v_amount bigint;
  v_key payment_settings;
  o online_payments;
  v_manager boolean;
begin
  select * into a from admissions where admissions.id = p_admission_id;
  v_manager := a.id is not null and app_private.can_manage(a.institute_id, a.branch_id);
  if not v_manager and p_admission_id not in (select app_private.own_admissions()) then
    raise insufficient_privilege;
  end if;
  select * into v_key from payment_settings where institute_id = a.institute_id;
  if v_key.key_id is null or (v_key.key_id like 'rzp_test_%' and not v_manager) then
    raise exception 'not_connected';
  end if;
  -- Takes turns with receipts and with a second click.
  perform 1 from fee_plans where admission_id = a.id for update;
  select (now() at time zone timezone)::date into v_day from institutes where institutes.id = a.institute_id;
  if p_everything then
    v_amount := app_private.fee_balance(a.id);
  else
    -- All that is due by today, or else the next instalment.
    select coalesce(sum(i.amount_paise - i.paid_paise) filter (where i.due_on <= v_day),
                    (array_agg(i.amount_paise - i.paid_paise order by i.due_on))[1]) into v_amount
      from fee_instalments i where i.admission_id = a.id and i.paid_paise < i.amount_paise;
  end if;
  if coalesce(v_amount, 0) < 100 then
    raise exception 'nothing_due';
  end if;

  select * into o from online_payments where admission_id = a.id and purpose = 'fee' and online_payments.status in ('new', 'open');
  if o.status = 'new' then
    if o.created_at > now() - interval '1 minute' then
      raise exception 'link_in_progress';
    end if;
    -- Nobody ever received this link.
    update online_payments set status = 'closed' where online_payments.id = o.id;
    o := null;
  end if;
  if o.id is null then
    insert into online_payments (institute_id, purpose, branch_id, admission_id, amount_paise, key_id, expires_at, created_by)
      values (a.institute_id, 'fee', a.branch_id, a.id, v_amount, v_key.key_id, now() + interval '7 days', app_private.user_id())
      returning * into o;
  end if;
  return query select o.id, o.status, o.amount_paise, o.url, 'Fees for ' || a.admission_no, o.expires_at,
    o.amount_paise = v_amount and o.key_id = v_key.key_id and o.expires_at > now() + interval '10 minutes',
    v_key.key_id, (select s.sealed from payment_secrets s where s.institute_id = a.institute_id);
end
$$;

create function start_subscription_payment(p_institute_id uuid, p_plan_id uuid, p_months integer)
returns table (id uuid, status online_status, amount bigint, url text, description text, expires_at timestamptz, same boolean)
language plpgsql security definer set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  p plans;
  o online_payments;
  v_amount bigint;
begin
  if not app_private.is_owner(p_institute_id) then
    raise insufficient_privilege;
  end if;
  perform 1 from subscriptions where institute_id = p_institute_id for update;
  select * into p from plans where plans.id = p_plan_id and is_active;
  v_amount := case p_months when 1 then p.monthly_paise when 12 then p.yearly_paise end;
  if v_amount is null then
    raise exception 'plan_not_open';
  end if;
  if app_private.student_count(p_institute_id) > p.student_limit then
    raise exception 'plan_too_small';
  end if;
  select * into o from online_payments
    where institute_id = p_institute_id and purpose = 'subscription' and online_payments.status in ('new', 'open');
  if o.status = 'new' then
    if o.created_at > now() - interval '1 minute' then
      raise exception 'link_in_progress';
    end if;
    update online_payments set status = 'closed' where online_payments.id = o.id;
    o := null;
  end if;
  if o.id is null then
    insert into online_payments (institute_id, purpose, plan_id, months, student_limit, amount_paise, expires_at, created_by)
      values (p_institute_id, 'subscription', p.id, p_months, p.student_limit, v_amount, now() + interval '1 day', app_private.user_id())
      returning * into o;
  end if;
  return query select o.id, o.status, o.amount_paise, o.url,
    'Inveon LMS, ' || p.name || case p_months when 1 then ' for 1 month' else ' for 12 months' end, o.expires_at,
    o.plan_id = p.id and o.months = p_months and o.student_limit = p.student_limit and o.amount_paise = v_amount
      and o.expires_at > now() + interval '10 minutes';
end
$$;

-- The rest is for the app itself, after it has heard from the payment provider ------------

create function open_online_payment(p_id uuid, p_link_id text, p_url text) returns void
language sql security definer set search_path = public, pg_temp
as $$
  update online_payments set status = 'open', link_id = p_link_id, url = p_url, next_check_at = now() + interval '1 minute'
  where id = p_id and status = 'new'
$$;

create function close_online_payment(p_id uuid, p_problem text default null) returns void
language sql security definer set search_path = public, pg_temp
as $$
  update online_payments set status = 'closed', problem = left(p_problem, 300) where id = p_id and status in ('new', 'open')
$$;

-- Open links to ask the provider about: every minute in the first hour, then every 10 minutes
-- for a day, then every hour. With an id, only that one, and at most every 3 seconds.
create function claim_online_payments(p_limit integer, p_id uuid default null, p_now timestamptz default now())
returns table (id uuid, purpose online_purpose, link_id text, amount bigint, expires_at timestamptz, unwanted boolean,
  old_key text, key_id text, sealed text)
language sql security definer set search_path = public, pg_temp
as $$
  -- A link that was never finished did not reach anyone.
  update online_payments set status = 'closed' where status = 'new' and created_at < p_now - interval '10 minutes';
  with taken as (
    update online_payments o set checked_at = p_now,
      next_check_at = p_now + case when p_now < o.created_at + interval '1 hour' then interval '1 minute'
                                   when p_now < o.created_at + interval '1 day' then interval '10 minutes'
                                   else interval '1 hour' end
    where o.id in (
      select w.id from online_payments w
      where w.status = 'open' and case when p_id is null then w.next_check_at <= p_now
        else w.id = p_id and (w.checked_at is null or w.checked_at < p_now - interval '3 seconds') end
      order by w.next_check_at limit p_limit for update skip locked
    )
    returning o.*
  )
  select t.id, t.purpose, t.link_id, t.amount_paise, t.expires_at,
         -- The fee was paid another way in the meantime, so the link must go.
         t.purpose = 'fee' and t.amount_paise > coalesce(app_private.fee_balance(t.admission_id), 0),
         -- Set when the institute has changed its account since.
         case when t.key_id is distinct from k.key_id then t.key_id end,
         k.key_id, s.sealed
  from taken t
  left join payment_settings k on k.institute_id = t.institute_id and t.purpose = 'fee'
  left join payment_secrets s on s.institute_id = t.institute_id and t.purpose = 'fee'
$$;

-- Writes the receipt, or extends the subscription. Calling it twice changes nothing.
create function settle_online_payment(p_id uuid, p_amount bigint, p_reference text, p_method text, p_paid_at timestamptz) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  o online_payments;
  s subscriptions;
  v_zone text;
  v_day date;
  v_left integer;
  v_monthly bigint;
begin
  select * into o from online_payments where id = p_id for update;
  if o.id is null or o.status = 'paid' then
    return;
  end if;
  if p_amount is distinct from o.amount_paise then
    raise exception 'wrong_amount';
  end if;
  select timezone into v_zone from institutes where id = o.institute_id;
  v_day := least(p_paid_at, now()) at time zone v_zone;

  if o.purpose = 'fee' then
    begin
      insert into payments (id, institute_id, branch_id, admission_id, amount_paise, method, reference, paid_on)
        values (o.id, o.institute_id, o.branch_id, o.admission_id, o.amount_paise, p_method::payment_method, left(p_reference, 100), v_day);
    exception when raise_exception then
      -- The money is there, but the fees no longer have room for it. Staff decide what to do.
      o.problem := case sqlerrm when 'more_than_due' then 'more_than_due' else 'no_receipt' end;
    end;
  else
    select * into s from subscriptions where institute_id = o.institute_id for update;
    v_monthly := o.amount_paise / o.months;
    v_left := greatest(s.until - v_day + 1, 0);
    update subscriptions set
      plan_id = o.plan_id, student_limit = o.student_limit, monthly_paise = v_monthly, note = null, updated_at = now(),
      until = case
        when s.plan_id = o.plan_id and v_left > 0 then (s.until + 1 + make_interval(months => o.months))::date - 1
        -- Unused days move to the new plan for what they were worth. Days of the trial move as they are.
        else (v_day + make_interval(months => o.months))::date - 1
          + case when s.plan_id is null then v_left else floor(v_left * s.monthly_paise::numeric / v_monthly)::integer end
      end
    where id = s.id;
  end if;
  update online_payments set status = 'paid', reference = p_reference, paid_at = p_paid_at, problem = o.problem where id = o.id;
end
$$;

-- What the page after paying may show to anyone who has the link's own number.
create function online_payment_result(p_id uuid)
returns table (status online_status, purpose online_purpose, amount bigint, institute text, slug text, url text)
language sql stable security definer set search_path = public, pg_temp
as $$
  select o.status, o.purpose, o.amount_paise, i.name, i.slug, case when o.status = 'open' then o.url end
  from online_payments o join institutes i on i.id = o.institute_id where o.id = p_id
$$;

create function sort_online_payment(p_id uuid) returns void
language sql security definer set search_path = public, pg_temp
as $$
  update online_payments set sorted_at = now(), sorted_by = app_private.user_id()
  where id = p_id and problem is not null and sorted_at is null and branch_id in (select app_private.managed_branches())
$$;

-- A receipt that nobody typed in ---------------------------------------------------------

alter table payments alter column received_by drop not null;

create or replace function app_private.write_receipt() returns trigger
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
  -- Without a person it comes from settle_online_payment. The policies let nobody else do that.
  new.received_by := app_private.user_id();
  new.received_by_name := coalesce((select name from auth."user" where id = new.received_by), 'Online payment');
  new.cancel_reason := null;
  new.cancelled_by := null;
  new.cancelled_at := null;
  new.created_at := now();
  return new;
end
$$;

-- Emails to owners about their subscription -------------------------------------------------

create function queue_subscription_notices(p_now timestamptz default now()) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  insert into messages (institute_id, kind, channel, recipient, name, details, dedupe_key, next_try_at)
  select s.institute_id, 'subscription', 'email', u.email, u.name,
         jsonb_build_object('until', s.until, 'trial', s.plan_id is null, 'ended', s.until < d.today),
         'subscription:' || s.institute_id || ':' || s.until || ':' || (s.until - d.today) || ':' || u.id, p_now
  from subscriptions s
  join institutes i on i.id = s.institute_id
  cross join lateral (select (p_now at time zone i.timezone)::date as today, (p_now at time zone i.timezone)::time as clock) d
  join memberships m on m.institute_id = s.institute_id and m.role = 'owner' and m.status = 'active'
  join auth."user" u on u.id = m.user_id
  -- A week before, a day before, and the day after the last day.
  where s.until - d.today in (7, 1, -1) and d.clock between '09:00' and '21:00'
    and exists (select 1 from plans where is_active)
  on conflict (dedupe_key) do nothing;
end
$$;

-- What Inveon's staff may do ------------------------------------------------------------------

create function inveon_institutes(p_search text, p_limit integer, p_offset integer)
returns table (id uuid, name text, created_at timestamptz, plan text, until date, ended boolean, student_limit integer, students integer)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
#variable_conflict use_column
begin
  if not app_private.is_inveon() then
    raise insufficient_privilege;
  end if;
  return query
    select x.*, app_private.student_count(x.id) from (
      select i.id, i.name, i.created_at, p.name as plan, s.until, s.until < (now() at time zone i.timezone)::date as ended, s.student_limit
      from institutes i join subscriptions s on s.institute_id = i.id left join plans p on p.id = s.plan_id
      where position(lower(btrim(p_search)) in lower(i.name)) > 0
      order by s.until, i.name, i.id limit p_limit offset p_offset
    ) x;
end
$$;

-- Contact details and numbers only, never students. The institute sees in its activity who looked.
create function inveon_open_institute(p_id uuid)
returns table (id uuid, name text, phone text, email text, created_at timestamptz, owners text, branches integer, students integer,
  plan_id uuid, plan text, student_limit integer, until date, note text)
language plpgsql security definer set search_path = public, pg_temp
as $$
#variable_conflict use_column
begin
  if not app_private.is_inveon() then
    raise insufficient_privilege;
  end if;
  insert into audit_log (institute_id, actor_user_id, action, entity_type, entity_id, changes)
    select i.id, app_private.user_id(), 'created', 'support_visit', i.id, '{"support": true}' from institutes i
    where i.id = p_id and not exists (
      select 1 from audit_log l where l.institute_id = p_id and l.entity_type = 'support_visit'
        and l.actor_user_id = app_private.user_id() and l.created_at > now() - interval '1 hour');
  return query
    select i.id, i.name, i.phone, i.email, i.created_at,
           (select string_agg(u.name || ' (' || u.email || ')', ', ' order by u.name) from memberships m join auth."user" u on u.id = m.user_id
            where m.institute_id = i.id and m.role = 'owner' and m.status = 'active'),
           (select count(*)::integer from branches b where b.institute_id = i.id and b.is_active),
           app_private.student_count(i.id), s.plan_id, p.name, s.student_limit, s.until, s.note
    from institutes i join subscriptions s on s.institute_id = i.id left join plans p on p.id = s.plan_id
    where i.id = p_id;
end
$$;

-- For a bank transfer, a longer trial or a special arrangement.
create function inveon_set_subscription(p_id uuid, p_plan_id uuid, p_student_limit integer, p_until date, p_note text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not app_private.is_inveon() then
    raise insufficient_privilege;
  end if;
  update subscriptions set
    plan_id = p_plan_id, student_limit = p_student_limit, until = p_until, note = p_note, updated_at = now(),
    monthly_paise = coalesce((select monthly_paise from plans where id = p_plan_id), 0)
  where institute_id = p_id;
end
$$;

-- The numbers an institute's own managers see.
create function subscription_use(p_institute_id uuid) returns integer
language sql stable security definer set search_path = public, pg_temp
as $$ select case when app_private.is_owner(p_institute_id) then app_private.student_count(p_institute_id) end $$;

create function am_inveon_staff() returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select app_private.is_inveon() $$;

-- Who may see and change what ------------------------------------------------------------------

alter table inveon_staff enable row level security;
alter table plans enable row level security;
alter table trial_settings enable row level security;
alter table subscriptions enable row level security;
alter table payment_settings enable row level security;
alter table payment_secrets enable row level security;
alter table online_payments enable row level security;

create policy plans_read on plans for select to lms_app using (app_private.user_id() is not null);
create policy plans_insert on plans for insert to lms_app with check (app_private.is_inveon());
create policy plans_update on plans for update to lms_app using (app_private.is_inveon());
create policy trial_settings_read on trial_settings for select to lms_app using (app_private.is_inveon());
create policy trial_settings_update on trial_settings for update to lms_app using (app_private.is_inveon());

create policy subscriptions_read on subscriptions for select to lms_app
  using (
    institute_id in (select app_private.owned_institutes())
    or institute_id in (select b.institute_id from branches b where b.id in (select app_private.administered_branches()))
  );

create policy payment_settings_own on payment_settings for all to lms_app
  using (institute_id in (select app_private.owned_institutes()))
  with check (institute_id in (select app_private.owned_institutes()));
create policy payment_settings_read on payment_settings for select to lms_app
  using (institute_id in (select b.institute_id from branches b where b.id in (select app_private.administered_branches())));
create policy payment_secrets_own on payment_secrets for all to lms_app
  using (institute_id in (select app_private.owned_institutes()))
  with check (institute_id in (select app_private.owned_institutes()));

create policy online_payments_read on online_payments for select to lms_app
  using (
    branch_id in (select app_private.managed_branches())
    or admission_id in (select app_private.own_admissions())
    or (purpose = 'subscription' and (institute_id in (select app_private.owned_institutes()) or (select app_private.is_inveon())))
  );

grant select, insert on plans to lms_app;
grant update (name, student_limit, monthly_paise, yearly_paise, is_active, updated_at) on plans to lms_app;
grant select on trial_settings to lms_app;
grant update (days, student_limit, updated_at) on trial_settings to lms_app;
grant select on subscriptions, online_payments to lms_app;
grant select, insert on payment_settings to lms_app;
grant update (key_id, updated_at) on payment_settings to lms_app;
-- The app can see that a secret is saved, but only the functions above can read it.
grant select (institute_id, updated_at), insert, update (sealed, updated_at) on payment_secrets to lms_app;

create trigger subscriptions_audit after update of plan_id, student_limit, until on subscriptions
  for each row execute function app_private.record_change('subscription', 'plans', 'plan_id');
create trigger payment_settings_audit after insert or update of key_id on payment_settings
  for each row execute function app_private.record_change('payment_settings');

revoke execute on all functions in schema public, app_private from public;
grant execute on function
  app_private.is_inveon(),
  takes_online_payments(uuid), start_fee_payment(uuid, boolean), start_subscription_payment(uuid, uuid, integer),
  open_online_payment(uuid, text, text), close_online_payment(uuid, text), claim_online_payments(integer, uuid, timestamptz),
  settle_online_payment(uuid, bigint, text, text, timestamptz), online_payment_result(uuid), sort_online_payment(uuid),
  queue_subscription_notices(timestamptz),
  inveon_institutes(text, integer, integer), inveon_open_institute(uuid),
  inveon_set_subscription(uuid, uuid, integer, date, text), subscription_use(uuid), am_inveon_staff()
  to lms_app;

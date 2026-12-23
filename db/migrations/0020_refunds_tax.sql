-- Refunds, GST on receipts, receipts by email, institute logos, and Inveon's own invoices.
--
-- Fees include GST, so turning GST on changes no fee. A receipt shows how much of it is tax, as it was
-- on that day. A refund gives back part of one receipt and has its own number. Like a receipt it is
-- never edited, only cancelled.

-- GST ---------------------------------------------------------------------------------

create function app_private.valid_gstin(p_gstin text) returns boolean
language sql immutable
as $$ select p_gstin ~ '^[0-3][0-9][A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$' $$;

create table tax_settings (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null unique references institutes (id),
  is_on boolean not null default false,
  legal_name text not null check (length(btrim(legal_name)) between 2 and 200),
  rate numeric(4, 2) not null default 18 check (rate > 0 and rate <= 40),
  sac text not null default '999293' check (sac ~ '^\d{4,8}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- A business has one GST number in each state, so it belongs to the branch.
alter table branches add column gstin text check (app_private.valid_gstin(gstin));
grant update (gstin) on branches to lms_app;

create or replace function app_private.guard_branch_update() returns trigger
language plpgsql
as $$
begin
  if (new.is_active is distinct from old.is_active or new.gstin is distinct from old.gstin)
     and app_private.user_id() is not null
     and not app_private.is_owner(old.institute_id) then
    raise exception 'owner_only' using errcode = '42501';
  end if;
  return new;
end
$$;

-- The state of the student when it is not the state of the branch. The first two digits of a GST number.
alter table fee_plans add column tax_state text check (tax_state ~ '^\d{2}$');
grant update (tax_state) on fee_plans to lms_app;

alter table payments
  add column gstin text, add column legal_name text, add column sac text, add column place_of_supply text,
  add column gst_rate numeric(4, 2),
  add column taxable_paise bigint, add column cgst_paise bigint, add column sgst_paise bigint, add column igst_paise bigint,
  add constraint payments_tax_check check (gstin is null or taxable_paise + cgst_paise + sgst_paise + igst_paise = amount_paise);

-- The two halves of the tax are always equal, so an odd paisa stays with the fee.
create function app_private.split_tax(p_amount bigint, p_rate numeric, p_same_state boolean,
  out taxable bigint, out cgst bigint, out sgst bigint, out igst bigint)
language sql immutable
as $$
  select p_amount - 2 * h.half, case when p_same_state then h.half else 0 end, case when p_same_state then h.half else 0 end,
         case when p_same_state then 0 else 2 * h.half end
  from (select round((p_amount - p_amount * 100 / (100 + p_rate)) / 2)::bigint as half) h
$$;

-- Refunds -------------------------------------------------------------------------------

-- new: still to be sent to the payment provider. sent: on its way. failed: somebody has to look at it.
create type refund_status as enum ('new', 'sent', 'done', 'failed');

create table refunds (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  branch_id uuid not null,
  admission_id uuid not null,
  -- Empty when money came in online that no receipt could be made for.
  payment_id uuid references payments (id),
  online_payment_id uuid references online_payments (id),
  amount_paise bigint not null check (amount_paise > 0),
  reason text not null check (length(btrim(reason)) between 2 and 200),
  -- Whether the fees became less by the same amount, as for someone who leaves.
  lowers_fees boolean not null,
  refunded_on date not null,
  method payment_method not null,
  reference text check (length(reference) <= 100),
  number integer not null,
  refund_no text not null,
  student_name text not null,
  gst_rate numeric(4, 2),
  taxable_paise bigint, cgst_paise bigint, sgst_paise bigint, igst_paise bigint,
  status refund_status not null,
  provider_id text,
  problem text check (length(problem) <= 300),
  tries integer not null default 0,
  next_try_at timestamptz not null default now(),
  made_by text not null references auth."user" (id),
  made_by_name text not null,
  cancel_reason text check (length(btrim(cancel_reason)) between 2 and 200),
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (branch_id, number),
  foreign key (institute_id, branch_id, admission_id) references admissions (institute_id, branch_id, id),
  check (payment_id is not null or online_payment_id is not null),
  check ((cancelled_at is null) = (cancel_reason is null)),
  -- Money that a provider has sent back cannot be unsent.
  check (cancelled_at is null or provider_id is null)
);
create index refunds_payment_idx on refunds (payment_id);
create index refunds_admission_idx on refunds (admission_id);
create index refunds_branch_day_idx on refunds (branch_id, refunded_on);
create index refunds_waiting_idx on refunds (next_try_at) where status in ('new', 'sent') and cancelled_at is null;
create unique index refunds_one_extra_idx on refunds (online_payment_id) where payment_id is null and cancelled_at is null;

-- What a student has paid, without cancelled receipts and without what was given back.
create function app_private.paid_total(p_admission_id uuid) returns bigint
language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce((select sum(amount_paise) from payments where admission_id = p_admission_id and cancelled_at is null), 0)::bigint
       - coalesce((select sum(amount_paise) from refunds where admission_id = p_admission_id and payment_id is not null and cancelled_at is null), 0)::bigint
$$;

create or replace function app_private.fee_balance(p_admission_id uuid) returns bigint
language sql stable security definer set search_path = public, pg_temp
as $$
  select f.total_paise - f.discount_paise - app_private.paid_total(p_admission_id)
  from fee_plans f where f.admission_id = p_admission_id
$$;

create or replace function app_private.guard_fee_plan() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if new.total_paise - new.discount_paise < app_private.paid_total(new.admission_id) then
    raise exception 'less_than_paid';
  end if;
  return new;
end
$$;

create or replace view fee_instalments with (security_invoker) as
  select i.institute_id, i.branch_id, i.admission_id, i.position, i.due_on, i.amount_paise,
         least(i.amount_paise, greatest(0, coalesce(p.paid, 0) - coalesce(r.refunded, 0) - i.before))::bigint as paid_paise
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
  ) p on p.admission_id = i.admission_id
  left join (
    select admission_id, sum(amount_paise) as refunded from refunds where payment_id is not null and cancelled_at is null group by admission_id
  ) r on r.admission_id = i.admission_id;

create or replace function app_private.write_receipt() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_net bigint;
  v_paid bigint;
  v_state text;
  v_branch branches;
  v_tax tax_settings;
begin
  -- The lock makes two payments for the same student take turns.
  select total_paise - discount_paise, tax_state into v_net, v_state from fee_plans where admission_id = new.admission_id for update;
  if v_net is null then
    raise exception 'fees_not_set';
  end if;
  v_paid := app_private.paid_total(new.admission_id);
  if v_paid + new.amount_paise > v_net then
    raise exception 'more_than_due';
  end if;
  if new.paid_on > app_private.local_now(new.institute_id)::date then
    raise exception 'paid_in_future';
  end if;

  select * into v_branch from branches where id = new.branch_id for no key update;
  select coalesce(max(number), 0) + 1 into new.number from payments where branch_id = new.branch_id;
  new.receipt_no := v_branch.code || '-R' || lpad(new.number::text, greatest(4, length(new.number::text)), '0');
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

  new.gstin := null; new.legal_name := null; new.sac := null; new.place_of_supply := null; new.gst_rate := null;
  new.taxable_paise := null; new.cgst_paise := null; new.sgst_paise := null; new.igst_paise := null;
  select * into v_tax from tax_settings where institute_id = new.institute_id and is_on;
  if v_tax.id is not null and v_branch.gstin is not null then
    new.gstin := v_branch.gstin;
    new.legal_name := v_tax.legal_name;
    new.sac := v_tax.sac;
    new.gst_rate := v_tax.rate;
    new.place_of_supply := coalesce(v_state, left(v_branch.gstin, 2));
    select taxable, cgst, sgst, igst into new.taxable_paise, new.cgst_paise, new.sgst_paise, new.igst_paise
      from app_private.split_tax(new.amount_paise, v_tax.rate, new.place_of_supply = left(v_branch.gstin, 2));
  end if;
  return new;
end
$$;

create or replace function app_private.cancel_receipt() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if old.cancelled_at is not null then
    raise exception 'already_cancelled';
  end if;
  if exists (select 1 from refunds where payment_id = old.id and cancelled_at is null) then
    raise exception 'has_refund';
  end if;
  new.cancelled_by := app_private.user_id();
  new.cancelled_at := now();
  return new;
end
$$;

-- Takes an amount off a list of instalments, from the last one backwards.
create function app_private.cut_instalments(p_list jsonb, p_amount bigint) returns jsonb
language sql immutable
as $$
  select coalesce(jsonb_agg(jsonb_build_object('due_on', x.item ->> 'due_on', 'amount', x.kept) order by x.position) filter (where x.kept > 0), '[]')
  from (
    select e.item, e.position, least((e.item ->> 'amount')::bigint, greatest(0,
      sum((e.item ->> 'amount')::bigint) over () - p_amount
      - coalesce(sum((e.item ->> 'amount')::bigint) over (order by e.position rows between unbounded preceding and 1 preceding), 0))) as kept
    from jsonb_array_elements(p_list) with ordinality as e (item, position)
  ) x
$$;

create function app_private.next_refund_no(p_branch_id uuid, out number integer, out refund_no text)
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_code text;
begin
  select code into v_code from branches where id = p_branch_id for no key update;
  select coalesce(max(r.number), 0) + 1 into number from refunds r where r.branch_id = p_branch_id;
  refund_no := v_code || '-C' || lpad(number::text, greatest(4, length(number::text)), '0');
end
$$;

-- Gives back all or part of one receipt. The page chooses the id, so sending a form twice makes one refund.
-- With p_online the app sends the money back the way it came.
create function make_refund(p_id uuid, p_payment_id uuid, p_amount bigint, p_reason text, p_lowers_fees boolean,
  p_online boolean, p_on date, p_method payment_method, p_reference text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  p payments;
  v_day date;
  v_name text;
  v_number record;
  v_tax record;
begin
  select * into p from payments where id = p_payment_id;
  if p.id is null or not app_private.can(p.institute_id, p.branch_id, 'fees') then
    raise insufficient_privilege;
  end if;
  if exists (select 1 from refunds where id = p_id and payment_id = p_payment_id) then
    return;
  end if;
  -- Takes turns with receipts and other refunds of the same student.
  perform 1 from fee_plans where admission_id = p.admission_id for update;
  select * into p from payments where id = p_payment_id;
  if p.cancelled_at is not null then
    raise exception 'already_cancelled';
  end if;
  if p_amount <= 0 or p_amount > p.amount_paise - coalesce((select sum(amount_paise) from refunds where payment_id = p.id and cancelled_at is null), 0) then
    raise exception 'more_than_paid';
  end if;
  v_day := app_private.local_now(p.institute_id)::date;
  if not p_online and (p_on > v_day or p_on < p.paid_on) then
    raise exception 'refund_day';
  end if;
  if p_online and not exists (
    select 1 from online_payments o join payment_settings k on k.institute_id = o.institute_id and k.key_id = o.key_id
    where o.id = p.id and o.status = 'paid') then
    raise exception 'not_online';
  end if;
  select name into v_name from auth."user" where id = app_private.user_id();
  select * into v_number from app_private.next_refund_no(p.branch_id);
  select * into v_tax from app_private.split_tax(p_amount, p.gst_rate, p.igst_paise = 0);
  insert into refunds (id, institute_id, branch_id, admission_id, payment_id, online_payment_id, amount_paise, reason, lowers_fees,
      refunded_on, method, reference, number, refund_no, student_name, gst_rate, taxable_paise, cgst_paise, sgst_paise, igst_paise,
      status, made_by, made_by_name)
    values (p_id, p.institute_id, p.branch_id, p.admission_id, p.id, case when p_online then p.id end, p_amount, btrim(p_reason), p_lowers_fees,
      case when p_online then v_day else p_on end, case when p_online then 'online' else p_method end, case when not p_online then p_reference end,
      v_number.number, v_number.refund_no, p.student_name, p.gst_rate,
      case when p.gstin is not null then v_tax.taxable end, case when p.gstin is not null then v_tax.cgst end,
      case when p.gstin is not null then v_tax.sgst end, case when p.gstin is not null then v_tax.igst end,
      case when p_online then 'new' else 'done' end::refund_status, app_private.user_id(), v_name);
  if p_lowers_fees then
    update fee_plans set
      discount_paise = discount_paise + p_amount,
      discount_reason = left(concat_ws(', ', discount_reason, 'refund ' || v_number.refund_no), 200),
      instalments = app_private.cut_instalments(instalments, p_amount), updated_at = now()
    where admission_id = p.admission_id;
  end if;
end
$$;

-- Sends back money that came in online after the fees had no more room for it.
create function refund_extra_payment(p_online_payment_id uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  o online_payments;
  v_id uuid;
  v_number record;
begin
  select * into o from online_payments where id = p_online_payment_id for update;
  if o.id is null or o.purpose <> 'fee' or not app_private.can(o.institute_id, o.branch_id, 'fees') then
    raise insufficient_privilege;
  end if;
  if o.status <> 'paid' or o.problem is null or o.sorted_at is not null
     or not exists (select 1 from payment_settings where institute_id = o.institute_id and key_id = o.key_id) then
    raise exception 'not_online';
  end if;
  select * into v_number from app_private.next_refund_no(o.branch_id);
  insert into refunds (institute_id, branch_id, admission_id, online_payment_id, amount_paise, reason, lowers_fees, refunded_on, method,
      number, refund_no, student_name, status, made_by, made_by_name)
    select o.institute_id, o.branch_id, o.admission_id, o.id, o.amount_paise, 'Paid more than the fees', false,
           app_private.local_now(o.institute_id)::date, 'online', v_number.number, v_number.refund_no, a.name, 'new', u.id, u.name
    from admissions a, auth."user" u where a.id = o.admission_id and u.id = app_private.user_id()
    returning id into v_id;
  update online_payments set sorted_at = now(), sorted_by = app_private.user_id() where id = o.id;
  return v_id;
end
$$;

-- For a refund that the provider refused: try again, or say that the money went back another way.
create function sort_refund(p_id uuid, p_method payment_method, p_reference text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  r refunds;
begin
  select * into r from refunds where id = p_id for update;
  if r.id is null or not app_private.can(r.institute_id, r.branch_id, 'fees') then
    raise insufficient_privilege;
  end if;
  if r.status <> 'failed' or r.cancelled_at is not null then
    raise exception 'refund_changed';
  end if;
  if p_method is null then
    update refunds set status = 'new', problem = null, provider_id = null, tries = tries + 1, next_try_at = now() where id = r.id;
  else
    update refunds set status = 'done', problem = null, provider_id = null, method = p_method, reference = p_reference,
      refunded_on = app_private.local_now(r.institute_id)::date where id = r.id;
  end if;
end
$$;

-- Only for one that was written down by mistake. Money that a provider has sent is really gone.
create function cancel_refund(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  r refunds;
  v_last integer;
begin
  select * into r from refunds where id = p_id;
  if r.id is null or not app_private.can(r.institute_id, r.branch_id, 'fees') then
    raise insufficient_privilege;
  end if;
  perform 1 from fee_plans where admission_id = r.admission_id for update;
  select * into r from refunds where id = p_id for update;
  if r.cancelled_at is not null or r.payment_id is null or r.status not in ('done', 'failed') or (r.status = 'done' and r.method = 'online') then
    raise exception 'refund_changed';
  end if;
  if r.lowers_fees then
    select jsonb_array_length(instalments) - 1 into v_last from fee_plans where admission_id = r.admission_id;
    update fee_plans set
      discount_paise = discount_paise - r.amount_paise,
      discount_reason = case when discount_paise > r.amount_paise then discount_reason end,
      instalments = case when v_last < 0
        then jsonb_build_array(jsonb_build_object('due_on', app_private.local_now(institute_id)::date, 'amount', r.amount_paise))
        else jsonb_set(instalments, array[v_last::text, 'amount'], to_jsonb((instalments -> v_last ->> 'amount')::bigint + r.amount_paise)) end,
      updated_at = now()
    where admission_id = r.admission_id and discount_paise >= r.amount_paise;
    if not found then
      raise exception 'fees_changed';
    end if;
  elsif app_private.paid_total(r.admission_id) + r.amount_paise > (select total_paise - discount_paise from fee_plans where admission_id = r.admission_id) then
    raise exception 'fees_changed';
  end if;
  update refunds set cancel_reason = btrim(p_reason), cancelled_at = now(), provider_id = null where id = r.id;
end
$$;

-- For the app itself: refunds to send, and those on their way to ask about.
create function claim_refunds(p_limit integer, p_id uuid default null, p_now timestamptz default now())
returns table (id uuid, attempt integer, provider_id text, payment_reference text, amount bigint, refund_no text, key_id text, sealed text)
language sql security definer set search_path = public, pg_temp
as $$
  with taken as (
    update refunds r set next_try_at = p_now + case when r.status = 'new' then interval '5 minutes'
                                                    when p_now < r.created_at + interval '1 day' then interval '1 hour' else interval '6 hours' end
    where r.id in (
      select w.id from refunds w
      where w.status in ('new', 'sent') and w.cancelled_at is null and w.method = 'online' and (w.next_try_at <= p_now and p_id is null or w.id = p_id)
      order by w.next_try_at limit p_limit for update skip locked)
    returning r.*
  )
  select t.id, t.tries, t.provider_id, o.reference, t.amount_paise, t.refund_no,
         case when k.key_id = o.key_id then k.key_id end, s.sealed
  from taken t join online_payments o on o.id = t.online_payment_id
  left join payment_settings k on k.institute_id = t.institute_id
  left join payment_secrets s on s.institute_id = t.institute_id
$$;

create function finish_refund(p_id uuid, p_provider_id text, p_status refund_status, p_problem text) returns void
language sql security definer set search_path = public, pg_temp
as $$
  update refunds set status = p_status, provider_id = coalesce(p_provider_id, provider_id), problem = left(p_problem, 300)
  where id = p_id and status in ('new', 'sent')
$$;

-- Receipts and refunds by email ------------------------------------------------------------

alter table message_settings add column receipts boolean not null default false;
grant update (receipts) on message_settings to lms_app;

-- An online payment always gets its receipt by email. For the others the owner decides.
create function app_private.queue_receipt() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_new jsonb := to_jsonb(new);
begin
  insert into messages (institute_id, branch_id, admission_id, kind, channel, recipient, name, details, dedupe_key)
  select a.institute_id, a.branch_id, a.id, case tg_table_name when 'payments' then 'receipt' else 'refund' end::message_kind, 'email', a.email, a.name,
         jsonb_build_object('number', coalesce(v_new ->> 'receipt_no', v_new ->> 'refund_no'), 'amount', new.amount_paise,
           'on', coalesce(v_new ->> 'paid_on', v_new ->> 'refunded_on'), 'balance', app_private.fee_balance(a.id),
           'tax', new.cgst_paise + new.sgst_paise + new.igst_paise, 'gstin', v_new ->> 'gstin',
           'payment', coalesce(v_new ->> 'payment_id', new.id::text), 'has_login', a.membership_id is not null),
         tg_table_name || ':' || new.id
  from admissions a
  where a.id = new.admission_id and a.email is not null
    and (new.method = 'online' or v_new ->> 'received_by' is null and tg_table_name = 'payments'
      or exists (select 1 from message_settings where institute_id = a.institute_id and receipts))
  on conflict (dedupe_key) do nothing;
  return null;
end
$$;
create trigger payments_email after insert on payments for each row execute function app_private.queue_receipt();
create trigger refunds_email after insert or update of status on refunds
  for each row when (new.status = 'done') execute function app_private.queue_receipt();

-- Logos --------------------------------------------------------------------------------------

alter table institutes add column logo_at timestamptz;
create table institute_logos (
  institute_id uuid primary key references institutes (id),
  type text not null check (type in ('image/png', 'image/jpeg', 'image/webp')),
  data bytea not null check (octet_length(data) between 1 and 300000)
);
create function set_logo(p_institute_id uuid, p_type text, p_data bytea) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not app_private.is_owner(p_institute_id) then
    raise insufficient_privilege;
  end if;
  if p_data is null then
    delete from institute_logos where institute_id = p_institute_id;
  else
    insert into institute_logos values (p_institute_id, p_type, p_data)
      on conflict (institute_id) do update set type = excluded.type, data = excluded.data;
  end if;
  update institutes set logo_at = case when p_data is not null then now() end, updated_at = now() where id = p_institute_id;
end
$$;
-- A logo is public, like the name on the enquiry page.
create function get_logo(p_institute_id uuid) returns table (type text, data bytea)
language sql stable security definer set search_path = public, pg_temp
as $$ select type, data from institute_logos where institute_id = p_institute_id $$;

-- Where the logo of an enquiry form's institute is. The version in the address lets browsers keep the picture.
create function app_private.logo_path(p_institute_id uuid) returns text
language sql stable security definer set search_path = public, pg_temp
as $$
  select '/api/logo/' || id || '?v=' || extract(epoch from logo_at)::bigint from institutes where id = p_institute_id and logo_at is not null
$$;
create function get_form_logo(p_code text) returns text
language sql stable security definer set search_path = public, pg_temp
as $$ select app_private.logo_path(institute_id) from enquiry_forms where code = p_code and is_active $$;

-- Inveon's invoices to institutes ---------------------------------------------------------------

create table inveon_details (
  only_row boolean primary key default true check (only_row),
  legal_name text check (length(btrim(legal_name)) between 2 and 200),
  address text check (length(address) <= 500),
  gstin text check (app_private.valid_gstin(gstin)),
  rate numeric(4, 2) not null default 18 check (rate > 0 and rate <= 40),
  sac text not null default '997331' check (sac ~ '^\d{4,8}$'),
  updated_at timestamptz not null default now()
);
insert into inveon_details default values;

create table subscription_invoices (
  id uuid primary key references online_payments (id),
  institute_id uuid not null references institutes (id),
  number integer not null unique,
  invoice_no text not null,
  invoiced_on date not null,
  seller jsonb not null,
  buyer jsonb not null,
  description text not null,
  amount_paise bigint not null,
  gst_rate numeric(4, 2),
  taxable_paise bigint, cgst_paise bigint, sgst_paise bigint, igst_paise bigint,
  created_at timestamptz not null default now()
);

create function app_private.write_invoice() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_us inveon_details;
  v_number integer;
  v_gstin text;
begin
  select * into v_us from inveon_details for update;
  -- Until Inveon has given its details, there is nothing to put on an invoice.
  if v_us.legal_name is null then
    return null;
  end if;
  select coalesce(max(number), 0) + 1 into v_number from subscription_invoices;
  select gstin into v_gstin from branches where institute_id = new.institute_id and gstin is not null order by created_at limit 1;
  insert into subscription_invoices (id, institute_id, number, invoice_no, invoiced_on, seller, buyer, description, amount_paise,
      gst_rate, taxable_paise, cgst_paise, sgst_paise, igst_paise)
    select new.id, i.id, v_number, 'INV-' || lpad(v_number::text, greatest(4, length(v_number::text)), '0'),
           (coalesce(new.paid_at, now()) at time zone i.timezone)::date,
           jsonb_build_object('name', v_us.legal_name, 'address', v_us.address, 'gstin', v_us.gstin, 'sac', v_us.sac),
           jsonb_build_object('name', coalesce((select legal_name from tax_settings where institute_id = i.id), i.name), 'address', i.address, 'gstin', v_gstin),
           'Inveon LMS, ' || (select name from plans where id = new.plan_id) || case new.months when 1 then ', 1 month' else ', 12 months' end,
           new.amount_paise, case when v_us.gstin is not null then v_us.rate end,
           case when v_us.gstin is not null then t.taxable end, case when v_us.gstin is not null then t.cgst end,
           case when v_us.gstin is not null then t.sgst end, case when v_us.gstin is not null then t.igst end
    from institutes i,
         app_private.split_tax(new.amount_paise, v_us.rate, coalesce(left(v_gstin, 2) = left(v_us.gstin, 2), true)) t
    where i.id = new.institute_id;
  return null;
end
$$;
create trigger online_payments_invoice after update of status on online_payments
  for each row when (new.purpose = 'subscription' and new.status = 'paid' and old.status <> 'paid')
  execute function app_private.write_invoice();

-- Who may see and change what ---------------------------------------------------------------------

alter table tax_settings enable row level security;
alter table refunds enable row level security;
alter table institute_logos enable row level security;
alter table inveon_details enable row level security;
alter table subscription_invoices enable row level security;

create policy tax_settings_read on tax_settings for select to lms_app
  using (institute_id in (select institute_id from branches where id in (select app_private.branches_for('fees')))
    or institute_id in (select app_private.owned_institutes()));
create policy tax_settings_insert on tax_settings for insert to lms_app with check (app_private.is_owner(institute_id));
create policy tax_settings_update on tax_settings for update to lms_app using (app_private.is_owner(institute_id));
grant select, insert on tax_settings to lms_app;
grant update (is_on, legal_name, rate, sac, updated_at) on tax_settings to lms_app;

create policy refunds_read on refunds for select to lms_app
  using (branch_id in (select app_private.branches_for('fees')) or admission_id in (select app_private.own_admissions()));
grant select on refunds to lms_app;

create policy inveon_details_read on inveon_details for select to lms_app using ((select app_private.is_inveon()));
create policy inveon_details_update on inveon_details for update to lms_app using ((select app_private.is_inveon()));
grant select on inveon_details to lms_app;
grant update (legal_name, address, gstin, rate, sac, updated_at) on inveon_details to lms_app;
create policy subscription_invoices_read on subscription_invoices for select to lms_app
  using (institute_id in (select app_private.owned_institutes()) or (select app_private.is_inveon()));
grant select on subscription_invoices to lms_app;

create trigger refunds_audit after insert on refunds
  for each row execute function app_private.record_change('refund', 'admissions', 'admission_id');
create trigger refunds_cancel_audit after update on refunds
  for each row when (new.cancelled_at is distinct from old.cancelled_at) execute function app_private.record_change('refund', 'admissions', 'admission_id');
create trigger tax_settings_audit after insert or update on tax_settings
  for each row execute function app_private.record_change('tax_settings');

revoke execute on all functions in schema public, app_private from public;
grant execute on function
  app_private.valid_gstin(text), make_refund(uuid, uuid, bigint, text, boolean, boolean, date, payment_method, text), refund_extra_payment(uuid),
  sort_refund(uuid, payment_method, text), cancel_refund(uuid, text), claim_refunds(integer, uuid, timestamptz),
  finish_refund(uuid, text, refund_status, text), set_logo(uuid, text, bytea), get_logo(uuid), get_form_logo(text)
  to lms_app;

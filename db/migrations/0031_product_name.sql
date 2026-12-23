-- The product is now called IIMS. Payment pages and new invoices for a subscription say so. Invoices already
-- given out keep the words they were given with.

create or replace function start_subscription_payment(p_institute_id uuid, p_plan_id uuid, p_months integer)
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
    'IIMS, ' || p.name || case p_months when 1 then ' for 1 month' else ' for 12 months' end, o.expires_at,
    o.plan_id = p.id and o.months = p_months and o.student_limit = p.student_limit and o.amount_paise = v_amount
      and o.expires_at > now() + interval '10 minutes';
end
$$;

create or replace function app_private.write_invoice() returns trigger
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
           'IIMS, ' || (select name from plans where id = new.plan_id) || case new.months when 1 then ', 1 month' else ', 12 months' end,
           new.amount_paise, case when v_us.gstin is not null then v_us.rate end,
           case when v_us.gstin is not null then t.taxable end, case when v_us.gstin is not null then t.cgst end,
           case when v_us.gstin is not null then t.sgst end, case when v_us.gstin is not null then t.igst end
    from institutes i,
         app_private.split_tax(new.amount_paise, v_us.rate, coalesce(left(v_gstin, 2) = left(v_us.gstin, 2), true)) t
    where i.id = new.institute_id;
  return null;
end
$$;

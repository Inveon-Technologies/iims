-- Offers for people who have enquired.
--
-- An offer is shown on the enquiry form and can be sent to people with an open enquiry who agreed
-- to it. Every such message has a link with which they can stop the offers.

alter type message_kind add value 'offer';

create table offers (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  -- Without a branch or course, the offer is for all of them.
  branch_id uuid,
  course_id uuid,
  name text not null check (length(btrim(name)) between 2 and 120),
  details text check (length(details) <= 1000),
  starts_on date not null,
  ends_on date not null check (ends_on >= starts_on),
  on_form boolean not null default true,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (institute_id, id),
  foreign key (institute_id) references institutes (id),
  foreign key (institute_id, branch_id) references branches (institute_id, id),
  foreign key (institute_id, course_id) references courses (institute_id, id)
);
create index offers_institute_idx on offers (institute_id, ends_on);

-- Offers are only for people who said yes. The code is the secret part of the link that stops them.
alter table enquiries
  add column offers_ok boolean not null default false,
  add column stop_code text not null unique default replace(gen_random_uuid()::text, '-', '');
grant update (offers_ok) on enquiries to lms_app;

alter table messages
  add column enquiry_id uuid,
  add foreign key (institute_id, branch_id, enquiry_id) references enquiries (institute_id, branch_id, id);
create index messages_enquiry_idx on messages (enquiry_id) where enquiry_id is not null;

alter table offers enable row level security;
-- An offer without a branch is made by the owner, and every branch admin can use it.
create policy offers_read on offers for select to lms_app
  using (case when branch_id is null
    then institute_id in (select institute_id from branches where id in (select app_private.managed_branches()))
      or institute_id in (select app_private.owned_institutes())
    else branch_id in (select app_private.managed_branches()) end);
create policy offers_insert on offers for insert to lms_app
  with check (case when branch_id is null then app_private.is_owner(institute_id)
    else app_private.can_manage(institute_id, branch_id) and app_private.is_active_branch(branch_id) end);
create policy offers_update on offers for update to lms_app
  using (case when branch_id is null then app_private.is_owner(institute_id) else app_private.can_manage(institute_id, branch_id) end);
grant select, insert on offers to lms_app;
grant update (name, details, starts_on, ends_on, on_form, is_active, updated_at) on offers to lms_app;

create trigger offers_audit after insert or update on offers
  for each row execute function app_private.record_change('offer');

-- Sending -------------------------------------------------------------------------

-- Writes the messages of an offer for the chosen people and returns how many people get one.
-- Nobody gets the same offer twice, and nothing goes out between 9 at night and 9 in the morning.
create function send_offer(p_offer_id uuid, p_enquiry_ids uuid[]) returns integer
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_offer offers;
  v_now timestamp;
  v_zone text;
  v_send_at timestamptz := now();
  v_whatsapp boolean;
  v_count integer;
begin
  select * into v_offer from offers where id = p_offer_id;
  if v_offer.id is null then
    raise insufficient_privilege;
  end if;
  v_now := app_private.local_now(v_offer.institute_id);
  if not v_offer.is_active or v_now::date not between v_offer.starts_on and v_offer.ends_on then
    raise exception 'offer_over';
  end if;
  if cardinality(p_enquiry_ids) > 500 then
    raise exception 'too_many_people';
  end if;
  select timezone into v_zone from institutes where id = v_offer.institute_id;
  if v_now::time >= '21:00' then
    v_send_at := (v_now::date + 1 + time '09:00') at time zone v_zone;
  elsif v_now::time < '09:00' then
    v_send_at := (v_now::date + time '09:00') at time zone v_zone;
  end if;
  if (v_send_at at time zone v_zone)::date > v_offer.ends_on then
    raise exception 'offer_over';
  end if;
  v_whatsapp := exists (select 1 from message_settings s join whatsapp_tokens w on w.institute_id = s.institute_id
                        where s.institute_id = v_offer.institute_id and s.whatsapp_phone_id is not null);

  with added as (
    insert into messages (institute_id, branch_id, enquiry_id, kind, channel, recipient, name, details, dedupe_key, next_try_at)
    select e.institute_id, e.branch_id, e.id, 'offer', c.channel, c.recipient, e.name,
           jsonb_build_object('offer', v_offer.name, 'text', v_offer.details, 'ends_on', v_offer.ends_on, 'stop', e.stop_code),
           'offer:' || v_offer.id || ':' || e.id || ':' || c.channel, v_send_at
    from enquiries e
    cross join lateral (values
      ('email'::message_channel, e.email), ('whatsapp', case when v_whatsapp then e.phone end)
    ) as c (channel, recipient)
    where e.id = any (p_enquiry_ids) and e.institute_id = v_offer.institute_id
      and e.branch_id in (select app_private.managed_branches())
      and (v_offer.branch_id is null or e.branch_id = v_offer.branch_id)
      and e.status = 'open' and e.offers_ok and c.recipient is not null
    on conflict (dedupe_key) do nothing
    returning enquiry_id
  )
  select count(distinct enquiry_id) into v_count from added;
  return v_count;
end
$$;

-- For everyone with the same phone number at the institute, because one person can enquire twice.
create function app_private.stop_offers_for(p_institute_id uuid, p_phone_key text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  update messages m set status = 'failed', problem = 'This person asked for no more offers.'
    from enquiries e
    where e.id = m.enquiry_id and e.institute_id = p_institute_id and e.phone_key = p_phone_key
      and m.kind = 'offer' and m.status = 'queued';
  update enquiries set offers_ok = false, updated_at = now()
    where institute_id = p_institute_id and phone_key = p_phone_key and offers_ok;
end
$$;

-- What the page behind the link shows.
create function get_offer_choice(p_code text) returns table (institute_name text, brand_color text, offers_ok boolean)
language sql stable security definer set search_path = public, pg_temp
as $$
  select i.name, i.brand_color, e.offers_ok from enquiries e join institutes i on i.id = e.institute_id where e.stop_code = p_code
$$;

create function stop_offers(p_code text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_enquiry enquiries;
begin
  select * into v_enquiry from enquiries where stop_code = p_code;
  if v_enquiry.id is not null then
    perform app_private.stop_offers_for(v_enquiry.institute_id, v_enquiry.phone_key);
  end if;
end
$$;

-- The public form ---------------------------------------------------------------------

drop function get_enquiry_form(text);
create function get_enquiry_form(p_code text)
returns table (institute_name text, brand_color text, branch_name text, address text, phone text,
               course_name text, courses jsonb, offers jsonb)
language sql stable security definer set search_path = public, pg_temp
as $$
  select i.name, i.brand_color, b.name, b.address, b.phone, c.name,
    case when f.course_id is null then coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name) order by o.name)
      from courses o where o.institute_id = f.institute_id and o.is_active
    ), '[]') else '[]' end,
    coalesce((
      select jsonb_agg(jsonb_build_object('name', o.name, 'details', o.details, 'ends_on', o.ends_on, 'course', oc.name) order by o.ends_on, o.name)
      from offers o left join courses oc on oc.id = o.course_id
      where o.institute_id = f.institute_id and o.is_active and o.on_form
        and (now() at time zone i.timezone)::date between o.starts_on and o.ends_on
        and (o.branch_id is null or o.branch_id = f.branch_id)
        and (o.course_id is null or f.course_id is null or o.course_id = f.course_id)
    ), '[]')
  from enquiry_forms f
  join institutes i on i.id = f.institute_id
  join branches b on b.id = f.branch_id
  left join courses c on c.id = f.course_id
  where f.code = p_code and f.is_active and b.is_active and (f.course_id is null or c.is_active)
$$;

-- Same as before, and now also keeps whether the visitor wants offers.
drop function submit_enquiry(text, text, text, text, uuid, text, boolean);
create function submit_enquiry(
  p_code text, p_name text, p_phone text, p_email text, p_course_id uuid, p_message text, p_from_qr boolean, p_offers_ok boolean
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
  insert into enquiries (institute_id, branch_id, course_id, form_id, name, phone, email, message, source, next_call_on, offers_ok)
  values (v_form.institute_id, v_form.branch_id, coalesce(v_form.course_id, p_course_id), v_form.id,
          btrim(p_name), p_phone, p_email, p_message,
          case when p_from_qr then 'qr_code' else 'online_form' end::enquiry_source, v_today, p_offers_ok);
end
$$;

revoke execute on all functions in schema public, app_private from public;
grant execute on function
  send_offer(uuid, uuid[]), get_offer_choice(text), stop_offers(text),
  get_enquiry_form(text), submit_enquiry(text, text, text, text, uuid, text, boolean, boolean)
  to lms_app;

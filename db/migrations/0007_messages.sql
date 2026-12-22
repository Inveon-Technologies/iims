-- Reminders by email and WhatsApp.
--
-- The app wakes up every minute. It asks the database to write down the messages that are
-- due, then takes them one by one and sends them. The unique dedupe_key means the same
-- reminder is never written twice, however often the app asks or restarts.

create type message_kind as enum ('fee_due', 'missed_class', 'call_list', 'test');
create type message_channel as enum ('email', 'whatsapp');
create type message_status as enum ('queued', 'sending', 'sent', 'failed');

-- WhatsApp may only be used with a person's agreement, so it starts off.
alter table admissions
  add column email_ok boolean not null default true,
  add column whatsapp_ok boolean not null default false;
grant update (email_ok, whatsapp_ok) on admissions to lms_app;

-- Nothing is sent until the owner turns it on.
create table message_settings (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null unique references institutes (id),
  -- Days from the due date: -3 is three days before, 7 is a week after.
  fee_days smallint[] not null default '{}' check (fee_days <@ '{-7,-3,0,3,7,15}'::smallint[]),
  missed_class boolean not null default false,
  call_list boolean not null default false,
  send_at time not null default '09:00' check (send_at between '08:00' and '20:00'),
  whatsapp_phone_id text check (whatsapp_phone_id ~ '^\d{5,30}$'),
  whatsapp_language text not null default 'en' check (whatsapp_language ~ '^[a-z]{2,3}(_[A-Z]{2})?$'),
  -- The last day whose fee reminders and call lists are written down.
  daily_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- The access token, encrypted by the app. Kept apart so that no screen or activity entry can show it.
create table whatsapp_tokens (
  institute_id uuid primary key references institutes (id),
  sealed text not null check (length(sealed) <= 4000),
  updated_at timestamptz not null default now()
);

create table messages (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references institutes (id),
  branch_id uuid,
  admission_id uuid,
  kind message_kind not null,
  channel message_channel not null,
  recipient text not null,
  name text not null,
  details jsonb not null default '{}',
  dedupe_key text not null unique,
  status message_status not null default 'queued',
  attempts integer not null default 0,
  next_try_at timestamptz not null default now(),
  problem text check (length(problem) <= 300),
  provider_id text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  foreign key (institute_id, branch_id) references branches (institute_id, id),
  foreign key (institute_id, branch_id, admission_id) references admissions (institute_id, branch_id, id)
);
create index messages_waiting_idx on messages (next_try_at) where status in ('queued', 'sending');
create index messages_institute_idx on messages (institute_id, created_at desc);
create index messages_branch_idx on messages (branch_id, created_at desc);
create index class_sessions_closed_idx on class_sessions (closed_at);

-- A changed choice counts from today, so the day is looked at again.
create function app_private.recheck_day() returns trigger
language plpgsql set search_path = public, pg_temp
as $$
begin
  new.daily_on := null;
  return new;
end
$$;
create trigger message_settings_recheck before update of fee_days, call_list, send_at on message_settings
  for each row execute function app_private.recheck_day();

-- Writing messages down --------------------------------------------------------

-- WhatsApp goes to the parent when there is a number for one, and otherwise to the student.
create function app_private.queue_for_student(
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
  where a.id = p_admission_id and c.recipient is not null
  on conflict (dedupe_key) do nothing
$$;

-- p_now lets the tests choose the moment.
create function queue_messages(p_now timestamptz default now()) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  s record;
begin
  -- Once a day for each institute: fees, and the calls that staff should make.
  for s in
    select ms.*, (p_now at time zone i.timezone)::date as today,
           ms.whatsapp_phone_id is not null and exists (select 1 from whatsapp_tokens w where w.institute_id = i.id) as whatsapp
    from message_settings ms join institutes i on i.id = ms.institute_id
    where ms.daily_on is distinct from (p_now at time zone i.timezone)::date
      and (p_now at time zone i.timezone)::time between ms.send_at and '21:00'
      and (cardinality(ms.fee_days) > 0 or ms.call_list)
    for update of ms skip locked
  loop
    perform app_private.queue_for_student(
      a.id, 'fee_due', 'fee:' || a.id || ':' || f.due_on || ':' || (s.today - f.due_on),
      jsonb_build_object('amount', f.amount_paise - f.paid_paise, 'due_on', f.due_on, 'overdue', f.due_on < s.today),
      s.whatsapp, p_now)
    from fee_instalments f
    join admissions a on a.id = f.admission_id
    left join memberships m on m.id = a.membership_id
    where f.institute_id = s.institute_id and f.paid_paise < f.amount_paise
      and s.today - f.due_on = any (s.fee_days)
      and m.status is distinct from 'suspended';

    if s.call_list then
      insert into messages (institute_id, branch_id, kind, channel, recipient, name, details, dedupe_key, next_try_at)
      select b.institute_id, b.id, 'call_list', 'email', u.email, u.name,
             jsonb_build_object('count', e.count, 'branch', b.name),
             'calls:' || b.id || ':' || u.id || ':' || s.today, p_now
      from branches b
      join (
        select branch_id, count(*) from enquiries
        where institute_id = s.institute_id and status = 'open' and next_call_on <= s.today group by branch_id
      ) e on e.branch_id = b.id
      join memberships m on m.institute_id = b.institute_id and m.status = 'active' and (
        (m.role = 'branch_admin' and m.branch_id = b.id)
        -- A branch without an admin of its own is looked after by the owner.
        or (m.role = 'owner' and not exists (
          select 1 from memberships x where x.branch_id = b.id and x.role = 'branch_admin' and x.status = 'active'))
      )
      join auth."user" u on u.id = m.user_id
      where b.institute_id = s.institute_id and b.is_active
      on conflict (dedupe_key) do nothing;
    end if;
    update message_settings set daily_on = s.today where id = s.id;
  end loop;

  -- Missed classes, 15 minutes after the class is finished, so that a wrong mark can be corrected first.
  -- A class that ends late at night is reported the next morning.
  for s in
    select t.id as attendance_id, t.name, t.membership_id, t.institute_id, t.branch_id, a.id as admission_id,
           u.email, jsonb_build_object('batch', b.name, 'held_on', c.held_on) as details,
           ms.whatsapp_phone_id is not null and exists (select 1 from whatsapp_tokens w where w.institute_id = i.id) as whatsapp
    from class_sessions c
    join message_settings ms on ms.institute_id = c.institute_id and ms.missed_class
    join institutes i on i.id = c.institute_id
    join attendance t on t.session_id = c.id and t.status = 'absent'
    join batches b on b.id = c.batch_id
    join memberships m on m.id = t.membership_id and m.status = 'active'
    join auth."user" u on u.id = m.user_id
    left join lateral (
      select * from admissions x where x.membership_id = t.membership_id
      order by (x.course_id = b.course_id) desc, x.admitted_on desc limit 1
    ) a on true
    where c.closed_at between p_now - interval '24 hours' and p_now - interval '15 minutes'
      and c.held_on >= (p_now at time zone i.timezone)::date - 1
      and (p_now at time zone i.timezone)::time between '08:00' and '21:00'
      and not exists (select 1 from messages x where x.dedupe_key like 'missed:' || t.id || ':%')
  loop
    if s.admission_id is not null then
      perform app_private.queue_for_student(s.admission_id, 'missed_class', 'missed:' || s.attendance_id, s.details, s.whatsapp, p_now);
    else
      -- Someone invited straight into the branch has a login but no admission form.
      insert into messages (institute_id, branch_id, kind, channel, recipient, name, details, dedupe_key, next_try_at)
      values (s.institute_id, s.branch_id, 'missed_class', 'email', s.email, s.name,
              s.details || '{"has_login": true}', 'missed:' || s.attendance_id || ':email', p_now)
      on conflict (dedupe_key) do nothing;
    end if;
  end loop;
end
$$;

-- Sending ----------------------------------------------------------------------

-- Takes some waiting messages. If the app stops halfway, they are free again after 10 minutes.
create function claim_messages(p_limit integer, p_now timestamptz default now())
returns table (
  id uuid, institute_id uuid, kind message_kind, channel message_channel, recipient text, name text, details jsonb, attempts integer,
  institute text, slug text, reply_to text, phone_id text, language text, sealed text
)
language sql security definer set search_path = public, pg_temp
as $$
  with taken as (
    update messages set status = 'sending', attempts = messages.attempts + 1, next_try_at = p_now + interval '10 minutes'
    where messages.id in (
      select w.id from messages w where w.status in ('queued', 'sending') and w.next_try_at <= p_now
      order by w.next_try_at limit p_limit for update skip locked
    )
    returning messages.*
  )
  select t.id, t.institute_id, t.kind, t.channel, t.recipient, t.name, t.details, t.attempts,
         i.name, i.slug, i.email, s.whatsapp_phone_id, s.whatsapp_language, w.sealed
  from taken t
  join institutes i on i.id = t.institute_id
  left join message_settings s on s.institute_id = t.institute_id
  left join whatsapp_tokens w on w.institute_id = t.institute_id and t.channel = 'whatsapp'
$$;

-- Without a problem the message is sent. With one, it is tried again when p_retry_at is given.
create function finish_message(p_id uuid, p_provider_id text, p_problem text, p_retry_at timestamptz) returns void
language sql security definer set search_path = public, pg_temp
as $$
  update messages set
    status = case when p_problem is null then 'sent' when p_retry_at is null then 'failed' else 'queued' end::message_status,
    sent_at = case when p_problem is null then now() end,
    provider_id = p_provider_id, problem = left(p_problem, 300),
    next_try_at = coalesce(p_retry_at, next_try_at)
  where id = p_id and status = 'sending'
$$;

-- What people may do ------------------------------------------------------------

create function retry_message(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  update messages set status = 'queued', attempts = 0, next_try_at = now(), problem = null
  where id = p_id and status = 'failed'
    and case when branch_id is null then institute_id in (select app_private.owned_institutes())
        else branch_id in (select app_private.managed_branches()) end;
end
$$;

-- A test email goes to the owner's own address. A test WhatsApp message goes to the number they type.
create function send_test_message(p_institute_id uuid, p_channel message_channel, p_phone text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not app_private.is_owner(p_institute_id) then
    raise insufficient_privilege;
  end if;
  if (select count(*) from messages where institute_id = p_institute_id and kind = 'test' and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'too_many_tests';
  end if;
  insert into messages (institute_id, kind, channel, recipient, name, dedupe_key)
    select p_institute_id, 'test', p_channel, case p_channel when 'email' then email else p_phone end, name,
           'test:' || gen_random_uuid()
    from auth."user" where id = app_private.user_id();
end
$$;

alter table message_settings enable row level security;
alter table whatsapp_tokens enable row level security;
alter table messages enable row level security;

create policy message_settings_own on message_settings for all to lms_app
  using (institute_id in (select app_private.owned_institutes()))
  with check (institute_id in (select app_private.owned_institutes()));
create policy whatsapp_tokens_own on whatsapp_tokens for all to lms_app
  using (institute_id in (select app_private.owned_institutes()))
  with check (institute_id in (select app_private.owned_institutes()));
create policy messages_read on messages for select to lms_app
  using (
    branch_id in (select app_private.managed_branches())
    or (branch_id is null and institute_id in (select app_private.owned_institutes()))
  );

grant select, insert on message_settings to lms_app;
grant update (fee_days, missed_class, call_list, send_at, whatsapp_phone_id, whatsapp_language, updated_at)
  on message_settings to lms_app;
-- The app can see that a token is saved, but only claim_messages can read it.
grant select (institute_id, updated_at), insert, update (sealed, updated_at) on whatsapp_tokens to lms_app;
grant select on messages to lms_app;

create trigger message_settings_audit
  after insert or update of fee_days, missed_class, call_list, send_at, whatsapp_phone_id, whatsapp_language on message_settings
  for each row execute function app_private.record_change('message_settings');

revoke execute on all functions in schema public, app_private from public;
grant execute on function
  queue_messages(timestamptz), claim_messages(integer, timestamptz), finish_message(uuid, text, text, timestamptz),
  retry_message(uuid), send_test_message(uuid, message_channel, text)
  to lms_app;

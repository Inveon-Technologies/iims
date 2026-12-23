-- The phone app: notifications on Android and iPhone, and people deleting their own account.

alter type message_channel add value 'push';

-- Where a person's notifications go. One phone belongs to whoever signed in on it last.
create table push_devices (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references auth."user" (id) on delete cascade,
  token text not null unique check (token ~ '^Expo(nent)?PushToken\[[^]]{1,200}\]$'),
  platform text not null check (platform in ('android', 'ios')),
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now()
);
create index push_devices_user_idx on push_devices (user_id, seen_at desc);

alter table push_devices enable row level security;
create policy push_devices_own on push_devices for select to lms_app using (user_id = app_private.user_id());
grant select on push_devices to lms_app;

-- Called each time the app opens, because the address of a phone can change.
create function save_push_device(p_token text, p_platform text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if app_private.user_id() is null then
    raise insufficient_privilege;
  end if;
  insert into push_devices (user_id, token, platform) values (app_private.user_id(), p_token, p_platform)
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, seen_at = now();
  delete from push_devices where id in (
    select id from push_devices where user_id = app_private.user_id() order by seen_at desc offset 10
  );
end
$$;

-- When someone signs out, their phone gets no more of their messages.
create function forget_push_device(p_token text) returns void
language sql security definer set search_path = public, pg_temp
as $$ delete from push_devices where token = p_token and user_id = app_private.user_id() $$;

-- Reminders on the phone ------------------------------------------------------------

alter table messages add column user_id text references auth."user" (id);

-- Each reminder to someone who has the app also goes to their phone. It follows the email or WhatsApp
-- message, so the owner's settings and the person's own choice count here too.
create function app_private.queue_push() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_user text;
begin
  if new.admission_id is not null then
    select m.user_id into v_user from admissions a join memberships m on m.id = a.membership_id where a.id = new.admission_id;
  else
    select id into v_user from auth."user" where email = new.recipient;
  end if;
  if exists (select 1 from push_devices where user_id = v_user) then
    insert into messages (institute_id, branch_id, admission_id, user_id, kind, channel, recipient, name, details, dedupe_key, next_try_at)
    values (new.institute_id, new.branch_id, new.admission_id, v_user, new.kind, 'push', 'the phone app', new.name, new.details,
            regexp_replace(new.dedupe_key, ':(email|whatsapp)$', '') || ':push', new.next_try_at)
    on conflict (dedupe_key) do nothing;
  end if;
  return null;
end
$$;
create trigger messages_push after insert on messages
  for each row when (new.channel::text <> 'push' and new.kind::text in ('fee_due', 'missed_class', 'call_list'))
  execute function app_private.queue_push();

-- For the sender only. A phone that has not opened the app for half a year is left out.
create function message_devices(p_message_id uuid) returns table (token text)
language sql stable security definer set search_path = public, pg_temp
as $$
  select d.token from messages m join push_devices d on d.user_id = m.user_id
  where m.id = p_message_id and m.status = 'sending' and d.seen_at > now() - interval '180 days'
$$;

-- The app was removed from this phone.
create function drop_push_device(p_message_id uuid, p_token text) returns void
language sql security definer set search_path = public, pg_temp
as $$
  delete from push_devices d using messages m
  where m.id = p_message_id and m.status = 'sending' and d.user_id = m.user_id and d.token = p_token
$$;

-- Deleting an account ----------------------------------------------------------------

-- Removes the login and what belongs to the person alone. What an institute must keep, such as receipts,
-- marks and attendance, stays with that institute. The empty user row stays because those records point to it.
create function delete_my_account() returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_user text := app_private.user_id();
  v_email text;
begin
  select email into v_email from auth."user" where id = v_user for update;
  if v_email is null then
    raise insufficient_privilege;
  end if;
  -- Nobody could run the institute any more.
  if exists (
    select 1 from memberships o
    where o.user_id = v_user and o.role = 'owner' and o.status = 'active'
      and exists (select 1 from memberships x where x.institute_id = o.institute_id and x.user_id <> v_user and x.status = 'active')
      and not exists (
        select 1 from memberships x
        where x.institute_id = o.institute_id and x.user_id <> v_user and x.role = 'owner' and x.status = 'active')
  ) then
    raise exception 'only_owner';
  end if;

  delete from selfies where membership_id in (select id from memberships where user_id = v_user);
  update member_phones set is_active = false, updated_at = now()
    where is_active and membership_id in (select id from memberships where user_id = v_user);
  update memberships set status = 'suspended', updated_at = now() where user_id = v_user and status = 'active';
  update invitations set revoked_at = now() where email = lower(v_email) and accepted_at is null and revoked_at is null;
  delete from inveon_staff where user_id = v_user;
  delete from push_devices where user_id = v_user;
  delete from notice_reads where user_id = v_user;

  delete from auth.session where user_id = v_user;
  delete from auth.account where user_id = v_user;
  delete from auth.two_factor where user_id = v_user;
  delete from auth.verification where value = v_user or identifier = v_email;
  update auth."user" set name = 'Deleted account', email = 'deleted-' || id || '@deleted.invalid',
    email_verified = false, image = null, two_factor_enabled = false, updated_at = now() where id = v_user;
end
$$;

revoke execute on all functions in schema public, app_private from public;
grant execute on function
  save_push_device(text, text), forget_push_device(text), message_devices(uuid), drop_push_device(uuid, text), delete_my_account()
  to lms_app;

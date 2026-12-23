-- Fingerprint machines on the wall.
--
-- The machine keeps the fingerprints. It sends only a person's number on the machine and the
-- time, and no print ever reaches this system. Its protocol has no password: a machine is
-- known by its serial number alone. So what it reports waits for approval like every scan.
-- A time that arrives late, after a network failure, keeps the moment the finger was placed.

create table machines (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  branch_id uuid not null,
  name text not null check (length(btrim(name)) between 2 and 60),
  serial text not null constraint machines_serial_key unique check (serial ~ '^[A-Z0-9_-]{5,40}$'),
  is_active boolean not null default true,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  unique (branch_id, id),
  foreign key (institute_id, branch_id) references branches (institute_id, id)
);

-- Each branch numbers its people by itself, because each machine starts at 1.
create table machine_numbers (
  id uuid primary key default gen_random_uuid(),
  membership_id uuid not null unique,
  institute_id uuid not null,
  branch_id uuid not null,
  number text not null check (number ~ '^[A-Za-z1-9][A-Za-z0-9]{0,23}$'),
  name text not null,
  created_at timestamptz not null default now(),
  constraint machine_numbers_number_key unique (branch_id, number),
  foreign key (institute_id, branch_id) references branches (institute_id, id),
  foreign key (branch_id, membership_id) references memberships (branch_id, id)
);

-- What the machines sent, as they sent it.
create table machine_punches (
  id bigint generated always as identity primary key,
  institute_id uuid not null,
  branch_id uuid not null,
  machine_id uuid not null,
  number text not null,
  punched_at timestamptz not null,
  received_at timestamptz not null default now(),
  result text not null check (result in ('recorded', 'unknown', 'repeat', 'no_class', 'clock')),
  -- A machine sends a batch again until it hears that it arrived.
  unique (machine_id, number, punched_at),
  foreign key (branch_id, machine_id) references machines (branch_id, id)
);
create index machine_punches_number_idx on machine_punches (branch_id, number, punched_at);
create index machine_punches_received_idx on machine_punches (received_at);

-- A machine gives its own time. Everything else about a scan stays as it was. ------------------------------

create or replace function app_private.write_attendance() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_session class_sessions;
  v_now timestamp := app_private.local_now(new.institute_id);
  v_marked timestamp;
  v_starts time;
begin
  -- The lock makes a late scan and the end of the class take turns.
  select * into v_session from class_sessions where id = new.session_id for share;
  if not exists (
    select 1 from batch_members bm join memberships m on m.id = bm.membership_id
    where bm.batch_id = new.batch_id and bm.membership_id = new.membership_id and bm.is_active
      and m.status = 'active' and m.role = 'student'
  ) then
    raise exception 'not_in_batch';
  end if;
  new.name := app_private.member_name(new.membership_id);
  if new.method <> 'machine' then
    new.marked_at := now();
  end if;
  new.flags := '{}';
  new.distance_m := null;
  if new.method = 'manual' then
    if new.status = 'waiting' then
      raise exception 'decision_missing';
    end if;
    new.selfie_id := null;
    new.decided_by := app_private.user_id();
    new.decided_at := now();
    return new;
  end if;

  if v_session.closed_at is not null or v_session.held_on <> v_now::date then
    raise exception 'class_closed';
  end if;
  new.status := 'waiting';
  new.decided_by := null;
  new.decided_at := null;
  if new.method <> 'machine' then
    new.distance_m := app_private.distance_from_branch(new.branch_id, new.latitude, new.longitude);
    new.flags := app_private.evidence_flags(
      new.branch_id, new.membership_id, new.method, new.distance_m, new.accuracy_m, new.latitude is not null and new.longitude is not null
    );
  end if;
  select starts_at into v_starts from batches where id = new.batch_id;
  select new.marked_at at time zone timezone into v_marked from institutes where id = new.institute_id;
  if v_marked > v_session.held_on + v_starts + interval '15 minutes' then
    new.flags := new.flags || 'late'::text;
  end if;
  return new;
end
$$;

create or replace function app_private.write_punch() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_last punch_kind;
begin
  -- The lock makes two taps of the same person take turns.
  perform 1 from memberships
    where id = new.membership_id and status = 'active' and role in ('teacher', 'branch_admin', 'team') for no key update;
  if not found then
    raise exception 'not_staff';
  end if;
  new.name := app_private.member_name(new.membership_id);
  new.flags := '{}';
  new.distance_m := null;
  if new.method = 'manual' then
    if new.punched_at > now() or new.punched_at < now() - interval '62 days' then
      raise exception 'time_not_allowed';
    end if;
    new.selfie_id := null;
    new.status := 'approved';
    new.decided_by := app_private.user_id();
    new.decided_at := now();
  else
    new.status := 'waiting';
    new.decided_by := null;
    new.decided_at := null;
    if new.method <> 'machine' then
      new.punched_at := now();
      new.distance_m := app_private.distance_from_branch(new.branch_id, new.latitude, new.longitude);
      new.flags := app_private.evidence_flags(
        new.branch_id, new.membership_id, new.method, new.distance_m, new.accuracy_m, new.latitude is not null and new.longitude is not null
      );
    end if;
  end if;
  select (new.punched_at at time zone timezone)::date into new.day from institutes where id = new.institute_id;
  if new.method <> 'manual' then
    select kind into v_last from staff_punches
      where membership_id = new.membership_id and day = new.day and status <> 'declined' and punched_at <= new.punched_at
      order by punched_at desc limit 1;
    if new.method = 'machine' then
      -- The in and out keys of a machine are rarely pressed, so the order of the day decides.
      new.kind := case when v_last = 'in' then 'out' else 'in' end;
    elsif new.kind = coalesce(v_last, 'out') then
      raise exception 'already_punched';
    end if;
  end if;
  return new;
end
$$;

-- Nobody can claim that a machine saw them.
drop policy attendance_insert_own on attendance;
create policy attendance_insert_own on attendance for insert to lms_app
  with check (method in ('selfie', 'fingerprint') and membership_id in (select app_private.own_memberships()));
drop policy staff_punches_insert_own on staff_punches;
create policy staff_punches_insert_own on staff_punches for insert to lms_app
  with check (method in ('selfie', 'fingerprint') and membership_id in (select app_private.own_memberships()));

-- From a number and a time to attendance --------------------------------------------------------------------

-- Whether a time belongs to a class: from an hour before it starts until it ends. A class that is
-- held at another hour than planned counts from the moment the teacher opened it.
create function app_private.in_class_time(p_session class_sessions, p_at timestamptz) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select p_at between least(x.starts, p_session.created_at) - interval '1 hour'
                  and greatest(x.ends, p_session.created_at + (b.ends_at - b.starts_at))
  from batches b join institutes i on i.id = b.institute_id
  cross join lateral (
    select (p_session.held_on + b.starts_at) at time zone i.timezone as starts, (p_session.held_on + b.ends_at) at time zone i.timezone as ends
  ) x
  where b.id = p_session.batch_id
$$;

create function app_private.use_punch(p_branch_id uuid, p_number text, p_at timestamptz) returns text
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  m memberships;
  v_count integer;
begin
  if p_at > now() + interval '5 minutes' then
    return 'clock';
  end if;
  select x.* into m from machine_numbers n join memberships x on x.id = n.membership_id
    where n.branch_id = p_branch_id and n.number = p_number and x.status = 'active';
  if m.id is null then
    return 'unknown';
  end if;
  if m.role <> 'student' then
    -- Many people touch the glass twice.
    if exists (select 1 from staff_punches where membership_id = m.id and status <> 'declined'
               and punched_at between p_at - interval '2 minutes' and p_at + interval '2 minutes') then
      return 'repeat';
    end if;
    insert into staff_punches (institute_id, branch_id, membership_id, kind, method, status, punched_at, day, name, flags)
      values (m.institute_id, m.branch_id, m.id, 'in', 'machine', 'waiting', p_at, p_at::date, '', '{}');
    return 'recorded';
  end if;
  insert into attendance (institute_id, branch_id, batch_id, session_id, membership_id, method, status, marked_at, name, flags)
    select s.institute_id, s.branch_id, s.batch_id, s.id, m.id, 'machine', 'waiting', p_at, '', '{}'
    from class_sessions s join batch_members bm on bm.batch_id = s.batch_id and bm.membership_id = m.id and bm.is_active
    where s.closed_at is null and s.held_on = app_private.local_now(m.institute_id)::date and app_private.in_class_time(s, p_at)
    on conflict on constraint attendance_once do nothing;
  get diagnostics v_count = row_count;
  return case when v_count > 0 then 'recorded' else 'no_class' end;
end
$$;

-- Students often come before the teacher opens the class.
create function app_private.add_early_punches() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  x record;
begin
  for x in
    select distinct on (n.membership_id) p.id, n.membership_id, p.punched_at
    from batch_members bm
    join memberships m on m.id = bm.membership_id and m.status = 'active' and m.role = 'student'
    join machine_numbers n on n.membership_id = m.id
    join machine_punches p on p.branch_id = n.branch_id and p.number = n.number and p.result in ('recorded', 'no_class')
    where bm.batch_id = new.batch_id and bm.is_active and p.punched_at > now() - interval '1 day' and app_private.in_class_time(new, p.punched_at)
    order by n.membership_id, p.punched_at
  loop
    insert into attendance (institute_id, branch_id, batch_id, session_id, membership_id, method, status, marked_at, name, flags)
      values (new.institute_id, new.branch_id, new.batch_id, new.id, x.membership_id, 'machine', 'waiting', x.punched_at, '', '{}')
      on conflict on constraint attendance_once do nothing;
    update machine_punches set result = 'recorded' where id = x.id;
  end loop;
  return null;
end
$$;
create trigger class_sessions_early after insert on class_sessions
  for each row execute function app_private.add_early_punches();

-- Called by the machines ------------------------------------------------------------------------------------

create function machine_seen(p_serial text) returns boolean
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  update machines set last_seen_at = now() where serial = upper(p_serial) and is_active;
  return found;
end
$$;

-- Takes [{"number": "12", "at": "2026-12-23 09:01:10"}] in the local time of the institute.
-- Answers false for a machine that nobody has added.
create function receive_punches(p_serial text, p_punches jsonb) returns boolean
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  k machines;
  x record;
  v_id bigint;
begin
  -- The lock makes a batch that is sent twice at once take turns.
  update machines set last_seen_at = now() where serial = upper(p_serial) and is_active returning * into k;
  if k.id is null then
    return false;
  end if;
  for x in
    select distinct ltrim(e ->> 'number', '0') as number, (e ->> 'at')::timestamp at time zone i.timezone as at
    from jsonb_array_elements(p_punches) e, institutes i where i.id = k.institute_id
    order by 2
  loop
    -- A machine that worked elsewhere first sends its whole past.
    continue when x.number = '' or x.at < k.created_at - interval '5 minutes' or x.at < now() - interval '62 days';
    v_id := null;
    insert into machine_punches (institute_id, branch_id, machine_id, number, punched_at, result)
      values (k.institute_id, k.branch_id, k.id, x.number, x.at, 'unknown') on conflict do nothing returning id into v_id;
    if v_id is not null then
      update machine_punches set result = app_private.use_punch(k.branch_id, x.number, x.at) where id = v_id;
    end if;
  end loop;
  return true;
end
$$;

-- Gives a person their number, or takes it away when the number is null. Times that came before count then.
create function set_machine_number(p_membership_id uuid, p_number text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  m memberships;
  x record;
begin
  select * into m from memberships where id = p_membership_id and branch_id is not null;
  if m.id is null or not app_private.can_manage(m.institute_id, m.branch_id) then
    raise insufficient_privilege;
  end if;
  if p_number is null then
    delete from machine_numbers where membership_id = m.id;
    return;
  end if;
  insert into machine_numbers (membership_id, institute_id, branch_id, number, name)
    values (m.id, m.institute_id, m.branch_id, ltrim(p_number, '0'), app_private.member_name(m.id))
    on conflict (membership_id) do update set number = excluded.number;
  for x in
    select id, number, punched_at from machine_punches
    where branch_id = m.branch_id and number = ltrim(p_number, '0') and result = 'unknown' order by punched_at
  loop
    update machine_punches set result = app_private.use_punch(m.branch_id, x.number, x.punched_at) where id = x.id;
  end loop;
end
$$;

create function clear_old_punches() returns void
language sql security definer set search_path = public, pg_temp
as $$ delete from machine_punches where received_at < now() - interval '90 days' $$;

-- Who may see what ------------------------------------------------------------------------------------------

alter table machines enable row level security;
alter table machine_numbers enable row level security;
alter table machine_punches enable row level security;
create policy machines_manage on machines for all to lms_app
  using (app_private.can_manage(institute_id, branch_id)) with check (app_private.can_manage(institute_id, branch_id));
create policy machine_numbers_read on machine_numbers for select to lms_app
  using (app_private.can_manage(institute_id, branch_id));
create policy machine_punches_read on machine_punches for select to lms_app
  using (app_private.can_manage(institute_id, branch_id));
grant select, insert on machines to lms_app;
grant update (name, is_active) on machines to lms_app;
grant select on machine_numbers, machine_punches to lms_app;

create trigger machines_audit after insert or update of name, is_active on machines
  for each row execute function app_private.record_change('machine');
create trigger machine_numbers_audit after insert or update on machine_numbers
  for each row execute function app_private.record_change('machine_number');

revoke execute on all functions in schema public, app_private from public;
grant execute on function machine_seen(text), receive_punches(text, jsonb), set_machine_number(uuid, text), clear_old_punches() to lms_app;

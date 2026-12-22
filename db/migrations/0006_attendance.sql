-- Student attendance and the in and out times of staff.
--
-- A student scans the changing code of a class, then confirms with a live selfie or the
-- phone's own fingerprint lock. The app checks the code and the fingerprint. The database
-- checks the class, the time and the distance, and marks what looks unusual. Location can
-- be faked, so a mark is only a hint: a person always decides. Staff times work the same
-- way with a code at the branch, and are approved by whoever manages the branch.

create type confirm_method as enum ('selfie', 'fingerprint', 'manual');
create type attendance_status as enum ('waiting', 'present', 'absent');
create type punch_kind as enum ('in', 'out');
create type punch_status as enum ('waiting', 'approved', 'declined');

-- One class of a batch on one day.
create table class_sessions (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  branch_id uuid not null,
  batch_id uuid not null,
  held_on date not null,
  opened_by text not null references auth."user" (id),
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  unique (batch_id, held_on),
  unique (batch_id, id),
  foreign key (institute_id, branch_id, batch_id) references batches (institute_id, branch_id, id)
);

-- Kept apart, so that a photo can be deleted without losing the attendance.
create table selfies (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  branch_id uuid not null,
  membership_id uuid not null,
  image bytea not null check (length(image) between 100 and 150000 and substring(image from 1 for 3) = '\xffd8ff'),
  created_at timestamptz not null default now(),
  foreign key (institute_id, branch_id) references branches (institute_id, id),
  foreign key (branch_id, membership_id) references memberships (branch_id, id)
);
create index selfies_created_idx on selfies (created_at);

-- The public half of a key that stays inside the person's phone. One phone at a time.
create table member_phones (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  branch_id uuid not null,
  membership_id uuid not null,
  name text not null,
  credential_id text not null unique check (length(credential_id) <= 1400),
  public_key bytea not null check (length(public_key) <= 5000),
  counter bigint not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (institute_id, branch_id) references branches (institute_id, id),
  foreign key (branch_id, membership_id) references memberships (branch_id, id)
);
create unique index member_phones_one_idx on member_phones (membership_id) where is_active;

create table attendance (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  branch_id uuid not null,
  batch_id uuid not null,
  session_id uuid not null,
  membership_id uuid not null,
  method confirm_method not null,
  status attendance_status not null,
  selfie_id uuid references selfies (id) on delete set null,
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  accuracy_m integer check (accuracy_m >= 0),
  -- The rest is filled in by the database.
  name text not null,
  distance_m integer,
  flags text[] not null,
  marked_at timestamptz not null default now(),
  decided_by text references auth."user" (id),
  decided_at timestamptz,
  constraint attendance_once unique (session_id, membership_id),
  foreign key (institute_id, branch_id, batch_id) references batches (institute_id, branch_id, id),
  foreign key (batch_id, session_id) references class_sessions (batch_id, id),
  foreign key (branch_id, membership_id) references memberships (branch_id, id)
);
create index attendance_member_idx on attendance (membership_id, batch_id);
create index attendance_batch_idx on attendance (batch_id);
create index attendance_selfie_idx on attendance (selfie_id);

create table staff_punches (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  branch_id uuid not null,
  membership_id uuid not null,
  kind punch_kind not null,
  method confirm_method not null,
  status punch_status not null,
  selfie_id uuid references selfies (id) on delete set null,
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  accuracy_m integer check (accuracy_m >= 0),
  punched_at timestamptz not null default now(),
  -- The rest is filled in by the database.
  day date not null,
  name text not null,
  distance_m integer,
  flags text[] not null,
  decided_by text references auth."user" (id),
  decided_at timestamptz,
  foreign key (institute_id, branch_id) references branches (institute_id, id),
  foreign key (branch_id, membership_id) references memberships (branch_id, id)
);
create index staff_punches_branch_idx on staff_punches (branch_id, day);
create index staff_punches_member_idx on staff_punches (membership_id, day);
create index staff_punches_selfie_idx on staff_punches (selfie_id);

-- What the database fills in and checks ------------------------------------------

create function app_private.member_name(p_membership_id uuid) returns text
language sql stable security definer set search_path = public, pg_temp
as $$ select u.name from memberships m join auth."user" u on u.id = m.user_id where m.id = p_membership_id $$;

create function app_private.local_now(p_institute_id uuid) returns timestamp
language sql stable security definer set search_path = public, pg_temp
as $$ select now() at time zone timezone from institutes where id = p_institute_id $$;

-- Metres between a branch and a place on the earth's surface. Empty when either is unknown.
create function app_private.distance_from_branch(p_branch_id uuid, p_lat double precision, p_lon double precision)
returns integer
language sql stable security definer set search_path = public, pg_temp
as $$
  select round(2 * 6371000 * asin(least(1, sqrt(
    power(sin(radians(p_lat - latitude) / 2), 2)
    + cos(radians(latitude)) * cos(radians(p_lat)) * power(sin(radians(p_lon - longitude) / 2), 2)
  ))))::integer
  from branches
  where id = p_branch_id and latitude is not null and p_lat is not null and p_lon is not null
$$;

create function app_private.evidence_flags(
  p_branch_id uuid, p_membership_id uuid, p_method confirm_method, p_distance integer, p_accuracy integer, p_located boolean
) returns text[]
language sql stable security definer set search_path = public, pg_temp
as $$
  select array_remove(array[
    case when b.latitude is not null and not p_located then 'no_location' end,
    -- A phone's own doubt about its place counts in the person's favour, up to a point.
    case when p_distance > b.attendance_radius_m + least(coalesce(p_accuracy, 0), 100) then 'far' end,
    case when p_method = 'fingerprint' and exists (
      select 1 from member_phones where membership_id = p_membership_id and is_active and created_at > now() - interval '1 day'
    ) then 'new_phone' end
  ], null)
  from branches b where b.id = p_branch_id
$$;

create function app_private.open_class() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  new.held_on := app_private.local_now(new.institute_id)::date;
  new.opened_by := app_private.user_id();
  new.created_at := now();
  new.closed_at := null;
  if not exists (select 1 from batches where id = new.batch_id and is_active) then
    raise exception 'batch_closed';
  end if;
  return new;
end
$$;
create trigger class_sessions_open before insert on class_sessions
  for each row execute function app_private.open_class();

create function app_private.close_class() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if old.closed_at is not null then
    raise exception 'class_closed';
  end if;
  if exists (select 1 from attendance where session_id = old.id and status = 'waiting') then
    raise exception 'students_waiting';
  end if;
  new.closed_at := now();
  -- Everyone who did not come is absent.
  insert into attendance (institute_id, branch_id, batch_id, session_id, membership_id, method, status, name, flags)
    select old.institute_id, old.branch_id, old.batch_id, old.id, m.id, 'manual', 'absent', '', '{}'
    from batch_members bm join memberships m on m.id = bm.membership_id
    where bm.batch_id = old.batch_id and bm.is_active and m.status = 'active' and m.role = 'student'
    on conflict on constraint attendance_once do nothing;
  return new;
end
$$;
create trigger class_sessions_close before update on class_sessions
  for each row execute function app_private.close_class();

create function app_private.write_attendance() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_session class_sessions;
  v_now timestamp := app_private.local_now(new.institute_id);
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
  new.marked_at := now();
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
  new.distance_m := app_private.distance_from_branch(new.branch_id, new.latitude, new.longitude);
  new.flags := app_private.evidence_flags(
    new.branch_id, new.membership_id, new.method, new.distance_m, new.accuracy_m, new.latitude is not null and new.longitude is not null
  );
  select starts_at into v_starts from batches where id = new.batch_id;
  if v_now > v_now::date + v_starts + interval '15 minutes' then
    new.flags := new.flags || 'late'::text;
  end if;
  return new;
end
$$;
create trigger attendance_write before insert on attendance
  for each row execute function app_private.write_attendance();

create function app_private.write_punch() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_last punch_kind;
begin
  -- The lock makes two taps of the same person take turns.
  perform 1 from memberships
    where id = new.membership_id and status = 'active' and role in ('teacher', 'branch_admin') for no key update;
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
    new.punched_at := now();
    new.status := 'waiting';
    new.decided_by := null;
    new.decided_at := null;
    new.distance_m := app_private.distance_from_branch(new.branch_id, new.latitude, new.longitude);
    new.flags := app_private.evidence_flags(
      new.branch_id, new.membership_id, new.method, new.distance_m, new.accuracy_m, new.latitude is not null and new.longitude is not null
    );
  end if;
  select (new.punched_at at time zone timezone)::date into new.day from institutes where id = new.institute_id;
  if new.method <> 'manual' then
    select kind into v_last from staff_punches
      where membership_id = new.membership_id and day = new.day and status <> 'declined'
      order by punched_at desc limit 1;
    if new.kind = coalesce(v_last, 'out') then
      raise exception 'already_punched';
    end if;
  end if;
  return new;
end
$$;
create trigger staff_punches_write before insert on staff_punches
  for each row execute function app_private.write_punch();

-- Remembers who decided. Deleting an old photo passes through here too, and changes nothing else.
create function app_private.record_decision() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'waiting' then
      raise exception 'decision_missing';
    end if;
    new.decided_by := app_private.user_id();
    new.decided_at := now();
  end if;
  return new;
end
$$;
create trigger attendance_decision before update on attendance
  for each row execute function app_private.record_decision();
create trigger staff_punches_decision before update on staff_punches
  for each row execute function app_private.record_decision();

create function app_private.name_phone() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  new.name := app_private.member_name(new.membership_id);
  return new;
end
$$;
create trigger member_phones_name before insert on member_phones
  for each row execute function app_private.name_phone();

-- Photos are kept for 30 days. The app calls this whenever a class is opened.
create function clear_old_selfies() returns void
language sql security definer set search_path = public, pg_temp
as $$ delete from selfies where created_at < now() - interval '30 days' $$;

-- Who may see and change what ------------------------------------------------

-- Photos that belong to the classes the person leads.
create function app_private.led_selfies() returns setof uuid
language sql stable security definer set search_path = public, pg_temp
as $$
  select selfie_id from attendance
  where selfie_id is not null and batch_id in (select app_private.led_batches())
$$;

alter table class_sessions enable row level security;
alter table selfies enable row level security;
alter table member_phones enable row level security;
alter table attendance enable row level security;
alter table staff_punches enable row level security;

create policy class_sessions_read on class_sessions for select to lms_app
  using (batch_id in (select app_private.visible_batches()));
create policy class_sessions_insert on class_sessions for insert to lms_app
  with check (batch_id in (select app_private.led_batches()));
create policy class_sessions_update on class_sessions for update to lms_app
  using (batch_id in (select app_private.led_batches()));

create policy selfies_read on selfies for select to lms_app
  using (
    branch_id in (select app_private.managed_branches())
    or membership_id in (select app_private.own_memberships())
    or id in (select app_private.led_selfies())
  );
create policy selfies_insert on selfies for insert to lms_app
  with check (membership_id in (select app_private.own_memberships()));

create policy member_phones_read on member_phones for select to lms_app
  using (
    branch_id in (select app_private.managed_branches())
    or membership_id in (select app_private.own_memberships())
  );
create policy member_phones_insert on member_phones for insert to lms_app
  with check (membership_id in (select app_private.own_memberships()));
-- The person's own use moves the counter. Only a manager can forget the phone.
create policy member_phones_own on member_phones for update to lms_app
  using (is_active and membership_id in (select app_private.own_memberships()))
  with check (is_active and membership_id in (select app_private.own_memberships()));
create policy member_phones_manage on member_phones for update to lms_app
  using (app_private.can_manage(institute_id, branch_id));

create policy attendance_read on attendance for select to lms_app
  using (
    batch_id in (select app_private.led_batches())
    or membership_id in (select app_private.own_memberships())
  );
create policy attendance_insert_own on attendance for insert to lms_app
  with check (method <> 'manual' and membership_id in (select app_private.own_memberships()));
create policy attendance_insert_led on attendance for insert to lms_app
  with check (method = 'manual' and batch_id in (select app_private.led_batches()));
create policy attendance_update on attendance for update to lms_app
  using (batch_id in (select app_private.led_batches()));

create policy staff_punches_read on staff_punches for select to lms_app
  using (
    branch_id in (select app_private.managed_branches())
    or membership_id in (select app_private.own_memberships())
  );
create policy staff_punches_insert_own on staff_punches for insert to lms_app
  with check (method <> 'manual' and membership_id in (select app_private.own_memberships()));
-- Nobody writes or approves their own time.
create policy staff_punches_insert_managed on staff_punches for insert to lms_app
  with check (
    method = 'manual' and app_private.can_manage(institute_id, branch_id)
    and membership_id not in (select app_private.own_memberships())
  );
create policy staff_punches_update on staff_punches for update to lms_app
  using (
    app_private.can_manage(institute_id, branch_id)
    and membership_id not in (select app_private.own_memberships())
  );

grant select, insert on class_sessions, selfies, member_phones, attendance, staff_punches to lms_app;
grant update (closed_at) on class_sessions to lms_app;
grant update (counter, is_active, updated_at) on member_phones to lms_app;
grant update (status) on attendance, staff_punches to lms_app;

-- Change record ---------------------------------------------------------------
-- Ordinary marks are a record themselves. Only corrections, and times written by hand, are added.

create trigger class_sessions_audit after insert or update on class_sessions
  for each row execute function app_private.record_change('class_session', 'batches', 'batch_id');
create trigger attendance_audit after update on attendance
  for each row when (old.status <> 'waiting' and new.status <> old.status)
  execute function app_private.record_change('attendance');
create trigger staff_punches_audit after insert on staff_punches
  for each row when (new.method = 'manual') execute function app_private.record_change('staff_punch');
create trigger staff_punches_change_audit after update on staff_punches
  for each row when (new.status <> old.status) execute function app_private.record_change('staff_punch');
create trigger member_phones_audit after update on member_phones
  for each row when (new.is_active <> old.is_active) execute function app_private.record_change('member_phone');

revoke execute on all functions in schema public, app_private from public;
grant execute on function app_private.led_selfies(), clear_old_selfies() to lms_app;

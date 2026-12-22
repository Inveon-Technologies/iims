-- Institutes, branches, people and the change record.
--
-- The application connects as lms_app, which does not own these tables, so every
-- query it runs passes through the row-level security policies below. The policies
-- look only at who is signed in (app.user_id, set per transaction) and at that
-- person's active memberships. They never trust an institute or branch id sent by
-- the application.

create schema app_private;
grant usage on schema app_private to lms_app;

create type member_role as enum ('owner', 'branch_admin', 'teacher', 'student');
create type member_status as enum ('active', 'suspended');

create table institutes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 2 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 60),
  phone text,
  email text,
  address text,
  brand_color text not null default '#0f766e' check (brand_color ~ '^#[0-9a-f]{6}$'),
  timezone text not null default 'Asia/Kolkata',
  -- ISO weekday numbers: 1 is Monday, 7 is Sunday.
  working_days smallint[] not null default '{1,2,3,4,5,6}'
    check (working_days <@ '{1,2,3,4,5,6,7}'::smallint[] and cardinality(working_days) > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table branches (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references institutes (id),
  name text not null check (length(btrim(name)) between 2 and 120),
  code text not null check (code ~ '^[A-Z0-9-]{2,12}$'),
  phone text,
  address text,
  latitude double precision check (latitude between -90 and 90),
  longitude double precision check (longitude between -180 and 180),
  attendance_radius_m integer not null default 100 check (attendance_radius_m between 20 and 5000),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (institute_id, code),
  -- Lets other tables prove that a branch belongs to the institute they name.
  unique (institute_id, id),
  check ((latitude is null) = (longitude is null))
);

create table memberships (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references institutes (id),
  branch_id uuid,
  user_id text not null references auth."user" (id),
  role member_role not null,
  status member_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (institute_id, branch_id) references branches (institute_id, id),
  check ((role = 'owner') = (branch_id is null)),
  unique nulls not distinct (institute_id, user_id, branch_id)
);
create index memberships_user_id_idx on memberships (user_id);
create index memberships_branch_id_idx on memberships (branch_id);

create table invitations (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references institutes (id),
  branch_id uuid not null,
  email text not null check (email = lower(btrim(email)) and email like '%_@_%'),
  role member_role not null check (role <> 'owner'),
  -- Only a hash is stored, so a leaked table cannot be used to join an institute.
  token_hash text not null unique,
  invited_by text not null references auth."user" (id),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (institute_id, branch_id) references branches (institute_id, id)
);
create unique index invitations_one_open_idx on invitations (branch_id, email)
  where accepted_at is null and revoked_at is null;

create table audit_log (
  id bigint generated always as identity primary key,
  institute_id uuid not null references institutes (id),
  branch_id uuid,
  actor_user_id text,
  action text not null,
  entity_type text not null,
  entity_id uuid not null,
  changes jsonb not null,
  created_at timestamptz not null default now()
);
create index audit_log_institute_idx on audit_log (institute_id, id desc);

-- Who is asking -------------------------------------------------------------

create function app_private.user_id() returns text
language sql stable
as $$ select nullif(current_setting('app.user_id', true), '') $$;

create function app_private.is_member(p_institute_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from memberships
    where institute_id = p_institute_id and user_id = app_private.user_id() and status = 'active'
  )
$$;

create function app_private.is_owner(p_institute_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from memberships
    where institute_id = p_institute_id and user_id = app_private.user_id()
      and status = 'active' and role = 'owner'
  )
$$;

create function app_private.is_branch_member(p_branch_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from memberships
    where branch_id = p_branch_id and user_id = app_private.user_id() and status = 'active'
  )
$$;

create function app_private.is_branch_admin(p_branch_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from memberships
    where branch_id = p_branch_id and user_id = app_private.user_id()
      and status = 'active' and role = 'branch_admin'
  )
$$;

create function app_private.is_active_branch(p_branch_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select exists (select 1 from branches where id = p_branch_id and is_active) $$;

-- Who may see and change what ------------------------------------------------

alter table institutes enable row level security;
alter table branches enable row level security;
alter table memberships enable row level security;
alter table invitations enable row level security;
alter table audit_log enable row level security;

create policy institutes_read on institutes for select to lms_app
  using (app_private.is_member(id));
create policy institutes_update on institutes for update to lms_app
  using (app_private.is_owner(id)) with check (app_private.is_owner(id));

create policy branches_read on branches for select to lms_app
  using (app_private.is_owner(institute_id) or app_private.is_branch_member(id));
create policy branches_insert on branches for insert to lms_app
  with check (app_private.is_owner(institute_id));
create policy branches_update on branches for update to lms_app
  using (app_private.is_owner(institute_id) or app_private.is_branch_admin(id))
  with check (app_private.is_owner(institute_id) or app_private.is_branch_admin(id));

create policy memberships_read on memberships for select to lms_app
  using (
    user_id = app_private.user_id()
    or app_private.is_owner(institute_id)
    or app_private.is_branch_admin(branch_id)
  );
create policy memberships_update on memberships for update to lms_app
  using (
    user_id <> app_private.user_id()
    and (
      (app_private.is_owner(institute_id) and role <> 'owner')
      or (app_private.is_branch_admin(branch_id) and role in ('teacher', 'student'))
    )
  );

create policy invitations_read on invitations for select to lms_app
  using (app_private.is_owner(institute_id) or app_private.is_branch_admin(branch_id));
create policy invitations_insert on invitations for insert to lms_app
  with check (
    invited_by = app_private.user_id()
    and expires_at <= now() + interval '14 days'
    and app_private.is_active_branch(branch_id)
    and (
      app_private.is_owner(institute_id)
      or (app_private.is_branch_admin(branch_id) and role in ('teacher', 'student'))
    )
  );
create policy invitations_update on invitations for update to lms_app
  using (
    accepted_at is null
    and (
      app_private.is_owner(institute_id)
      or (app_private.is_branch_admin(branch_id) and role in ('teacher', 'student'))
    )
  );

create policy audit_log_read on audit_log for select to lms_app
  using (app_private.is_owner(institute_id) or app_private.is_branch_admin(branch_id));

-- Column-level update rights: ids, roles and links between records can never be edited.
grant select on institutes, branches, memberships, audit_log to lms_app;
grant update (name, phone, email, address, brand_color, timezone, working_days, updated_at)
  on institutes to lms_app;
grant insert on branches to lms_app;
grant update (name, code, phone, address, latitude, longitude, attendance_radius_m, is_active, updated_at)
  on branches to lms_app;
grant update (status, updated_at) on memberships to lms_app;
grant select (id, institute_id, branch_id, email, role, invited_by, expires_at, accepted_at, revoked_at, created_at)
  on invitations to lms_app;
grant insert on invitations to lms_app;
grant update (revoked_at) on invitations to lms_app;

-- Names and emails live in the auth schema, which lms_app cannot read. This view
-- shows them only for memberships the person may already see.
create view member_directory with (security_barrier) as
  select m.id, m.institute_id, m.branch_id, m.user_id, m.role, m.status, m.created_at, u.name, u.email
  from memberships m
  join auth."user" u on u.id = m.user_id
  where m.user_id = app_private.user_id()
    or app_private.is_owner(m.institute_id)
    or app_private.is_branch_admin(m.branch_id);
grant select on member_directory to lms_app;

-- Branch admins may correct their branch's details, but only an owner opens or closes it.
create function app_private.guard_branch_update() returns trigger
language plpgsql
as $$
begin
  if new.is_active is distinct from old.is_active
     and app_private.user_id() is not null
     and not app_private.is_owner(old.institute_id) then
    raise exception 'owner_only' using errcode = '42501';
  end if;
  return new;
end
$$;
create trigger branches_guard before update on branches
  for each row execute function app_private.guard_branch_update();

-- Change record ---------------------------------------------------------------

-- Written by triggers, so no code path can change a record without leaving a trace.
create function app_private.record_change() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_new jsonb := to_jsonb(new) - array['token_hash', 'updated_at'];
  v_old jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) - array['token_hash', 'updated_at'] end;
  v_changes jsonb;
begin
  if tg_op = 'INSERT' then
    v_changes := v_new;
  else
    select jsonb_object_agg(n.key, jsonb_build_object('from', v_old -> n.key, 'to', n.value))
      into v_changes
      from jsonb_each(v_new) n
      where n.value is distinct from v_old -> n.key;
    if v_changes is null then
      return null;
    end if;
  end if;

  insert into audit_log (institute_id, branch_id, actor_user_id, action, entity_type, entity_id, changes)
  values (
    case tg_table_name when 'institutes' then new.id else (v_new ->> 'institute_id')::uuid end,
    case tg_table_name when 'branches' then new.id else (v_new ->> 'branch_id')::uuid end,
    app_private.user_id(),
    case tg_op when 'INSERT' then 'created' else 'updated' end,
    case tg_table_name
      when 'institutes' then 'institute' when 'branches' then 'branch'
      when 'memberships' then 'member' when 'invitations' then 'invitation' end,
    new.id,
    v_changes
  );
  return null;
end
$$;
create trigger institutes_audit after insert or update on institutes
  for each row execute function app_private.record_change();
create trigger branches_audit after insert or update on branches
  for each row execute function app_private.record_change();
create trigger memberships_audit after insert or update on memberships
  for each row execute function app_private.record_change();
create trigger invitations_audit after insert or update on invitations
  for each row execute function app_private.record_change();

create view audit_entries with (security_barrier) as
  select a.id, a.institute_id, a.branch_id, a.action, a.entity_type, a.entity_id, a.changes, a.created_at,
         u.name as actor_name,
         -- The person or branch the change was made to.
         coalesce(mu.name, v.email, b.name) as subject
  from audit_log a
  left join auth."user" u on u.id = a.actor_user_id
  left join memberships m on a.entity_type = 'member' and m.id = a.entity_id
  left join auth."user" mu on mu.id = m.user_id
  left join invitations v on a.entity_type = 'invitation' and v.id = a.entity_id
  left join branches b on a.entity_type = 'branch' and b.id = a.entity_id
  where app_private.is_owner(a.institute_id) or app_private.is_branch_admin(a.branch_id);
grant select on audit_entries to lms_app;

-- Steps that need more rights than the person has yet ---------------------------

create function create_institute(p_name text, p_slug text) returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_user text := app_private.user_id();
  v_id uuid;
begin
  if not exists (select 1 from auth."user" where id = v_user and email_verified) then
    raise exception 'email_not_verified' using errcode = '42501';
  end if;
  insert into institutes (name, slug) values (btrim(p_name), p_slug) returning id into v_id;
  insert into memberships (institute_id, user_id, role) values (v_id, v_user, 'owner');
  return v_id;
end
$$;

create function get_invitation(p_token_hash text)
returns table (institute_name text, branch_name text, role member_role, email text, state text)
language sql stable security definer set search_path = public, pg_temp
as $$
  select i.name, b.name, v.role, v.email,
    case
      when v.accepted_at is not null then 'accepted'
      when v.revoked_at is not null then 'revoked'
      when v.expires_at <= now() then 'expired'
      else 'open'
    end
  from invitations v
  join institutes i on i.id = v.institute_id
  join branches b on b.id = v.branch_id
  where v.token_hash = p_token_hash
$$;

create function accept_invitation(p_token_hash text) returns text
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_user auth."user";
  v_inv invitations;
begin
  select * into v_user from auth."user" where id = app_private.user_id();
  select * into v_inv from invitations where token_hash = p_token_hash for update;

  if v_inv.id is null or v_inv.accepted_at is not null or v_inv.revoked_at is not null
     or v_inv.expires_at <= now() then
    raise exception 'invitation_not_open';
  end if;
  if v_user.id is null or not v_user.email_verified or lower(v_user.email) <> v_inv.email then
    raise exception 'invitation_wrong_person';
  end if;
  -- An invitation stops working when its sender loses the right to send it,
  -- or when the branch closes.
  if not app_private.is_active_branch(v_inv.branch_id) or not exists (
    select 1 from memberships m
    where m.user_id = v_inv.invited_by and m.institute_id = v_inv.institute_id and m.status = 'active'
      and (m.role = 'owner'
        or (m.role = 'branch_admin' and m.branch_id = v_inv.branch_id and v_inv.role in ('teacher', 'student')))
  ) then
    raise exception 'invitation_not_open';
  end if;
  if exists (
    select 1 from memberships
    where institute_id = v_inv.institute_id and user_id = v_user.id and branch_id = v_inv.branch_id
  ) then
    raise exception 'already_member';
  end if;

  insert into memberships (institute_id, branch_id, user_id, role)
    values (v_inv.institute_id, v_inv.branch_id, v_user.id, v_inv.role);
  update invitations set accepted_at = now() where id = v_inv.id;
  return (select slug from institutes where id = v_inv.institute_id);
end
$$;

revoke execute on all functions in schema public, app_private from public;
grant execute on function
  app_private.user_id(), app_private.is_member(uuid), app_private.is_owner(uuid),
  app_private.is_branch_member(uuid), app_private.is_branch_admin(uuid), app_private.is_active_branch(uuid),
  create_institute(text, text), get_invitation(text), accept_invitation(text)
  to lms_app;

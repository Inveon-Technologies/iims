-- Notices inside the app, holidays for the calendar, notes that are files or text,
-- copies of a course, and plans that also limit branches and storage.

create type notice_audience as enum ('everyone', 'students', 'staff');

create table notices (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references institutes (id),
  -- Empty for the whole institute.
  branch_id uuid,
  batch_id uuid,
  audience notice_audience not null default 'everyone',
  title text not null check (length(btrim(title)) between 2 and 150),
  body text not null check (length(btrim(body)) between 2 and 4000),
  by_email boolean not null default false,
  created_by text not null references auth."user" (id),
  created_by_name text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  check (batch_id is null or branch_id is not null),
  foreign key (institute_id, branch_id) references branches (institute_id, id),
  foreign key (institute_id, branch_id, batch_id) references batches (institute_id, branch_id, id)
);
create index notices_institute_idx on notices (institute_id, created_at desc);
create index notices_batch_idx on notices (batch_id) where batch_id is not null;

create table notice_reads (
  user_id text not null references auth."user" (id) on delete cascade,
  institute_id uuid not null references institutes (id),
  -- Everything written before this moment has been seen.
  read_at timestamptz not null default now(),
  primary key (user_id, institute_id)
);

create table holidays (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references institutes (id),
  branch_id uuid,
  name text not null check (length(btrim(name)) between 2 and 100),
  from_on date not null,
  to_on date not null,
  created_at timestamptz not null default now(),
  check (to_on between from_on and from_on + 120),
  foreign key (institute_id, branch_id) references branches (institute_id, id)
);
create index holidays_institute_idx on holidays (institute_id, from_on);

-- Notices --------------------------------------------------------------------------------------------------

create function app_private.can_write_notice(p_institute_id uuid, p_branch_id uuid, p_batch_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select case
    when p_batch_id is not null then app_private.leads_batch(p_batch_id)
    when p_branch_id is not null then app_private.can_manage(p_institute_id, p_branch_id)
    else app_private.is_owner(p_institute_id) end
$$;

create function app_private.sees_notice(n notices) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select app_private.can_write_notice(n.institute_id, n.branch_id, n.batch_id) or (n.is_active and exists (
    select 1 from memberships m
    where m.institute_id = n.institute_id and m.user_id = app_private.user_id() and m.status = 'active'
      and (n.branch_id is null or m.branch_id is null or m.branch_id = n.branch_id)
      and (n.audience = 'everyone' or (n.audience = 'students') = (m.role = 'student'))
      and (n.batch_id is null or exists (select 1 from batch_members bm where bm.batch_id = n.batch_id and bm.membership_id = m.id and bm.is_active))
  ))
$$;

create function app_private.write_notice() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  new.created_by := app_private.user_id();
  new.created_by_name := (select name from auth."user" where id = new.created_by);
  new.created_at := now();
  new.is_active := true;
  return new;
end
$$;
create trigger notices_write before insert on notices for each row execute function app_private.write_notice();

create function app_private.send_notice() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  -- One message for each person, also for those who take two courses. The oldest number is as good as any.
  perform app_private.queue_for_student(a.id, 'notice', 'notice:' || new.id || ':' || a.id,
      jsonb_build_object('title', new.title, 'text', new.body), false, now())
    from (
      select distinct on (coalesce(x.membership_id::text, lower(x.email), x.id::text)) x.id
      from admissions x
      where x.institute_id = new.institute_id and x.left_on is null
        and (new.branch_id is null or x.branch_id = new.branch_id)
        and (new.batch_id is null or x.membership_id in (select membership_id from batch_members where batch_id = new.batch_id and is_active))
      order by coalesce(x.membership_id::text, lower(x.email), x.id::text), x.created_at
    ) a;
  return null;
end
$$;
create trigger notices_send after insert on notices
  for each row when (new.by_email and new.audience <> 'staff') execute function app_private.send_notice();

create function read_notices(p_institute_id uuid) returns void
language sql security definer set search_path = public, pg_temp
as $$
  insert into notice_reads (user_id, institute_id)
    select app_private.user_id(), p_institute_id where app_private.is_member(p_institute_id)
    on conflict (user_id, institute_id) do update set read_at = now()
$$;

-- A new member does not start with years of old notices.
create function unread_notices(p_institute_id uuid) returns integer
language sql stable security definer set search_path = public, pg_temp
as $$
  select count(*)::integer from notices n
  where n.institute_id = p_institute_id and n.is_active and n.created_by <> app_private.user_id()
    and n.created_at > coalesce(
      (select read_at from notice_reads where user_id = app_private.user_id() and institute_id = p_institute_id),
      (select min(created_at) from memberships where user_id = app_private.user_id() and institute_id = p_institute_id))
    and app_private.sees_notice(n)
$$;

-- Notes ----------------------------------------------------------------------------------------------------

alter table batch_notes
  alter url drop not null,
  add body text check (length(btrim(body)) between 2 and 20000),
  add file_name text check (length(btrim(file_name)) between 1 and 200),
  add constraint batch_notes_one_kind check (num_nonnulls(url, body, file_name) = 1);
alter table batch_notes add constraint batch_notes_batch_id_id_key unique (batch_id, id);

create table note_files (
  note_id uuid primary key,
  institute_id uuid not null,
  batch_id uuid not null,
  kind file_kind not null,
  size integer not null generated always as (octet_length(content)) stored,
  content bytea not null check (
    octet_length(content) between 100 and 10485760
    and substring(content from 1 for 3) = case kind when 'pdf' then '\x255044'::bytea else '\xffd8ff'::bytea end),
  foreign key (batch_id, note_id) references batch_notes (batch_id, id)
);
create index note_files_institute_idx on note_files (institute_id);

alter table plans
  add branch_limit integer check (branch_limit between 1 and 10000),
  add storage_gb integer check (storage_gb between 1 and 100000);

create function app_private.storage_used(p_institute_id uuid) returns bigint
language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce((select sum(size) from note_files where institute_id = p_institute_id), 0)
       + coalesce((select sum(size) from assignment_files where institute_id = p_institute_id), 0)
$$;

create function get_storage(p_institute_id uuid) returns bigint
language sql stable security definer set search_path = public, pg_temp
as $$ select app_private.storage_used(p_institute_id) where app_private.is_owner(p_institute_id) or app_private.is_inveon() $$;

create function add_note_file(p_batch_id uuid, p_topic_id uuid, p_title text, p_name text, p_kind file_kind, p_content bytea) returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  b batches;
  v_limit bigint;
  v_id uuid;
begin
  if not app_private.leads_batch(p_batch_id) then
    raise insufficient_privilege;
  end if;
  select * into b from batches where id = p_batch_id;
  if p_topic_id is not null and not app_private.is_batch_topic(p_batch_id, p_topic_id) then
    raise insufficient_privilege;
  end if;
  -- Handing in work never stops because of storage. Only what teachers add does.
  select p.storage_gb * 1073741824::bigint into v_limit from subscriptions s join plans p on p.id = s.plan_id where s.institute_id = b.institute_id;
  if app_private.storage_used(b.institute_id) + octet_length(p_content) > v_limit then
    raise exception 'storage_full';
  end if;
  insert into batch_notes (institute_id, branch_id, batch_id, topic_id, title, file_name)
    values (b.institute_id, b.branch_id, b.id, p_topic_id, p_title, p_name) returning id into v_id;
  insert into note_files (note_id, institute_id, batch_id, kind, content) values (v_id, b.institute_id, b.id, p_kind, p_content);
  return v_id;
end
$$;

-- Shares the notes of one batch with another, so that a teacher does not start again every term.
create function copy_notes(p_from uuid, p_to uuid) returns integer
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  b batches;
  n batch_notes;
  v_id uuid;
  v_count integer := 0;
begin
  if not app_private.leads_batch(p_from) or not app_private.leads_batch(p_to) then
    raise insufficient_privilege;
  end if;
  select * into b from batches where id = p_to for no key update;
  if b.institute_id <> (select institute_id from batches where id = p_from) then
    raise insufficient_privilege;
  end if;
  for n in
    select * from batch_notes x where x.batch_id = p_from and x.is_active
      and not exists (select 1 from batch_notes y where y.batch_id = p_to and y.is_active and y.title = x.title)
    order by x.created_at limit 200
  loop
    insert into batch_notes (institute_id, branch_id, batch_id, topic_id, title, url, body, file_name)
      values (b.institute_id, b.branch_id, b.id, case when app_private.is_batch_topic(b.id, n.topic_id) then n.topic_id end, n.title, n.url, n.body, n.file_name)
      returning id into v_id;
    insert into note_files (note_id, institute_id, batch_id, kind, content)
      select v_id, institute_id, b.id, kind, content from note_files where note_id = n.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end
$$;

-- Copies of a course ---------------------------------------------------------------------------------------

-- With p_separate the new course gets subjects of its own, so that changes do not reach the old one.
create function copy_course(p_course_id uuid, p_name text, p_separate boolean) returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  c courses;
  v_id uuid;
  x record;
  h record;
  v_subject uuid;
  v_chapter uuid;
begin
  select * into c from courses where id = p_course_id;
  if c.id is null or not app_private.is_owner(c.institute_id) then
    raise insufficient_privilege;
  end if;
  insert into courses (institute_id, name, description) values (c.institute_id, btrim(p_name), c.description) returning id into v_id;
  for x in
    select s.id, s.name, cs.position from course_subjects cs join subjects s on s.id = cs.subject_id
    where cs.course_id = c.id and cs.is_active order by cs.position
  loop
    v_subject := x.id;
    if p_separate then
      insert into subjects (institute_id, name) values (c.institute_id, left(x.name, 60) || ' (' || left(btrim(p_name), 57) || ')') returning id into v_subject;
      for h in select * from chapters where subject_id = x.id and is_active order by position loop
        insert into chapters (institute_id, subject_id, name, position) values (c.institute_id, v_subject, h.name, h.position) returning id into v_chapter;
        insert into topics (institute_id, subject_id, chapter_id, name, position)
          select c.institute_id, v_subject, v_chapter, name, position from topics where chapter_id = h.id and is_active order by position;
      end loop;
    end if;
    insert into course_subjects (institute_id, course_id, subject_id, position) values (c.institute_id, v_id, v_subject, x.position);
  end loop;
  return v_id;
end
$$;

-- Plans ----------------------------------------------------------------------------------------------------

create function app_private.check_branch_limit() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_limit integer;
begin
  -- The lock makes two new branches at the same moment take turns.
  select p.branch_limit into v_limit from subscriptions s join plans p on p.id = s.plan_id where s.institute_id = new.institute_id for update of s;
  if (select count(*) from branches where institute_id = new.institute_id and is_active) > v_limit then
    raise exception 'branch_limit';
  end if;
  return null;
end
$$;
create trigger branches_limit after insert on branches for each row execute function app_private.check_branch_limit();
create trigger branches_reopen_limit after update of is_active on branches
  for each row when (new.is_active and not old.is_active) execute function app_private.check_branch_limit();

-- Who may see what ------------------------------------------------------------------------------------------

alter table notices enable row level security;
alter table notice_reads enable row level security;
alter table holidays enable row level security;
alter table note_files enable row level security;
create policy notices_read on notices for select to lms_app using (app_private.sees_notice(notices));
create policy notices_insert on notices for insert to lms_app with check (app_private.can_write_notice(institute_id, branch_id, batch_id));
create policy notices_update on notices for update to lms_app using (app_private.can_write_notice(institute_id, branch_id, batch_id));
create policy holidays_read on holidays for select to lms_app using (app_private.is_member(institute_id));
create policy holidays_insert on holidays for insert to lms_app
  with check (case when branch_id is null then app_private.is_owner(institute_id) else app_private.can_manage(institute_id, branch_id) end);
create policy holidays_delete on holidays for delete to lms_app
  using (case when branch_id is null then app_private.is_owner(institute_id) else app_private.can_manage(institute_id, branch_id) end);
create policy note_files_read on note_files for select to lms_app
  using (exists (select 1 from batch_notes n where n.id = note_id and n.is_active));
grant select, insert on notices to lms_app;
grant update (is_active) on notices to lms_app;
grant select, insert, delete on holidays to lms_app;
grant select on note_files to lms_app;
grant update (branch_limit, storage_gb) on plans to lms_app;

create trigger holidays_audit after insert on holidays for each row execute function app_private.record_change('holiday');

revoke execute on all functions in schema public, app_private from public;
grant execute on function
  app_private.can_write_notice(uuid, uuid, uuid), app_private.sees_notice(notices), read_notices(uuid), unread_notices(uuid),
  get_storage(uuid), add_note_file(uuid, uuid, text, text, file_kind, bytea), copy_notes(uuid, uuid), copy_course(uuid, text, boolean)
  to lms_app;

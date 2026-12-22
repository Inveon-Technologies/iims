-- Courses, syllabus, batches and topic progress.
--
-- Courses and subjects belong to the institute and are shared by its branches, so
-- one syllabus serves everyone. Batches belong to a branch. A student sees only the
-- courses of the batches they are in, and a teacher works only on their own batches.

create table courses (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references institutes (id),
  name text not null check (length(btrim(name)) between 2 and 120),
  description text check (length(description) <= 2000),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (institute_id, name),
  unique (institute_id, id)
);

create table subjects (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references institutes (id),
  name text not null check (length(btrim(name)) between 2 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (institute_id, name),
  unique (institute_id, id)
);

-- One course holds many subjects, and one subject can be part of several courses.
create table course_subjects (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  course_id uuid not null,
  subject_id uuid not null,
  position integer not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (course_id, subject_id),
  foreign key (institute_id, course_id) references courses (institute_id, id),
  foreign key (institute_id, subject_id) references subjects (institute_id, id)
);
create index course_subjects_subject_idx on course_subjects (subject_id);

create table chapters (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  subject_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 200),
  position integer not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (institute_id, subject_id, id),
  foreign key (institute_id, subject_id) references subjects (institute_id, id)
);

create table topics (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  subject_id uuid not null,
  chapter_id uuid not null,
  name text not null check (length(btrim(name)) between 1 and 200),
  position integer not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (institute_id, id),
  foreign key (institute_id, subject_id, chapter_id) references chapters (institute_id, subject_id, id)
);
create index topics_chapter_idx on topics (chapter_id);
create index topics_subject_idx on topics (subject_id);

create table batches (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  branch_id uuid not null,
  course_id uuid not null,
  name text not null check (length(btrim(name)) between 2 and 120),
  starts_on date not null,
  ends_on date check (ends_on >= starts_on),
  -- ISO weekday numbers: 1 is Monday, 7 is Sunday.
  weekdays smallint[] not null check (weekdays <@ '{1,2,3,4,5,6,7}'::smallint[] and cardinality(weekdays) > 0),
  starts_at time not null,
  ends_at time not null check (ends_at > starts_at),
  room text check (length(room) <= 120),
  online_link text check (online_link ~ '^https://' and length(online_link) <= 500),
  is_active boolean not null default true,
  created_by text not null references auth."user" (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (branch_id, name),
  unique (institute_id, branch_id, id),
  foreign key (institute_id, branch_id) references branches (institute_id, id),
  foreign key (institute_id, course_id) references courses (institute_id, id)
);
create index batches_course_idx on batches (course_id);

-- Proves that a person put in a batch belongs to the batch's branch.
alter table memberships add unique (branch_id, id);

create table batch_members (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  branch_id uuid not null,
  batch_id uuid not null,
  membership_id uuid not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (batch_id, membership_id),
  foreign key (institute_id, branch_id, batch_id) references batches (institute_id, branch_id, id),
  foreign key (branch_id, membership_id) references memberships (branch_id, id)
);
create index batch_members_membership_idx on batch_members (membership_id);

create table topic_progress (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  branch_id uuid not null,
  batch_id uuid not null,
  topic_id uuid not null,
  -- Empty again when a teacher unticks the topic.
  completed_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (batch_id, topic_id),
  foreign key (institute_id, branch_id, batch_id) references batches (institute_id, branch_id, id),
  foreign key (institute_id, topic_id) references topics (institute_id, id)
);

create table batch_notes (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  branch_id uuid not null,
  batch_id uuid not null,
  topic_id uuid,
  title text not null check (length(btrim(title)) between 2 and 200),
  url text not null check (url ~ '^https://' and length(url) <= 1000),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (institute_id, branch_id, batch_id) references batches (institute_id, branch_id, id),
  foreign key (institute_id, topic_id) references topics (institute_id, id)
);
create index batch_notes_batch_idx on batch_notes (batch_id);

-- Who is asking -------------------------------------------------------------

create function app_private.can_manage(p_institute_id uuid, p_branch_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select app_private.is_owner(p_institute_id) or app_private.is_branch_admin(p_branch_id) $$;

create function app_private.is_branch_teacher(p_branch_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from memberships
    where branch_id = p_branch_id and user_id = app_private.user_id()
      and status = 'active' and role = 'teacher'
  )
$$;

create function app_private.in_batch(p_batch_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from batch_members bm join memberships m on m.id = bm.membership_id
    where bm.batch_id = p_batch_id and bm.is_active
      and m.user_id = app_private.user_id() and m.status = 'active'
  )
$$;

create function app_private.teaches_batch(p_batch_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from batch_members bm join memberships m on m.id = bm.membership_id
    where bm.batch_id = p_batch_id and bm.is_active
      and m.user_id = app_private.user_id() and m.status = 'active' and m.role = 'teacher'
  )
$$;

-- The functions below return whole sets, so that a query over thousands of rows asks
-- once what a person may see instead of asking again for every row.

create function app_private.owned_institutes() returns setof uuid
language sql stable security definer set search_path = public, pg_temp
as $$
  select institute_id from memberships
  where user_id = app_private.user_id() and status = 'active' and role = 'owner'
$$;

create function app_private.administered_branches() returns setof uuid
language sql stable security definer set search_path = public, pg_temp
as $$
  select branch_id from memberships
  where user_id = app_private.user_id() and status = 'active' and role = 'branch_admin'
$$;

-- Institutes where the person is anything but a student.
create function app_private.staffed_institutes() returns setof uuid
language sql stable security definer set search_path = public, pg_temp
as $$
  select institute_id from memberships
  where user_id = app_private.user_id() and status = 'active' and role <> 'student'
$$;

-- Batches the person teaches or manages.
create function app_private.led_batches() returns setof uuid
language sql stable security definer set search_path = public, pg_temp
as $$
  select id from batches
  where institute_id in (select app_private.owned_institutes())
    or branch_id in (select app_private.administered_branches())
  union
  select bm.batch_id from batch_members bm join memberships m on m.id = bm.membership_id
  where bm.is_active and m.user_id = app_private.user_id() and m.status = 'active' and m.role = 'teacher'
$$;

create function app_private.visible_batches() returns setof uuid
language sql stable security definer set search_path = public, pg_temp
as $$
  select app_private.led_batches()
  union
  select bm.batch_id from batch_members bm join memberships m on m.id = bm.membership_id
  where bm.is_active and m.user_id = app_private.user_id() and m.status = 'active'
$$;

create function app_private.studied_courses() returns setof uuid
language sql stable security definer set search_path = public, pg_temp
as $$
  select b.course_id from batches b
  join batch_members bm on bm.batch_id = b.id and bm.is_active
  join memberships m on m.id = bm.membership_id
  where m.user_id = app_private.user_id() and m.status = 'active'
$$;

create function app_private.studied_subjects() returns setof uuid
language sql stable security definer set search_path = public, pg_temp
as $$
  select subject_id from course_subjects
  where is_active and course_id in (select app_private.studied_courses())
$$;

-- An active teacher or student.
create function app_private.can_join_batch(p_membership_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from memberships
    where id = p_membership_id and status = 'active' and role in ('teacher', 'student')
  )
$$;

-- A student who is already in one of the asking teacher's batches.
create function app_private.teaches_student(p_membership_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from batch_members bm join memberships m on m.id = bm.membership_id
    where bm.membership_id = p_membership_id and bm.is_active
      and m.status = 'active' and m.role = 'student'
      and app_private.teaches_batch(bm.batch_id)
  )
$$;

create function app_private.is_batch_topic(p_batch_id uuid, p_topic_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (
    select 1 from batches b
    join course_subjects cs on cs.course_id = b.course_id and cs.is_active
    join topics t on t.subject_id = cs.subject_id
    where b.id = p_batch_id and t.id = p_topic_id
  )
$$;

create function app_private.is_active_course(p_course_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select exists (select 1 from courses where id = p_course_id and is_active) $$;

revoke execute on all functions in schema app_private from public;
grant execute on function
  app_private.can_manage(uuid, uuid), app_private.is_branch_teacher(uuid),
  app_private.in_batch(uuid), app_private.teaches_batch(uuid), 
  app_private.can_join_batch(uuid), app_private.teaches_student(uuid),
  app_private.is_batch_topic(uuid, uuid), app_private.is_active_course(uuid),
  app_private.owned_institutes(), app_private.administered_branches(), app_private.staffed_institutes(),
  app_private.led_batches(), app_private.visible_batches(), app_private.studied_courses(),
  app_private.studied_subjects()
  to lms_app;

-- Who may see and change what ------------------------------------------------

alter table courses enable row level security;
alter table subjects enable row level security;
alter table course_subjects enable row level security;
alter table chapters enable row level security;
alter table topics enable row level security;
alter table batches enable row level security;
alter table batch_members enable row level security;
alter table topic_progress enable row level security;
alter table batch_notes enable row level security;

create policy courses_read on courses for select to lms_app
  using (institute_id in (select app_private.staffed_institutes()) or id in (select app_private.studied_courses()));
create policy courses_insert on courses for insert to lms_app
  with check (app_private.is_owner(institute_id));
create policy courses_update on courses for update to lms_app
  using (app_private.is_owner(institute_id));

create policy subjects_read on subjects for select to lms_app
  using (institute_id in (select app_private.staffed_institutes()) or id in (select app_private.studied_subjects()));
create policy subjects_insert on subjects for insert to lms_app
  with check (app_private.is_owner(institute_id));
create policy subjects_update on subjects for update to lms_app
  using (app_private.is_owner(institute_id));

create policy course_subjects_read on course_subjects for select to lms_app
  using (institute_id in (select app_private.staffed_institutes()) or course_id in (select app_private.studied_courses()));
create policy course_subjects_insert on course_subjects for insert to lms_app
  with check (app_private.is_owner(institute_id));
create policy course_subjects_update on course_subjects for update to lms_app
  using (app_private.is_owner(institute_id));

create policy chapters_read on chapters for select to lms_app
  using (institute_id in (select app_private.staffed_institutes()) or subject_id in (select app_private.studied_subjects()));
create policy chapters_insert on chapters for insert to lms_app
  with check (app_private.is_owner(institute_id));
create policy chapters_update on chapters for update to lms_app
  using (app_private.is_owner(institute_id));

create policy topics_read on topics for select to lms_app
  using (institute_id in (select app_private.staffed_institutes()) or subject_id in (select app_private.studied_subjects()));
create policy topics_insert on topics for insert to lms_app
  with check (app_private.is_owner(institute_id));
create policy topics_update on topics for update to lms_app
  using (app_private.is_owner(institute_id));

create policy batches_read on batches for select to lms_app
  using (app_private.can_manage(institute_id, branch_id) or app_private.in_batch(id));
create policy batches_insert on batches for insert to lms_app
  with check (
    created_by = app_private.user_id()
    and app_private.is_active_branch(branch_id)
    and app_private.is_active_course(course_id)
    and (app_private.can_manage(institute_id, branch_id) or app_private.is_branch_teacher(branch_id))
  );
create policy batches_update on batches for update to lms_app
  using (app_private.can_manage(institute_id, branch_id) or app_private.teaches_batch(id));

create policy batch_members_read on batch_members for select to lms_app
  using (
    batch_id in (select app_private.led_batches())
    or membership_id in (select m.id from memberships m where m.user_id = app_private.user_id())
  );
-- A branch admin puts anyone from the branch in a batch. A teacher can group students
-- they already teach.
create policy batch_members_insert on batch_members for insert to lms_app
  with check (
    (app_private.can_manage(institute_id, branch_id) and app_private.can_join_batch(membership_id))
    or (app_private.teaches_batch(batch_id) and app_private.teaches_student(membership_id))
  );
create policy batch_members_update on batch_members for update to lms_app
  using (app_private.can_manage(institute_id, branch_id));

create policy topic_progress_read on topic_progress for select to lms_app
  using (batch_id in (select app_private.visible_batches()));
create policy topic_progress_insert on topic_progress for insert to lms_app
  with check (
    (app_private.can_manage(institute_id, branch_id) or app_private.teaches_batch(batch_id))
    and app_private.is_batch_topic(batch_id, topic_id)
  );
create policy topic_progress_update on topic_progress for update to lms_app
  using (app_private.can_manage(institute_id, branch_id) or app_private.teaches_batch(batch_id));

create policy batch_notes_read on batch_notes for select to lms_app
  using (batch_id in (select app_private.visible_batches()));
create policy batch_notes_insert on batch_notes for insert to lms_app
  with check (
    (app_private.can_manage(institute_id, branch_id) or app_private.teaches_batch(batch_id))
    and (topic_id is null or app_private.is_batch_topic(batch_id, topic_id))
  );
create policy batch_notes_update on batch_notes for update to lms_app
  using (app_private.can_manage(institute_id, branch_id) or app_private.teaches_batch(batch_id));

grant select, insert on courses, subjects, course_subjects, chapters, topics, batches,
  batch_members, topic_progress, batch_notes to lms_app;
grant update (name, description, is_active, updated_at) on courses to lms_app;
grant update (name, updated_at) on subjects to lms_app;
grant update (position, is_active, updated_at) on course_subjects to lms_app;
grant update (name, position, is_active, updated_at) on chapters, topics to lms_app;
grant update (name, starts_on, ends_on, weekdays, starts_at, ends_at, room, online_link, is_active, updated_at)
  on batches to lms_app;
grant update (is_active, updated_at) on batch_members to lms_app;
grant update (completed_on, updated_at) on topic_progress to lms_app;
grant update (is_active, updated_at) on batch_notes to lms_app;

-- A teacher who makes a batch teaches it.
create function app_private.add_batch_creator() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  insert into batch_members (institute_id, branch_id, batch_id, membership_id)
  select new.institute_id, new.branch_id, new.id, m.id from memberships m
  where m.branch_id = new.branch_id and m.user_id = new.created_by
    and m.role = 'teacher' and m.status = 'active';
  return null;
end
$$;
create trigger batches_add_creator after insert on batches
  for each row execute function app_private.add_batch_creator();

-- Names of the people in a batch. Students see their teachers and themselves, not
-- each other.
create view batch_roster with (security_barrier) as
  select bm.id, bm.institute_id, bm.branch_id, bm.batch_id, bm.membership_id, m.role, u.name
  from batch_members bm
  join memberships m on m.id = bm.membership_id
  join auth."user" u on u.id = m.user_id
  where bm.is_active and m.status = 'active'
    and (
      bm.batch_id in (select app_private.led_batches())
      or (bm.batch_id in (select app_private.visible_batches()) and (m.role = 'teacher' or m.user_id = app_private.user_id()))
    );
grant select on batch_roster to lms_app;

-- Change record ---------------------------------------------------------------

create or replace function app_private.record_change() returns trigger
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
      when 'memberships' then 'member' when 'invitations' then 'invitation'
      when 'courses' then 'course' when 'subjects' then 'subject'
      when 'course_subjects' then 'course_subject' when 'chapters' then 'chapter'
      when 'topics' then 'topic' when 'batches' then 'batch'
      when 'batch_members' then 'batch_member' when 'topic_progress' then 'topic_progress'
      when 'batch_notes' then 'batch_note' end,
    new.id,
    v_changes
  );
  return null;
end
$$;

create trigger courses_audit after insert or update on courses
  for each row execute function app_private.record_change();
create trigger subjects_audit after insert or update on subjects
  for each row execute function app_private.record_change();
create trigger course_subjects_audit after insert or update on course_subjects
  for each row execute function app_private.record_change();
create trigger chapters_audit after insert or update on chapters
  for each row execute function app_private.record_change();
create trigger topics_audit after insert or update on topics
  for each row execute function app_private.record_change();
create trigger batches_audit after insert or update on batches
  for each row execute function app_private.record_change();
create trigger batch_members_audit after insert or update on batch_members
  for each row execute function app_private.record_change();
create trigger topic_progress_audit after insert or update on topic_progress
  for each row execute function app_private.record_change();
create trigger batch_notes_audit after insert or update on batch_notes
  for each row execute function app_private.record_change();

create or replace view audit_entries with (security_barrier) as
  select a.id, a.institute_id, a.branch_id, a.action, a.entity_type, a.entity_id, a.changes, a.created_at,
         u.name as actor_name,
         -- The person or thing the change was made to.
         coalesce(mu.name, v.email, b.name, co.name, su.name, csu.name, ch.name, t.name, ba.name, bmu.name, tpt.name, bn.title)
           as subject,
         -- The batch, course or subject it belongs to.
         coalesce(csc.name, chs.name, ts.name, bmb.name, tpb.name, bnb.name) as context
  from audit_log a
  left join auth."user" u on u.id = a.actor_user_id
  left join memberships m on a.entity_type = 'member' and m.id = a.entity_id
  left join auth."user" mu on mu.id = m.user_id
  left join invitations v on a.entity_type = 'invitation' and v.id = a.entity_id
  left join branches b on a.entity_type = 'branch' and b.id = a.entity_id
  left join courses co on a.entity_type = 'course' and co.id = a.entity_id
  left join subjects su on a.entity_type = 'subject' and su.id = a.entity_id
  left join course_subjects cs on a.entity_type = 'course_subject' and cs.id = a.entity_id
  left join subjects csu on csu.id = cs.subject_id
  left join courses csc on csc.id = cs.course_id
  left join chapters ch on a.entity_type = 'chapter' and ch.id = a.entity_id
  left join subjects chs on chs.id = ch.subject_id
  left join topics t on a.entity_type = 'topic' and t.id = a.entity_id
  left join subjects ts on ts.id = t.subject_id
  left join batches ba on a.entity_type = 'batch' and ba.id = a.entity_id
  left join batch_members bm on a.entity_type = 'batch_member' and bm.id = a.entity_id
  left join memberships bmm on bmm.id = bm.membership_id
  left join auth."user" bmu on bmu.id = bmm.user_id
  left join batches bmb on bmb.id = bm.batch_id
  left join topic_progress tp on a.entity_type = 'topic_progress' and tp.id = a.entity_id
  left join topics tpt on tpt.id = tp.topic_id
  left join batches tpb on tpb.id = tp.batch_id
  left join batch_notes bn on a.entity_type = 'batch_note' and bn.id = a.entity_id
  left join batches bnb on bnb.id = bn.batch_id
  where a.institute_id in (select app_private.owned_institutes())
    or a.branch_id in (select app_private.administered_branches());

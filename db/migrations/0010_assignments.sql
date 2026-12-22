-- Assignments, the files that go with them, and marks.
--
-- A teacher gives an assignment to a batch. Students hand in photos or a PDF, and the teacher
-- returns the work with marks, or asks for it again. Students change their work only through
-- the functions below, which check the deadline and keep handed-in work as it was.

create type submission_status as enum ('draft', 'handed_in', 'redo', 'returned');
create type file_kind as enum ('pdf', 'jpeg');

create table assignments (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  branch_id uuid not null,
  batch_id uuid not null,
  topic_id uuid,
  name text not null check (length(btrim(name)) between 2 and 200),
  instructions text check (length(instructions) <= 5000),
  max_marks integer not null check (max_marks between 1 and 1000),
  due_at timestamptz not null,
  allow_late boolean not null default true,
  is_active boolean not null default true,
  created_by text not null references auth."user" (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (batch_id, id),
  foreign key (institute_id, branch_id, batch_id) references batches (institute_id, branch_id, id),
  foreign key (institute_id, topic_id) references topics (institute_id, id)
);
create index assignments_batch_idx on assignments (batch_id, due_at);
create index assignments_institute_idx on assignments (institute_id, due_at);

-- Kept apart, because students can read their assignments but never the marking guide.
create table assignment_guides (
  assignment_id uuid primary key,
  batch_id uuid not null,
  guide text not null check (length(guide) <= 5000),
  updated_at timestamptz not null default now(),
  foreign key (batch_id, assignment_id) references assignments (batch_id, id)
);

-- The work of one student for one assignment. Someone who hands in on paper gets a row
-- only when the teacher marks it.
create table submissions (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  branch_id uuid not null,
  batch_id uuid not null,
  assignment_id uuid not null,
  membership_id uuid not null,
  -- The student's name when they started.
  name text not null,
  status submission_status not null default 'draft',
  answer text check (length(answer) <= 5000),
  handed_in_at timestamptz,
  is_late boolean not null default false,
  marks numeric(6, 2) check (marks >= 0),
  feedback text check (length(feedback) <= 2000),
  marked_by text references auth."user" (id),
  marked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (assignment_id, membership_id),
  unique (assignment_id, id),
  check ((status = 'returned') = (marks is not null)),
  foreign key (institute_id, branch_id, batch_id) references batches (institute_id, branch_id, id),
  foreign key (batch_id, assignment_id) references assignments (batch_id, id),
  foreign key (branch_id, membership_id) references memberships (branch_id, id)
);
create index submissions_member_idx on submissions (membership_id);
create index submissions_waiting_idx on submissions (batch_id) where status = 'handed_in';

-- Without a submission it is a file from the teacher, such as the questions.
create table assignment_files (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  batch_id uuid not null,
  assignment_id uuid not null,
  submission_id uuid,
  name text not null check (length(btrim(name)) between 1 and 200),
  kind file_kind not null,
  size integer not null generated always as (octet_length(content)) stored,
  content bytea not null check (
    octet_length(content) between 100 and 5242880
    and substring(content from 1 for 3) = case kind when 'pdf' then '\x255044'::bytea else '\xffd8ff'::bytea end
  ),
  created_at timestamptz not null default now(),
  foreign key (batch_id, assignment_id) references assignments (batch_id, id),
  foreign key (assignment_id, submission_id) references submissions (assignment_id, id)
);
-- Photos and PDFs are compressed already.
alter table assignment_files alter column content set storage external;
create index assignment_files_assignment_idx on assignment_files (assignment_id);
create index assignment_files_submission_idx on assignment_files (submission_id);

-- Rules for changes ---------------------------------------------------------------

create function app_private.check_assignment() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if new.max_marks <> old.max_marks
     and exists (select 1 from submissions where assignment_id = old.id and status = 'returned') then
    raise exception 'marks_given';
  end if;
  new.updated_at := now();
  return new;
end
$$;
create trigger assignments_check before update on assignments
  for each row execute function app_private.check_assignment();

create function app_private.leads_batch(p_batch_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select p_batch_id in (select app_private.led_batches()) $$;

-- The asking student's own work for an assignment, locked and ready to change.
create function app_private.open_work(p_assignment_id uuid) returns submissions
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_assignment assignments;
  v_member uuid;
  v_work submissions;
begin
  select * into v_assignment from assignments where id = p_assignment_id and is_active;
  select m.id into v_member from batch_members bm join memberships m on m.id = bm.membership_id
    where bm.batch_id = v_assignment.batch_id and bm.is_active
      and m.user_id = app_private.user_id() and m.status = 'active' and m.role = 'student';
  if v_member is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  insert into submissions (institute_id, branch_id, batch_id, assignment_id, membership_id, name)
    values (v_assignment.institute_id, v_assignment.branch_id, v_assignment.batch_id, v_assignment.id, v_member,
            app_private.member_name(v_member))
    on conflict (assignment_id, membership_id) do nothing;
  select * into v_work from submissions
    where assignment_id = p_assignment_id and membership_id = v_member for update;
  if v_work.status not in ('draft', 'redo') then
    raise exception 'already_handed_in';
  end if;
  -- Work the teacher asked for again is accepted at any time.
  if v_work.status = 'draft' and now() > v_assignment.due_at and not v_assignment.allow_late then
    raise exception 'too_late';
  end if;
  return v_work;
end
$$;

-- Adds a file: to the assignment itself for those who lead the batch, to their own work for a student.
create function add_assignment_file(p_assignment_id uuid, p_name text, p_kind file_kind, p_content bytea) returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_assignment assignments;
  v_work submissions;
  v_id uuid;
begin
  select * into v_assignment from assignments where id = p_assignment_id;
  if app_private.leads_batch(v_assignment.batch_id) then
    perform 1 from assignments where id = p_assignment_id for update;
  else
    v_work := app_private.open_work(p_assignment_id);
  end if;
  if (select count(*) from assignment_files
      where assignment_id = p_assignment_id and submission_id is not distinct from v_work.id) >= 10 then
    raise exception 'too_many_files';
  end if;
  insert into assignment_files (institute_id, batch_id, assignment_id, submission_id, name, kind, content)
    values (v_assignment.institute_id, v_assignment.batch_id, v_assignment.id, v_work.id, p_name, p_kind, p_content)
    returning id into v_id;
  return v_id;
end
$$;

create function remove_assignment_file(p_file_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_file record;
  v_work submissions;
begin
  select assignment_id, batch_id, submission_id into v_file from assignment_files where id = p_file_id;
  if v_file.submission_id is null then
    if v_file.batch_id is null or not app_private.leads_batch(v_file.batch_id) then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
  else
    v_work := app_private.open_work(v_file.assignment_id);
    if v_work.id <> v_file.submission_id then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
  end if;
  delete from assignment_files where id = p_file_id;
end
$$;

create function hand_in_work(p_assignment_id uuid, p_answer text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_work submissions := app_private.open_work(p_assignment_id);
begin
  if nullif(btrim(p_answer), '') is null
     and not exists (select 1 from assignment_files where submission_id = v_work.id) then
    raise exception 'nothing_to_hand_in';
  end if;
  update submissions set
    status = 'handed_in', answer = nullif(btrim(p_answer), ''), handed_in_at = now(), updated_at = now(),
    -- Doing it again when asked does not make it late.
    is_late = case when v_work.status = 'redo' then is_late
                   else now() > (select due_at from assignments where id = p_assignment_id) end
  where id = v_work.id;
end
$$;

-- A student may take work back to change it, until it is marked or the time is over.
create function take_back_work(p_assignment_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_assignment assignments;
  v_work submissions;
begin
  select * into v_assignment from assignments where id = p_assignment_id and is_active;
  select s.* into v_work from submissions s
    where s.assignment_id = v_assignment.id and s.membership_id in (select app_private.own_memberships()) for update;
  if v_work.id is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_work.status <> 'handed_in' then
    raise exception 'already_marked';
  end if;
  -- Comments are there only when the teacher has asked for it again.
  if v_work.feedback is null and now() > v_assignment.due_at and not v_assignment.allow_late then
    raise exception 'too_late';
  end if;
  update submissions set
    status = case when feedback is null then 'draft' else 'redo' end::submission_status,
    handed_in_at = null, updated_at = now()
  where id = v_work.id;
end
$$;

-- Returns work with marks, or without marks to ask for it again. p_seen is when the work on the
-- teacher's screen was handed in, so that marks never land on work the teacher has not seen.
create function mark_work(
  p_assignment_id uuid, p_membership_id uuid, p_marks numeric, p_feedback text, p_seen timestamptz
) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_assignment assignments;
  v_work submissions;
begin
  select * into v_assignment from assignments where id = p_assignment_id;
  if v_assignment.id is null or not app_private.leads_batch(v_assignment.batch_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- The lock makes marking and a change of the highest marks take turns.
  select * into v_assignment from assignments where id = p_assignment_id for share;
  if p_marks > v_assignment.max_marks then
    raise exception 'marks_too_high';
  end if;
  insert into submissions (institute_id, branch_id, batch_id, assignment_id, membership_id, name)
    select v_assignment.institute_id, v_assignment.branch_id, v_assignment.batch_id, v_assignment.id, m.id,
           app_private.member_name(m.id)
    from batch_members bm join memberships m on m.id = bm.membership_id
    where bm.batch_id = v_assignment.batch_id and bm.is_active and m.id = p_membership_id and m.role = 'student'
    on conflict (assignment_id, membership_id) do nothing;
  select * into v_work from submissions
    where assignment_id = p_assignment_id and membership_id = p_membership_id for update;
  if v_work.id is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if date_trunc('milliseconds', v_work.handed_in_at) is distinct from date_trunc('milliseconds', p_seen) then
    raise exception 'work_changed';
  end if;
  if p_marks is null and (v_work.handed_in_at is null or nullif(btrim(p_feedback), '') is null) then
    raise exception 'say_what_to_change';
  end if;
  update submissions set
    status = case when p_marks is null then 'redo' else 'returned' end::submission_status,
    marks = p_marks, feedback = nullif(btrim(p_feedback), ''),
    marked_by = app_private.user_id(), marked_at = now(), updated_at = now()
  where id = v_work.id;
end
$$;

-- Who may see and change what ------------------------------------------------------

alter table assignments enable row level security;
alter table assignment_guides enable row level security;
alter table submissions enable row level security;
alter table assignment_files enable row level security;

create policy assignments_read on assignments for select to lms_app
  using (batch_id in (select app_private.led_batches())
    or (is_active and batch_id in (select app_private.visible_batches())));
create policy assignments_insert on assignments for insert to lms_app
  with check (
    created_by = app_private.user_id()
    and batch_id in (select app_private.led_batches())
    and (topic_id is null or app_private.is_batch_topic(batch_id, topic_id))
  );
create policy assignments_update on assignments for update to lms_app
  using (batch_id in (select app_private.led_batches()))
  with check (
    batch_id in (select app_private.led_batches())
    and (topic_id is null or app_private.is_batch_topic(batch_id, topic_id))
  );

create policy assignment_guides_read on assignment_guides for select to lms_app
  using (batch_id in (select app_private.led_batches()));
create policy assignment_guides_insert on assignment_guides for insert to lms_app
  with check (batch_id in (select app_private.led_batches()));
create policy assignment_guides_update on assignment_guides for update to lms_app
  using (batch_id in (select app_private.led_batches()));

-- A teacher does not see work that is still being prepared.
create policy submissions_read on submissions for select to lms_app
  using (membership_id in (select app_private.own_memberships())
    or (status <> 'draft' and batch_id in (select app_private.led_batches())));

-- A file is as visible as the assignment or the work it belongs to.
create policy assignment_files_read on assignment_files for select to lms_app
  using (case when submission_id is null
    then exists (select 1 from assignments a where a.id = assignment_id)
    else exists (select 1 from submissions s where s.id = submission_id) end);

grant select, insert on assignments, assignment_guides to lms_app;
grant update (topic_id, name, instructions, max_marks, due_at, allow_late, is_active, updated_at) on assignments to lms_app;
grant update (guide, updated_at) on assignment_guides to lms_app;
grant select on submissions, assignment_files to lms_app;

-- Change record --------------------------------------------------------------------
-- Marks are a record themselves. Only a correction of marks that were given is added.

create trigger assignments_audit after insert or update on assignments
  for each row execute function app_private.record_change('assignment');
create trigger submissions_audit after update on submissions
  for each row when (old.status = 'returned' and new.marks is distinct from old.marks)
  execute function app_private.record_change('submission');

revoke execute on all functions in schema public, app_private from public;
grant execute on function
  add_assignment_file(uuid, text, file_kind, bytea), remove_assignment_file(uuid),
  hand_in_work(uuid, text), take_back_work(uuid),
  mark_work(uuid, uuid, numeric, text, timestamptz)
  to lms_app;

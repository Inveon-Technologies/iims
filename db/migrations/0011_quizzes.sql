-- The question bank, quizzes and exams, and their marks.
--
-- The bank belongs to the institute and only its staff can read it. A quiz gets its own copy
-- of each question, so a later correction in the bank never changes a result. Right answers
-- and marks are kept in tables of their own, which students can read only after the results
-- are released. Every answer is marked at the moment it is saved, so nothing has to run when
-- the time is over.

create type question_kind as enum ('one', 'many', 'number', 'written');
create type quiz_mode as enum ('online', 'paper');

create table questions (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  subject_id uuid not null,
  topic_id uuid,
  kind question_kind not null,
  body text not null check (length(btrim(body)) between 2 and 2000),
  options text[] not null default '{}',
  -- Places in the list of options, counted from 1.
  correct smallint[] not null default '{}',
  answer numeric,
  tolerance numeric not null default 0 check (tolerance >= 0),
  explanation text check (length(explanation) <= 2000),
  is_active boolean not null default true,
  created_by text not null references auth."user" (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (institute_id, subject_id) references subjects (institute_id, id),
  foreign key (institute_id, topic_id) references topics (institute_id, id),
  constraint question_is_complete check (
    case when kind in ('one', 'many') then
      cardinality(options) between 2 and 8 and cardinality(correct) >= 1
      and 1 <= all (correct) and cardinality(options) >= all (correct)
      and (kind = 'many' or cardinality(correct) = 1) and answer is null
    when kind = 'number' then answer is not null and options = '{}' and correct = '{}'
    else answer is null and options = '{}' and correct = '{}' end
  )
);
create index questions_subject_idx on questions (subject_id, created_at desc);

create table quizzes (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  branch_id uuid not null,
  batch_id uuid not null,
  mode quiz_mode not null,
  name text not null check (length(btrim(name)) between 2 and 200),
  instructions text check (length(instructions) <= 5000),
  -- An exam on paper happens at opens_at and has its highest marks set by hand.
  opens_at timestamptz not null,
  closes_at timestamptz,
  minutes integer check (minutes between 1 and 600),
  paper_marks integer check (paper_marks between 1 and 1000),
  -- Taken away for a wrong choice or number. An empty answer costs nothing.
  wrong_marks numeric(5, 2) not null default 0 check (wrong_marks >= 0),
  shuffle boolean not null default true,
  -- Results come out by themselves when the quiz closes.
  auto_release boolean not null default true,
  published_at timestamptz,
  released_at timestamptz,
  is_active boolean not null default true,
  created_by text not null references auth."user" (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (batch_id, id),
  foreign key (institute_id, branch_id, batch_id) references batches (institute_id, branch_id, id),
  constraint quiz_times check (closes_at > opens_at),
  check (case when mode = 'online' then closes_at is not null and paper_marks is null
              else closes_at is null and minutes is null and paper_marks is not null and not auto_release end)
);
create index quizzes_batch_idx on quizzes (batch_id, opens_at);
create index quizzes_institute_idx on quizzes (institute_id, opens_at);

create table quiz_questions (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null,
  quiz_id uuid not null,
  question_id uuid not null references questions (id),
  position integer not null,
  kind question_kind not null,
  body text not null,
  options text[] not null,
  marks numeric(5, 2) not null check (marks > 0 and marks <= 100),
  unique (quiz_id, question_id),
  unique (quiz_id, id),
  foreign key (batch_id, quiz_id) references quizzes (batch_id, id)
);

create table quiz_keys (
  quiz_question_id uuid primary key references quiz_questions (id) on delete cascade,
  batch_id uuid not null,
  quiz_id uuid not null,
  correct smallint[] not null,
  answer numeric,
  tolerance numeric not null,
  explanation text
);
create index quiz_keys_quiz_idx on quiz_keys (quiz_id);

-- One student's turn at an online quiz.
create table attempts (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null,
  branch_id uuid not null,
  quiz_id uuid not null,
  membership_id uuid not null,
  name text not null,
  started_at timestamptz not null default now(),
  ends_at timestamptz not null,
  handed_in_at timestamptz,
  unique (quiz_id, membership_id),
  unique (quiz_id, id),
  foreign key (batch_id, quiz_id) references quizzes (batch_id, id),
  foreign key (branch_id, membership_id) references memberships (branch_id, id)
);
create index attempts_member_idx on attempts (membership_id);

create table attempt_answers (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null,
  quiz_id uuid not null,
  attempt_id uuid not null,
  quiz_question_id uuid not null,
  chosen smallint[],
  number numeric,
  written text check (length(written) <= 10000),
  saved_at timestamptz not null default now(),
  unique (attempt_id, quiz_question_id),
  foreign key (quiz_id, attempt_id) references attempts (quiz_id, id),
  foreign key (quiz_id, quiz_question_id) references quiz_questions (quiz_id, id)
);
create index attempt_answers_quiz_idx on attempt_answers (quiz_id);

-- A written answer has no row here until the teacher marks it.
create table answer_marks (
  answer_id uuid primary key references attempt_answers (id) on delete cascade,
  batch_id uuid not null,
  quiz_id uuid not null,
  attempt_id uuid not null,
  marks numeric(6, 2) not null
);
create index answer_marks_attempt_idx on answer_marks (attempt_id);
create index answer_marks_quiz_idx on answer_marks (quiz_id);

-- Marks of an exam on paper. Empty marks mean that the student was absent.
create table paper_results (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  branch_id uuid not null,
  batch_id uuid not null,
  quiz_id uuid not null,
  membership_id uuid not null,
  name text not null,
  marks numeric(6, 2) check (marks >= 0),
  updated_at timestamptz not null default now(),
  unique (quiz_id, membership_id),
  foreign key (batch_id, quiz_id) references quizzes (batch_id, id),
  foreign key (branch_id, membership_id) references memberships (branch_id, id)
);
create index paper_results_member_idx on paper_results (membership_id);

-- Rules for changes ---------------------------------------------------------------

create function app_private.is_released(p_quiz quizzes) returns boolean
language sql stable set search_path = public, pg_temp
as $$ select p_quiz.released_at is not null or (p_quiz.auto_release and now() > p_quiz.closes_at) $$;

create function app_private.check_quiz() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  if new.published_at is not null and old.published_at is null then
    if new.mode = 'online' and not exists (select 1 from quiz_questions where quiz_id = new.id) then
      raise exception 'no_questions';
    end if;
    if new.closes_at <= now() then
      raise exception 'already_over';
    end if;
    new.published_at := now();
  end if;
  -- Once a student has started, the quiz stays the same for everyone. It can only close later.
  if (new.published_at is null, new.minutes, new.wrong_marks, new.opens_at)
       is distinct from (old.published_at is null, old.minutes, old.wrong_marks, old.opens_at)
     and exists (select 1 from attempts where quiz_id = old.id)
     or (new.closes_at <> old.closes_at and new.closes_at < (select max(ends_at) from attempts where quiz_id = old.id)) then
    raise exception 'quiz_started';
  end if;
  -- Nobody may read the answers first and then start the quiz.
  if (new.closes_at, new.auto_release) is distinct from (old.closes_at, old.auto_release)
     and old.published_at is not null and app_private.is_released(old) then
    raise exception 'results_are_out';
  end if;
  if new.paper_marks < (select max(marks) from paper_results where quiz_id = old.id) then
    raise exception 'marks_given';
  end if;
  if new.released_at is not null and old.released_at is null then
    if new.published_at is null or now() < coalesce(new.closes_at, new.opens_at) then
      raise exception 'not_over_yet';
    end if;
    new.released_at := now();
  end if;
  return new;
end
$$;
create trigger quizzes_check before update on quizzes
  for each row execute function app_private.check_quiz();

-- A new quiz is always a draft.
create function app_private.start_as_draft() returns trigger
language plpgsql set search_path = public, pg_temp
as $$
begin
  new.published_at := null;
  new.released_at := null;
  return new;
end
$$;
create trigger quizzes_draft before insert on quizzes
  for each row execute function app_private.start_as_draft();

-- The questions of a quiz are fixed once students can see it.
create function app_private.quiz_to_edit(p_quiz_id uuid) returns quizzes
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_quiz quizzes;
begin
  select * into v_quiz from quizzes where id = p_quiz_id;
  if v_quiz.id is null or not app_private.leads_batch(v_quiz.batch_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select * into v_quiz from quizzes where id = p_quiz_id for update;
  if v_quiz.mode <> 'online' or v_quiz.published_at is not null then
    raise exception 'quiz_published';
  end if;
  return v_quiz;
end
$$;

create function add_quiz_questions(p_quiz_id uuid, p_question_ids uuid[], p_marks numeric) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_quiz quizzes := app_private.quiz_to_edit(p_quiz_id);
  v_last integer := (select coalesce(max(position), 0) from quiz_questions where quiz_id = p_quiz_id);
begin
  insert into quiz_questions (batch_id, quiz_id, question_id, position, kind, body, options, marks)
    select v_quiz.batch_id, v_quiz.id, q.id, v_last + row_number() over (order by c.place), q.kind, q.body, q.options, p_marks
    from unnest(p_question_ids) with ordinality c(id, place)
    join questions q on q.id = c.id and q.institute_id = v_quiz.institute_id and q.is_active
    on conflict (quiz_id, question_id) do nothing;
  insert into quiz_keys (quiz_question_id, batch_id, quiz_id, correct, answer, tolerance, explanation)
    select x.id, x.batch_id, x.quiz_id, q.correct, q.answer, q.tolerance, q.explanation
    from quiz_questions x join questions q on q.id = x.question_id
    where x.quiz_id = v_quiz.id
    on conflict (quiz_question_id) do nothing;
  if (select count(*) from quiz_questions where quiz_id = v_quiz.id) > 200 then
    raise exception 'too_many_questions';
  end if;
end
$$;

create function set_question_marks(p_quiz_question_id uuid, p_marks numeric) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  perform app_private.quiz_to_edit((select quiz_id from quiz_questions where id = p_quiz_question_id));
  update quiz_questions set marks = p_marks where id = p_quiz_question_id;
end
$$;

create function remove_quiz_question(p_quiz_question_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  perform app_private.quiz_to_edit((select quiz_id from quiz_questions where id = p_quiz_question_id));
  delete from quiz_questions where id = p_quiz_question_id;
end
$$;

-- Starts the asking student's turn, or returns the one they started before.
create function start_quiz(p_quiz_id uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_quiz quizzes;
  v_member uuid;
  v_attempt uuid;
begin
  -- The lock makes a start and a change of the quiz take turns.
  select * into v_quiz from quizzes
    where id = p_quiz_id and is_active and mode = 'online' and published_at is not null for share;
  select m.id into v_member from batch_members bm join memberships m on m.id = bm.membership_id
    where bm.batch_id = v_quiz.batch_id and bm.is_active
      and m.user_id = app_private.user_id() and m.status = 'active' and m.role = 'student';
  if v_member is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select id into v_attempt from attempts where quiz_id = p_quiz_id and membership_id = v_member;
  if v_attempt is not null then
    return v_attempt;
  end if;
  if now() < v_quiz.opens_at then
    raise exception 'not_open_yet';
  end if;
  if now() >= v_quiz.closes_at or v_quiz.released_at is not null then
    raise exception 'time_over';
  end if;
  insert into attempts (batch_id, branch_id, quiz_id, membership_id, name, ends_at)
    values (v_quiz.batch_id, v_quiz.branch_id, v_quiz.id, v_member, app_private.member_name(v_member),
            least(v_quiz.closes_at, now() + make_interval(mins => v_quiz.minutes)))
    on conflict (quiz_id, membership_id) do nothing;
  select id into v_attempt from attempts where quiz_id = p_quiz_id and membership_id = v_member;
  return v_attempt;
end
$$;

-- Saves one answer and marks it. An empty answer takes the earlier one back.
create function save_quiz_answer(p_quiz_question_id uuid, p_chosen smallint[], p_number numeric, p_written text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_question quiz_questions;
  v_key quiz_keys;
  v_attempt attempts;
  v_answer uuid;
  v_chosen smallint[] := (select array_agg(distinct c order by c) from unnest(p_chosen) c);
  v_written text := nullif(btrim(p_written), '');
  v_right boolean;
begin
  select * into v_question from quiz_questions where id = p_quiz_question_id;
  select * into v_attempt from attempts
    where quiz_id = v_question.quiz_id and membership_id in (select app_private.own_memberships()) for update;
  if v_attempt.id is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- A few seconds of patience for a slow connection.
  if v_attempt.handed_in_at is not null or now() > v_attempt.ends_at + interval '10 seconds' then
    raise exception 'time_over';
  end if;
  if (v_chosen is not null and v_question.kind not in ('one', 'many'))
     or 1 > any (v_chosen) or cardinality(v_question.options) < any (v_chosen)
     or (v_question.kind = 'one' and cardinality(v_chosen) > 1)
     or (p_number is not null and v_question.kind <> 'number')
     or (v_written is not null and v_question.kind <> 'written') then
    raise exception 'wrong_kind_of_answer';
  end if;

  delete from attempt_answers where attempt_id = v_attempt.id and quiz_question_id = v_question.id;
  if v_chosen is null and p_number is null and v_written is null then
    return;
  end if;
  insert into attempt_answers (batch_id, quiz_id, attempt_id, quiz_question_id, chosen, number, written)
    values (v_attempt.batch_id, v_attempt.quiz_id, v_attempt.id, v_question.id, v_chosen, p_number, v_written)
    returning id into v_answer;
  if v_question.kind = 'written' then
    return;
  end if;
  select * into v_key from quiz_keys where quiz_question_id = v_question.id;
  v_right := case when v_question.kind = 'number' then abs(p_number - v_key.answer) <= v_key.tolerance
                  else v_chosen <@ v_key.correct and v_chosen @> v_key.correct end;
  insert into answer_marks (answer_id, batch_id, quiz_id, attempt_id, marks)
    values (v_answer, v_attempt.batch_id, v_attempt.quiz_id, v_attempt.id,
            case when v_right then v_question.marks
                 else -(select wrong_marks from quizzes where id = v_attempt.quiz_id) end);
end
$$;

create function hand_in_quiz(p_quiz_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  update attempts set handed_in_at = least(now(), ends_at)
    where quiz_id = p_quiz_id and handed_in_at is null and membership_id in (select app_private.own_memberships());
end
$$;

-- The teacher's marks for a written answer.
create function mark_written_answer(p_answer_id uuid, p_marks numeric) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_answer attempt_answers;
  v_question quiz_questions;
  v_attempt attempts;
begin
  select * into v_answer from attempt_answers where id = p_answer_id;
  select * into v_question from quiz_questions where id = v_answer.quiz_question_id;
  if v_question.kind is distinct from 'written' or not app_private.leads_batch(v_answer.batch_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select * into v_attempt from attempts where id = v_answer.attempt_id for update;
  if v_attempt.handed_in_at is null and now() <= v_attempt.ends_at + interval '10 seconds' then
    raise exception 'still_writing';
  end if;
  if p_marks is null or p_marks < 0 or p_marks > v_question.marks then
    raise exception 'marks_too_high';
  end if;
  insert into answer_marks (answer_id, batch_id, quiz_id, attempt_id, marks)
    values (v_answer.id, v_answer.batch_id, v_answer.quiz_id, v_answer.attempt_id, p_marks)
    on conflict (answer_id) do update set marks = excluded.marks;
end
$$;

-- Saves the marks of an exam on paper for many students at once.
create function save_paper_marks(p_quiz_id uuid, p_members uuid[], p_marks numeric[]) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_quiz quizzes;
begin
  select * into v_quiz from quizzes where id = p_quiz_id and mode = 'paper';
  if v_quiz.id is null or not app_private.leads_batch(v_quiz.batch_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- The lock makes this and a change of the highest marks take turns.
  select * into v_quiz from quizzes where id = p_quiz_id for update;
  if v_quiz.paper_marks < any (p_marks) then
    raise exception 'marks_too_high';
  end if;
  insert into paper_results (institute_id, branch_id, batch_id, quiz_id, membership_id, name, marks)
    select v_quiz.institute_id, v_quiz.branch_id, v_quiz.batch_id, v_quiz.id, m.id, app_private.member_name(m.id), x.marks
    from unnest(p_members, p_marks) x(member, marks)
    join memberships m on m.id = x.member and m.role = 'student'
    join batch_members bm on bm.membership_id = m.id and bm.batch_id = v_quiz.batch_id
    on conflict (quiz_id, membership_id) do update set marks = excluded.marks, updated_at = now()
      where paper_results.marks is distinct from excluded.marks;
end
$$;

-- Who may see and change what ------------------------------------------------------

create function app_private.own_attempts() returns setof uuid
language sql stable security definer set search_path = public, pg_temp
as $$ select id from attempts where membership_id in (select app_private.own_memberships()) $$;

create function app_private.attempted_quizzes() returns setof uuid
language sql stable security definer set search_path = public, pg_temp
as $$ select quiz_id from attempts where membership_id in (select app_private.own_memberships()) $$;

create function app_private.released_quizzes() returns setof uuid
language sql stable security definer set search_path = public, pg_temp
as $$
  select q.id from quizzes q
  where q.batch_id in (select app_private.visible_batches()) and q.is_active and app_private.is_released(q)
$$;

create function app_private.is_subject_topic(p_subject_id uuid, p_topic_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select exists (select 1 from topics where id = p_topic_id and subject_id = p_subject_id) $$;

alter table questions enable row level security;
alter table quizzes enable row level security;
alter table quiz_questions enable row level security;
alter table quiz_keys enable row level security;
alter table attempts enable row level security;
alter table attempt_answers enable row level security;
alter table answer_marks enable row level security;
alter table paper_results enable row level security;

create policy questions_read on questions for select to lms_app
  using (institute_id in (select app_private.staffed_institutes()));
create policy questions_insert on questions for insert to lms_app
  with check (
    created_by = app_private.user_id()
    and institute_id in (select app_private.staffed_institutes())
    and (topic_id is null or app_private.is_subject_topic(subject_id, topic_id))
  );
-- Everyone who teaches can use the whole bank, but changes only the questions they wrote.
create policy questions_update on questions for update to lms_app
  using (
    institute_id in (select app_private.owned_institutes())
    or (created_by = app_private.user_id() and institute_id in (select app_private.staffed_institutes()))
  )
  with check (topic_id is null or app_private.is_subject_topic(subject_id, topic_id));

create policy quizzes_read on quizzes for select to lms_app
  using (batch_id in (select app_private.led_batches())
    or (is_active and published_at is not null and batch_id in (select app_private.visible_batches())));
create policy quizzes_insert on quizzes for insert to lms_app
  with check (created_by = app_private.user_id() and batch_id in (select app_private.led_batches()));
create policy quizzes_update on quizzes for update to lms_app
  using (batch_id in (select app_private.led_batches()));

-- Students see the questions only from the moment they start.
create policy quiz_questions_read on quiz_questions for select to lms_app
  using (batch_id in (select app_private.led_batches()) or quiz_id in (select app_private.attempted_quizzes()));
create policy quiz_keys_read on quiz_keys for select to lms_app
  using (batch_id in (select app_private.led_batches())
    or (quiz_id in (select app_private.attempted_quizzes()) and quiz_id in (select app_private.released_quizzes())));
create policy attempts_read on attempts for select to lms_app
  using (batch_id in (select app_private.led_batches()) or membership_id in (select app_private.own_memberships()));
create policy attempt_answers_read on attempt_answers for select to lms_app
  using (batch_id in (select app_private.led_batches()) or attempt_id in (select app_private.own_attempts()));
create policy answer_marks_read on answer_marks for select to lms_app
  using (batch_id in (select app_private.led_batches())
    or (attempt_id in (select app_private.own_attempts()) and quiz_id in (select app_private.released_quizzes())));
create policy paper_results_read on paper_results for select to lms_app
  using (batch_id in (select app_private.led_batches())
    or (membership_id in (select app_private.own_memberships()) and quiz_id in (select app_private.released_quizzes())));

grant select, insert on questions, quizzes to lms_app;
grant update (subject_id, topic_id, kind, body, options, correct, answer, tolerance, explanation, is_active, updated_at)
  on questions to lms_app;
grant update (name, instructions, opens_at, closes_at, minutes, paper_marks, wrong_marks, shuffle, auto_release,
  published_at, released_at, is_active, updated_at) on quizzes to lms_app;
grant select on quiz_questions, quiz_keys, attempts, attempt_answers, answer_marks, paper_results to lms_app;

-- Change record --------------------------------------------------------------------

create trigger quizzes_audit after insert or update on quizzes
  for each row execute function app_private.record_change('quiz');
create trigger paper_results_audit after update on paper_results
  for each row when (new.marks is distinct from old.marks) execute function app_private.record_change('paper_result');

revoke execute on all functions in schema public, app_private from public;
grant execute on function
  add_quiz_questions(uuid, uuid[], numeric), set_question_marks(uuid, numeric), remove_quiz_question(uuid),
  start_quiz(uuid), save_quiz_answer(uuid, smallint[], numeric, text), hand_in_quiz(uuid),
  mark_written_answer(uuid, numeric), save_paper_marks(uuid, uuid[], numeric[]),
  app_private.own_attempts(), app_private.attempted_quizzes(), app_private.released_quizzes(),
  app_private.is_subject_topic(uuid, uuid)
  to lms_app;

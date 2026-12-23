-- Pictures in questions, a different set of questions for each student, and questions drafted by the assistant.

-- Pictures ---------------------------------------------------------------------------------------------------

-- A picture never changes, so a quiz can use the same one as the bank.
create table question_pictures (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null references institutes (id),
  content bytea not null check (octet_length(content) between 100 and 1048576 and substring(content from 1 for 3) = '\xffd8ff'::bytea),
  created_by text not null references auth."user" (id),
  created_at timestamptz not null default now(),
  unique (institute_id, id)
);
alter table question_pictures alter column content set storage external;

alter table questions add column picture_id uuid,
  add foreign key (institute_id, picture_id) references question_pictures (institute_id, id);
alter table quiz_questions add column picture_id uuid references question_pictures (id);
create index quiz_questions_picture_idx on quiz_questions (picture_id) where picture_id is not null;

-- The copy for the quiz takes the picture along.
create function app_private.copy_picture() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  new.picture_id := (select picture_id from questions where id = new.question_id);
  return new;
end
$$;
create trigger quiz_questions_picture before insert on quiz_questions
  for each row execute function app_private.copy_picture();

-- A different set of questions for each student ----------------------------------------------------------------

-- How many of the quiz's questions each student gets. Empty means all.
alter table quizzes add column draw integer check (draw between 1 and 200),
  add check (draw is null or mode = 'online');
alter table attempts add column drawn uuid[];

create function app_private.check_draw() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if new.draw is distinct from old.draw and exists (select 1 from attempts where quiz_id = old.id) then
    raise exception 'quiz_started';
  end if;
  if new.draw is not null and new.published_at is not null and (old.published_at is null or new.draw is distinct from old.draw) then
    if (select count(*) from quiz_questions where quiz_id = new.id) < new.draw then
      raise exception 'too_few_questions';
    end if;
    -- Otherwise the highest marks would differ from student to student.
    if (select count(distinct marks) from quiz_questions where quiz_id = new.id) > 1 then
      raise exception 'marks_differ';
    end if;
  end if;
  return new;
end
$$;
create trigger quizzes_draw before update on quizzes
  for each row execute function app_private.check_draw();

create function app_private.draw_questions() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_draw integer := (select draw from quizzes where id = new.quiz_id);
begin
  if v_draw is not null then
    new.drawn := array(select id from quiz_questions where quiz_id = new.quiz_id order by random() limit v_draw);
  end if;
  return new;
end
$$;
create trigger attempts_draw before insert on attempts
  for each row execute function app_private.draw_questions();

create function app_private.check_drawn() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if exists (select 1 from attempts where id = new.attempt_id and drawn is not null and not new.quiz_question_id = any (drawn)) then
    raise insufficient_privilege;
  end if;
  return new;
end
$$;
create trigger attempt_answers_drawn before insert on attempt_answers
  for each row execute function app_private.check_drawn();

-- What the student's own turns are about, and nothing of what classmates got.
create function app_private.own_quiz_questions() returns setof uuid
language sql stable security definer set search_path = public, pg_temp
as $$
  select q.id from attempts a join quiz_questions q on q.quiz_id = a.quiz_id
  where a.membership_id in (select app_private.own_memberships()) and (a.drawn is null or q.id = any (a.drawn))
$$;

drop policy quiz_questions_read on quiz_questions;
create policy quiz_questions_read on quiz_questions for select to lms_app
  using (batch_id in (select app_private.led_batches()) or id in (select app_private.own_quiz_questions()));
drop policy quiz_keys_read on quiz_keys;
create policy quiz_keys_read on quiz_keys for select to lms_app
  using (batch_id in (select app_private.led_batches())
    or (quiz_question_id in (select app_private.own_quiz_questions()) and quiz_id in (select app_private.released_quizzes())));

create function app_private.own_quiz_pictures() returns setof uuid
language sql stable security definer set search_path = public, pg_temp
as $$ select picture_id from quiz_questions where picture_id is not null and id in (select app_private.own_quiz_questions()) $$;

alter table question_pictures enable row level security;
create policy question_pictures_read on question_pictures for select to lms_app
  using (institute_id in (select app_private.staffed_institutes()) or id in (select app_private.own_quiz_pictures()));
create policy question_pictures_insert on question_pictures for insert to lms_app
  with check (created_by = app_private.user_id() and institute_id in (select app_private.staffed_institutes()));
grant select, insert on question_pictures to lms_app;
grant update (picture_id) on questions to lms_app;
grant update (draw) on quizzes to lms_app;

-- Pictures that were uploaded but never saved with a question.
create function clear_unused_pictures() returns void
language sql security definer set search_path = public, pg_temp
as $$
  delete from question_pictures p where p.created_at < now() - interval '2 days'
    and not exists (select 1 from questions where picture_id = p.id) and not exists (select 1 from quiz_questions where picture_id = p.id)
$$;
create index questions_picture_idx on questions (picture_id) where picture_id is not null;

-- Questions drafted by the assistant ---------------------------------------------------------------------------

-- The drafts are only suggestions. They reach the bank when a teacher picks them.
create table question_requests (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  subject_id uuid not null,
  topic_id uuid,
  kinds question_kind[] not null check (cardinality(kinds) between 1 and 4),
  wanted integer not null check (wanted between 1 and 20),
  wishes text check (length(wishes) <= 5000),
  status check_status not null default 'waiting',
  attempts integer not null default 0,
  next_try_at timestamptz not null default now(),
  drafts jsonb,
  problem text check (length(problem) <= 300),
  requested_by text not null references auth."user" (id),
  created_at timestamptz not null default now(),
  -- Picked from or thrown away.
  closed_at timestamptz,
  check (status <> 'done' or jsonb_typeof(drafts) = 'array'),
  foreign key (institute_id, subject_id) references subjects (institute_id, id),
  foreign key (institute_id, topic_id) references topics (institute_id, id)
);
create index question_requests_waiting_idx on question_requests (next_try_at) where status in ('waiting', 'working');
create index question_requests_person_idx on question_requests (requested_by, created_at desc);
create index question_requests_month_idx on question_requests (institute_id, created_at);

-- What the institute has asked the assistant this month. Drafting a set of questions counts like checking one piece of work.
create function app_private.ai_used(p_institute_id uuid) returns integer
language sql stable security definer set search_path = public, pg_temp
as $$
  with month as (
    select date_trunc('month', app_private.local_now(p_institute_id)) at time zone (select timezone from institutes where id = p_institute_id) as start
  )
  select ((select count(*) from work_checks c, month m where c.institute_id = p_institute_id and c.status <> 'failed' and c.created_at >= m.start)
        + (select count(*) from question_requests r, month m where r.institute_id = p_institute_id and r.status <> 'failed' and r.created_at >= m.start))::integer
$$;
create or replace function ai_checks_used(p_institute_id uuid) returns integer
language sql stable security definer set search_path = public, pg_temp
as $$ select case when p_institute_id in (select app_private.staffed_institutes()) then app_private.ai_used(p_institute_id) else 0 end $$;

create function request_questions(
  p_institute_id uuid, p_subject_id uuid, p_topic_id uuid, p_kinds question_kind[], p_wanted integer, p_wishes text, p_monthly_limit integer
) returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  if p_institute_id not in (select app_private.staffed_institutes())
     or (p_topic_id is not null and not app_private.is_subject_topic(p_subject_id, p_topic_id)) then
    raise insufficient_privilege;
  end if;
  perform 1 from ai_settings where institute_id = p_institute_id and is_on for update;
  if not found then
    raise exception 'ai_off';
  end if;
  if ai_checks_used(p_institute_id) >= p_monthly_limit then
    raise exception 'ai_limit';
  end if;
  if exists (select 1 from question_requests where institute_id = p_institute_id and requested_by = app_private.user_id() and status in ('waiting', 'working')) then
    raise exception 'still_drafting';
  end if;
  update question_requests set closed_at = now()
    where institute_id = p_institute_id and requested_by = app_private.user_id() and closed_at is null;
  insert into question_requests (institute_id, subject_id, topic_id, kinds, wanted, wishes, requested_by)
    values (p_institute_id, p_subject_id, p_topic_id, p_kinds, p_wanted, p_wishes, app_private.user_id()) returning id into v_id;
  return v_id;
end
$$;

create function claim_question_requests(p_limit integer)
returns table (id uuid, attempts integer, subject text, topic text, kinds text[], wanted integer, wishes text, is_current boolean)
language sql security definer set search_path = public, pg_temp
as $$
  with taken as (
    update question_requests set status = 'working', attempts = question_requests.attempts + 1, next_try_at = now() + interval '15 minutes'
    where question_requests.id in (
      select w.id from question_requests w where w.status in ('waiting', 'working') and w.next_try_at <= now()
      order by w.next_try_at limit p_limit for update skip locked
    )
    returning question_requests.*
  )
  select t.id, t.attempts, s.name, tp.name, t.kinds::text[], t.wanted, t.wishes,
         exists (select 1 from ai_settings i where i.institute_id = t.institute_id and i.is_on)
  from taken t join subjects s on s.id = t.subject_id left join topics tp on tp.id = t.topic_id
$$;

create function finish_question_request(p_id uuid, p_drafts jsonb, p_problem text, p_retry_at timestamptz) returns void
language sql security definer set search_path = public, pg_temp
as $$
  update question_requests set
    status = case when p_problem is null then 'done' when p_retry_at is null then 'failed' else 'waiting' end::check_status,
    drafts = p_drafts, problem = left(p_problem, 300), next_try_at = coalesce(p_retry_at, next_try_at)
  where id = p_id and status = 'working'
$$;

alter table question_requests enable row level security;
create policy question_requests_read on question_requests for select to lms_app
  using (requested_by = app_private.user_id() and institute_id in (select app_private.staffed_institutes()));
create policy question_requests_update on question_requests for update to lms_app
  using (requested_by = app_private.user_id() and status in ('done', 'failed') and institute_id in (select app_private.staffed_institutes()));
grant select on question_requests to lms_app;
grant update (closed_at) on question_requests to lms_app;

revoke execute on all functions in schema public, app_private from public;
grant execute on function
  app_private.own_quiz_questions(), app_private.own_quiz_pictures(), clear_unused_pictures(),
  request_questions(uuid, uuid, uuid, question_kind[], integer, text, integer), claim_question_requests(integer),
  finish_question_request(uuid, jsonb, text, timestamptz)
  to lms_app;

-- Planned classes, online or in the room, with a recording, questions and feedback.
--
-- The link of an online class is kept apart, because a student gets it only at class time
-- and by joining, so the teacher can see who came. Joining is a hint and not attendance:
-- the teacher still decides who was present.

create table live_classes (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  branch_id uuid not null,
  batch_id uuid not null,
  name text not null check (length(btrim(name)) between 2 and 200),
  note text check (length(note) <= 2000),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  is_online boolean not null,
  recording_link text check (recording_link ~ '^https://' and length(recording_link) <= 2000),
  is_active boolean not null default true,
  created_by text not null references auth."user" (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (batch_id, id),
  foreign key (institute_id, branch_id, batch_id) references batches (institute_id, branch_id, id),
  constraint live_class_times check (ends_at > starts_at and ends_at <= starts_at + interval '12 hours')
);
create index live_classes_batch_idx on live_classes (batch_id, starts_at);
create index live_classes_institute_idx on live_classes (institute_id, starts_at);

create table live_class_links (
  class_id uuid primary key,
  batch_id uuid not null,
  link text not null check (link ~ '^https://' and length(link) <= 2000),
  foreign key (batch_id, class_id) references live_classes (batch_id, id)
);

create table live_class_joins (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null,
  class_id uuid not null,
  membership_id uuid not null references memberships (id),
  joined_at timestamptz not null default now(),
  unique (class_id, membership_id),
  foreign key (batch_id, class_id) references live_classes (batch_id, id)
);

-- The whole batch reads questions and answers. A student cannot see who asked, only their own.
create table class_questions (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null,
  class_id uuid not null,
  body text not null check (length(btrim(body)) between 2 and 2000),
  asked_at timestamptz not null default now(),
  answer text check (length(btrim(answer)) between 1 and 5000),
  answered_by text references auth."user" (id),
  answered_at timestamptz,
  is_active boolean not null default true,
  foreign key (batch_id, class_id) references live_classes (batch_id, id)
);
create index class_questions_class_idx on class_questions (class_id, asked_at);

create table class_question_askers (
  question_id uuid primary key references class_questions (id),
  batch_id uuid not null,
  membership_id uuid not null references memberships (id),
  name text not null
);

create table class_feedback (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null,
  class_id uuid not null,
  membership_id uuid not null references memberships (id),
  name text not null,
  stars smallint not null check (stars between 1 and 5),
  comment text check (length(comment) <= 2000),
  given_at timestamptz not null default now(),
  unique (class_id, membership_id),
  foreign key (batch_id, class_id) references live_classes (batch_id, id)
);

-- What students do ------------------------------------------------------------------

-- The asking student's membership in the batch of a class, or a refusal.
create function app_private.student_in_class(p_class_id uuid) returns uuid
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v_member uuid;
begin
  select m.id into v_member
    from live_classes c
    join batch_members bm on bm.batch_id = c.batch_id and bm.is_active
    join memberships m on m.id = bm.membership_id
    where c.id = p_class_id and c.is_active
      and m.user_id = app_private.user_id() and m.status = 'active' and m.role = 'student';
  if v_member is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return v_member;
end
$$;

create function join_live_class(p_class_id uuid) returns text
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_member uuid := app_private.student_in_class(p_class_id);
  v_class live_classes;
  v_link text;
begin
  select * into v_class from live_classes where id = p_class_id;
  select link into v_link from live_class_links where class_id = p_class_id;
  if v_link is null or not v_class.is_online then
    raise exception 'no_link';
  end if;
  if now() < v_class.starts_at - interval '15 minutes' then
    raise exception 'too_early';
  end if;
  -- Classes often run over.
  if now() > v_class.ends_at + interval '30 minutes' then
    raise exception 'class_over';
  end if;
  insert into live_class_joins (batch_id, class_id, membership_id) values (v_class.batch_id, v_class.id, v_member)
    on conflict (class_id, membership_id) do nothing;
  return v_link;
end
$$;

create function ask_in_class(p_class_id uuid, p_body text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_member uuid := app_private.student_in_class(p_class_id);
  v_batch uuid := (select batch_id from live_classes where id = p_class_id);
  v_question uuid;
begin
  if (select count(*) from class_questions q join class_question_askers a on a.question_id = q.id
      where q.class_id = p_class_id and a.membership_id = v_member) >= 20 then
    raise exception 'too_many_questions';
  end if;
  insert into class_questions (batch_id, class_id, body) values (v_batch, p_class_id, btrim(p_body)) returning id into v_question;
  insert into class_question_askers (question_id, batch_id, membership_id, name)
    values (v_question, v_batch, v_member, app_private.member_name(v_member));
end
$$;

-- A student can change their feedback. The class must have started.
create function give_class_feedback(p_class_id uuid, p_stars integer, p_comment text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_member uuid := app_private.student_in_class(p_class_id);
  v_class live_classes;
begin
  select * into v_class from live_classes where id = p_class_id;
  if now() < v_class.starts_at then
    raise exception 'not_started';
  end if;
  insert into class_feedback (batch_id, class_id, membership_id, name, stars, comment)
    values (v_class.batch_id, v_class.id, v_member, app_private.member_name(v_member), p_stars, nullif(btrim(p_comment), ''))
    on conflict (class_id, membership_id) do update set stars = excluded.stars, comment = excluded.comment, given_at = now();
end
$$;

-- What teachers do ------------------------------------------------------------------

create function app_private.stamp_answer() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if new.answer is distinct from old.answer then
    new.answered_by := case when new.answer is null then null else app_private.user_id() end;
    new.answered_at := case when new.answer is null then null else now() end;
  end if;
  return new;
end
$$;
create trigger class_questions_answer before update on class_questions
  for each row execute function app_private.stamp_answer();

alter table live_classes enable row level security;
alter table live_class_links enable row level security;
alter table live_class_joins enable row level security;
alter table class_questions enable row level security;
alter table class_question_askers enable row level security;
alter table class_feedback enable row level security;

create policy live_classes_read on live_classes for select to lms_app
  using (batch_id in (select app_private.led_batches())
    or (is_active and batch_id in (select app_private.visible_batches())));
create policy live_classes_insert on live_classes for insert to lms_app
  with check (created_by = app_private.user_id() and batch_id in (select app_private.led_batches()));
create policy live_classes_update on live_classes for update to lms_app
  using (batch_id in (select app_private.led_batches()));

create policy live_class_links_lead on live_class_links for all to lms_app
  using (batch_id in (select app_private.led_batches()));
create policy live_class_joins_read on live_class_joins for select to lms_app
  using (batch_id in (select app_private.led_batches()) or membership_id in (select app_private.own_memberships()));

create policy class_questions_read on class_questions for select to lms_app
  using (batch_id in (select app_private.led_batches())
    or (is_active and batch_id in (select app_private.visible_batches())));
create policy class_questions_update on class_questions for update to lms_app
  using (batch_id in (select app_private.led_batches()));
create policy class_question_askers_read on class_question_askers for select to lms_app
  using (batch_id in (select app_private.led_batches()) or membership_id in (select app_private.own_memberships()));
create policy class_feedback_read on class_feedback for select to lms_app
  using (batch_id in (select app_private.led_batches()) or membership_id in (select app_private.own_memberships()));

grant select, insert on live_classes, live_class_links to lms_app;
grant update (name, note, starts_at, ends_at, is_online, recording_link, is_active, updated_at) on live_classes to lms_app;
grant update (link) on live_class_links to lms_app;
grant select on live_class_joins, class_questions, class_question_askers, class_feedback to lms_app;
grant update (answer, is_active) on class_questions to lms_app;

create trigger live_classes_audit after insert or update on live_classes
  for each row execute function app_private.record_change('live_class');

revoke execute on all functions in schema public, app_private from public;
grant execute on function
  join_live_class(uuid), ask_in_class(uuid, text), give_class_feedback(uuid, integer, text)
  to lms_app;

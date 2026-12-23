-- Marks by criteria, and work that the assistant returns by itself where the teacher has chosen that.

-- [{"name", "marks"}], shown to students. Their marks add up to the highest marks.
alter table assignments
  add column criteria jsonb not null default '[]' check (jsonb_typeof(criteria) = 'array' and jsonb_array_length(criteria) <= 12),
  -- Work that the assistant is sure about goes back to the student without waiting for the teacher.
  add column auto_return boolean not null default false,
  add column auto_return_by text references auth."user" (id);
-- One for each criterion, in the same order.
alter table submissions add column scores numeric(6, 2)[], add column marked_by_ai boolean not null default false,
  add check (scores is null or marks is not null);
alter table work_checks add column scores numeric(6, 2)[];

create function app_private.check_criteria() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if jsonb_array_length(new.criteria) > 0 and (
    select sum((c ->> 'marks')::integer) <> new.max_marks or bool_or((c ->> 'marks')::integer < 1)
           or bool_or(length(btrim(coalesce(c ->> 'name', ''))) not between 1 and 200)
    from jsonb_array_elements(new.criteria) c
  ) then
    raise exception 'criteria_wrong';
  end if;
  if tg_op = 'UPDATE' and new.criteria <> old.criteria
     and exists (select 1 from submissions where assignment_id = old.id and status = 'returned') then
    raise exception 'criteria_used';
  end if;
  -- The one who chooses this answers for the marks.
  if new.auto_return and (tg_op = 'INSERT' or not old.auto_return) then
    new.auto_return_by := app_private.user_id();
  end if;
  return new;
end
$$;
create trigger assignments_criteria before insert or update on assignments
  for each row execute function app_private.check_criteria();
grant update (criteria, auto_return) on assignments to lms_app;

-- As before, with the marks for each criterion.
drop function mark_work(uuid, uuid, numeric, text, timestamptz);
create function mark_work(
  p_assignment_id uuid, p_membership_id uuid, p_marks numeric, p_feedback text, p_seen timestamptz, p_scores numeric[] default null
) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_assignment assignments;
  v_work submissions;
  v_marks numeric := p_marks;
begin
  select * into v_assignment from assignments where id = p_assignment_id;
  if v_assignment.id is null or not app_private.leads_batch(v_assignment.batch_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- The lock makes marking and a change of the highest marks take turns.
  select * into v_assignment from assignments where id = p_assignment_id for share;
  if p_marks is not null and jsonb_array_length(v_assignment.criteria) > 0 then
    if coalesce(cardinality(p_scores), 0) <> jsonb_array_length(v_assignment.criteria) or exists (
      select 1 from unnest(p_scores) with ordinality s(score, place)
      where s.score is null or s.score < 0 or s.score > (v_assignment.criteria -> (s.place::integer - 1) ->> 'marks')::numeric
    ) then
      raise exception 'scores_wrong';
    end if;
    v_marks := (select sum(score) from unnest(p_scores) s(score));
  end if;
  if v_marks > v_assignment.max_marks then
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
  if v_marks is null and (v_work.handed_in_at is null or nullif(btrim(p_feedback), '') is null) then
    raise exception 'say_what_to_change';
  end if;
  update submissions set
    status = case when v_marks is null then 'redo' else 'returned' end::submission_status,
    marks = v_marks, feedback = nullif(btrim(p_feedback), ''),
    scores = case when v_marks is not null and jsonb_array_length(v_assignment.criteria) > 0 then p_scores end,
    marked_by = app_private.user_id(), marked_at = now(), marked_by_ai = false, updated_at = now()
  where id = v_work.id;
end
$$;

-- Asks for a check of work that was handed in where the teacher has chosen automatic marking.
create function request_auto_checks(p_monthly_limit integer) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_institute uuid;
begin
  for v_institute in
    select i.institute_id from ai_settings i where i.is_on and exists (
      select 1 from assignments a join submissions s on s.assignment_id = a.id
      where a.institute_id = i.institute_id and a.auto_return and a.is_active and s.status = 'handed_in'
        and not exists (select 1 from work_checks c where c.submission_id = s.id and c.handed_in_at = s.handed_in_at)
    )
    -- Another copy of the app may be doing the same, so each institute is taken by one of them.
    for update skip locked
  loop
    insert into work_checks (institute_id, batch_id, assignment_id, submission_id, handed_in_at, requested_by)
      select s.institute_id, s.batch_id, s.assignment_id, s.id, s.handed_in_at, a.auto_return_by
      from submissions s join assignments a on a.id = s.assignment_id
      where a.institute_id = v_institute and a.auto_return and a.is_active and s.status = 'handed_in'
        and not exists (select 1 from work_checks c where c.submission_id = s.id and c.handed_in_at = s.handed_in_at)
      order by s.handed_in_at limit greatest(0, p_monthly_limit - app_private.ai_used(v_institute))
      on conflict (submission_id) where status in ('waiting', 'working') do nothing;
  end loop;
end
$$;

drop function claim_checks(integer);
create function claim_checks(p_limit integer)
returns table (id uuid, attempts integer, title text, instructions text, guide text, topic text, max_marks integer, criteria jsonb, answer text,
               is_current boolean, work_bytes bigint)
language sql security definer set search_path = public, pg_temp
as $$
  with taken as (
    update work_checks set status = 'working', attempts = work_checks.attempts + 1, next_try_at = now() + interval '15 minutes'
    where work_checks.id in (
      select w.id from work_checks w where w.status in ('waiting', 'working') and w.next_try_at <= now()
      order by w.next_try_at limit p_limit for update skip locked
    )
    returning work_checks.*
  )
  select t.id, t.attempts, a.name, a.instructions, g.guide, tp.name, a.max_marks, a.criteria, s.answer,
         -- Turned off, marked or taken back in the meantime.
         s.status = 'handed_in' and s.handed_in_at = t.handed_in_at
           and exists (select 1 from ai_settings i where i.institute_id = t.institute_id and i.is_on),
         (select coalesce(sum(f.size), 0) from assignment_files f where f.submission_id = s.id)
  from taken t
  join assignments a on a.id = t.assignment_id
  join submissions s on s.id = t.submission_id
  left join assignment_guides g on g.assignment_id = a.id
  left join topics tp on tp.id = a.topic_id
$$;

-- As before, with the marks for each criterion. Where the teacher has chosen it, a sure result goes to the student at once.
drop function finish_check(uuid, numeric, text, text, boolean, text, timestamptz);
create function finish_check(
  p_id uuid, p_marks numeric, p_feedback text, p_reasons text, p_is_sure boolean, p_problem text, p_retry_at timestamptz, p_scores numeric[] default null
) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_check work_checks;
  v_assignment assignments;
begin
  select a.* into v_assignment from work_checks c join assignments a on a.id = c.assignment_id where c.id = p_id for share of a;
  update work_checks c set
    status = case when p_problem is null then 'done' when p_retry_at is null then 'failed' else 'waiting' end::check_status,
    marks = case when p_problem is null then least(greatest(p_marks, 0), v_assignment.max_marks) end,
    -- Marks that do not fit the criteria, for example because those have changed, are left to the teacher.
    scores = case when p_problem is null and cardinality(p_scores) = jsonb_array_length(v_assignment.criteria) and not exists (
        select 1 from unnest(p_scores) with ordinality s(score, place)
        where s.score is null or s.score < 0 or s.score > (v_assignment.criteria -> (s.place::integer - 1) ->> 'marks')::numeric
      ) then p_scores end,
    feedback = left(p_feedback, 2000), reasons = left(p_reasons, 4000), is_sure = p_is_sure,
    problem = left(p_problem, 300), next_try_at = coalesce(p_retry_at, next_try_at),
    finished_at = case when p_retry_at is null then now() end
  where c.id = p_id and c.status = 'working'
  returning * into v_check;
  if v_check.status = 'done' and v_check.is_sure and v_assignment.auto_return and v_assignment.is_active
     and (jsonb_array_length(v_assignment.criteria) = 0 or v_check.scores is not null) then
    update submissions s set
      status = 'returned', scores = v_check.scores, feedback = nullif(btrim(v_check.feedback), ''),
      marks = coalesce((select sum(score) from unnest(v_check.scores) x(score)), v_check.marks),
      marked_by = v_assignment.auto_return_by, marked_by_ai = true, marked_at = now(), updated_at = now()
    where s.id = v_check.submission_id and s.status = 'handed_in' and s.handed_in_at = v_check.handed_in_at;
  end if;
end
$$;

revoke execute on all functions in schema public, app_private from public;
grant execute on function
  mark_work(uuid, uuid, numeric, text, timestamptz, numeric[]), request_auto_checks(integer), claim_checks(integer),
  finish_check(uuid, numeric, text, text, boolean, text, timestamptz, numeric[])
  to lms_app;

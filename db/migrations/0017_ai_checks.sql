-- The AI assistant that checks assignments.
--
-- It is off until the owner turns it on, because the work of students then goes to an outside service.
-- A teacher asks for a check. The assistant suggests marks and comments, which only the teachers of the
-- batch can see. Nothing reaches the student until a teacher gives the marks with mark_work.

create type check_status as enum ('waiting', 'working', 'done', 'failed');

create table ai_settings (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null unique references institutes (id),
  is_on boolean not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table work_checks (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  batch_id uuid not null,
  assignment_id uuid not null,
  submission_id uuid not null,
  -- When the work that was checked was handed in. Work that was handed in again needs a new check.
  handed_in_at timestamptz not null,
  status check_status not null default 'waiting',
  attempts integer not null default 0,
  next_try_at timestamptz not null default now(),
  marks numeric(6, 2) check (marks >= 0),
  feedback text check (length(feedback) <= 2000),
  -- For the teacher only: how the marks add up, and what a person should look at.
  reasons text check (length(reasons) <= 4000),
  is_sure boolean,
  problem text check (length(problem) <= 300),
  requested_by text not null references auth."user" (id),
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  check (status <> 'done' or (marks is not null and is_sure is not null)),
  foreign key (batch_id, assignment_id) references assignments (batch_id, id),
  foreign key (assignment_id, submission_id) references submissions (assignment_id, id)
);
create index work_checks_waiting_idx on work_checks (next_try_at) where status in ('waiting', 'working');
create index work_checks_submission_idx on work_checks (submission_id, created_at desc);
create index work_checks_month_idx on work_checks (institute_id, created_at);
-- Only one check of a piece of work runs at a time.
create unique index work_checks_open_key on work_checks (submission_id) where status in ('waiting', 'working');

-- How many checks the institute has asked for this month.
create function ai_checks_used(p_institute_id uuid) returns integer
language sql stable security definer set search_path = public, pg_temp
as $$
  select count(*)::integer from work_checks c
  where c.institute_id = p_institute_id and p_institute_id in (select app_private.staffed_institutes())
    and c.status <> 'failed'
    and c.created_at >= date_trunc('month', app_private.local_now(p_institute_id)) at time zone (select timezone from institutes where id = p_institute_id)
$$;

-- Asks for a check of one student's work, or of all work that waits for marks and has no suggestion yet.
create function request_checks(p_assignment_id uuid, p_membership_id uuid, p_monthly_limit integer) returns integer
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_assignment assignments;
  v_left integer;
  v_count integer;
begin
  select * into v_assignment from assignments where id = p_assignment_id;
  if v_assignment.id is null or not app_private.leads_batch(v_assignment.batch_id) then
    raise insufficient_privilege;
  end if;
  -- The lock makes requests of one institute take turns, so that the limit holds.
  perform 1 from ai_settings where institute_id = v_assignment.institute_id and is_on for update;
  if not found then
    raise exception 'ai_off';
  end if;
  v_left := p_monthly_limit - ai_checks_used(v_assignment.institute_id);
  if v_left <= 0 then
    raise exception 'ai_limit';
  end if;
  insert into work_checks (institute_id, batch_id, assignment_id, submission_id, handed_in_at, requested_by)
    select s.institute_id, s.batch_id, s.assignment_id, s.id, s.handed_in_at, app_private.user_id()
    from submissions s
    where s.assignment_id = p_assignment_id and s.status = 'handed_in'
      and case when p_membership_id is null
        then not exists (select 1 from work_checks c where c.submission_id = s.id and c.handed_in_at = s.handed_in_at and c.status <> 'failed')
        else s.membership_id = p_membership_id end
    order by s.handed_in_at limit v_left
    on conflict (submission_id) where status in ('waiting', 'working') do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end
$$;

-- Takes some waiting checks. If the app stops halfway, they are free again after 15 minutes.
create function claim_checks(p_limit integer)
returns table (id uuid, attempts integer, title text, instructions text, guide text, topic text, max_marks integer, answer text,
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
  select t.id, t.attempts, a.name, a.instructions, g.guide, tp.name, a.max_marks, s.answer,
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

-- The student's files, then as many of the teacher's files as fit.
create function check_files(p_check_id uuid, p_max_bytes integer) returns table (is_work boolean, kind file_kind, content bytea)
language sql stable security definer set search_path = public, pg_temp
as $$
  select f.submission_id is not null, f.kind, f.content
  from (
    select af.id, sum(af.size) over (order by af.submission_id is null, af.created_at, af.id) as total
    from work_checks c join assignment_files af on af.assignment_id = c.assignment_id
      and (af.submission_id is null or af.submission_id = c.submission_id)
    where c.id = p_check_id and c.status = 'working'
  ) fits join assignment_files f on f.id = fits.id
  where fits.total <= p_max_bytes
  order by fits.total
$$;

-- Without a problem the suggestion is kept. With one, it is tried again when p_retry_at is given.
create function finish_check(
  p_id uuid, p_marks numeric, p_feedback text, p_reasons text, p_is_sure boolean, p_problem text, p_retry_at timestamptz
) returns void
language sql security definer set search_path = public, pg_temp
as $$
  update work_checks c set
    status = case when p_problem is null then 'done' when p_retry_at is null then 'failed' else 'waiting' end::check_status,
    marks = case when p_problem is null then least(greatest(p_marks, 0), (select max_marks from assignments where id = c.assignment_id)) end,
    feedback = left(p_feedback, 2000), reasons = left(p_reasons, 4000), is_sure = p_is_sure,
    problem = left(p_problem, 300), next_try_at = coalesce(p_retry_at, next_try_at),
    finished_at = case when p_retry_at is null then now() end
  where c.id = p_id and c.status = 'working'
$$;

alter table ai_settings enable row level security;
alter table work_checks enable row level security;

create policy ai_settings_read on ai_settings for select to lms_app
  using (institute_id in (select app_private.staffed_institutes()));
create policy ai_settings_insert on ai_settings for insert to lms_app with check (app_private.is_owner(institute_id));
create policy ai_settings_update on ai_settings for update to lms_app using (app_private.is_owner(institute_id));
create policy work_checks_read on work_checks for select to lms_app
  using (batch_id in (select app_private.led_batches()));
grant select, insert on ai_settings to lms_app;
grant update (is_on, updated_at) on ai_settings to lms_app;
grant select on work_checks to lms_app;

create trigger ai_settings_audit after insert or update on ai_settings
  for each row execute function app_private.record_change('ai_settings');

revoke execute on all functions in schema public, app_private from public;
grant execute on function
  ai_checks_used(uuid), request_checks(uuid, uuid, integer), claim_checks(integer), check_files(uuid, integer),
  finish_check(uuid, numeric, text, text, boolean, text, timestamptz)
  to lms_app;

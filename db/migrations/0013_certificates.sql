-- Certificates for students who finished a course.
--
-- A certificate keeps the names as they were on the day it was given. Its long random code
-- is the only way to open it without signing in, so a student can share it and an employer
-- can check it. It can be cancelled but never changed.

create table certificates (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  branch_id uuid not null,
  batch_id uuid not null,
  membership_id uuid not null,
  code text not null unique default replace(gen_random_uuid()::text, '-', ''),
  number text not null,
  name text not null,
  course_name text not null,
  institute_name text not null,
  branch_name text not null,
  issued_on date not null,
  issued_by text not null references auth."user" (id),
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (institute_id, number),
  foreign key (institute_id, branch_id, batch_id) references batches (institute_id, branch_id, id),
  foreign key (branch_id, membership_id) references memberships (branch_id, id)
);
create unique index certificates_one_idx on certificates (batch_id, membership_id) where cancelled_at is null;
create index certificates_member_idx on certificates (membership_id);

-- Gives a certificate to each student of a batch who has none yet. Returns how many were given.
create function issue_certificates(p_batch_id uuid, p_members uuid[]) returns integer
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_batch batches;
  v_day date;
  v_last integer;
  v_given integer;
begin
  select * into v_batch from batches where id = p_batch_id;
  if v_batch.id is null or not app_private.can_manage(v_batch.institute_id, v_batch.branch_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- One at a time for each institute, so that no number is used twice.
  perform pg_advisory_xact_lock(hashtextextended('certificates' || v_batch.institute_id, 0));
  v_day := app_private.local_now(v_batch.institute_id)::date;
  select count(*) into v_last from certificates where institute_id = v_batch.institute_id;
  insert into certificates (institute_id, branch_id, batch_id, membership_id, number, name, course_name,
                            institute_name, branch_name, issued_on, issued_by)
    select v_batch.institute_id, v_batch.branch_id, v_batch.id, m.id,
      'C-' || lpad((v_last + row_number() over (order by app_private.member_name(m.id), m.id))::text, 5, '0'),
      app_private.member_name(m.id), c.name, i.name, b.name, v_day, app_private.user_id()
    from (select distinct unnest(p_members) as id) chosen
    join memberships m on m.id = chosen.id and m.role = 'student'
    join batch_members bm on bm.membership_id = m.id and bm.batch_id = v_batch.id
    join courses c on c.id = v_batch.course_id
    join institutes i on i.id = v_batch.institute_id
    join branches b on b.id = v_batch.branch_id
    where not exists (
      select 1 from certificates x where x.batch_id = v_batch.id and x.membership_id = m.id and x.cancelled_at is null
    );
  get diagnostics v_given = row_count;
  return v_given;
end
$$;

create function app_private.cancel_certificate() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if old.cancelled_at is not null then
    raise exception 'already_cancelled';
  end if;
  new.cancelled_at := now();
  return new;
end
$$;
create trigger certificates_cancel before update on certificates
  for each row execute function app_private.cancel_certificate();

-- What anyone with the code sees.
create function get_certificate(p_code text)
returns table (number text, name text, course_name text, institute_name text, branch_name text,
               brand_color text, issued_on date, is_cancelled boolean)
language sql stable security definer set search_path = public, pg_temp
as $$
  select c.number, c.name, c.course_name, c.institute_name, c.branch_name, i.brand_color, c.issued_on, c.cancelled_at is not null
  from certificates c join institutes i on i.id = c.institute_id
  where c.code = p_code
$$;

alter table certificates enable row level security;
create policy certificates_read on certificates for select to lms_app
  using (batch_id in (select app_private.led_batches()) or membership_id in (select app_private.own_memberships()));
create policy certificates_update on certificates for update to lms_app
  using (app_private.can_manage(institute_id, branch_id));
grant select on certificates to lms_app;
grant update (cancelled_at) on certificates to lms_app;

create trigger certificates_audit after insert or update on certificates
  for each row execute function app_private.record_change('certificate');

revoke execute on all functions in schema public, app_private from public;
grant execute on function issue_certificates(uuid, uuid[]), get_certificate(text) to lms_app;

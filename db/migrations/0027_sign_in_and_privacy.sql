-- Sign-in in two steps, a limit on the devices of a student, and the consent of parents.

alter table auth."user" add column two_factor_enabled boolean not null default false;

-- Used by Better Auth. The secret and the spare codes are encrypted with the secret of the site.
create table auth.two_factor (
  id text primary key,
  secret text not null,
  backup_codes text not null,
  user_id text not null references auth."user" (id) on delete cascade,
  verified boolean not null default true,
  failed_verification_count integer not null default 0,
  locked_until timestamptz
);
create index two_factor_user_idx on auth.two_factor (user_id);
create index two_factor_secret_idx on auth.two_factor (secret);
grant select, insert, update, delete on auth.two_factor to lms_auth;

alter table institutes
  -- Owners, branch admins and team members then need the second step.
  add column staff_two_step boolean not null default false,
  -- How many devices a student can be signed in on. Empty for no limit.
  add column student_devices integer check (student_devices between 1 and 10);
grant update (staff_two_step, student_devices) on institutes to lms_app;

-- The newest sign-in always works. The device that was signed in longest ago makes room for it.
create function app_private.limit_devices() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_limit integer;
begin
  -- Someone who also works at an institute is not held to the rule for students.
  select min(i.student_devices) into v_limit
    from memberships m join institutes i on i.id = m.institute_id
    where m.user_id = new.user_id and m.status = 'active' and m.role = 'student'
      and not exists (select 1 from memberships s where s.user_id = new.user_id and s.status = 'active' and s.role <> 'student');
  if v_limit is not null then
    delete from auth.session where user_id = new.user_id and id in (
      select id from auth.session where user_id = new.user_id and id <> new.id and expires_at > now()
        order by created_at desc, id offset v_limit - 1
    );
  end if;
  return null;
end
$$;
create trigger session_limit_devices after insert on auth.session for each row execute function app_private.limit_devices();

-- Parents ---------------------------------------------------------------------------------------------------

alter table admissions
  add column birth_date date check (birth_date between '1900-01-01' and '2100-01-01'),
  add column consent_by text check (length(btrim(consent_by)) between 2 and 120),
  add column consent_how text check (length(btrim(consent_how)) between 2 and 200),
  add column consent_on date,
  add constraint admissions_consent_whole check (num_nonnulls(consent_by, consent_how, consent_on) in (0, 3));
grant update (birth_date, consent_by, consent_how, consent_on) on admissions to lms_app;

-- Someone who joined while under 18 needs it until their birthday.
create function app_private.needs_consent(a admissions) returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$ select a.consent_on is null and a.left_on is null and a.birth_date > (app_private.local_now(a.institute_id))::date - interval '18 years' $$;

-- Without it there is no invitation, so no login and no data about how a child learns.
create function app_private.check_consent() returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if new.role = 'student' and exists (
    select 1 from admissions a where a.institute_id = new.institute_id and a.branch_id = new.branch_id and lower(a.email) = lower(new.email)
      and a.membership_id is null and app_private.needs_consent(a)
  ) then
    raise exception 'needs_consent';
  end if;
  return new;
end
$$;
create trigger invitations_consent before insert on invitations for each row execute function app_private.check_consent();

revoke execute on all functions in schema public, app_private from public;
grant execute on function app_private.needs_consent(admissions) to lms_app;

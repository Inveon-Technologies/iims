-- Students find a course, pay for it online and start.
--
-- What is sold is a place in one batch, because classes, notes, quizzes and marks all belong to a
-- batch. When the money has arrived, the buyer gets a login role, an admission number, the place
-- and a receipt in one step. The price is what the student pays, with GST inside where it applies.

create table course_sales (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  branch_id uuid not null,
  batch_id uuid not null unique,
  -- In the public address. A person types or shares it, so it is short.
  code text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),
  price_paise bigint not null check (price_paise between 100 and 50000000),
  -- What buyers read above the syllabus.
  details text check (length(details) <= 3000),
  places integer check (places between 1 and 100000),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (institute_id, branch_id, batch_id) references batches (institute_id, branch_id, id)
);
create index course_sales_institute_idx on course_sales (institute_id);

alter table online_payments
  add batch_id uuid,
  add buyer_name text check (length(btrim(buyer_name)) between 2 and 120),
  add buyer_phone text check (length(buyer_phone) between 7 and 20),
  add foreign key (institute_id, branch_id, batch_id) references batches (institute_id, branch_id, id),
  drop constraint online_payments_check,
  add constraint online_payments_check check (
    case purpose
      when 'fee' then admission_id is not null and branch_id is not null and plan_id is null and batch_id is null
      when 'course' then batch_id is not null and branch_id is not null and plan_id is null and buyer_name is not null and buyer_phone is not null
      else admission_id is null and plan_id is not null and months is not null and student_limit is not null and batch_id is null
    end);
create unique index online_payments_one_course_idx on online_payments (batch_id, created_by)
  where purpose = 'course' and status in ('new', 'open');

-- What anyone can see --------------------------------------------------------------------------------------

create function app_private.places_left(p_sale course_sales) returns integer
language sql stable security definer set search_path = public, pg_temp
as $$
  -- Null means no limit.
  select case when p_sale.places is not null then greatest(p_sale.places - count(*), 0)::integer end from batch_members bm join memberships m on m.id = bm.membership_id
  where bm.batch_id = p_sale.batch_id and bm.is_active and m.status = 'active' and m.role = 'student'
$$;

-- The courses an institute sells right now, or the one with this code.
create function get_course_shop(p_slug text, p_code text default null)
returns table (institute_name text, brand_color text, logo text, phone text, email text, address text, takes_money boolean, courses jsonb)
language sql stable security definer set search_path = public, pg_temp
as $$
  select i.name, i.brand_color, app_private.logo_path(i.id), i.phone, i.email, i.address,
    exists (select 1 from payment_settings k where k.institute_id = i.id and k.key_id like 'rzp_live_%'),
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'code', s.code, 'batch_id', b.id, 'course', c.name, 'batch', b.name, 'branch', br.name, 'description', c.description, 'details', s.details,
        'price', s.price_paise, 'left', app_private.places_left(s),
        'starts_on', b.starts_on, 'ends_on', b.ends_on, 'weekdays', b.weekdays, 'starts_at', b.starts_at, 'ends_at', b.ends_at,
        'online', b.online_link is not null,
        'subjects', coalesce((
          select jsonb_agg(jsonb_build_object('name', u.name, 'chapters', coalesce((
            select jsonb_agg(jsonb_build_object('name', h.name, 'topics', (select count(*) from topics t where t.chapter_id = h.id and t.is_active)) order by h.position)
            from chapters h where h.subject_id = u.id and h.is_active), '[]')) order by cs.position)
          from course_subjects cs join subjects u on u.id = cs.subject_id where cs.course_id = c.id and cs.is_active), '[]')
      ) order by c.name, b.starts_on)
      from course_sales s join batches b on b.id = s.batch_id and b.is_active
      join branches br on br.id = b.branch_id and br.is_active
      join courses c on c.id = b.course_id and c.is_active
      where s.institute_id = i.id and s.is_active and (p_code is null or s.code = p_code)
        and (b.ends_on is null or b.ends_on >= app_private.local_now(i.id)::date)
    ), '[]')
  from institutes i where i.slug = p_slug
$$;

-- Paying ---------------------------------------------------------------------------------------------------

create function start_course_payment(p_code text, p_name text, p_phone text)
returns table (id uuid, status online_status, amount bigint, url text, description text, expires_at timestamptz, same boolean, key_id text, sealed text)
language plpgsql security definer set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_user auth."user";
  s course_sales;
  b batches;
  v_course text;
  v_member memberships;
  v_key payment_settings;
  o online_payments;
begin
  select * into v_user from auth."user" u where u.id = app_private.user_id() and u.email_verified;
  if v_user.id is null then
    raise insufficient_privilege;
  end if;
  -- The lock makes two people who take the last place take turns.
  select x.* into s from course_sales x where x.code = p_code and x.is_active for update;
  select x.* into b from batches x where x.id = s.batch_id and x.is_active;
  select c.name into v_course from courses c join branches br on br.id = b.branch_id and br.is_active where c.id = b.course_id and c.is_active;
  if v_course is null or b.ends_on < app_private.local_now(s.institute_id)::date then
    raise exception 'course_not_open';
  end if;
  select * into v_key from payment_settings k where k.institute_id = s.institute_id;
  -- With test keys nobody pays, so only the people who set it up can try it.
  if v_key.key_id is null or (v_key.key_id like 'rzp_test_%' and not app_private.can_manage(s.institute_id, s.branch_id)) then
    raise exception 'not_connected';
  end if;
  select m.* into v_member from memberships m
    where m.institute_id = s.institute_id and m.user_id = v_user.id and m.branch_id = s.branch_id;
  if v_member.id is not null and (v_member.role <> 'student' or v_member.status <> 'active') then
    raise exception 'other_role';
  end if;
  if exists (select 1 from batch_members bm where bm.batch_id = b.id and bm.membership_id = v_member.id and bm.is_active) then
    raise exception 'already_in';
  end if;
  if app_private.places_left(s) = 0 then
    raise exception 'course_full';
  end if;
  if v_member.id is null then
    perform app_private.check_room(s.institute_id, 1);
  end if;

  select * into o from online_payments x where x.batch_id = b.id and x.created_by = v_user.id and x.purpose = 'course' and x.status in ('new', 'open');
  if o.status = 'new' then
    if o.created_at > now() - interval '1 minute' then
      raise exception 'link_in_progress';
    end if;
    update online_payments x set status = 'closed' where x.id = o.id;
    o := null;
  end if;
  if o.id is null then
    insert into online_payments (institute_id, purpose, branch_id, batch_id, buyer_name, buyer_phone, amount_paise, key_id, expires_at, created_by)
      values (s.institute_id, 'course', s.branch_id, b.id, btrim(p_name), p_phone, s.price_paise, v_key.key_id, now() + interval '1 day', v_user.id)
      returning * into o;
  else
    update online_payments x set buyer_name = btrim(p_name), buyer_phone = p_phone where x.id = o.id;
  end if;
  return query select o.id, o.status, o.amount_paise, o.url, left(v_course, 200), o.expires_at,
    o.amount_paise = s.price_paise and o.key_id = v_key.key_id and o.expires_at > now() + interval '10 minutes',
    v_key.key_id, (select x.sealed from payment_secrets x where x.institute_id = s.institute_id);
end
$$;

-- Gives the buyer the place. Nobody is turned away after paying, also when the last place went a moment ago.
create function app_private.enrol_buyer(o online_payments, p_day date) returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_member memberships;
  v_admission uuid;
  v_course uuid;
begin
  select course_id into v_course from batches where id = o.batch_id;
  select * into v_member from memberships where institute_id = o.institute_id and user_id = o.created_by and branch_id = o.branch_id for update;
  if v_member.id is null then
    insert into memberships (institute_id, branch_id, user_id, role) values (o.institute_id, o.branch_id, o.created_by, 'student')
      returning * into v_member;
  elsif v_member.role <> 'student' or v_member.status <> 'active' then
    raise exception 'other_role';
  end if;
  insert into batch_members (institute_id, branch_id, batch_id, membership_id) values (o.institute_id, o.branch_id, o.batch_id, v_member.id)
    on conflict (batch_id, membership_id) do update set is_active = true, updated_at = now();
  insert into admissions (institute_id, branch_id, course_id, batch_id, membership_id, name, phone, email, admitted_on, admission_no, number)
    select o.institute_id, o.branch_id, v_course, o.batch_id, v_member.id, btrim(o.buyer_name), o.buyer_phone, lower(u.email), p_day, '', 0
    from auth."user" u where u.id = o.created_by
    returning id into v_admission;
  insert into fee_plans (institute_id, branch_id, admission_id, total_paise, instalments)
    values (o.institute_id, o.branch_id, v_admission, o.amount_paise, jsonb_build_array(jsonb_build_object('due_on', p_day::text, 'amount', o.amount_paise)));
  return v_admission;
end
$$;

create or replace function settle_online_payment(p_id uuid, p_amount bigint, p_reference text, p_method text, p_paid_at timestamptz) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  o online_payments;
  s subscriptions;
  v_zone text;
  v_day date;
  v_left integer;
  v_monthly bigint;
begin
  select * into o from online_payments where id = p_id for update;
  if o.id is null or o.status = 'paid' then
    return;
  end if;
  if p_amount is distinct from o.amount_paise then
    raise exception 'wrong_amount';
  end if;
  select timezone into v_zone from institutes where id = o.institute_id;
  v_day := least(p_paid_at, now()) at time zone v_zone;

  if o.purpose = 'course' then
    begin
      o.admission_id := app_private.enrol_buyer(o, v_day);
    exception when raise_exception then
      o.problem := 'no_place';
    end;
  end if;
  if o.purpose = 'fee' or (o.purpose = 'course' and o.problem is null) then
    begin
      insert into payments (id, institute_id, branch_id, admission_id, amount_paise, method, reference, paid_on)
        values (o.id, o.institute_id, o.branch_id, o.admission_id, o.amount_paise, p_method::payment_method, left(p_reference, 100), v_day);
    exception when raise_exception then
      -- The money is there, but the fees no longer have room for it. Staff decide what to do.
      o.problem := case sqlerrm when 'more_than_due' then 'more_than_due' else 'no_receipt' end;
    end;
  elsif o.purpose = 'subscription' then
    select * into s from subscriptions where institute_id = o.institute_id for update;
    v_monthly := o.amount_paise / o.months;
    v_left := greatest(s.until - v_day + 1, 0);
    update subscriptions set
      plan_id = o.plan_id, student_limit = o.student_limit, monthly_paise = v_monthly, note = null, updated_at = now(),
      until = case
        when s.plan_id = o.plan_id and v_left > 0 then (s.until + 1 + make_interval(months => o.months))::date - 1
        -- Unused days move to the new plan for what they were worth. Days of the trial move as they are.
        else (v_day + make_interval(months => o.months))::date - 1
          + case when s.plan_id is null then v_left else floor(v_left * s.monthly_paise::numeric / v_monthly)::integer end
      end
    where id = s.id;
  end if;
  update online_payments set status = 'paid', reference = p_reference, paid_at = p_paid_at, problem = o.problem, admission_id = o.admission_id
    where id = o.id;
end
$$;

create or replace function claim_online_payments(p_limit integer, p_id uuid default null, p_now timestamptz default now())
returns table (id uuid, purpose online_purpose, link_id text, amount bigint, expires_at timestamptz, unwanted boolean, old_key text, key_id text, sealed text)
language sql security definer set search_path = public, pg_temp
as $$
  -- A link that was never finished did not reach anyone.
  update online_payments set status = 'closed' where status = 'new' and created_at < p_now - interval '10 minutes';
  with taken as (
    update online_payments o set checked_at = p_now,
      next_check_at = p_now + case when p_now < o.created_at + interval '1 hour' then interval '1 minute'
                                   when p_now < o.created_at + interval '1 day' then interval '10 minutes'
                                   else interval '1 hour' end
    where o.id in (
      select w.id from online_payments w
      where w.status = 'open' and case when p_id is null then w.next_check_at <= p_now
        else w.id = p_id and (w.checked_at is null or w.checked_at < p_now - interval '3 seconds') end
      order by w.next_check_at limit p_limit for update skip locked
    )
    returning o.*
  )
  select t.id, t.purpose, t.link_id, t.amount_paise, t.expires_at,
         case t.purpose
           -- The fee was paid another way in the meantime, so the link must go.
           when 'fee' then t.amount_paise > coalesce(app_private.fee_balance(t.admission_id), 0)
           -- The course is no longer sold, or the office has added the student itself.
           when 'course' then not exists (select 1 from course_sales s where s.batch_id = t.batch_id and s.is_active)
             or exists (select 1 from batch_members bm join memberships m on m.id = bm.membership_id
                        where bm.batch_id = t.batch_id and bm.is_active and m.user_id = t.created_by)
           else false end,
         -- Set when the institute has changed its account since.
         case when t.key_id is distinct from k.key_id then t.key_id end,
         k.key_id, s.sealed
  from taken t
  left join payment_settings k on k.institute_id = t.institute_id and t.purpose <> 'subscription'
  left join payment_secrets s on s.institute_id = t.institute_id and t.purpose <> 'subscription'
$$;

-- Who may see what ------------------------------------------------------------------------------------------

alter table course_sales enable row level security;
create policy course_sales_read on course_sales for select to lms_app using (app_private.can_manage(institute_id, branch_id));
create policy course_sales_insert on course_sales for insert to lms_app with check (app_private.can_manage(institute_id, branch_id));
create policy course_sales_update on course_sales for update to lms_app using (app_private.can_manage(institute_id, branch_id));
grant select, insert on course_sales to lms_app;
grant update (price_paise, details, places, is_active, updated_at) on course_sales to lms_app;
create trigger course_sales_audit after insert or update on course_sales
  for each row execute function app_private.record_change('course_sale', 'batches', 'batch_id');

revoke execute on all functions in schema public, app_private from public;
grant execute on function
  get_course_shop(text, text), start_course_payment(text, text, text),
  settle_online_payment(uuid, bigint, text, text, timestamptz), claim_online_payments(integer, uuid, timestamptz)
  to lms_app;

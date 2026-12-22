-- Leads from Facebook, Instagram and WhatsApp.
--
-- An institute connects its own Meta app. Meta calls the institute's private address whenever someone
-- fills in a lead form on Facebook or Instagram, or writes to a connected WhatsApp number. The app
-- checks the signature, fetches what the person filled in, and adds an enquiry to the right branch.

alter type enquiry_source add value 'facebook';
alter type enquiry_source add value 'instagram';
alter type enquiry_source add value 'whatsapp';

create type lead_channel as enum ('page', 'whatsapp');
create type lead_status as enum ('waiting', 'working', 'added', 'failed', 'sorted');

-- The address that Meta calls, and the word with which Meta proves that it was set up by the institute.
create table lead_hooks (
  institute_id uuid primary key references institutes (id),
  code text not null unique default replace(gen_random_uuid()::text, '-', ''),
  verify_token text not null default replace(gen_random_uuid()::text, '-', ''),
  created_at timestamptz not null default now()
);

-- The app secret and the page's access token, encrypted by the app. No screen or activity entry shows them.
create table lead_secrets (
  institute_id uuid primary key references institutes (id),
  sealed text not null check (length(sealed) <= 4000),
  updated_at timestamptz not null default now()
);

-- A Facebook page, together with its Instagram account, or a WhatsApp number.
create table lead_accounts (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  branch_id uuid not null,
  course_id uuid,
  channel lead_channel not null,
  -- Meta's id of the page or of the number.
  external_id text not null check (external_id ~ '^\d{5,30}$'),
  name text not null check (length(btrim(name)) between 2 and 120),
  is_active boolean not null default true,
  last_lead_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (institute_id, channel, external_id),
  unique (institute_id, id),
  foreign key (institute_id, branch_id) references branches (institute_id, id),
  foreign key (institute_id, course_id) references courses (institute_id, id)
);

create table lead_tokens (
  account_id uuid primary key,
  institute_id uuid not null,
  sealed text not null check (length(sealed) <= 4000),
  updated_at timestamptz not null default now(),
  foreign key (institute_id, account_id) references lead_accounts (institute_id, id)
);

-- Everything Meta told us, once. What a person wrote is removed when their enquiry is added.
create table lead_events (
  id uuid primary key default gen_random_uuid(),
  institute_id uuid not null,
  branch_id uuid not null,
  account_id uuid not null,
  external_id text not null check (length(external_id) <= 200),
  details jsonb not null default '{}',
  status lead_status not null default 'waiting',
  attempts integer not null default 0,
  next_try_at timestamptz not null default now(),
  problem text check (length(problem) <= 300),
  enquiry_id uuid,
  created_at timestamptz not null default now(),
  unique (account_id, external_id),
  foreign key (institute_id, account_id) references lead_accounts (institute_id, id),
  foreign key (institute_id, branch_id) references branches (institute_id, id),
  foreign key (institute_id, branch_id, enquiry_id) references enquiries (institute_id, branch_id, id)
);
create index lead_events_waiting_idx on lead_events (next_try_at) where status in ('waiting', 'working');
create index lead_events_failed_idx on lead_events (branch_id, created_at) where status = 'failed';

-- Adding an enquiry -----------------------------------------------------------------

-- p_lead has name, phone, email, message and source, as far as the person gave them.
create function app_private.add_lead(p_event_id uuid, p_lead jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_event lead_events;
  v_account lead_accounts;
  v_phone text := left(regexp_replace(coalesce(p_lead ->> 'phone', ''), '[^\d+ -]', '', 'g'), 20);
  v_key text := right(regexp_replace(v_phone, '\D', '', 'g'), 10);
  v_email text := lower(btrim(p_lead ->> 'email'));
  v_name text := left(btrim(regexp_replace(coalesce(p_lead ->> 'name', ''), '\s+', ' ', 'g')), 120);
  v_today date;
  v_enquiry uuid;
  v_branch uuid;
begin
  select * into v_event from lead_events where id = p_event_id for update;
  if v_event.id is null or v_event.status in ('added', 'sorted') then
    return;
  end if;
  select * into v_account from lead_accounts where id = v_event.account_id for update;
  if length(v_key) < 7 then
    update lead_events set status = 'failed', details = p_lead, problem = 'There was no phone number.' where id = v_event.id;
    return;
  end if;
  if length(v_name) < 2 then
    v_name := v_phone;
  end if;
  if v_email is not null and (v_email not like '%_@_%' or length(v_email) > 254) then
    v_email := null;
  end if;
  v_today := app_private.local_now(v_event.institute_id)::date;

  -- Someone we are already talking to stays one enquiry, and is due for a call again.
  select id, branch_id into v_enquiry, v_branch from enquiries
    where institute_id = v_event.institute_id and phone_key = v_key and status = 'open'
    order by (branch_id = v_event.branch_id) desc, created_at desc limit 1;
  if v_enquiry is not null then
    update enquiries set next_call_on = least(coalesce(next_call_on, v_today), v_today), email = coalesce(email, v_email), updated_at = now()
      where id = v_enquiry;
  else
    v_branch := v_event.branch_id;
    insert into enquiries (institute_id, branch_id, course_id, name, phone, email, message, source, next_call_on)
      values (v_event.institute_id, v_branch, v_account.course_id, v_name, v_phone, v_email,
              nullif(left(btrim(p_lead ->> 'message'), 1000), ''), (p_lead ->> 'source')::enquiry_source, v_today)
      returning id into v_enquiry;
  end if;
  update lead_events set status = 'added', details = '{}', problem = null, enquiry_id = v_enquiry, branch_id = v_branch
    where id = v_event.id;
  update lead_accounts set last_lead_at = now() where id = v_account.id;
end
$$;

-- What Meta calls ----------------------------------------------------------------------

create function get_lead_hook(p_code text) returns table (verify_token text, sealed text)
language sql stable security definer set search_path = public, pg_temp
as $$
  select h.verify_token, s.sealed from lead_hooks h left join lead_secrets s on s.institute_id = h.institute_id where h.code = p_code
$$;

-- p_events: [{"channel": "page", "account": "123", "id": "456", "platform": …}] for a filled-in form, and
-- [{"channel": "whatsapp", "account": "123", "id": "wamid…", "name": …, "phone": …, "text": …, "message": …}].
create function receive_leads(p_code text, p_events jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_institute uuid;
  v_item jsonb;
  v_account lead_accounts;
  v_event uuid;
  v_key text;
begin
  select institute_id into v_institute from lead_hooks where code = p_code;
  for v_item in select * from jsonb_array_elements(p_events) loop
    select * into v_account from lead_accounts
      where institute_id = v_institute and channel = (v_item ->> 'channel')::lead_channel
        and external_id = v_item ->> 'account' and is_active;
    continue when v_account.id is null;

    if v_account.channel = 'whatsapp' then
      v_key := right(regexp_replace(coalesce(v_item ->> 'phone', ''), '\D', '', 'g'), 10);
      if length(v_key) >= 7 then
        if lower(btrim(v_item ->> 'text', E' .!\n')) in ('stop', 'unsubscribe') then
          perform app_private.stop_offers_for(v_institute, v_key);
          continue;
        end if;
        -- Only the first message of someone new is an enquiry. The rest is a talk between people.
        continue when exists (select 1 from enquiries where institute_id = v_institute and phone_key = v_key and status = 'open')
          or exists (select 1 from admissions where institute_id = v_institute
                       and v_key in (right(regexp_replace(phone, '\D', '', 'g'), 10), right(regexp_replace(guardian_phone, '\D', '', 'g'), 10)));
      end if;
    end if;

    v_event := null;
    insert into lead_events (institute_id, branch_id, account_id, external_id, details)
      values (v_institute, v_account.branch_id, v_account.id, v_item ->> 'id', v_item - array['channel', 'account', 'id', 'text'])
      on conflict (account_id, external_id) do nothing
      returning id into v_event;
    if v_event is not null and v_account.channel = 'whatsapp' then
      perform app_private.add_lead(v_event, v_item || '{"source": "whatsapp"}');
    end if;
  end loop;
end
$$;

-- Fetching what was filled in --------------------------------------------------------------

-- Takes some waiting leads. If the app stops halfway, they are free again after 10 minutes.
create function claim_leads(p_limit integer)
returns table (id uuid, external_id text, page_id text, attempts integer, sealed text)
language sql security definer set search_path = public, pg_temp
as $$
  with taken as (
    update lead_events set status = 'working', attempts = lead_events.attempts + 1, next_try_at = now() + interval '10 minutes'
    where lead_events.id in (
      select w.id from lead_events w where w.status in ('waiting', 'working') and w.next_try_at <= now()
      order by w.next_try_at limit p_limit for update skip locked
    )
    returning lead_events.*
  )
  select t.id, t.external_id, a.external_id, t.attempts, k.sealed
  from taken t join lead_accounts a on a.id = t.account_id left join lead_tokens k on k.account_id = a.id
$$;

-- With a lead, the enquiry is added. With a problem, it is tried again when p_retry_at is given.
create function finish_lead(p_id uuid, p_lead jsonb, p_problem text, p_retry_at timestamptz) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from lead_events where id = p_id and status = 'working') then
    return;
  end if;
  if p_problem is null then
    perform app_private.add_lead(p_id, p_lead);
  else
    update lead_events set status = case when p_retry_at is null then 'failed' else 'waiting' end::lead_status,
      problem = left(p_problem, 300), next_try_at = coalesce(p_retry_at, next_try_at)
    where id = p_id;
  end if;
end
$$;

-- What people may do -----------------------------------------------------------------------

-- Tries a failed lead again, or marks it as done by hand.
create function sort_lead(p_id uuid, p_again boolean) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  update lead_events e set
    status = case when p_again then 'waiting' else 'sorted' end::lead_status,
    details = case when p_again then e.details else '{}' end,
    attempts = 0, next_try_at = now(), problem = null
  where e.id = p_id and e.status = 'failed' and e.branch_id in (select app_private.managed_branches())
    -- A WhatsApp message cannot be fetched a second time.
    and (not p_again or exists (select 1 from lead_accounts a where a.id = e.account_id and a.channel = 'page'));
end
$$;

alter table lead_hooks enable row level security;
alter table lead_secrets enable row level security;
alter table lead_accounts enable row level security;
alter table lead_tokens enable row level security;
alter table lead_events enable row level security;

create policy lead_hooks_own on lead_hooks for all to lms_app
  using (institute_id in (select app_private.owned_institutes())) with check (institute_id in (select app_private.owned_institutes()));
create policy lead_secrets_own on lead_secrets for all to lms_app
  using (institute_id in (select app_private.owned_institutes())) with check (institute_id in (select app_private.owned_institutes()));
create policy lead_accounts_own on lead_accounts for all to lms_app
  using (institute_id in (select app_private.owned_institutes())) with check (institute_id in (select app_private.owned_institutes()));
-- A branch admin sees the names of the accounts that send leads to the branch.
create policy lead_accounts_read on lead_accounts for select to lms_app
  using (branch_id in (select app_private.managed_branches()));
create policy lead_tokens_own on lead_tokens for all to lms_app
  using (institute_id in (select app_private.owned_institutes())) with check (institute_id in (select app_private.owned_institutes()));
create policy lead_events_read on lead_events for select to lms_app
  using (branch_id in (select app_private.managed_branches()));

grant select on lead_hooks, lead_accounts, lead_events to lms_app;
grant insert (institute_id) on lead_hooks to lms_app;
-- The app can see that a secret is saved, but only the functions above can read it.
grant select (institute_id, updated_at), insert, update (sealed, updated_at) on lead_secrets to lms_app;
grant select (account_id, institute_id, updated_at), insert, update (sealed, updated_at) on lead_tokens to lms_app;
grant insert on lead_accounts to lms_app;
grant update (branch_id, course_id, name, is_active, updated_at) on lead_accounts to lms_app;

create trigger lead_accounts_audit
  after insert or update of branch_id, course_id, name, is_active on lead_accounts
  for each row execute function app_private.record_change('lead_account');

revoke execute on all functions in schema public, app_private from public;
-- get_lead_hook and receive_leads serve the public address. The app calls the second only after it has checked Meta's signature.
grant execute on function
  get_lead_hook(text), receive_leads(text, jsonb), claim_leads(integer), finish_lead(uuid, jsonb, text, timestamptz), sort_lead(uuid, boolean)
  to lms_app;

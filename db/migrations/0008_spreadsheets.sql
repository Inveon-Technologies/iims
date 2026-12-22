-- Invitations to many students at once, and a record of every download.

alter type message_kind add value 'invitation';

-- Puts an invitation email in the queue. The link's secret arrives encrypted by the app.
create function queue_invitation(p_admission_id uuid, p_sealed text, p_sender text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  a admissions;
begin
  select * into a from admissions where id = p_admission_id;
  if a.id is null or a.email is null or not app_private.can_manage(a.institute_id, a.branch_id) then
    raise insufficient_privilege;
  end if;
  insert into messages (institute_id, branch_id, admission_id, kind, channel, recipient, name, details, dedupe_key)
  select a.institute_id, a.branch_id, a.id, 'invitation', 'email', a.email, a.name,
         jsonb_build_object('sealed', p_sealed, 'branch', b.name, 'sender', left(p_sender, 200)), 'invitation:' || gen_random_uuid()
  from branches b where b.id = a.branch_id;
end
$$;

-- A download takes personal details out of the system, so the owner can see who made it.
create function record_export(p_institute_id uuid, p_kind text) returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not (app_private.is_owner(p_institute_id) or exists (
    select 1 from memberships where institute_id = p_institute_id and user_id = app_private.user_id()
      and status = 'active' and role = 'branch_admin'
  )) then
    raise insufficient_privilege;
  end if;
  insert into audit_log (institute_id, actor_user_id, action, entity_type, entity_id, changes, subject)
  values (p_institute_id, app_private.user_id(), 'created', 'export', p_institute_id, '{"export": true}', left(p_kind, 60));
end
$$;

revoke execute on function queue_invitation(uuid, text, text), record_export(uuid, text) from public;
grant execute on function queue_invitation(uuid, text, text), record_export(uuid, text) to lms_app;

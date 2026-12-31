-- Past messages and address book of a number: one event at a time for each workspace, oldest first.
-- An event left behind by a server that was cut is taken again.
create or replace function claim_sync_event(p_org uuid default null)
returns table (id uuid, organization_id uuid, event_type text, payload jsonb, error_message text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  -- Two servers asking together must not both start on the same workspace
  perform pg_advisory_xact_lock(hashtext('claim_sync_event'));
  return query
  update meta_webhook_events e set status = 'processing', processed_at = now()
   where e.id = (
     select w.id from meta_webhook_events w
      where w.event_type in ('history', 'smb_app_state_sync')
        and (p_org is null or w.organization_id = p_org)
        and (w.status = 'received' or (w.status = 'processing' and coalesce(w.processed_at, w.received_at) < now() - interval '90 seconds'))
        and not exists (
          select 1 from meta_webhook_events b
           where b.organization_id = w.organization_id
             and b.event_type in ('history', 'smb_app_state_sync')
             and b.status = 'processing'
             and coalesce(b.processed_at, b.received_at) >= now() - interval '90 seconds')
      order by w.received_at
      limit 1)
  returning e.id, e.organization_id, e.event_type, e.payload, e.error_message;
end $$;
revoke execute on function claim_sync_event(uuid) from public, anon, authenticated;
grant execute on function claim_sync_event(uuid) to service_role;

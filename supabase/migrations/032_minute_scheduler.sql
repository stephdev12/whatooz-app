-- Wakes the app every minute for what is due: scheduled messages and campaigns,
-- automation delays, payments whose news never came.
-- The key is the app's CRON_SECRET. It is kept in Vault and never written here:
--   select vault.create_secret('<CRON_SECRET>', 'cron_secret');
do $setup$
begin
  -- A plain Postgres (tests) has no scheduler
  if not exists (select from pg_available_extensions where name = 'pg_cron') then return; end if;

  create extension if not exists pg_cron;
  create extension if not exists pg_net;
  create schema if not exists private;

  create or replace function private.wake_app() returns bigint
  language plpgsql security definer set search_path = '' as $wake$
  declare key text;
  begin
    select decrypted_secret into key from vault.decrypted_secrets where name = 'cron_secret';
    if key is null then raise exception 'cron_secret is missing from Vault'; end if;
    return net.http_post(
      url := 'https://www.whatooz.space/api/whatsapp/campaigns/cron',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || key),
      timeout_milliseconds := 55000
    );
  end $wake$;
  revoke all on function private.wake_app() from public, anon, authenticated;

  -- Same name: replaced, never doubled
  perform cron.schedule('whatooz-due-work', '* * * * *', 'select private.wake_app()');
  perform cron.schedule('whatooz-clean-runs', '17 3 * * *', $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);
end $setup$;

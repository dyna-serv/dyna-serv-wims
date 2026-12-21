-- Spec 30 / Spec 21: invoke the existing report endpoint daily via the
-- established Supabase Edge Function and pg_cron architecture.
-- 08:00 Asia/Manila is 00:00 UTC year-round. No secret values are committed.
-- Provision vault secrets daily_inventory_report_trigger_url and
-- daily_inventory_report_trigger_auth_token before enabling scheduled delivery.
-- Deploy daily-inventory-report-trigger with INVENTORY_REPORT_APP_BASE_URL and
-- DAILY_INVENTORY_REPORT_SHARED_SECRET. The application also needs that shared
-- secret and its existing Resend credentials.

do $$
begin
  create extension if not exists pg_cron with schema extensions;
exception when others then
  raise notice 'pg_cron unavailable (%): schedule not registered', sqlerrm;
end
$$;

do $$
begin
  create extension if not exists pg_net with schema extensions;
exception when others then
  raise notice 'pg_net unavailable (%): report delivery needs pg_net', sqlerrm;
end
$$;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'daily-inventory-report-trigger') then
    perform cron.unschedule('daily-inventory-report-trigger');
  end if;
  perform cron.schedule(
    'daily-inventory-report-trigger',
    '0 0 * * *',
    $job$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets
              where name = 'daily_inventory_report_trigger_url'),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets
                                       where name = 'daily_inventory_report_trigger_auth_token')
      ),
      body := jsonb_build_object('triggered_at', now())
    );
    $job$
  );
  -- Enable after the deployment secrets have been provisioned.
  perform cron.alter_job(
    (select jobid from cron.job where jobname = 'daily-inventory-report-trigger'),
    active := false
  );
exception when undefined_table or undefined_function or invalid_schema_name then
  raise notice 'pg_cron unavailable (%): schedule not registered', sqlerrm;
end
$$;

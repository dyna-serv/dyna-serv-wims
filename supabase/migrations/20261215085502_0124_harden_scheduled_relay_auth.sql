-- The gateway accepts the public anon JWT. Require an independent secret
-- at each relay before it can invoke the private application endpoint.
-- Provision the corresponding Vault and Edge Function secrets before enabling.
DO $$
BEGIN
  IF to_regclass('cron.job') IS NULL THEN
    RAISE NOTICE 'pg_cron unavailable: relay schedules not hardened';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'daily-inventory-report-trigger') THEN
    PERFORM cron.alter_job(
      (SELECT jobid FROM cron.job WHERE jobname = 'daily-inventory-report-trigger'),
      command := $job$
        SELECT net.http_post(
          url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'daily_inventory_report_trigger_url'),
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'daily_inventory_report_trigger_auth_token'),
            'x-wims-trigger-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'daily_inventory_report_trigger_secret')
          ),
          body := jsonb_build_object('triggered_at', now())
        )
      $job$,
      active := false
    );
  ELSE
    RAISE NOTICE 'Schedule daily-inventory-report-trigger absent; not hardened';
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'personal-notification-email-trigger') THEN
    PERFORM cron.alter_job(
      (SELECT jobid FROM cron.job WHERE jobname = 'personal-notification-email-trigger'),
      command := $job$
        SELECT net.http_post(
          url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'personal_notification_email_trigger_url'),
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'personal_notification_email_trigger_auth_token'),
            'x-wims-trigger-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'personal_notification_email_trigger_secret')
          ),
          body := jsonb_build_object('triggered_at', now())
        )
      $job$,
      active := false
    );
  ELSE
    RAISE NOTICE 'Schedule personal-notification-email-trigger absent; not hardened';
  END IF;
END $$;

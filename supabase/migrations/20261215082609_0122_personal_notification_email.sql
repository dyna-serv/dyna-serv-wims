-- Spec 30. A durable outbox for optional personal notification email.
-- The notification remains the authoritative in-app record.
CREATE TABLE public.notification_email_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'sending', 'sent', 'skipped', 'failed')),
  lease_token uuid,
  lease_until timestamptz,
  first_attempt_at timestamptz,
  destination_email text,
  attempts integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE TABLE public.notification_email_jobs (
  notification_id uuid PRIMARY KEY REFERENCES public.notifications(id) ON DELETE CASCADE,
  available_at timestamptz,
  batch_id uuid REFERENCES public.notification_email_batches(id) ON DELETE SET NULL,
  skipped_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notification_email_jobs_due_idx ON public.notification_email_jobs (available_at)
  WHERE batch_id IS NULL AND skipped_at IS NULL;
CREATE INDEX notification_email_jobs_batch_idx ON public.notification_email_jobs (batch_id);
ALTER TABLE public.notification_email_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_email_jobs FORCE ROW LEVEL SECURITY;
ALTER TABLE public.notification_email_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_email_batches FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_email_jobs, public.notification_email_batches FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.notification_email_jobs, public.notification_email_batches TO service_role;

CREATE FUNCTION public.enqueue_personal_notification_email() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.category IN ('low_stock', 'quarantine') THEN
    INSERT INTO public.notification_email_jobs (notification_id) VALUES (NEW.id)
      ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.enqueue_personal_notification_email() FROM PUBLIC;
CREATE TRIGGER notifications_personal_email
AFTER INSERT ON public.notifications
FOR EACH ROW EXECUTE FUNCTION public.enqueue_personal_notification_email();

-- Serialize batch creation, then lease a batch. A retry uses the same batch
-- ID as the mail-provider idempotency key. Expired provider keys are never
-- retried automatically, since delivery may already have occurred.
CREATE FUNCTION public.claim_notification_email_batch()
RETURNS SETOF public.notification_email_batches
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  b public.notification_email_batches;
  recipient uuid;
  ids uuid[];
BEGIN
  PERFORM pg_advisory_xact_lock(30122001);
  UPDATE public.notification_email_batches
    SET state = 'failed', finished_at = now(), lease_token = NULL, lease_until = NULL
    WHERE state IN ('pending', 'sending') AND first_attempt_at < now() - interval '20 hours'
      AND (lease_until IS NULL OR lease_until < now());

  SELECT * INTO b FROM public.notification_email_batches
    WHERE state IN ('pending', 'sending') AND (lease_until IS NULL OR lease_until < now())
    ORDER BY created_at LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN
    SELECT n.recipient_user_id INTO recipient
      FROM public.notification_email_jobs j JOIN public.notifications n ON n.id = j.notification_id
      WHERE j.batch_id IS NULL AND j.skipped_at IS NULL AND j.available_at <= now()
      ORDER BY j.available_at LIMIT 1;
    IF NOT FOUND THEN RETURN; END IF;
    SELECT array_agg(notification_id) INTO ids FROM (
      SELECT j.notification_id FROM public.notification_email_jobs j
      JOIN public.notifications n ON n.id = j.notification_id
      WHERE n.recipient_user_id = recipient AND j.batch_id IS NULL AND j.skipped_at IS NULL
        AND j.available_at <= now()
      ORDER BY j.available_at LIMIT 100 FOR UPDATE OF j SKIP LOCKED
    ) selected;
    IF ids IS NULL THEN RETURN; END IF;
    INSERT INTO public.notification_email_batches (recipient_user_id)
      VALUES (recipient) RETURNING * INTO b;
    UPDATE public.notification_email_jobs SET batch_id = b.id WHERE notification_id = ANY(ids);
  END IF;
  UPDATE public.notification_email_batches SET state = 'sending',
    lease_token = gen_random_uuid(), lease_until = now() + interval '5 minutes',
    first_attempt_at = coalesce(first_attempt_at, now()), attempts = attempts + 1
    WHERE id = b.id RETURNING * INTO b;
  RETURN NEXT b;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_notification_email_batch() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_notification_email_batch() TO service_role;

-- Provision vault secrets personal_notification_email_trigger_url and
-- personal_notification_email_trigger_auth_token, and deploy the Edge relay.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'personal-notification-email-trigger') THEN
    PERFORM cron.unschedule('personal-notification-email-trigger');
  END IF;
  PERFORM cron.schedule('personal-notification-email-trigger', '*/15 * * * *', $job$
    SELECT net.http_post(
      url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'personal_notification_email_trigger_url'),
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' ||
        (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'personal_notification_email_trigger_auth_token')),
      body := jsonb_build_object('triggered_at', now())
    );
    $job$);
  -- Enable after the deployment secrets have been provisioned.
  PERFORM cron.alter_job(
    (SELECT jobid FROM cron.job WHERE jobname = 'personal-notification-email-trigger'),
    active := false
  );
EXCEPTION WHEN undefined_table OR undefined_function OR invalid_schema_name THEN
  RAISE NOTICE 'pg_cron unavailable (%): personal email schedule not registered', sqlerrm;
END $$;

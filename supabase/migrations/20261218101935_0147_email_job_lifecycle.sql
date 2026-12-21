-- Spec 04 §14: atomic worker claims, lease-checked state changes, and
-- service-role-only listing of stale private payloads for Storage cleanup.

ALTER TABLE public.email_deliveries
  ADD COLUMN IF NOT EXISTS provider_event_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS email_deliveries_provider_email_id_uidx
  ON public.email_deliveries(provider_email_id) WHERE provider_email_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.claim_email_jobs(
  p_worker text,
  p_limit integer DEFAULT 10,
  p_lease_seconds integer DEFAULT 300
) RETURNS SETOF public.service_jobs
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_worker IS NULL OR length(btrim(p_worker)) NOT BETWEEN 1 AND 120
     OR p_limit NOT BETWEEN 1 AND 100 OR p_lease_seconds NOT BETWEEN 30 AND 3600 THEN
    RAISE EXCEPTION 'Invalid email worker claim parameters' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  WITH candidates AS (
    SELECT j.id
    FROM public.service_jobs j
    WHERE j.job_type = 'email_send'
      AND ((j.status IN ('queued','retry_wait') AND j.available_at <= now())
        OR (j.status = 'leased' AND j.lease_expires_at <= now()))
    ORDER BY j.priority, j.available_at, j.created_at
    FOR UPDATE SKIP LOCKED
    LIMIT p_limit
  )
  UPDATE public.service_jobs j
  SET status = 'leased', lease_owner = p_worker,
      lease_expires_at = now() + make_interval(secs => p_lease_seconds),
      attempt_count = j.attempt_count + 1,
      started_at = COALESCE(j.started_at, now()), updated_at = now()
  FROM candidates c
  WHERE j.id = c.id
  RETURNING j.*;

  UPDATE public.email_deliveries ed
    SET status = 'sending', attempt_count = j.attempt_count, updated_at = now()
  FROM public.service_jobs j
  WHERE ed.job_id = j.id AND j.status = 'leased' AND j.lease_owner = p_worker
    AND j.job_type = 'email_send';
END;
$$;

CREATE OR REPLACE FUNCTION public.finish_email_job(
  p_job_id uuid,
  p_worker text,
  p_outcome text,
  p_provider_email_id text DEFAULT NULL,
  p_error_code text DEFAULT NULL,
  p_error_summary text DEFAULT NULL,
  p_retry_at timestamptz DEFAULT NULL
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_job public.service_jobs%ROWTYPE;
  v_delivery_id uuid;
BEGIN
  IF p_outcome NOT IN ('sent','retry','failed') THEN
    RAISE EXCEPTION 'Invalid email job outcome' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_job FROM public.service_jobs
    WHERE id = p_job_id AND job_type = 'email_send'
      AND status = 'leased' AND lease_owner = p_worker
      AND lease_expires_at > now()
    FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  SELECT id INTO v_delivery_id FROM public.email_deliveries WHERE job_id = p_job_id FOR UPDATE;
  IF NOT FOUND THEN
    UPDATE public.service_jobs SET status = 'failed', lease_owner = NULL,
      lease_expires_at = NULL, completed_at = now(), updated_at = now(),
      last_error_code = 'delivery_missing', last_error_summary = 'Email delivery row is missing.'
      WHERE id = p_job_id;
    RETURN false;
  END IF;

  IF p_outcome = 'sent' THEN
    UPDATE public.service_jobs SET status = 'succeeded', lease_owner = NULL,
      lease_expires_at = NULL, completed_at = now(), updated_at = now()
      WHERE id = p_job_id;
    UPDATE public.email_deliveries SET status = 'sent', provider_email_id = p_provider_email_id,
      sent_at = now(), terminal_at = now(), updated_at = now()
      WHERE id = v_delivery_id;
  ELSIF p_outcome = 'retry' AND v_job.attempt_count < v_job.max_attempts AND p_retry_at IS NOT NULL THEN
    UPDATE public.service_jobs SET status = 'retry_wait', available_at = p_retry_at,
      lease_owner = NULL, lease_expires_at = NULL, updated_at = now(),
      last_error_code = left(p_error_code, 120), last_error_summary = left(p_error_summary, 500)
      WHERE id = p_job_id;
    UPDATE public.email_deliveries SET status = 'queued', next_attempt_at = p_retry_at,
      attempt_count = v_job.attempt_count, last_error_code = left(p_error_code, 120), updated_at = now()
      WHERE id = v_delivery_id;
  ELSE
    UPDATE public.service_jobs SET status = 'failed', lease_owner = NULL,
      lease_expires_at = NULL, completed_at = now(), updated_at = now(),
      last_error_code = left(p_error_code, 120), last_error_summary = left(p_error_summary, 500)
      WHERE id = p_job_id;
    UPDATE public.email_deliveries SET status = 'failed', terminal_at = now(),
      attempt_count = v_job.attempt_count, last_error_code = left(p_error_code, 120), updated_at = now()
      WHERE id = v_delivery_id;
  END IF;
  RETURN true;
END;
$$;

-- Storage cleanup runs in a trusted service function; stale paths are returned
-- without exposing file metadata to authenticated clients.
CREATE OR REPLACE FUNCTION public.list_expired_email_payloads(p_before timestamptz DEFAULT now() - interval '24 hours')
RETURNS TABLE(object_name text)
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT o.name FROM storage.objects o
  WHERE o.bucket_id = 'email-attachments' AND o.created_at < p_before
    AND NOT EXISTS (
      SELECT 1 FROM public.email_deliveries d
      WHERE d.status IN ('queued','sending')
        AND (d.payload_path = o.name OR o.name = ANY(d.attachment_paths))
    )
  ORDER BY o.created_at LIMIT 500;
$$;

CREATE OR REPLACE FUNCTION public.apply_email_webhook_event(
  p_provider_event_id text,
  p_event_type text,
  p_provider_email_id text,
  p_event_at timestamptz,
  p_delivery_status text
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_receipt_id uuid;
  v_correlation_id uuid;
  v_updated integer := 0;
BEGIN
  IF p_provider_event_id IS NULL OR length(btrim(p_provider_event_id)) NOT BETWEEN 1 AND 255
     OR p_event_type IS NULL OR length(btrim(p_event_type)) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'Invalid email webhook event' USING ERRCODE = '22023';
  END IF;
  IF p_delivery_status IS NOT NULL AND p_delivery_status NOT IN ('sent','delivered','bounced','complained','suppressed','failed') THEN
    RAISE EXCEPTION 'Invalid email delivery status' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.webhook_receipts(provider, provider_event_id, event_type, status)
    VALUES ('resend', p_provider_event_id, p_event_type, 'received')
    ON CONFLICT (provider, provider_event_id) DO NOTHING
    RETURNING id INTO v_receipt_id;
  IF v_receipt_id IS NULL THEN RETURN false; END IF;

  IF p_delivery_status IS NOT NULL AND p_provider_email_id IS NOT NULL AND p_event_at IS NOT NULL THEN
    UPDATE public.email_deliveries
      SET status = p_delivery_status,
          provider_event_at = p_event_at,
          delivered_at = CASE WHEN p_delivery_status = 'delivered' THEN COALESCE(delivered_at, p_event_at) ELSE delivered_at END,
          terminal_at = CASE WHEN p_delivery_status IN ('bounced','complained','suppressed','failed') THEN COALESCE(terminal_at, p_event_at) ELSE terminal_at END,
          updated_at = now()
      WHERE provider = 'resend' AND provider_email_id = p_provider_email_id
        AND (provider_event_at IS NULL OR provider_event_at < p_event_at OR (
          provider_event_at = p_event_at AND CASE p_delivery_status
            WHEN 'sent' THEN 1 WHEN 'delivered' THEN 2 WHEN 'bounced' THEN 3
            WHEN 'suppressed' THEN 3 WHEN 'complained' THEN 3 WHEN 'failed' THEN 3 ELSE 0 END
          > CASE status WHEN 'sent' THEN 1 WHEN 'delivered' THEN 2 WHEN 'bounced' THEN 3
            WHEN 'suppressed' THEN 3 WHEN 'complained' THEN 3 WHEN 'failed' THEN 3 ELSE 0 END
        ))
      RETURNING correlation_id INTO v_correlation_id;
    GET DIAGNOSTICS v_updated = ROW_COUNT;
  END IF;

  UPDATE public.webhook_receipts
    SET status = CASE WHEN v_updated > 0 THEN 'processed' ELSE 'ignored' END,
        processed_at = now(), correlation_id = v_correlation_id
    WHERE id = v_receipt_id;
  RETURN v_updated > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_email_jobs(text, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.finish_email_job(uuid, text, text, text, text, text, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_expired_email_payloads(timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.apply_email_webhook_event(text, text, text, timestamptz, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_email_jobs(text, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.finish_email_job(uuid, text, text, text, text, text, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.list_expired_email_payloads(timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.apply_email_webhook_event(text, text, text, timestamptz, text) TO service_role;
-- Provision Vault secrets `email_delivery_trigger_url` and
-- `email_delivery_trigger_auth_token`, plus deploy `email-delivery-trigger`
-- with EMAIL_DELIVERY_APP_BASE_URL and EMAIL_DELIVERY_WORKER_SHARED_SECRET.
-- The cron job starts disabled until environment owners enable it after setup.
do $$ begin
  create extension if not exists pg_cron with schema extensions;
exception when others then raise notice 'pg_cron unavailable (%): schedule not registered', sqlerrm;
end $$;
do $$ begin
  create extension if not exists pg_net with schema extensions;
exception when others then raise notice 'pg_net unavailable (%): email delivery needs pg_net', sqlerrm;
end $$;
do $$ begin
  if exists (select 1 from cron.job where jobname = 'email-delivery-worker') then
    perform cron.unschedule('email-delivery-worker');
  end if;
  perform cron.schedule(
    'email-delivery-worker', '*/2 * * * *',
    $job$
      select net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'email_delivery_trigger_url'),
        headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'email_delivery_trigger_auth_token')),
        body := jsonb_build_object('triggered_at',now())
      );
    $job$
  );
  perform cron.alter_job((select jobid from cron.job where jobname = 'email-delivery-worker'), active := false);
exception when undefined_table or undefined_function or invalid_schema_name then
  raise notice 'pg_cron unavailable (%): schedule not registered', sqlerrm;
end $$;

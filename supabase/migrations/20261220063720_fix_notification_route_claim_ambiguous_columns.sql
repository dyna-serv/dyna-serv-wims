CREATE OR REPLACE FUNCTION public.claim_notification_route_jobs(p_limit integer, p_lease_owner text)
RETURNS TABLE(id uuid, lease_owner text, payload_version integer, payload jsonb, attempt_count integer, max_attempts integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.service_jobs AS jobs
  SET status='failed', lease_owner=NULL, lease_expires_at=NULL,
      completed_at=now(), updated_at=now(), last_error_code='notification_delivery_failed',
      last_error_summary='Notification worker lease expired after the final attempt.'
  WHERE jobs.job_type='notification.route'
    AND jobs.status='leased'
    AND jobs.lease_expires_at <= now()
    AND jobs.attempt_count >= jobs.max_attempts;
  IF p_lease_owner IS NULL OR length(btrim(p_lease_owner)) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'Invalid lease owner' USING ERRCODE = '22023';
  END IF;
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Invalid claim limit' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  WITH candidates AS (
    SELECT jobs.id FROM public.service_jobs AS jobs
    WHERE jobs.job_type = 'notification.route'
      AND ((jobs.status IN ('queued','retry_wait') AND jobs.available_at <= now())
        OR (jobs.status = 'leased' AND jobs.lease_expires_at <= now() AND jobs.attempt_count < jobs.max_attempts))
    ORDER BY jobs.priority, jobs.available_at, jobs.created_at
    LIMIT p_limit FOR UPDATE SKIP LOCKED
  ), claimed AS (
    UPDATE public.service_jobs AS jobs SET
      status = 'leased', lease_owner = p_lease_owner,
      lease_expires_at = now() + interval '2 minutes',
      attempt_count = jobs.attempt_count + 1,
      started_at = COALESCE(jobs.started_at, now()), updated_at = now(), executor = 'notification_outbox_worker'
    FROM candidates
    WHERE jobs.id = candidates.id
    RETURNING jobs.id, jobs.lease_owner, jobs.payload_version, jobs.payload, jobs.attempt_count, jobs.max_attempts
  )
  SELECT claimed.id, claimed.lease_owner, claimed.payload_version, claimed.payload, claimed.attempt_count, claimed.max_attempts FROM claimed;
END;
$$;
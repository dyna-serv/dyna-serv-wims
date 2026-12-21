-- Spec 14 durable workflow notification outbox. Source triggers enqueue in
-- the source transaction; the existing Spec 04 service_jobs table remains
-- the sole durable queue.

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'notification_outbox_definer') THEN
    CREATE ROLE notification_outbox_definer NOLOGIN NOINHERIT BYPASSRLS;
  END IF;
END $$;
GRANT notification_outbox_definer TO postgres WITH SET TRUE;

GRANT USAGE, CREATE ON SCHEMA public TO notification_outbox_definer;
GRANT USAGE ON SCHEMA auth TO notification_outbox_definer;
GRANT INSERT ON public.service_jobs TO notification_outbox_definer;
GRANT EXECUTE ON FUNCTION auth.uid() TO notification_outbox_definer;

CREATE OR REPLACE FUNCTION public.enqueue_notification_route_job(
  p_category text,
  p_capability_resource text,
  p_capability_action text,
  p_source_type text,
  p_source_id uuid,
  p_flow_type text,
  p_exclude_user_id uuid,
  p_title text,
  p_body text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_payload jsonb;
BEGIN
  v_payload := jsonb_build_object(
    'category', p_category,
    'capability', jsonb_build_object('resource', p_capability_resource, 'action', p_capability_action),
    'sourceType', p_source_type,
    'sourceId', p_source_id::text,
    'flowType', p_flow_type,
    'excludeUserId', p_exclude_user_id::text,
    'title', p_title,
    'body', p_body
  );
  INSERT INTO public.service_jobs (
    job_type, payload_version, payload, resource_type, resource_id,
    status, idempotency_key, priority, available_at, attempt_count,
    max_attempts, actor_user_id, executor
  ) VALUES (
    'notification.route', 1, v_payload, p_source_type, p_source_id,
    'queued', 'notification.route:' || p_category || ':' || p_source_type || ':' || p_source_id::text,
    3, now(), 0, 8, p_exclude_user_id, 'notification_outbox_worker'
  ) ON CONFLICT (idempotency_key) DO NOTHING;
END;
$$;
ALTER FUNCTION public.enqueue_notification_route_job(text,text,text,text,uuid,text,uuid,text,text)
  OWNER TO notification_outbox_definer;
REVOKE ALL ON FUNCTION public.enqueue_notification_route_job(text,text,text,text,uuid,text,uuid,text,text)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.enqueue_notification_workflow_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_flow_type text;
  v_source_id uuid;
  v_actor uuid;
BEGIN
  IF TG_TABLE_NAME = 'approval_requests' THEN
    IF NEW.status::text <> 'pending' OR NEW.approval_type <> 'fifo_override' THEN RETURN NEW; END IF;
    v_flow_type := NEW.target_snapshot->>'flow_type';
    PERFORM public.enqueue_notification_route_job(
      'approval_pending','fifo_override','approve','approval',NEW.id,v_flow_type,
      NEW.requester_user_id,'Approval pending: ' || NEW.request_number,
      'A request is waiting for an authorized review. Open Approvals to view its current status.'
    );
  ELSIF TG_TABLE_NAME = 'wrr_documents' THEN
    IF NEW.status::text <> 'staged_pending_arrival' THEN RETURN NEW; END IF;
    PERFORM public.enqueue_notification_route_job(
      'receiving_pending','receiving','confirm','receiving',NEW.id,NEW.flow_type::text,
      NEW.staged_by_user_id,'Receiving work is waiting',
      'A receiving record is ready for an authorized user. Open Receiving to review current work.'
    );
  ELSIF TG_TABLE_NAME = 'pick_lists' THEN
    v_actor := auth.uid();
    IF TG_OP = 'INSERT' AND NEW.status::text = 'allocated' THEN
      PERFORM public.enqueue_notification_route_job(
        'pick_pending','pick_list','execute','inventory',NEW.id,NEW.flow_type::text,
        v_actor,'Pick work is waiting','An allocated pick list is ready for an authorized user. Open Master Inventory to review current work.'
      );
    ELSIF TG_OP = 'UPDATE' AND OLD.status::text = 'allocated' AND NEW.status::text = 'picked' THEN
      PERFORM public.enqueue_notification_route_job(
        'dispatch_pending','dispatch','execute','dispatch',NEW.id,NEW.flow_type::text,
        v_actor,'Dispatch work is waiting','A picked order is ready for an authorized user. Open Outgoing to review current work.'
      );
    END IF;
  ELSIF TG_TABLE_NAME = 'inspection_cases' THEN
    IF NEW.context_type <> 'inbound' OR NEW.source_ref_type <> 'wrr_item' OR NEW.status <> 'open' THEN RETURN NEW; END IF;
    v_source_id := NEW.source_ref_id;
    PERFORM public.enqueue_notification_route_job(
      'quarantine','inspection','resolve','inventory',v_source_id,NEW.flow_type::text,
      NEW.opened_by,'Inspection review needed',
      'A quarantined receiving line requires disposition. Open Master Inventory to review current work.'
    );
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.enqueue_notification_workflow_event() OWNER TO notification_outbox_definer;
REVOKE ALL ON FUNCTION public.enqueue_notification_workflow_event() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_notification_route_job(text,text,text,text,uuid,text,uuid,text,text)
  TO notification_outbox_definer;

CREATE TRIGGER notification_route_approval_insert
AFTER INSERT ON public.approval_requests
FOR EACH ROW EXECUTE FUNCTION public.enqueue_notification_workflow_event();
CREATE TRIGGER notification_route_receiving_insert
AFTER INSERT ON public.wrr_documents
FOR EACH ROW EXECUTE FUNCTION public.enqueue_notification_workflow_event();
CREATE TRIGGER notification_route_pick_insert
AFTER INSERT ON public.pick_lists
FOR EACH ROW EXECUTE FUNCTION public.enqueue_notification_workflow_event();
CREATE TRIGGER notification_route_dispatch_transition
AFTER UPDATE OF status ON public.pick_lists
FOR EACH ROW EXECUTE FUNCTION public.enqueue_notification_workflow_event();
CREATE TRIGGER notification_route_quarantine_insert
AFTER INSERT ON public.inspection_cases
FOR EACH ROW EXECUTE FUNCTION public.enqueue_notification_workflow_event();

CREATE OR REPLACE FUNCTION public.claim_notification_route_jobs(p_limit integer, p_lease_owner text)
RETURNS TABLE(id uuid, lease_owner text, payload_version integer, payload jsonb, attempt_count integer, max_attempts integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.service_jobs SET status='failed', lease_owner=NULL, lease_expires_at=NULL,
    completed_at=now(), updated_at=now(), last_error_code='notification_delivery_failed',
    last_error_summary='Notification worker lease expired after the final attempt.'
  WHERE job_type='notification.route' AND status='leased' AND lease_expires_at <= now()
    AND attempt_count >= max_attempts;
  IF p_lease_owner IS NULL OR length(btrim(p_lease_owner)) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'Invalid lease owner' USING ERRCODE = '22023';
  END IF;
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Invalid claim limit' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  WITH candidates AS (
    SELECT j.id FROM public.service_jobs j
    WHERE j.job_type = 'notification.route'
      AND ((j.status IN ('queued','retry_wait') AND j.available_at <= now())
        OR (j.status = 'leased' AND j.lease_expires_at <= now() AND j.attempt_count < j.max_attempts))
    ORDER BY j.priority, j.available_at, j.created_at
    LIMIT p_limit FOR UPDATE SKIP LOCKED
  ), claimed AS (
    UPDATE public.service_jobs j SET
      status = 'leased', lease_owner = p_lease_owner,
      lease_expires_at = now() + interval '2 minutes',
      attempt_count = j.attempt_count + 1,
      started_at = COALESCE(j.started_at, now()), updated_at = now(), executor = 'notification_outbox_worker'
    FROM candidates c WHERE j.id = c.id
    RETURNING j.id, j.lease_owner, j.payload_version, j.payload, j.attempt_count, j.max_attempts
  ) SELECT claimed.id, claimed.lease_owner, claimed.payload_version, claimed.payload, claimed.attempt_count, claimed.max_attempts FROM claimed;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_notification_route_job(p_id uuid, p_lease_owner text)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  WITH changed AS (
    UPDATE public.service_jobs SET status='succeeded', lease_owner=NULL, lease_expires_at=NULL,
      completed_at=now(), updated_at=now(), last_error_code=NULL, last_error_summary=NULL
    WHERE id=p_id AND job_type='notification.route' AND status='leased' AND lease_owner=p_lease_owner
    RETURNING 1
  ) SELECT EXISTS(SELECT 1 FROM changed);
$$;

CREATE OR REPLACE FUNCTION public.retry_notification_route_job(p_id uuid, p_lease_owner text, p_code text, p_delay_seconds integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_changed boolean;
BEGIN
  IF p_code NOT IN ('notification_delivery_failed') OR p_delay_seconds NOT BETWEEN 1 AND 3600 THEN
    RAISE EXCEPTION 'Invalid retry parameters' USING ERRCODE = '22023';
  END IF;
  UPDATE public.service_jobs SET status='retry_wait', lease_owner=NULL, lease_expires_at=NULL,
    available_at=now() + make_interval(secs => p_delay_seconds), updated_at=now(),
    last_error_code=p_code, last_error_summary='Notification routing will be retried.'
  WHERE id=p_id AND job_type='notification.route' AND status='leased' AND lease_owner=p_lease_owner
    AND attempt_count < max_attempts;
  v_changed := FOUND;
  RETURN v_changed;
END;
$$;

CREATE OR REPLACE FUNCTION public.fail_notification_route_job(p_id uuid, p_lease_owner text, p_code text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_changed boolean;
BEGIN
  IF p_code NOT IN ('notification_delivery_failed','invalid_notification_payload') THEN
    RAISE EXCEPTION 'Invalid failure code' USING ERRCODE = '22023';
  END IF;
  UPDATE public.service_jobs SET status='failed', lease_owner=NULL, lease_expires_at=NULL,
    completed_at=now(), updated_at=now(), last_error_code=p_code,
    last_error_summary='Notification routing requires operational review.'
  WHERE id=p_id AND job_type='notification.route' AND status='leased' AND lease_owner=p_lease_owner;
  v_changed := FOUND;
  RETURN v_changed;
END;
$$;

ALTER FUNCTION public.claim_notification_route_jobs(integer,text) OWNER TO notification_outbox_definer;
ALTER FUNCTION public.complete_notification_route_job(uuid,text) OWNER TO notification_outbox_definer;
ALTER FUNCTION public.retry_notification_route_job(uuid,text,text,integer) OWNER TO notification_outbox_definer;
ALTER FUNCTION public.fail_notification_route_job(uuid,text,text) OWNER TO notification_outbox_definer;
GRANT SELECT, UPDATE ON public.service_jobs TO notification_outbox_definer;
GRANT USAGE ON SCHEMA public TO notification_outbox_definer;
REVOKE CREATE ON SCHEMA public FROM notification_outbox_definer;

REVOKE ALL ON FUNCTION public.claim_notification_route_jobs(integer,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_notification_route_job(uuid,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.retry_notification_route_job(uuid,text,text,integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fail_notification_route_job(uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_notification_route_jobs(integer,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_notification_route_job(uuid,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.retry_notification_route_job(uuid,text,text,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.fail_notification_route_job(uuid,text,text) TO service_role;

COMMENT ON FUNCTION public.claim_notification_route_jobs(integer,text) IS 'Claims a bounded notification.route batch using FOR UPDATE SKIP LOCKED and a two-minute lease.';

-- Provision Vault secrets notification_outbox_trigger_url and
-- notification_outbox_trigger_auth_token before enabling this recovery relay.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'notification-outbox-trigger') THEN
    PERFORM cron.unschedule('notification-outbox-trigger');
  END IF;
  PERFORM cron.schedule('notification-outbox-trigger', '*/2 * * * *', $job$
    SELECT net.http_post(
      url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'notification_outbox_trigger_url'),
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' ||
        (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'notification_outbox_trigger_auth_token')),
      body := jsonb_build_object('triggered_at', now())
    );
    $job$);
  PERFORM cron.alter_job(
    (SELECT jobid FROM cron.job WHERE jobname = 'notification-outbox-trigger'), active := false
  );
EXCEPTION WHEN undefined_table OR undefined_function OR invalid_schema_name THEN
  RAISE NOTICE 'pg_cron unavailable (%): notification outbox schedule not registered', sqlerrm;
END $$;

-- Supabase owns the auth schema, so the project postgres role cannot grant
-- schema USAGE to this SECURITY DEFINER owner. Resolve the already-validated
-- transaction-local JWT claim directly instead of calling auth.uid().
SET ROLE notification_outbox_definer;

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
    v_actor := COALESCE(
      NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid,
      NULLIF(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb->>'sub', '')::uuid
    );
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

RESET ROLE;

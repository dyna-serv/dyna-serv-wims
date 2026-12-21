-- Seed durable routing jobs for actionable queue work that existed before
-- migration 0149 installed the source-event triggers. Uses the same stable
-- keys and payload contract as the triggers, so reruns are harmless.

INSERT INTO public.service_jobs (
  job_type, payload_version, payload, resource_type, resource_id,
  status, idempotency_key, priority, available_at, attempt_count,
  max_attempts, actor_user_id, executor
)
SELECT
  'notification.route', 1,
  jsonb_build_object(
    'category', event.category,
    'capability', jsonb_build_object('resource', event.capability_resource, 'action', event.capability_action),
    'sourceType', event.source_type,
    'sourceId', event.source_id::text,
    'flowType', event.flow_type,
    'excludeUserId', event.exclude_user_id::text,
    'title', event.title,
    'body', event.body
  ),
  event.source_type, event.source_id, 'queued',
  'notification.route:' || event.category || ':' || event.source_type || ':' || event.source_id::text,
  3, now(), 0, 8, event.exclude_user_id, 'notification_outbox_worker'
FROM (
  SELECT 'approval_pending'::text AS category, 'fifo_override'::text AS capability_resource,
    'approve'::text AS capability_action, 'approval'::text AS source_type, a.id AS source_id,
    a.target_snapshot->>'flow_type' AS flow_type, a.requester_user_id AS exclude_user_id,
    ('Approval pending: ' || a.request_number)::text AS title,
    'A request is waiting for an authorized review. Open Approvals to view its current status.'::text AS body
  FROM public.approval_requests a
  WHERE a.status::text='pending' AND a.approval_type='fifo_override' AND a.expiry_at>now()

  UNION ALL
  SELECT 'receiving_pending', 'receiving', 'confirm', 'receiving', w.id,
    w.flow_type::text, w.staged_by_user_id, 'Receiving work is waiting',
    'A receiving record is ready for an authorized user. Open Receiving to review current work.'
  FROM public.wrr_documents w WHERE w.status::text='staged_pending_arrival'

  UNION ALL
  SELECT 'pick_pending', 'pick_list', 'execute', 'inventory', p.id,
    p.flow_type::text, NULL::uuid, 'Pick work is waiting',
    'An allocated pick list is ready for an authorized user. Open Master Inventory to review current work.'
  FROM public.pick_lists p WHERE p.status::text='allocated' AND p.deleted_at IS NULL

  UNION ALL
  SELECT 'dispatch_pending', 'dispatch', 'execute', 'dispatch', p.id,
    p.flow_type::text, NULL::uuid, 'Dispatch work is waiting',
    'A picked order is ready for an authorized user. Open Outgoing to review current work.'
  FROM public.pick_lists p WHERE p.status::text='picked' AND p.deleted_at IS NULL

  UNION ALL
  SELECT
    'quarantine', 'inspection', 'resolve', 'inventory', i.source_ref_id,
    i.flow_type::text, i.opened_by, 'Inspection review needed',
    'A quarantined receiving line requires disposition. Open Master Inventory to review current work.'
  FROM (
    SELECT DISTINCT ON (source_ref_id) source_ref_id, flow_type, opened_by
    FROM public.inspection_cases
    WHERE context_type='inbound' AND source_ref_type='wrr_item' AND status='open'
    ORDER BY source_ref_id, opened_at
  ) AS i
) AS event
ON CONFLICT (idempotency_key) DO NOTHING;

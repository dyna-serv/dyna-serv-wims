-- Per-user workflow notices are idempotent across retries and concurrent
-- event paths for each source record, category, and recipient.
CREATE UNIQUE INDEX IF NOT EXISTS notifications_workflow_event_recipient_unique
  ON public.notifications (category, source_type, source_id, recipient_user_id)
  WHERE category IN ('approval_pending', 'receiving_pending', 'pick_pending', 'dispatch_pending', 'quarantine')
    AND source_id IS NOT NULL;

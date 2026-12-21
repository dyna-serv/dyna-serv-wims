-- Require an exact physical return recount and an independent supervisor
-- decision before reservations can be released after source picking began.
BEGIN;

CREATE TABLE public.pick_cancellation_reconciliations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pick_list_id uuid NOT NULL REFERENCES public.pick_lists(id) ON DELETE RESTRICT,
  idempotency_key uuid NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'counting'
    CHECK (status IN ('counting','submitted','approved','rejected','posted')),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 1000),
  review_reason text,
  requested_by_user_id uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  reviewed_by_user_id uuid REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  submitted_at timestamptz,
  reviewed_at timestamptz,
  posted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pick_cancel_reconciliation_independent_review CHECK (
    reviewed_by_user_id IS NULL OR reviewed_by_user_id <> requested_by_user_id
  ),
  CONSTRAINT pick_cancel_reconciliation_status_timestamps CHECK (
    (status NOT IN ('submitted','approved','rejected','posted') OR submitted_at IS NOT NULL)
    AND (status NOT IN ('approved','rejected','posted') OR (reviewed_by_user_id IS NOT NULL AND reviewed_at IS NOT NULL))
    AND (status <> 'posted' OR posted_at IS NOT NULL)
  )
);

CREATE UNIQUE INDEX pick_cancel_reconciliation_one_open_per_list
  ON public.pick_cancellation_reconciliations (pick_list_id)
  WHERE status IN ('counting','submitted','approved');
CREATE INDEX pick_cancel_reconciliation_review_queue_idx
  ON public.pick_cancellation_reconciliations (status, created_at);

CREATE TABLE public.pick_cancellation_reconciliation_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reconciliation_id uuid NOT NULL REFERENCES public.pick_cancellation_reconciliations(id) ON DELETE RESTRICT,
  allocation_id uuid NOT NULL REFERENCES public.pallet_pick_allocations(id) ON DELETE RESTRICT,
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  lot_id uuid NOT NULL REFERENCES public.lots(id) ON DELETE RESTRICT,
  source_pallet_id uuid NOT NULL REFERENCES public.pallets(id) ON DELETE RESTRICT,
  source_pallet_id_snapshot text NOT NULL,
  source_location_id uuid NOT NULL REFERENCES public.locations(id) ON DELETE RESTRICT,
  source_location_label_snapshot text NOT NULL,
  cartons_expected_returned integer NOT NULL CHECK (cartons_expected_returned > 0),
  cartons_returned integer CHECK (cartons_returned >= 0),
  counted_by_user_id uuid REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  counted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (reconciliation_id, allocation_id),
  CHECK ((cartons_returned IS NULL AND counted_by_user_id IS NULL AND counted_at IS NULL)
      OR (cartons_returned IS NOT NULL AND counted_by_user_id IS NOT NULL AND counted_at IS NOT NULL))
);
CREATE INDEX pick_cancel_reconciliation_lines_allocation_idx
  ON public.pick_cancellation_reconciliation_lines (allocation_id);

CREATE OR REPLACE FUNCTION public.guard_pick_cancellation_reconciliation()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE v_line_count integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'pick cancellation reconciliation history is retained';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.id, NEW.pick_list_id, NEW.idempotency_key,
      NEW.reason, NEW.requested_by_user_id, NEW.created_at)
      IS DISTINCT FROM (OLD.id, OLD.pick_list_id, OLD.idempotency_key,
      OLD.reason, OLD.requested_by_user_id, OLD.created_at) THEN
    RAISE EXCEPTION 'pick cancellation reconciliation identity is immutable';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'counting' AND NEW.status = 'submitted' THEN
      IF auth.uid() IS DISTINCT FROM OLD.requested_by_user_id OR NEW.submitted_at IS NULL THEN
        RAISE EXCEPTION 'only the requester may submit the physical recount';
      END IF;
      SELECT count(*) INTO v_line_count FROM public.pick_cancellation_reconciliation_lines l
        WHERE l.reconciliation_id = OLD.id AND l.cartons_returned = l.cartons_expected_returned
          AND l.counted_by_user_id = OLD.requested_by_user_id AND l.counted_at IS NOT NULL;
      IF v_line_count = 0 OR v_line_count <> (SELECT count(*) FROM public.pick_cancellation_reconciliation_lines l WHERE l.reconciliation_id = OLD.id) THEN
        RAISE EXCEPTION 'all picked source rows must be exactly recounted before submit';
      END IF;
    ELSIF OLD.status = 'submitted' AND NEW.status IN ('approved','rejected') THEN
      IF NOT rbac_internal.has_permission('cycle_count','review','global')
        OR auth.uid() IS NOT DISTINCT FROM OLD.requested_by_user_id
        OR NEW.reviewed_by_user_id IS DISTINCT FROM auth.uid() OR NEW.reviewed_at IS NULL THEN
        RAISE EXCEPTION 'independent cycle count supervisor review required';
      END IF;
      IF NEW.status = 'approved' AND EXISTS (SELECT 1 FROM public.pick_cancellation_reconciliation_lines l
        WHERE l.reconciliation_id = OLD.id AND (l.cartons_returned IS DISTINCT FROM l.cartons_expected_returned
          OR l.counted_by_user_id <> OLD.requested_by_user_id OR l.counted_at IS NULL)) THEN
        RAISE EXCEPTION 'physical quantity is not reconciled';
      END IF;
    ELSIF OLD.status = 'approved' AND NEW.status = 'posted' THEN
      IF NOT rbac_internal.has_permission('cycle_count','review','global')
        OR auth.uid() IS DISTINCT FROM OLD.reviewed_by_user_id OR NEW.reviewed_by_user_id IS DISTINCT FROM OLD.reviewed_by_user_id
        OR NEW.posted_at IS NULL THEN
        RAISE EXCEPTION 'the approving supervisor must post cancellation';
      END IF;
    ELSE
      RAISE EXCEPTION 'invalid pick cancellation reconciliation transition';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_pick_cancellation_reconciliation() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER pick_cancellation_reconciliation_guard
  BEFORE UPDATE OR DELETE ON public.pick_cancellation_reconciliations
  FOR EACH ROW EXECUTE FUNCTION public.guard_pick_cancellation_reconciliation();

CREATE OR REPLACE FUNCTION public.guard_pick_cancellation_reconciliation_line()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE v_status text; v_valid boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'pick cancellation recount rows are retained'; END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT true INTO v_valid FROM public.pallet_pick_allocations a
      JOIN public.pick_list_items pli ON pli.id = a.pick_list_item_id
      JOIN public.pick_cancellation_reconciliations r ON r.id = NEW.reconciliation_id
      WHERE a.id = NEW.allocation_id AND pli.pick_list_id = r.pick_list_id
        AND a.item_id = NEW.item_id AND a.lot_id = NEW.lot_id
        AND a.source_pallet_id = NEW.source_pallet_id
        AND a.source_pallet_id_snapshot = NEW.source_pallet_id_snapshot
        AND a.source_location_id = NEW.source_location_id
        AND a.location_label_snapshot = NEW.source_location_label_snapshot
        AND a.cartons_picked = NEW.cartons_expected_returned
        AND NEW.cartons_expected_returned > 0;
    IF COALESCE(v_valid, false) IS NOT TRUE THEN
      RAISE EXCEPTION 'cancellation recount row does not match picked source allocation';
    END IF;
    SELECT status INTO v_status FROM public.pick_cancellation_reconciliations WHERE id = NEW.reconciliation_id;
    IF v_status <> 'counting' THEN RAISE EXCEPTION 'pick cancellation recount is closed'; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.id, NEW.reconciliation_id, NEW.allocation_id, NEW.item_id,
      NEW.lot_id, NEW.source_pallet_id, NEW.source_pallet_id_snapshot,
      NEW.source_location_id, NEW.source_location_label_snapshot,
      NEW.cartons_expected_returned, NEW.created_at)
      IS DISTINCT FROM (OLD.id, OLD.reconciliation_id, OLD.allocation_id, OLD.item_id,
      OLD.lot_id, OLD.source_pallet_id, OLD.source_pallet_id_snapshot,
      OLD.source_location_id, OLD.source_location_label_snapshot,
      OLD.cartons_expected_returned, OLD.created_at) THEN
    RAISE EXCEPTION 'pick cancellation recount identity is immutable';
  END IF;
  SELECT status INTO v_status FROM public.pick_cancellation_reconciliations WHERE id = NEW.reconciliation_id;
  IF v_status <> 'counting' THEN RAISE EXCEPTION 'pick cancellation recount is closed'; END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_pick_cancellation_reconciliation_line() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER pick_cancellation_reconciliation_line_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.pick_cancellation_reconciliation_lines
  FOR EACH ROW EXECUTE FUNCTION public.guard_pick_cancellation_reconciliation_line();

ALTER TABLE public.pick_cancellation_reconciliations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pick_cancellation_reconciliations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.pick_cancellation_reconciliation_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pick_cancellation_reconciliation_lines FORCE ROW LEVEL SECURITY;

CREATE POLICY pick_cancel_reconciliation_read ON public.pick_cancellation_reconciliations
  FOR SELECT TO authenticated USING (
    rbac_internal.has_permission('pick_list','read','global') OR
    rbac_internal.has_permission('pick_list','execute','global') OR
    rbac_internal.has_permission('cycle_count','review','global')
  );
CREATE POLICY pick_cancel_reconciliation_insert ON public.pick_cancellation_reconciliations
  FOR INSERT TO authenticated WITH CHECK (
    requested_by_user_id = auth.uid() AND rbac_internal.has_permission('pick_list','execute','global')
  );
CREATE POLICY pick_cancel_reconciliation_update ON public.pick_cancellation_reconciliations
  FOR UPDATE TO authenticated USING (
    (status = 'counting' AND requested_by_user_id = auth.uid() AND rbac_internal.has_permission('pick_list','execute','global')) OR
    (status = 'submitted' AND rbac_internal.has_permission('cycle_count','review','global')) OR
    (status = 'approved' AND reviewed_by_user_id = auth.uid() AND rbac_internal.has_permission('cycle_count','review','global'))
  ) WITH CHECK (
    (status IN ('counting','submitted') AND requested_by_user_id = auth.uid() AND rbac_internal.has_permission('pick_list','execute','global')) OR
    (status IN ('approved','rejected') AND reviewed_by_user_id = auth.uid() AND rbac_internal.has_permission('cycle_count','review','global')) OR
    (status = 'posted' AND reviewed_by_user_id = auth.uid() AND rbac_internal.has_permission('cycle_count','review','global'))
  );
CREATE POLICY pick_cancel_reconciliation_lines_read ON public.pick_cancellation_reconciliation_lines
  FOR SELECT TO authenticated USING (EXISTS (
    SELECT 1 FROM public.pick_cancellation_reconciliations r
    WHERE r.id = reconciliation_id AND (
      rbac_internal.has_permission('pick_list','read','global') OR
      rbac_internal.has_permission('pick_list','execute','global') OR
      rbac_internal.has_permission('cycle_count','review','global')
    )
  ));
CREATE POLICY pick_cancel_reconciliation_lines_insert ON public.pick_cancellation_reconciliation_lines
  FOR INSERT TO authenticated WITH CHECK (EXISTS (
    SELECT 1 FROM public.pick_cancellation_reconciliations r
    WHERE r.id = reconciliation_id AND r.status = 'counting'
      AND r.requested_by_user_id = auth.uid()
      AND rbac_internal.has_permission('pick_list','execute','global')
  ));
CREATE POLICY pick_cancel_reconciliation_lines_update ON public.pick_cancellation_reconciliation_lines
  FOR UPDATE TO authenticated USING (EXISTS (
    SELECT 1 FROM public.pick_cancellation_reconciliations r
    WHERE r.id = reconciliation_id AND r.status = 'counting'
      AND r.requested_by_user_id = auth.uid()
      AND rbac_internal.has_permission('pick_list','execute','global')
  )) WITH CHECK (EXISTS (
    SELECT 1 FROM public.pick_cancellation_reconciliations r
    WHERE r.id = reconciliation_id AND r.status = 'counting'
      AND r.requested_by_user_id = auth.uid()
      AND rbac_internal.has_permission('pick_list','execute','global')
  ));
GRANT SELECT, INSERT, UPDATE ON public.pick_cancellation_reconciliations,
  public.pick_cancellation_reconciliation_lines TO authenticated;

ALTER TABLE public.pick_list_lifecycle_events DROP CONSTRAINT IF EXISTS pick_list_lifecycle_events_event_type_check;
ALTER TABLE public.pick_list_lifecycle_events ADD CONSTRAINT pick_list_lifecycle_events_event_type_check CHECK (event_type IN (
  'approved','paused','resumed','cancelled','draft_revised','pick_confirmed','pick_short',
  'manifest_created','manifest_verified','dispatched','alternate_pick_requested',
  'alternate_pick_approved','alternate_pick_rejected','source_recount_started',
  'recounted_pick_confirmed','recounted_pick_partial','dra_source_archived',
  'source_recount_posted','pick_cancellation_requested','pick_cancellation_counted',
  'pick_cancellation_approved','pick_cancellation_rejected','pick_cancellation_posted'
));

COMMIT;
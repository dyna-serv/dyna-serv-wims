BEGIN;

-- Register the independent supervisor review capability without changing any
-- existing FIFO/FEFO approval grants or dispatch permissions.
INSERT INTO public.permissions(resource, action, description, is_active)
VALUES ('pick_recovery', 'approve', 'Review exact outbound source-pallet discrepancy resolutions.', true)
ON CONFLICT (resource, action) DO UPDATE SET is_active = true, description = EXCLUDED.description;
INSERT INTO public.role_permissions(role_id, permission_id, scope_kind)
SELECT r.id, p.id, 'global'::public.scope_kind
FROM public.roles r CROSS JOIN public.permissions p
WHERE lower(r.name) IN ('supervisor', 'administrator')
  AND p.resource = 'pick_recovery' AND p.action = 'approve'
ON CONFLICT DO NOTHING;

-- Add an isolated approval-queue path. Existing FIFO policies remain active
-- and unchanged; this request type has its own requester/reviewer capability.
CREATE POLICY approval_requests_outbound_discrepancy_requester_insert
  ON public.approval_requests FOR INSERT TO authenticated
  WITH CHECK (
    approval_type = 'outbound_source_discrepancy' AND
    target_resource_type = 'outbound_pallet_discrepancies' AND
    requester_user_id = auth.uid() AND
    rbac_internal.has_permission('dispatch','execute','global')
  );
CREATE POLICY approval_requests_outbound_discrepancy_reviewer_read
  ON public.approval_requests FOR SELECT TO authenticated
  USING (
    approval_type = 'outbound_source_discrepancy' AND
    rbac_internal.has_permission('pick_recovery','approve','global')
  );
CREATE POLICY approval_requests_outbound_discrepancy_reviewer_update
  ON public.approval_requests FOR UPDATE TO authenticated
  USING (
    approval_type = 'outbound_source_discrepancy' AND status = 'pending' AND
    rbac_internal.has_permission('pick_recovery','approve','global')
  )
  WITH CHECK (
    approval_type = 'outbound_source_discrepancy' AND status IN ('approved','rejected') AND
    rbac_internal.has_permission('pick_recovery','approve','global') AND
    EXISTS (
      SELECT 1 FROM public.approval_decisions ad
      WHERE ad.request_id = id AND ad.reviewer_user_id = auth.uid() AND ad.outcome = status::text
    )
  );
CREATE POLICY approval_decisions_outbound_discrepancy_reviewer_read
  ON public.approval_decisions FOR SELECT TO authenticated
  USING (
    rbac_internal.has_permission('pick_recovery','approve','global') AND
    EXISTS (
      SELECT 1 FROM public.approval_requests ar
      WHERE ar.id = request_id AND ar.approval_type = 'outbound_source_discrepancy'
    )
  );

CREATE TABLE public.outbound_pallet_discrepancies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operation_request_id uuid NOT NULL UNIQUE,
  manifest_line_id uuid NOT NULL REFERENCES public.outbound_pallet_manifest_lines(id) ON DELETE RESTRICT,
  manifest_source_id uuid NOT NULL REFERENCES public.outbound_pallet_manifest_sources(id) ON DELETE RESTRICT,
  allocation_id uuid NOT NULL REFERENCES public.pallet_pick_allocations(id) ON DELETE RESTRICT,
  source_pallet_id uuid NOT NULL REFERENCES public.pallets(id) ON DELETE RESTRICT,
  pallet_content_id uuid NOT NULL REFERENCES public.pallet_contents(id) ON DELETE RESTRICT,
  source_location_id uuid NOT NULL REFERENCES public.locations(id) ON DELETE RESTRICT,
  source_content_updated_at timestamptz NOT NULL,
  source_allocation_updated_at timestamptz NOT NULL,
  spq_snapshot integer NOT NULL CHECK (spq_snapshot > 0),
  expected_cartons integer NOT NULL CHECK (expected_cartons >= 0),
  expected_quantity integer NOT NULL CHECK (expected_quantity >= 0),
  observed_cartons integer CHECK (observed_cartons >= 0),
  observed_quantity integer CHECK (observed_quantity >= 0),
  condition text NOT NULL CHECK (condition IN ('missing','damaged','wrong_lot','extra')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','recounted','approved','rejected','resolved')),
  opened_by_user_id uuid NOT NULL REFERENCES public.user_profiles(id),
  opened_at timestamptz NOT NULL DEFAULT now(),
  recount_by_user_id uuid REFERENCES public.user_profiles(id),
  recounted_at timestamptz,
  recount_reason text,
  recount_request_id uuid UNIQUE,
  approved_by_user_id uuid REFERENCES public.user_profiles(id),
  approved_at timestamptz,
  approval_request_id uuid REFERENCES public.approval_requests(id) ON DELETE RESTRICT,
  decision_reason text,
  resolution_request_id uuid UNIQUE,
  resolved_by_user_id uuid REFERENCES public.user_profiles(id),
  resolved_at timestamptz,
  resolution_reason text,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((observed_cartons IS NULL) = (observed_quantity IS NULL)),
  CHECK (observed_quantity IS NULL OR observed_quantity = observed_cartons * spq_snapshot),
  CHECK (expected_quantity = expected_cartons * spq_snapshot),
  CHECK (approved_by_user_id IS NULL OR approved_by_user_id <> recount_by_user_id),
  CHECK ((resolved_by_user_id IS NULL) = (resolved_at IS NULL)),
  CHECK ((resolved_by_user_id IS NULL) = (resolution_reason IS NULL)),
  CHECK ((resolved_by_user_id IS NULL) = (resolution_request_id IS NULL))
);

CREATE INDEX outbound_pallet_discrepancies_source_idx
  ON public.outbound_pallet_discrepancies(allocation_id, status);
CREATE INDEX outbound_pallet_discrepancies_manifest_line_idx
  ON public.outbound_pallet_discrepancies(manifest_line_id, status);
CREATE UNIQUE INDEX outbound_pallet_discrepancies_one_unresolved_source
  ON public.outbound_pallet_discrepancies(manifest_line_id, manifest_source_id)
  WHERE status <> 'resolved';

CREATE TABLE public.outbound_pallet_discrepancy_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  discrepancy_id uuid NOT NULL REFERENCES public.outbound_pallet_discrepancies(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN ('opened','recounted','approved','rejected','resolution_blocked','resolved')),
  previous_state jsonb,
  current_state jsonb NOT NULL,
  reason text NOT NULL,
  actor_user_id uuid NOT NULL REFERENCES public.user_profiles(id),
  request_id uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX outbound_pallet_discrepancy_events_timeline_idx
  ON public.outbound_pallet_discrepancy_events(discrepancy_id, created_at);

CREATE POLICY approval_decisions_outbound_discrepancy_reviewer_insert
  ON public.approval_decisions FOR INSERT TO authenticated
  WITH CHECK (
    reviewer_user_id = auth.uid() AND outcome IN ('approved','rejected') AND
    rbac_internal.has_permission('pick_recovery','approve','global') AND
    EXISTS (
      SELECT 1 FROM public.approval_requests ar
      WHERE ar.id = request_id AND ar.approval_type = 'outbound_source_discrepancy'
        AND ar.target_resource_type = 'outbound_pallet_discrepancies'
        AND ar.status = 'pending' AND ar.requester_user_id <> auth.uid()
        AND EXISTS (
          SELECT 1 FROM public.outbound_pallet_discrepancies d
          WHERE d.id = ar.target_resource_id AND d.status = 'recounted'
            AND d.version = (ar.target_snapshot->>'discrepancy_version')::integer
            AND d.opened_by_user_id <> auth.uid() AND d.recount_by_user_id <> auth.uid()
            AND d.manifest_line_id::text = ar.target_snapshot->>'manifest_line_id'
            AND d.manifest_source_id::text = ar.target_snapshot->>'manifest_source_id'
            AND d.allocation_id::text = ar.target_snapshot->>'allocation_id'
            AND d.source_pallet_id::text = ar.target_snapshot->>'source_pallet_id'
            AND d.pallet_content_id::text = ar.target_snapshot->>'pallet_content_id'
            AND d.source_location_id::text = ar.target_snapshot->>'source_location_id'
            AND d.expected_cartons = (ar.target_snapshot->>'expected_cartons')::integer
            AND d.expected_quantity = (ar.target_snapshot->>'expected_quantity')::integer
            AND d.observed_cartons = (ar.target_snapshot->>'recounted_cartons')::integer
            AND d.observed_quantity = (ar.target_snapshot->>'recounted_quantity')::integer
            AND d.condition = ar.target_snapshot->>'condition'
        )
    )
  );

ALTER TABLE public.outbound_pallet_discrepancies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_pallet_discrepancies FORCE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_pallet_discrepancy_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_pallet_discrepancy_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.outbound_pallet_discrepancies, public.outbound_pallet_discrepancy_events FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.outbound_pallet_discrepancies TO authenticated;
-- Events are written only by the SECURITY DEFINER transition trigger below.
-- Authenticated callers must not insert event rows directly, even with a
-- matching actor id and capability; RLS cannot prove a corresponding state
-- transition by inspecting a proposed event row alone.
GRANT SELECT ON public.outbound_pallet_discrepancy_events TO authenticated;

CREATE POLICY outbound_pallet_discrepancies_read ON public.outbound_pallet_discrepancies
  FOR SELECT TO authenticated USING (
    rbac_internal.has_permission('pick_list','read','global') OR
    rbac_internal.has_permission('dispatch','read','global') OR
    rbac_internal.has_permission('pick_recovery','approve','global')
  );
CREATE POLICY outbound_pallet_discrepancies_insert ON public.outbound_pallet_discrepancies
  FOR INSERT TO authenticated WITH CHECK (
    opened_by_user_id = auth.uid() AND rbac_internal.has_permission('dispatch','execute','global')
  );
CREATE POLICY outbound_pallet_discrepancies_update ON public.outbound_pallet_discrepancies
  FOR UPDATE TO authenticated USING (
    rbac_internal.has_permission('dispatch','execute','global') OR rbac_internal.has_permission('pick_recovery','approve','global')
  ) WITH CHECK (
    rbac_internal.has_permission('dispatch','execute','global') OR rbac_internal.has_permission('pick_recovery','approve','global')
  );
CREATE POLICY outbound_pallet_discrepancy_events_read ON public.outbound_pallet_discrepancy_events
  FOR SELECT TO authenticated USING (
    rbac_internal.has_permission('pick_list','read','global') OR
    rbac_internal.has_permission('dispatch','read','global') OR
    rbac_internal.has_permission('pick_recovery','approve','global')
  );
-- No authenticated INSERT policy: append_outbound_pallet_discrepancy_event()
-- is the sole event writer and derives actor/reason/state from the guarded row.

CREATE OR REPLACE FUNCTION public.guard_outbound_pallet_discrepancy()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE v_source public.outbound_pallet_manifest_sources%ROWTYPE;
DECLARE v_line public.outbound_pallet_manifest_lines%ROWTYPE;
DECLARE v_allocation public.pallet_pick_allocations%ROWTYPE;
DECLARE v_content public.pallet_contents%ROWTYPE;
DECLARE v_approval public.approval_requests%ROWTYPE;
DECLARE v_decision public.approval_decisions%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'outbound discrepancy history is retained'; END IF;
  IF TG_OP = 'INSERT' AND (
    NEW.status <> 'open' OR NEW.approved_by_user_id IS NOT NULL OR NEW.approved_at IS NOT NULL OR
      NEW.approval_request_id IS NOT NULL OR NEW.decision_reason IS NOT NULL OR
      NEW.resolution_request_id IS NOT NULL OR NEW.resolved_by_user_id IS NOT NULL OR
      NEW.resolved_at IS NOT NULL OR NEW.resolution_reason IS NOT NULL OR
    NEW.recount_by_user_id IS NOT NULL OR NEW.recounted_at IS NOT NULL OR NEW.recount_reason IS NOT NULL OR
      NEW.recount_request_id IS NOT NULL OR
    NEW.observed_cartons IS NOT NULL OR NEW.observed_quantity IS NOT NULL OR NEW.version <> 1 OR
    NEW.opened_by_user_id <> auth.uid() OR NOT rbac_internal.has_permission('dispatch','execute','global')
  ) THEN RAISE EXCEPTION 'outbound discrepancy must be opened as an accountable unresolved case'; END IF;
  IF TG_OP = 'UPDATE' AND (
    NEW.manifest_line_id IS DISTINCT FROM OLD.manifest_line_id OR
    NEW.manifest_source_id IS DISTINCT FROM OLD.manifest_source_id OR
    NEW.allocation_id IS DISTINCT FROM OLD.allocation_id OR
    NEW.source_pallet_id IS DISTINCT FROM OLD.source_pallet_id OR
    NEW.pallet_content_id IS DISTINCT FROM OLD.pallet_content_id OR
    NEW.source_location_id IS DISTINCT FROM OLD.source_location_id OR
    NEW.expected_cartons IS DISTINCT FROM OLD.expected_cartons OR
    NEW.expected_quantity IS DISTINCT FROM OLD.expected_quantity OR
    NEW.source_content_updated_at IS DISTINCT FROM OLD.source_content_updated_at OR
    NEW.source_allocation_updated_at IS DISTINCT FROM OLD.source_allocation_updated_at OR
    NEW.condition IS DISTINCT FROM OLD.condition OR
    NEW.operation_request_id IS DISTINCT FROM OLD.operation_request_id
  ) THEN RAISE EXCEPTION 'outbound discrepancy source identity is immutable'; END IF;
  SELECT * INTO v_source FROM public.outbound_pallet_manifest_sources WHERE id = NEW.manifest_source_id;
  SELECT * INTO v_line FROM public.outbound_pallet_manifest_lines WHERE id = NEW.manifest_line_id;
  SELECT * INTO v_allocation FROM public.pallet_pick_allocations WHERE id = NEW.allocation_id FOR UPDATE;
  SELECT * INTO v_content FROM public.pallet_contents WHERE id = NEW.pallet_content_id FOR UPDATE;
  IF NEW.approval_request_id IS NOT NULL THEN
    SELECT * INTO v_approval FROM public.approval_requests WHERE id = NEW.approval_request_id;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.source_content_updated_at := v_content.updated_at;
    NEW.source_allocation_updated_at := v_allocation.updated_at;
  END IF;
  IF v_source.id IS NULL OR v_line.id IS NULL OR v_allocation.id IS NULL OR
     v_source.manifest_line_id <> v_line.id OR v_source.pallet_pick_allocation_id <> v_allocation.id OR
     v_allocation.source_pallet_id <> NEW.source_pallet_id OR v_allocation.pallet_content_id <> NEW.pallet_content_id OR
     v_allocation.source_location_id <> NEW.source_location_id OR
     (TG_OP <> 'INSERT' AND (v_content.updated_at IS DISTINCT FROM NEW.source_content_updated_at OR v_allocation.updated_at IS DISTINCT FROM NEW.source_allocation_updated_at)) OR
     NEW.expected_cartons <> v_allocation.cartons_reserved OR
     NEW.expected_quantity <> v_allocation.quantity_reserved OR
     v_source.cartons > v_allocation.cartons_picked OR
     v_source.quantity > v_allocation.quantity_picked OR
     (NEW.status <> 'open' AND (v_approval.id IS NULL OR v_approval.approval_type <> 'outbound_source_discrepancy' OR
       v_approval.target_resource_type <> 'outbound_pallet_discrepancies' OR
       v_approval.target_resource_id <> NEW.id OR v_approval.requester_user_id <> NEW.recount_by_user_id)) THEN
    RAISE EXCEPTION 'outbound discrepancy source provenance mismatch';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.status = OLD.status AND NEW.status <> 'recounted'
       AND NOT (NEW.status = 'approved'
         AND current_setting('app.outbound_discrepancy_physical_disposition', true) = OLD.id::text) THEN
      RAISE EXCEPTION 'outbound discrepancy updates must advance one guarded transition';
    END IF;
    IF NEW.status = 'approved' AND OLD.status = 'approved'
       AND current_setting('app.outbound_discrepancy_physical_disposition', true) = OLD.id::text THEN
      IF (to_jsonb(OLD)->>'physical_disposition_applied_at') IS NOT NULL
         OR (to_jsonb(NEW)->>'physical_disposition_applied_at') IS NULL
         OR (to_jsonb(NEW)->>'physical_disposition_request_id') IS NULL
         OR NEW.version <> OLD.version + 1 THEN
        RAISE EXCEPTION 'approved physical disposition must be recorded once with a new version';
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM public.outbound_staged_content_movements sm
        WHERE sm.discrepancy_id = OLD.id
          AND sm.client_request_id = (to_jsonb(NEW)->>'physical_disposition_request_id')::uuid
          AND sm.movement_type IN ('inspection_hold','missing')
      ) THEN RAISE EXCEPTION 'physical disposition requires its exact staged-content movement'; END IF;
    END IF;
    IF NEW.status = 'recounted' AND (
      NEW.opened_by_user_id IS DISTINCT FROM OLD.opened_by_user_id OR NEW.opened_at IS DISTINCT FROM OLD.opened_at OR
      NEW.approved_by_user_id IS DISTINCT FROM OLD.approved_by_user_id OR NEW.approved_at IS DISTINCT FROM OLD.approved_at OR
      NEW.approval_request_id IS DISTINCT FROM OLD.approval_request_id OR NEW.decision_reason IS DISTINCT FROM OLD.decision_reason OR
      NEW.recount_by_user_id = OLD.opened_by_user_id OR NEW.recounted_at IS NULL OR NEW.recount_reason IS NULL OR NEW.recount_request_id IS NULL OR
      NEW.observed_cartons IS NULL OR NEW.observed_quantity IS NULL OR NEW.approval_request_id IS NULL
    ) THEN RAISE EXCEPTION 'recount may only append a new accountable physical count'; END IF;
    IF NEW.status IN ('approved','rejected') AND (
      NEW.opened_by_user_id IS DISTINCT FROM OLD.opened_by_user_id OR NEW.opened_at IS DISTINCT FROM OLD.opened_at OR
      NEW.recount_by_user_id IS DISTINCT FROM OLD.recount_by_user_id OR NEW.recounted_at IS DISTINCT FROM OLD.recounted_at OR
      NEW.recount_reason IS DISTINCT FROM OLD.recount_reason OR NEW.observed_cartons IS DISTINCT FROM OLD.observed_cartons OR
      NEW.observed_quantity IS DISTINCT FROM OLD.observed_quantity
    ) THEN RAISE EXCEPTION 'review cannot change physical recount evidence'; END IF;
    IF NEW.status IN ('approved','rejected') AND (OLD.status <> 'recounted' OR NEW.approved_by_user_id <> auth.uid() OR NEW.approved_by_user_id IN (OLD.recount_by_user_id, OLD.opened_by_user_id) OR NEW.approved_at IS NULL OR NEW.approval_request_id IS NULL OR NOT rbac_internal.has_permission('pick_recovery','approve','global') OR NEW.decision_reason IS NULL OR length(btrim(NEW.decision_reason)) = 0) THEN
      RAISE EXCEPTION 'outbound discrepancy approval requires independent recovery approver';
    END IF;
    IF NEW.status IN ('approved','rejected') THEN
      SELECT * INTO v_approval FROM public.approval_requests
        WHERE id = NEW.approval_request_id AND target_resource_id = NEW.id
          AND target_resource_type = 'outbound_pallet_discrepancies'
          AND approval_type = 'outbound_source_discrepancy'
          AND status::text = NEW.status;
      SELECT * INTO v_decision FROM public.approval_decisions
        WHERE request_id = NEW.approval_request_id AND reviewer_user_id = NEW.approved_by_user_id
          AND outcome = NEW.status ORDER BY decided_at DESC LIMIT 1;
      IF v_approval.id IS NULL OR v_decision.id IS NULL OR v_approval.requester_user_id <> OLD.opened_by_user_id THEN
        RAISE EXCEPTION 'outbound discrepancy decision does not match its durable approval request';
      END IF;
    END IF;
    IF NEW.status = 'resolved' AND (
      OLD.status <> 'approved' OR current_setting('app.outbound_discrepancy_resolve', true) IS DISTINCT FROM 'on' OR
      NEW.resolved_by_user_id <> auth.uid() OR NEW.resolved_at IS NULL OR
      NEW.resolution_request_id IS NULL OR NEW.resolution_reason IS NULL OR
      length(btrim(NEW.resolution_reason)) = 0 OR
      NOT rbac_internal.has_permission('dispatch','execute','global')
    ) THEN RAISE EXCEPTION 'outbound discrepancy requires an approved atomic resolver'; END IF;
    IF OLD.status = 'resolved' OR (NEW.status <> 'resolved' AND (
      NEW.resolution_request_id IS DISTINCT FROM OLD.resolution_request_id OR
      NEW.resolved_by_user_id IS DISTINCT FROM OLD.resolved_by_user_id OR
      NEW.resolved_at IS DISTINCT FROM OLD.resolved_at OR
      NEW.resolution_reason IS DISTINCT FROM OLD.resolution_reason
    )) THEN RAISE EXCEPTION 'outbound discrepancy resolution is immutable'; END IF;
    IF NEW.status = 'recounted' AND (OLD.status NOT IN ('open','recounted') OR NEW.recount_by_user_id <> auth.uid() OR NEW.recount_reason IS NULL OR length(btrim(NEW.recount_reason)) = 0 OR NEW.observed_cartons IS NULL OR NEW.observed_quantity IS NULL OR NEW.version <> OLD.version + 1 OR NOT rbac_internal.has_permission('dispatch','execute','global')) THEN
      RAISE EXCEPTION 'outbound discrepancy recount requires accountable evidence';
    END IF;
    IF NOT ((OLD.status IN ('open','recounted') AND NEW.status = 'recounted') OR (OLD.status = 'recounted' AND NEW.status IN ('approved','rejected')) OR (OLD.status = 'approved' AND NEW.status = 'resolved') OR (OLD.status = 'approved' AND NEW.status = 'approved' AND current_setting('app.outbound_discrepancy_physical_disposition', true) = OLD.id::text)) THEN RAISE EXCEPTION 'invalid outbound discrepancy transition'; END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_outbound_pallet_discrepancy() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER outbound_pallet_discrepancy_guard BEFORE INSERT OR UPDATE OR DELETE ON public.outbound_pallet_discrepancies
  FOR EACH ROW EXECUTE FUNCTION public.guard_outbound_pallet_discrepancy();

CREATE OR REPLACE FUNCTION public.guard_outbound_pallet_discrepancy_event()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'outbound discrepancy event history is append only'; END IF; RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.guard_outbound_pallet_discrepancy_event() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER outbound_pallet_discrepancy_event_guard BEFORE UPDATE OR DELETE ON public.outbound_pallet_discrepancy_events
  FOR EACH ROW EXECUTE FUNCTION public.guard_outbound_pallet_discrepancy_event();

CREATE OR REPLACE FUNCTION public.append_outbound_pallet_discrepancy_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_type text;
DECLARE v_reason text;
DECLARE v_actor uuid;
BEGIN
  -- A caller may issue an UPDATE that names status without changing it (the
  -- recount lifecycle permits same-status evidence refreshes). Keep those
  -- updates from creating a duplicate transition event.
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    v_type := 'opened'; v_reason := 'Outbound pallet discrepancy opened'; v_actor := NEW.opened_by_user_id;
  ELSIF NEW.status = 'recounted' THEN
    v_type := 'recounted'; v_reason := NEW.recount_reason; v_actor := NEW.recount_by_user_id;
  ELSIF NEW.status = 'approved' THEN
    v_type := 'approved'; v_reason := NEW.decision_reason; v_actor := NEW.approved_by_user_id;
  ELSIF NEW.status = 'rejected' THEN
    v_type := 'rejected'; v_reason := NEW.decision_reason; v_actor := NEW.approved_by_user_id;
  ELSIF NEW.status = 'resolved' THEN
    v_type := 'resolved'; v_reason := NEW.resolution_reason; v_actor := NEW.resolved_by_user_id;
  ELSE
    RAISE EXCEPTION 'invalid discrepancy event transition';
  END IF;
  INSERT INTO public.outbound_pallet_discrepancy_events(discrepancy_id,event_type,previous_state,current_state,reason,actor_user_id,request_id)
  VALUES(NEW.id,v_type,CASE WHEN TG_OP='INSERT' THEN NULL ELSE to_jsonb(OLD) END,to_jsonb(NEW),v_reason,v_actor,
    CASE WHEN TG_OP='INSERT' THEN NEW.operation_request_id WHEN NEW.status='recounted' THEN NEW.recount_request_id ELSE gen_random_uuid() END);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.append_outbound_pallet_discrepancy_event() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER outbound_pallet_discrepancy_event_append
  AFTER INSERT ON public.outbound_pallet_discrepancies
  FOR EACH ROW EXECUTE FUNCTION public.append_outbound_pallet_discrepancy_event();
CREATE TRIGGER outbound_pallet_discrepancy_event_status_append
  AFTER UPDATE OF status ON public.outbound_pallet_discrepancies
  FOR EACH ROW EXECUTE FUNCTION public.append_outbound_pallet_discrepancy_event();

CREATE OR REPLACE FUNCTION public.consume_outbound_source_discrepancy_approval(
  p_approval_request_id uuid,
  p_discrepancy_id uuid,
  p_approved_version integer
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_case public.outbound_pallet_discrepancies%ROWTYPE;
DECLARE v_request public.approval_requests%ROWTYPE;
DECLARE v_decision public.approval_decisions%ROWTYPE;
BEGIN
  SELECT * INTO v_case FROM public.outbound_pallet_discrepancies
    WHERE id = p_discrepancy_id AND status = 'approved' FOR UPDATE;
  SELECT * INTO v_request FROM public.approval_requests
    WHERE id = p_approval_request_id AND approval_type = 'outbound_source_discrepancy'
      AND target_resource_type = 'outbound_pallet_discrepancies'
      AND target_resource_id = p_discrepancy_id AND status = 'approved' AND expiry_at > now();
  SELECT * INTO v_decision FROM public.approval_decisions
    WHERE request_id = p_approval_request_id AND outcome = 'approved'
      AND reviewer_user_id = v_case.approved_by_user_id AND consumed_at IS NULL
    ORDER BY decided_at DESC LIMIT 1 FOR UPDATE;
  IF auth.uid() IS NULL OR NOT rbac_internal.has_permission('dispatch','execute','global') OR
     v_case.id IS NULL OR v_case.version <> p_approved_version OR v_case.approval_request_id <> p_approval_request_id OR
     v_case.condition <> 'missing' OR v_case.observed_cartons <> v_case.expected_cartons OR
     v_case.observed_quantity <> v_case.expected_quantity OR v_request.id IS NULL OR v_decision.id IS NULL OR
     v_request.requester_user_id <> v_case.recount_by_user_id OR
     v_request.target_snapshot->>'discrepancy_id' IS DISTINCT FROM v_case.id::text OR
     (v_request.target_snapshot->>'discrepancy_version')::integer IS DISTINCT FROM v_case.version - 1 OR
     v_request.target_snapshot->>'manifest_line_id' IS DISTINCT FROM v_case.manifest_line_id::text OR
     v_request.target_snapshot->>'manifest_source_id' IS DISTINCT FROM v_case.manifest_source_id::text OR
     v_request.target_snapshot->>'allocation_id' IS DISTINCT FROM v_case.allocation_id::text OR
     v_request.target_snapshot->>'source_pallet_id' IS DISTINCT FROM v_case.source_pallet_id::text OR
     v_request.target_snapshot->>'pallet_content_id' IS DISTINCT FROM v_case.pallet_content_id::text OR
     v_request.target_snapshot->>'source_location_id' IS DISTINCT FROM v_case.source_location_id::text OR
     date_trunc('milliseconds',(v_request.target_snapshot->>'source_content_updated_at')::timestamptz) IS DISTINCT FROM date_trunc('milliseconds',v_case.source_content_updated_at) OR
     date_trunc('milliseconds',(v_request.target_snapshot->>'source_allocation_updated_at')::timestamptz) IS DISTINCT FROM date_trunc('milliseconds',v_case.source_allocation_updated_at) OR
     (v_request.target_snapshot->>'spq_snapshot')::integer IS DISTINCT FROM v_case.spq_snapshot OR
     (v_request.target_snapshot->>'expected_cartons')::integer IS DISTINCT FROM v_case.expected_cartons OR
     (v_request.target_snapshot->>'expected_quantity')::integer IS DISTINCT FROM v_case.expected_quantity OR
     (v_request.target_snapshot->>'recounted_cartons')::integer IS DISTINCT FROM v_case.observed_cartons OR
     (v_request.target_snapshot->>'recounted_quantity')::integer IS DISTINCT FROM v_case.observed_quantity OR
     v_request.target_snapshot->>'condition' IS DISTINCT FROM v_case.condition OR
     v_request.target_snapshot->>'opened_by_user_id' IS DISTINCT FROM v_case.opened_by_user_id::text OR
     v_request.target_snapshot->>'recounted_by_user_id' IS DISTINCT FROM v_case.recount_by_user_id::text THEN
    RAISE EXCEPTION 'Outbound discrepancy approval is stale, mismatched, already consumed, or unauthorized';
  END IF;
  UPDATE public.approval_decisions SET consumed_at = now(),
    consumer_workflow = 'outbound_source_discrepancy', resulting_reference = p_discrepancy_id::text
  WHERE id = v_decision.id AND consumed_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Outbound discrepancy approval was already consumed'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.consume_outbound_source_discrepancy_approval(uuid,uuid,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consume_outbound_source_discrepancy_approval(uuid,uuid,integer) TO authenticated;

COMMIT;

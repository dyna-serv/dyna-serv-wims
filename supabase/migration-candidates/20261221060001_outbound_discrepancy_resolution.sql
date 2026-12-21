-- Append-only evidence and a mutable dispatch-blocking projection for
-- physical outbound manifest discrepancies.
CREATE TABLE public.outbound_discrepancy_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pick_list_id uuid NOT NULL REFERENCES public.pick_lists(id) ON DELETE RESTRICT,
  manifest_id uuid NOT NULL REFERENCES public.outbound_pallet_manifests(id) ON DELETE RESTRICT,
  pallet_id uuid NOT NULL REFERENCES public.pallets(id) ON DELETE RESTRICT,
  case_key text NOT NULL,
  item_id uuid REFERENCES public.items(id) ON DELETE RESTRICT,
  lot_id uuid REFERENCES public.lots(id) ON DELETE RESTRICT,
  item_code_snapshot text,
  lot_number_snapshot text,
  unresolved_description text,
  expected_cartons integer NOT NULL CHECK (expected_cartons >= 0),
  expected_quantity integer NOT NULL CHECK (expected_quantity >= 0),
  observed_cartons integer NOT NULL CHECK (observed_cartons >= 0),
  observed_quantity integer NOT NULL CHECK (observed_quantity >= 0),
  condition text NOT NULL CHECK (condition IN ('missing','extra','damaged','good')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','pending_physical_resolution','resolved')),
  resolution_code text CHECK (resolution_code IN ('supervisor_recount_match','replacement_manifest_verified','controlled_inspection_disposition')),
  resolution_reason text,
  replacement_manifest_id uuid REFERENCES public.outbound_pallet_manifests(id) ON DELETE RESTRICT,
  opened_by uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  opened_at timestamptz NOT NULL DEFAULT now(),
  resolved_by uuid REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  resolved_at timestamptz,
  CONSTRAINT outbound_discrepancy_identity_present CHECK (
    (item_id IS NOT NULL AND lot_id IS NOT NULL AND item_code_snapshot IS NOT NULL AND lot_number_snapshot IS NOT NULL)
    OR (item_id IS NULL AND lot_id IS NULL AND unresolved_description IS NOT NULL AND btrim(unresolved_description) <> '')
  ),
  CONSTRAINT outbound_discrepancy_resolution_shape CHECK (
    (status <> 'resolved' AND resolution_code IS NULL AND resolved_by IS NULL AND resolved_at IS NULL)
    OR (status = 'resolved' AND resolution_code IS NOT NULL AND resolution_reason IS NOT NULL
        AND btrim(resolution_reason) <> '' AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL)
  )
);
CREATE UNIQUE INDEX outbound_discrepancy_one_open_identity
  ON public.outbound_discrepancy_cases (manifest_id, case_key)
  WHERE status <> 'resolved';
CREATE INDEX outbound_discrepancy_pick_list_status_idx
  ON public.outbound_discrepancy_cases (pick_list_id, status, opened_at);

CREATE TABLE public.outbound_discrepancy_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES public.outbound_discrepancy_cases(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN ('opened','recounted','resolution_started','replacement_manifest_verified','resolved')),
  previous_state jsonb,
  current_state jsonb NOT NULL,
  reason text,
  actor_user_id uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX outbound_discrepancy_events_timeline_idx
  ON public.outbound_discrepancy_events (case_id, created_at, id);

CREATE OR REPLACE FUNCTION public.guard_outbound_discrepancy_case()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'outbound discrepancy cases are retained for audit' USING ERRCODE = 'read_only_sql_transaction';
  END IF;
  IF (NEW.id, NEW.pick_list_id, NEW.manifest_id, NEW.pallet_id, NEW.case_key,
      NEW.item_id, NEW.lot_id, NEW.item_code_snapshot, NEW.lot_number_snapshot,
      NEW.unresolved_description, NEW.expected_cartons, NEW.expected_quantity,
      NEW.opened_by, NEW.opened_at)
     IS DISTINCT FROM
     (OLD.id, OLD.pick_list_id, OLD.manifest_id, OLD.pallet_id, OLD.case_key,
      OLD.item_id, OLD.lot_id, OLD.item_code_snapshot, OLD.lot_number_snapshot,
      OLD.unresolved_description, OLD.expected_cartons, OLD.expected_quantity,
      OLD.opened_by, OLD.opened_at) THEN
    RAISE EXCEPTION 'outbound discrepancy identity is immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'resolved' OR NEW.status NOT IN ('open','pending_physical_resolution','resolved') THEN
    RAISE EXCEPTION 'resolved outbound discrepancies are immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status = 'resolved' AND (
      NEW.resolved_by IS DISTINCT FROM auth.uid()
      OR NEW.resolved_at IS NULL
      OR NEW.resolution_reason IS NULL OR btrim(NEW.resolution_reason) = ''
      OR NOT rbac_internal.has_permission('inspection','resolve','global')) THEN
    RAISE EXCEPTION 'inspection.resolve and a reason are required to close an outbound discrepancy'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_outbound_discrepancy_case() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER outbound_discrepancy_case_guard
  BEFORE UPDATE OR DELETE ON public.outbound_discrepancy_cases
  FOR EACH ROW EXECUTE FUNCTION public.guard_outbound_discrepancy_case();

CREATE OR REPLACE FUNCTION public.guard_outbound_discrepancy_event()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'outbound discrepancy events are append-only' USING ERRCODE = 'read_only_sql_transaction';
  END IF;
  IF NEW.actor_user_id IS DISTINCT FROM auth.uid()
     OR NOT rbac_internal.has_permission('dispatch','execute','global') THEN
    RAISE EXCEPTION 'dispatch.execute and current actor are required for discrepancy events'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_outbound_discrepancy_event() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER outbound_discrepancy_event_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.outbound_discrepancy_events
  FOR EACH ROW EXECUTE FUNCTION public.guard_outbound_discrepancy_event();

ALTER TABLE public.outbound_discrepancy_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_discrepancy_cases FORCE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_discrepancy_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_discrepancy_events FORCE ROW LEVEL SECURITY;
CREATE POLICY outbound_discrepancy_cases_read ON public.outbound_discrepancy_cases
  FOR SELECT TO authenticated USING (
    rbac_internal.has_permission('dispatch','read','global') OR rbac_internal.has_permission('pick_list','read','global'));
CREATE POLICY outbound_discrepancy_cases_insert ON public.outbound_discrepancy_cases
  FOR INSERT TO authenticated WITH CHECK (
    opened_by = auth.uid() AND rbac_internal.has_permission('dispatch','execute','global'));
CREATE POLICY outbound_discrepancy_cases_update ON public.outbound_discrepancy_cases
  FOR UPDATE TO authenticated USING (rbac_internal.has_permission('dispatch','execute','global'))
  WITH CHECK (rbac_internal.has_permission('dispatch','execute','global'));
CREATE POLICY outbound_discrepancy_events_read ON public.outbound_discrepancy_events
  FOR SELECT TO authenticated USING (
    rbac_internal.has_permission('dispatch','read','global') OR rbac_internal.has_permission('pick_list','read','global'));
CREATE POLICY outbound_discrepancy_events_insert ON public.outbound_discrepancy_events
  FOR INSERT TO authenticated WITH CHECK (
    actor_user_id = auth.uid() AND rbac_internal.has_permission('dispatch','execute','global'));
REVOKE ALL ON public.outbound_discrepancy_cases, public.outbound_discrepancy_events FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.outbound_discrepancy_cases TO authenticated;
GRANT SELECT, INSERT ON public.outbound_discrepancy_events TO authenticated;

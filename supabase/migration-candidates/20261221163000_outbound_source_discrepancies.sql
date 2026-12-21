BEGIN;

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
  approved_by_user_id uuid REFERENCES public.user_profiles(id),
  approved_at timestamptz,
  approval_request_id uuid REFERENCES public.approval_requests(id) ON DELETE RESTRICT,
  decision_reason text,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((observed_cartons IS NULL) = (observed_quantity IS NULL)),
  CHECK (observed_quantity IS NULL OR observed_quantity = observed_cartons * spq_snapshot),
  CHECK (expected_quantity = expected_cartons * spq_snapshot),
  CHECK (approved_by_user_id IS NULL OR approved_by_user_id <> recount_by_user_id)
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

ALTER TABLE public.outbound_pallet_discrepancies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_pallet_discrepancies FORCE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_pallet_discrepancy_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_pallet_discrepancy_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.outbound_pallet_discrepancies, public.outbound_pallet_discrepancy_events FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.outbound_pallet_discrepancies TO authenticated;
GRANT SELECT, INSERT ON public.outbound_pallet_discrepancy_events TO authenticated;

CREATE POLICY outbound_pallet_discrepancies_read ON public.outbound_pallet_discrepancies
  FOR SELECT TO authenticated USING (
    rbac_internal.has_permission('pick_list','read','global') OR rbac_internal.has_permission('dispatch','read','global')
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
    rbac_internal.has_permission('pick_list','read','global') OR rbac_internal.has_permission('dispatch','read','global')
  );
CREATE POLICY outbound_pallet_discrepancy_events_insert ON public.outbound_pallet_discrepancy_events
  FOR INSERT TO authenticated WITH CHECK (
    actor_user_id = auth.uid() AND (rbac_internal.has_permission('dispatch','execute','global') OR rbac_internal.has_permission('pick_recovery','approve','global'))
  );

CREATE OR REPLACE FUNCTION public.guard_outbound_pallet_discrepancy()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE v_source public.outbound_pallet_manifest_sources%ROWTYPE;
DECLARE v_line public.outbound_pallet_manifest_lines%ROWTYPE;
DECLARE v_allocation public.pallet_pick_allocations%ROWTYPE;
DECLARE v_content public.pallet_contents%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'outbound discrepancy history is retained'; END IF;
  IF TG_OP = 'INSERT' AND (
    NEW.status <> 'open' OR NEW.approved_by_user_id IS NOT NULL OR NEW.approved_at IS NOT NULL OR
    NEW.approval_request_id IS NOT NULL OR NEW.decision_reason IS NOT NULL OR
    NEW.recount_by_user_id IS NOT NULL OR NEW.recounted_at IS NOT NULL OR NEW.recount_reason IS NOT NULL OR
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
  IF v_source.id IS NULL OR v_line.id IS NULL OR v_allocation.id IS NULL OR
     v_source.manifest_line_id <> v_line.id OR v_source.pallet_pick_allocation_id <> v_allocation.id OR
     v_allocation.source_pallet_id <> NEW.source_pallet_id OR v_allocation.pallet_content_id <> NEW.pallet_content_id OR
     v_allocation.source_location_id <> NEW.source_location_id OR
     v_content.updated_at <> NEW.source_content_updated_at OR v_allocation.updated_at <> NEW.source_allocation_updated_at OR
     NEW.expected_cartons <> v_source.cartons OR NEW.expected_quantity <> v_source.quantity THEN
    RAISE EXCEPTION 'outbound discrepancy source provenance mismatch';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.status = OLD.status AND NEW.status <> 'recounted' THEN RAISE EXCEPTION 'outbound discrepancy updates must advance one guarded transition'; END IF;
    IF NEW.status = 'recounted' AND (
      NEW.opened_by_user_id IS DISTINCT FROM OLD.opened_by_user_id OR NEW.opened_at IS DISTINCT FROM OLD.opened_at OR
      NEW.approved_by_user_id IS DISTINCT FROM OLD.approved_by_user_id OR NEW.approved_at IS DISTINCT FROM OLD.approved_at OR
      NEW.approval_request_id IS DISTINCT FROM OLD.approval_request_id OR NEW.decision_reason IS DISTINCT FROM OLD.decision_reason OR
      NEW.recount_by_user_id = OLD.recount_by_user_id OR NEW.recounted_at IS NULL OR NEW.recount_reason IS NULL OR
      NEW.observed_cartons IS NULL OR NEW.observed_quantity IS NULL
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
    IF NEW.status = 'resolved' THEN RAISE EXCEPTION 'outbound discrepancy requires atomic resolver'; END IF;
    IF NEW.status = 'recounted' AND (OLD.status NOT IN ('open','recounted') OR NEW.recount_by_user_id <> auth.uid() OR NEW.recount_reason IS NULL OR length(btrim(NEW.recount_reason)) = 0 OR NEW.observed_cartons IS NULL OR NEW.observed_quantity IS NULL OR NEW.version <> OLD.version + 1 OR NOT rbac_internal.has_permission('dispatch','execute','global')) THEN
      RAISE EXCEPTION 'outbound discrepancy recount requires accountable evidence';
    END IF;
    IF NOT ((OLD.status IN ('open','recounted') AND NEW.status = 'recounted') OR (OLD.status = 'recounted' AND NEW.status IN ('approved','rejected'))) THEN RAISE EXCEPTION 'invalid outbound discrepancy transition'; END IF;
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
  IF TG_OP = 'INSERT' THEN
    v_type := 'opened'; v_reason := 'Outbound pallet discrepancy opened'; v_actor := NEW.opened_by_user_id;
  ELSIF NEW.status = 'recounted' THEN
    v_type := 'recounted'; v_reason := NEW.recount_reason; v_actor := NEW.recount_by_user_id;
  ELSIF NEW.status = 'approved' THEN
    v_type := 'approved'; v_reason := NEW.decision_reason; v_actor := NEW.approved_by_user_id;
  ELSIF NEW.status = 'rejected' THEN
    v_type := 'rejected'; v_reason := NEW.decision_reason; v_actor := NEW.approved_by_user_id;
  ELSE
    RAISE EXCEPTION 'invalid discrepancy event transition';
  END IF;
  INSERT INTO public.outbound_pallet_discrepancy_events(discrepancy_id,event_type,previous_state,current_state,reason,actor_user_id,request_id)
  VALUES(NEW.id,v_type,CASE WHEN TG_OP='INSERT' THEN NULL ELSE to_jsonb(OLD) END,to_jsonb(NEW),v_reason,v_actor,
    CASE WHEN TG_OP='INSERT' THEN NEW.operation_request_id ELSE gen_random_uuid() END);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.append_outbound_pallet_discrepancy_event() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER outbound_pallet_discrepancy_event_append
  AFTER INSERT OR UPDATE ON public.outbound_pallet_discrepancies
  FOR EACH ROW EXECUTE FUNCTION public.append_outbound_pallet_discrepancy_event();

COMMIT;

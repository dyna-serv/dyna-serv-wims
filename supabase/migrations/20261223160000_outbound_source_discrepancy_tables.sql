-- Persist source-specific outbound discrepancy cases referenced by the
-- canonical dispatch page and recovery actions.
BEGIN;

CREATE TABLE IF NOT EXISTS public.outbound_pallet_discrepancies (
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
  observed_cartons integer,
  observed_quantity integer,
  good_cartons integer,
  picked_cartons integer,
  damaged_cartons integer,
  missing_cartons integer,
  inspection_case_id uuid,
  alternate_allocation_id uuid REFERENCES public.pallet_pick_allocations(id) ON DELETE RESTRICT,
  replacement_manifest_id uuid REFERENCES public.outbound_pallet_manifests(id) ON DELETE RESTRICT,
  physical_disposition_request_id uuid,
  physical_disposition_applied_at timestamptz,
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
  approval_request_id uuid,
  decision_reason text,
  resolution_request_id uuid UNIQUE,
  resolved_by_user_id uuid REFERENCES public.user_profiles(id),
  resolved_at timestamptz,
  resolution_reason text,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT outbound_discrepancy_observed_pair CHECK (
    (observed_cartons IS NULL AND observed_quantity IS NULL)
    OR (observed_cartons >= 0 AND observed_quantity >= 0)
  ),
  CONSTRAINT outbound_discrepancy_carton_conservation CHECK (
    (good_cartons IS NULL AND picked_cartons IS NULL AND damaged_cartons IS NULL AND missing_cartons IS NULL)
    OR (good_cartons >= 0 AND picked_cartons >= 0 AND damaged_cartons >= 0 AND missing_cartons >= 0
        AND picked_cartons <= good_cartons
        AND good_cartons + damaged_cartons + missing_cartons = expected_cartons)
  ),
  CONSTRAINT outbound_discrepancy_independent_approval CHECK (
    approved_by_user_id IS NULL OR approved_by_user_id <> recount_by_user_id
  )
);

CREATE INDEX IF NOT EXISTS outbound_discrepancy_source_idx
  ON public.outbound_pallet_discrepancies (allocation_id, status);

CREATE TABLE IF NOT EXISTS public.outbound_pallet_discrepancy_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  discrepancy_id uuid NOT NULL REFERENCES public.outbound_pallet_discrepancies(id) ON DELETE RESTRICT,
  event_type text NOT NULL,
  previous_state jsonb,
  current_state jsonb NOT NULL,
  reason text NOT NULL,
  actor_user_id uuid NOT NULL REFERENCES public.user_profiles(id),
  request_id uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS outbound_discrepancy_events_timeline_idx
  ON public.outbound_pallet_discrepancy_events (discrepancy_id, created_at);

ALTER TABLE public.outbound_pallet_discrepancies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_pallet_discrepancies FORCE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_pallet_discrepancy_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_pallet_discrepancy_events FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS outbound_discrepancies_read ON public.outbound_pallet_discrepancies;
CREATE POLICY outbound_discrepancies_read ON public.outbound_pallet_discrepancies
  FOR SELECT TO authenticated USING (
    rbac_internal.has_permission('pick_list','read','global')
    OR rbac_internal.has_permission('dispatch','read','global')
  );
DROP POLICY IF EXISTS outbound_discrepancies_insert ON public.outbound_pallet_discrepancies;
CREATE POLICY outbound_discrepancies_insert ON public.outbound_pallet_discrepancies
  FOR INSERT TO authenticated WITH CHECK (
    opened_by_user_id = auth.uid()
    AND rbac_internal.has_permission('dispatch','execute','global')
  );
DROP POLICY IF EXISTS outbound_discrepancies_update ON public.outbound_pallet_discrepancies;
CREATE POLICY outbound_discrepancies_update ON public.outbound_pallet_discrepancies
  FOR UPDATE TO authenticated USING (rbac_internal.has_permission('dispatch','execute','global'))
  WITH CHECK (rbac_internal.has_permission('dispatch','execute','global'));

DROP POLICY IF EXISTS outbound_discrepancy_events_read ON public.outbound_pallet_discrepancy_events;
CREATE POLICY outbound_discrepancy_events_read ON public.outbound_pallet_discrepancy_events
  FOR SELECT TO authenticated USING (
    rbac_internal.has_permission('dispatch','read','global')
    OR rbac_internal.has_permission('pick_list','read','global')
  );
DROP POLICY IF EXISTS outbound_discrepancy_events_insert ON public.outbound_pallet_discrepancy_events;
CREATE POLICY outbound_discrepancy_events_insert ON public.outbound_pallet_discrepancy_events
  FOR INSERT TO authenticated WITH CHECK (
    actor_user_id = auth.uid()
    AND rbac_internal.has_permission('dispatch','execute','global')
  );

REVOKE ALL ON public.outbound_pallet_discrepancies, public.outbound_pallet_discrepancy_events FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.outbound_pallet_discrepancies TO authenticated;
GRANT SELECT, INSERT ON public.outbound_pallet_discrepancy_events TO authenticated;

COMMIT;

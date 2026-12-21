BEGIN;

ALTER TABLE public.outbound_pallet_discrepancies
  ADD COLUMN good_cartons integer,
  ADD COLUMN picked_cartons integer,
  ADD COLUMN damaged_cartons integer,
  ADD COLUMN missing_cartons integer,
  ADD COLUMN inspection_case_id uuid REFERENCES public.inspection_cases(id) ON DELETE RESTRICT,
  ADD COLUMN alternate_allocation_id uuid REFERENCES public.pallet_pick_allocations(id) ON DELETE RESTRICT,
  ADD COLUMN replacement_manifest_id uuid REFERENCES public.outbound_pallet_manifests(id) ON DELETE RESTRICT,
  ADD CONSTRAINT outbound_discrepancy_carton_conservation CHECK (
    (good_cartons IS NULL AND picked_cartons IS NULL AND damaged_cartons IS NULL AND missing_cartons IS NULL)
    OR (good_cartons >= 0 AND picked_cartons >= 0 AND damaged_cartons >= 0 AND missing_cartons >= 0
        AND picked_cartons <= good_cartons AND good_cartons + damaged_cartons + missing_cartons = expected_cartons)
  );

-- Bind the approved recount snapshot to immutable row evidence. RLS grants
-- dispatch executors an update path for lifecycle commands, so the trigger
-- prevents changing count evidence after it has been submitted for review.
CREATE OR REPLACE FUNCTION public.guard_outbound_source_carton_evidence()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_snapshot jsonb;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.good_cartons IS NOT NULL OR NEW.picked_cartons IS NOT NULL
       OR NEW.damaged_cartons IS NOT NULL OR NEW.missing_cartons IS NOT NULL THEN
      RAISE EXCEPTION 'source carton evidence must be submitted through recount';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.status = 'open' AND NEW.status = 'recounted' THEN
    IF NEW.good_cartons IS NULL OR NEW.picked_cartons IS NULL
       OR NEW.damaged_cartons IS NULL OR NEW.missing_cartons IS NULL
       OR NEW.observed_cartons IS DISTINCT FROM NEW.good_cartons
       OR NEW.observed_quantity IS DISTINCT FROM NEW.good_cartons * NEW.spq_snapshot THEN
      RAISE EXCEPTION 'recount must contain complete conserved carton evidence';
    END IF;
    SELECT ar.target_snapshot INTO v_snapshot
      FROM public.approval_requests ar
     WHERE ar.id = NEW.approval_request_id
       AND ar.target_resource_type = 'outbound_pallet_discrepancies'
       AND ar.target_resource_id = NEW.id
       AND ar.approval_type = 'outbound_source_discrepancy';
    IF v_snapshot IS NULL
       OR (v_snapshot->>'good_cartons')::integer IS DISTINCT FROM NEW.good_cartons
       OR (v_snapshot->>'picked_cartons')::integer IS DISTINCT FROM NEW.picked_cartons
       OR (v_snapshot->>'damaged_cartons')::integer IS DISTINCT FROM NEW.damaged_cartons
       OR (v_snapshot->>'missing_cartons')::integer IS DISTINCT FROM NEW.missing_cartons
       OR (v_snapshot->>'expected_cartons')::integer IS DISTINCT FROM NEW.expected_cartons
       OR (v_snapshot->>'spq_snapshot')::integer IS DISTINCT FROM NEW.spq_snapshot THEN
      RAISE EXCEPTION 'approval snapshot does not match exact source carton evidence';
    END IF;
  ELSIF NEW.good_cartons IS DISTINCT FROM OLD.good_cartons
     OR NEW.picked_cartons IS DISTINCT FROM OLD.picked_cartons
     OR NEW.damaged_cartons IS DISTINCT FROM OLD.damaged_cartons
     OR NEW.missing_cartons IS DISTINCT FROM OLD.missing_cartons THEN
    RAISE EXCEPTION 'source carton evidence is immutable after recount';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_outbound_source_carton_evidence() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER outbound_source_carton_evidence_guard
  BEFORE INSERT OR UPDATE ON public.outbound_pallet_discrepancies
  FOR EACH ROW EXECUTE FUNCTION public.guard_outbound_source_carton_evidence();

-- Reserve an immutable movement reference for a later approved physical
-- damage hold. The command resolver must be the only writer of this movement
-- kind and must bind it to the exact discrepancy and Inspection case.
ALTER TABLE public.pallet_allocation_movements
  ADD COLUMN outbound_discrepancy_id uuid
    REFERENCES public.outbound_pallet_discrepancies(id) ON DELETE RESTRICT;
ALTER TABLE public.pallet_allocation_movements
  DROP CONSTRAINT IF EXISTS pallet_allocation_movements_movement_type_check,
  DROP CONSTRAINT IF EXISTS pallet_allocation_movement_destination_check;
ALTER TABLE public.pallet_allocation_movements
  ADD CONSTRAINT pallet_allocation_movements_movement_type_check
    CHECK (movement_type IN ('dispatch','inspection_hold','source_reconciliation','outbound_discrepancy_hold')),
  ADD CONSTRAINT pallet_allocation_movement_destination_check CHECK (
    (movement_type = 'dispatch' AND destination_pallet_id IS NULL AND destination_location_id IS NULL
      AND inspection_case_id IS NULL AND cycle_count_session_id IS NULL AND outbound_discrepancy_id IS NULL)
    OR (movement_type = 'inspection_hold' AND destination_pallet_id IS NOT NULL AND destination_location_id IS NOT NULL
      AND inspection_case_id IS NOT NULL AND cycle_count_session_id IS NULL AND outbound_discrepancy_id IS NULL)
    OR (movement_type = 'source_reconciliation' AND destination_pallet_id IS NULL AND destination_location_id IS NULL
      AND inspection_case_id IS NULL AND cycle_count_session_id IS NOT NULL AND outbound_discrepancy_id IS NULL)
    OR (movement_type = 'outbound_discrepancy_hold' AND destination_pallet_id IS NOT NULL AND destination_location_id IS NOT NULL
      AND inspection_case_id IS NOT NULL AND cycle_count_session_id IS NULL AND outbound_discrepancy_id IS NOT NULL)
  );
CREATE UNIQUE INDEX pallet_allocation_movements_outbound_discrepancy_unique
  ON public.pallet_allocation_movements(outbound_discrepancy_id)
  WHERE outbound_discrepancy_id IS NOT NULL;

COMMIT;

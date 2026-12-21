\set ON_ERROR_STOP on
DROP TABLE IF EXISTS public.outbound_pallet_discrepancies CASCADE;
DROP TABLE IF EXISTS public.approval_requests CASCADE;
DROP TABLE IF EXISTS public.pallet_allocation_movements CASCADE;
DROP TABLE IF EXISTS public.outbound_pallet_manifests CASCADE;
DROP TABLE IF EXISTS public.pallet_pick_allocations CASCADE;
DROP TABLE IF EXISTS public.inspection_cases CASCADE;
CREATE TABLE public.inspection_cases (id uuid PRIMARY KEY);
CREATE TABLE public.pallet_pick_allocations (id uuid PRIMARY KEY);
CREATE TABLE public.outbound_pallet_manifests (id uuid PRIMARY KEY);
CREATE TABLE public.approval_requests (
  id uuid PRIMARY KEY,
  approval_type text NOT NULL,
  target_resource_type text NOT NULL,
  target_resource_id uuid NOT NULL,
  target_snapshot jsonb NOT NULL
);
CREATE TABLE public.pallet_allocation_movements (
  id uuid PRIMARY KEY,
  movement_type text NOT NULL,
  destination_pallet_id uuid,
  destination_location_id uuid,
  inspection_case_id uuid,
  cycle_count_session_id uuid,
  CONSTRAINT pallet_allocation_movements_movement_type_check
    CHECK (movement_type IN ('dispatch','inspection_hold','source_reconciliation')),
  CONSTRAINT pallet_allocation_movement_destination_check CHECK (
    (movement_type='dispatch' AND destination_pallet_id IS NULL AND destination_location_id IS NULL AND inspection_case_id IS NULL AND cycle_count_session_id IS NULL)
    OR (movement_type='inspection_hold' AND destination_pallet_id IS NOT NULL AND destination_location_id IS NOT NULL AND inspection_case_id IS NOT NULL AND cycle_count_session_id IS NULL)
    OR (movement_type='source_reconciliation' AND destination_pallet_id IS NULL AND destination_location_id IS NULL AND inspection_case_id IS NULL AND cycle_count_session_id IS NOT NULL)
  )
);
CREATE TABLE public.outbound_pallet_discrepancies (
  id uuid PRIMARY KEY,
  expected_cartons integer NOT NULL,
  spq_snapshot integer NOT NULL DEFAULT 24,
  status text NOT NULL DEFAULT 'open',
  observed_cartons integer,
  observed_quantity integer,
  approval_request_id uuid
);
\i /tmp/20261221180000_outbound_source_carton_reconciliation.sql

INSERT INTO public.outbound_pallet_discrepancies(id, expected_cartons)
VALUES ('11111111-1111-4111-8111-111111111111', 12);
INSERT INTO public.approval_requests(id, approval_type, target_resource_type, target_resource_id, target_snapshot)
VALUES ('22222222-2222-4222-8222-222222222222', 'outbound_source_discrepancy', 'outbound_pallet_discrepancies',
  '11111111-1111-4111-8111-111111111111',
  '{"good_cartons":9,"picked_cartons":5,"damaged_cartons":1,"missing_cartons":2,"expected_cartons":12,"spq_snapshot":24}');
UPDATE public.outbound_pallet_discrepancies
SET status = 'recounted', approval_request_id = '22222222-2222-4222-8222-222222222222',
    observed_cartons = 9, observed_quantity = 216,
    good_cartons = 9, picked_cartons = 5, damaged_cartons = 1, missing_cartons = 2
WHERE id = '11111111-1111-4111-8111-111111111111';

DO $$ DECLARE v_blocked boolean := false; BEGIN
  BEGIN
    UPDATE public.outbound_pallet_discrepancies
    SET good_cartons = 8, picked_cartons = 9, damaged_cartons = 1, missing_cartons = 2
    WHERE id = '11111111-1111-4111-8111-111111111111';
  EXCEPTION WHEN raise_exception THEN v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'immutable recount evidence unexpectedly changed'; END IF;
END $$;

INSERT INTO public.pallet_allocation_movements(id, movement_type, destination_pallet_id, destination_location_id, inspection_case_id, outbound_discrepancy_id)
VALUES ('33333333-3333-4333-8333-333333333333', 'outbound_discrepancy_hold',
  '44444444-4444-4444-8444-444444444444', '55555555-5555-4555-8555-555555555555',
  '66666666-6666-4666-8666-666666666666', '11111111-1111-4111-8111-111111111111');

SET session_replication_role = replica;
DO $$ BEGIN
  BEGIN
    UPDATE public.outbound_pallet_discrepancies
    SET good_cartons = 8, picked_cartons = 9, damaged_cartons = 1, missing_cartons = 2
    WHERE id = '11111111-1111-4111-8111-111111111111';
    RAISE EXCEPTION 'DB conservation constraint unexpectedly accepted invalid counts';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;
RESET session_replication_role;

SELECT 'PASS: valid carton conservation accepted; invalid conservation and picked > good rejected' AS result;

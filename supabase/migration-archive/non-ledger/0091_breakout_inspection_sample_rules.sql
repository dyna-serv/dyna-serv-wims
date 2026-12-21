-- Carton breakout for an inspection sample needs an open case on the carton's
-- lot, and the performer must be able to read the carton.
--
-- Requirements: specs/23-carton-level-traceability/amendment-inspection-sampling-and-holds.md
--   R-IN-3 (sampling from stored stock is a breakout event) and
--   R-IN-5 (the sampled quantity is quarantined under the case), I1 (one case
--   per lot segment for stored stock).
-- Builds on 0081 (carton_breakout_events, carton_breakout_events_insert_guard)
-- and 0087 (cartons.breakout in the INSERT policy).
--
-- For reason 'inspection_sample' only:
-- 1. carton_breakout_events_0_sample_read_guard (SECURITY INVOKER, fires
--    first because trigger names sort before ..._a_insert_guard): the caller
--    must be able to SELECT the unit under its own inventory_units RLS
--    (0034: inventory.read, pick_list.execute or dispatch.execute).
-- 2. carton_breakout_events_insert_guard (SECURITY DEFINER, replaced): the
--    unit must exist, carton_id / pallet_ref / from_location_id must match it,
--    and an inspection case with status 'open' must exist on the unit's lot.
-- Every inspection_sample rejection in either trigger uses one message and
-- one SQLSTATE, so a caller cannot tell a missing unit from a hidden unit, a
-- mismatch, or a lot without an open case.
-- Other reasons keep the 0081 checks and messages unchanged.

BEGIN;

CREATE OR REPLACE FUNCTION public.carton_breakout_events_sample_read_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  visible boolean;
BEGIN
  IF NEW.reason IS DISTINCT FROM 'inspection_sample' THEN
    RETURN NEW;
  END IF;
  BEGIN
    PERFORM 1 FROM public.inventory_units iu WHERE iu.id = NEW.inventory_unit_id;
    visible := FOUND;
  EXCEPTION WHEN insufficient_privilege THEN
    visible := false;
  END;
  IF NOT visible THEN
    RAISE EXCEPTION 'inspection sample breakout rejected for this carton (violates the inspection sample rule)'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS carton_breakout_events_0_sample_read_guard ON public.carton_breakout_events;
--> statement-breakpoint
CREATE TRIGGER carton_breakout_events_0_sample_read_guard
  BEFORE INSERT ON public.carton_breakout_events
  FOR EACH ROW EXECUTE FUNCTION public.carton_breakout_events_sample_read_guard();
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.carton_breakout_events_insert_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  u record;
BEGIN
  SELECT iu.carton_id, iu.pallet_ref, iu.location_id, iu.lot_id INTO u
  FROM public.inventory_units iu WHERE iu.id = NEW.inventory_unit_id;

  IF NEW.reason = 'inspection_sample' THEN
    IF NOT FOUND
       OR NEW.carton_id IS DISTINCT FROM u.carton_id
       OR NEW.pallet_ref IS DISTINCT FROM u.pallet_ref
       OR NEW.from_location_id IS DISTINCT FROM u.location_id
       OR NOT EXISTS (
         SELECT 1 FROM public.inspection_cases ic
         WHERE ic.lot_id = u.lot_id AND ic.status = 'open'
       ) THEN
      RAISE EXCEPTION 'inspection sample breakout rejected for this carton (violates the inspection sample rule)'
        USING ERRCODE = 'check_violation';
    END IF;
    NEW.created_at := now();
    RETURN NEW;
  END IF;

  -- Other reasons: unchanged from 0081.
  IF NOT FOUND THEN
    RAISE EXCEPTION 'carton_breakout_events.inventory_unit_id violates foreign key: unit not found'
      USING ERRCODE = 'foreign_key_violation';
  END IF;
  IF NEW.carton_id IS DISTINCT FROM u.carton_id
     OR NEW.pallet_ref IS DISTINCT FROM u.pallet_ref
     OR NEW.from_location_id IS DISTINCT FROM u.location_id THEN
    RAISE EXCEPTION 'carton_id, pallet_ref and from_location_id must match the unit (violates the breakout event rule)'
      USING ERRCODE = 'check_violation';
  END IF;
  NEW.created_at := now();
  RETURN NEW;
END;
$$;
--> statement-breakpoint

DO $$
DECLARE
  fn text;
  r text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'public.carton_breakout_events_sample_read_guard()',
    'public.carton_breakout_events_insert_guard()'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', fn, r);
      END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') THEN
      EXECUTE format('ALTER FUNCTION %s OWNER TO postgres', fn);
    END IF;
  END LOOP;
END $$;
--> statement-breakpoint

-- Deploy-time assertion (0081 pattern) for the definer guard.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_roles r ON r.oid = p.proowner
    WHERE p.oid = 'public.carton_breakout_events_insert_guard()'::regprocedure
      AND (r.rolsuper OR r.rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'public.carton_breakout_events_insert_guard() must be owned by a superuser or BYPASSRLS role';
  END IF;
END $$;

COMMIT;

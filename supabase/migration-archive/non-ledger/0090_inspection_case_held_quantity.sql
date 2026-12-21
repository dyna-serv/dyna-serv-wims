-- Inspection case: quantity held (base units) and carton count held.
--
-- Requirement: specs/23-carton-level-traceability/amendment-inspection-sampling-and-holds.md
--   R-IN-2 ("An inspection case SHALL record ... the quantity held") and §4 Q4
--   (quantity held in base units and cartons, fixed when the case opens).
-- Decision: specs/00-steering/revision-log.md 2026-12-11 "Phase 1 merge",
--   "Inspection quantity held: add the columns now and require them later".
--
-- inspection_cases gains held_quantity (base units, same unit as
-- receiving_lot_groups.quantity) and held_carton_count. Both are nullable:
-- legacy cases and cases opened by code that does not set them yet keep NULL.
-- A later migration makes them required once the receiving and transfer code
-- sets them.
--
-- Rules (every role, including BYPASSRLS):
--   - each is NULL or positive (CHECK);
--   - both or neither (CHECK);
--   - for a case with a lot group, not more than the group's quantity and
--     carton count (guard);
--   - fixed once set: NULL -> value is allowed once; a set value cannot be
--     changed or cleared (guard).
-- Not here: outcome quantities (inspection_dispositions.quantity_affected)
-- not exceeding the held quantity (2026-12-10 decision). With held_quantity
-- still optional that cap cannot apply to every case; it belongs with the
-- later migration that makes the held columns required.

BEGIN;

ALTER TABLE public.inspection_cases
  ADD COLUMN IF NOT EXISTS held_quantity integer,
  ADD COLUMN IF NOT EXISTS held_carton_count integer;
--> statement-breakpoint

ALTER TABLE public.inspection_cases DROP CONSTRAINT IF EXISTS inspection_cases_held_quantity_positive;
--> statement-breakpoint
ALTER TABLE public.inspection_cases ADD CONSTRAINT inspection_cases_held_quantity_positive
  CHECK (held_quantity IS NULL OR held_quantity > 0);
--> statement-breakpoint
ALTER TABLE public.inspection_cases DROP CONSTRAINT IF EXISTS inspection_cases_held_carton_count_positive;
--> statement-breakpoint
ALTER TABLE public.inspection_cases ADD CONSTRAINT inspection_cases_held_carton_count_positive
  CHECK (held_carton_count IS NULL OR held_carton_count > 0);
--> statement-breakpoint
ALTER TABLE public.inspection_cases DROP CONSTRAINT IF EXISTS inspection_cases_held_both_or_neither;
--> statement-breakpoint
ALTER TABLE public.inspection_cases ADD CONSTRAINT inspection_cases_held_both_or_neither
  CHECK ((held_quantity IS NULL) = (held_carton_count IS NULL));
--> statement-breakpoint

COMMENT ON COLUMN public.inspection_cases.held_quantity IS
  'Quantity held by the case, in base units (R-IN-2). Fixed once set. NULL for legacy cases; required by a later migration.';
--> statement-breakpoint
COMMENT ON COLUMN public.inspection_cases.held_carton_count IS
  'Cartons held by the case (R-IN-2). Set together with held_quantity; fixed once set.';
--> statement-breakpoint

-- SECURITY DEFINER: the caller (inspection.perform) need not be able to read
-- receiving_lot_groups. A group the owner cannot see is rejected (fails closed).
CREATE OR REPLACE FUNCTION public.inspection_cases_held_quantity_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  grp record;
BEGIN
  IF TG_OP = 'UPDATE'
     AND ((OLD.held_quantity IS NOT NULL AND NEW.held_quantity IS DISTINCT FROM OLD.held_quantity)
          OR (OLD.held_carton_count IS NOT NULL AND NEW.held_carton_count IS DISTINCT FROM OLD.held_carton_count)) THEN
    RAISE EXCEPTION 'held quantity and held carton count are fixed once set (violates the held quantity rule)'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.lot_group_id IS NULL OR (NEW.held_quantity IS NULL AND NEW.held_carton_count IS NULL) THEN
    RETURN NEW;
  END IF;

  SELECT g.quantity, g.carton_count INTO grp
  FROM public.receiving_lot_groups g WHERE g.id = NEW.lot_group_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'inspection_cases.lot_group_id violates foreign key: lot group not found'
      USING ERRCODE = 'foreign_key_violation';
  END IF;
  IF NEW.held_quantity > grp.quantity OR NEW.held_carton_count > grp.carton_count THEN
    RAISE EXCEPTION 'held quantity or carton count exceeds the lot group (violates the held quantity rule)'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS inspection_cases_held_quantity_guard ON public.inspection_cases;
--> statement-breakpoint
CREATE TRIGGER inspection_cases_held_quantity_guard
  BEFORE INSERT OR UPDATE OF held_quantity, held_carton_count, lot_group_id ON public.inspection_cases
  FOR EACH ROW EXECUTE FUNCTION public.inspection_cases_held_quantity_guard();
--> statement-breakpoint

DO $$
DECLARE
  r text;
BEGIN
  REVOKE ALL ON FUNCTION public.inspection_cases_held_quantity_guard() FROM PUBLIC;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.inspection_cases_held_quantity_guard() FROM %I', r);
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') THEN
    ALTER FUNCTION public.inspection_cases_held_quantity_guard() OWNER TO postgres;
  END IF;
END $$;
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_roles r ON r.oid = p.proowner
    WHERE p.oid = 'public.inspection_cases_held_quantity_guard()'::regprocedure
      AND (r.rolsuper OR r.rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'public.inspection_cases_held_quantity_guard() must be owned by a superuser or BYPASSRLS role';
  END IF;
END $$;

COMMIT;

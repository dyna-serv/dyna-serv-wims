-- specs/23-carton-level-traceability/amendment-inspection-sampling-and-holds.md
--   I1     one inspection case per lot group at receiving
--   R-IN-1 an Inspection destination creates one case per lot group
--   R-IN-2 the lot segment is the existing inspection_cases.lot_id (no new column)
--
-- inspection_cases gains a nullable lot_group_id -> receiving_lot_groups(id)
-- (0077). A non-cancelled case is unique per lot group; a cancelled case frees
-- the group. Cases without a group (legacy, transfer) are not constrained.
-- RLS: the existing row policies (0014/0017) gate WHO may insert or update a
-- case, but they say nothing about WHICH lot group a case may reference. That
-- is enforced here by a validation trigger (inspection_cases_lot_group_guard):
-- the group must belong to the case's own WRR line, have destination
-- 'inspection' and the case's lot number; only inbound cases may carry a group;
-- the lot's item and the case's party must match the WRR line and document;
-- once set, lot_group_id, source_ref_id, lot_id and context_type are immutable
-- (NULL -> value is allowed). The trigger
-- is BEFORE, so it rejects before the unique index can reveal whether a group
-- on another line already has a case.
--
-- Backfill: only inbound / wrr_item cases whose line has exactly one
-- 'inspection'-destination lot group, and only when that case is the line's
-- sole non-cancelled case (so the new unique index cannot be violated).
-- Everything else stays NULL.
--
-- Not covered: stored-stock cases (context_type is CHECKed to inbound|transfer
-- in 0013, so no such context exists yet).

ALTER TABLE public.inspection_cases
  ADD COLUMN IF NOT EXISTS lot_group_id uuid REFERENCES public.receiving_lot_groups(id) ON DELETE RESTRICT;
--> statement-breakpoint

COMMENT ON COLUMN public.inspection_cases.lot_group_id IS
  'Receiving lot group this case inspects (NULL for legacy and transfer cases). At most one non-cancelled case per group.';
--> statement-breakpoint

UPDATE public.inspection_cases ic
SET lot_group_id = g.id
FROM public.receiving_lot_groups g
JOIN public.wrr_items wi ON wi.id = g.wrr_item_id
JOIN public.wrr_documents wd ON wd.id = wi.wrr_id
JOIN public.lots l ON l.wrr_item_id = g.wrr_item_id
WHERE ic.lot_group_id IS NULL
  -- Only link what inspection_cases_lot_group_guard (below) would accept
  -- (same plain-equality lot_number comparison as the guard):
  AND l.id = ic.lot_id
  AND l.lot_number = g.lot_number
  AND l.item_id = wi.item_id
  AND ic.item_id = wi.item_id
  AND ic.party_id = wd.vendor_party_id
  AND ic.context_type = 'inbound'
  AND ic.source_ref_type = 'wrr_item'
  AND ic.status <> 'cancelled'
  AND g.wrr_item_id = ic.source_ref_id
  AND g.destination = 'inspection'
  AND (SELECT count(*) FROM public.receiving_lot_groups g2
       WHERE g2.wrr_item_id = ic.source_ref_id AND g2.destination = 'inspection') = 1
  AND (SELECT count(*) FROM public.inspection_cases ic2
       WHERE ic2.context_type = 'inbound' AND ic2.source_ref_type = 'wrr_item'
         AND ic2.source_ref_id = ic.source_ref_id AND ic2.status <> 'cancelled') = 1;
--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS inspection_cases_lot_group_unique
  ON public.inspection_cases (lot_group_id)
  WHERE lot_group_id IS NOT NULL AND status <> 'cancelled';
--> statement-breakpoint

-- SECURITY DEFINER: the caller (inspection.perform) need not be able to read
-- receiving_lot_groups or lots. Created after the backfill so legacy rows are
-- not re-validated. Messages avoid echoing ids and never say "does not exist".
CREATE OR REPLACE FUNCTION public.inspection_cases_lot_group_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  grp record;
  lot_row record;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.lot_group_id IS NOT NULL THEN
    IF NEW.lot_group_id IS DISTINCT FROM OLD.lot_group_id
       OR NEW.source_ref_id IS DISTINCT FROM OLD.source_ref_id
       OR NEW.lot_id IS DISTINCT FROM OLD.lot_id
       OR NEW.context_type IS DISTINCT FROM OLD.context_type
       OR NEW.source_ref_type IS DISTINCT FROM OLD.source_ref_type THEN
      RAISE EXCEPTION 'lot group, source line, lot and context of a grouped case are immutable (violates the lot group rule)'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- Cases without a lot group stay unconstrained.
  IF NEW.lot_group_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.context_type <> 'inbound' OR NEW.source_ref_type <> 'wrr_item' THEN
    RAISE EXCEPTION 'only inbound wrr_item cases may reference a lot group (violates the lot group rule)'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT g.wrr_item_id, g.destination, g.lot_number,
         wi.item_id AS wrr_item_item_id, wd.vendor_party_id
    INTO grp
  FROM public.receiving_lot_groups g
  JOIN public.wrr_items wi ON wi.id = g.wrr_item_id
  JOIN public.wrr_documents wd ON wd.id = wi.wrr_id
  WHERE g.id = NEW.lot_group_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'inspection_cases.lot_group_id violates foreign key: lot group not found'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF grp.wrr_item_id IS DISTINCT FROM NEW.source_ref_id
     OR grp.destination <> 'inspection' THEN
    RAISE EXCEPTION 'lot group is not an inspection group of this case''s WRR line (violates the lot group rule)'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT l.lot_number, l.item_id, l.wrr_item_id INTO lot_row FROM public.lots l WHERE l.id = NEW.lot_id;
  IF lot_row.lot_number IS DISTINCT FROM grp.lot_number THEN
    RAISE EXCEPTION 'case lot number does not match the lot group lot number (violates the lot group rule)'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Gap 2: the lot must belong to the same WRR line (lots have exactly one source).
  IF lot_row.wrr_item_id IS DISTINCT FROM grp.wrr_item_id THEN
    RAISE EXCEPTION 'case lot does not belong to the lot group WRR line (violates the lot group rule)'
      USING ERRCODE = 'check_violation';
  END IF;

  -- L2: same item (lot, case and WRR line) and same party (case and WRR document).
  IF lot_row.item_id IS DISTINCT FROM grp.wrr_item_item_id
     OR NEW.item_id IS DISTINCT FROM grp.wrr_item_item_id THEN
    RAISE EXCEPTION 'case item does not match the lot group item (violates the lot group rule)'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.party_id IS DISTINCT FROM grp.vendor_party_id THEN
    RAISE EXCEPTION 'case party does not match the WRR document party (violates the lot group rule)'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS inspection_cases_lot_group_guard ON public.inspection_cases;
--> statement-breakpoint
CREATE TRIGGER inspection_cases_lot_group_guard
  BEFORE INSERT OR UPDATE OF lot_group_id, source_ref_id, lot_id, context_type, source_ref_type, item_id, party_id ON public.inspection_cases
  FOR EACH ROW EXECUTE FUNCTION public.inspection_cases_lot_group_guard();
--> statement-breakpoint

DO $$
DECLARE
  r text;
BEGIN
  REVOKE ALL ON FUNCTION public.inspection_cases_lot_group_guard() FROM PUBLIC;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.inspection_cases_lot_group_guard() FROM %I', r);
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') THEN
    ALTER FUNCTION public.inspection_cases_lot_group_guard() OWNER TO postgres;
  END IF;
END $$;
--> statement-breakpoint

-- Deploy-time assertion (same as 0079/0081): the definer guard reads tables
-- under RLS, so its owner must be a superuser or BYPASSRLS role.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_roles r ON r.oid = p.proowner
    WHERE p.oid = 'public.inspection_cases_lot_group_guard()'::regprocedure
      AND (r.rolsuper OR r.rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'public.inspection_cases_lot_group_guard() must be owned by a superuser or BYPASSRLS role; the guard would fail open under RLS';
  END IF;
END $$;

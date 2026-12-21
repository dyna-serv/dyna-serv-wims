-- specs/23-carton-level-traceability/amendment-scan-per-pallet.md (R-SP-*, section 3.4)
-- specs/23-carton-level-traceability/amendment-pallet-label-format.md (R-PL-5: carton ID = pallet ID + position)
-- specs/23-carton-level-traceability/amendment-label-printing-placement.md (L4)
-- specs/01-core-data-model/design.md "Reconciled schema changes" item 5.
--
-- Product Owner approved the carton ID format 2026-12-11:
--   <pallet_id>-<3-digit zero-padded position>, e.g. PLT-000123-007.
--
-- 1. inventory_units gains a nullable link to its pallet (pallet_ref,
--    pallet_position). Both-or-neither. Legacy units stay unlinked and keep
--    their existing carton_id (0043).
-- 2. For a linked unit, carton_id MUST equal pallets.pallet_id || '-' ||
--    lpad(pallet_position::text, 3, '0'). A wrong value is REJECTED, never
--    rewritten. pallet_position may not exceed pallets.carton_count at insert
--    (carton_count later decreases as cartons leave; that is not re-checked).
--    carton_id, pallet_ref and pallet_position are frozen after insert for a
--    linked unit. Positions of 1000 or more are never truncated
--    (lpad to a minimum of 3 digits: 7 -> 007, 1000 -> 1000).
--    A unit may only link to an ACTIVE pallet of the same lot and item. Changing
--    the link or carton_id on UPDATE needs receiving.confirm (API roles only);
--    the inventory_units UPDATE policy is deliberately NOT widened, so linking
--    an existing unit is a service/backfill operation or part of a receiving
--    INSERT.
-- 3. carton_breakout_events: record of a carton being taken out of its pallet.
--    Rows are blocked from UPDATE, DELETE and TRUNCATE by trigger for every role
--    short of an owner/superuser who disables the trigger or sets
--    session_replication_role = replica,
--    and the trigger takes carton_id / pallet_ref / from_location_id from the
--    unit (mismatches rejected) and forces created_at := now(). Each reason
--    needs a matching capability (see the INSERT policy).
--
-- SPQ-multiple enforcement is NOT here; it stays in 08's allocation engine.

ALTER TABLE public.inventory_units
  ADD COLUMN IF NOT EXISTS pallet_ref uuid REFERENCES public.pallets(id) ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE public.inventory_units
  ADD COLUMN IF NOT EXISTS pallet_position integer;
--> statement-breakpoint

ALTER TABLE public.inventory_units DROP CONSTRAINT IF EXISTS inventory_units_pallet_position_positive;
--> statement-breakpoint
ALTER TABLE public.inventory_units ADD CONSTRAINT inventory_units_pallet_position_positive
  CHECK (pallet_position IS NULL OR pallet_position > 0);
--> statement-breakpoint
ALTER TABLE public.inventory_units DROP CONSTRAINT IF EXISTS inventory_units_pallet_link_both_or_neither;
--> statement-breakpoint
ALTER TABLE public.inventory_units ADD CONSTRAINT inventory_units_pallet_link_both_or_neither
  CHECK ((pallet_ref IS NULL) = (pallet_position IS NULL));
--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS inventory_units_pallet_position_unique
  ON public.inventory_units (pallet_ref, pallet_position)
  WHERE pallet_ref IS NOT NULL AND pallet_position IS NOT NULL;
--> statement-breakpoint

COMMENT ON COLUMN public.inventory_units.pallet_ref IS
  'Pallet this carton was received on (NULL for legacy units). carton_id = pallets.pallet_id || ''-'' || lpad(pallet_position, 3, ''0'') when set.';
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Identity guard. SECURITY DEFINER because pallets is under FORCE RLS and a
-- user allowed to receive cartons need not be allowed to read pallets. Owner
-- must therefore bypass RLS (postgres on Supabase); asserted at the end.
-- Messages contain "violates" so callers see a constraint-style rejection.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.inventory_units_pallet_identity_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  p record;
  unit_lot_item uuid;
  expected_id text;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.pallet_ref IS NOT NULL
     AND (NEW.carton_id IS DISTINCT FROM OLD.carton_id
          OR NEW.pallet_ref IS DISTINCT FROM OLD.pallet_ref
          OR NEW.pallet_position IS DISTINCT FROM OLD.pallet_position
          OR NEW.lot_id IS DISTINCT FROM OLD.lot_id) THEN
    RAISE EXCEPTION 'carton identity (carton_id, pallet_ref, pallet_position, lot_id) violates the immutability rule for pallet-linked units'
      USING ERRCODE = 'check_violation';
  END IF;

  -- Half links are left to the both-or-neither CHECK; unlinked units are legacy.
  IF NEW.pallet_ref IS NULL OR NEW.pallet_position IS NULL THEN
    RETURN NEW;
  END IF;

  -- Re-validate on UPDATE only when a link is being made or changed.
  IF TG_OP = 'UPDATE' AND OLD.pallet_ref IS NOT DISTINCT FROM NEW.pallet_ref
     AND OLD.pallet_position IS NOT DISTINCT FROM NEW.pallet_position THEN
    RETURN NEW;
  END IF;

  SELECT pl.pallet_id, pl.carton_count, pl.status, pl.lot_id, pl.item_id INTO p
  FROM public.pallets pl WHERE pl.id = NEW.pallet_ref
  FOR SHARE;  -- L6: a concurrent release/consume waits for this link, or this link waits for it and then fails the status check
  IF NOT FOUND THEN
    RAISE EXCEPTION 'inventory_units.pallet_ref violates foreign key: pallet not found'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  -- F2: only an ACTIVE pallet of the same stock (same lots row, same item).
  IF p.status <> 'active' THEN
    RAISE EXCEPTION 'a unit cannot link to a released or consumed pallet (violates the pallet link rule)'
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT l.item_id INTO unit_lot_item FROM public.lots l WHERE l.id = NEW.lot_id;
  IF NEW.lot_id IS DISTINCT FROM p.lot_id OR unit_lot_item IS DISTINCT FROM p.item_id THEN
    RAISE EXCEPTION 'unit lot and item must match the pallet lot and item (violates the pallet link rule)'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.pallet_position > 0 AND NEW.pallet_position > p.carton_count THEN
    RAISE EXCEPTION 'pallet_position violates the pallet size rule'
      USING ERRCODE = 'check_violation';
  END IF;

  -- D1: minimum 3 digits, never truncated at 1000 or more.
  expected_id := p.pallet_id || '-' || CASE WHEN NEW.pallet_position < 1000
                                            THEN lpad(NEW.pallet_position::text, 3, '0')
                                            ELSE NEW.pallet_position::text END;
  IF NEW.carton_id IS DISTINCT FROM expected_id THEN
    RAISE EXCEPTION 'carton_id does not match the pallet position rule (violates the pallet identity rule)'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS inventory_units_pallet_identity_guard ON public.inventory_units;
--> statement-breakpoint
CREATE TRIGGER inventory_units_pallet_identity_guard
  BEFORE INSERT OR UPDATE ON public.inventory_units
  FOR EACH ROW EXECUTE FUNCTION public.inventory_units_pallet_identity_guard();
--> statement-breakpoint

-- F1: SECURITY INVOKER (must see the real caller). Changing carton_id,
-- pallet_ref or pallet_position on UPDATE needs receiving.confirm for every
-- role except the trusted operator roles and superusers - the same fail-closed
-- api_role expression as pallets_update_guard (0079). A login role with no JWT
-- holds no capability and is rejected.
CREATE OR REPLACE FUNCTION public.inventory_units_pallet_link_permission_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  api_role boolean := NOT (
    current_user IN ('postgres', 'service_role', 'supabase_admin')
    OR COALESCE((SELECT r.rolsuper FROM pg_catalog.pg_roles r WHERE r.rolname = current_user), false)
  );
BEGIN
  -- Nested on purpose: trusted roles must never evaluate has_permission.
  IF api_role THEN
    -- lot_id counts as an identity column only while the unit is linked.
    IF NEW.carton_id IS DISTINCT FROM OLD.carton_id
       OR NEW.pallet_ref IS DISTINCT FROM OLD.pallet_ref
       OR NEW.pallet_position IS DISTINCT FROM OLD.pallet_position
       OR (OLD.pallet_ref IS NOT NULL AND NEW.lot_id IS DISTINCT FROM OLD.lot_id) THEN
      IF NOT rbac_internal.has_permission('receiving', 'confirm', 'global') THEN
        RAISE EXCEPTION 'receiving.confirm is required to change carton_id, pallet_ref or pallet_position'
          USING ERRCODE = 'insufficient_privilege';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS inventory_units_pallet_link_permission_guard ON public.inventory_units;
--> statement-breakpoint
DROP TRIGGER IF EXISTS inventory_units_a_pallet_link_permission_guard ON public.inventory_units;
--> statement-breakpoint
-- M1: named so it sorts (and therefore fires) BEFORE inventory_units_pallet_identity_guard:
-- an unauthorised caller gets the permission error and never reaches a pallets read.
CREATE TRIGGER inventory_units_a_pallet_link_permission_guard
  BEFORE UPDATE ON public.inventory_units
  FOR EACH ROW EXECUTE FUNCTION public.inventory_units_pallet_link_permission_guard();
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- carton_breakout_events (append-only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.carton_breakout_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inventory_unit_id uuid NOT NULL REFERENCES public.inventory_units(id) ON DELETE RESTRICT,
  carton_id varchar(80) NOT NULL,
  pallet_ref uuid REFERENCES public.pallets(id) ON DELETE RESTRICT,
  from_location_id uuid NOT NULL REFERENCES public.locations(id) ON DELETE RESTRICT,
  to_location_id uuid REFERENCES public.locations(id) ON DELETE RESTRICT,
  reason text NOT NULL,
  source_ref_type text,
  source_ref_id uuid,
  -- Server-attributed: defaults to the caller and the INSERT policy requires it to equal auth.uid().
  performed_by_user_id uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT carton_breakout_events_reason_check
    CHECK (reason IN ('pick', 'inspection_sample', 'damaged', 'supervisor_check', 'withdrawal'))
);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS carton_breakout_events_unit_idx
  ON public.carton_breakout_events (inventory_unit_id, created_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS carton_breakout_events_carton_idx
  ON public.carton_breakout_events (carton_id, created_at);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS carton_breakout_events_pallet_idx
  ON public.carton_breakout_events (pallet_ref) WHERE pallet_ref IS NOT NULL;
--> statement-breakpoint

ALTER TABLE public.carton_breakout_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.carton_breakout_events FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS carton_breakout_events_select ON public.carton_breakout_events;
--> statement-breakpoint
CREATE POLICY carton_breakout_events_select ON public.carton_breakout_events
  FOR SELECT TO authenticated
  USING (rbac_internal.has_permission('inventory', 'read', 'global') OR performed_by_user_id = auth.uid());
--> statement-breakpoint

DROP POLICY IF EXISTS carton_breakout_events_insert ON public.carton_breakout_events;
--> statement-breakpoint
CREATE POLICY carton_breakout_events_insert ON public.carton_breakout_events
  FOR INSERT TO authenticated
  WITH CHECK (
    performed_by_user_id = auth.uid()
    AND CASE
      WHEN reason = 'pick' THEN rbac_internal.has_permission('pick_list', 'execute', 'global')
      WHEN reason = 'withdrawal' THEN rbac_internal.has_permission('dispatch', 'execute', 'global')
      WHEN reason = 'inspection_sample' THEN rbac_internal.has_permission('inspection', 'perform', 'global')
      WHEN reason IN ('damaged', 'supervisor_check') THEN
        rbac_internal.has_permission('receiving', 'confirm', 'global')
        OR rbac_internal.has_permission('pick_list', 'execute', 'global')
        OR rbac_internal.has_permission('dispatch', 'execute', 'global')
        OR rbac_internal.has_permission('inspection', 'perform', 'global')
      ELSE false
    END
  );
--> statement-breakpoint

-- Idempotent re-apply: an earlier draft had no default.
ALTER TABLE public.carton_breakout_events
  ALTER COLUMN performed_by_user_id SET DEFAULT auth.uid();
--> statement-breakpoint

-- F3: BEFORE INSERT. SECURITY DEFINER because the caller need not be able to
-- read inventory_units. The denormalised columns must match the unit (mismatch
-- is rejected, not rewritten) and created_at is never client-supplied.
CREATE OR REPLACE FUNCTION public.carton_breakout_events_insert_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  u record;
BEGIN
  SELECT iu.carton_id, iu.pallet_ref, iu.location_id INTO u
  FROM public.inventory_units iu WHERE iu.id = NEW.inventory_unit_id;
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

DROP TRIGGER IF EXISTS carton_breakout_events_a_insert_guard ON public.carton_breakout_events;
--> statement-breakpoint
CREATE TRIGGER carton_breakout_events_a_insert_guard
  BEFORE INSERT ON public.carton_breakout_events
  FOR EACH ROW EXECUTE FUNCTION public.carton_breakout_events_insert_guard();
--> statement-breakpoint

-- Append-only: UPDATE, DELETE and TRUNCATE are blocked by trigger for every
-- role, including the owner and superusers, short of an owner/superuser who
-- disables the trigger or sets session_replication_role = replica. A missing
-- grant alone is not the protection.
CREATE OR REPLACE FUNCTION public.carton_breakout_events_append_only_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'carton_breakout_events is append-only (% violates the append-only rule)', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS carton_breakout_events_no_update_delete ON public.carton_breakout_events;
--> statement-breakpoint
CREATE TRIGGER carton_breakout_events_no_update_delete
  BEFORE UPDATE OR DELETE ON public.carton_breakout_events
  FOR EACH ROW EXECUTE FUNCTION public.carton_breakout_events_append_only_guard();
--> statement-breakpoint
DROP TRIGGER IF EXISTS carton_breakout_events_no_truncate ON public.carton_breakout_events;
--> statement-breakpoint
CREATE TRIGGER carton_breakout_events_no_truncate
  BEFORE TRUNCATE ON public.carton_breakout_events
  FOR EACH STATEMENT EXECUTE FUNCTION public.carton_breakout_events_append_only_guard();
--> statement-breakpoint

REVOKE ALL ON public.carton_breakout_events FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON public.carton_breakout_events FROM anon;
--> statement-breakpoint
REVOKE ALL ON public.carton_breakout_events FROM authenticated;
--> statement-breakpoint
GRANT SELECT, INSERT ON public.carton_breakout_events TO authenticated;
--> statement-breakpoint

-- D2: service_role gets no UPDATE, DELETE or TRUNCATE either (role may not
-- exist on a plain Postgres).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    REVOKE UPDATE, DELETE, TRUNCATE ON public.carton_breakout_events FROM service_role;
  END IF;
END $$;
--> statement-breakpoint

-- Function hygiene: no direct EXECUTE for API roles; owner postgres when it
-- exists (BYPASSRLS on Supabase) so the definer guard can read pallets.
DO $$
DECLARE
  fn text;
  r text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'public.inventory_units_pallet_identity_guard()',
    'public.inventory_units_pallet_link_permission_guard()',
    'public.carton_breakout_events_insert_guard()',
    'public.carton_breakout_events_append_only_guard()'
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

-- Deploy-time assertion (same as 0079): the definer guard reads pallets under
-- FORCE RLS; a plain owner would make it fail open.
DO $$
DECLARE
  fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'public.inventory_units_pallet_identity_guard()',
    'public.carton_breakout_events_insert_guard()'
  ] LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_proc p
      JOIN pg_roles r ON r.oid = p.proowner
      WHERE p.oid = fn::regprocedure AND (r.rolsuper OR r.rolbypassrls)
    ) THEN
      RAISE EXCEPTION '% must be owned by a superuser or BYPASSRLS role; the guard would fail open under FORCE RLS', fn;
    END IF;
  END LOOP;
END $$;

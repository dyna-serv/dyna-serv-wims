-- specs/23-carton-level-traceability/amendment-pallet-label-format.md (R-PL-1, R-PL-3, R-PL-4, R-PL-6)
-- specs/23-carton-level-traceability/amendment-scan-per-pallet.md
-- specs/01-core-data-model/design.md "Reconciled schema changes (2026-12-10)" item 3.
--
-- One pallet = exactly one item and one lot number. pallet_id is the
-- system-generated, never-reused label identifier (uniqueness covers released
-- and consumed rows, case- and whitespace-insensitively). Pallets are created
-- at receiving commit, so lot_id always exists; wrr_item_id is optional
-- provenance. Child pallets point at their ACTIVE parent (same item, lot number
-- and lot). The pallet-to-position link is location_id (nullable until
-- placed); the one-active-pallet-per-storage-position index lives in 0080.
-- Pallets are never deleted; terminal rows (released, consumed) are history.
-- Vendor labels are kept as external_reference evidence only.
-- No pallet_id format CHECK: the label format is still only proposed.

CREATE TABLE IF NOT EXISTS public.pallets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pallet_id text NOT NULL,
  item_id uuid NOT NULL REFERENCES public.items(id),
  lot_number varchar(100) NOT NULL,
  lot_id uuid NOT NULL REFERENCES public.lots(id),
  wrr_item_id uuid REFERENCES public.wrr_items(id),
  carton_count integer NOT NULL,
  status text NOT NULL DEFAULT 'active',
  parent_pallet_id uuid REFERENCES public.pallets(id) ON DELETE RESTRICT,
  external_reference text,
  location_id uuid REFERENCES public.locations(id),
  -- Denormalised zone of location_id, maintained by pallets_placement_guard
  -- (never client-supplied). Lets 0080 limit the one-per-position index to
  -- storage locations, since an index predicate cannot read another table.
  location_zone text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pallets_pallet_id_unique UNIQUE (pallet_id),
  CONSTRAINT pallets_pallet_id_nonblank CHECK (lower(regexp_replace(pallet_id, '^[\s\u00a0]+|[\s\u00a0]+$', '', 'g')) <> ''),
  CONSTRAINT pallets_lot_number_nonblank CHECK (btrim(lot_number) <> ''),
  CONSTRAINT pallets_carton_count_positive CHECK (carton_count > 0),
  CONSTRAINT pallets_status_check CHECK (status IN ('active', 'released', 'consumed')),
  CONSTRAINT pallets_no_self_parent CHECK (parent_pallet_id IS NULL OR parent_pallet_id <> id)
);
--> statement-breakpoint

-- Re-apply on a DB created by an earlier draft of this file: the nonblank CHECK
-- must use the same normalisation as the unique index below (tab, newline, CR
-- and NBSP count as blank). Drop + add keeps re-application idempotent.
ALTER TABLE public.pallets DROP CONSTRAINT IF EXISTS pallets_pallet_id_nonblank;
--> statement-breakpoint
ALTER TABLE public.pallets ADD CONSTRAINT pallets_pallet_id_nonblank
  CHECK (lower(regexp_replace(pallet_id, '^[\s\u00a0]+|[\s\u00a0]+$', '', 'g')) <> '');
--> statement-breakpoint

COMMENT ON TABLE public.pallets IS
  'Pallets: one item and one lot number per pallet. status active|released|consumed (terminal rows are read-only history, never deleted). Specs 23 amendments 2026-12-10.';
--> statement-breakpoint

-- D1: a Pallet ID can never be reused, ignoring case and surrounding whitespace.
-- Strips ALL leading/trailing whitespace (space, tab, newline, CR, ...) and
-- U+00A0 (non-breaking space), then folds case. regexp_replace and lower are
-- IMMUTABLE, so this is a valid index expression.
CREATE UNIQUE INDEX IF NOT EXISTS pallets_pallet_id_normalised_unique
  ON public.pallets (lower(regexp_replace(pallet_id, '^[\s\u00a0]+|[\s\u00a0]+$', '', 'g')));
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS pallets_item_idx ON public.pallets (item_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS pallets_lot_idx ON public.pallets (lot_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS pallets_wrr_item_idx ON public.pallets (wrr_item_id) WHERE wrr_item_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS pallets_parent_idx ON public.pallets (parent_pallet_id) WHERE parent_pallet_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS pallets_location_idx ON public.pallets (location_id) WHERE location_id IS NOT NULL;
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Trigger 1 (SECURITY DEFINER): insert shape and placement.
-- Definer because locations is read-restricted by RLS (locations.read) and a
-- user allowed to place a pallet need not be allowed to read locations.
--   B3: insert must be 'active'; a child needs an ACTIVE parent with the same
--       item_id, lot_number and lot_id.
--   S4/B3: location_id must reference an existing, active location in zone
--       storage|rcv|hold; location_zone is always derived, never client-set.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pallets_placement_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  parent_row public.pallets%ROWTYPE;
  lot_row record;
  loc_zone text;
  loc_active boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'active' THEN
      RAISE EXCEPTION 'pallet must be inserted as active (status %)', NEW.status
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.parent_pallet_id IS NOT NULL THEN
      SELECT * INTO parent_row FROM public.pallets WHERE id = NEW.parent_pallet_id;
      IF NOT FOUND OR parent_row.status <> 'active' THEN
        RAISE EXCEPTION 'a child pallet requires an active parent pallet'
          USING ERRCODE = 'check_violation';
      END IF;
      IF parent_row.item_id <> NEW.item_id
         OR parent_row.lot_number <> NEW.lot_number
         OR parent_row.lot_id <> NEW.lot_id THEN
        RAISE EXCEPTION 'a child pallet must carry the same item, lot number and lot as its parent'
          USING ERRCODE = 'check_violation';
      END IF;
      -- Strict: no inheritance. NULL must match NULL, a value must match the value.
      IF parent_row.wrr_item_id IS DISTINCT FROM NEW.wrr_item_id THEN
        RAISE EXCEPTION 'a child pallet wrr_item_id must equal its parent wrr_item_id'
          USING ERRCODE = 'check_violation';
      END IF;
      IF NEW.wrr_item_id IS NOT NULL THEN
        SELECT lt.wrr_item_id INTO lot_row FROM public.lots lt WHERE lt.id = NEW.lot_id;
        IF lot_row.wrr_item_id IS DISTINCT FROM NEW.wrr_item_id THEN
          RAISE EXCEPTION 'pallets.wrr_item_id violates consistency with lots.wrr_item_id'
            USING ERRCODE = 'check_violation';
        END IF;
      END IF;
    ELSE
      -- Root pallet: must agree with the lots row it points at. A NULL lot_id
      -- is left to the NOT NULL constraint.
      IF NEW.lot_id IS NULL THEN
        RETURN NEW;
      END IF;
      SELECT lt.item_id, lt.lot_number, lt.wrr_item_id INTO lot_row
      FROM public.lots lt WHERE lt.id = NEW.lot_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'pallets.lot_id violates foreign key: lot not found'
          USING ERRCODE = 'foreign_key_violation';
      END IF;
      IF lot_row.item_id <> NEW.item_id OR lot_row.lot_number <> NEW.lot_number THEN
        RAISE EXCEPTION 'pallet item_id and lot_number violate consistency with its lot'
          USING ERRCODE = 'check_violation';
      END IF;
      IF NEW.wrr_item_id IS NOT NULL AND lot_row.wrr_item_id IS DISTINCT FROM NEW.wrr_item_id THEN
        RAISE EXCEPTION 'pallets.wrr_item_id violates consistency with lots.wrr_item_id'
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.location_id IS NOT DISTINCT FROM OLD.location_id THEN
    NEW.location_zone := OLD.location_zone;  -- derived column, not client-settable
    RETURN NEW;
  END IF;

  IF NEW.location_id IS NULL THEN
    NEW.location_zone := NULL;
  ELSE
    SELECT l.zone, l.is_active INTO loc_zone, loc_active
    FROM public.locations l WHERE l.id = NEW.location_id;
    IF NOT FOUND OR NOT loc_active OR loc_zone NOT IN ('storage', 'rcv', 'hold') THEN
      RAISE EXCEPTION 'pallet cannot be placed in a missing or inactive location'
        USING ERRCODE = 'check_violation';
    END IF;
    NEW.location_zone := loc_zone;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS pallets_a_placement_guard ON public.pallets;
--> statement-breakpoint
CREATE TRIGGER pallets_a_placement_guard
  BEFORE INSERT OR UPDATE ON public.pallets
  FOR EACH ROW EXECUTE FUNCTION public.pallets_placement_guard();
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Trigger 2 (SECURITY INVOKER): update rules, for every role including the
-- admin connection (B1), plus per-column capability for API roles (S1/S2).
--   Terminal rows are read-only history.
--   Immutable: pallet_id, item_id, lot_number, lot_id, parent_pallet_id,
--     created_at (wrr_item_id is provenance and is immutable too).
--   external_reference: settable only while NULL.
--   status: active -> released|consumed only.
--   carton_count: may only decrease, never to 0 (0 is left to the CHECK).
-- Capability per changed column (every role except postgres, service_role,
-- supabase_admin and superusers):
--   location_id                receiving.confirm | transfer.execute | inspection.perform
--   status, carton_count       pick_list.execute | dispatch.execute
--   external_reference         receiving.confirm
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.pallets_update_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  -- Fail closed: every role is capability-checked except the trusted operator
  -- roles (and superusers, who bypass everything anyway).
  api_role boolean := NOT (
    current_user IN ('postgres', 'service_role', 'supabase_admin')
    OR COALESCE((SELECT r.rolsuper FROM pg_catalog.pg_roles r WHERE r.rolname = current_user), false)
  );
BEGIN
  IF OLD.status <> 'active' THEN
    RAISE EXCEPTION 'pallet % is % and is read-only history', OLD.pallet_id, OLD.status
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.pallet_id IS DISTINCT FROM OLD.pallet_id
     OR NEW.item_id IS DISTINCT FROM OLD.item_id
     OR NEW.lot_number IS DISTINCT FROM OLD.lot_number
     OR NEW.lot_id IS DISTINCT FROM OLD.lot_id
     OR NEW.wrr_item_id IS DISTINCT FROM OLD.wrr_item_id
     OR NEW.parent_pallet_id IS DISTINCT FROM OLD.parent_pallet_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'pallet identity columns are immutable'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.external_reference IS DISTINCT FROM OLD.external_reference THEN
    IF OLD.external_reference IS NOT NULL OR NEW.external_reference IS NULL THEN
      RAISE EXCEPTION 'external_reference can only be set once, while empty'
        USING ERRCODE = 'check_violation';
    END IF;
    IF api_role AND NOT rbac_internal.has_permission('receiving', 'confirm', 'global') THEN
      RAISE EXCEPTION 'receiving.confirm is required to set external_reference'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status = 'active' THEN
      RAISE EXCEPTION 'pallet status can only move from active to released or consumed'
        USING ERRCODE = 'check_violation';
    END IF;
    IF api_role AND NOT (rbac_internal.has_permission('pick_list', 'execute', 'global')
                         OR rbac_internal.has_permission('dispatch', 'execute', 'global')) THEN
      RAISE EXCEPTION 'pick_list.execute or dispatch.execute is required to release or consume a pallet'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  IF NEW.carton_count IS DISTINCT FROM OLD.carton_count THEN
    IF NEW.carton_count > OLD.carton_count THEN
      RAISE EXCEPTION 'carton_count can only decrease'
        USING ERRCODE = 'check_violation';
    END IF;
    IF api_role AND NOT (rbac_internal.has_permission('pick_list', 'execute', 'global')
                         OR rbac_internal.has_permission('dispatch', 'execute', 'global')) THEN
      RAISE EXCEPTION 'pick_list.execute or dispatch.execute is required to reduce carton_count'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  -- Separation of duties: one UPDATE is either a move (location_id) or a
  -- release/consume/reduce (status, carton_count), never both, so a move
  -- capability cannot be used to also release or reduce stock in the same write.
  IF NEW.location_id IS DISTINCT FROM OLD.location_id
     AND (NEW.status IS DISTINCT FROM OLD.status
          OR NEW.carton_count IS DISTINCT FROM OLD.carton_count) THEN
    RAISE EXCEPTION 'a pallet move cannot be combined with a release or carton_count change in one update'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.location_id IS DISTINCT FROM OLD.location_id THEN
    IF api_role AND NOT (rbac_internal.has_permission('receiving', 'confirm', 'global')
                         OR rbac_internal.has_permission('transfer', 'execute', 'global')
                         OR rbac_internal.has_permission('inspection', 'perform', 'global')) THEN
      RAISE EXCEPTION 'receiving.confirm, transfer.execute or inspection.perform is required to move a pallet'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS set_pallets_updated_at ON public.pallets;
--> statement-breakpoint
DROP TRIGGER IF EXISTS pallets_b_update_guard ON public.pallets;
--> statement-breakpoint
CREATE TRIGGER pallets_b_update_guard
  BEFORE UPDATE ON public.pallets
  FOR EACH ROW EXECUTE FUNCTION public.pallets_update_guard();
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- RLS (S1/S3). Row access here; which columns each capability may change is
-- enforced by pallets_update_guard. No DELETE policy and no DELETE privilege.
-- Party-scoped users never match: every branch is a global capability.
-- ---------------------------------------------------------------------------
ALTER TABLE public.pallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pallets FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS pallets_select ON public.pallets;
--> statement-breakpoint
CREATE POLICY pallets_select ON public.pallets
  FOR SELECT TO authenticated
  USING (
    rbac_internal.has_permission('receiving', 'view', 'global')
    OR rbac_internal.has_permission('receiving', 'confirm', 'global')
    OR rbac_internal.has_permission('inspection', 'perform', 'global')
    OR rbac_internal.has_permission('inventory', 'read', 'global')
    OR rbac_internal.has_permission('pick_list', 'execute', 'global')
    OR rbac_internal.has_permission('dispatch', 'execute', 'global')
    OR rbac_internal.has_permission('transfer', 'view', 'global')
  );
--> statement-breakpoint

DROP POLICY IF EXISTS pallets_insert ON public.pallets;
--> statement-breakpoint
CREATE POLICY pallets_insert ON public.pallets
  FOR INSERT TO authenticated
  WITH CHECK (
    rbac_internal.has_permission('receiving', 'confirm', 'global')
    AND status = 'active'
  );
--> statement-breakpoint

DROP POLICY IF EXISTS pallets_update ON public.pallets;
--> statement-breakpoint
CREATE POLICY pallets_update ON public.pallets
  FOR UPDATE TO authenticated
  USING (
    status = 'active'
    AND (
      rbac_internal.has_permission('receiving', 'confirm', 'global')
      OR rbac_internal.has_permission('transfer', 'execute', 'global')
      OR rbac_internal.has_permission('inspection', 'perform', 'global')
      OR rbac_internal.has_permission('pick_list', 'execute', 'global')
      OR rbac_internal.has_permission('dispatch', 'execute', 'global')
    )
  )
  WITH CHECK (
    rbac_internal.has_permission('receiving', 'confirm', 'global')
    OR rbac_internal.has_permission('transfer', 'execute', 'global')
    OR rbac_internal.has_permission('inspection', 'perform', 'global')
    OR rbac_internal.has_permission('pick_list', 'execute', 'global')
    OR rbac_internal.has_permission('dispatch', 'execute', 'global')
  );
--> statement-breakpoint

-- B2: pallets are never deleted or truncated, by any role (owner, superuser
-- and service_role included). Privileges and policies are not enough on their
-- own, so these triggers raise unconditionally. The wording says "violates"
-- on purpose so callers see a constraint-style rejection.
CREATE OR REPLACE FUNCTION public.pallets_no_delete_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'pallets are never deleted or truncated (% violates the no-delete rule); release or consume the pallet instead', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS pallets_c_no_delete ON public.pallets;
--> statement-breakpoint
CREATE TRIGGER pallets_c_no_delete
  BEFORE DELETE ON public.pallets
  FOR EACH ROW EXECUTE FUNCTION public.pallets_no_delete_guard();
--> statement-breakpoint
DROP TRIGGER IF EXISTS pallets_d_no_truncate ON public.pallets;
--> statement-breakpoint
CREATE TRIGGER pallets_d_no_truncate
  BEFORE TRUNCATE ON public.pallets
  FOR EACH STATEMENT EXECUTE FUNCTION public.pallets_no_delete_guard();
--> statement-breakpoint

-- B2: no DELETE policy at all.
DROP POLICY IF EXISTS pallets_delete ON public.pallets;
--> statement-breakpoint

-- N1 / B2: explicit privileges only.
REVOKE ALL ON public.pallets FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON public.pallets FROM anon;
--> statement-breakpoint
REVOKE ALL ON public.pallets FROM authenticated;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON public.pallets TO authenticated;

--> statement-breakpoint

-- B2: service_role gets no DELETE or TRUNCATE either (role may not exist on a
-- plain Postgres).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    REVOKE DELETE, TRUNCATE ON public.pallets FROM service_role;
  END IF;
END $$;
--> statement-breakpoint

-- Function hygiene: trigger functions are never callable directly by API roles.
-- The placement guard is SECURITY DEFINER and reads locations under forced
-- RLS, so its owner must bypass RLS: Supabase's postgres role has BYPASSRLS,
-- hence the ownership change (only when that role exists).
DO $$
DECLARE
  fn text;
  r text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'public.pallets_placement_guard()',
    'public.pallets_update_guard()',
    'public.pallets_no_delete_guard()'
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

-- location_zone on pallets is a snapshot taken when a pallet is placed, so the
-- zone of a location may not change while an ACTIVE pallet is located there
-- (the one-active-per-storage-position index in 0080 would otherwise apply the wrong rule). Allowed when the
-- location holds no pallet or only released/consumed ones. Deactivating a
-- location is blocked the same way (move the pallets out first). SECURITY DEFINER: a user editing locations
-- need not be able to read pallets. NOTE: pallets has FORCE RLS, so this guard
-- only sees pallets when its owner bypasses RLS (postgres on Supabase; set
-- below). With a plain non-BYPASSRLS owner it would fail OPEN - keep the owner
-- as postgres.
CREATE OR REPLACE FUNCTION public.locations_zone_change_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.zone IS DISTINCT FROM OLD.zone
     AND EXISTS (
       SELECT 1 FROM public.pallets p
       WHERE p.location_id = OLD.id AND p.status = 'active'
     ) THEN
    RAISE EXCEPTION 'location zone cannot change while an active pallet is located there'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.is_active AND NOT NEW.is_active
     AND EXISTS (
       SELECT 1 FROM public.pallets p
       WHERE p.location_id = OLD.id AND p.status = 'active'
     ) THEN
    RAISE EXCEPTION 'location cannot be deactivated while an active pallet is located there; move the pallets out first'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS locations_zone_change_guard ON public.locations;
--> statement-breakpoint
CREATE TRIGGER locations_zone_change_guard
  BEFORE UPDATE OF zone, is_active ON public.locations
  FOR EACH ROW EXECUTE FUNCTION public.locations_zone_change_guard();
--> statement-breakpoint

-- Same hygiene as the pallet guards: no direct EXECUTE for API roles; owner is
-- postgres (BYPASSRLS on Supabase) when that role exists.
DO $$
DECLARE
  r text;
BEGIN
  REVOKE ALL ON FUNCTION public.locations_zone_change_guard() FROM PUBLIC;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.locations_zone_change_guard() FROM %I', r);
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') THEN
    ALTER FUNCTION public.locations_zone_change_guard() OWNER TO postgres;
  END IF;
END $$;
--> statement-breakpoint

-- Deploy-time assertion: the SECURITY DEFINER guards read pallets/locations
-- under FORCE RLS, so their owner must be a superuser or BYPASSRLS role.
-- Otherwise the zone/deactivation guard would silently fail open. Fail the
-- migration instead.
DO $$
DECLARE
  fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY['public.pallets_placement_guard()', 'public.locations_zone_change_guard()'] LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_proc p
      JOIN pg_roles r ON r.oid = p.proowner
      WHERE p.oid = fn::regprocedure AND (r.rolsuper OR r.rolbypassrls)
    ) THEN
      RAISE EXCEPTION '% must be owned by a superuser or BYPASSRLS role (found a plain owner); the guard would fail open under FORCE RLS', fn;
    END IF;
  END LOOP;
END $$;

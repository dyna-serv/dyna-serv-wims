-- specs/07-incoming-receiving/amendment-receiving-line-loop.md (R-RL-1..R-RL-10)
-- specs/23-carton-level-traceability/amendment-scan-per-pallet.md (R-SP-1..R-SP-3, R-SP-10, R-SP-11)
-- specs/23-carton-level-traceability/amendment-one-pallet-per-position.md (R-PP-2, R-PP-5)
-- specs/23-carton-level-traceability/amendment-pallet-label-format.md (R-PL-1, R-PL-2, R-PL-6, R-PL-7)
--
-- Pre-commit staging for the receiving line loop. public.pallets (0079) can only
-- hold a pallet once its lot exists (lot_id NOT NULL), and lots are created at the
-- single placement-confirmation commit. Until then each counted pallet lives in
-- receiving_pallet_scans. Staging is NOT inventory: no lot, balance or ledger row
-- exists until the line commits. A pallet that cannot be placed leaves the line open.
--
-- Contents:
--   * issue_pallet_id(): DB-sequence Pallet ID, DSGC-PLT-YYYYMMDD-NNNNNN (Manila date).
--   * receiving_location_usable(): definer helper (locations is read-restricted), destination-aware.
--   * receiving_pallet_scans: staging, with column-pinning triggers.
--   * receiving_line_commits: idempotency record, forgery-proof via a deferred
--     constraint trigger.
--   * receiving_lot_groups: scan_* policies (WITH CHECK) + pinning trigger.
--   * wrr_items guard: scan-only holders cannot change expected_qty / committed_at.
--
-- Trigger functions that skip checks for trusted operator roles follow 0079:
-- every role except postgres, service_role, supabase_admin and superusers is
-- treated as an API role. SECURITY DEFINER functions owned by postgres see
-- current_user = postgres, so they perform their own has_permission checks and
-- never rely on current_user to detect API callers.

CREATE SEQUENCE IF NOT EXISTS public.pallet_id_seq AS bigint;
--> statement-breakpoint
REVOKE ALL ON SEQUENCE public.pallet_id_seq FROM PUBLIC;
--> statement-breakpoint

-- SECURITY DEFINER so API roles never need privileges on the sequence. Owner is
-- postgres (set below); because the owner role skips the pallet guards, the
-- capability check is done here, not left to a caller-side guard.
CREATE OR REPLACE FUNCTION public.issue_pallet_id()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id text;
BEGIN
  IF NOT (rbac_internal.has_permission('receiving', 'scan', 'global')
          OR rbac_internal.has_permission('receiving', 'confirm', 'global')) THEN
    RAISE EXCEPTION 'receiving.scan or receiving.confirm is required to issue a pallet id'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  v_id := 'DSGC-PLT-'
    || to_char((now() AT TIME ZONE 'Asia/Manila')::date, 'YYYYMMDD')
    || '-' || lpad(nextval('public.pallet_id_seq')::text, 6, '0');
  -- Remember what this transaction was issued, so receiving_pallet_scans can
  -- refuse a client-chosen Pallet ID (R-PL-1: only the server issues them).
  PERFORM set_config('wims.issued_pallet_ids',
    COALESCE(NULLIF(current_setting('wims.issued_pallet_ids', true), ''), ',') || v_id || ',', true);
  RETURN v_id;
END;
$$;
--> statement-breakpoint

-- auth.uid() through a definer helper: API roles are not guaranteed USAGE on
-- the auth schema (the repo's other policies route identity through definer
-- helpers for the same reason). NULL when there is no user claim (trusted
-- operator connections).
CREATE OR REPLACE FUNCTION public.receiving_actor_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$ SELECT auth.uid() $fn$;
--> statement-breakpoint

-- Position validity for a staged pallet, by the destination of its lot group:
-- storage -> an active storage-zone, storage-type location; inspection -> an
-- active inspection-type location; missing (or no group) -> never. locations is
-- read-restricted, so API callers use this definer helper.
DROP FUNCTION IF EXISTS public.receiving_location_usable(uuid);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.receiving_location_usable(p_location_id uuid, p_lot_group_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT (rbac_internal.has_permission('receiving', 'scan', 'global')
          OR rbac_internal.has_permission('receiving', 'confirm', 'global')) THEN
    RAISE EXCEPTION 'receiving.scan or receiving.confirm is required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN EXISTS (
    SELECT 1
    FROM public.locations l
    JOIN public.receiving_lot_groups g ON g.id = p_lot_group_id
    WHERE l.id = p_location_id AND l.is_active
      AND ((g.destination = 'storage' AND l.zone = 'storage' AND l.location_type = 'storage')
           OR (g.destination = 'inspection' AND l.location_type = 'inspection'))
  );
END;
$$;
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- receiving_lot_groups: composite-FK target and column pinning.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'receiving_lot_groups_id_line_unique') THEN
    ALTER TABLE public.receiving_lot_groups
      ADD CONSTRAINT receiving_lot_groups_id_line_unique UNIQUE (id, wrr_item_id);
  END IF;
END $$;
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS public.receiving_pallet_scans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wrr_item_id uuid NOT NULL REFERENCES public.wrr_items(id) ON DELETE CASCADE,
  lot_group_id uuid NOT NULL,
  pallet_id text NOT NULL,
  external_reference text,
  carton_count integer NOT NULL,
  parent_scan_id uuid REFERENCES public.receiving_pallet_scans(id) ON DELETE RESTRICT,
  location_id uuid REFERENCES public.locations(id),
  placed_by uuid REFERENCES public.user_profiles(id),
  placed_at timestamptz,
  status text NOT NULL DEFAULT 'staged',
  committed_pallet_uuid uuid REFERENCES public.pallets(id),
  counted_by uuid REFERENCES public.user_profiles(id),
  counted_at timestamptz NOT NULL DEFAULT now(),
  client_request_id uuid,
  split_request_id uuid,
  split_ordinal integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT receiving_pallet_scans_carton_count_positive CHECK (carton_count > 0),
  CONSTRAINT receiving_pallet_scans_status_check CHECK (status IN ('staged', 'committed')),
  CONSTRAINT receiving_pallet_scans_no_self_parent CHECK (parent_scan_id IS NULL OR parent_scan_id <> id)
);
--> statement-breakpoint

-- Columns added after the first draft of this file (idempotent re-apply).
ALTER TABLE public.receiving_pallet_scans ADD COLUMN IF NOT EXISTS counted_at timestamptz NOT NULL DEFAULT now();
--> statement-breakpoint
ALTER TABLE public.receiving_pallet_scans ADD COLUMN IF NOT EXISTS client_request_id uuid;
--> statement-breakpoint
ALTER TABLE public.receiving_pallet_scans ADD COLUMN IF NOT EXISTS split_request_id uuid;
--> statement-breakpoint
ALTER TABLE public.receiving_pallet_scans ADD COLUMN IF NOT EXISTS split_ordinal integer;
--> statement-breakpoint

-- Same blank normalisation as pallets (0079): tab, newline, CR and NBSP count as blank.
ALTER TABLE public.receiving_pallet_scans DROP CONSTRAINT IF EXISTS receiving_pallet_scans_pallet_id_nonblank;
--> statement-breakpoint
ALTER TABLE public.receiving_pallet_scans ADD CONSTRAINT receiving_pallet_scans_pallet_id_nonblank
  CHECK (lower(regexp_replace(pallet_id, '^[\s ]+|[\s ]+$', '', 'g')) <> '');
--> statement-breakpoint

-- The lot group must belong to the same WRR line as the scan.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'receiving_pallet_scans_lot_group_line_fk') THEN
    ALTER TABLE public.receiving_pallet_scans
      ADD CONSTRAINT receiving_pallet_scans_lot_group_line_fk
      FOREIGN KEY (lot_group_id, wrr_item_id)
      REFERENCES public.receiving_lot_groups (id, wrr_item_id) ON DELETE CASCADE;
  END IF;
END $$;
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'receiving_pallet_scans_split_shape') THEN
    ALTER TABLE public.receiving_pallet_scans
      ADD CONSTRAINT receiving_pallet_scans_split_shape
      CHECK ((split_request_id IS NULL) = (split_ordinal IS NULL)
             AND (split_request_id IS NULL OR parent_scan_id IS NOT NULL));
  END IF;
END $$;
--> statement-breakpoint

COMMENT ON TABLE public.receiving_pallet_scans IS
  'Pre-commit staging of pallets counted on a WRR line (scan-per-pallet, blind count). Not inventory. Rows become public.pallets at the line placement-confirmation commit.';
--> statement-breakpoint

-- R-SP-2: a Pallet ID can be scanned once. Same normalisation as pallets (0079).
DROP INDEX IF EXISTS public.receiving_pallet_scans_pallet_id_unique;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS receiving_pallet_scans_pallet_id_normalised_unique
  ON public.receiving_pallet_scans (lower(regexp_replace(pallet_id, '^[\s ]+|[\s ]+$', '', 'g')));
--> statement-breakpoint
-- Retry safety: one count per client request id per line; one child per split request + ordinal.
CREATE UNIQUE INDEX IF NOT EXISTS receiving_pallet_scans_client_request_unique
  ON public.receiving_pallet_scans (wrr_item_id, client_request_id) WHERE client_request_id IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS receiving_pallet_scans_split_request_unique
  ON public.receiving_pallet_scans (wrr_item_id, split_request_id, split_ordinal) WHERE split_request_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS receiving_pallet_scans_line_idx ON public.receiving_pallet_scans (wrr_item_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS receiving_pallet_scans_group_idx ON public.receiving_pallet_scans (lot_group_id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS receiving_pallet_scans_location_idx
  ON public.receiving_pallet_scans (location_id) WHERE location_id IS NOT NULL;
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- receiving_pallet_scans insert guard (SECURITY INVOKER; API roles only for
-- identity checks, shape checks for everyone).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.receiving_pallet_scans_insert_guard()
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
  parent_row public.receiving_pallet_scans%ROWTYPE;
BEGIN
  -- API roles only: trusted operator connections (backfill, repair) may load
  -- history rows directly.
  IF api_role THEN
    IF NEW.status <> 'staged' THEN
      RAISE EXCEPTION 'a pallet scan must be inserted as staged' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.committed_pallet_uuid IS NOT NULL OR NEW.location_id IS NOT NULL
       OR NEW.placed_by IS NOT NULL OR NEW.placed_at IS NOT NULL THEN
      RAISE EXCEPTION 'a new pallet scan has no position and is not committed' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.counted_by IS DISTINCT FROM public.receiving_actor_id() THEN
      RAISE EXCEPTION 'counted_by must be the signed-in user' USING ERRCODE = 'insufficient_privilege';
    END IF;
    -- Only an ID issued by issue_pallet_id() in THIS transaction is accepted.
    -- Vendor or pre-printed labels belong in external_reference.
    IF position(',' || upper(btrim(NEW.pallet_id)) || ',' IN COALESCE(current_setting('wims.issued_pallet_ids', true), '')) = 0 THEN
      RAISE EXCEPTION 'pallet_id must be issued by the system (issue_pallet_id) in this transaction'
        USING ERRCODE = 'check_violation';
    END IF;
    NEW.counted_at := now();
    NEW.created_at := now();
  END IF;
  IF NEW.parent_scan_id IS NOT NULL THEN
    SELECT * INTO parent_row FROM public.receiving_pallet_scans WHERE id = NEW.parent_scan_id;
    IF NOT FOUND OR parent_row.wrr_item_id <> NEW.wrr_item_id
       OR parent_row.lot_group_id <> NEW.lot_group_id THEN
      RAISE EXCEPTION 'a child scan must belong to the same line and lot group as its staged parent'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS receiving_pallet_scans_a_insert_guard ON public.receiving_pallet_scans;
--> statement-breakpoint
CREATE TRIGGER receiving_pallet_scans_a_insert_guard
  BEFORE INSERT ON public.receiving_pallet_scans
  FOR EACH ROW EXECUTE FUNCTION public.receiving_pallet_scans_insert_guard();
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- receiving_pallet_scans update guard.
--   Immutable (every role): id, wrr_item_id, lot_group_id, pallet_id,
--     external_reference, parent_scan_id, counted_by, counted_at, created_at,
--     client_request_id, split_request_id, split_ordinal.
--   Committed rows are read-only history.
--   status staged -> committed is the commit path: receiving.confirm, the line
--     must already be claimed (wrr_items.committed_at set), committed_pallet_uuid
--     is set only with that change and must reference this line's pallet with the
--     same Pallet ID; a pallet in a non-Missing lot group needs one.
--   location_id may change only while staged, to an existing active location
--     (staging validity beyond that is re-checked at commit), and then placed_by
--     must be the signed-in user. placed_by/placed_at change only with location_id.
--   carton_count may change while staged (split remainder, discard return).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.receiving_pallet_scans_update_guard()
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
  line_committed timestamptz;
  group_dest text;
BEGIN
  IF OLD.status <> 'staged' THEN
    RAISE EXCEPTION 'a committed pallet scan is read-only history' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.wrr_item_id IS DISTINCT FROM OLD.wrr_item_id
     OR NEW.lot_group_id IS DISTINCT FROM OLD.lot_group_id
     OR NEW.pallet_id IS DISTINCT FROM OLD.pallet_id
     OR NEW.external_reference IS DISTINCT FROM OLD.external_reference
     OR NEW.parent_scan_id IS DISTINCT FROM OLD.parent_scan_id
     OR NEW.counted_by IS DISTINCT FROM OLD.counted_by
     OR NEW.counted_at IS DISTINCT FROM OLD.counted_at
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.client_request_id IS DISTINCT FROM OLD.client_request_id
     OR NEW.split_request_id IS DISTINCT FROM OLD.split_request_id
     OR NEW.split_ordinal IS DISTINCT FROM OLD.split_ordinal THEN
    RAISE EXCEPTION 'pallet scan identity columns are immutable' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status <> 'committed' THEN
      RAISE EXCEPTION 'a pallet scan can only move from staged to committed' USING ERRCODE = 'check_violation';
    END IF;
    IF api_role AND NOT rbac_internal.has_permission('receiving', 'confirm', 'global') THEN
      RAISE EXCEPTION 'receiving.confirm is required to commit a pallet scan' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NEW.location_id IS DISTINCT FROM OLD.location_id
       OR NEW.carton_count IS DISTINCT FROM OLD.carton_count
       OR NEW.placed_by IS DISTINCT FROM OLD.placed_by
       OR NEW.placed_at IS DISTINCT FROM OLD.placed_at THEN
      RAISE EXCEPTION 'the commit cannot also change position or count' USING ERRCODE = 'check_violation';
    END IF;
    SELECT wi.committed_at INTO line_committed FROM public.wrr_items wi WHERE wi.id = OLD.wrr_item_id;
    IF line_committed IS NULL THEN
      RAISE EXCEPTION 'the line must be committed before its pallet scans are' USING ERRCODE = 'check_violation';
    END IF;
    SELECT g.destination INTO group_dest FROM public.receiving_lot_groups g WHERE g.id = OLD.lot_group_id;
    IF NEW.committed_pallet_uuid IS NULL THEN
      IF group_dest IS DISTINCT FROM 'missing' THEN
        RAISE EXCEPTION 'a received pallet scan must reference its pallet' USING ERRCODE = 'check_violation';
      END IF;
    ELSIF NOT EXISTS (
      SELECT 1 FROM public.pallets p
      WHERE p.id = NEW.committed_pallet_uuid
        AND p.wrr_item_id = OLD.wrr_item_id
        AND lower(btrim(p.pallet_id)) = lower(btrim(OLD.pallet_id))
    ) THEN
      RAISE EXCEPTION 'committed_pallet_uuid must reference this line''s pallet with the same Pallet ID'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  -- status unchanged (still staged).
  IF NEW.committed_pallet_uuid IS DISTINCT FROM OLD.committed_pallet_uuid THEN
    RAISE EXCEPTION 'committed_pallet_uuid is set only by the commit' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.location_id IS DISTINCT FROM OLD.location_id THEN
    IF NEW.location_id IS NULL THEN
      RAISE EXCEPTION 'a staged position cannot be cleared here' USING ERRCODE = 'check_violation';
    END IF;
    IF api_role THEN
      -- locations is read-restricted, so API callers use the definer helper. The
      -- position type must match the pallet's lot group destination.
      IF NOT public.receiving_location_usable(NEW.location_id, OLD.lot_group_id) THEN
        RAISE EXCEPTION 'the position does not exist, is not active, or does not suit the destination'
          USING ERRCODE = 'check_violation';
      END IF;
      IF NEW.placed_by IS DISTINCT FROM public.receiving_actor_id() THEN
        RAISE EXCEPTION 'placed_by must be the signed-in user' USING ERRCODE = 'insufficient_privilege';
      END IF;
      IF NEW.placed_at IS NULL THEN
        RAISE EXCEPTION 'placed_at is required when a position is set' USING ERRCODE = 'check_violation';
      END IF;
    ELSIF NOT EXISTS (
      SELECT 1 FROM public.locations l JOIN public.receiving_lot_groups g ON g.id = OLD.lot_group_id
      WHERE l.id = NEW.location_id AND l.is_active
        AND ((g.destination = 'storage' AND l.zone = 'storage' AND l.location_type = 'storage')
             OR (g.destination = 'inspection' AND l.location_type = 'inspection'))
    ) THEN
      RAISE EXCEPTION 'the position does not exist, is not active, or does not suit the destination'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.placed_by IS DISTINCT FROM OLD.placed_by OR NEW.placed_at IS DISTINCT FROM OLD.placed_at THEN
    RAISE EXCEPTION 'placed_by and placed_at change only with the position' USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS receiving_pallet_scans_b_update_guard ON public.receiving_pallet_scans;
--> statement-breakpoint
CREATE TRIGGER receiving_pallet_scans_b_update_guard
  BEFORE UPDATE ON public.receiving_pallet_scans
  FOR EACH ROW EXECUTE FUNCTION public.receiving_pallet_scans_update_guard();
--> statement-breakpoint

ALTER TABLE public.receiving_pallet_scans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receiving_pallet_scans FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS receiving_pallet_scans_select ON public.receiving_pallet_scans;
--> statement-breakpoint
CREATE POLICY receiving_pallet_scans_select ON public.receiving_pallet_scans
  FOR SELECT TO authenticated
  USING (
    rbac_internal.has_permission('receiving', 'view', 'global')
    OR rbac_internal.has_permission('receiving', 'scan', 'global')
    OR rbac_internal.has_permission('receiving', 'confirm', 'global')
  );
--> statement-breakpoint

DROP POLICY IF EXISTS receiving_pallet_scans_insert ON public.receiving_pallet_scans;
--> statement-breakpoint
CREATE POLICY receiving_pallet_scans_insert ON public.receiving_pallet_scans
  FOR INSERT TO authenticated
  WITH CHECK (
    (rbac_internal.has_permission('receiving', 'scan', 'global')
     OR rbac_internal.has_permission('receiving', 'confirm', 'global'))
    AND status = 'staged'
    AND committed_pallet_uuid IS NULL
    AND location_id IS NULL
    AND counted_by = public.receiving_actor_id()
    AND EXISTS (
      SELECT 1 FROM public.wrr_items wi
      JOIN public.wrr_documents wd ON wd.id = wi.wrr_id
      WHERE wi.id = wrr_item_id AND wi.committed_at IS NULL AND wd.status = 'receiving_in_progress'
    )
  );
--> statement-breakpoint

-- Updates: count/split/placement while the line is open and the row is staged
-- (scan or confirm), and the committed marker (confirm only; the line is already
-- claimed in the same transaction so the line-open predicate cannot apply to it).
DROP POLICY IF EXISTS receiving_pallet_scans_update ON public.receiving_pallet_scans;
--> statement-breakpoint
CREATE POLICY receiving_pallet_scans_update ON public.receiving_pallet_scans
  FOR UPDATE TO authenticated
  USING (
    status = 'staged'
    AND (rbac_internal.has_permission('receiving', 'scan', 'global')
         OR rbac_internal.has_permission('receiving', 'confirm', 'global'))
    AND EXISTS (
      SELECT 1 FROM public.wrr_items wi
      JOIN public.wrr_documents wd ON wd.id = wi.wrr_id
      WHERE wi.id = receiving_pallet_scans.wrr_item_id AND wd.status = 'receiving_in_progress'
    )
  )
  WITH CHECK (
    (status = 'staged'
     AND (rbac_internal.has_permission('receiving', 'scan', 'global')
          OR rbac_internal.has_permission('receiving', 'confirm', 'global'))
     AND committed_pallet_uuid IS NULL)
    OR (status = 'committed' AND rbac_internal.has_permission('receiving', 'confirm', 'global'))
  );
--> statement-breakpoint

-- Discarding a mis-scanned pallet before commit. Committed rows are history.
DROP POLICY IF EXISTS receiving_pallet_scans_delete ON public.receiving_pallet_scans;
--> statement-breakpoint
CREATE POLICY receiving_pallet_scans_delete ON public.receiving_pallet_scans
  FOR DELETE TO authenticated
  USING (
    status = 'staged'
    AND (rbac_internal.has_permission('receiving', 'scan', 'global')
         OR rbac_internal.has_permission('receiving', 'confirm', 'global'))
    AND EXISTS (
      SELECT 1 FROM public.wrr_items wi
      JOIN public.wrr_documents wd ON wd.id = wi.wrr_id
      WHERE wi.id = receiving_pallet_scans.wrr_item_id
        AND wi.committed_at IS NULL AND wd.status = 'receiving_in_progress'
    )
  );
--> statement-breakpoint

REVOKE ALL ON public.receiving_pallet_scans FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON public.receiving_pallet_scans FROM anon;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON public.receiving_pallet_scans TO authenticated;
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- receiving_line_commits: idempotency record, one row per committed line.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.receiving_line_commits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wrr_item_id uuid NOT NULL REFERENCES public.wrr_items(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL,
  result jsonb NOT NULL,
  committed_by uuid NOT NULL REFERENCES public.user_profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT receiving_line_commits_key_nonblank CHECK (btrim(idempotency_key) <> ''),
  CONSTRAINT receiving_line_commits_result_object CHECK (jsonb_typeof(result) = 'object'),
  CONSTRAINT receiving_line_commits_line_unique UNIQUE (wrr_item_id),
  CONSTRAINT receiving_line_commits_key_unique UNIQUE (idempotency_key)
);
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'receiving_line_commits_result_object') THEN
    ALTER TABLE public.receiving_line_commits
      ADD CONSTRAINT receiving_line_commits_result_object CHECK (jsonb_typeof(result) = 'object');
  END IF;
END $$;
--> statement-breakpoint

-- Unforgeable: checked when the transaction commits (deferred), so a standalone
-- insert fails unless the SAME transaction also claimed the line
-- (wrr_items.committed_at set by an update made in this transaction).
-- SECURITY DEFINER (owner postgres) because the check must read wrr_items
-- whatever the caller's read grants are; the identity check uses public.receiving_actor_id(),
-- which is NULL only for trusted operator connections without a user claim.
CREATE OR REPLACE FUNCTION public.receiving_line_commits_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  has_lot boolean;
  has_discrepancy boolean;
  has_stock_group boolean;
BEGIN
  IF public.receiving_actor_id() IS NOT NULL AND NEW.committed_by IS DISTINCT FROM public.receiving_actor_id() THEN
    RAISE EXCEPTION 'committed_by must be the signed-in user' USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- 1. The line must have made the real NULL -> value committed_at transition in
  --    THIS transaction (marker written by wrr_items_receiving_guard), and still
  --    be committed.
  IF current_setting('wims.claim_' || replace(NEW.wrr_item_id::text, '-', ''), true)
       IS DISTINCT FROM pg_current_xact_id()::text
     OR NOT EXISTS (SELECT 1 FROM public.wrr_items wi WHERE wi.id = NEW.wrr_item_id AND wi.committed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'a line commit record can only be written by the commit that claims the line'
      USING ERRCODE = 'check_violation';
  END IF;
  -- 2. The commit must have produced its effects in this transaction: a lot for
  --    the line, or - when the line has only Missing groups and so creates no
  --    stock - a shortage (receiving_discrepancies) row and no Storage or
  --    Inspection group.
  SELECT EXISTS (SELECT 1 FROM public.lots l WHERE l.wrr_item_id = NEW.wrr_item_id AND l.xmin = pg_current_xact_id()::xid)
    INTO has_lot;
  IF NOT has_lot THEN
    SELECT EXISTS (SELECT 1 FROM public.receiving_discrepancies d
                   WHERE d.wrr_item_id = NEW.wrr_item_id AND d.xmin = pg_current_xact_id()::xid)
      INTO has_discrepancy;
    SELECT EXISTS (SELECT 1 FROM public.receiving_lot_groups g
                   WHERE g.wrr_item_id = NEW.wrr_item_id AND g.destination <> 'missing')
      INTO has_stock_group;
    IF NOT has_discrepancy OR has_stock_group THEN
      RAISE EXCEPTION 'a line commit record needs the commit''s lots (or, for Missing-only lines, its shortage record)'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS receiving_line_commits_guard ON public.receiving_line_commits;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER receiving_line_commits_guard
  AFTER INSERT ON public.receiving_line_commits
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.receiving_line_commits_guard();
--> statement-breakpoint

ALTER TABLE public.receiving_line_commits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receiving_line_commits FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS receiving_line_commits_select ON public.receiving_line_commits;
--> statement-breakpoint
CREATE POLICY receiving_line_commits_select ON public.receiving_line_commits
  FOR SELECT TO authenticated
  USING (
    rbac_internal.has_permission('receiving', 'view', 'global')
    OR rbac_internal.has_permission('receiving', 'confirm', 'global')
  );
--> statement-breakpoint

DROP POLICY IF EXISTS receiving_line_commits_insert ON public.receiving_line_commits;
--> statement-breakpoint
CREATE POLICY receiving_line_commits_insert ON public.receiving_line_commits
  FOR INSERT TO authenticated
  WITH CHECK (
    rbac_internal.has_permission('receiving', 'confirm', 'global')
    AND committed_by = public.receiving_actor_id()
  );
--> statement-breakpoint

REVOKE ALL ON public.receiving_line_commits FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON public.receiving_line_commits FROM anon;
--> statement-breakpoint
GRANT SELECT, INSERT ON public.receiving_line_commits TO authenticated;
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- receiving_lot_groups: scan holders maintain groups while counting (0077
-- required receiving.confirm). Policies are permissive and OR with 0077's, so
-- the column rules live in a trigger that applies to every API role.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS receiving_lot_groups_scan_insert ON public.receiving_lot_groups;
--> statement-breakpoint
CREATE POLICY receiving_lot_groups_scan_insert ON public.receiving_lot_groups
  FOR INSERT TO authenticated
  WITH CHECK (
    rbac_internal.has_permission('receiving', 'scan', 'global')
    AND created_by = public.receiving_actor_id()
    AND EXISTS (
      SELECT 1 FROM public.wrr_items wi
      JOIN public.wrr_documents wd ON wd.id = wi.wrr_id
      WHERE wi.id = wrr_item_id AND wi.committed_at IS NULL AND wd.status = 'receiving_in_progress'
    )
  );
--> statement-breakpoint
DROP POLICY IF EXISTS receiving_lot_groups_scan_update ON public.receiving_lot_groups;
--> statement-breakpoint
CREATE POLICY receiving_lot_groups_scan_update ON public.receiving_lot_groups
  FOR UPDATE TO authenticated
  USING (
    rbac_internal.has_permission('receiving', 'scan', 'global')
    AND EXISTS (
      SELECT 1 FROM public.wrr_items wi
      JOIN public.wrr_documents wd ON wd.id = wi.wrr_id
      WHERE wi.id = receiving_lot_groups.wrr_item_id AND wi.committed_at IS NULL AND wd.status = 'receiving_in_progress'
    )
  )
  WITH CHECK (
    rbac_internal.has_permission('receiving', 'scan', 'global')
    AND EXISTS (
      SELECT 1 FROM public.wrr_items wi
      JOIN public.wrr_documents wd ON wd.id = wi.wrr_id
      WHERE wi.id = receiving_lot_groups.wrr_item_id AND wi.committed_at IS NULL AND wd.status = 'receiving_in_progress'
    )
  );
--> statement-breakpoint
DROP POLICY IF EXISTS receiving_lot_groups_scan_delete ON public.receiving_lot_groups;
--> statement-breakpoint
CREATE POLICY receiving_lot_groups_scan_delete ON public.receiving_lot_groups
  FOR DELETE TO authenticated
  USING (
    rbac_internal.has_permission('receiving', 'scan', 'global')
    AND EXISTS (
      SELECT 1 FROM public.wrr_items wi
      JOIN public.wrr_documents wd ON wd.id = wi.wrr_id
      WHERE wi.id = receiving_lot_groups.wrr_item_id AND wi.committed_at IS NULL AND wd.status = 'receiving_in_progress'
    )
  );
--> statement-breakpoint

-- Pinning: wrr_item_id, created_at and created_by are immutable for everyone.
-- A destination change (for example to 'missing') needs receiving.confirm; the
-- stricter option of the two considered (the other was "only when the group has
-- no staged scans"). Scan-only holders may change carton_count, quantity and
-- lot_number while the line is open.
CREATE OR REPLACE FUNCTION public.receiving_lot_groups_update_guard()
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
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.wrr_item_id IS DISTINCT FROM OLD.wrr_item_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'lot group identity columns are immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.destination IS DISTINCT FROM OLD.destination
     AND api_role AND NOT rbac_internal.has_permission('receiving', 'confirm', 'global') THEN
    RAISE EXCEPTION 'receiving.confirm is required to change a lot group destination'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

-- created_by is pinned on insert for every API role (0077's confirm policy does
-- not check it).
CREATE OR REPLACE FUNCTION public.receiving_lot_groups_insert_guard()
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
  IF api_role THEN
    IF NEW.created_by IS DISTINCT FROM public.receiving_actor_id() THEN
      RAISE EXCEPTION 'created_by must be the signed-in user' USING ERRCODE = 'insufficient_privilege';
    END IF;
    -- Scan-only holders may open Storage or Inspection groups; Missing needs confirm.
    IF NEW.destination = 'missing' AND NOT rbac_internal.has_permission('receiving', 'confirm', 'global') THEN
      RAISE EXCEPTION 'receiving.confirm is required to open a Missing lot group'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS receiving_lot_groups_insert_guard ON public.receiving_lot_groups;
--> statement-breakpoint
CREATE TRIGGER receiving_lot_groups_insert_guard
  BEFORE INSERT ON public.receiving_lot_groups
  FOR EACH ROW EXECUTE FUNCTION public.receiving_lot_groups_insert_guard();
--> statement-breakpoint

-- Deleting a group that still has staged scans needs receiving.confirm.
CREATE OR REPLACE FUNCTION public.receiving_lot_groups_delete_guard()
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
  IF api_role AND NOT rbac_internal.has_permission('receiving', 'confirm', 'global')
     AND EXISTS (SELECT 1 FROM public.receiving_pallet_scans sc
                 WHERE sc.lot_group_id = OLD.id AND sc.status = 'staged') THEN
    RAISE EXCEPTION 'receiving.confirm is required to delete a lot group that has counted pallets'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN OLD;
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS receiving_lot_groups_delete_guard ON public.receiving_lot_groups;
--> statement-breakpoint
CREATE TRIGGER receiving_lot_groups_delete_guard
  BEFORE DELETE ON public.receiving_lot_groups
  FOR EACH ROW EXECUTE FUNCTION public.receiving_lot_groups_delete_guard();
--> statement-breakpoint

DROP TRIGGER IF EXISTS receiving_lot_groups_update_guard ON public.receiving_lot_groups;
--> statement-breakpoint
CREATE TRIGGER receiving_lot_groups_update_guard
  BEFORE UPDATE ON public.receiving_lot_groups
  FOR EACH ROW EXECUTE FUNCTION public.receiving_lot_groups_update_guard();
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- wrr_items: 0012's UPDATE policy has no column restrictions. Without touching
-- it, keep scan-only holders from rewriting the control total or claiming a
-- line as committed directly. Everything else behaves as before.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.wrr_items_receiving_guard()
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
  core_changed boolean;
  is_confirm boolean;
BEGIN
  -- committed_at is write-once for everyone (never cleared, never changed).
  IF OLD.committed_at IS NOT NULL AND NEW.committed_at IS DISTINCT FROM OLD.committed_at THEN
    RAISE EXCEPTION 'committed_at cannot be changed once a line is committed' USING ERRCODE = 'check_violation';
  END IF;
  -- The real claim transition: remembered for this transaction and line so
  -- receiving_line_commits can require it.
  IF OLD.committed_at IS NULL AND NEW.committed_at IS NOT NULL THEN
    PERFORM set_config('wims.claim_' || replace(NEW.id::text, '-', ''), pg_current_xact_id()::text, true);
  END IF;

  IF api_role THEN
    -- Columns that feed the receiving commit.
    core_changed := NEW.wrr_id IS DISTINCT FROM OLD.wrr_id
      OR NEW.item_id IS DISTINCT FROM OLD.item_id
      OR NEW.lot_number IS DISTINCT FROM OLD.lot_number
      OR NEW.unit_cbm IS DISTINCT FROM OLD.unit_cbm
      OR NEW.expiry_date IS DISTINCT FROM OLD.expiry_date
      OR NEW.manufacture_date IS DISTINCT FROM OLD.manufacture_date
      OR NEW.expected_qty IS DISTINCT FROM OLD.expected_qty
      OR NEW.uom IS DISTINCT FROM OLD.uom;
    -- A committed line is read-only for API roles, confirm holders included.
    IF OLD.committed_at IS NOT NULL
       AND (core_changed OR NEW.disposition IS DISTINCT FROM OLD.disposition
            OR NEW.scanned_qty IS DISTINCT FROM OLD.scanned_qty) THEN
      RAISE EXCEPTION 'a committed receiving line is read-only' USING ERRCODE = 'check_violation';
    END IF;
    is_confirm := rbac_internal.has_permission('receiving', 'confirm', 'global');
    -- While open: scan-only holders may only advance scanned_qty (legacy scan
    -- path); everything else, and claiming the line, needs receiving.confirm.
    IF NOT is_confirm
       AND (core_changed
            OR NEW.disposition IS DISTINCT FROM OLD.disposition
            OR NEW.committed_at IS DISTINCT FROM OLD.committed_at
            OR NEW.scanned_qty < OLD.scanned_qty) THEN
      RAISE EXCEPTION 'receiving.confirm is required to change this receiving line'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS wrr_items_receiving_guard ON public.wrr_items;
--> statement-breakpoint
CREATE TRIGGER wrr_items_receiving_guard
  BEFORE UPDATE ON public.wrr_items
  FOR EACH ROW EXECUTE FUNCTION public.wrr_items_receiving_guard();
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Function hygiene and ownership (mirrors 0079). Definer functions must be owned
-- by postgres (BYPASSRLS on Supabase) so they read under FORCE RLS; the sequence
-- needs USAGE for that owner. No direct EXECUTE for API roles on trigger
-- functions; issue_pallet_id() is the one API-callable function here.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  fn text;
  r text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'public.receiving_pallet_scans_insert_guard()',
    'public.receiving_pallet_scans_update_guard()',
    'public.receiving_line_commits_guard()',
    'public.receiving_lot_groups_update_guard()',
    'public.receiving_lot_groups_insert_guard()',
    'public.receiving_lot_groups_delete_guard()',
    'public.wrr_items_receiving_guard()',
    'public.receiving_location_usable(uuid, uuid)',
    'public.receiving_actor_id()',
    'public.issue_pallet_id()'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', fn, r);
      END IF;
    END LOOP;
  END LOOP;

  -- Invoker trigger functions are called by the trigger machinery, which needs
  -- no EXECUTE grant. Definer helpers called from other functions, and
  -- issue_pallet_id(), are granted to authenticated explicitly.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.issue_pallet_id() TO authenticated;
    GRANT EXECUTE ON FUNCTION public.receiving_location_usable(uuid, uuid) TO authenticated;
    GRANT EXECUTE ON FUNCTION public.receiving_actor_id() TO authenticated;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') THEN
    FOREACH fn IN ARRAY ARRAY[
      'public.receiving_line_commits_guard()',
      'public.receiving_location_usable(uuid, uuid)',
      'public.receiving_actor_id()',
      'public.issue_pallet_id()'
    ] LOOP
      EXECUTE format('ALTER FUNCTION %s OWNER TO postgres', fn);
    END LOOP;
    GRANT USAGE, SELECT ON SEQUENCE public.pallet_id_seq TO postgres;
  END IF;
END $$;
--> statement-breakpoint

-- Deploy-time assertion (same as 0079): SECURITY DEFINER functions here read
-- locations/wrr_items under FORCE RLS, so their owner must be a superuser or a
-- BYPASSRLS role. Fail the migration loudly rather than fail open.
DO $$
DECLARE
  fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'public.receiving_line_commits_guard()',
    'public.receiving_location_usable(uuid, uuid)',
    'public.receiving_actor_id()',
    'public.issue_pallet_id()'
  ] LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_proc p
      JOIN pg_roles r ON r.oid = p.proowner
      WHERE p.oid = fn::regprocedure AND (r.rolsuper OR r.rolbypassrls)
    ) THEN
      RAISE EXCEPTION '% must be owned by a superuser or BYPASSRLS role (found a plain owner); it would fail open under FORCE RLS', fn;
    END IF;
  END LOOP;
END $$;

-- Spec 07 amendment (2026-12-17): one original pallet/QR may have its
-- cartons digitally allocated to multiple storage locations. These tables are
-- placement/provenance records, not a second inventory quantity ledger.
--
-- The draft relation deliberately permits partial totals while Step 2 is being
-- edited. The receiving commit transaction must lock the draft/content rows,
-- conserve every content row exactly, and insert the committed rows atomically
-- with pallet_contents, balances, transactions and inventory_units.
BEGIN;

CREATE TABLE IF NOT EXISTS public.receiving_pallet_draft_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_id uuid NOT NULL REFERENCES public.receiving_pallet_drafts(id) ON DELETE RESTRICT,
  draft_content_id uuid NOT NULL REFERENCES public.receiving_pallet_draft_contents(id) ON DELETE RESTRICT,
  wrr_item_id uuid NOT NULL REFERENCES public.wrr_items(id) ON DELETE RESTRICT,
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  item_code varchar(100) NOT NULL,
  lot_number varchar(100) NOT NULL,
  location_id uuid NOT NULL REFERENCES public.locations(id) ON DELETE RESTRICT,
  carton_count integer NOT NULL,
  quantity integer NOT NULL,
  spq_snapshot integer NOT NULL,
  unit_cbm numeric(10,4) NOT NULL,
  created_by_user_id uuid NOT NULL REFERENCES public.user_profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT receiving_pallet_draft_allocations_lot_nonblank CHECK (btrim(lot_number) <> ''),
  CONSTRAINT receiving_pallet_draft_allocations_carton_count_positive CHECK (carton_count > 0),
  CONSTRAINT receiving_pallet_draft_allocations_quantity_positive CHECK (quantity > 0),
  CONSTRAINT receiving_pallet_draft_allocations_spq_positive CHECK (spq_snapshot > 0),
  CONSTRAINT receiving_pallet_draft_allocations_unit_cbm_positive CHECK (unit_cbm > 0),
  CONSTRAINT receiving_pallet_draft_allocations_quantity_matches_spq
    CHECK (quantity = carton_count * spq_snapshot),
  CONSTRAINT receiving_pallet_draft_allocations_destination_unique
    UNIQUE (draft_id, draft_content_id, location_id)
);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS receiving_pallet_draft_allocations_draft_idx
  ON public.receiving_pallet_draft_allocations (draft_id, created_at);
CREATE INDEX IF NOT EXISTS receiving_pallet_draft_allocations_location_idx
  ON public.receiving_pallet_draft_allocations (location_id);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS public.pallet_location_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_allocation_id uuid NOT NULL REFERENCES public.receiving_pallet_draft_allocations(id) ON DELETE RESTRICT,
  draft_id uuid NOT NULL REFERENCES public.receiving_pallet_drafts(id) ON DELETE RESTRICT,
  pallet_uuid uuid NOT NULL REFERENCES public.pallets(id) ON DELETE RESTRICT,
  pallet_content_id uuid NOT NULL REFERENCES public.pallet_contents(id) ON DELETE RESTRICT,
  wrr_item_id uuid NOT NULL REFERENCES public.wrr_items(id) ON DELETE RESTRICT,
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  item_code varchar(100) NOT NULL,
  lot_id uuid NOT NULL REFERENCES public.lots(id) ON DELETE RESTRICT,
  lot_number varchar(100) NOT NULL,
  location_id uuid NOT NULL REFERENCES public.locations(id) ON DELETE RESTRICT,
  carton_count integer NOT NULL,
  quantity integer NOT NULL,
  spq_snapshot integer NOT NULL,
  unit_cbm numeric(10,4) NOT NULL,
  committed_by_user_id uuid NOT NULL REFERENCES public.user_profiles(id),
  committed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pallet_location_allocations_lot_nonblank CHECK (btrim(lot_number) <> ''),
  CONSTRAINT pallet_location_allocations_carton_count_positive CHECK (carton_count > 0),
  CONSTRAINT pallet_location_allocations_quantity_positive CHECK (quantity > 0),
  CONSTRAINT pallet_location_allocations_spq_positive CHECK (spq_snapshot > 0),
  CONSTRAINT pallet_location_allocations_unit_cbm_positive CHECK (unit_cbm > 0),
  CONSTRAINT pallet_location_allocations_quantity_matches_spq
    CHECK (quantity = carton_count * spq_snapshot),
  CONSTRAINT pallet_location_allocations_draft_allocation_unique UNIQUE (draft_allocation_id),
  CONSTRAINT pallet_location_allocations_destination_unique
    UNIQUE (pallet_uuid, pallet_content_id, location_id)
);
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS pallet_location_allocations_pallet_idx
  ON public.pallet_location_allocations (pallet_uuid, location_id);
CREATE INDEX IF NOT EXISTS pallet_location_allocations_location_idx
  ON public.pallet_location_allocations (location_id);
--> statement-breakpoint

-- Draft rows are source-checked so an editor cannot move a content row to a
-- different WRR/item/lot, substitute a changed CBM/SPQ, or target a non-storage
-- location. Cross-row conservation remains a final-commit invariant because a
-- persisted Step 2 workspace must be able to hold an incomplete edit.
CREATE OR REPLACE FUNCTION public.receiving_pallet_draft_allocation_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  draft_row record;
  content_row record;
  line_row record;
  location_row record;
BEGIN
  IF NOT rbac_internal.has_permission('receiving', 'confirm', 'global')
     OR NEW.created_by_user_id IS DISTINCT FROM public.receiving_actor_id() THEN
    RAISE EXCEPTION 'receiving.confirm and the current receiving actor are required for a pallet allocation'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT d.id, d.status, d.wrr_id
    INTO draft_row
    FROM public.receiving_pallet_drafts d
   WHERE d.id = NEW.draft_id;
  IF NOT FOUND OR draft_row.status <> 'staged' THEN
    RAISE EXCEPTION 'pallet allocations require an open staged pallet draft'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT dc.draft_id, dc.wrr_item_id, dc.item_id, dc.lot_number,
         dc.carton_count, dc.quantity, dc.spq_snapshot
    INTO content_row
    FROM public.receiving_pallet_draft_contents dc
   WHERE dc.id = NEW.draft_content_id;
  IF NOT FOUND
     OR content_row.draft_id IS DISTINCT FROM NEW.draft_id
     OR content_row.wrr_item_id IS DISTINCT FROM NEW.wrr_item_id
     OR content_row.item_id IS DISTINCT FROM NEW.item_id
     OR content_row.lot_number IS DISTINCT FROM NEW.lot_number
     OR content_row.spq_snapshot IS DISTINCT FROM NEW.spq_snapshot THEN
    RAISE EXCEPTION 'pallet allocation must match its staged pallet content'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT wi.wrr_id, wi.unit_cbm, i.code
    INTO line_row
    FROM public.wrr_items wi
    JOIN public.items i ON i.id = wi.item_id
   WHERE wi.id = NEW.wrr_item_id AND wi.item_id = NEW.item_id;
  IF NOT FOUND
     OR line_row.wrr_id IS DISTINCT FROM draft_row.wrr_id
     OR line_row.code IS DISTINCT FROM NEW.item_code
     OR line_row.unit_cbm IS DISTINCT FROM NEW.unit_cbm THEN
    RAISE EXCEPTION 'pallet allocation item or CBM snapshot does not match the WRR line'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT l.is_active, l.location_type
    INTO location_row
    FROM public.locations l
   WHERE l.id = NEW.location_id;
  IF NOT FOUND OR location_row.is_active IS DISTINCT FROM true
     OR location_row.location_type <> 'storage' THEN
    RAISE EXCEPTION 'pallet allocations require an active storage location'
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.draft_id IS DISTINCT FROM OLD.draft_id
       OR NEW.draft_content_id IS DISTINCT FROM OLD.draft_content_id
       OR NEW.wrr_item_id IS DISTINCT FROM OLD.wrr_item_id
       OR NEW.item_id IS DISTINCT FROM OLD.item_id
       OR NEW.item_code IS DISTINCT FROM OLD.item_code
       OR NEW.lot_number IS DISTINCT FROM OLD.lot_number
       OR NEW.spq_snapshot IS DISTINCT FROM OLD.spq_snapshot
       OR NEW.unit_cbm IS DISTINCT FROM OLD.unit_cbm
       OR NEW.created_by_user_id IS DISTINCT FROM OLD.created_by_user_id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'pallet allocation source identity is immutable'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
--> statement-breakpoint
ALTER FUNCTION public.receiving_pallet_draft_allocation_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.receiving_pallet_draft_allocation_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS receiving_pallet_draft_allocation_guard
  ON public.receiving_pallet_draft_allocations;
CREATE TRIGGER receiving_pallet_draft_allocation_guard
  BEFORE INSERT OR UPDATE ON public.receiving_pallet_draft_allocations
  FOR EACH ROW EXECUTE FUNCTION public.receiving_pallet_draft_allocation_guard();
--> statement-breakpoint

-- A committed trace is accepted only for the same original root pallet and
-- exact pallet-content row. The trigger intentionally does not manufacture a
-- child pallet or carton QR identity. Inventory-unit rows remain the per-carton
-- physical identity layer and are written by the owning commit transaction.
CREATE OR REPLACE FUNCTION public.pallet_location_allocation_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  draft_row record;
  draft_allocation_row record;
  pallet_row record;
  content_row record;
  location_row record;
  allocated_cartons integer;
  allocated_quantity integer;
BEGIN
  IF NOT rbac_internal.has_permission('receiving', 'confirm', 'global')
     OR NEW.committed_by_user_id IS DISTINCT FROM public.receiving_actor_id() THEN
    RAISE EXCEPTION 'receiving.confirm and the current receiving actor are required for a committed pallet allocation'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT d.status, d.id
    INTO draft_row
    FROM public.receiving_pallet_drafts d
   WHERE d.id = NEW.draft_id;
  IF NOT FOUND OR draft_row.status NOT IN ('staged', 'committed') THEN
    RAISE EXCEPTION 'committed pallet allocation requires its receiving draft'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT a.draft_id, a.draft_content_id, a.wrr_item_id, a.item_id,
         a.item_code, a.lot_number, a.location_id, a.carton_count,
         a.quantity, a.spq_snapshot, a.unit_cbm
    INTO draft_allocation_row
    FROM public.receiving_pallet_draft_allocations a
   WHERE a.id = NEW.draft_allocation_id;
  IF NOT FOUND
     OR draft_allocation_row.draft_id IS DISTINCT FROM NEW.draft_id
     OR draft_allocation_row.wrr_item_id IS DISTINCT FROM NEW.wrr_item_id
     OR draft_allocation_row.item_id IS DISTINCT FROM NEW.item_id
     OR draft_allocation_row.item_code IS DISTINCT FROM NEW.item_code
     OR draft_allocation_row.lot_number IS DISTINCT FROM NEW.lot_number
     OR draft_allocation_row.location_id IS DISTINCT FROM NEW.location_id
     OR draft_allocation_row.carton_count IS DISTINCT FROM NEW.carton_count
     OR draft_allocation_row.quantity IS DISTINCT FROM NEW.quantity
     OR draft_allocation_row.spq_snapshot IS DISTINCT FROM NEW.spq_snapshot
     OR draft_allocation_row.unit_cbm IS DISTINCT FROM NEW.unit_cbm THEN
    RAISE EXCEPTION 'committed pallet allocation must match its saved draft allocation'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT p.status, p.parent_pallet_id
    INTO pallet_row
    FROM public.pallets p
   WHERE p.id = NEW.pallet_uuid;
  IF NOT FOUND OR pallet_row.status <> 'active' OR pallet_row.parent_pallet_id IS NOT NULL THEN
    RAISE EXCEPTION 'a committed storage allocation must reference one active original pallet'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT pc.pallet_id, pc.wrr_item_id, pc.item_id, pc.lot_id,
         pc.carton_count, pc.quantity, pc.spq_snapshot
    INTO content_row
    FROM public.pallet_contents pc
   WHERE pc.id = NEW.pallet_content_id;
  IF NOT FOUND
     OR content_row.pallet_id IS DISTINCT FROM NEW.pallet_uuid
     OR content_row.wrr_item_id IS DISTINCT FROM NEW.wrr_item_id
     OR content_row.item_id IS DISTINCT FROM NEW.item_id
     OR content_row.lot_id IS DISTINCT FROM NEW.lot_id
     OR content_row.spq_snapshot IS DISTINCT FROM NEW.spq_snapshot THEN
    RAISE EXCEPTION 'committed pallet allocation must match its pallet content'
      USING ERRCODE = 'check_violation';
  END IF;

  -- One pallet-content row represents the full item/lot total. A location
  -- allocation may be only a portion of that total, so validate conservation
  -- against the other immutable allocation rows instead of requiring every
  -- row to equal the full pallet-content quantity.
  SELECT COALESCE(sum(a.carton_count), 0)::int,
         COALESCE(sum(a.quantity), 0)::int
    INTO allocated_cartons, allocated_quantity
    FROM public.pallet_location_allocations a
   WHERE a.pallet_content_id = NEW.pallet_content_id;
  IF allocated_cartons + NEW.carton_count > content_row.carton_count
     OR allocated_quantity + NEW.quantity > content_row.quantity THEN
    RAISE EXCEPTION 'committed pallet allocations exceed their pallet content'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT l.is_active, l.location_type
    INTO location_row
    FROM public.locations l
   WHERE l.id = NEW.location_id;
  IF NOT FOUND OR location_row.is_active IS DISTINCT FROM true
     OR location_row.location_type <> 'storage' THEN
    RAISE EXCEPTION 'committed pallet allocations require an active storage location'
      USING ERRCODE = 'check_violation';
  END IF;

  IF TG_OP = 'UPDATE' OR TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'committed pallet allocations are immutable'
      USING ERRCODE = 'read_only_sql_transaction';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
ALTER FUNCTION public.pallet_location_allocation_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.pallet_location_allocation_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS pallet_location_allocation_guard ON public.pallet_location_allocations;
CREATE TRIGGER pallet_location_allocation_guard
  BEFORE INSERT ON public.pallet_location_allocations
  FOR EACH ROW EXECUTE FUNCTION public.pallet_location_allocation_guard();
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.pallet_location_allocation_immutable_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'committed pallet allocations are immutable'
    USING ERRCODE = 'read_only_sql_transaction';
END;
$$;
--> statement-breakpoint
ALTER FUNCTION public.pallet_location_allocation_immutable_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.pallet_location_allocation_immutable_guard() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER pallet_location_allocation_immutable_guard
  BEFORE UPDATE OR DELETE ON public.pallet_location_allocations
  FOR EACH ROW EXECUTE FUNCTION public.pallet_location_allocation_immutable_guard();
--> statement-breakpoint

ALTER TABLE public.receiving_pallet_draft_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receiving_pallet_draft_allocations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.pallet_location_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pallet_location_allocations FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

CREATE POLICY receiving_pallet_draft_allocations_read
  ON public.receiving_pallet_draft_allocations FOR SELECT TO authenticated
  USING (
    rbac_internal.has_permission('receiving', 'view', 'global')
    OR rbac_internal.has_permission('receiving', 'scan', 'global')
    OR rbac_internal.has_permission('receiving', 'confirm', 'global')
  );
CREATE POLICY receiving_pallet_draft_allocations_insert
  ON public.receiving_pallet_draft_allocations FOR INSERT TO authenticated
  WITH CHECK (
    rbac_internal.has_permission('receiving', 'confirm', 'global')
    AND created_by_user_id = public.receiving_actor_id()
    AND EXISTS (
      SELECT 1 FROM public.receiving_pallet_drafts d
       WHERE d.id = draft_id AND d.status = 'staged'
    )
  );
CREATE POLICY receiving_pallet_draft_allocations_update
  ON public.receiving_pallet_draft_allocations FOR UPDATE TO authenticated
  USING (
    rbac_internal.has_permission('receiving', 'confirm', 'global')
    AND EXISTS (
      SELECT 1 FROM public.receiving_pallet_drafts d
       WHERE d.id = draft_id AND d.status = 'staged'
    )
  )
  WITH CHECK (
    rbac_internal.has_permission('receiving', 'confirm', 'global')
    AND created_by_user_id = public.receiving_actor_id()
  );
CREATE POLICY receiving_pallet_draft_allocations_delete
  ON public.receiving_pallet_draft_allocations FOR DELETE TO authenticated
  USING (
    rbac_internal.has_permission('receiving', 'confirm', 'global')
    AND EXISTS (
      SELECT 1 FROM public.receiving_pallet_drafts d
       WHERE d.id = draft_id AND d.status = 'staged'
    )
  );
--> statement-breakpoint

CREATE POLICY pallet_location_allocations_read
  ON public.pallet_location_allocations FOR SELECT TO authenticated
  USING (
    rbac_internal.has_permission('receiving', 'view', 'global')
    OR rbac_internal.has_permission('receiving', 'confirm', 'global')
    OR rbac_internal.has_permission('inventory', 'read', 'global')
    OR rbac_internal.has_permission('locations', 'read', 'global')
  );
CREATE POLICY pallet_location_allocations_insert
  ON public.pallet_location_allocations FOR INSERT TO authenticated
  WITH CHECK (
    rbac_internal.has_permission('receiving', 'confirm', 'global')
    AND committed_by_user_id = public.receiving_actor_id()
  );
--> statement-breakpoint

REVOKE ALL ON public.receiving_pallet_draft_allocations,
  public.pallet_location_allocations FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON public.receiving_pallet_draft_allocations TO authenticated;
GRANT SELECT, INSERT ON public.pallet_location_allocations TO authenticated;

COMMENT ON TABLE public.receiving_pallet_draft_allocations IS
  'Persisted Step 2 storage-only placement workspace. Partial totals are allowed until the receiving commit conserves each draft content row.';
COMMENT ON TABLE public.pallet_location_allocations IS
  'Immutable committed destination trace for one original pallet. This is not an inventory quantity ledger; balances and transactions remain authoritative.';

COMMIT;

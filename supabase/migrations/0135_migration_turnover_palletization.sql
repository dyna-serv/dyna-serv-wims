-- Separate aggregate opening-balance import from physical Pallet ID creation.
-- Imported quantities become pickable only after an administrator confirms
-- the turnover pallet grouping and this transaction creates pallet manifests.
BEGIN;

ALTER TABLE public.pallets
  ADD COLUMN IF NOT EXISTS migration_batch_id uuid
    REFERENCES public.migration_batches(id) ON DELETE RESTRICT;
COMMENT ON COLUMN public.pallets.migration_batch_id IS
  'Turnover import provenance for pallets created after aggregate inventory migration.';

ALTER TABLE public.pallet_contents
  ALTER COLUMN wrr_item_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS migration_batch_id uuid
    REFERENCES public.migration_batches(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS migration_source_row_id uuid
    REFERENCES public.migration_source_rows(id) ON DELETE RESTRICT;
ALTER TABLE public.pallet_contents
  ADD CONSTRAINT pallet_contents_provenance_required CHECK (
    (wrr_item_id IS NOT NULL AND migration_batch_id IS NULL AND migration_source_row_id IS NULL)
    OR (wrr_item_id IS NULL AND migration_batch_id IS NOT NULL AND migration_source_row_id IS NOT NULL)
  );
ALTER TABLE public.lots
  ADD COLUMN IF NOT EXISTS migration_source_row_id uuid
    REFERENCES public.migration_source_rows(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS lots_migration_source_row_idx
  ON public.lots (migration_source_row_id) WHERE migration_source_row_id IS NOT NULL;
COMMENT ON COLUMN public.lots.migration_source_row_id IS
  'Exact workbook opening-balance row that created this migrated lot.';
WITH unique_sources AS (
  SELECT l.id AS lot_id, MIN(sr.id::text)::uuid AS source_row_id
  FROM public.lots l
  JOIN public.items i ON i.id = l.item_id
  JOIN public.lot_location_balances llb ON llb.lot_id = l.id
  JOIN public.locations loc ON loc.id = llb.location_id
  JOIN public.migration_source_rows sr
    ON sr.batch_id = l.migration_batch_id
   AND sr.phase = 'opening_balances'
   AND sr.normalized_data->>'itemCode' = i.code
   AND sr.normalized_data->>'lotNumber' = l.lot_number
   AND sr.normalized_data->>'locationLabel' = loc.label
  WHERE l.migration_batch_id IS NOT NULL
    AND l.migration_source_row_id IS NULL
  GROUP BY l.id
  HAVING count(*) = 1
)
UPDATE public.lots l SET migration_source_row_id = u.source_row_id
FROM unique_sources u WHERE u.lot_id = l.id;
CREATE INDEX IF NOT EXISTS pallet_contents_migration_batch_idx
  ON public.pallet_contents (migration_batch_id, lot_id)
  WHERE migration_batch_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS pallet_contents_migration_lot_unique
  ON public.pallet_contents (pallet_id, lot_id)
  WHERE migration_batch_id IS NOT NULL;
COMMENT ON COLUMN public.pallet_contents.migration_batch_id IS
  'Migration batch provenance for turnover pallet contents; no carton identity is created.';
COMMENT ON COLUMN public.pallet_contents.migration_source_row_id IS
  'Exact opening-balance source row that supplied this pallet content quantity.';

ALTER TABLE public.pallet_location_allocations
  ALTER COLUMN draft_allocation_id DROP NOT NULL,
  ALTER COLUMN draft_id DROP NOT NULL,
  ALTER COLUMN wrr_item_id DROP NOT NULL,
  ALTER COLUMN unit_cbm DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS migration_batch_id uuid REFERENCES public.migration_batches(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS migration_source_row_id uuid REFERENCES public.migration_source_rows(id) ON DELETE RESTRICT;
ALTER TABLE public.pallet_location_allocations
  ADD CONSTRAINT pallet_location_allocations_provenance_check CHECK (
    (migration_batch_id IS NULL AND migration_source_row_id IS NULL AND draft_allocation_id IS NOT NULL AND draft_id IS NOT NULL AND wrr_item_id IS NOT NULL)
    OR (migration_batch_id IS NOT NULL AND migration_source_row_id IS NOT NULL AND draft_allocation_id IS NULL AND draft_id IS NULL AND wrr_item_id IS NULL)
  );
CREATE INDEX IF NOT EXISTS pallet_location_allocations_migration_idx
  ON public.pallet_location_allocations (migration_batch_id, migration_source_row_id)
  WHERE migration_batch_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.migration_palletization_commits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL UNIQUE REFERENCES public.migration_batches(id) ON DELETE RESTRICT,
  client_request_id uuid NOT NULL UNIQUE,
  pallet_ids jsonb NOT NULL,
  result jsonb NOT NULL,
  committed_by_user_id uuid NOT NULL REFERENCES public.user_profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.migration_palletization_commits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.migration_palletization_commits FORCE ROW LEVEL SECURITY;
CREATE POLICY migration_palletization_commits_read ON public.migration_palletization_commits
  FOR SELECT TO authenticated
  USING (rbac_internal.has_permission('parties', 'manage', 'global'));
CREATE POLICY migration_palletization_commits_insert ON public.migration_palletization_commits
  FOR INSERT TO authenticated
  WITH CHECK (
    rbac_internal.has_permission('parties', 'manage', 'global')
    AND committed_by_user_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.migration_batches b WHERE b.id = batch_id AND b.status = 'committed')
  );
REVOKE ALL ON public.migration_palletization_commits FROM PUBLIC, anon;
GRANT SELECT, INSERT ON public.migration_palletization_commits TO authenticated;

-- Keep historic NULL-provenance rows readable. New NULL-WRR rows are only
-- accepted when they belong to the committed migration batch of their lot.
CREATE OR REPLACE FUNCTION public.pallet_contents_integrity_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  line_item uuid;
  lot_item uuid;
  lot_line uuid;
  lot_batch uuid;
  lot_owner uuid;
  line_owner uuid;
  item_owner uuid;
  item_active boolean;
BEGIN
  SELECT l.item_id, l.wrr_item_id, l.migration_batch_id, l.owner_party_id
    INTO lot_item, lot_line, lot_batch, lot_owner
    FROM public.lots l WHERE l.id = NEW.lot_id;
  IF NOT FOUND OR lot_item IS DISTINCT FROM NEW.item_id THEN
    RAISE EXCEPTION 'pallet content item and lot must identify the same item'
      USING ERRCODE = 'check_violation';
  END IF;

  SELECT i.default_supplier_party_id, i.is_active
    INTO item_owner, item_active FROM public.items i WHERE i.id = NEW.item_id;
  IF item_active IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'pallet content item must be active'
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.wrr_item_id IS NULL THEN
    IF NEW.migration_batch_id IS NULL
       OR lot_batch IS DISTINCT FROM NEW.migration_batch_id
       OR NEW.migration_source_row_id IS NULL
       OR lot_batch IS DISTINCT FROM NEW.migration_batch_id
       OR NOT EXISTS (SELECT 1 FROM public.migration_batches b WHERE b.id = NEW.migration_batch_id AND b.status = 'committed')
       OR NOT EXISTS (
         SELECT 1 FROM public.migration_source_rows sr
         JOIN public.items i ON i.id = NEW.item_id
         JOIN public.lots l ON l.id = NEW.lot_id
         JOIN public.pallets p ON p.id = NEW.pallet_id
         JOIN public.locations loc ON loc.id = p.location_id
         WHERE sr.id = NEW.migration_source_row_id
           AND sr.batch_id = NEW.migration_batch_id
           AND sr.phase = 'opening_balances'
           AND l.migration_source_row_id = sr.id
           AND sr.normalized_data->>'itemCode' = i.code
           AND sr.normalized_data->>'lotNumber' = l.lot_number
           AND sr.normalized_data->>'locationLabel' = loc.label
       ) THEN
      RAISE EXCEPTION 'turnover pallet contents must reference the committed migration batch of their lot'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.migration_batch_id IS NOT NULL OR NEW.migration_source_row_id IS NOT NULL
     OR item_owner IS DISTINCT FROM lot_owner THEN
    RAISE EXCEPTION 'pallet contents cannot use both WRR and migration provenance'
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT wi.item_id INTO line_item FROM public.wrr_items wi WHERE wi.id = NEW.wrr_item_id;
  IF line_item IS DISTINCT FROM NEW.item_id OR lot_line IS DISTINCT FROM NEW.wrr_item_id THEN
    RAISE EXCEPTION 'pallet content item, lot and WRR line must identify the same enrolled item and receipt'
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT wd.vendor_party_id INTO line_owner
    FROM public.wrr_items wi JOIN public.wrr_documents wd ON wd.id = wi.wrr_id
    WHERE wi.id = NEW.wrr_item_id;
  IF item_owner IS DISTINCT FROM line_owner THEN
    RAISE EXCEPTION 'pallet content item must be enrolled to the WRR organization'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.pallet_contents_integrity_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.pallet_contents_integrity_guard() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.pallet_contents_staged_draft_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT'
     AND NEW.wrr_item_id IS NULL
     AND NEW.migration_batch_id IS NOT NULL
     AND rbac_internal.has_permission('parties', 'manage', 'global')
     AND EXISTS (SELECT 1 FROM public.migration_batches b WHERE b.id = NEW.migration_batch_id AND b.status = 'committed') THEN
    RETURN NEW;
  END IF;
  IF TG_OP <> 'INSERT' OR NOT EXISTS (
    SELECT 1 FROM public.pallets p JOIN public.receiving_pallet_drafts d ON d.pallet_id=p.pallet_id
    WHERE p.id=NEW.pallet_id AND p.status='active' AND d.status='staged'
  ) THEN
    RAISE EXCEPTION 'pallet contents may only be appended while a receiving draft is staged or during approved turnover palletization'
      USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.pallet_contents_staged_draft_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.pallet_contents_staged_draft_guard() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.pallet_location_allocation_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  draft_row record;
  draft_allocation_row record;
  pallet_row record;
  content_row record;
  location_row record;
  lot_row record;
  allocated_cartons integer;
  allocated_quantity integer;
BEGIN
  IF NEW.migration_batch_id IS NOT NULL THEN
    IF NOT rbac_internal.has_permission('parties', 'manage', 'global')
       OR NEW.committed_by_user_id IS DISTINCT FROM public.receiving_actor_id()
       OR NEW.migration_source_row_id IS NULL
       OR NEW.draft_id IS NOT NULL OR NEW.draft_allocation_id IS NOT NULL OR NEW.wrr_item_id IS NOT NULL THEN
      RAISE EXCEPTION 'administrator and exact migration provenance are required for turnover allocation'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    SELECT p.status, p.parent_pallet_id, p.migration_batch_id, p.location_id
      INTO pallet_row FROM public.pallets p WHERE p.id = NEW.pallet_uuid;
    IF NOT FOUND OR pallet_row.status <> 'active' OR pallet_row.parent_pallet_id IS NOT NULL
       OR pallet_row.migration_batch_id IS DISTINCT FROM NEW.migration_batch_id
       OR pallet_row.location_id IS DISTINCT FROM NEW.location_id THEN
      RAISE EXCEPTION 'turnover allocation must match its active pallet and storage position'
        USING ERRCODE = 'check_violation';
    END IF;
    SELECT pc.pallet_id, pc.wrr_item_id, pc.migration_batch_id, pc.migration_source_row_id,
           pc.item_id, pc.lot_id, pc.carton_count, pc.quantity, pc.spq_snapshot
      INTO content_row FROM public.pallet_contents pc WHERE pc.id = NEW.pallet_content_id;
    IF NOT FOUND OR content_row.pallet_id IS DISTINCT FROM NEW.pallet_uuid
       OR content_row.wrr_item_id IS NOT NULL
       OR content_row.migration_batch_id IS DISTINCT FROM NEW.migration_batch_id
       OR content_row.migration_source_row_id IS DISTINCT FROM NEW.migration_source_row_id
       OR content_row.item_id IS DISTINCT FROM NEW.item_id
       OR content_row.lot_id IS DISTINCT FROM NEW.lot_id
       OR content_row.carton_count IS DISTINCT FROM NEW.carton_count
       OR content_row.quantity IS DISTINCT FROM NEW.quantity
       OR content_row.spq_snapshot IS DISTINCT FROM NEW.spq_snapshot THEN
      RAISE EXCEPTION 'turnover allocation must exactly match its pallet content row'
        USING ERRCODE = 'check_violation';
    END IF;
    SELECT l.migration_batch_id, l.migration_source_row_id, l.item_id, l.lot_number,
           l.spq_snapshot, i.code
      INTO lot_row FROM public.lots l JOIN public.items i ON i.id = l.item_id WHERE l.id = NEW.lot_id;
    IF NOT FOUND OR lot_row.migration_batch_id IS DISTINCT FROM NEW.migration_batch_id
       OR lot_row.migration_source_row_id IS DISTINCT FROM NEW.migration_source_row_id
       OR lot_row.item_id IS DISTINCT FROM NEW.item_id
       OR lot_row.lot_number IS DISTINCT FROM NEW.lot_number
       OR lot_row.code IS DISTINCT FROM NEW.item_code
       OR lot_row.spq_snapshot IS DISTINCT FROM NEW.spq_snapshot
       OR NEW.quantity <> NEW.carton_count * NEW.spq_snapshot THEN
      RAISE EXCEPTION 'turnover allocation must match its migrated lot and saved SPQ'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.migration_source_rows sr
      JOIN public.locations loc ON loc.id = NEW.location_id
      WHERE sr.id = NEW.migration_source_row_id
        AND sr.batch_id = NEW.migration_batch_id
        AND sr.phase = 'opening_balances'
        AND sr.normalized_data->>'itemCode' = NEW.item_code
        AND sr.normalized_data->>'lotNumber' = NEW.lot_number
        AND sr.normalized_data->>'locationLabel' = loc.label
    ) THEN
      RAISE EXCEPTION 'turnover allocation source row does not match its item, lot and location'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    IF NOT rbac_internal.has_permission('receiving', 'confirm', 'global')
       OR NEW.committed_by_user_id IS DISTINCT FROM public.receiving_actor_id() THEN
      RAISE EXCEPTION 'receiving.confirm and the current receiving actor are required for a committed pallet allocation'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    SELECT d.status, d.id INTO draft_row FROM public.receiving_pallet_drafts d WHERE d.id = NEW.draft_id;
    IF NOT FOUND OR draft_row.status NOT IN ('staged', 'committed') THEN
      RAISE EXCEPTION 'committed pallet allocation requires its receiving draft' USING ERRCODE = 'check_violation';
    END IF;
    SELECT a.draft_id, a.wrr_item_id, a.item_id, a.item_code, a.lot_number,
           a.location_id, a.carton_count, a.quantity, a.spq_snapshot, a.unit_cbm
      INTO draft_allocation_row FROM public.receiving_pallet_draft_allocations a WHERE a.id = NEW.draft_allocation_id;
    IF NOT FOUND OR draft_allocation_row.draft_id IS DISTINCT FROM NEW.draft_id
       OR draft_allocation_row.wrr_item_id IS DISTINCT FROM NEW.wrr_item_id
       OR draft_allocation_row.item_id IS DISTINCT FROM NEW.item_id
       OR draft_allocation_row.item_code IS DISTINCT FROM NEW.item_code
       OR draft_allocation_row.lot_number IS DISTINCT FROM NEW.lot_number
       OR draft_allocation_row.location_id IS DISTINCT FROM NEW.location_id
       OR draft_allocation_row.carton_count IS DISTINCT FROM NEW.carton_count
       OR draft_allocation_row.quantity IS DISTINCT FROM NEW.quantity
       OR draft_allocation_row.spq_snapshot IS DISTINCT FROM NEW.spq_snapshot
       OR draft_allocation_row.unit_cbm IS DISTINCT FROM NEW.unit_cbm THEN
      RAISE EXCEPTION 'committed pallet allocation must match its saved draft allocation' USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  SELECT p.status, p.parent_pallet_id INTO pallet_row FROM public.pallets p WHERE p.id = NEW.pallet_uuid;
  IF NOT FOUND OR pallet_row.status <> 'active' OR pallet_row.parent_pallet_id IS NOT NULL THEN
    RAISE EXCEPTION 'a committed storage allocation must reference one active original pallet' USING ERRCODE = 'check_violation';
  END IF;
  SELECT pc.pallet_id, pc.wrr_item_id, pc.item_id, pc.lot_id, pc.carton_count, pc.quantity, pc.spq_snapshot
    INTO content_row FROM public.pallet_contents pc WHERE pc.id = NEW.pallet_content_id;
  IF NOT FOUND OR content_row.pallet_id IS DISTINCT FROM NEW.pallet_uuid
     OR content_row.wrr_item_id IS DISTINCT FROM NEW.wrr_item_id
     OR content_row.item_id IS DISTINCT FROM NEW.item_id
     OR content_row.lot_id IS DISTINCT FROM NEW.lot_id
     OR content_row.spq_snapshot IS DISTINCT FROM NEW.spq_snapshot THEN
    RAISE EXCEPTION 'committed pallet allocation must match its pallet content' USING ERRCODE = 'check_violation';
  END IF;
  SELECT COALESCE(sum(a.carton_count), 0)::int, COALESCE(sum(a.quantity), 0)::int
    INTO allocated_cartons, allocated_quantity FROM public.pallet_location_allocations a
   WHERE a.pallet_content_id = NEW.pallet_content_id;
  IF allocated_cartons + NEW.carton_count > content_row.carton_count
     OR allocated_quantity + NEW.quantity > content_row.quantity THEN
    RAISE EXCEPTION 'committed pallet allocations exceed their pallet content' USING ERRCODE = 'check_violation';
  END IF;
  SELECT l.is_active, l.location_type INTO location_row FROM public.locations l WHERE l.id = NEW.location_id;
  IF NOT FOUND OR location_row.is_active IS DISTINCT FROM true OR location_row.location_type <> 'storage' THEN
    RAISE EXCEPTION 'committed pallet allocations require an active storage location' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' OR TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'committed pallet allocations are immutable' USING ERRCODE = 'read_only_sql_transaction';
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.pallet_location_allocation_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.pallet_location_allocation_guard() FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS pallet_location_allocations_insert ON public.pallet_location_allocations;
CREATE POLICY pallet_location_allocations_insert ON public.pallet_location_allocations FOR INSERT TO authenticated
  WITH CHECK (
    (rbac_internal.has_permission('receiving', 'confirm', 'global') AND committed_by_user_id = public.receiving_actor_id())
    OR (rbac_internal.has_permission('parties', 'manage', 'global')
      AND committed_by_user_id = public.receiving_actor_id()
      AND migration_batch_id IS NOT NULL
      AND migration_source_row_id IS NOT NULL
      AND draft_id IS NULL AND draft_allocation_id IS NULL AND wrr_item_id IS NULL
      AND EXISTS (SELECT 1 FROM public.migration_batches b WHERE b.id = migration_batch_id AND b.status = 'committed'))
  );

DROP POLICY IF EXISTS pallet_contents_insert ON public.pallet_contents;
CREATE POLICY pallet_contents_insert ON public.pallet_contents FOR INSERT TO authenticated
  WITH CHECK (
    (rbac_internal.has_permission('receiving', 'confirm', 'global') OR rbac_internal.has_permission('pallets', 'split', 'global'))
    OR (wrr_item_id IS NULL AND migration_batch_id IS NOT NULL
      AND rbac_internal.has_permission('parties', 'manage', 'global')
      AND EXISTS (SELECT 1 FROM public.migration_batches b WHERE b.id = migration_batch_id AND b.status = 'committed'))
  );

DROP POLICY IF EXISTS pallets_insert ON public.pallets;
CREATE POLICY pallets_insert ON public.pallets FOR INSERT TO authenticated
  WITH CHECK (
    status = 'active'
    AND CASE
      WHEN migration_batch_id IS NOT NULL THEN rbac_internal.has_permission('parties', 'manage', 'global')
      WHEN handling_unit_type = 'pallet' AND parent_pallet_id IS NULL THEN rbac_internal.has_permission('receiving', 'confirm', 'global')
      WHEN handling_unit_type = 'pallet' AND parent_pallet_id IS NOT NULL THEN rbac_internal.has_permission('pallets', 'split', 'global')
      WHEN handling_unit_type = 'tote' THEN (rbac_internal.has_permission('pick_list', 'execute', 'global') OR rbac_internal.has_permission('dispatch', 'execute', 'global') OR rbac_internal.has_permission('transfer', 'execute', 'global'))
      ELSE false
    END
  );

DROP POLICY IF EXISTS pallet_events_insert ON public.pallet_events;
CREATE POLICY pallet_events_insert ON public.pallet_events FOR INSERT TO authenticated
  WITH CHECK (
    actor_user_id = public.receiving_actor_id()
    AND (rbac_internal.has_permission('receiving', 'confirm', 'global')
      OR rbac_internal.has_permission('pallets', 'split', 'global')
      OR rbac_internal.has_permission('pick_list', 'execute', 'global')
      OR rbac_internal.has_permission('dispatch', 'execute', 'global')
      OR rbac_internal.has_permission('transfer', 'execute', 'global')
      OR rbac_internal.has_permission('parties', 'manage', 'global'))
  );

ALTER TABLE public.pallet_events DROP CONSTRAINT IF EXISTS pallet_events_type_check;
ALTER TABLE public.pallet_events ADD CONSTRAINT pallet_events_type_check
  CHECK (event_type IN ('received','label_reprinted','split','breakout','placed','released','outbound_created','outbound_verified','outbound_dispatched','outbound_label_print_requested','source_pick_consumed','turnover_palletized'));

-- Existing migrated balances without a physical Pallet ID stay out of FIFO/FEFO
-- selection until the administrator completes the separate turnover step.
UPDATE public.lots l SET status = 'staged', updated_at = now()
 WHERE l.migration_batch_id IS NOT NULL
   AND l.status = 'available'
   AND NOT EXISTS (SELECT 1 FROM public.pallet_contents pc WHERE pc.lot_id = l.id AND pc.migration_batch_id IS NOT NULL);

-- The separate turnover confirmation is the only authenticated path allowed
-- to activate an imported staged lot. No other lot columns can be rewritten.
GRANT UPDATE (status, updated_at) ON public.lots TO authenticated;
CREATE POLICY lots_turnover_palletization_update ON public.lots
  FOR UPDATE TO authenticated
  USING (
    rbac_internal.has_permission('parties', 'manage', 'global')
    AND migration_batch_id IS NOT NULL AND status = 'staged'
  )
  WITH CHECK (
    rbac_internal.has_permission('parties', 'manage', 'global')
    AND migration_batch_id IS NOT NULL AND status = 'available'
    AND EXISTS (
      SELECT 1 FROM public.pallet_contents pc
      JOIN public.pallets p ON p.id = pc.pallet_id
      WHERE pc.lot_id = lots.id
        AND pc.migration_batch_id = lots.migration_batch_id
        AND pc.migration_source_row_id = lots.migration_source_row_id
        AND p.status = 'active'
        AND p.migration_batch_id = lots.migration_batch_id
    )
  );
CREATE OR REPLACE FUNCTION public.guard_migration_lot_palletization_transition()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF (to_jsonb(NEW) - 'status' - 'updated_at') IS DISTINCT FROM
     (to_jsonb(OLD) - 'status' - 'updated_at') THEN
    RAISE EXCEPTION 'turnover palletization cannot rewrite lot identity or provenance'
      USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status IS DISTINCT FROM NEW.status AND NOT (
    OLD.status = 'staged' AND NEW.status = 'available'
    AND OLD.migration_batch_id IS NOT NULL
    AND OLD.migration_batch_id IS NOT DISTINCT FROM NEW.migration_batch_id
    AND rbac_internal.has_permission('parties', 'manage', 'global')
    AND EXISTS (
      SELECT 1 FROM public.pallet_contents pc
      JOIN public.pallets p ON p.id = pc.pallet_id
      WHERE pc.lot_id = OLD.id
        AND pc.migration_batch_id = OLD.migration_batch_id
        AND pc.migration_source_row_id = OLD.migration_source_row_id
        AND p.status = 'active'
        AND p.migration_batch_id = OLD.migration_batch_id
    )
  ) THEN
    RAISE EXCEPTION 'only a physically palletized turnover lot may become available'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.guard_migration_lot_palletization_transition() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_migration_lot_palletization_transition() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS migration_lot_palletization_transition_guard ON public.lots;
CREATE TRIGGER migration_lot_palletization_transition_guard
  BEFORE UPDATE ON public.lots
  FOR EACH ROW EXECUTE FUNCTION public.guard_migration_lot_palletization_transition();

COMMIT;

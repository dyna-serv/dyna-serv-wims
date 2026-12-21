-- Preserve good, damaged, and missing source quantities separately and move
-- damaged stock to an Inspection position on a linked child Pallet ID.
BEGIN;

ALTER TABLE public.pallet_pick_allocations
  ADD COLUMN cartons_damaged integer NOT NULL DEFAULT 0 CHECK (cartons_damaged >= 0),
  ADD COLUMN quantity_damaged integer NOT NULL DEFAULT 0 CHECK (quantity_damaged >= 0),
  ADD COLUMN cartons_recounted_available integer NOT NULL DEFAULT 0 CHECK (cartons_recounted_available >= 0),
  ADD COLUMN inspection_case_id uuid REFERENCES public.inspection_cases(id) ON DELETE RESTRICT,
  ADD COLUMN damaged_child_pallet_id uuid REFERENCES public.pallets(id) ON DELETE RESTRICT,
  ADD COLUMN cycle_count_session_id uuid REFERENCES public.cycle_count_sessions(id) ON DELETE RESTRICT;

ALTER TABLE public.pallet_pick_allocations
  DROP CONSTRAINT IF EXISTS pallet_pick_allocation_spq_conservation,
  DROP CONSTRAINT IF EXISTS pallet_pick_allocation_release_conservation;
ALTER TABLE public.pallet_pick_allocations
  ADD CONSTRAINT pallet_pick_allocation_spq_conservation CHECK (
    quantity_reserved = cartons_reserved * spq_snapshot
    AND quantity_picked = cartons_picked * spq_snapshot
    AND quantity_damaged = cartons_damaged * spq_snapshot
    AND cartons_picked + cartons_released <= cartons_reserved
    AND cartons_damaged <= cartons_released
    AND cartons_recounted_available <= cartons_reserved - cartons_picked - cartons_released
    AND quantity_released = cartons_released * spq_snapshot
    AND quantity_picked + quantity_released <= quantity_reserved
    AND quantity_damaged <= quantity_released
  ),
  ADD CONSTRAINT pallet_pick_allocation_damage_links CHECK (
    (cartons_damaged = 0 AND inspection_case_id IS NULL AND damaged_child_pallet_id IS NULL)
    OR (cartons_damaged > 0 AND inspection_case_id IS NOT NULL AND damaged_child_pallet_id IS NOT NULL)
  );

ALTER TABLE public.inspection_cases
  ADD COLUMN IF NOT EXISTS pick_list_id uuid REFERENCES public.pick_lists(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS pallet_pick_allocation_id uuid REFERENCES public.pallet_pick_allocations(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS source_pallet_id uuid REFERENCES public.pallets(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS source_location_id uuid REFERENCES public.locations(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS inspection_location_id uuid REFERENCES public.locations(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS child_pallet_id uuid REFERENCES public.pallets(id) ON DELETE RESTRICT;
ALTER TABLE public.inspection_cases DROP CONSTRAINT IF EXISTS inspection_cases_context_type_check;
ALTER TABLE public.inspection_cases ADD CONSTRAINT inspection_cases_context_type_check
  CHECK (context_type IN ('inbound','transfer','outbound'));
ALTER TABLE public.inspection_cases DROP CONSTRAINT IF EXISTS inspection_cases_source_ref_type_check;
ALTER TABLE public.inspection_cases ADD CONSTRAINT inspection_cases_source_ref_type_check
  CHECK (source_ref_type IN ('wrr_item','transfer_line','pallet_pick_allocation'));
CREATE UNIQUE INDEX IF NOT EXISTS inspection_cases_pick_allocation_unique
  ON public.inspection_cases (pallet_pick_allocation_id)
  WHERE pallet_pick_allocation_id IS NOT NULL;
ALTER TABLE public.inspection_cases
  ADD CONSTRAINT inspection_cases_outbound_links CHECK (
    context_type <> 'outbound' OR
    (source_ref_type = 'pallet_pick_allocation' AND source_ref_id = pallet_pick_allocation_id
     AND pick_list_id IS NOT NULL AND source_pallet_id IS NOT NULL
     AND source_location_id IS NOT NULL AND inspection_location_id IS NOT NULL
     AND child_pallet_id IS NOT NULL AND held_quantity IS NOT NULL AND held_carton_count IS NOT NULL)
  );

ALTER TABLE public.pallet_allocation_movements
  ADD COLUMN destination_pallet_id uuid REFERENCES public.pallets(id) ON DELETE RESTRICT,
  ADD COLUMN destination_location_id uuid REFERENCES public.locations(id) ON DELETE RESTRICT,
  ADD COLUMN inspection_case_id uuid REFERENCES public.inspection_cases(id) ON DELETE RESTRICT,
  ADD COLUMN cycle_count_session_id uuid REFERENCES public.cycle_count_sessions(id) ON DELETE RESTRICT;
ALTER TABLE public.pallet_allocation_movements
  DROP CONSTRAINT IF EXISTS pallet_allocation_movements_movement_type_check,
  DROP CONSTRAINT IF EXISTS pallet_allocation_movement_quantity_conserved,
  DROP CONSTRAINT IF EXISTS pallet_allocation_movements_pallet_pick_allocation_id_key,
  DROP CONSTRAINT IF EXISTS pallet_allocation_movements_allocation_unique;
ALTER TABLE public.pallet_allocation_movements
  ADD CONSTRAINT pallet_allocation_movements_movement_type_check CHECK (movement_type IN ('dispatch','inspection_hold','source_reconciliation')),
  ADD CONSTRAINT pallet_allocation_movement_quantity_conserved CHECK (
    cartons_removed > 0 AND quantity_removed = cartons_removed * spq_snapshot AND spq_snapshot > 0
  ),
  ADD CONSTRAINT pallet_allocation_movement_destination_check CHECK (
    (movement_type = 'dispatch' AND destination_pallet_id IS NULL AND destination_location_id IS NULL AND inspection_case_id IS NULL AND cycle_count_session_id IS NULL)
    OR (movement_type = 'inspection_hold' AND destination_pallet_id IS NOT NULL AND destination_location_id IS NOT NULL AND inspection_case_id IS NOT NULL AND cycle_count_session_id IS NULL)
    OR (movement_type = 'source_reconciliation' AND destination_pallet_id IS NULL AND destination_location_id IS NULL AND inspection_case_id IS NULL AND cycle_count_session_id IS NOT NULL)
  );
CREATE UNIQUE INDEX IF NOT EXISTS pallet_allocation_movements_allocation_type_unique
  ON public.pallet_allocation_movements (pallet_pick_allocation_id, movement_type)
  WHERE movement_type IN ('dispatch','inspection_hold');
CREATE UNIQUE INDEX IF NOT EXISTS pallet_allocation_movements_cycle_count_unique
  ON public.pallet_allocation_movements (cycle_count_session_id)
  WHERE cycle_count_session_id IS NOT NULL;

ALTER TABLE public.pallet_location_allocations
  ADD COLUMN inspection_case_id uuid REFERENCES public.inspection_cases(id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX IF NOT EXISTS pallet_location_allocations_inspection_case_unique
  ON public.pallet_location_allocations (inspection_case_id)
  WHERE inspection_case_id IS NOT NULL;

ALTER TABLE public.cycle_count_sessions
  ADD COLUMN pick_list_id uuid REFERENCES public.pick_lists(id) ON DELETE RESTRICT,
  ADD COLUMN pick_allocation_id uuid REFERENCES public.pallet_pick_allocations(id) ON DELETE RESTRICT;
ALTER TABLE public.cycle_count_lines
  ADD COLUMN source_pallet_id uuid REFERENCES public.pallets(id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX IF NOT EXISTS cycle_count_sessions_pick_allocation_unique
  ON public.cycle_count_sessions (pick_allocation_id)
  WHERE pick_allocation_id IS NOT NULL AND status <> 'posted';

DROP POLICY IF EXISTS pallet_pick_allocations_update ON public.pallet_pick_allocations;
CREATE POLICY pallet_pick_allocations_update ON public.pallet_pick_allocations FOR UPDATE TO authenticated
  USING (rbac_internal.has_permission('pick_list','execute','global')
    OR rbac_internal.has_permission('dispatch','execute','global')
    OR (rbac_internal.has_permission('cycle_count','post','global') AND EXISTS (
      SELECT 1 FROM public.cycle_count_sessions s WHERE s.pick_allocation_id = pallet_pick_allocations.id AND s.status = 'approved')))
  WITH CHECK (rbac_internal.has_permission('pick_list','execute','global')
    OR rbac_internal.has_permission('dispatch','execute','global')
    OR (rbac_internal.has_permission('cycle_count','post','global') AND EXISTS (
      SELECT 1 FROM public.cycle_count_sessions s WHERE s.pick_allocation_id = pallet_pick_allocations.id AND s.status = 'approved')));

DROP POLICY IF EXISTS cycle_count_events_insert ON public.cycle_count_events;
CREATE POLICY cycle_count_events_insert ON public.cycle_count_events FOR INSERT TO authenticated
  WITH CHECK (rbac_internal.has_permission('cycle_count','count','global')
    OR rbac_internal.has_permission('cycle_count','review','global')
    OR rbac_internal.has_permission('cycle_count','post','global'));

-- Reuse immutable pallet-location rows for the child Pallet ID, while keeping
-- the original receiving allocation guard unchanged for every other insert.
CREATE OR REPLACE FUNCTION public.pallet_location_allocation_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  case_row record;
  child_row record;
  content_row record;
  location_row record;
  draft_row record;
  draft_allocation_row record;
  pallet_row record;
  allocated_cartons integer;
  allocated_quantity integer;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'committed pallet allocations are immutable' USING ERRCODE = 'read_only_sql_transaction';
  END IF;
  IF NEW.inspection_case_id IS NOT NULL THEN
    IF NOT rbac_internal.has_permission('pick_list','execute','global')
       OR NEW.committed_by_user_id IS DISTINCT FROM auth.uid()
       OR NEW.draft_id IS NOT NULL OR NEW.draft_allocation_id IS NOT NULL THEN
      RAISE EXCEPTION 'pick_list.execute and current actor are required for an inspection pallet location'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    SELECT ic.id, ic.status, ic.context_type, ic.child_pallet_id, ic.source_pallet_id,
           ic.inspection_location_id, ic.held_carton_count, ic.held_quantity,
           ic.item_id, ic.lot_id
      INTO case_row FROM public.inspection_cases ic
     WHERE ic.id = NEW.inspection_case_id AND ic.pallet_pick_allocation_id IS NOT NULL;
    IF NOT FOUND OR case_row.status <> 'open' OR case_row.context_type <> 'outbound'
       OR case_row.child_pallet_id IS DISTINCT FROM NEW.pallet_uuid
       OR case_row.inspection_location_id IS DISTINCT FROM NEW.location_id
       OR case_row.item_id IS DISTINCT FROM NEW.item_id OR case_row.lot_id IS DISTINCT FROM NEW.lot_id
       OR case_row.held_carton_count IS DISTINCT FROM NEW.carton_count
       OR case_row.held_quantity IS DISTINCT FROM NEW.quantity THEN
      RAISE EXCEPTION 'inspection pallet location must match its open case quantity and destination'
        USING ERRCODE = 'check_violation';
    END IF;
    SELECT p.status, p.parent_pallet_id, p.location_id, p.item_id, p.lot_id
      INTO child_row FROM public.pallets p WHERE p.id = NEW.pallet_uuid;
    IF NOT FOUND OR child_row.status <> 'active' OR child_row.parent_pallet_id IS DISTINCT FROM case_row.source_pallet_id
       OR child_row.location_id IS DISTINCT FROM case_row.inspection_location_id
       OR child_row.item_id IS DISTINCT FROM case_row.item_id OR child_row.lot_id IS DISTINCT FROM case_row.lot_id THEN
      RAISE EXCEPTION 'inspection child pallet must retain source lineage and use its approved destination'
        USING ERRCODE = 'check_violation';
    END IF;
    SELECT l.is_active, l.location_type INTO location_row
      FROM public.locations l WHERE l.id = NEW.location_id;
    IF NOT FOUND OR location_row.is_active IS DISTINCT FROM true OR location_row.location_type <> 'inspection' THEN
      RAISE EXCEPTION 'inspection pallet allocations require an active Inspection location'
        USING ERRCODE = 'check_violation';
    END IF;
    SELECT pc.pallet_id, pc.wrr_item_id, pc.migration_batch_id, pc.migration_source_row_id,
           pc.item_id, pc.lot_id, pc.carton_count, pc.quantity, pc.spq_snapshot
      INTO content_row FROM public.pallet_contents pc WHERE pc.id = NEW.pallet_content_id;
    IF NOT FOUND OR content_row.pallet_id IS DISTINCT FROM NEW.pallet_uuid
       OR content_row.wrr_item_id IS DISTINCT FROM NEW.wrr_item_id
       OR content_row.migration_batch_id IS DISTINCT FROM NEW.migration_batch_id
       OR content_row.migration_source_row_id IS DISTINCT FROM NEW.migration_source_row_id
       OR content_row.item_id IS DISTINCT FROM NEW.item_id OR content_row.lot_id IS DISTINCT FROM NEW.lot_id
       OR content_row.carton_count IS DISTINCT FROM NEW.carton_count
       OR content_row.quantity IS DISTINCT FROM NEW.quantity
       OR content_row.spq_snapshot IS DISTINCT FROM NEW.spq_snapshot THEN
      RAISE EXCEPTION 'inspection pallet location must match its immutable child pallet content'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NOT rbac_internal.has_permission('receiving', 'confirm', 'global')
     OR NEW.committed_by_user_id IS DISTINCT FROM public.receiving_actor_id() THEN
    RAISE EXCEPTION 'receiving.confirm and the current receiving actor are required for a committed pallet allocation'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT d.status, d.id INTO draft_row FROM public.receiving_pallet_drafts d WHERE d.id = NEW.draft_id;
  IF NOT FOUND OR draft_row.status NOT IN ('staged', 'committed') THEN
    RAISE EXCEPTION 'committed pallet allocation requires its receiving draft' USING ERRCODE = 'check_violation';
  END IF;
  SELECT a.draft_id, a.draft_content_id, a.wrr_item_id, a.item_id, a.item_code, a.lot_number,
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
  SELECT p.status, p.parent_pallet_id INTO pallet_row FROM public.pallets p WHERE p.id = NEW.pallet_uuid;
  IF NOT FOUND OR pallet_row.status <> 'active' OR pallet_row.parent_pallet_id IS NOT NULL THEN
    RAISE EXCEPTION 'a committed storage allocation must reference one active original pallet' USING ERRCODE = 'check_violation';
  END IF;
  SELECT pc.pallet_id, pc.wrr_item_id, pc.item_id, pc.lot_id, pc.carton_count, pc.quantity, pc.spq_snapshot
    INTO content_row FROM public.pallet_contents pc WHERE pc.id = NEW.pallet_content_id;
  IF NOT FOUND OR content_row.pallet_id IS DISTINCT FROM NEW.pallet_uuid
     OR content_row.wrr_item_id IS DISTINCT FROM NEW.wrr_item_id
     OR content_row.item_id IS DISTINCT FROM NEW.item_id OR content_row.lot_id IS DISTINCT FROM NEW.lot_id
     OR content_row.spq_snapshot IS DISTINCT FROM NEW.spq_snapshot THEN
    RAISE EXCEPTION 'committed pallet allocation must match its pallet content' USING ERRCODE = 'check_violation';
  END IF;
  SELECT COALESCE(sum(a.carton_count),0)::int, COALESCE(sum(a.quantity),0)::int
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

DROP POLICY IF EXISTS inspection_cases_insert ON public.inspection_cases;
CREATE POLICY inspection_cases_insert ON public.inspection_cases FOR INSERT TO authenticated
  WITH CHECK (
    (rbac_internal.has_permission('inspection','perform','global') AND opened_by = auth.uid())
    OR (context_type = 'outbound' AND rbac_internal.has_permission('pick_list','execute','global') AND opened_by = auth.uid())
  );
DROP POLICY IF EXISTS inspection_cases_select ON public.inspection_cases;
CREATE POLICY inspection_cases_select ON public.inspection_cases FOR SELECT TO authenticated
  USING (rbac_internal.has_permission('transfer','view','global')
    OR rbac_internal.has_permission('inspection','perform','global')
    OR (context_type='outbound' AND rbac_internal.has_permission('pick_list','execute','global')));

DROP POLICY IF EXISTS pallets_insert ON public.pallets;
CREATE POLICY pallets_insert ON public.pallets FOR INSERT TO authenticated
  WITH CHECK (
    status = 'active'
    AND CASE
      WHEN migration_batch_id IS NOT NULL THEN rbac_internal.has_permission('parties','manage','global')
      WHEN handling_unit_type = 'pallet' AND parent_pallet_id IS NULL THEN rbac_internal.has_permission('receiving','confirm','global')
      WHEN handling_unit_type = 'pallet' AND parent_pallet_id IS NOT NULL THEN
        (rbac_internal.has_permission('pallets','split','global') OR rbac_internal.has_permission('pick_list','execute','global'))
      WHEN handling_unit_type = 'tote' THEN (rbac_internal.has_permission('pick_list','execute','global') OR rbac_internal.has_permission('dispatch','execute','global') OR rbac_internal.has_permission('transfer','execute','global'))
      ELSE false
    END
  );
CREATE OR REPLACE FUNCTION public.pallet_pick_inspection_child_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.parent_pallet_id IS NOT NULL
     AND rbac_internal.has_permission('pick_list','execute','global')
     AND NOT rbac_internal.has_permission('pallets','split','global') THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.pallet_pick_allocations a
      JOIN public.pallet_contents pc ON pc.id = a.pallet_content_id
      JOIN public.pallets parent ON parent.id = a.source_pallet_id
      JOIN public.locations dest ON dest.id = NEW.location_id
      WHERE a.source_pallet_id = NEW.parent_pallet_id
        AND a.status = 'reserved'
        AND pc.item_id = NEW.item_id AND pc.lot_id = NEW.lot_id
        AND parent.status = 'active' AND dest.is_active AND dest.location_type = 'inspection'
        AND NEW.carton_count <= a.cartons_reserved - a.cartons_picked - a.cartons_damaged
    ) THEN
      RAISE EXCEPTION 'inspection child pallet must match an active reserved source allocation'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.pallet_pick_inspection_child_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS pallet_pick_inspection_child_guard ON public.pallets;
CREATE TRIGGER pallet_pick_inspection_child_guard
  BEFORE INSERT ON public.pallets FOR EACH ROW EXECUTE FUNCTION public.pallet_pick_inspection_child_guard();
DROP POLICY IF EXISTS pallet_contents_insert ON public.pallet_contents;
CREATE POLICY pallet_contents_insert ON public.pallet_contents FOR INSERT TO authenticated
  WITH CHECK (rbac_internal.has_permission('receiving','confirm','global') OR rbac_internal.has_permission('pallets','split','global')
    OR (rbac_internal.has_permission('pick_list','execute','global') AND EXISTS (
      SELECT 1 FROM public.inspection_cases ic WHERE ic.context_type='outbound'
        AND ic.child_pallet_id = pallet_contents.pallet_id AND ic.status='open'
        AND ic.item_id = pallet_contents.item_id AND ic.lot_id = pallet_contents.lot_id
        AND ic.held_carton_count = pallet_contents.carton_count AND ic.held_quantity = pallet_contents.quantity
    )));
DROP POLICY IF EXISTS pallet_location_allocations_insert ON public.pallet_location_allocations;
CREATE POLICY pallet_location_allocations_insert ON public.pallet_location_allocations FOR INSERT TO authenticated
  WITH CHECK (
    (rbac_internal.has_permission('receiving','confirm','global') AND committed_by_user_id = public.receiving_actor_id())
    OR (rbac_internal.has_permission('parties','manage','global')
      AND committed_by_user_id = public.receiving_actor_id()
      AND migration_batch_id IS NOT NULL AND migration_source_row_id IS NOT NULL
      AND draft_id IS NULL AND draft_allocation_id IS NULL AND wrr_item_id IS NULL
      AND EXISTS (SELECT 1 FROM public.migration_batches b WHERE b.id = migration_batch_id AND b.status = 'committed'))
    OR (rbac_internal.has_permission('pick_list','execute','global') AND committed_by_user_id = auth.uid()
      AND inspection_case_id IS NOT NULL AND draft_id IS NULL AND draft_allocation_id IS NULL
      AND EXISTS (SELECT 1 FROM public.inspection_cases ic WHERE ic.id = inspection_case_id
        AND ic.context_type='outbound' AND ic.status='open'
        AND ic.child_pallet_id = pallet_uuid AND ic.inspection_location_id = location_id
        AND ic.item_id = item_id AND ic.lot_id = lot_id
        AND ic.held_carton_count = carton_count AND ic.held_quantity = quantity))
  );
DROP POLICY IF EXISTS pallet_events_insert ON public.pallet_events;
CREATE POLICY pallet_events_insert ON public.pallet_events FOR INSERT TO authenticated
  WITH CHECK (actor_user_id = public.receiving_actor_id()
    AND (rbac_internal.has_permission('receiving','confirm','global') OR rbac_internal.has_permission('pallets','split','global')
      OR rbac_internal.has_permission('pick_list','execute','global') OR rbac_internal.has_permission('dispatch','execute','global')
      OR rbac_internal.has_permission('cycle_count','post','global')));
ALTER TABLE public.pallet_events DROP CONSTRAINT IF EXISTS pallet_events_type_check;
ALTER TABLE public.pallet_events ADD CONSTRAINT pallet_events_type_check CHECK (event_type IN (
  'received','label_reprinted','split','breakout','placed','released','outbound_created','outbound_verified',
  'outbound_dispatched','outbound_label_print_requested','source_pick_consumed','turnover_palletized','inspection_hold','source_reconciled'
));

DROP POLICY IF EXISTS pallet_allocation_movements_insert ON public.pallet_allocation_movements;
CREATE POLICY pallet_allocation_movements_insert ON public.pallet_allocation_movements FOR INSERT TO authenticated
  WITH CHECK (
    actor_user_id = auth.uid()
    AND (
      (movement_type = 'dispatch' AND rbac_internal.has_permission('dispatch','execute','global'))
      OR (movement_type = 'inspection_hold' AND rbac_internal.has_permission('pick_list','execute','global')
        AND EXISTS (SELECT 1 FROM public.pallet_pick_allocations a
          WHERE a.id = pallet_pick_allocation_id AND a.status = 'short'
            AND a.inspection_case_id = inspection_case_id AND a.cartons_damaged = cartons_removed
            AND a.source_pallet_id = pallet_id AND a.pallet_content_id = pallet_content_id
            AND a.source_location_id = location_id AND a.damaged_child_pallet_id = destination_pallet_id)
        AND EXISTS (SELECT 1 FROM public.locations l WHERE l.id = destination_location_id AND l.location_type = 'inspection' AND l.is_active))
      OR (movement_type = 'source_reconciliation' AND rbac_internal.has_permission('cycle_count','post','global')
        AND EXISTS (SELECT 1 FROM public.cycle_count_sessions s
          WHERE s.id = pallet_allocation_movements.cycle_count_session_id
            AND s.pick_list_id = pallet_allocation_movements.pick_list_id
            AND s.pick_allocation_id = pallet_allocation_movements.pallet_pick_allocation_id AND s.status = 'approved')
        AND EXISTS (SELECT 1 FROM public.pallet_pick_allocations a
          WHERE a.id = pallet_allocation_movements.pallet_pick_allocation_id AND a.source_pallet_id = pallet_allocation_movements.pallet_id
            AND a.pallet_content_id = pallet_allocation_movements.pallet_content_id AND a.source_location_id = pallet_allocation_movements.location_id))
    )
  );

GRANT SELECT, INSERT, UPDATE ON public.inspection_cases, public.pallet_pick_allocations,
  public.pallet_allocation_movements, public.pallets, public.pallet_contents,
  public.pallet_location_allocations, public.pallet_events TO authenticated;

COMMIT;
-- Post-manifest physical discrepancy routing. The RPC requires an exact frozen-manifest
-- source allocation and writes the movement, child pallet, balances, commitment,
-- source-pick state, and manifest voiding in one transaction.
ALTER TABLE public.pallet_allocation_movements
  ADD COLUMN outbound_manifest_id uuid REFERENCES public.outbound_pallet_manifests(id) ON DELETE RESTRICT,
  ADD COLUMN outbound_manifest_line_id uuid REFERENCES public.outbound_pallet_manifest_lines(id) ON DELETE RESTRICT,
  ADD COLUMN outbound_discrepancy_case_id uuid REFERENCES public.outbound_discrepancy_cases(id) ON DELETE RESTRICT,
  ADD COLUMN client_request_id uuid;
ALTER TABLE public.pallet_allocation_movements
  DROP CONSTRAINT IF EXISTS pallet_allocation_movements_movement_type_check,
  DROP CONSTRAINT IF EXISTS pallet_allocation_movement_destination_check;
ALTER TABLE public.pallet_allocation_movements
  ADD CONSTRAINT pallet_allocation_movements_movement_type_check CHECK (movement_type IN ('dispatch','inspection_hold','source_reconciliation','outbound_discrepancy_hold')),
  ADD CONSTRAINT pallet_allocation_movement_destination_check CHECK (
    (movement_type = 'dispatch' AND destination_pallet_id IS NULL AND destination_location_id IS NULL AND inspection_case_id IS NULL AND cycle_count_session_id IS NULL AND outbound_manifest_id IS NULL AND outbound_manifest_line_id IS NULL AND outbound_discrepancy_case_id IS NULL)
    OR (movement_type = 'inspection_hold' AND destination_pallet_id IS NOT NULL AND destination_location_id IS NOT NULL AND inspection_case_id IS NOT NULL AND cycle_count_session_id IS NULL AND outbound_manifest_id IS NULL AND outbound_manifest_line_id IS NULL AND outbound_discrepancy_case_id IS NULL)
    OR (movement_type = 'source_reconciliation' AND destination_pallet_id IS NULL AND destination_location_id IS NULL AND inspection_case_id IS NULL AND cycle_count_session_id IS NOT NULL AND outbound_manifest_id IS NULL AND outbound_manifest_line_id IS NULL AND outbound_discrepancy_case_id IS NULL)
    OR (movement_type = 'outbound_discrepancy_hold' AND destination_pallet_id IS NOT NULL AND destination_location_id IS NOT NULL AND inspection_case_id IS NOT NULL AND cycle_count_session_id IS NULL AND outbound_manifest_id IS NOT NULL AND outbound_manifest_line_id IS NOT NULL AND outbound_discrepancy_case_id IS NOT NULL)
  );
CREATE UNIQUE INDEX pallet_allocation_outbound_discrepancy_unique
  ON public.pallet_allocation_movements (outbound_discrepancy_case_id)
  WHERE movement_type = 'outbound_discrepancy_hold';
CREATE UNIQUE INDEX pallet_allocation_outbound_discrepancy_request_unique
  ON public.pallet_allocation_movements (client_request_id)
  WHERE client_request_id IS NOT NULL;

CREATE TABLE public.outbound_discrepancy_physical_commands (
  client_request_id uuid PRIMARY KEY,
  case_id uuid NOT NULL UNIQUE REFERENCES public.outbound_discrepancy_cases(id) ON DELETE RESTRICT,
  allocation_id uuid NOT NULL REFERENCES public.pallet_pick_allocations(id) ON DELETE RESTRICT,
  source_pallet_id uuid NOT NULL REFERENCES public.pallets(id) ON DELETE RESTRICT,
  child_pallet_id uuid NOT NULL,
  destination_location_id uuid NOT NULL REFERENCES public.locations(id) ON DELETE RESTRICT,
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  lot_id uuid NOT NULL REFERENCES public.lots(id) ON DELETE RESTRICT,
  cartons integer NOT NULL CHECK (cartons > 0),
  spq integer NOT NULL CHECK (spq > 0),
  actor_user_id uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK (btrim(reason) <> ''),
  created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.outbound_discrepancy_physical_commands FROM PUBLIC, anon, authenticated;

-- This is the one-use authorization proof for the child-pallet trigger. Its
-- only INSERT is inside the SECURITY DEFINER command below; app roles cannot
-- forge or consume a row through direct table access.
CREATE OR REPLACE FUNCTION public.pallet_contents_integrity_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  lot_item uuid;
  lot_line uuid;
  line_owner uuid;
  item_owner uuid;
  item_active boolean;
  lot_batch_id uuid;
  pallet_batch_id uuid;
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.outbound_discrepancy_physical_commands cmd
    JOIN public.pallet_pick_allocations a ON a.id = cmd.allocation_id
    JOIN public.pallet_contents src ON src.id = a.pallet_content_id
    WHERE cmd.child_pallet_id = NEW.pallet_id AND cmd.actor_user_id = auth.uid()
      AND cmd.item_id = NEW.item_id AND cmd.lot_id = NEW.lot_id AND cmd.cartons = NEW.carton_count
      AND cmd.spq = NEW.spq_snapshot AND a.source_pallet_id = cmd.source_pallet_id
      AND NEW.wrr_item_id IS NOT DISTINCT FROM src.wrr_item_id
      AND NEW.migration_batch_id IS NOT DISTINCT FROM src.migration_batch_id
      AND NEW.migration_source_row_id IS NOT DISTINCT FROM src.migration_source_row_id
      AND NEW.quantity = cmd.cartons * cmd.spq
  ) THEN
    IF NOT EXISTS (SELECT 1 FROM public.lots l WHERE l.id = NEW.lot_id AND l.item_id = NEW.item_id) THEN
      RAISE EXCEPTION 'disposition child content must match its source lot and item' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  SELECT item_id, migration_batch_id, wrr_item_id INTO lot_item, lot_batch_id, lot_line
    FROM public.lots WHERE id = NEW.lot_id;
  SELECT migration_batch_id INTO pallet_batch_id FROM public.pallets WHERE id = NEW.pallet_id;
  IF NEW.wrr_item_id IS NULL THEN
    IF NEW.migration_source_row_id IS NULL OR pallet_batch_id IS NULL
       OR NOT rbac_internal.has_permission('parties','manage','global')
       OR (lot_batch_id IS NOT NULL AND lot_batch_id IS DISTINCT FROM pallet_batch_id)
       OR NOT EXISTS (
         SELECT 1 FROM public.migration_source_rows r JOIN public.migration_batches b ON b.id = r.batch_id
         JOIN public.migration_sheet_scopes s ON s.id = r.scope_id JOIN public.items i ON i.id = NEW.item_id
         JOIN public.lots l ON l.id = NEW.lot_id
         WHERE r.id = NEW.migration_source_row_id AND r.batch_id = pallet_batch_id
           AND r.phase = 'opening_snapshot' AND b.status IN ('approved','committed')
           AND s.flow_type = l.flow_type AND i.id = l.item_id AND lower(l.lot_number) = lower(r.normalized_data->>'lot_number')
           AND lower(i.code) = lower(r.normalized_data->>'item_code')
           AND ((s.flow_type <> 'vmi' AND l.owner_party_id IS NOT DISTINCT FROM
             (SELECT p.id FROM public.parties p WHERE lower(p.name)=lower(r.normalized_data->>'owner_party') LIMIT 1))
             OR (s.flow_type = 'vmi' AND l.owner_party_id=
             (SELECT p.id FROM public.parties p WHERE lower(p.name)=lower(r.normalized_data->>'owner_party') LIMIT 1)))
       ) THEN RAISE EXCEPTION 'migration pallet contents require an approved opening source row and matching batch' USING ERRCODE = 'check_violation'; END IF;
    SELECT is_active INTO item_active FROM public.items WHERE id = NEW.item_id;
    IF item_active IS DISTINCT FROM true OR lot_item IS DISTINCT FROM NEW.item_id THEN
      RAISE EXCEPTION 'migration pallet content item must be active and match its lot' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  SELECT wi.item_id INTO lot_item FROM public.wrr_items wi WHERE wi.id = NEW.wrr_item_id;
  SELECT l.wrr_item_id INTO lot_line FROM public.lots l WHERE l.id = NEW.lot_id;
  IF lot_item IS DISTINCT FROM NEW.item_id OR lot_line IS DISTINCT FROM NEW.wrr_item_id THEN
    RAISE EXCEPTION 'pallet content item, lot and WRR line must identify the same enrolled item and receipt' USING ERRCODE = 'check_violation';
  END IF;
  SELECT wd.vendor_party_id INTO line_owner FROM public.wrr_items wi JOIN public.wrr_documents wd ON wd.id = wi.wrr_id WHERE wi.id = NEW.wrr_item_id;
  SELECT i.default_supplier_party_id, i.is_active INTO item_owner, item_active FROM public.items i WHERE i.id = NEW.item_id;
  IF item_active IS DISTINCT FROM true OR item_owner IS DISTINCT FROM line_owner THEN
    RAISE EXCEPTION 'pallet content item must be active and enrolled to the WRR organization' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.pallet_contents_integrity_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.pallet_contents_integrity_guard() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.pallet_contents_staged_draft_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' AND EXISTS (
    SELECT 1 FROM public.outbound_discrepancy_physical_commands cmd
    JOIN public.pallet_pick_allocations a ON a.id = cmd.allocation_id
    JOIN public.pallets child ON child.id = NEW.pallet_id
    WHERE cmd.child_pallet_id = NEW.pallet_id AND cmd.actor_user_id = auth.uid()
      AND cmd.item_id = NEW.item_id AND cmd.lot_id = NEW.lot_id AND cmd.cartons = NEW.carton_count
      AND cmd.spq = NEW.spq_snapshot AND NEW.quantity = cmd.cartons * cmd.spq
      AND NEW.wrr_item_id IS NOT DISTINCT FROM (SELECT pc.wrr_item_id FROM public.pallet_contents pc WHERE pc.id = a.pallet_content_id)
      AND NEW.migration_batch_id IS NOT DISTINCT FROM (SELECT pc.migration_batch_id FROM public.pallet_contents pc WHERE pc.id = a.pallet_content_id)
      AND NEW.migration_source_row_id IS NOT DISTINCT FROM (SELECT pc.migration_source_row_id FROM public.pallet_contents pc WHERE pc.id = a.pallet_content_id)
      AND child.parent_pallet_id = cmd.source_pallet_id AND child.location_id = cmd.destination_location_id
  ) THEN RETURN NEW; END IF;
  IF TG_OP <> 'INSERT' OR NOT EXISTS (
    SELECT 1 FROM public.pallets p JOIN public.receiving_pallet_drafts d ON d.pallet_id = p.pallet_id
    WHERE p.id = NEW.pallet_id AND p.status = 'active' AND d.status = 'staged'
  ) THEN
    IF TG_OP = 'INSERT' AND NEW.wrr_item_id IS NULL AND NEW.migration_batch_id IS NOT NULL
       AND rbac_internal.has_permission('parties','manage','global')
       AND EXISTS (SELECT 1 FROM public.migration_batches b WHERE b.id = NEW.migration_batch_id AND b.status = 'committed') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'pallet contents may only be appended by a staged receiving draft, approved turnover, inbound or authorized outbound disposition'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.pallet_contents_staged_draft_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.pallet_contents_staged_draft_guard() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.pallet_location_allocation_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  pallet_row record; content_row record; location_row record;
  allocated_cartons integer; allocated_quantity integer;
  transfer_out_cartons integer; transfer_out_quantity integer;
  dispatched_cartons integer; dispatched_quantity integer;
  outbound_command boolean;
BEGIN
  SELECT EXISTS (SELECT 1 FROM public.outbound_discrepancy_physical_commands cmd
    WHERE cmd.child_pallet_id = NEW.pallet_uuid AND cmd.actor_user_id = NEW.committed_by_user_id
      AND cmd.actor_user_id = auth.uid() AND cmd.destination_location_id = NEW.location_id
      AND cmd.item_id = NEW.item_id AND cmd.lot_id = NEW.lot_id AND cmd.cartons = NEW.carton_count
      AND cmd.spq = NEW.spq_snapshot AND NEW.quantity = cmd.cartons * cmd.spq
      AND EXISTS (SELECT 1 FROM public.pallets child WHERE child.id = NEW.pallet_uuid
        AND child.parent_pallet_id = cmd.source_pallet_id AND child.location_id = cmd.destination_location_id)
      AND EXISTS (SELECT 1 FROM public.pallet_contents pc WHERE pc.id = NEW.pallet_content_id
        AND pc.pallet_id = NEW.pallet_uuid AND pc.item_id = NEW.item_id AND pc.lot_id = NEW.lot_id
        AND pc.carton_count = NEW.carton_count AND pc.quantity = NEW.quantity AND pc.spq_snapshot = NEW.spq_snapshot)
  ) INTO outbound_command;
  IF NOT outbound_command AND NEW.draft_allocation_id IS NULL AND NOT EXISTS (
    SELECT 1 FROM public.pallet_transfer_movements m WHERE m.actor_user_id=NEW.committed_by_user_id
      AND m.destination_pallet_id=NEW.pallet_uuid AND m.destination_content_id=NEW.pallet_content_id
      AND m.destination_location_id=NEW.location_id AND m.carton_count=NEW.carton_count
      AND m.quantity=NEW.quantity AND m.spq_snapshot=NEW.spq_snapshot
  ) AND NOT EXISTS (
    SELECT 1 FROM public.inbound_pallet_disposition_content_staging s
    JOIN public.inspection_case_pallet_holds h ON h.id=s.source_hold_id
    JOIN public.inspection_cases c ON c.id=h.inspection_case_id
    WHERE s.command_id=nullif(current_setting('wims.inbound_disposition_command_id',true),'')::uuid
      AND s.child_pallet_id=NEW.pallet_uuid AND s.source_pallet_id=h.pallet_id
      AND s.actor_user_id=NEW.committed_by_user_id AND s.actor_user_id=auth.uid()
      AND s.wrr_item_id=NEW.wrr_item_id AND s.item_id=NEW.item_id AND s.lot_id=NEW.lot_id
      AND s.destination_location_id=NEW.location_id AND s.carton_count=NEW.carton_count
      AND s.quantity=NEW.quantity AND s.spq_snapshot=NEW.spq_snapshot
      AND c.context_type='inbound' AND c.source_ref_type='wrr_item' AND c.status='open'
  ) THEN RAISE EXCEPTION 'destination allocation requires a matching transfer, inbound disposition, or authorized outbound disposition' USING ERRCODE='23514'; END IF;
  IF NEW.draft_allocation_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.receiving_pallet_draft_allocations a WHERE a.id=NEW.draft_allocation_id
      AND a.draft_id=NEW.draft_id AND a.wrr_item_id=NEW.wrr_item_id AND a.item_id=NEW.item_id
      AND a.item_code=NEW.item_code AND a.lot_number=NEW.lot_number AND a.location_id=NEW.location_id
      AND a.carton_count=NEW.carton_count AND a.quantity=NEW.quantity AND a.spq_snapshot=NEW.spq_snapshot
      AND a.unit_cbm=NEW.unit_cbm
  ) THEN RAISE EXCEPTION 'committed pallet allocation must match its saved draft allocation' USING ERRCODE='23514'; END IF;
  SELECT p.status,p.parent_pallet_id INTO pallet_row FROM public.pallets p WHERE p.id=NEW.pallet_uuid;
  IF NOT FOUND OR pallet_row.status<>'active' THEN RAISE EXCEPTION 'allocation must reference an active pallet' USING ERRCODE='23514'; END IF;
  SELECT pc.pallet_id,pc.wrr_item_id,pc.item_id,pc.lot_id,pc.carton_count,pc.quantity,pc.spq_snapshot
    INTO content_row FROM public.pallet_contents pc WHERE pc.id=NEW.pallet_content_id;
  IF NOT FOUND OR content_row.pallet_id IS DISTINCT FROM NEW.pallet_uuid OR content_row.wrr_item_id IS DISTINCT FROM NEW.wrr_item_id
    OR content_row.item_id IS DISTINCT FROM NEW.item_id OR content_row.lot_id IS DISTINCT FROM NEW.lot_id
    OR content_row.spq_snapshot IS DISTINCT FROM NEW.spq_snapshot THEN
    RAISE EXCEPTION 'committed pallet allocation must match its pallet content' USING ERRCODE='23514';
  END IF;
  SELECT COALESCE(sum(a.carton_count),0)::int,COALESCE(sum(a.quantity),0)::int INTO allocated_cartons,allocated_quantity
    FROM public.pallet_location_allocations a WHERE a.pallet_content_id=NEW.pallet_content_id;
  SELECT COALESCE(sum(m.carton_count),0)::int,COALESCE(sum(m.quantity),0)::int INTO transfer_out_cartons,transfer_out_quantity
    FROM public.pallet_transfer_movements m WHERE m.source_content_id=NEW.pallet_content_id;
  SELECT COALESCE(sum(m.cartons_removed),0)::int,COALESCE(sum(m.quantity_removed),0)::int INTO dispatched_cartons,dispatched_quantity
    FROM public.pallet_allocation_movements m WHERE m.pallet_content_id=NEW.pallet_content_id AND m.pallet_id=NEW.pallet_uuid;
  IF allocated_cartons+NEW.carton_count-transfer_out_cartons-dispatched_cartons>content_row.carton_count
    OR allocated_quantity+NEW.quantity-transfer_out_quantity-dispatched_quantity>content_row.quantity THEN
    RAISE EXCEPTION 'committed pallet allocations exceed their pallet content' USING ERRCODE='23514';
  END IF;
  SELECT l.is_active,l.location_type INTO location_row FROM public.locations l WHERE l.id=NEW.location_id;
  IF NOT FOUND OR location_row.is_active IS DISTINCT FROM true
     OR (location_row.location_type<>'storage' AND NOT (outbound_command AND location_row.location_type='inspection')) THEN
    RAISE EXCEPTION 'committed pallet allocations require an active storage location or authorized Inspection destination' USING ERRCODE='23514';
  END IF;
  IF TG_OP='UPDATE' OR TG_OP='DELETE' THEN RAISE EXCEPTION 'committed pallet allocations are immutable' USING ERRCODE='read_only_sql_transaction'; END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.pallet_location_allocation_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.pallet_location_allocation_guard() FROM PUBLIC, anon, authenticated;

-- Inspection is an active non-storage destination. It has no storage-slot
-- capacity accounting, but it must still exist and be active.
CREATE OR REPLACE FUNCTION public.assert_storage_position_capacity(p_location_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_location public.locations%ROWTYPE;
  v_count integer;
  v_cbm numeric;
  v_weight numeric;
  v_height numeric;
  v_unverified boolean;
  v_effective_cbm numeric;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_location_id::text, 0));
  SELECT * INTO v_location FROM public.locations WHERE id=p_location_id FOR UPDATE;
  IF NOT FOUND OR NOT v_location.is_active THEN
    RAISE EXCEPTION 'Storage position is unavailable.' USING ERRCODE='23514', CONSTRAINT='storage_position_unavailable';
  END IF;
  IF v_location.location_type = 'inspection' THEN RETURN; END IF;
  IF v_location.location_type <> 'storage' THEN
    RAISE EXCEPTION 'Storage position is unavailable.' USING ERRCODE='23514', CONSTRAINT='storage_position_unavailable';
  END IF;
  WITH transfer_out AS (
    SELECT source_pallet_id,source_content_id,source_location_id,sum(carton_count)::integer cartons
    FROM public.pallet_transfer_movements
    GROUP BY source_pallet_id,source_content_id,source_location_id
  ), dispatch_out AS (
    SELECT pallet_id,pallet_content_id,location_id,sum(cartons_removed)::integer cartons
    FROM public.pallet_allocation_movements
    GROUP BY pallet_id,pallet_content_id,location_id
  ), remaining_allocations AS (
    SELECT a.pallet_uuid,a.pallet_content_id,a.location_id,
      GREATEST(0,sum(a.carton_count)-COALESCE(max(t.cartons),0)-COALESCE(max(d.cartons),0))::integer AS cartons,
      max(a.unit_cbm) AS unit_cbm,max(a.unit_weight_kg) AS unit_weight_kg
    FROM public.pallet_location_allocations a
    LEFT JOIN transfer_out t ON t.source_pallet_id=a.pallet_uuid
      AND t.source_content_id=a.pallet_content_id AND t.source_location_id=a.location_id
    LEFT JOIN dispatch_out d ON d.pallet_id=a.pallet_uuid
      AND d.pallet_content_id=a.pallet_content_id AND d.location_id=a.location_id
    GROUP BY a.pallet_uuid,a.pallet_content_id,a.location_id
  ), active AS (
    SELECT p.id AS pallet_id, p.length_cm, p.width_cm, p.height_cm, p.weight_kg,
      COALESCE((SELECT sum(r.cartons*r.unit_cbm) FROM remaining_allocations r
        WHERE r.pallet_uuid=p.id AND r.location_id=p_location_id),
        (SELECT sum(pc.carton_count*COALESCE(pc.unit_cbm_snapshot,wi.unit_cbm,0)) FROM public.pallet_contents pc
         LEFT JOIN public.wrr_items wi ON wi.id=pc.wrr_item_id WHERE pc.pallet_id=p.id AND p.location_id=p_location_id),0) AS cbm,
      COALESCE((SELECT sum(r.cartons*r.unit_weight_kg) FROM remaining_allocations r
        WHERE r.pallet_uuid=p.id AND r.location_id=p_location_id),p.weight_kg) AS weight
    FROM public.pallets p
    WHERE p.status='active' AND (p.location_id=p_location_id OR EXISTS (
      SELECT 1 FROM remaining_allocations r WHERE r.pallet_uuid=p.id AND r.location_id=p_location_id AND r.cartons>0))
  ), staged AS (
    SELECT d.id AS draft_id,d.measured_length_cm AS length_cm,d.measured_width_cm AS width_cm,d.measured_height_cm AS height_cm,
      COALESCE(d.measured_weight_kg,d.estimated_weight_kg) AS weight,sum(a.carton_count*a.unit_cbm) AS cbm
    FROM public.receiving_pallet_drafts d JOIN public.receiving_pallet_draft_allocations a ON a.draft_id=d.id
    WHERE d.status='staged' AND a.location_id=p_location_id
    GROUP BY d.id,d.measured_length_cm,d.measured_width_cm,d.measured_height_cm,d.measured_weight_kg,d.estimated_weight_kg
  ), all_units AS (
    SELECT pallet_id::text AS id,length_cm,width_cm,height_cm,weight,cbm FROM active
    UNION ALL SELECT draft_id::text,length_cm,width_cm,height_cm,weight,cbm FROM staged
  )
  SELECT count(*)::int,COALESCE(sum(cbm),0),COALESCE(sum(weight),0),COALESCE(sum(height_cm),0),
    COALESCE(bool_or(length_cm IS NULL OR width_cm IS NULL OR height_cm IS NULL OR weight IS NULL),false)
  INTO v_count,v_cbm,v_weight,v_height,v_unverified FROM all_units;
  IF v_count=0 THEN RETURN; END IF;
  IF v_location.length_cm IS NULL OR v_location.width_cm IS NULL OR v_location.height_cm IS NULL
    OR v_location.max_cbm_capacity IS NULL OR v_location.max_weight_kg IS NULL THEN
    RAISE EXCEPTION 'Storage position capacity is unverified.' USING ERRCODE='23514', CONSTRAINT='storage_position_unverified';
  END IF;
  v_effective_cbm:=LEAST(v_location.max_cbm_capacity,round(v_location.length_cm*v_location.width_cm*v_location.height_cm/1000000,4));
  IF v_unverified THEN RAISE EXCEPTION 'Pallet fit cannot be verified for this Storage position.' USING ERRCODE='23514', CONSTRAINT='storage_position_unverified'; END IF;
  IF v_count>v_location.max_pallet_count THEN RAISE EXCEPTION 'Storage position pallet-count limit exceeded.' USING ERRCODE='23514', CONSTRAINT='storage_position_pallet_count'; END IF;
  IF v_cbm>v_effective_cbm+0.0001 THEN RAISE EXCEPTION 'Storage position CBM capacity exceeded.' USING ERRCODE='23514', CONSTRAINT='storage_position_cbm_capacity'; END IF;
  IF v_weight>v_location.max_weight_kg+0.001 THEN RAISE EXCEPTION 'Storage position weight limit exceeded.' USING ERRCODE='23514', CONSTRAINT='storage_position_weight_limit'; END IF;
  IF EXISTS (
    WITH transfer_out AS (
      SELECT source_pallet_id,source_content_id,source_location_id,sum(carton_count)::integer cartons
      FROM public.pallet_transfer_movements GROUP BY source_pallet_id,source_content_id,source_location_id
    ), dispatch_out AS (
      SELECT pallet_id,pallet_content_id,location_id,sum(cartons_removed)::integer cartons
      FROM public.pallet_allocation_movements GROUP BY pallet_id,pallet_content_id,location_id
    ), remaining_allocations AS (
      SELECT a.pallet_uuid,a.pallet_content_id,a.location_id,
        GREATEST(0,sum(a.carton_count)-COALESCE(max(t.cartons),0)-COALESCE(max(d.cartons),0))::integer AS cartons
      FROM public.pallet_location_allocations a
      LEFT JOIN transfer_out t ON t.source_pallet_id=a.pallet_uuid
        AND t.source_content_id=a.pallet_content_id AND t.source_location_id=a.location_id
      LEFT JOIN dispatch_out d ON d.pallet_id=a.pallet_uuid
        AND d.pallet_content_id=a.pallet_content_id AND d.location_id=a.location_id
      GROUP BY a.pallet_uuid,a.pallet_content_id,a.location_id
    ), pallets_here AS (
      SELECT p.length_cm,p.width_cm,p.height_cm FROM public.pallets p WHERE p.status='active'
        AND (p.location_id=p_location_id OR EXISTS (SELECT 1 FROM remaining_allocations r
          WHERE r.pallet_uuid=p.id AND r.location_id=p_location_id AND r.cartons>0))
      UNION ALL SELECT d.measured_length_cm,d.measured_width_cm,d.measured_height_cm FROM public.receiving_pallet_drafts d
        JOIN public.receiving_pallet_draft_allocations a ON a.draft_id=d.id WHERE d.status='staged' AND a.location_id=p_location_id GROUP BY d.id
    ) SELECT 1 FROM pallets_here p WHERE NOT ((p.length_cm<=v_location.length_cm AND p.width_cm<=v_location.width_cm)
      OR (p.width_cm<=v_location.length_cm AND p.length_cm<=v_location.width_cm)) OR p.height_cm>v_location.height_cm
  ) THEN RAISE EXCEPTION 'Pallet dimensions exceed the Storage position dimensions.' USING ERRCODE='23514', CONSTRAINT='storage_position_dimensions'; END IF;
  IF v_count>1 AND (NOT v_location.stacking_allowed OR v_location.max_stack_height_cm IS NULL OR v_height>LEAST(v_location.max_stack_height_cm,v_location.height_cm)) THEN
    RAISE EXCEPTION 'Configured stacking height is insufficient for these pallets.' USING ERRCODE='23514', CONSTRAINT='storage_position_stacking_height';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.guard_outbound_discrepancy_case()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'outbound discrepancy cases are retained for audit' USING ERRCODE = 'read_only_sql_transaction';
  END IF;
  IF (NEW.id, NEW.pick_list_id, NEW.manifest_id, NEW.pallet_id, NEW.case_key, NEW.item_id, NEW.lot_id,
      NEW.item_code_snapshot, NEW.lot_number_snapshot, NEW.unresolved_description, NEW.expected_cartons,
      NEW.expected_quantity, NEW.opened_by, NEW.opened_at)
     IS DISTINCT FROM
     (OLD.id, OLD.pick_list_id, OLD.manifest_id, OLD.pallet_id, OLD.case_key, OLD.item_id, OLD.lot_id,
      OLD.item_code_snapshot, OLD.lot_number_snapshot, OLD.unresolved_description, OLD.expected_cartons,
      OLD.expected_quantity, OLD.opened_by, OLD.opened_at) THEN
    RAISE EXCEPTION 'outbound discrepancy identity is immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'resolved' OR NEW.status NOT IN ('open','pending_physical_resolution','resolved') THEN
    RAISE EXCEPTION 'resolved outbound discrepancies are immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status = 'pending_physical_resolution' AND NOT EXISTS (
    SELECT 1 FROM public.pallet_allocation_movements m
    WHERE m.outbound_discrepancy_case_id = NEW.id AND m.movement_type = 'outbound_discrepancy_hold'
      AND m.cartons_removed > 0 AND m.quantity_removed = m.cartons_removed * m.spq_snapshot
  ) THEN
    RAISE EXCEPTION 'physical movement evidence is required before discrepancy recovery' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status = 'resolved' AND (
      NEW.resolved_by IS DISTINCT FROM auth.uid() OR NEW.resolved_at IS NULL
      OR NEW.resolution_reason IS NULL OR btrim(NEW.resolution_reason) = ''
      OR NOT rbac_internal.has_permission('inspection','resolve','global')
      OR NEW.resolution_code <> 'replacement_manifest_verified'
      OR NEW.replacement_manifest_id IS NULL
      OR NOT EXISTS (SELECT 1 FROM public.outbound_pallet_manifests m
        WHERE m.id = NEW.replacement_manifest_id AND m.pick_list_id = NEW.pick_list_id AND m.status = 'verified')
      OR NOT EXISTS (SELECT 1 FROM public.pallet_allocation_movements m
        JOIN public.inspection_cases ic ON ic.id = m.inspection_case_id
        WHERE m.outbound_discrepancy_case_id = NEW.id AND m.movement_type = 'outbound_discrepancy_hold'
          AND ic.status <> 'open')
  ) THEN
    RAISE EXCEPTION 'verified replacement manifest and completed physical inspection are required to close discrepancy'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_outbound_discrepancy_case() FROM PUBLIC, anon, authenticated;

-- Permit a picked source only when this exact private command row authorizes
-- this child. Authenticated users have no table privileges on the command.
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
      LEFT JOIN public.outbound_discrepancy_physical_commands cmd ON cmd.child_pallet_id = NEW.id
      WHERE a.source_pallet_id = NEW.parent_pallet_id
        AND a.status IN ('reserved','picked')
        AND (a.status = 'reserved' OR EXISTS (
          SELECT 1 FROM public.outbound_discrepancy_cases c
          WHERE c.id = cmd.case_id AND c.status = 'open' AND c.condition = 'damaged'
            AND c.item_id = a.item_id AND c.lot_id = a.lot_id
            AND cmd.allocation_id = a.id AND cmd.source_pallet_id = a.source_pallet_id
            AND cmd.destination_location_id = NEW.location_id AND cmd.item_id = NEW.item_id
            AND cmd.lot_id = NEW.lot_id AND cmd.cartons = NEW.carton_count
            AND cmd.actor_user_id = auth.uid()
            AND c.pick_list_id = (SELECT pli.pick_list_id FROM public.pick_list_items pli WHERE pli.id = a.pick_list_item_id)
        ))
        AND pc.item_id = NEW.item_id AND pc.lot_id = NEW.lot_id
        AND parent.status = 'active' AND dest.is_active AND dest.location_type = 'inspection'
        AND NEW.carton_count <= CASE WHEN a.status = 'picked' THEN a.cartons_picked
          ELSE a.cartons_reserved - a.cartons_picked - a.cartons_damaged END
    ) THEN
      RAISE EXCEPTION 'inspection child pallet must match an authorized source allocation'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.resolve_outbound_discrepancy_to_inspection(
  p_case_id uuid, p_allocation_id uuid, p_destination_location_id uuid,
  p_cartons integer, p_reason text, p_request_id uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_case public.outbound_discrepancy_cases%ROWTYPE;
  v_manifest public.outbound_pallet_manifests%ROWTYPE;
  v_pick public.pick_lists%ROWTYPE;
  v_alloc public.pallet_pick_allocations%ROWTYPE;
  v_source public.pallet_location_allocations%ROWTYPE;
  v_content public.pallet_contents%ROWTYPE;
  v_destination public.locations%ROWTYPE;
  v_commitment public.inventory_commitment_lines%ROWTYPE;
  v_source_balance public.lot_location_balances%ROWTYPE;
  v_dest_balance public.lot_location_balances%ROWTYPE;
  v_line_id uuid;
  v_manifest_line_id uuid;
  v_child_id uuid;
  v_child_code text;
  v_case_id uuid;
  v_move_id uuid;
  v_qty integer;
  v_existing_request uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT rbac_internal.has_permission('inspection','resolve','global')
     OR NOT rbac_internal.has_permission('dispatch','execute','global') THEN
    RAISE EXCEPTION 'inspection.resolve and dispatch.execute are required' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_cartons <= 0 OR p_request_id IS NULL OR p_reason IS NULL OR btrim(p_reason) = '' OR length(p_reason) > 1000 THEN
    RAISE EXCEPTION 'invalid physical discrepancy resolution input' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO v_case FROM public.outbound_discrepancy_cases WHERE id = p_case_id FOR UPDATE;
  SELECT m.id INTO v_existing_request FROM public.pallet_allocation_movements m
    WHERE m.client_request_id = p_request_id AND m.outbound_discrepancy_case_id = p_case_id;
  IF v_existing_request IS NOT NULL THEN RETURN v_existing_request; END IF;
  IF v_case.id IS NULL OR v_case.status = 'resolved' OR v_case.condition <> 'damaged' THEN
    RAISE EXCEPTION 'only an open damaged discrepancy can be routed to Inspection' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO v_manifest FROM public.outbound_pallet_manifests WHERE id = v_case.manifest_id FOR UPDATE;
  SELECT * INTO v_pick FROM public.pick_lists WHERE id = v_case.pick_list_id FOR UPDATE;
  IF v_manifest.id IS NULL OR v_manifest.pick_list_id <> v_case.pick_list_id OR v_manifest.status NOT IN ('frozen','verified')
     OR v_pick.status <> 'picked' OR v_pick.paused_at IS NOT NULL OR v_pick.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'the frozen manifest or pick list is no longer eligible for discrepancy routing' USING ERRCODE = 'check_violation';
  END IF;
  SELECT a.* INTO v_alloc
    FROM public.pallet_pick_allocations a
    JOIN public.pick_list_items pli ON pli.id = a.pick_list_item_id AND pli.superseded_at IS NULL
    JOIN public.outbound_pallet_manifest_sources ms ON ms.pallet_pick_allocation_id = a.id
    JOIN public.outbound_pallet_manifest_lines mline ON mline.id = ms.manifest_line_id AND mline.manifest_id = v_manifest.id
   WHERE a.id = p_allocation_id AND pli.pick_list_id = v_pick.id
     AND a.item_id = v_case.item_id AND a.lot_id = v_case.lot_id
     AND ms.cartons >= p_cartons AND a.status = 'picked'
   FOR UPDATE OF a;
  IF v_alloc.id IS NULL THEN RAISE EXCEPTION 'source allocation is not linked to this discrepancy manifest' USING ERRCODE = 'check_violation'; END IF;
  SELECT pli.id, mline.id INTO v_line_id, v_manifest_line_id
    FROM public.pallet_pick_allocations a
    JOIN public.pick_list_items pli ON pli.id = a.pick_list_item_id AND pli.superseded_at IS NULL
    JOIN public.outbound_pallet_manifest_sources ms ON ms.pallet_pick_allocation_id = a.id
    JOIN public.outbound_pallet_manifest_lines mline ON mline.id = ms.manifest_line_id AND mline.manifest_id = v_manifest.id
   WHERE a.id = p_allocation_id;
  v_qty := p_cartons * v_alloc.spq_snapshot;
  IF p_cartons > v_alloc.cartons_picked THEN RAISE EXCEPTION 'disposition exceeds confirmed picked cartons' USING ERRCODE = 'check_violation'; END IF;
  SELECT * INTO v_source FROM public.pallet_location_allocations
   WHERE pallet_uuid = v_alloc.source_pallet_id AND pallet_content_id = v_alloc.pallet_content_id
     AND location_id = v_alloc.source_location_id AND item_id = v_alloc.item_id AND lot_id = v_alloc.lot_id
   FOR UPDATE;
  SELECT * INTO v_content FROM public.pallet_contents WHERE id = v_alloc.pallet_content_id FOR UPDATE;
  SELECT * INTO v_destination FROM public.locations WHERE id = p_destination_location_id FOR UPDATE;
  IF v_destination.id IS NULL OR v_destination.is_active IS DISTINCT FROM true OR v_destination.location_type <> 'inspection' THEN
    RAISE EXCEPTION 'an active Inspection location is required' USING ERRCODE = 'check_violation';
  END IF;
  IF v_source.id IS NULL OR v_content.id IS NULL OR v_content.item_id <> v_case.item_id OR v_content.lot_id <> v_case.lot_id THEN
    RAISE EXCEPTION 'source pallet placement does not match the discrepancy item and lot' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM public.pallet_allocation_movements m WHERE m.outbound_discrepancy_case_id = p_case_id) THEN
    RAISE EXCEPTION 'physical resolution was already recorded' USING ERRCODE = 'unique_violation';
  END IF;
  SELECT * INTO v_commitment FROM public.inventory_commitment_lines
   WHERE pick_list_item_id = v_line_id AND status = 'active' FOR UPDATE;
  SELECT * INTO v_source_balance FROM public.lot_location_balances
   WHERE lot_id = v_alloc.lot_id AND location_id = v_alloc.source_location_id FOR UPDATE;
  IF v_commitment.id IS NULL OR v_source_balance.id IS NULL OR v_source_balance.qty_remaining < v_qty
     OR v_source_balance.qty_committed < v_qty OR v_commitment.qty_committed < v_qty THEN
    RAISE EXCEPTION 'source reservation changed; recount before disposition' USING ERRCODE = 'serialization_failure';
  END IF;
  IF v_commitment.lot_location_balance_id <> v_source_balance.id THEN
    RAISE EXCEPTION 'source commitment does not match the selected pallet location' USING ERRCODE = 'check_violation';
  END IF;

  v_child_id := gen_random_uuid();
  v_child_code := public.issue_pallet_id();
  INSERT INTO public.outbound_discrepancy_physical_commands (client_request_id, case_id, allocation_id, source_pallet_id,
      child_pallet_id, destination_location_id, item_id, lot_id, cartons, spq, actor_user_id, reason)
    VALUES (p_request_id, p_case_id, p_allocation_id, v_alloc.source_pallet_id, v_child_id,
      p_destination_location_id, v_alloc.item_id, v_alloc.lot_id, p_cartons, v_alloc.spq_snapshot, auth.uid(), p_reason);
  INSERT INTO public.pallets (id, pallet_id, handling_unit_type, item_id, lot_id, lot_number, wrr_item_id,
      migration_batch_id, carton_count, status, parent_pallet_id, location_id)
    VALUES (v_child_id, v_child_code, 'pallet', v_alloc.item_id, v_alloc.lot_id, v_alloc.lot_number_snapshot,
      v_content.wrr_item_id, v_content.migration_batch_id, p_cartons, 'active', v_alloc.source_pallet_id, p_destination_location_id)
    RETURNING id INTO v_child_id;
  INSERT INTO public.inspection_cases (context_type, source_ref_type, source_ref_id, lot_id, item_id,
      party_id, flow_type, status, opened_by, pick_list_id, pallet_pick_allocation_id,
      source_pallet_id, source_location_id, inspection_location_id, child_pallet_id,
      held_carton_count, held_quantity)
    VALUES ('outbound', 'pallet_pick_allocation', p_allocation_id, v_alloc.lot_id, v_alloc.item_id,
      v_pick.customer_party_id, v_pick.flow_type, 'open', auth.uid(), v_pick.id, p_allocation_id,
      v_alloc.source_pallet_id, v_alloc.source_location_id, p_destination_location_id, v_child_id,
      p_cartons, v_qty)
    RETURNING id INTO v_case_id;
  INSERT INTO public.pallet_contents (pallet_id, wrr_item_id, migration_batch_id, migration_source_row_id,
      item_id, lot_id, carton_count, quantity, spq_snapshot)
    VALUES (v_child_id, v_content.wrr_item_id, v_content.migration_batch_id, v_content.migration_source_row_id,
      v_alloc.item_id, v_alloc.lot_id, p_cartons, v_qty, v_alloc.spq_snapshot);
  INSERT INTO public.pallet_location_allocations (pallet_uuid, pallet_content_id, wrr_item_id, migration_batch_id,
      migration_source_row_id, inspection_case_id, item_id, item_code, lot_id, lot_number, location_id,
      carton_count, quantity, spq_snapshot, unit_cbm, committed_by_user_id)
    VALUES (v_child_id, (SELECT id FROM public.pallet_contents WHERE pallet_id = v_child_id ORDER BY created_at DESC LIMIT 1),
      v_content.wrr_item_id, v_content.migration_batch_id, v_content.migration_source_row_id, v_case_id,
      v_alloc.item_id, v_alloc.item_code_snapshot, v_alloc.lot_id, v_alloc.lot_number_snapshot, p_destination_location_id,
      p_cartons, v_qty, v_alloc.spq_snapshot, v_source.unit_cbm, auth.uid());

  UPDATE public.lot_location_balances SET qty_remaining = qty_remaining - v_qty,
      version = version + 1, updated_at = now()
    WHERE id = v_source_balance.id;
  SELECT * INTO v_dest_balance FROM public.lot_location_balances
    WHERE lot_id = v_alloc.lot_id AND location_id = p_destination_location_id FOR UPDATE;
  IF FOUND THEN
    UPDATE public.lot_location_balances SET qty_received = qty_received + v_qty,
      qty_remaining = qty_remaining + v_qty, version = version + 1, updated_at = now() WHERE id = v_dest_balance.id;
  ELSE
    INSERT INTO public.lot_location_balances (lot_id, location_id, qty_received, qty_remaining, qty_committed)
      VALUES (v_alloc.lot_id, p_destination_location_id, v_qty, v_qty, 0);
  END IF;
  UPDATE public.pallet_pick_allocations SET cartons_picked = cartons_picked - p_cartons,
      quantity_picked = quantity_picked - v_qty, cartons_released = cartons_released + p_cartons,
      quantity_released = quantity_released + v_qty, cartons_damaged = cartons_damaged + p_cartons,
      quantity_damaged = quantity_damaged + v_qty, inspection_case_id = v_case_id,
      damaged_child_pallet_id = v_child_id, pick_condition = 'damaged', status = 'short', updated_at = now()
    WHERE id = p_allocation_id;
  INSERT INTO public.pallet_allocation_movements (pallet_pick_allocation_id, pallet_content_id, pallet_id,
      pick_list_id, location_id, movement_type, destination_pallet_id, destination_location_id,
      inspection_case_id, outbound_manifest_id, outbound_manifest_line_id, outbound_discrepancy_case_id,
      client_request_id, cartons_removed, quantity_removed, spq_snapshot, actor_user_id)
    VALUES (p_allocation_id, v_alloc.pallet_content_id, v_alloc.source_pallet_id, v_pick.id,
      v_alloc.source_location_id, 'outbound_discrepancy_hold', v_child_id, p_destination_location_id,
      v_case_id, v_manifest.id, v_manifest_line_id, p_case_id, p_request_id, p_cartons, v_qty, v_alloc.spq_snapshot, auth.uid())
    RETURNING id INTO v_move_id;
  UPDATE public.outbound_pallet_manifests SET status = 'void', updated_at = now() WHERE id = v_manifest.id;
  UPDATE public.pick_lists SET status = 'allocated', updated_at = now() WHERE id = v_pick.id;
  UPDATE public.outbound_discrepancy_cases SET status = 'pending_physical_resolution', resolution_reason = p_reason,
      resolved_by = NULL, resolved_at = NULL WHERE id = p_case_id;
  INSERT INTO public.outbound_discrepancy_events (case_id, event_type, previous_state, current_state, reason, actor_user_id)
    VALUES (p_case_id, 'resolution_started', jsonb_build_object('status',v_case.status),
      jsonb_build_object('status','pending_physical_resolution','movementId',v_move_id,'childPalletId',v_child_id,
        'sourcePalletId',v_alloc.source_pallet_id,'itemId',v_alloc.item_id,'lotId',v_alloc.lot_id,'cartons',p_cartons,'quantity',v_qty),
      p_reason, auth.uid());
  INSERT INTO public.pallet_events (pallet_id, event_type, event_data, actor_user_id)
    VALUES (v_child_id, 'inspection_hold', jsonb_build_object('pickListId',v_pick.id,'allocationId',p_allocation_id,
      'manifestId',v_manifest.id,'discrepancyCaseId',p_case_id,'sourcePalletId',v_alloc.source_pallet_id,
      'cartons',p_cartons,'quantity',v_qty), auth.uid());
  RETURN v_move_id;
END;
$$;
REVOKE ALL ON FUNCTION public.resolve_outbound_discrepancy_to_inspection(uuid,uuid,uuid,integer,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_outbound_discrepancy_to_inspection(uuid,uuid,uuid,integer,text,uuid) TO authenticated;

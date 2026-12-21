-- Pallet-aware transfer movements. Placement allocations remain immutable;
-- this append-only relation records which source allocation moved to which
-- destination pallet/content/location. It is provenance only; lot_location_balances
-- remain the quantity authority.
BEGIN;

-- A pallet-content pair can have more than one historical location allocation
-- after it moves back to a previously used position. Availability is keyed by
-- allocation id and movement history. The unique transfer_line_id below is a
-- separate idempotency guard: each line may post only one source movement.
ALTER TABLE public.pallet_location_allocations
  DROP CONSTRAINT IF EXISTS pallet_location_allocations_destination_unique;
DROP INDEX IF EXISTS public.pallet_location_allocations_destination_unique;

CREATE TABLE public.pallet_transfer_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_request_id uuid NOT NULL REFERENCES public.transfer_requests(id) ON DELETE RESTRICT,
  transfer_line_id uuid NOT NULL REFERENCES public.transfer_lines(id) ON DELETE RESTRICT,
  source_allocation_id uuid NOT NULL REFERENCES public.pallet_location_allocations(id) ON DELETE RESTRICT,
  source_pallet_id uuid NOT NULL REFERENCES public.pallets(id) ON DELETE RESTRICT,
  source_content_id uuid NOT NULL REFERENCES public.pallet_contents(id) ON DELETE RESTRICT,
  source_location_id uuid NOT NULL REFERENCES public.locations(id) ON DELETE RESTRICT,
  destination_pallet_id uuid NOT NULL REFERENCES public.pallets(id) ON DELETE RESTRICT,
  destination_content_id uuid NOT NULL REFERENCES public.pallet_contents(id) ON DELETE RESTRICT,
  destination_location_id uuid NOT NULL REFERENCES public.locations(id) ON DELETE RESTRICT,
  carton_count integer NOT NULL CHECK (carton_count > 0),
  quantity integer NOT NULL CHECK (quantity > 0),
  spq_snapshot integer NOT NULL CHECK (spq_snapshot > 0),
  reason varchar(500) NOT NULL CHECK (btrim(reason) <> ''),
  actor_user_id uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pallet_transfer_movements_transfer_line_unique UNIQUE (transfer_line_id),
  CONSTRAINT pallet_transfer_movements_quantity_conserved
    CHECK (quantity = carton_count * spq_snapshot),
  CONSTRAINT pallet_transfer_movements_distinct_locations
    CHECK (source_location_id <> destination_location_id)
);
CREATE INDEX pallet_transfer_movements_source_allocation_idx
  ON public.pallet_transfer_movements(source_allocation_id, created_at);
CREATE INDEX pallet_transfer_movements_destination_idx
  ON public.pallet_transfer_movements(destination_pallet_id, destination_content_id, destination_location_id);

-- Movement-created allocations have no receiving draft or turnover batch.
-- Their provenance is enforced by pallet_location_allocation_guard, which
-- requires an exact committed transfer movement (and the later disposition
-- migration adds an equally narrow transaction-staged disposition path).
ALTER TABLE public.pallet_location_allocations
  DROP CONSTRAINT IF EXISTS pallet_location_allocations_provenance_check;
ALTER TABLE public.pallet_location_allocations
  ADD CONSTRAINT pallet_location_allocations_provenance_check CHECK (
    (migration_batch_id IS NULL AND migration_source_row_id IS NULL AND draft_allocation_id IS NOT NULL AND draft_id IS NOT NULL AND wrr_item_id IS NOT NULL)
    OR (migration_batch_id IS NOT NULL AND migration_source_row_id IS NOT NULL AND draft_allocation_id IS NULL AND draft_id IS NULL AND wrr_item_id IS NULL)
    OR (migration_batch_id IS NULL AND migration_source_row_id IS NULL AND draft_allocation_id IS NULL AND draft_id IS NULL AND wrr_item_id IS NOT NULL)
  );

ALTER TABLE public.pallet_transfer_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pallet_transfer_movements FORCE ROW LEVEL SECURITY;
CREATE POLICY pallet_transfer_movements_read
  ON public.pallet_transfer_movements FOR SELECT TO authenticated
  USING (
    rbac_internal.has_permission('transfer', 'execute', 'global')
    OR rbac_internal.has_permission('transfer', 'request', 'global')
    OR rbac_internal.has_permission('inventory', 'read', 'global')
    OR rbac_internal.has_permission('locations', 'read', 'global')
  );
CREATE POLICY pallet_transfer_movements_insert
  ON public.pallet_transfer_movements FOR INSERT TO authenticated
  WITH CHECK (
    actor_user_id = auth.uid()
    AND rbac_internal.has_permission('transfer', 'execute', 'global')
    AND EXISTS (
      SELECT 1 FROM public.transfer_requests r
      JOIN public.transfer_lines tl ON tl.transfer_request_id = r.id
      WHERE r.id = public.pallet_transfer_movements.transfer_request_id
        AND tl.id = public.pallet_transfer_movements.transfer_line_id
        AND r.status = 'in_progress'
        AND r.from_location_id = public.pallet_transfer_movements.source_location_id
        AND r.to_location_id = public.pallet_transfer_movements.destination_location_id
    )
    AND EXISTS (
      SELECT 1 FROM public.pallet_location_allocations a
      WHERE a.id = public.pallet_transfer_movements.source_allocation_id
        AND a.pallet_uuid = public.pallet_transfer_movements.source_pallet_id
        AND a.pallet_content_id = public.pallet_transfer_movements.source_content_id
        AND a.location_id = public.pallet_transfer_movements.source_location_id
        AND a.item_id = (SELECT tl.item_id FROM public.transfer_lines tl WHERE tl.id = public.pallet_transfer_movements.transfer_line_id)
        AND a.lot_id = (SELECT tl.lot_id FROM public.transfer_lines tl WHERE tl.id = public.pallet_transfer_movements.transfer_line_id)
    )
    AND EXISTS (
      SELECT 1 FROM public.pallets p JOIN public.pallet_contents pc ON pc.pallet_id=p.id
      WHERE p.id = public.pallet_transfer_movements.destination_pallet_id AND p.status='active'
        AND pc.id = public.pallet_transfer_movements.destination_content_id
        AND pc.item_id = (SELECT tl.item_id FROM public.transfer_lines tl WHERE tl.id=public.pallet_transfer_movements.transfer_line_id)
        AND pc.lot_id = (SELECT tl.lot_id FROM public.transfer_lines tl WHERE tl.id=public.pallet_transfer_movements.transfer_line_id)
        AND (public.pallet_transfer_movements.destination_pallet_id = public.pallet_transfer_movements.source_pallet_id
          OR p.parent_pallet_id = public.pallet_transfer_movements.source_pallet_id)
    )
  );
REVOKE ALL ON public.pallet_transfer_movements FROM PUBLIC, anon;
GRANT SELECT, INSERT ON public.pallet_transfer_movements TO authenticated;

CREATE OR REPLACE FUNCTION public.guard_pallet_transfer_movement_immutable()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'pallet transfer movements are append-only audit records'
    USING ERRCODE = 'read_only_sql_transaction';
END;
$$;
REVOKE ALL ON FUNCTION public.guard_pallet_transfer_movement_immutable() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER pallet_transfer_movement_immutable
  BEFORE UPDATE OR DELETE ON public.pallet_transfer_movements
  FOR EACH ROW EXECUTE FUNCTION public.guard_pallet_transfer_movement_immutable();

-- Permit transfer-created destination allocations only when a matching
-- immutable movement already exists. Receiving draft allocations keep their
-- existing exact-match contract.
DROP POLICY IF EXISTS pallet_location_allocations_insert ON public.pallet_location_allocations;
CREATE POLICY pallet_location_allocations_insert
  ON public.pallet_location_allocations FOR INSERT TO authenticated
  WITH CHECK (
    committed_by_user_id = auth.uid()
    AND (
      rbac_internal.has_permission('receiving', 'confirm', 'global')
      OR (
        rbac_internal.has_permission('transfer', 'execute', 'global')
        AND EXISTS (
          SELECT 1 FROM public.pallet_transfer_movements m
          WHERE m.actor_user_id = auth.uid()
            AND m.destination_pallet_id = pallet_uuid
            AND m.destination_content_id = pallet_content_id
            AND m.destination_location_id = location_id
            AND m.carton_count = pallet_location_allocations.carton_count
            AND m.quantity = pallet_location_allocations.quantity
        )
      )
    )
  );

DROP POLICY IF EXISTS pallet_contents_insert ON public.pallet_contents;
CREATE POLICY pallet_contents_insert ON public.pallet_contents FOR INSERT TO authenticated
  WITH CHECK (
    rbac_internal.has_permission('receiving', 'confirm', 'global')
    OR rbac_internal.has_permission('pallets', 'split', 'global')
    OR (rbac_internal.has_permission('transfer', 'execute', 'global') AND EXISTS (
    SELECT 1 FROM public.pallets p WHERE p.id=pallet_contents.pallet_id AND p.parent_pallet_id IS NOT NULL AND p.status='active'
    ))
    OR (wrr_item_id IS NULL AND migration_batch_id IS NOT NULL
      AND rbac_internal.has_permission('parties', 'manage', 'global')
      AND EXISTS (SELECT 1 FROM public.migration_batches b WHERE b.id=migration_batch_id AND b.status='committed'))
  );

CREATE OR REPLACE FUNCTION public.pallet_location_allocation_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  pallet_row record;
  content_row record;
  location_row record;
  allocated_cartons integer;
  allocated_quantity integer;
  transfer_out_cartons integer;
  transfer_out_quantity integer;
  dispatched_cartons integer;
  dispatched_quantity integer;
BEGIN
  IF NEW.draft_allocation_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.receiving_pallet_draft_allocations a
      WHERE a.id=NEW.draft_allocation_id AND a.draft_id=NEW.draft_id
        AND a.wrr_item_id=NEW.wrr_item_id AND a.item_id=NEW.item_id
        AND a.item_code=NEW.item_code AND a.lot_number=NEW.lot_number
        AND a.location_id=NEW.location_id AND a.carton_count=NEW.carton_count
        AND a.quantity=NEW.quantity AND a.spq_snapshot=NEW.spq_snapshot
        AND a.unit_cbm=NEW.unit_cbm
    ) THEN RAISE EXCEPTION 'committed pallet allocation must match its saved draft allocation' USING ERRCODE='23514'; END IF;
  ELSIF NOT EXISTS (
    SELECT 1 FROM public.pallet_transfer_movements m
    WHERE m.actor_user_id=NEW.committed_by_user_id
      AND m.destination_pallet_id=NEW.pallet_uuid AND m.destination_content_id=NEW.pallet_content_id
      AND m.destination_location_id=NEW.location_id AND m.carton_count=NEW.carton_count
      AND m.quantity=NEW.quantity AND m.spq_snapshot=NEW.spq_snapshot
  ) THEN
    RAISE EXCEPTION 'transfer destination allocation requires a matching transfer movement' USING ERRCODE='23514';
  END IF;

  SELECT p.status,p.parent_pallet_id INTO pallet_row FROM public.pallets p WHERE p.id=NEW.pallet_uuid;
  IF NOT FOUND OR pallet_row.status<>'active' THEN RAISE EXCEPTION 'allocation must reference an active pallet' USING ERRCODE='23514'; END IF;
  SELECT pc.pallet_id,pc.wrr_item_id,pc.item_id,pc.lot_id,pc.carton_count,pc.quantity,pc.spq_snapshot
    INTO content_row FROM public.pallet_contents pc WHERE pc.id=NEW.pallet_content_id;
  IF NOT FOUND OR content_row.pallet_id IS DISTINCT FROM NEW.pallet_uuid
    OR content_row.wrr_item_id IS DISTINCT FROM NEW.wrr_item_id OR content_row.item_id IS DISTINCT FROM NEW.item_id
    OR content_row.lot_id IS DISTINCT FROM NEW.lot_id OR content_row.spq_snapshot IS DISTINCT FROM NEW.spq_snapshot THEN
    RAISE EXCEPTION 'committed pallet allocation must match its pallet content' USING ERRCODE='23514';
  END IF;
  SELECT COALESCE(sum(a.carton_count),0)::int,COALESCE(sum(a.quantity),0)::int INTO allocated_cartons,allocated_quantity
    FROM public.pallet_location_allocations a WHERE a.pallet_content_id=NEW.pallet_content_id;
  SELECT COALESCE(sum(m.carton_count),0)::int,COALESCE(sum(m.quantity),0)::int INTO transfer_out_cartons,transfer_out_quantity
    FROM public.pallet_transfer_movements m WHERE m.source_content_id=NEW.pallet_content_id;
  SELECT COALESCE(sum(m.cartons_removed),0)::int,COALESCE(sum(m.quantity_removed),0)::int INTO dispatched_cartons,dispatched_quantity
    FROM public.pallet_allocation_movements m
    WHERE m.pallet_content_id=NEW.pallet_content_id AND m.pallet_id=NEW.pallet_uuid;
  IF allocated_cartons+NEW.carton_count-transfer_out_cartons-dispatched_cartons>content_row.carton_count
    OR allocated_quantity+NEW.quantity-transfer_out_quantity-dispatched_quantity>content_row.quantity THEN
    RAISE EXCEPTION 'committed pallet allocations exceed their pallet content' USING ERRCODE='23514';
  END IF;
  SELECT l.is_active,l.location_type INTO location_row FROM public.locations l WHERE l.id=NEW.location_id;
  IF NOT FOUND OR location_row.is_active IS DISTINCT FROM true OR location_row.location_type<>'storage' THEN
    RAISE EXCEPTION 'committed pallet allocations require an active storage location' USING ERRCODE='23514';
  END IF;
  IF TG_OP='UPDATE' OR TG_OP='DELETE' THEN RAISE EXCEPTION 'committed pallet allocations are immutable' USING ERRCODE='read_only_sql_transaction'; END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.pallet_location_allocation_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.pallet_location_allocation_guard() FROM PUBLIC,anon,authenticated;

-- Child pallet IDs may be issued by an authorized transfer execution. The
-- database issue_pallet_id() function remains the sole ID authority.
DROP POLICY IF EXISTS pallets_insert ON public.pallets;
CREATE POLICY pallets_insert ON public.pallets FOR INSERT TO authenticated
  WITH CHECK (
    status = 'active'
    AND CASE
      WHEN handling_unit_type = 'pallet' AND parent_pallet_id IS NULL
        THEN rbac_internal.has_permission('receiving', 'confirm', 'global')
      WHEN handling_unit_type = 'pallet' AND parent_pallet_id IS NOT NULL
        THEN rbac_internal.has_permission('pallets', 'split', 'global')
          OR rbac_internal.has_permission('transfer', 'execute', 'global')
      WHEN handling_unit_type = 'tote' THEN (
        rbac_internal.has_permission('pick_list', 'execute', 'global')
        OR rbac_internal.has_permission('dispatch', 'execute', 'global')
        OR rbac_internal.has_permission('transfer', 'execute', 'global')
      )
      ELSE false
    END
  );

-- Reconcile capacity against current allocation quantities. Outbound pick
-- dispatch and transfer movements reduce their exact source allocation rows.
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
  IF NOT FOUND OR NOT v_location.is_active OR v_location.location_type <> 'storage' THEN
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

-- Transfer execution is the only authenticated path allowed to move an
-- existing pallet between storage locations. Preserve the existing update
-- grants used by pick/dispatch; this trigger narrowly protects location moves.
GRANT UPDATE (location_id, updated_at) ON public.pallets TO authenticated;
CREATE OR REPLACE FUNCTION public.pallet_transfer_location_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.location_id IS NOT DISTINCT FROM OLD.location_id THEN
    RETURN NEW;
  END IF;
  IF current_setting('app.pallet_transfer_commit', true) IS DISTINCT FROM 'on'
     OR NOT rbac_internal.has_permission('transfer', 'execute', 'global') THEN
    RAISE EXCEPTION 'audited transfer execution is required to move a pallet location'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF (to_jsonb(NEW) - ARRAY['location_id', 'location_zone', 'updated_at'])
       IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['location_id', 'location_zone', 'updated_at'])
     OR NEW.status <> 'active'
     OR NEW.location_id IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM public.locations l
       WHERE l.id = NEW.location_id AND l.is_active AND l.location_type = 'storage'
     ) THEN
    RAISE EXCEPTION 'transfer may change only the active pallet storage location'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.pallet_transfer_location_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.pallet_transfer_location_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS pallet_transfer_location_validate ON public.pallets;
CREATE TRIGGER pallet_transfer_location_validate
  BEFORE UPDATE ON public.pallets
  FOR EACH ROW EXECUTE FUNCTION public.pallet_transfer_location_guard();

DROP POLICY IF EXISTS pallet_contents_transfer_select ON public.pallet_contents;
CREATE POLICY pallet_contents_transfer_select ON public.pallet_contents
  FOR SELECT TO authenticated
  USING (rbac_internal.has_permission('transfer', 'execute', 'global'));
DROP POLICY IF EXISTS pallet_location_allocations_transfer_read ON public.pallet_location_allocations;
CREATE POLICY pallet_location_allocations_transfer_read
  ON public.pallet_location_allocations FOR SELECT TO authenticated
  USING (rbac_internal.has_permission('transfer', 'execute', 'global'));
DROP POLICY IF EXISTS pallet_events_insert ON public.pallet_events;
CREATE POLICY pallet_events_insert ON public.pallet_events FOR INSERT TO authenticated
  WITH CHECK (
    actor_user_id = public.receiving_actor_id()
    AND (
      rbac_internal.has_permission('receiving','confirm','global')
      OR rbac_internal.has_permission('pallets','split','global')
      OR rbac_internal.has_permission('pick_list','execute','global')
      OR rbac_internal.has_permission('dispatch','execute','global')
      OR rbac_internal.has_permission('cycle_count','post','global')
      OR rbac_internal.has_permission('transfer','execute','global')
    )
  );
ALTER TABLE public.pallet_events DROP CONSTRAINT IF EXISTS pallet_events_type_check;
ALTER TABLE public.pallet_events ADD CONSTRAINT pallet_events_type_check CHECK (event_type IN (
  'received','label_reprinted','split','breakout','placed','released',
  'outbound_created','outbound_verified','outbound_dispatched',
  'outbound_label_print_requested','source_pick_consumed','turnover_palletized',
  'inspection_hold','source_reconciled','inspection_disposition','location_transfer'
));

COMMIT;

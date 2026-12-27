-- Capacity edits use current on-hand location balances for committed stock.
-- Original pallet allocations can include cartons already picked from storage.
BEGIN;

CREATE OR REPLACE FUNCTION public.validate_storage_location_capacity_update()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_occupied_cbm numeric;
  v_active_cbm numeric;
  v_staged_cbm numeric;
  v_balance_cbm numeric;
  v_balance_units numeric;
  v_balance_volume_unknown boolean;
  v_pallet_count integer;
  v_known_weight numeric;
  v_unknown_weight boolean;
  v_known_height numeric;
  v_unknown_height boolean;
  v_effective_cbm numeric;
  v_constraint text;
BEGIN
  IF NEW.location_type <> 'storage' THEN RETURN NEW; END IF;

  -- Keep the established CBM-only path for historical pallets.
  IF NEW.max_cbm_capacity IS DISTINCT FROM OLD.max_cbm_capacity
     AND NEW.max_pallet_count IS NOT DISTINCT FROM OLD.max_pallet_count
     AND NEW.max_weight_kg IS NOT DISTINCT FROM OLD.max_weight_kg
     AND NEW.length_cm IS NOT DISTINCT FROM OLD.length_cm
     AND NEW.width_cm IS NOT DISTINCT FROM OLD.width_cm
     AND NEW.height_cm IS NOT DISTINCT FROM OLD.height_cm
     AND NEW.stacking_allowed IS NOT DISTINCT FROM OLD.stacking_allowed
     AND NEW.max_stack_height_cm IS NOT DISTINCT FROM OLD.max_stack_height_cm THEN
    SELECT
      COALESCE((SELECT sum(a.carton_count*a.unit_cbm)
        FROM public.pallet_location_allocations a JOIN public.pallets p ON p.id=a.pallet_uuid
        WHERE a.location_id=NEW.id AND p.status='active'),0)
      + COALESCE((SELECT sum(pc.carton_count*COALESCE(pc.unit_cbm_snapshot,wi.unit_cbm,0))
        FROM public.pallets p JOIN public.pallet_contents pc ON pc.pallet_id=p.id
        LEFT JOIN public.wrr_items wi ON wi.id=pc.wrr_item_id
        WHERE p.location_id=NEW.id AND p.status='active'
          AND NOT EXISTS (SELECT 1 FROM public.pallet_location_allocations a WHERE a.pallet_uuid=p.id)),0)
      + COALESCE((SELECT sum(a.carton_count*a.unit_cbm)
        FROM public.receiving_pallet_draft_allocations a
        JOIN public.receiving_pallet_drafts d ON d.id=a.draft_id
        WHERE a.location_id=NEW.id AND d.status='staged'),0)
      INTO v_occupied_cbm;
    SELECT COALESCE(sum((b.qty_remaining::numeric / NULLIF(i.spq,0))*COALESCE(i.volume_cbm,0)),0),
      COALESCE(sum(b.qty_remaining),0),
      COALESCE(bool_or(i.spq IS NULL OR i.spq<=0 OR i.volume_cbm IS NULL OR i.volume_cbm<=0),false)
      INTO v_balance_cbm,v_balance_units,v_balance_volume_unknown
    FROM public.lot_location_balances b
    JOIN public.lots lot ON lot.id=b.lot_id
    JOIN public.items i ON i.id=lot.item_id
    WHERE b.location_id=NEW.id AND b.qty_remaining>0;
    IF v_balance_units>0 AND NOT v_balance_volume_unknown THEN
      v_occupied_cbm := v_balance_cbm + COALESCE((SELECT sum(a.carton_count*a.unit_cbm)
        FROM public.receiving_pallet_draft_allocations a
        JOIN public.receiving_pallet_drafts d ON d.id=a.draft_id
        WHERE a.location_id=NEW.id AND d.status='staged'),0);
    END IF;
    IF NEW.max_cbm_capacity IS NULL OR NEW.max_cbm_capacity + 0.0001 < v_occupied_cbm THEN
      RAISE EXCEPTION 'Storage position CBM capacity exceeded.' USING ERRCODE='23514', CONSTRAINT='storage_position_cbm_capacity';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.max_pallet_count IS NOT DISTINCT FROM OLD.max_pallet_count
     AND NEW.max_cbm_capacity IS NOT DISTINCT FROM OLD.max_cbm_capacity
     AND NEW.max_weight_kg IS NOT DISTINCT FROM OLD.max_weight_kg
     AND NEW.length_cm IS NOT DISTINCT FROM OLD.length_cm
     AND NEW.width_cm IS NOT DISTINCT FROM OLD.width_cm
     AND NEW.height_cm IS NOT DISTINCT FROM OLD.height_cm
     AND NEW.stacking_allowed IS NOT DISTINCT FROM OLD.stacking_allowed
     AND NEW.max_stack_height_cm IS NOT DISTINCT FROM OLD.max_stack_height_cm THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.pallets p WHERE p.status='active'
    AND (p.location_id=NEW.id OR EXISTS (SELECT 1 FROM public.pallet_location_allocations a
      WHERE a.pallet_uuid=p.id AND a.location_id=NEW.id))) THEN
    RETURN NEW;
  END IF;

  BEGIN
    PERFORM public.assert_storage_position_capacity(NEW.id);
    RETURN NEW;
  EXCEPTION WHEN check_violation THEN
    GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
    IF v_constraint <> 'storage_position_unverified' THEN RAISE; END IF;
  END;

  -- A legacy pallet can remain unmeasured after configuration. It must not
  -- become a reason to ignore quantities or physical measurements we do have.
  WITH active AS (
    SELECT p.id, p.length_cm, p.width_cm, p.height_cm,
      COALESCE((SELECT sum(a.carton_count*a.unit_cbm)
        FROM public.pallet_location_allocations a WHERE a.pallet_uuid=p.id AND a.location_id=NEW.id),
        (SELECT sum(pc.carton_count*COALESCE(pc.unit_cbm_snapshot,wi.unit_cbm,0))
         FROM public.pallet_contents pc LEFT JOIN public.wrr_items wi ON wi.id=pc.wrr_item_id
         WHERE pc.pallet_id=p.id AND p.location_id=NEW.id),0) AS cbm,
      COALESCE((SELECT sum(a.carton_count*a.unit_weight_kg)
        FROM public.pallet_location_allocations a WHERE a.pallet_uuid=p.id AND a.location_id=NEW.id),
        p.weight_kg) AS weight_kg
    FROM public.pallets p WHERE p.status='active'
      AND (p.location_id=NEW.id OR EXISTS (SELECT 1 FROM public.pallet_location_allocations a
        WHERE a.pallet_uuid=p.id AND a.location_id=NEW.id))
  ), staged AS (
    SELECT d.id, d.measured_length_cm AS length_cm, d.measured_width_cm AS width_cm,
      d.measured_height_cm AS height_cm, sum(a.carton_count*a.unit_cbm) AS cbm,
      COALESCE(sum(a.carton_count*a.unit_weight_kg),d.measured_weight_kg,d.estimated_weight_kg) AS weight_kg
    FROM public.receiving_pallet_drafts d
    JOIN public.receiving_pallet_draft_allocations a ON a.draft_id=d.id
    WHERE d.status='staged' AND a.location_id=NEW.id
      AND NOT EXISTS (SELECT 1 FROM public.pallet_location_allocations committed_allocation
        JOIN public.pallets committed_pallet ON committed_pallet.id=committed_allocation.pallet_uuid
        WHERE committed_allocation.draft_id=d.id AND committed_allocation.location_id=NEW.id
          AND committed_pallet.status='active')
    GROUP BY d.id,d.measured_length_cm,d.measured_width_cm,d.measured_height_cm,
      d.measured_weight_kg,d.estimated_weight_kg
  ), all_pallets AS (
    SELECT length_cm,width_cm,height_cm,cbm,weight_kg FROM active
    UNION ALL SELECT length_cm,width_cm,height_cm,cbm,weight_kg FROM staged
  )
  SELECT count(*)::integer,
    COALESCE((SELECT sum(cbm) FROM active),0),
    COALESCE((SELECT sum(cbm) FROM staged),0),
    COALESCE(sum(weight_kg),0), COALESCE(bool_or(weight_kg IS NULL),false),
    COALESCE(sum(height_cm),0), COALESCE(bool_or(height_cm IS NULL),false)
  INTO v_pallet_count,v_active_cbm,v_staged_cbm,v_known_weight,v_unknown_weight,
    v_known_height,v_unknown_height
  FROM all_pallets;

  SELECT COALESCE(sum((b.qty_remaining::numeric / NULLIF(i.spq,0))*COALESCE(i.volume_cbm,0)),0),
    COALESCE(sum(b.qty_remaining),0),
    COALESCE(bool_or(i.spq IS NULL OR i.spq<=0 OR i.volume_cbm IS NULL OR i.volume_cbm<=0),false)
    INTO v_balance_cbm,v_balance_units,v_balance_volume_unknown
  FROM public.lot_location_balances b
  JOIN public.lots lot ON lot.id=b.lot_id
  JOIN public.items i ON i.id=lot.item_id
  WHERE b.location_id=NEW.id AND b.qty_remaining>0;

  v_effective_cbm := LEAST(NEW.max_cbm_capacity,
    COALESCE(round(NEW.length_cm*NEW.width_cm*NEW.height_cm/1000000,4),NEW.max_cbm_capacity));
  -- A picked carton leaves its storage location even while the pallet's
  -- original allocation remains for traceability. Fall back to that original
  -- allocation only when a current balance cannot establish volume.
  v_occupied_cbm := CASE WHEN v_balance_units>0 AND NOT v_balance_volume_unknown
    THEN v_balance_cbm ELSE v_active_cbm END;
  v_occupied_cbm := v_occupied_cbm+v_staged_cbm;
  IF v_effective_cbm IS NULL OR v_occupied_cbm > v_effective_cbm + 0.0001 THEN
    RAISE EXCEPTION 'Storage position CBM capacity exceeded.' USING ERRCODE='23514', CONSTRAINT='storage_position_cbm_capacity';
  END IF;
  IF v_pallet_count > NEW.max_pallet_count THEN
    RAISE EXCEPTION 'Storage position pallet-count limit exceeded.' USING ERRCODE='23514', CONSTRAINT='storage_position_pallet_count';
  END IF;
  IF NEW.length_cm IS NOT NULL AND NEW.width_cm IS NOT NULL AND NEW.height_cm IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.pallets p WHERE p.status='active'
        AND (p.location_id=NEW.id OR EXISTS (SELECT 1 FROM public.pallet_location_allocations a
          WHERE a.pallet_uuid=p.id AND a.location_id=NEW.id))
        AND p.length_cm IS NOT NULL AND p.width_cm IS NOT NULL AND p.height_cm IS NOT NULL
        AND (NOT ((p.length_cm<=NEW.length_cm AND p.width_cm<=NEW.width_cm)
          OR (p.width_cm<=NEW.length_cm AND p.length_cm<=NEW.width_cm)) OR p.height_cm>NEW.height_cm)
    ) THEN
    RAISE EXCEPTION 'Pallet dimensions exceed the Storage position dimensions.' USING ERRCODE='23514', CONSTRAINT='storage_position_dimensions';
  END IF;
  IF NEW.max_weight_kg IS NOT NULL THEN
    IF v_known_weight > NEW.max_weight_kg + 0.001 THEN
      RAISE EXCEPTION 'Storage position weight limit exceeded.' USING ERRCODE='23514', CONSTRAINT='storage_position_weight_limit';
    END IF;
    IF v_unknown_weight AND (OLD.max_weight_kg IS NULL OR NEW.max_weight_kg < OLD.max_weight_kg) THEN
      RAISE EXCEPTION 'Pallet weight is unverified for this Storage position.' USING ERRCODE='23514', CONSTRAINT='storage_position_unverified';
    END IF;
  END IF;
  IF v_pallet_count>1 AND (NOT NEW.stacking_allowed OR NEW.max_stack_height_cm IS NULL
    OR v_known_height > LEAST(NEW.max_stack_height_cm,NEW.height_cm)) THEN
    RAISE EXCEPTION 'Configured stacking height is insufficient for these pallets.' USING ERRCODE='23514', CONSTRAINT='storage_position_stacking_height';
  END IF;
  IF v_pallet_count>1 AND v_unknown_height
    AND (OLD.max_stack_height_cm IS NULL OR NEW.max_stack_height_cm < OLD.max_stack_height_cm) THEN
    RAISE EXCEPTION 'Pallet height is unverified for this Storage position.' USING ERRCODE='23514', CONSTRAINT='storage_position_unverified';
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.validate_storage_location_capacity_update()
  FROM PUBLIC, anon, authenticated, service_role;

COMMIT;

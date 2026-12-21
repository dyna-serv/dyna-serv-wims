-- A CBM-only correction must not require measurements for historical pallets.
-- It must still preserve room for committed and pending cartons.
BEGIN;

CREATE OR REPLACE FUNCTION public.validate_storage_location_capacity_update()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_occupied_cbm numeric;
BEGIN
  IF NEW.location_type <> 'storage' THEN RETURN NEW; END IF;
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
    IF NEW.max_cbm_capacity IS NULL OR NEW.max_cbm_capacity + 0.0001 < v_occupied_cbm THEN
      RAISE EXCEPTION 'Storage position CBM capacity exceeded.' USING ERRCODE='23514', CONSTRAINT='storage_position_cbm_capacity';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.max_pallet_count IS DISTINCT FROM OLD.max_pallet_count
     OR NEW.max_cbm_capacity IS DISTINCT FROM OLD.max_cbm_capacity
     OR NEW.max_weight_kg IS DISTINCT FROM OLD.max_weight_kg
     OR NEW.length_cm IS DISTINCT FROM OLD.length_cm
     OR NEW.width_cm IS DISTINCT FROM OLD.width_cm
     OR NEW.height_cm IS DISTINCT FROM OLD.height_cm
     OR NEW.stacking_allowed IS DISTINCT FROM OLD.stacking_allowed
     OR NEW.max_stack_height_cm IS DISTINCT FROM OLD.max_stack_height_cm THEN
    IF EXISTS (SELECT 1 FROM public.pallets p WHERE p.status='active'
      AND (p.location_id=NEW.id OR EXISTS (SELECT 1 FROM public.pallet_location_allocations a
        WHERE a.pallet_uuid=p.id AND a.location_id=NEW.id))) THEN
      PERFORM public.assert_storage_position_capacity(NEW.id);
    END IF;
  END IF;
  RETURN NEW;
END $$;

COMMIT;

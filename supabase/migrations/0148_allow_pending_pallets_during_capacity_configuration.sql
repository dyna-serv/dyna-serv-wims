-- Pending Receiving allocations may become invalid when a position is edited;
-- the commit guard checks them again before posting. Location configuration
-- must still validate positions that already hold committed pallets.
BEGIN;

CREATE OR REPLACE FUNCTION public.validate_storage_location_capacity_update()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.location_type='storage' AND (NEW.max_pallet_count IS DISTINCT FROM OLD.max_pallet_count
     OR NEW.max_cbm_capacity IS DISTINCT FROM OLD.max_cbm_capacity OR NEW.max_weight_kg IS DISTINCT FROM OLD.max_weight_kg
     OR NEW.length_cm IS DISTINCT FROM OLD.length_cm OR NEW.width_cm IS DISTINCT FROM OLD.width_cm
     OR NEW.height_cm IS DISTINCT FROM OLD.height_cm OR NEW.stacking_allowed IS DISTINCT FROM OLD.stacking_allowed
     OR NEW.max_stack_height_cm IS DISTINCT FROM OLD.max_stack_height_cm)
     AND EXISTS (
       SELECT 1 FROM public.pallets p WHERE p.status='active'
         AND (p.location_id=NEW.id OR EXISTS (
           SELECT 1 FROM public.pallet_location_allocations a
           WHERE a.pallet_uuid=p.id AND a.location_id=NEW.id
         ))
     ) THEN
    PERFORM public.assert_storage_position_capacity(NEW.id);
  END IF;
  RETURN NEW;
END $$;

COMMIT;

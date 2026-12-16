-- Mixed-pallet placement must use the location type for storage eligibility.
-- Rack zones such as FS are physical map labels, not storage type markers.
-- Keep the derived location_zone='storage' value used by the one-pallet-per-
-- position index, matching the legacy pallet guard repaired in 0106. Existing
-- receiving-bay and hold zones remain eligible for legacy pallet movements.

CREATE OR REPLACE FUNCTION public.mixed_pallet_placement_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  loc_zone text;
  loc_type text;
  loc_active boolean;
BEGIN
  IF NEW.item_id IS NOT NULL OR NEW.lot_id IS NOT NULL OR NEW.lot_number IS NOT NULL THEN
    IF NEW.item_id IS NULL OR NEW.lot_id IS NULL OR NEW.lot_number IS NULL THEN
      RAISE EXCEPTION 'pallet summary item and lot fields must be all set or all null'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.location_id IS NULL THEN
    NEW.location_zone := NULL;
  ELSE
    SELECT l.zone, l.location_type, l.is_active
      INTO loc_zone, loc_type, loc_active
      FROM public.locations l WHERE l.id = NEW.location_id;
    IF NOT FOUND OR loc_active IS DISTINCT FROM true
       OR (loc_type NOT IN ('storage', 'inspection')
           AND upper(coalesce(loc_zone, '')) NOT IN ('RCV', 'HOLD')) THEN
      RAISE EXCEPTION 'mixed pallet cannot be placed in a missing, inactive or ineligible location'
        USING ERRCODE = 'check_violation';
    END IF;
    NEW.location_zone := CASE WHEN loc_type = 'storage' THEN 'storage' ELSE loc_zone END;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
ALTER FUNCTION public.mixed_pallet_placement_guard() OWNER TO postgres;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.mixed_pallet_placement_guard() FROM PUBLIC, anon, authenticated, service_role;

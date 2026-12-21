-- Derive the pallet's storage marker from location_type, not the physical
-- zone tag. Preserve the 0079 provenance checks and 0080 partial unique index.
BEGIN;

DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM public.pallets p
    JOIN public.locations l ON l.id=p.location_id
    WHERE p.status='active' AND l.location_type='storage'
    GROUP BY p.location_id HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot normalize pallet storage markers: a storage location has more than one active pallet.';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.pallets_placement_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  parent_row public.pallets%ROWTYPE;
  lot_row record;
  loc_zone text;
  loc_active boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'active' THEN
      RAISE EXCEPTION 'pallet must be inserted as active (status %)', NEW.status USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.parent_pallet_id IS NOT NULL THEN
      SELECT * INTO parent_row FROM public.pallets WHERE id = NEW.parent_pallet_id;
      IF NOT FOUND OR parent_row.status <> 'active' THEN
        RAISE EXCEPTION 'a child pallet requires an active parent pallet' USING ERRCODE = 'check_violation';
      END IF;
      IF parent_row.item_id <> NEW.item_id OR parent_row.lot_number <> NEW.lot_number OR parent_row.lot_id <> NEW.lot_id THEN
        RAISE EXCEPTION 'a child pallet must carry the same item, lot number and lot as its parent' USING ERRCODE = 'check_violation';
      END IF;
      IF parent_row.wrr_item_id IS DISTINCT FROM NEW.wrr_item_id THEN
        RAISE EXCEPTION 'a child pallet wrr_item_id must equal its parent wrr_item_id' USING ERRCODE = 'check_violation';
      END IF;
      IF NEW.wrr_item_id IS NOT NULL THEN
        SELECT lt.wrr_item_id INTO lot_row FROM public.lots lt WHERE lt.id = NEW.lot_id;
        IF lot_row.wrr_item_id IS DISTINCT FROM NEW.wrr_item_id THEN
          RAISE EXCEPTION 'pallets.wrr_item_id violates consistency with lots.wrr_item_id' USING ERRCODE = 'check_violation';
        END IF;
      END IF;
    ELSE
      IF NEW.lot_id IS NULL THEN RETURN NEW; END IF;
      SELECT lt.item_id, lt.lot_number, lt.wrr_item_id INTO lot_row FROM public.lots lt WHERE lt.id = NEW.lot_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'pallets.lot_id violates foreign key: lot not found' USING ERRCODE = 'foreign_key_violation';
      END IF;
      IF lot_row.item_id <> NEW.item_id OR lot_row.lot_number <> NEW.lot_number THEN
        RAISE EXCEPTION 'pallet item_id and lot_number violate consistency with its lot' USING ERRCODE = 'check_violation';
      END IF;
      IF NEW.wrr_item_id IS NOT NULL AND lot_row.wrr_item_id IS DISTINCT FROM NEW.wrr_item_id THEN
        RAISE EXCEPTION 'pallets.wrr_item_id violates consistency with lots.wrr_item_id' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;

  -- Releasing a legacy pallet from an inactive location must remain possible.
  IF TG_OP = 'UPDATE' AND NEW.location_id IS NOT DISTINCT FROM OLD.location_id
     AND NEW.status <> 'active' THEN
    NEW.location_zone := OLD.location_zone;
    RETURN NEW;
  END IF;

  IF NEW.location_id IS NULL THEN
    NEW.location_zone := NULL;
  ELSE
    SELECT CASE WHEN l.location_type='storage' THEN 'storage' ELSE l.zone END, l.is_active
      INTO loc_zone, loc_active FROM public.locations l WHERE l.id=NEW.location_id;
    IF NOT FOUND OR NOT loc_active THEN
      RAISE EXCEPTION 'pallet cannot be placed in a missing or inactive location' USING ERRCODE = 'check_violation';
    END IF;
    NEW.location_zone := loc_zone;
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION public.pallets_placement_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.pallets_placement_guard() FROM PUBLIC, anon, authenticated, service_role;

-- The rewritten trigger recomputes location_zone even when location_id is
-- unchanged. This one-time update brings preexisting active rack-zone pallets
-- under the existing unique index; the preflight above refuses duplicates.
UPDATE public.pallets p SET location_id=p.location_id
FROM public.locations l
WHERE p.location_id=l.id AND p.status='active' AND l.location_type='storage'
  AND p.location_zone IS DISTINCT FROM 'storage';

CREATE FUNCTION public.warehouse_location_type_pallet_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.location_type IS DISTINCT FROM OLD.location_type
     AND EXISTS (SELECT 1 FROM public.pallets WHERE location_id=OLD.id AND status='active') THEN
    RAISE EXCEPTION 'Move active pallets before changing this location type.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION public.warehouse_location_type_pallet_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.warehouse_location_type_pallet_guard() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER warehouse_location_type_pallet_guard BEFORE UPDATE OF location_type
  ON public.locations FOR EACH ROW EXECUTE FUNCTION public.warehouse_location_type_pallet_guard();

COMMIT;

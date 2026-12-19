-- Receiving placement uses the shared active-location, pallet-count, and CBM
-- reservation guard. Physical measurements are informational for this flow.
-- Other pallet/location writes continue through the full capacity guard.
BEGIN;

CREATE OR REPLACE FUNCTION public.enforce_storage_position_capacity_from_pallet()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_staged_receiving boolean := false;
BEGIN
  IF TG_OP <> 'DELETE' AND NEW.status = 'active' AND NEW.location_id IS NOT NULL AND NEW.location_zone = 'storage' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.receiving_pallet_drafts d
      WHERE d.pallet_id = NEW.pallet_id AND d.status = 'staged'
    ) INTO v_staged_receiving;
    IF v_staged_receiving THEN
      PERFORM public.assert_storage_position_reservation(NEW.location_id);
    ELSE
      PERFORM public.assert_storage_position_capacity(NEW.location_id);
    END IF;
  END IF;

  IF TG_OP <> 'INSERT' AND OLD.status = 'active' AND OLD.location_id IS NOT NULL AND OLD.location_zone = 'storage'
     AND (TG_OP = 'DELETE' OR OLD.location_id IS DISTINCT FROM NEW.location_id OR OLD.status IS DISTINCT FROM NEW.status) THEN
    SELECT EXISTS (
      SELECT 1 FROM public.receiving_pallet_drafts d
      WHERE d.pallet_id = OLD.pallet_id AND d.status = 'staged'
    ) INTO v_staged_receiving;
    IF v_staged_receiving THEN
      PERFORM public.assert_storage_position_reservation(OLD.location_id);
    ELSE
      PERFORM public.assert_storage_position_capacity(OLD.location_id);
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.enforce_storage_position_capacity_from_allocation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_location_id uuid;
  v_draft_id uuid;
  v_staged_receiving boolean := false;
BEGIN
  v_location_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.location_id ELSE NEW.location_id END;

  IF TG_TABLE_NAME = 'receiving_pallet_draft_allocations' THEN
    PERFORM public.assert_storage_position_reservation(v_location_id);
    IF TG_OP = 'UPDATE' AND OLD.location_id IS DISTINCT FROM NEW.location_id THEN
      PERFORM public.assert_storage_position_reservation(OLD.location_id);
    END IF;
  ELSE
    v_draft_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.draft_id ELSE NEW.draft_id END;
    IF v_draft_id IS NOT NULL THEN
      SELECT EXISTS (
        SELECT 1 FROM public.receiving_pallet_drafts d
        WHERE d.id = v_draft_id AND d.status = 'staged'
      ) INTO v_staged_receiving;
    END IF;

    IF v_staged_receiving THEN
      PERFORM public.assert_storage_position_reservation(v_location_id);
      IF TG_OP = 'UPDATE' AND OLD.location_id IS DISTINCT FROM NEW.location_id THEN
        PERFORM public.assert_storage_position_reservation(OLD.location_id);
      END IF;
    ELSE
      PERFORM public.assert_storage_position_capacity(v_location_id);
      IF TG_OP = 'UPDATE' AND OLD.location_id IS DISTINCT FROM NEW.location_id THEN
        PERFORM public.assert_storage_position_capacity(OLD.location_id);
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

COMMIT;

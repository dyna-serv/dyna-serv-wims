-- Draft allocations reserve CBM and pallet slots. Physical-fit approval is
-- checked at posting, after the operator has selected a destination.
BEGIN;

CREATE OR REPLACE FUNCTION public.assert_storage_position_reservation(p_location_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_location public.locations%ROWTYPE; v_count integer; v_cbm numeric;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_location_id::text,0));
  SELECT * INTO v_location FROM public.locations WHERE id=p_location_id FOR UPDATE;
  IF NOT FOUND OR NOT v_location.is_active OR v_location.location_type <> 'storage' THEN
    RAISE EXCEPTION 'Storage position is unavailable.' USING ERRCODE='23514',CONSTRAINT='storage_position_unavailable';
  END IF;
  WITH active AS (
    SELECT p.id,
      COALESCE((SELECT sum(a.carton_count*a.unit_cbm) FROM public.pallet_location_allocations a
        WHERE a.pallet_uuid=p.id AND a.location_id=p_location_id),
        (SELECT sum(pc.carton_count*COALESCE(pc.unit_cbm_snapshot,wi.unit_cbm,0))
         FROM public.pallet_contents pc LEFT JOIN public.wrr_items wi ON wi.id=pc.wrr_item_id
         WHERE pc.pallet_id=p.id AND p.location_id=p_location_id),0) AS cbm
    FROM public.pallets p WHERE p.status='active' AND (p.location_id=p_location_id OR EXISTS
      (SELECT 1 FROM public.pallet_location_allocations a WHERE a.pallet_uuid=p.id AND a.location_id=p_location_id))
  ), staged AS (
    SELECT d.id,sum(a.carton_count*a.unit_cbm) AS cbm
    FROM public.receiving_pallet_drafts d JOIN public.receiving_pallet_draft_allocations a ON a.draft_id=d.id
    WHERE d.status='staged' AND a.location_id=p_location_id AND NOT EXISTS
      (SELECT 1 FROM public.pallet_location_allocations pa JOIN public.pallets p ON p.id=pa.pallet_uuid
       WHERE pa.draft_id=d.id AND pa.location_id=p_location_id AND p.status='active')
    GROUP BY d.id
  )
  SELECT count(*)::integer,COALESCE(sum(cbm),0) INTO v_count,v_cbm
  FROM (SELECT cbm FROM active UNION ALL SELECT cbm FROM staged) occupied;
  IF v_count > v_location.max_pallet_count THEN
    RAISE EXCEPTION 'Storage position pallet-count limit exceeded.' USING ERRCODE='23514',CONSTRAINT='storage_position_pallet_count';
  END IF;
  IF v_location.max_cbm_capacity IS NULL OR v_cbm > v_location.max_cbm_capacity + 0.0001 THEN
    RAISE EXCEPTION 'Storage position CBM capacity exceeded.' USING ERRCODE='23514',CONSTRAINT='storage_position_cbm_capacity';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.enforce_storage_position_capacity_from_allocation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_location_id uuid;
BEGIN
  v_location_id:=CASE WHEN TG_OP='DELETE' THEN OLD.location_id ELSE NEW.location_id END;
  IF TG_TABLE_NAME='receiving_pallet_draft_allocations' THEN
    PERFORM public.assert_storage_position_reservation(v_location_id);
    IF TG_OP='UPDATE' AND OLD.location_id IS DISTINCT FROM NEW.location_id THEN
      PERFORM public.assert_storage_position_reservation(OLD.location_id);
    END IF;
  ELSE
    PERFORM public.assert_storage_position_capacity(v_location_id);
    IF TG_OP='UPDATE' AND OLD.location_id IS DISTINCT FROM NEW.location_id THEN
      PERFORM public.assert_storage_position_capacity(OLD.location_id);
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

COMMIT;

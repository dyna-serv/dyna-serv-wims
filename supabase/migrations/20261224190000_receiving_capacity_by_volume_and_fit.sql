-- Receiving storage capacity is governed by allocated CBM and verified physical fit.
-- Keep pallet count for stacking geometry, but do not reject a location solely
-- because the configured count of pallet IDs has been reached.
BEGIN;

CREATE OR REPLACE FUNCTION public.assert_storage_position_capacity(p_location_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_location public.locations%ROWTYPE;
  v_count integer;
  v_cbm numeric;
  v_weight numeric;
  v_height numeric;
  v_unverified boolean;
  v_effective_cbm numeric;
  v_fit_approved boolean;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_location_id::text, 0));
  SELECT * INTO v_location FROM public.locations WHERE id=p_location_id FOR UPDATE;
  IF NOT FOUND OR NOT v_location.is_active OR v_location.location_type <> 'storage' THEN
    RAISE EXCEPTION 'Storage position is unavailable.' USING ERRCODE='23514', CONSTRAINT='storage_position_unavailable';
  END IF;
  WITH active AS (
    SELECT p.id AS pallet_id, p.length_cm, p.width_cm, p.height_cm, p.weight_kg,
      COALESCE((SELECT sum(a.carton_count*a.unit_cbm) FROM public.pallet_location_allocations a
        WHERE a.pallet_uuid=p.id AND a.location_id=p_location_id),
        (SELECT sum(pc.carton_count*COALESCE(pc.unit_cbm_snapshot,wi.unit_cbm,0))
         FROM public.pallet_contents pc LEFT JOIN public.wrr_items wi ON wi.id=pc.wrr_item_id
         WHERE pc.pallet_id=p.id AND p.location_id=p_location_id),0) AS cbm,
      COALESCE((SELECT sum(a.carton_count*a.unit_weight_kg) FROM public.pallet_location_allocations a
        WHERE a.pallet_uuid=p.id AND a.location_id=p_location_id),p.weight_kg) AS weight
    FROM public.pallets p
    WHERE p.status='active' AND (p.location_id=p_location_id OR EXISTS (
      SELECT 1 FROM public.pallet_location_allocations a WHERE a.pallet_uuid=p.id AND a.location_id=p_location_id))
  ), staged AS (
    SELECT d.id AS draft_id, d.measured_length_cm AS length_cm, d.measured_width_cm AS width_cm,
      d.measured_height_cm AS height_cm,
      COALESCE(d.measured_weight_kg,d.estimated_weight_kg) AS weight,
      sum(a.carton_count*a.unit_cbm) AS cbm
    FROM public.receiving_pallet_drafts d
    JOIN public.receiving_pallet_draft_allocations a ON a.draft_id=d.id
    WHERE d.status='staged' AND a.location_id=p_location_id
      AND NOT EXISTS (
        SELECT 1 FROM public.pallet_location_allocations committed_allocation
        JOIN public.pallets committed_pallet ON committed_pallet.id=committed_allocation.pallet_uuid
        WHERE committed_allocation.draft_id=d.id
          AND committed_allocation.location_id=p_location_id
          AND committed_pallet.status='active'
      )
    GROUP BY d.id,d.measured_length_cm,d.measured_width_cm,d.measured_height_cm,d.measured_weight_kg,d.estimated_weight_kg
  ), all_units AS (
    SELECT pallet_id::text AS id,length_cm,width_cm,height_cm,weight,cbm FROM active
    UNION ALL SELECT draft_id::text,length_cm,width_cm,height_cm,weight,cbm FROM staged
  )
  SELECT count(*)::int, COALESCE(sum(cbm),0), COALESCE(sum(weight),0),
    COALESCE(sum(height_cm),0), COALESCE(bool_or(length_cm IS NULL OR width_cm IS NULL OR height_cm IS NULL OR weight IS NULL),false)
  INTO v_count,v_cbm,v_weight,v_height,v_unverified FROM all_units;

  IF v_count = 0 THEN RETURN; END IF;
  SELECT EXISTS (
    SELECT 1 FROM public.pallet_location_allocations a
    JOIN public.receiving_pallet_drafts d ON d.id=a.draft_id
    WHERE a.location_id=p_location_id AND d.status='staged'
  ) AND NOT EXISTS (
    SELECT 1 FROM public.pallet_location_allocations a
    JOIN public.receiving_pallet_drafts d ON d.id=a.draft_id
    WHERE a.location_id=p_location_id AND d.status='staged'
      AND NOT COALESCE((SELECT ar.status='approved' AND ar.expiry_at>now()
        FROM public.approval_requests ar WHERE ar.target_resource_id=d.id
          AND ar.approval_type='receiving_physical_fit'
          AND ar.target_snapshot=public.receiving_fit_snapshot(d.id)
        ORDER BY ar.created_at DESC LIMIT 1),false)
  ) INTO v_fit_approved;
  IF v_location.max_cbm_capacity IS NULL OR
    ((v_location.length_cm IS NULL OR v_location.width_cm IS NULL OR v_location.height_cm IS NULL
      OR v_location.max_weight_kg IS NULL) AND NOT v_fit_approved) THEN
    RAISE EXCEPTION 'Storage position capacity is unverified.' USING ERRCODE='23514', CONSTRAINT='storage_position_unverified';
  END IF;
  v_effective_cbm := LEAST(v_location.max_cbm_capacity,
    COALESCE(round(v_location.length_cm*v_location.width_cm*v_location.height_cm/1000000,4),v_location.max_cbm_capacity));
  IF v_unverified AND NOT v_fit_approved THEN
    RAISE EXCEPTION 'Pallet fit cannot be verified for this Storage position.' USING ERRCODE='23514', CONSTRAINT='storage_position_unverified';
  END IF;
  IF v_cbm > v_effective_cbm + 0.0001 THEN
    RAISE EXCEPTION 'Storage position CBM capacity exceeded.' USING ERRCODE='23514', CONSTRAINT='storage_position_cbm_capacity';
  END IF;
  IF v_weight > v_location.max_weight_kg + 0.001 THEN
    RAISE EXCEPTION 'Storage position weight limit exceeded.' USING ERRCODE='23514', CONSTRAINT='storage_position_weight_limit';
  END IF;
  IF EXISTS (
    WITH pallets_here AS (
      SELECT p.length_cm,p.width_cm,p.height_cm FROM public.pallets p WHERE p.status='active'
        AND (p.location_id=p_location_id OR EXISTS (SELECT 1 FROM public.pallet_location_allocations a WHERE a.pallet_uuid=p.id AND a.location_id=p_location_id))
      UNION ALL SELECT d.measured_length_cm,d.measured_width_cm,d.measured_height_cm
        FROM public.receiving_pallet_drafts d JOIN public.receiving_pallet_draft_allocations a ON a.draft_id=d.id
        WHERE d.status='staged' AND a.location_id=p_location_id
          AND NOT EXISTS (
            SELECT 1 FROM public.pallet_location_allocations committed_allocation
            JOIN public.pallets committed_pallet ON committed_pallet.id=committed_allocation.pallet_uuid
            WHERE committed_allocation.draft_id=d.id
              AND committed_allocation.location_id=p_location_id
              AND committed_pallet.status='active'
          )
        GROUP BY d.id
    )
    SELECT 1 FROM pallets_here p WHERE NOT (
      (p.length_cm <= v_location.length_cm AND p.width_cm <= v_location.width_cm)
      OR (p.width_cm <= v_location.length_cm AND p.length_cm <= v_location.width_cm)
    ) OR p.height_cm > v_location.height_cm
  ) THEN
    RAISE EXCEPTION 'Pallet dimensions exceed the Storage position dimensions.' USING ERRCODE='23514', CONSTRAINT='storage_position_dimensions';
  END IF;
  IF v_count > 1 AND (NOT v_location.stacking_allowed OR v_location.max_stack_height_cm IS NULL
     OR v_height > LEAST(v_location.max_stack_height_cm,v_location.height_cm)) THEN
    RAISE EXCEPTION 'Configured stacking height is insufficient for these pallets.' USING ERRCODE='23514', CONSTRAINT='storage_position_stacking_height';
  END IF;
END $$;

COMMIT;

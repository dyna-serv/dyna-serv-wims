-- Approved 2026-12-18: shared Storage position capacity. Existing positions
-- retain one-pallet behavior until locations.manage raises max_pallet_count.
BEGIN;

ALTER TABLE public.locations
  ADD COLUMN IF NOT EXISTS length_cm numeric,
  ADD COLUMN IF NOT EXISTS width_cm numeric,
  ADD COLUMN IF NOT EXISTS height_cm numeric,
  ADD COLUMN IF NOT EXISTS max_pallet_count integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS max_weight_kg numeric(10,3),
  ADD COLUMN IF NOT EXISTS stacking_allowed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS max_stack_height_cm numeric(10,2);
ALTER TABLE public.locations
  ADD CONSTRAINT locations_max_pallet_count_positive CHECK (max_pallet_count >= 1),
  ADD CONSTRAINT locations_max_weight_positive CHECK (max_weight_kg IS NULL OR max_weight_kg > 0),
  ADD CONSTRAINT locations_stack_height_positive CHECK (max_stack_height_cm IS NULL OR max_stack_height_cm > 0),
  ADD CONSTRAINT locations_stacking_configuration CHECK (
    (NOT stacking_allowed AND max_pallet_count = 1 AND max_stack_height_cm IS NULL)
    OR (stacking_allowed AND max_pallet_count > 1 AND max_stack_height_cm IS NOT NULL)
  );

ALTER TABLE public.receiving_pallet_drafts
  ADD COLUMN IF NOT EXISTS estimated_cbm numeric(10,4),
  ADD COLUMN IF NOT EXISTS estimated_weight_kg numeric(10,3),
  ADD COLUMN IF NOT EXISTS measured_length_cm numeric(10,2),
  ADD COLUMN IF NOT EXISTS measured_width_cm numeric(10,2),
  ADD COLUMN IF NOT EXISTS measured_height_cm numeric(10,2),
  ADD COLUMN IF NOT EXISTS measured_weight_kg numeric(10,3),
  ADD CONSTRAINT receiving_pallet_draft_measurements_positive CHECK (
    (measured_length_cm IS NULL AND measured_width_cm IS NULL AND measured_height_cm IS NULL)
    OR (measured_length_cm > 0 AND measured_width_cm > 0 AND measured_height_cm > 0)
  ),
  ADD CONSTRAINT receiving_pallet_draft_measured_weight_positive CHECK (measured_weight_kg IS NULL OR measured_weight_kg > 0);

ALTER TABLE public.receiving_pallet_draft_contents
  ADD COLUMN IF NOT EXISTS unit_cbm_snapshot numeric(10,4),
  ADD COLUMN IF NOT EXISTS unit_weight_kg_snapshot numeric(10,3);
ALTER TABLE public.receiving_pallet_draft_allocations
  ADD COLUMN IF NOT EXISTS unit_weight_kg numeric(10,3);
ALTER TABLE public.pallet_contents
  ADD COLUMN IF NOT EXISTS unit_cbm_snapshot numeric(10,4),
  ADD COLUMN IF NOT EXISTS unit_weight_kg_snapshot numeric(10,3);
ALTER TABLE public.pallet_location_allocations
  ADD COLUMN IF NOT EXISTS unit_weight_kg numeric(10,3);
ALTER TABLE public.pallets
  ADD COLUMN IF NOT EXISTS length_cm numeric(10,2),
  ADD COLUMN IF NOT EXISTS width_cm numeric(10,2),
  ADD COLUMN IF NOT EXISTS height_cm numeric(10,2),
  ADD COLUMN IF NOT EXISTS weight_kg numeric(10,3),
  ADD CONSTRAINT pallets_measured_dimensions_positive CHECK (
    (length_cm IS NULL AND width_cm IS NULL AND height_cm IS NULL)
    OR (length_cm > 0 AND width_cm > 0 AND height_cm > 0)
  ),
  ADD CONSTRAINT pallets_weight_positive CHECK (weight_kg IS NULL OR weight_kg > 0);

DROP INDEX IF EXISTS public.pallets_one_active_per_location_unique;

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
    GROUP BY d.id,d.measured_length_cm,d.measured_width_cm,d.measured_height_cm,d.measured_weight_kg,d.estimated_weight_kg
  ), all_units AS (
    SELECT pallet_id::text AS id,length_cm,width_cm,height_cm,weight,cbm FROM active
    UNION ALL SELECT draft_id::text,length_cm,width_cm,height_cm,weight,cbm FROM staged
  )
  SELECT count(*)::int, COALESCE(sum(cbm),0), COALESCE(sum(weight),0),
    COALESCE(sum(height_cm),0), COALESCE(bool_or(length_cm IS NULL OR width_cm IS NULL OR height_cm IS NULL OR weight IS NULL),false)
  INTO v_count,v_cbm,v_weight,v_height,v_unverified FROM all_units;

  IF v_count = 0 THEN RETURN; END IF;
  IF v_location.length_cm IS NULL OR v_location.width_cm IS NULL OR v_location.height_cm IS NULL
     OR v_location.max_cbm_capacity IS NULL OR v_location.max_weight_kg IS NULL THEN
    RAISE EXCEPTION 'Storage position capacity is unverified.' USING ERRCODE='23514', CONSTRAINT='storage_position_unverified';
  END IF;
  v_effective_cbm := LEAST(v_location.max_cbm_capacity,
    round(v_location.length_cm*v_location.width_cm*v_location.height_cm/1000000,4));
  IF v_unverified THEN
    RAISE EXCEPTION 'Pallet fit cannot be verified for this Storage position.' USING ERRCODE='23514', CONSTRAINT='storage_position_unverified';
  END IF;
  IF v_count > v_location.max_pallet_count THEN
    RAISE EXCEPTION 'Storage position pallet-count limit exceeded.' USING ERRCODE='23514', CONSTRAINT='storage_position_pallet_count';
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
        WHERE d.status='staged' AND a.location_id=p_location_id GROUP BY d.id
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

CREATE OR REPLACE FUNCTION public.enforce_storage_position_capacity_from_pallet()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP <> 'DELETE' AND NEW.status='active' AND NEW.location_id IS NOT NULL AND NEW.location_zone='storage' THEN
    PERFORM public.assert_storage_position_capacity(NEW.location_id);
  END IF;
  IF TG_OP <> 'INSERT' AND OLD.status='active' AND OLD.location_id IS NOT NULL AND OLD.location_zone='storage'
     AND (TG_OP='DELETE' OR OLD.location_id IS DISTINCT FROM NEW.location_id OR OLD.status IS DISTINCT FROM NEW.status) THEN
    PERFORM public.assert_storage_position_capacity(OLD.location_id);
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pallets_storage_position_capacity_guard
  AFTER INSERT OR UPDATE OR DELETE ON public.pallets
  FOR EACH ROW EXECUTE FUNCTION public.enforce_storage_position_capacity_from_pallet();

CREATE OR REPLACE FUNCTION public.enforce_storage_position_capacity_from_allocation()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.assert_storage_position_capacity(COALESCE(NEW.location_id,OLD.location_id));
  IF TG_OP='UPDATE' AND OLD.location_id IS DISTINCT FROM NEW.location_id THEN
    PERFORM public.assert_storage_position_capacity(OLD.location_id);
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pallet_location_allocations_capacity_guard
  AFTER INSERT OR UPDATE OR DELETE ON public.pallet_location_allocations
  FOR EACH ROW EXECUTE FUNCTION public.enforce_storage_position_capacity_from_allocation();
CREATE TRIGGER receiving_draft_allocations_capacity_guard
  AFTER INSERT OR UPDATE OR DELETE ON public.receiving_pallet_draft_allocations
  FOR EACH ROW EXECUTE FUNCTION public.enforce_storage_position_capacity_from_allocation();

CREATE OR REPLACE FUNCTION public.validate_storage_location_capacity_update()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.location_type='storage' AND (NEW.max_pallet_count IS DISTINCT FROM OLD.max_pallet_count
     OR NEW.max_cbm_capacity IS DISTINCT FROM OLD.max_cbm_capacity OR NEW.max_weight_kg IS DISTINCT FROM OLD.max_weight_kg
     OR NEW.length_cm IS DISTINCT FROM OLD.length_cm OR NEW.width_cm IS DISTINCT FROM OLD.width_cm
     OR NEW.height_cm IS DISTINCT FROM OLD.height_cm OR NEW.stacking_allowed IS DISTINCT FROM OLD.stacking_allowed
     OR NEW.max_stack_height_cm IS DISTINCT FROM OLD.max_stack_height_cm) THEN
    PERFORM public.assert_storage_position_capacity(NEW.id);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER locations_capacity_update_guard
  AFTER UPDATE OF max_pallet_count,max_cbm_capacity,max_weight_kg,length_cm,width_cm,height_cm,stacking_allowed,max_stack_height_cm
  ON public.locations FOR EACH ROW EXECUTE FUNCTION public.validate_storage_location_capacity_update();

COMMIT;

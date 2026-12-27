-- Run after 20261227144715_repair_hi_rack_locations.sql.
-- Read-only assertions for H/I geometry, location links, and capacity.
DO $$
DECLARE
  v_h_cells integer;
  v_i_cells integer;
  v_h_nulls integer;
  v_i_nulls integer;
  v_h_locations integer;
  v_i_locations integer;
BEGIN
  SELECT count(*),count(*) FILTER (WHERE c.location_id IS NULL)
    INTO v_h_cells,v_h_nulls
  FROM public.warehouse_map_cells c
  JOIN public.warehouse_racks r ON r.id=c.rack_id
  WHERE r.code='H' AND c.level_number BETWEEN 1 AND 2 AND c.position_number BETWEEN 1 AND 12;

  SELECT count(*),count(*) FILTER (WHERE c.location_id IS NULL)
    INTO v_i_cells,v_i_nulls
  FROM public.warehouse_map_cells c
  JOIN public.warehouse_racks r ON r.id=c.rack_id
  WHERE r.code='I' AND c.level_number BETWEEN 1 AND 2 AND c.position_number BETWEEN 1 AND 12;

  SELECT count(*) INTO v_h_locations
  FROM public.locations l
  WHERE l.rack='H' AND l.label ~ '^H[12]-(0[1-9]|1[0-2])$'
    AND l.is_active AND l.location_type='storage'
    AND l.max_cbm_capacity=1.3764 AND l.length_cm=194 AND l.width_cm=43 AND l.height_cm=165;

  SELECT count(*) INTO v_i_locations
  FROM public.locations l
  WHERE l.rack='I' AND l.label ~ '^I[12]-(0[1-9]|1[0-2])$'
    AND l.is_active AND l.location_type='storage'
    AND l.max_cbm_capacity=1.3764 AND l.length_cm=194 AND l.width_cm=43 AND l.height_cm=165;

  IF v_h_cells<>24 OR v_i_cells<>24 OR v_h_nulls<>0 OR v_i_nulls<>0
     OR v_h_locations<>24 OR v_i_locations<>24 THEN
    RAISE EXCEPTION 'H/I rack repair failed: cells H=% I=%; null links H=% I=%; valid locations H=% I=%',
      v_h_cells,v_i_cells,v_h_nulls,v_i_nulls,v_h_locations,v_i_locations;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.warehouse_map_cells c
    JOIN public.warehouse_racks r ON r.id=c.rack_id
    JOIN public.locations l ON l.id=c.location_id
    WHERE r.code IN ('H','I')
      AND (l.label<>r.code || c.level_number::text || '-' || lpad(c.position_number::text,2,'0')
        OR c.is_disabled)
  ) THEN
    RAISE EXCEPTION 'An H/I map cell has a mismatched location or remains disabled.';
  END IF;
END $$;

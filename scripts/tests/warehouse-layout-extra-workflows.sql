-- Run after the base rehearsal and migrations 0108–0110 on disposable Postgres.
-- The transaction rolls back; no fixture locations or balances change.
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000099"}',true);
DO $$
DECLARE
  v_empty uuid;
  v_taken uuid;
  v_source uuid;
  v_location uuid;
  v_empty_rack uuid;
  v_occupied_rack uuid;
  v_result jsonb;
  v_count integer;
BEGIN
  SELECT c.id INTO v_empty FROM public.warehouse_map_cells c
    JOIN public.warehouse_racks r ON r.id=c.rack_id
    WHERE r.code='K' AND c.level_number=1 AND c.position_number=1;
  SELECT c.id INTO v_taken FROM public.warehouse_map_cells c WHERE c.location_id IS NOT NULL LIMIT 1;
  SELECT id INTO v_empty_rack FROM public.warehouse_racks WHERE code='K';
  SELECT id INTO v_occupied_rack FROM public.warehouse_racks WHERE code='A';
  SELECT count(*) INTO v_count FROM public.locations;
  IF public.set_unassigned_warehouse_cell_disabled(9,v_empty,true) <> 10 THEN RAISE EXCEPTION 'Disable did not advance version'; END IF;
  BEGIN
    PERFORM public.create_warehouse_rack_location(10,v_empty,3.5);
    RAISE EXCEPTION 'Disabled cell accepted a new location';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL;
  END;
  IF public.set_unassigned_warehouse_cell_disabled(10,v_empty,false) <> 11 THEN RAISE EXCEPTION 'Enable did not advance version'; END IF;
  BEGIN
    PERFORM public.set_unassigned_warehouse_cell_disabled(11,v_taken,true);
    RAISE EXCEPTION 'Assigned cell was disabled';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL;
  END;
  BEGIN
    PERFORM public.archive_empty_warehouse_rack(11,v_occupied_rack);
    RAISE EXCEPTION 'Occupied rack was archived';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  v_result := public.create_warehouse_rack_location(11,v_empty,3.5);
  IF v_result->>'label' <> 'K1-01' OR (v_result->>'version')::integer <> 12
     OR (SELECT count(*) FROM public.locations) <> v_count+1
     OR (SELECT location_id FROM public.warehouse_map_cells WHERE id=v_empty) <> (v_result->>'locationId')::uuid THEN
    RAISE EXCEPTION 'Location creation did not save location and map link atomically';
  END IF;
  BEGIN
    PERFORM public.create_warehouse_rack_location(12,v_empty,3.5);
    RAISE EXCEPTION 'Assigned cell was reused';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL;
  END;
  SELECT id,location_id INTO v_source,v_location FROM public.warehouse_map_cells
    WHERE location_id='00000000-0000-0000-0000-000000000007';
  SELECT c.id INTO v_empty FROM public.warehouse_map_cells c
    JOIN public.warehouse_racks r ON r.id=c.rack_id
    WHERE r.code='K' AND c.level_number=1 AND c.position_number=2;
  IF public.move_warehouse_location_on_map(12,v_source,v_empty) <> 13 THEN
    RAISE EXCEPTION 'Map move did not advance version';
  END IF;
  IF (SELECT location_id FROM public.warehouse_map_cells WHERE id=v_empty) <> v_location
     OR (SELECT location_id FROM public.warehouse_map_cells WHERE id=v_source) IS NOT NULL THEN
    RAISE EXCEPTION 'Map move changed the operational location';
  END IF;
  BEGIN
    PERFORM public.archive_empty_warehouse_rack(13,v_empty_rack);
    RAISE EXCEPTION 'Rack with newly linked locations was archived';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  IF public.move_warehouse_location_on_map(13,v_empty,v_source) <> 14 THEN RAISE EXCEPTION 'Reverse map move failed'; END IF;
  BEGIN
    PERFORM public.move_warehouse_location_on_map(13,v_source,v_empty);
    RAISE EXCEPTION 'Stale map version was accepted';
  EXCEPTION WHEN SQLSTATE '40001' THEN NULL;
  END;
END $$;
ROLLBACK;

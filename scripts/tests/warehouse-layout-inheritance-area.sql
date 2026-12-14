-- Run after warehouse-layout-rehearsal-assertions.sql and migrations 0108–0114.
-- All mutations roll back at the end.
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000099"}',true);
DO $$
DECLARE
  v_rack uuid; v_cell uuid; v_location uuid; v_result jsonb; v_area uuid; v_version integer;
BEGIN
  SELECT id INTO v_rack FROM public.warehouse_racks WHERE code='K';
  SELECT id INTO v_cell FROM public.warehouse_map_cells
    WHERE rack_id=v_rack AND level_number=1 AND position_number=2;
  IF public.configure_warehouse_rack_defaults(9,v_rack,100,100,100,5)<>10 THEN RAISE EXCEPTION 'Rack defaults version'; END IF;
  IF public.configure_warehouse_rack_level_defaults(10,v_rack,1,200,100,100,7,false)<>11 THEN RAISE EXCEPTION 'Level defaults version'; END IF;
  v_result:=public.create_warehouse_rack_location(11,v_cell,NULL);
  v_location:=(v_result->>'locationId')::uuid;
  IF v_result->>'label'<>'K1-02' OR (v_result->>'maxCbm')::numeric<>7 THEN RAISE EXCEPTION 'Cell/level/rack default inheritance failed'; END IF;
  IF (SELECT length_cm FROM public.locations WHERE id=v_location)<>200 THEN RAISE EXCEPTION 'Level dimensions were not inherited'; END IF;
  IF public.resize_warehouse_rack_grid(12,v_rack,2,3)<>13 THEN RAISE EXCEPTION 'Grid expansion failed'; END IF;
  BEGIN
    PERFORM public.resize_warehouse_rack_grid(13,v_rack,2,1);
    RAISE EXCEPTION 'Grid shrink removed a linked location';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  IF public.resize_warehouse_rack_grid(13,v_rack,2,2)<>14 THEN RAISE EXCEPTION 'Grid shrink preserving the linked cell failed'; END IF;
  v_result:=public.configure_warehouse_location_capacity(14,v_location,50,50,50,2,false);
  IF (v_result->>'effectiveMaxCbm')::numeric<>2 THEN RAISE EXCEPTION 'Position override failed'; END IF;
  v_result:=public.restore_warehouse_location_layout_defaults(15,v_location);
  IF (v_result->>'effectiveMaxCbm')::numeric<>7 OR (SELECT length_cm FROM public.locations WHERE id=v_location)<>200 THEN RAISE EXCEPTION 'Position did not restore inherited defaults'; END IF;
  v_result:=public.save_warehouse_area(16,NULL,'TESTAREA','Test Area','staging',1500,500,180,100,NULL);
  v_area:=(v_result->>'areaId')::uuid; v_version:=(v_result->>'version')::integer;
  IF v_version<>17 THEN RAISE EXCEPTION 'Area create version'; END IF;
  BEGIN
    PERFORM public.save_warehouse_area(17,NULL,'OVERLAP','Overlap','hold',1510,510,20,20,NULL);
    RAISE EXCEPTION 'Overlapping area was accepted';
  EXCEPTION WHEN SQLSTATE '23P01' THEN NULL;
  END;
  BEGIN
    PERFORM public.save_warehouse_area(17,NULL,'RACKOVER','Rack overlap','floor',100,160,50,50,NULL);
    RAISE EXCEPTION 'Area overlapping a rack was accepted';
  EXCEPTION WHEN SQLSTATE '23P01' THEN NULL;
  END;
  IF public.archive_warehouse_area(17,v_area)<>18 THEN RAISE EXCEPTION 'Area archive failed'; END IF;
END $$;
ROLLBACK;

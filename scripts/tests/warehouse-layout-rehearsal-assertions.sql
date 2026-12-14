-- Run after 0100–0116 in the disposable fixture database.
DO $$ BEGIN
  IF (SELECT count(*) FROM public.locations) <> 9
     OR (SELECT count(*) FROM public.warehouse_map_cells) <> 472
     OR (SELECT count(*) FROM public.warehouse_map_cells WHERE location_id IS NOT NULL) <> 8
     OR EXISTS (SELECT id,label,zone,max_cbm_capacity FROM public.fixture_location_snapshot
                EXCEPT SELECT id,label,zone,max_cbm_capacity FROM public.locations)
     OR EXISTS (SELECT location_id,qty_remaining,qty_committed FROM public.fixture_balance_snapshot
                EXCEPT SELECT location_id,qty_remaining,qty_committed FROM public.lot_location_balances) THEN
    RAISE EXCEPTION 'Additive migration changed base locations/balances or seeded the wrong cell count';
  END IF;
END $$;

BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000099"}',true);
DO $$
DECLARE v_cell uuid; v_result jsonb; v_ids uuid[]; v_id uuid; v_transfer uuid; v_wrr uuid; v_inspection uuid;
BEGIN
  SELECT c.id INTO v_cell FROM public.warehouse_map_cells c
  JOIN public.warehouse_racks r ON r.id=c.rack_id
  WHERE r.code='A' AND c.level_number=3 AND c.position_number=1;
  IF public.link_existing_location_to_map(1,v_cell,'00000000-0000-0000-0000-000000000007') <> 2 THEN
    RAISE EXCEPTION 'Link did not advance layout version';
  END IF;
  v_result := public.save_warehouse_rack(2,NULL,'K','Rack K',2,2,1300,150,180,270,0,true);
  IF (v_result->>'version')::integer <> 3 THEN RAISE EXCEPTION 'Rack save did not advance version'; END IF;
  SELECT array_agg(c.id ORDER BY c.position_number,c.level_number) INTO v_ids
  FROM public.warehouse_map_cells c JOIN public.warehouse_racks r ON r.id=c.rack_id
  WHERE r.code='A' AND c.level_number IN (1,2) AND c.position_number IN (3,4);
  v_result := public.merge_selected_warehouse_levels(3,v_ids,10,NULL,NULL,NULL);
  IF (v_result->>'version')::integer <> 4 OR jsonb_array_length(v_result->'mergedLocationIds') <> 2 THEN
    RAISE EXCEPTION 'Multi-position merge did not create one location per position';
  END IF;
  IF (SELECT count(*) FROM public.locations
      WHERE id IN ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',
                   '00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000004') AND NOT is_active) <> 4 THEN
    RAISE EXCEPTION 'Merge did not deactivate all components';
  END IF;
  BEGIN
    UPDATE public.locations SET is_active=true WHERE id='00000000-0000-0000-0000-000000000001';
    RAISE EXCEPTION 'Direct component reactivation was accepted';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  BEGIN
    INSERT INTO public.transfer_requests(from_location_id,to_location_id,status)
    VALUES ('00000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000001','staged');
    RAISE EXCEPTION 'New transfer to an inactive component was accepted';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  INSERT INTO public.locations(zone,location_type,max_cbm_capacity,is_active)
  VALUES('FS','inspection',NULL,true) RETURNING id INTO v_inspection;
  BEGIN
    INSERT INTO public.transfer_requests(from_location_id,to_location_id,status)
    VALUES ('00000000-0000-0000-0000-000000000007',v_inspection,'staged');
    RAISE EXCEPTION 'Non-storage transfer destination was accepted';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  BEGIN
    INSERT INTO public.transfer_requests(from_location_id,to_location_id,status)
    VALUES (v_inspection,'00000000-0000-0000-0000-000000000007','staged');
    RAISE EXCEPTION 'Non-storage transfer source was accepted';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  BEGIN
    INSERT INTO public.transfer_requests(from_location_id,to_location_id,status)
    VALUES ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000007','staged');
    RAISE EXCEPTION 'New transfer from an inactive component was accepted';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  INSERT INTO public.wrr_documents(status) VALUES ('staged_pending_arrival') RETURNING id INTO v_wrr;
  BEGIN
    INSERT INTO public.wrr_items(wrr_id,putaway_location_id)
    VALUES (v_wrr,'00000000-0000-0000-0000-000000000001');
    RAISE EXCEPTION 'New WRR placement to an inactive component was accepted';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  INSERT INTO public.transfer_requests(from_location_id,to_location_id,status)
  VALUES ('00000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000008','staged')
  RETURNING id INTO v_transfer;
  SELECT array_agg(c.id) INTO v_ids FROM public.warehouse_map_cells c
  JOIN public.warehouse_racks r ON r.id=c.rack_id
  WHERE r.code='C' AND c.level_number IN (1,2) AND c.position_number=3;
  BEGIN
    PERFORM public.merge_selected_warehouse_levels(4,v_ids,10,NULL,NULL,NULL);
    RAISE EXCEPTION 'Pending transfer destination was ignored';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  UPDATE public.transfer_requests SET status='cancelled' WHERE id=v_transfer;
  INSERT INTO public.wrr_documents(status) VALUES ('staged_pending_arrival') RETURNING id INTO v_wrr;
  INSERT INTO public.wrr_items(wrr_id,putaway_location_id)
  VALUES (v_wrr,'00000000-0000-0000-0000-000000000009');
  BEGIN
    PERFORM public.merge_selected_warehouse_levels(4,v_ids,10,NULL,NULL,NULL);
    RAISE EXCEPTION 'Open WRR destination was ignored';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  UPDATE public.wrr_documents SET status='cancelled' WHERE id=v_wrr;
  BEGIN
    SELECT array_agg(c.id) INTO v_ids FROM public.warehouse_map_cells c
    JOIN public.warehouse_racks r ON r.id=c.rack_id
    WHERE r.code='B' AND c.level_number IN (1,2) AND c.position_number=3;
    PERFORM public.merge_selected_warehouse_levels(4,v_ids,10,NULL,NULL,NULL);
    RAISE EXCEPTION 'Occupied merge was accepted';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  SELECT id INTO v_id FROM public.locations WHERE label='AL1-2-P03-V4';
  BEGIN
    UPDATE public.locations SET max_cbm_capacity=11 WHERE id=v_id;
    RAISE EXCEPTION 'Direct merged capacity edit was accepted';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  v_result := public.configure_warehouse_location_capacity(4,v_id,100,100,100,NULL,false);
  IF (v_result->>'effectiveMaxCbm')::numeric <> 1 THEN RAISE EXCEPTION 'Calculated CBM is wrong'; END IF;
  v_result := public.configure_warehouse_location_capacity(5,v_id,100,100,100,2,false);
  IF (v_result->>'effectiveMaxCbm')::numeric <> 2 THEN RAISE EXCEPTION 'Manual CBM override is wrong'; END IF;
  BEGIN
    UPDATE public.locations SET max_cbm_capacity=9 WHERE id=v_id;
    RAISE EXCEPTION 'Direct configured capacity edit was accepted';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
  v_result := public.configure_warehouse_location_capacity(6,v_id,NULL,NULL,NULL,NULL,true);
  IF (v_result->>'effectiveMaxCbm')::numeric <> 10 THEN RAISE EXCEPTION 'Restore did not preserve original CBM'; END IF;
  IF public.split_warehouse_location(7,v_id) <> 8 THEN RAISE EXCEPTION 'First split failed'; END IF;
  SELECT id INTO v_id FROM public.locations WHERE label='AL1-2-P04-V4';
  IF public.split_warehouse_location(8,v_id) <> 9 THEN RAISE EXCEPTION 'Second split failed'; END IF;
  BEGIN
    PERFORM public.save_warehouse_rack(1,NULL,'L','Rack L',2,2,1600,150,180,270,0,true);
    RAISE EXCEPTION 'Stale version was accepted';
  EXCEPTION WHEN SQLSTATE '40001' THEN NULL;
  END;
  PERFORM set_config('request.jwt.claims','{}',true);
  BEGIN
    PERFORM public.save_warehouse_rack(9,NULL,'L','Rack L',2,2,1600,150,180,270,0,true);
    RAISE EXCEPTION 'Unauthenticated write was accepted';
  EXCEPTION WHEN SQLSTATE '42501' THEN NULL;
  END;
END $$;
COMMIT;

DO $$ BEGIN
  IF (SELECT version FROM public.warehouse_layout WHERE singleton) <> 9
     OR (SELECT count(*) FROM public.warehouse_location_merge_members WHERE ended_at IS NOT NULL) <> 4
     OR (SELECT count(*) FROM public.locations WHERE id IN
       ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002',
        '00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000004') AND is_active) <> 4
     OR EXISTS (SELECT location_id,qty_remaining,qty_committed FROM public.fixture_balance_snapshot
                EXCEPT SELECT location_id,qty_remaining,qty_committed FROM public.lot_location_balances)
     OR (SELECT count(*) FROM public.audit_log) < 9 THEN
    RAISE EXCEPTION 'Post-action parity, merge history, version, or audit check failed';
  END IF;
  BEGIN
    INSERT INTO public.lot_location_balances(location_id,qty_remaining)
    SELECT id,1 FROM public.locations WHERE label='AL1-2-P03-V4';
    RAISE EXCEPTION 'Inactive merged location accepted new stock';
  EXCEPTION WHEN SQLSTATE '23514' THEN NULL;
  END;
END $$;

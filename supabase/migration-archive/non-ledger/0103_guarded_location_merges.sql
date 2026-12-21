-- Selective adjacent-level merges. Component IDs and all history survive.
-- Write guards serialize new placements with a concurrent merge/split.
BEGIN;

GRANT CREATE ON SCHEMA public TO warehouse_layout_writer;
GRANT SELECT, INSERT, UPDATE ON public.locations TO warehouse_layout_writer;
GRANT SELECT ON public.lot_location_balances, public.inventory_units,
  public.pallets, public.wrr_item_putaway_allocations,
  public.receiving_pallet_scans, public.pick_list_items, public.pick_lists,
  public.transfer_requests, public.wrr_items, public.wrr_documents
  TO warehouse_layout_writer;
GRANT SELECT, INSERT, UPDATE ON public.warehouse_location_merge_members TO warehouse_layout_writer;
GRANT UPDATE ON public.warehouse_map_cells TO warehouse_layout_writer;

-- A placement obtains a row lock on the destination. Merge holds FOR UPDATE
-- on the same location rows, so it cannot race a new balance or staged scan.
CREATE FUNCTION public.warehouse_placement_active_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_changed boolean; v_active boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_changed := true;
  ELSE
    v_changed := NEW.location_id IS DISTINCT FROM OLD.location_id;
    IF TG_TABLE_NAME = 'lot_location_balances' THEN
      v_changed := v_changed OR NEW.qty_remaining > OLD.qty_remaining;
    END IF;
  END IF;
  IF v_changed AND NEW.location_id IS NOT NULL THEN
    SELECT is_active INTO v_active FROM public.locations WHERE id=NEW.location_id FOR SHARE;
    IF NOT coalesce(v_active,false) THEN
      RAISE EXCEPTION 'This location is inactive and cannot receive new stock or placement.' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION public.warehouse_placement_active_guard() OWNER TO warehouse_layout_writer;
REVOKE ALL ON FUNCTION public.warehouse_placement_active_guard() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER warehouse_balance_active_guard BEFORE INSERT OR UPDATE OF location_id, qty_remaining
  ON public.lot_location_balances FOR EACH ROW EXECUTE FUNCTION public.warehouse_placement_active_guard();
CREATE TRIGGER warehouse_unit_active_guard BEFORE INSERT OR UPDATE OF location_id
  ON public.inventory_units FOR EACH ROW EXECUTE FUNCTION public.warehouse_placement_active_guard();
CREATE TRIGGER warehouse_pallet_active_guard BEFORE INSERT OR UPDATE OF location_id
  ON public.pallets FOR EACH ROW EXECUTE FUNCTION public.warehouse_placement_active_guard();
CREATE TRIGGER warehouse_putaway_active_guard BEFORE INSERT OR UPDATE OF location_id
  ON public.wrr_item_putaway_allocations FOR EACH ROW EXECUTE FUNCTION public.warehouse_placement_active_guard();
CREATE TRIGGER warehouse_scan_active_guard BEFORE INSERT OR UPDATE OF location_id
  ON public.receiving_pallet_scans FOR EACH ROW EXECUTE FUNCTION public.warehouse_placement_active_guard();
CREATE TRIGGER warehouse_pick_active_guard BEFORE INSERT OR UPDATE OF location_id
  ON public.pick_list_items FOR EACH ROW EXECUTE FUNCTION public.warehouse_placement_active_guard();

CREATE FUNCTION public.warehouse_component_reactivation_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.is_active AND NOT OLD.is_active AND EXISTS (
    SELECT 1 FROM public.warehouse_location_merge_members m
    WHERE m.component_location_id=NEW.id AND m.ended_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Split the merged location before reactivating this component.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION public.warehouse_component_reactivation_guard() OWNER TO warehouse_layout_writer;
REVOKE ALL ON FUNCTION public.warehouse_component_reactivation_guard() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER warehouse_component_reactivation_guard BEFORE UPDATE OF is_active
  ON public.locations FOR EACH ROW EXECUTE FUNCTION public.warehouse_component_reactivation_guard();

CREATE FUNCTION public.warehouse_transfer_destination_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_active boolean;
BEGIN
  IF NEW.status IN ('staged','in_progress') THEN
    SELECT is_active INTO v_active FROM public.locations WHERE id=NEW.from_location_id FOR SHARE;
    IF NOT coalesce(v_active,false) THEN
      RAISE EXCEPTION 'An active transfer needs an active source location.' USING ERRCODE = '23514';
    END IF;
    SELECT is_active INTO v_active FROM public.locations WHERE id=NEW.to_location_id FOR SHARE;
    IF NOT coalesce(v_active,false) THEN
      RAISE EXCEPTION 'An active transfer needs an active destination location.' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION public.warehouse_transfer_destination_guard() OWNER TO warehouse_layout_writer;
REVOKE ALL ON FUNCTION public.warehouse_transfer_destination_guard() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER warehouse_transfer_destination_active_guard BEFORE INSERT OR UPDATE OF from_location_id,to_location_id,status
  ON public.transfer_requests FOR EACH ROW EXECUTE FUNCTION public.warehouse_transfer_destination_guard();

CREATE FUNCTION public.warehouse_wrr_destination_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_active boolean; v_status text;
BEGIN
  IF NEW.putaway_location_id IS NOT NULL THEN
    SELECT status::text INTO v_status FROM public.wrr_documents WHERE id=NEW.wrr_id;
    IF v_status IN ('staged_pending_arrival','receiving_in_progress') THEN
      SELECT is_active INTO v_active FROM public.locations WHERE id=NEW.putaway_location_id FOR SHARE;
      IF NOT coalesce(v_active,false) THEN
        RAISE EXCEPTION 'An open receiving line needs an active putaway location.' USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION public.warehouse_wrr_destination_guard() OWNER TO warehouse_layout_writer;
REVOKE ALL ON FUNCTION public.warehouse_wrr_destination_guard() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER warehouse_wrr_destination_active_guard BEFORE INSERT OR UPDATE OF putaway_location_id
  ON public.wrr_items FOR EACH ROW EXECUTE FUNCTION public.warehouse_wrr_destination_guard();

CREATE FUNCTION public.merge_selected_warehouse_levels(
  p_expected_version integer,
  p_cell_ids uuid[],
  p_max_cbm numeric,
  p_length_cm numeric DEFAULT NULL,
  p_width_cm numeric DEFAULT NULL,
  p_height_cm numeric DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_version integer;
  v_count integer;
  v_rack_count integer;
  v_location_count integer;
  v_components uuid[];
  v_rack_code text;
  v_group record;
  v_merged_id uuid;
  v_label text;
  v_created uuid[] := ARRAY[]::uuid[];
BEGIN
  IF auth.uid() IS NULL OR NOT rbac_internal.has_permission('locations','manage','global') THEN
    RAISE EXCEPTION 'You do not have permission to merge locations.' USING ERRCODE = '42501';
  END IF;
  IF p_cell_ids IS NULL OR cardinality(p_cell_ids) < 2 OR cardinality(p_cell_ids) > 100
     OR p_max_cbm IS NULL OR p_max_cbm <= 0 OR p_max_cbm >= 1000000
     OR (p_length_cm IS NOT NULL AND (p_length_cm <= 0 OR p_length_cm >= 1000000))
     OR (p_width_cm IS NOT NULL AND (p_width_cm <= 0 OR p_width_cm >= 1000000))
     OR (p_height_cm IS NOT NULL AND (p_height_cm <= 0 OR p_height_cm >= 1000000)) THEN
    RAISE EXCEPTION 'Select adjacent levels and provide a positive capacity.' USING ERRCODE = '22023';
  END IF;
  SELECT version INTO v_version FROM public.warehouse_layout WHERE singleton FOR UPDATE;
  IF v_version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'The warehouse layout changed. Review it before merging.' USING ERRCODE = '40001';
  END IF;
  PERFORM id FROM public.warehouse_map_cells WHERE id=ANY(p_cell_ids) ORDER BY id FOR UPDATE;
  SELECT count(*),count(DISTINCT c.rack_id),count(DISTINCT c.location_id),array_agg(c.location_id)
    INTO v_count,v_rack_count,v_location_count,v_components
  FROM public.warehouse_map_cells c
  JOIN public.warehouse_racks r ON r.id=c.rack_id AND r.is_active
  WHERE c.id=ANY(p_cell_ids) AND NOT c.is_disabled AND c.location_id IS NOT NULL;
  IF v_count <> cardinality(p_cell_ids) OR v_rack_count <> 1 OR v_location_count <> v_count THEN
    RAISE EXCEPTION 'Choose distinct, assigned cells from one active rack.' USING ERRCODE = '22023';
  END IF;
  SELECT r.code INTO v_rack_code FROM public.warehouse_map_cells c
  JOIN public.warehouse_racks r ON r.id=c.rack_id WHERE c.id=p_cell_ids[1];
  PERFORM id FROM public.locations WHERE id=ANY(v_components) ORDER BY id FOR UPDATE;
  IF (SELECT count(*) FROM public.locations WHERE id=ANY(v_components) AND is_active AND location_type='storage') <> v_count
     OR EXISTS (SELECT 1 FROM public.warehouse_location_merge_members WHERE component_location_id=ANY(v_components) AND ended_at IS NULL)
     OR EXISTS (SELECT 1 FROM public.warehouse_location_merge_members WHERE merged_location_id=ANY(v_components) AND ended_at IS NULL) THEN
    RAISE EXCEPTION 'One of these cells is inactive or already merged.' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.lot_location_balances WHERE location_id=ANY(v_components) AND (qty_remaining>0 OR qty_committed>0))
     OR EXISTS (SELECT 1 FROM public.inventory_units WHERE location_id=ANY(v_components) AND status<>'dispatched')
     OR EXISTS (SELECT 1 FROM public.pallets WHERE location_id=ANY(v_components) AND status='active')
     OR EXISTS (SELECT 1 FROM public.wrr_item_putaway_allocations WHERE location_id=ANY(v_components))
     OR EXISTS (SELECT 1 FROM public.receiving_pallet_scans WHERE location_id=ANY(v_components) AND status='staged')
     OR EXISTS (SELECT 1 FROM public.pick_list_items pli JOIN public.pick_lists pl ON pl.id=pli.pick_list_id
                  WHERE pli.location_id=ANY(v_components) AND pl.status<>'dispatched')
     OR EXISTS (SELECT 1 FROM public.transfer_requests
                  WHERE (from_location_id=ANY(v_components) OR to_location_id=ANY(v_components))
                    AND status IN ('staged','in_progress'))
     OR EXISTS (SELECT 1 FROM public.wrr_items wi JOIN public.wrr_documents wd ON wd.id=wi.wrr_id
                  WHERE wi.putaway_location_id=ANY(v_components)
                    AND wd.status IN ('staged_pending_arrival','receiving_in_progress')) THEN
    RAISE EXCEPTION 'Move or complete stock, pallets, picks and staged placements before merging.' USING ERRCODE = '23514';
  END IF;
  -- Validate every selected position before changing any rows.
  FOR v_group IN
    SELECT position_number, count(*) AS member_count, min(level_number) AS low_level,
           max(level_number) AS high_level, array_agg(id ORDER BY level_number) AS cell_ids
    FROM public.warehouse_map_cells WHERE id=ANY(p_cell_ids) GROUP BY position_number
  LOOP
    IF v_group.member_count < 2 OR v_group.high_level-v_group.low_level+1 <> v_group.member_count THEN
      RAISE EXCEPTION 'Select adjacent levels within each position.' USING ERRCODE = '22023';
    END IF;
  END LOOP;
  FOR v_group IN
    SELECT position_number, min(level_number) AS low_level, max(level_number) AS high_level,
           array_agg(id ORDER BY level_number) AS cell_ids
    FROM public.warehouse_map_cells WHERE id=ANY(p_cell_ids) GROUP BY position_number ORDER BY position_number
  LOOP
    v_label := v_rack_code || 'L' || v_group.low_level || '-' || v_group.high_level
      || '-P' || lpad(v_group.position_number::text,2,'0') || '-V' || (v_version+1);
    INSERT INTO public.locations
      (zone,rack,level,position,label,location_type,max_cbm_capacity,
       length_cm,width_cm,height_cm,is_active)
    VALUES
      ('storage',v_rack_code,v_group.low_level || '-' || v_group.high_level,
       v_group.position_number::text,v_label,'storage',p_max_cbm,
       p_length_cm,p_width_cm,p_height_cm,true)
    RETURNING id INTO v_merged_id;
    INSERT INTO public.warehouse_location_merge_members
      (component_location_id,merged_location_id,cell_id)
    SELECT c.location_id,v_merged_id,c.id FROM public.warehouse_map_cells c WHERE c.id=ANY(v_group.cell_ids);
    UPDATE public.warehouse_map_cells SET location_id=v_merged_id WHERE id=ANY(v_group.cell_ids);
    v_created := array_append(v_created,v_merged_id);
    INSERT INTO public.audit_log
      (actor_user_id,actor_role,action,entity_type,entity_id,before_data,after_data,correlation_id)
    VALUES
      (auth.uid(),'warehouse_layout_writer','warehouse_locations_merged','locations',v_merged_id,
       jsonb_build_object('componentLocationIds',v_components),
       jsonb_build_object('label',v_label,'maxCbmCapacity',p_max_cbm,'cellIds',v_group.cell_ids),
       gen_random_uuid()::text);
  END LOOP;
  UPDATE public.locations SET is_active=false WHERE id=ANY(v_components);
  UPDATE public.warehouse_layout SET version=version+1,updated_at=now() WHERE singleton;
  RETURN jsonb_build_object('version',v_version+1,'mergedLocationIds',v_created);
END $$;
ALTER FUNCTION public.merge_selected_warehouse_levels(integer,uuid[],numeric,numeric,numeric,numeric) OWNER TO warehouse_layout_writer;
REVOKE ALL ON FUNCTION public.merge_selected_warehouse_levels(integer,uuid[],numeric,numeric,numeric,numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.merge_selected_warehouse_levels(integer,uuid[],numeric,numeric,numeric,numeric) TO authenticated;

CREATE FUNCTION public.split_warehouse_location(p_expected_version integer,p_merged_location_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_version integer; v_count integer; v_components uuid[];
BEGIN
  IF auth.uid() IS NULL OR NOT rbac_internal.has_permission('locations','manage','global') THEN
    RAISE EXCEPTION 'You do not have permission to split locations.' USING ERRCODE = '42501';
  END IF;
  SELECT version INTO v_version FROM public.warehouse_layout WHERE singleton FOR UPDATE;
  IF v_version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'The warehouse layout changed. Review it before splitting.' USING ERRCODE = '40001';
  END IF;
  PERFORM id FROM public.locations WHERE id=p_merged_location_id AND is_active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Merged location is not active.' USING ERRCODE = '22023'; END IF;
  SELECT count(*),array_agg(component_location_id) INTO v_count,v_components
  FROM public.warehouse_location_merge_members WHERE merged_location_id=p_merged_location_id AND ended_at IS NULL;
  IF v_count < 2 THEN RAISE EXCEPTION 'Active merge was not found.' USING ERRCODE = '22023'; END IF;
  PERFORM id FROM public.locations WHERE id=ANY(v_components) ORDER BY id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.lot_location_balances WHERE location_id=p_merged_location_id AND (qty_remaining>0 OR qty_committed>0))
     OR EXISTS (SELECT 1 FROM public.inventory_units WHERE location_id=p_merged_location_id AND status<>'dispatched')
     OR EXISTS (SELECT 1 FROM public.pallets WHERE location_id=p_merged_location_id AND status='active')
     OR EXISTS (SELECT 1 FROM public.wrr_item_putaway_allocations WHERE location_id=p_merged_location_id)
     OR EXISTS (SELECT 1 FROM public.receiving_pallet_scans WHERE location_id=p_merged_location_id AND status='staged')
     OR EXISTS (SELECT 1 FROM public.pick_list_items pli JOIN public.pick_lists pl ON pl.id=pli.pick_list_id
                  WHERE pli.location_id=p_merged_location_id AND pl.status<>'dispatched')
     OR EXISTS (SELECT 1 FROM public.transfer_requests
                  WHERE (from_location_id=p_merged_location_id OR to_location_id=p_merged_location_id)
                    AND status IN ('staged','in_progress'))
     OR EXISTS (SELECT 1 FROM public.wrr_items wi JOIN public.wrr_documents wd ON wd.id=wi.wrr_id
                  WHERE wi.putaway_location_id=p_merged_location_id
                    AND wd.status IN ('staged_pending_arrival','receiving_in_progress')) THEN
    RAISE EXCEPTION 'Move or complete stock, pallets, picks and staged placements before splitting.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.warehouse_map_cells c SET location_id=m.component_location_id
  FROM public.warehouse_location_merge_members m
  WHERE m.cell_id=c.id AND m.merged_location_id=p_merged_location_id AND m.ended_at IS NULL;
  UPDATE public.warehouse_location_merge_members SET ended_at=now()
  WHERE merged_location_id=p_merged_location_id AND ended_at IS NULL;
  UPDATE public.locations SET is_active=false WHERE id=p_merged_location_id;
  UPDATE public.locations SET is_active=true WHERE id=ANY(v_components);
  UPDATE public.warehouse_layout SET version=version+1,updated_at=now() WHERE singleton;
  INSERT INTO public.audit_log
    (actor_user_id,actor_role,action,entity_type,entity_id,before_data,after_data,correlation_id)
  VALUES
    (auth.uid(),'warehouse_layout_writer','warehouse_location_split','locations',p_merged_location_id,
     jsonb_build_object('componentLocationIds',v_components),
     jsonb_build_object('mergedLocationActive',false),gen_random_uuid()::text);
  RETURN v_version+1;
END $$;
ALTER FUNCTION public.split_warehouse_location(integer,uuid) OWNER TO warehouse_layout_writer;
REVOKE ALL ON FUNCTION public.split_warehouse_location(integer,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.split_warehouse_location(integer,uuid) TO authenticated;
REVOKE CREATE ON SCHEMA public FROM warehouse_layout_writer;

COMMIT;

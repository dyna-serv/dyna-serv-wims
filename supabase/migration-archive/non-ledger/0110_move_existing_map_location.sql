-- Move a stable location link between cells without changing its inventory.
BEGIN;
GRANT CREATE ON SCHEMA public TO warehouse_layout_writer;
GRANT UPDATE ON public.warehouse_map_cells TO warehouse_layout_writer;

CREATE FUNCTION public.move_warehouse_location_on_map(
  p_expected_version integer, p_source_cell_id uuid, p_target_cell_id uuid
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_version integer;
  v_source public.warehouse_map_cells%ROWTYPE;
  v_target public.warehouse_map_cells%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT rbac_internal.has_permission('locations','manage','global') THEN
    RAISE EXCEPTION 'You do not have permission to edit the warehouse layout.' USING ERRCODE='42501';
  END IF;
  IF p_source_cell_id IS NULL OR p_target_cell_id IS NULL OR p_source_cell_id=p_target_cell_id THEN
    RAISE EXCEPTION 'Choose different source and destination cells.' USING ERRCODE='22023';
  END IF;
  SELECT version INTO v_version FROM public.warehouse_layout WHERE singleton FOR UPDATE;
  IF v_version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'The warehouse layout changed.' USING ERRCODE='40001';
  END IF;
  SELECT c.* INTO v_source FROM public.warehouse_map_cells c
  JOIN public.warehouse_racks r ON r.id=c.rack_id AND r.is_active
  WHERE c.id=p_source_cell_id FOR UPDATE OF c;
  SELECT c.* INTO v_target FROM public.warehouse_map_cells c
  JOIN public.warehouse_racks r ON r.id=c.rack_id AND r.is_active
  WHERE c.id=p_target_cell_id FOR UPDATE OF c;
  IF v_source.id IS NULL OR v_target.id IS NULL OR v_source.location_id IS NULL
     OR v_target.location_id IS NOT NULL OR v_target.is_disabled
     OR EXISTS (SELECT 1 FROM public.warehouse_location_merge_members
                WHERE cell_id=p_source_cell_id AND ended_at IS NULL) THEN
    RAISE EXCEPTION 'These cells cannot be used for a map move.' USING ERRCODE='22023';
  END IF;
  UPDATE public.warehouse_map_cells SET location_id=NULL WHERE id=p_source_cell_id;
  UPDATE public.warehouse_map_cells SET location_id=v_source.location_id WHERE id=p_target_cell_id;
  UPDATE public.warehouse_layout SET version=version+1,updated_at=now() WHERE singleton;
  INSERT INTO public.audit_log
    (actor_user_id,actor_role,action,entity_type,entity_id,before_data,after_data,correlation_id)
  VALUES (auth.uid(),'warehouse_layout_writer','warehouse_location_map_moved','warehouse_map_cells',p_target_cell_id,
    jsonb_build_object('cellId',p_source_cell_id,'locationId',v_source.location_id),
    jsonb_build_object('cellId',p_target_cell_id,'locationId',v_source.location_id),
    gen_random_uuid()::text);
  RETURN v_version+1;
END $$;
ALTER FUNCTION public.move_warehouse_location_on_map(integer,uuid,uuid) OWNER TO warehouse_layout_writer;
REVOKE ALL ON FUNCTION public.move_warehouse_location_on_map(integer,uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.move_warehouse_location_on_map(integer,uuid,uuid) TO authenticated;
REVOKE CREATE ON SCHEMA public FROM warehouse_layout_writer;
COMMIT;

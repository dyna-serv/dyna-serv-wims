-- Resize a rack grid while preserving every cell linked to a location.
BEGIN;
GRANT CREATE ON SCHEMA public TO warehouse_layout_writer;
GRANT SELECT,INSERT,DELETE ON public.warehouse_map_cells TO warehouse_layout_writer;
GRANT SELECT,UPDATE ON public.warehouse_racks TO warehouse_layout_writer;

CREATE FUNCTION public.resize_warehouse_rack_grid(
  p_expected_version integer,p_rack_id uuid,p_levels integer,p_positions integer
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_version integer; v_rack public.warehouse_racks%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT rbac_internal.has_permission('locations','manage','global') THEN
    RAISE EXCEPTION 'You do not have permission to edit this layout.' USING ERRCODE='42501';
  END IF;
  IF p_levels NOT BETWEEN 1 AND 30 OR p_positions NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Rack levels or positions are outside the supported range.' USING ERRCODE='22023';
  END IF;
  SELECT version INTO v_version FROM public.warehouse_layout WHERE singleton FOR UPDATE;
  IF v_version IS DISTINCT FROM p_expected_version THEN RAISE EXCEPTION 'Layout changed.' USING ERRCODE='40001'; END IF;
  SELECT * INTO v_rack FROM public.warehouse_racks WHERE id=p_rack_id AND is_active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Rack is not active.' USING ERRCODE='22023'; END IF;
  IF EXISTS (
    SELECT 1 FROM public.warehouse_map_cells c
    WHERE c.rack_id=p_rack_id AND (c.level_number>p_levels OR c.position_number>p_positions)
      AND (c.location_id IS NOT NULL OR EXISTS (
        SELECT 1 FROM public.warehouse_location_merge_members m WHERE m.cell_id=c.id
      ))
  ) THEN
    RAISE EXCEPTION 'Cells outside the new grid still have locations or active merges.' USING ERRCODE='23514';
  END IF;
  DELETE FROM public.warehouse_map_cells WHERE rack_id=p_rack_id
    AND (level_number>p_levels OR position_number>p_positions) AND location_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.warehouse_location_merge_members m WHERE m.cell_id=warehouse_map_cells.id);
  INSERT INTO public.warehouse_map_cells(rack_id,level_number,position_number)
    SELECT p_rack_id,l.n,p.n FROM generate_series(1,p_levels) l(n)
    CROSS JOIN generate_series(1,p_positions) p(n)
    ON CONFLICT(rack_id,level_number,position_number) DO NOTHING;
  UPDATE public.warehouse_racks SET level_count=p_levels,position_count=p_positions,updated_at=now() WHERE id=p_rack_id;
  UPDATE public.warehouse_layout SET version=version+1,updated_at=now() WHERE singleton;
  INSERT INTO public.audit_log(actor_user_id,actor_role,action,entity_type,entity_id,before_data,after_data,correlation_id)
  VALUES(auth.uid(),'warehouse_layout_writer','warehouse_rack_grid_resized','warehouse_racks',p_rack_id,
    to_jsonb(v_rack),(SELECT to_jsonb(r) FROM public.warehouse_racks r WHERE r.id=p_rack_id),gen_random_uuid()::text);
  RETURN v_version+1;
END $$;
ALTER FUNCTION public.resize_warehouse_rack_grid(integer,uuid,integer,integer) OWNER TO warehouse_layout_writer;
REVOKE ALL ON FUNCTION public.resize_warehouse_rack_grid(integer,uuid,integer,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.resize_warehouse_rack_grid(integer,uuid,integer,integer) TO authenticated;
REVOKE CREATE ON SCHEMA public FROM warehouse_layout_writer;
COMMIT;

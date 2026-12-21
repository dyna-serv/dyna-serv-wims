-- Save rack structure, footprint and location defaults as one versioned change.
BEGIN;

GRANT CREATE ON SCHEMA public TO warehouse_layout_writer;
GRANT SELECT, INSERT, DELETE ON public.warehouse_map_cells TO warehouse_layout_writer;
GRANT SELECT, UPDATE ON public.warehouse_racks TO warehouse_layout_writer;
GRANT SELECT ON public.warehouse_areas, public.warehouse_location_merge_members TO warehouse_layout_writer;
GRANT SELECT, UPDATE ON public.warehouse_layout TO warehouse_layout_writer;
GRANT INSERT ON public.audit_log TO warehouse_layout_writer;
GRANT EXECUTE ON FUNCTION auth.uid() TO warehouse_layout_writer;
GRANT EXECUTE ON FUNCTION rbac_internal.has_permission(text,text,public.scope_kind) TO warehouse_layout_writer;

CREATE FUNCTION public.save_warehouse_rack_configuration(
  p_expected_version integer,
  p_rack_id uuid,
  p_code text,
  p_name text,
  p_levels integer,
  p_positions integer,
  p_x numeric,
  p_y numeric,
  p_map_length numeric,
  p_map_height numeric,
  p_rotation integer,
  p_vertical_positions boolean,
  p_default_length_cm numeric,
  p_default_width_cm numeric,
  p_default_height_cm numeric,
  p_default_max_cbm numeric
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_version integer;
  v_rack public.warehouse_racks%ROWTYPE;
  v_rack_id uuid;
  v_code text := upper(btrim(p_code));
  v_name text := btrim(p_name);
  v_visual_width numeric;
  v_visual_height numeric;
  v_before jsonb;
  v_action text;
BEGIN
  IF auth.uid() IS NULL OR NOT rbac_internal.has_permission('locations','manage','global') THEN
    RAISE EXCEPTION 'You do not have permission to edit the warehouse layout.' USING ERRCODE='42501';
  END IF;
  IF v_code IS NULL OR v_code !~ '^[A-Z0-9]{1,12}$'
     OR v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 100
     OR p_levels IS NULL OR p_positions IS NULL
     OR p_levels NOT BETWEEN 1 AND 30 OR p_positions NOT BETWEEN 1 AND 100
     OR p_x IS NULL OR p_y IS NULL OR p_map_length IS NULL OR p_map_height IS NULL
     OR p_x < 0 OR p_y < 0 OR p_map_length <= 0 OR p_map_height <= 0
     OR p_x >= 1000000 OR p_y >= 1000000 OR p_map_length >= 1000000 OR p_map_height >= 1000000
     OR p_rotation IS NULL OR p_rotation NOT IN (0,90,180,270) OR p_vertical_positions IS NULL
     OR (p_default_length_cm IS NULL) <> (p_default_width_cm IS NULL)
     OR (p_default_width_cm IS NULL) <> (p_default_height_cm IS NULL)
     OR p_default_length_cm <= 0 OR p_default_width_cm <= 0 OR p_default_height_cm <= 0
     OR p_default_max_cbm <= 0 OR p_default_max_cbm >= 1000000 THEN
    RAISE EXCEPTION 'Rack details, grid counts, dimensions or capacity are invalid.' USING ERRCODE='22023';
  END IF;

  SELECT version INTO v_version FROM public.warehouse_layout WHERE singleton FOR UPDATE;
  IF v_version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'The warehouse layout changed. Review the latest version before saving.' USING ERRCODE='40001';
  END IF;

  v_visual_width := CASE WHEN p_rotation IN (90,270) THEN p_map_height ELSE p_map_length END;
  v_visual_height := CASE WHEN p_rotation IN (90,270) THEN p_map_length ELSE p_map_height END;
  IF EXISTS (
    SELECT 1 FROM public.warehouse_racks other
    WHERE other.is_active AND other.id IS DISTINCT FROM p_rack_id
      AND other.map_x + other.map_width/2 - (CASE WHEN other.rotation_degrees IN (90,270) THEN other.map_height ELSE other.map_width END)/2 < p_x + p_map_length/2 + v_visual_width/2
      AND p_x + p_map_length/2 - v_visual_width/2 < other.map_x + other.map_width/2 + (CASE WHEN other.rotation_degrees IN (90,270) THEN other.map_height ELSE other.map_width END)/2
      AND other.map_y + other.map_height/2 - (CASE WHEN other.rotation_degrees IN (90,270) THEN other.map_width ELSE other.map_height END)/2 < p_y + p_map_height/2 + v_visual_height/2
      AND p_y + p_map_height/2 - v_visual_height/2 < other.map_y + other.map_height/2 + (CASE WHEN other.rotation_degrees IN (90,270) THEN other.map_width ELSE other.map_height END)/2
  ) OR EXISTS (
    SELECT 1 FROM public.warehouse_areas a
    WHERE a.is_active
      AND a.map_x < p_x + p_map_length/2 + v_visual_width/2
      AND p_x + p_map_length/2 - v_visual_width/2 < a.map_x + a.map_width
      AND a.map_y < p_y + p_map_height/2 + v_visual_height/2
      AND p_y + p_map_height/2 - v_visual_height/2 < a.map_y + a.map_height
  ) THEN
    RAISE EXCEPTION 'This rack overlaps another rack or service area. Move it to clear space.' USING ERRCODE='23P01';
  END IF;

  IF p_rack_id IS NULL THEN
    INSERT INTO public.warehouse_racks
      (code,name,level_count,position_count,map_x,map_y,map_width,map_height,rotation_degrees,vertical_positions,
       default_length_cm,default_width_cm,default_height_cm,default_max_cbm)
    VALUES
      (v_code,v_name,p_levels,p_positions,p_x,p_y,p_map_length,p_map_height,p_rotation,p_vertical_positions,
       p_default_length_cm,p_default_width_cm,p_default_height_cm,p_default_max_cbm)
    RETURNING id INTO v_rack_id;
    INSERT INTO public.warehouse_map_cells(rack_id,level_number,position_number)
      SELECT v_rack_id,l.n,p.n FROM generate_series(1,p_levels) l(n)
      CROSS JOIN generate_series(1,p_positions) p(n);
    v_action := 'warehouse_rack_created';
  ELSE
    SELECT * INTO v_rack FROM public.warehouse_racks WHERE id=p_rack_id AND is_active FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Rack is no longer active. Refresh the layout.' USING ERRCODE='22023'; END IF;
    IF v_rack.code <> v_code THEN
      RAISE EXCEPTION 'A rack code cannot change after locations have been assigned.' USING ERRCODE='22023';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.warehouse_map_cells c
      WHERE c.rack_id=p_rack_id AND (c.level_number>p_levels OR c.position_number>p_positions)
        AND (c.location_id IS NOT NULL OR EXISTS (
          SELECT 1 FROM public.warehouse_location_merge_members m WHERE m.cell_id=c.id
        ))
    ) THEN
      RAISE EXCEPTION 'Cells outside the new grid still have locations or merge history. Move or split them first.' USING ERRCODE='23514';
    END IF;
    v_rack_id := p_rack_id;
    v_before := to_jsonb(v_rack);
    DELETE FROM public.warehouse_map_cells c WHERE c.rack_id=p_rack_id
      AND (c.level_number>p_levels OR c.position_number>p_positions)
      AND c.location_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.warehouse_location_merge_members m WHERE m.cell_id=c.id);
    INSERT INTO public.warehouse_map_cells(rack_id,level_number,position_number)
      SELECT p_rack_id,l.n,p.n FROM generate_series(1,p_levels) l(n)
      CROSS JOIN generate_series(1,p_positions) p(n)
      ON CONFLICT(rack_id,level_number,position_number) DO NOTHING;
    UPDATE public.warehouse_racks SET
      name=v_name,level_count=p_levels,position_count=p_positions,
      map_x=p_x,map_y=p_y,map_width=p_map_length,map_height=p_map_height,
      rotation_degrees=p_rotation,vertical_positions=p_vertical_positions,
      default_length_cm=p_default_length_cm,default_width_cm=p_default_width_cm,
      default_height_cm=p_default_height_cm,default_max_cbm=p_default_max_cbm,updated_at=now()
    WHERE id=p_rack_id;
    v_action := 'warehouse_rack_configuration_saved';
  END IF;

  UPDATE public.warehouse_layout SET version=version+1,updated_at=now() WHERE singleton;
  INSERT INTO public.audit_log(actor_user_id,actor_role,action,entity_type,entity_id,before_data,after_data,correlation_id)
  VALUES(auth.uid(),'warehouse_layout_writer',v_action,'warehouse_racks',v_rack_id,v_before,
    (SELECT to_jsonb(r) FROM public.warehouse_racks r WHERE r.id=v_rack_id),gen_random_uuid()::text);
  RETURN jsonb_build_object('rackId',v_rack_id,'version',v_version+1);
END;
$$;

ALTER FUNCTION public.save_warehouse_rack_configuration(integer,uuid,text,text,integer,integer,numeric,numeric,numeric,numeric,integer,boolean,numeric,numeric,numeric,numeric) OWNER TO warehouse_layout_writer;
REVOKE ALL ON FUNCTION public.save_warehouse_rack_configuration(integer,uuid,text,text,integer,integer,numeric,numeric,numeric,numeric,integer,boolean,numeric,numeric,numeric,numeric) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_warehouse_rack_configuration(integer,uuid,text,text,integer,integer,numeric,numeric,numeric,numeric,integer,boolean,numeric,numeric,numeric,numeric) TO authenticated;
REVOKE CREATE ON SCHEMA public FROM warehouse_layout_writer;

COMMIT;

-- Versioned rack edits. New rack cells start unassigned; assigning operational
-- locations requires the later guarded structural workflow.
BEGIN;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'warehouse_layout_writer') THEN
    CREATE ROLE warehouse_layout_writer NOLOGIN NOINHERIT BYPASSRLS;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') THEN
    GRANT warehouse_layout_writer TO postgres;
  END IF;
END $$;
GRANT USAGE ON SCHEMA public, auth, rbac_internal TO warehouse_layout_writer;
GRANT CREATE ON SCHEMA public TO warehouse_layout_writer;
GRANT EXECUTE ON FUNCTION auth.uid() TO warehouse_layout_writer;
GRANT EXECUTE ON FUNCTION rbac_internal.has_permission(text,text,public.scope_kind) TO warehouse_layout_writer;
GRANT SELECT, UPDATE ON public.warehouse_layout TO warehouse_layout_writer;
GRANT SELECT, INSERT, UPDATE ON public.warehouse_racks TO warehouse_layout_writer;
GRANT SELECT, INSERT ON public.warehouse_map_cells TO warehouse_layout_writer;
GRANT INSERT ON public.audit_log TO warehouse_layout_writer;

-- The direct write surface is closed: versioning and audit are mandatory.
REVOKE INSERT, UPDATE ON public.warehouse_racks, public.warehouse_map_cells FROM authenticated;
REVOKE UPDATE ON public.warehouse_layout FROM authenticated;

CREATE FUNCTION public.save_warehouse_rack(
  p_expected_version integer,
  p_rack_id uuid,
  p_code text,
  p_name text,
  p_levels integer,
  p_positions integer,
  p_x numeric,
  p_y numeric,
  p_width numeric,
  p_height numeric,
  p_rotation integer,
  p_vertical_positions boolean
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_version integer;
  v_rack public.warehouse_racks%ROWTYPE;
  v_rack_id uuid;
  v_code text := upper(btrim(p_code));
  v_name text := btrim(p_name);
  v_action text;
  v_visual_width numeric;
  v_visual_height numeric;
BEGIN
  IF auth.uid() IS NULL OR NOT rbac_internal.has_permission('locations','manage','global') THEN
    RAISE EXCEPTION 'You do not have permission to edit the warehouse layout.' USING ERRCODE = '42501';
  END IF;
  IF v_code IS NULL OR v_name IS NULL OR p_levels IS NULL OR p_positions IS NULL
     OR v_code !~ '^[A-Z0-9]{1,12}$' OR length(v_name) NOT BETWEEN 1 AND 100
     OR p_levels NOT BETWEEN 1 AND 30 OR p_positions NOT BETWEEN 1 AND 100
     OR p_x < 0 OR p_y < 0 OR p_width <= 0 OR p_height <= 0
     OR p_x >= 1000000 OR p_y >= 1000000 OR p_width >= 1000000 OR p_height >= 1000000
     OR p_x IS NULL OR p_y IS NULL OR p_width IS NULL OR p_height IS NULL
     OR p_rotation NOT IN (0,90,180,270) OR p_vertical_positions IS NULL THEN
    RAISE EXCEPTION 'Rack code, counts, or map dimensions are invalid.' USING ERRCODE = '22023';
  END IF;
  SELECT version INTO v_version FROM public.warehouse_layout WHERE singleton FOR UPDATE;
  IF v_version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'The warehouse layout changed. Review the latest version before saving.' USING ERRCODE = '40001';
  END IF;
  v_visual_width := CASE WHEN p_rotation IN (90,270) THEN p_height ELSE p_width END;
  v_visual_height := CASE WHEN p_rotation IN (90,270) THEN p_width ELSE p_height END;
  IF EXISTS (
    SELECT 1 FROM public.warehouse_racks other
    WHERE other.is_active AND other.id IS DISTINCT FROM p_rack_id
      AND other.map_x + other.map_width/2 - (CASE WHEN other.rotation_degrees IN (90,270) THEN other.map_height ELSE other.map_width END)/2 < p_x + p_width/2 + v_visual_width/2
      AND p_x + p_width/2 - v_visual_width/2 < other.map_x + other.map_width/2 + (CASE WHEN other.rotation_degrees IN (90,270) THEN other.map_height ELSE other.map_width END)/2
      AND other.map_y + other.map_height/2 - (CASE WHEN other.rotation_degrees IN (90,270) THEN other.map_width ELSE other.map_height END)/2 < p_y + p_height/2 + v_visual_height/2
      AND p_y + p_height/2 - v_visual_height/2 < other.map_y + other.map_height/2 + (CASE WHEN other.rotation_degrees IN (90,270) THEN other.map_width ELSE other.map_height END)/2
  ) THEN
    RAISE EXCEPTION 'The rack overlaps another rack on the map.' USING ERRCODE = '23P01';
  END IF;
  IF p_rack_id IS NULL THEN
    INSERT INTO public.warehouse_racks
      (code,name,level_count,position_count,map_x,map_y,map_width,map_height,rotation_degrees,vertical_positions)
    VALUES (v_code,v_name,p_levels,p_positions,p_x,p_y,p_width,p_height,p_rotation,p_vertical_positions)
    RETURNING id INTO v_rack_id;
    INSERT INTO public.warehouse_map_cells (rack_id,level_number,position_number)
    SELECT v_rack_id, levels.n, positions.n
    FROM generate_series(1,p_levels) levels(n)
    CROSS JOIN generate_series(1,p_positions) positions(n);
    v_action := 'warehouse_rack_created';
  ELSE
    SELECT * INTO v_rack FROM public.warehouse_racks WHERE id = p_rack_id AND is_active FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Rack was not found.' USING ERRCODE = 'P0002'; END IF;
    IF v_rack.code <> v_code OR v_rack.level_count <> p_levels OR v_rack.position_count <> p_positions
       OR v_rack.vertical_positions <> p_vertical_positions THEN
      RAISE EXCEPTION 'Changing an existing rack code or grid needs a structural review.' USING ERRCODE = '22023';
    END IF;
    v_rack_id := p_rack_id;
    UPDATE public.warehouse_racks SET
      name=v_name,map_x=p_x,map_y=p_y,map_width=p_width,map_height=p_height,
      rotation_degrees=p_rotation,updated_at=now()
    WHERE id=v_rack_id;
    v_action := 'warehouse_rack_updated';
  END IF;
  UPDATE public.warehouse_layout SET version=version+1,updated_at=now() WHERE singleton;
  INSERT INTO public.audit_log
    (actor_user_id,actor_role,action,entity_type,entity_id,before_data,after_data,correlation_id)
  VALUES
    (auth.uid(),'warehouse_layout_writer',v_action,'warehouse_racks',v_rack_id,
     CASE WHEN p_rack_id IS NULL THEN NULL ELSE to_jsonb(v_rack) END,
     (SELECT to_jsonb(r) FROM public.warehouse_racks r WHERE r.id=v_rack_id),
     gen_random_uuid()::text);
  RETURN jsonb_build_object('rackId',v_rack_id,'version',v_version+1);
END $$;

ALTER FUNCTION public.save_warehouse_rack(integer,uuid,text,text,integer,integer,numeric,numeric,numeric,numeric,integer,boolean) OWNER TO warehouse_layout_writer;
REVOKE ALL ON FUNCTION public.save_warehouse_rack(integer,uuid,text,text,integer,integer,numeric,numeric,numeric,numeric,integer,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_warehouse_rack(integer,uuid,text,text,integer,integer,numeric,numeric,numeric,numeric,integer,boolean) TO authenticated;
REVOKE CREATE ON SCHEMA public FROM warehouse_layout_writer;

COMMIT;

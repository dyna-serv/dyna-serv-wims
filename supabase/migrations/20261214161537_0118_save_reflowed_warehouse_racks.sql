-- Save a complete reflowed rack arrangement as one versioned layout change.
BEGIN;

GRANT CREATE ON SCHEMA public TO warehouse_layout_writer;
GRANT USAGE ON SCHEMA public, auth, rbac_internal TO warehouse_layout_writer;
GRANT SELECT, UPDATE ON public.warehouse_layout, public.warehouse_racks TO warehouse_layout_writer;
GRANT INSERT ON public.audit_log TO warehouse_layout_writer;
GRANT EXECUTE ON FUNCTION auth.uid() TO warehouse_layout_writer;
GRANT EXECUTE ON FUNCTION rbac_internal.has_permission(text,text,public.scope_kind) TO warehouse_layout_writer;

CREATE FUNCTION public.save_warehouse_rack_positions(
  p_expected_version integer,
  p_positions jsonb
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_version integer;
  v_rack public.warehouse_racks%ROWTYPE;
  v_updated public.warehouse_racks%ROWTYPE;
  v_x numeric;
  v_y numeric;
  v_before jsonb;
  v_after jsonb;
  v_position_count integer;
BEGIN
  IF auth.uid() IS NULL OR NOT rbac_internal.has_permission('locations','manage','global') THEN
    RAISE EXCEPTION 'You do not have permission to edit the warehouse layout.' USING ERRCODE='42501';
  END IF;
  IF jsonb_typeof(p_positions) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Rack positions are invalid.' USING ERRCODE='22023';
  END IF;

  SELECT version INTO v_version FROM public.warehouse_layout WHERE singleton FOR UPDATE;
  IF v_version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'The warehouse layout changed. Review the latest version before saving.' USING ERRCODE='40001';
  END IF;

  SELECT count(*) INTO v_position_count FROM jsonb_to_recordset(p_positions) AS p(id uuid,x numeric,y numeric);
  IF v_position_count <> (SELECT count(*) FROM public.warehouse_racks WHERE is_active)
     OR EXISTS (
       SELECT 1 FROM jsonb_to_recordset(p_positions) AS p(id uuid,x numeric,y numeric)
       WHERE p.id IS NULL OR p.x IS NULL OR p.y IS NULL OR p.x < 0 OR p.y < 0 OR p.x >= 1000000 OR p.y >= 1000000
     )
     OR EXISTS (
       SELECT p.id FROM jsonb_to_recordset(p_positions) AS p(id uuid,x numeric,y numeric)
       GROUP BY p.id HAVING count(*) > 1
     )
     OR EXISTS (
       SELECT 1 FROM jsonb_to_recordset(p_positions) AS p(id uuid,x numeric,y numeric)
       WHERE NOT EXISTS (SELECT 1 FROM public.warehouse_racks r WHERE r.id=p.id AND r.is_active)
     ) THEN
    RAISE EXCEPTION 'The rack arrangement does not match the active layout.' USING ERRCODE='22023';
  END IF;

  IF EXISTS (
    WITH proposed AS (
      SELECT r.id,
        p.x + r.map_width/2 - (CASE WHEN r.rotation_degrees IN (90,270) THEN r.map_height ELSE r.map_width END)/2 AS left_edge,
        p.x + r.map_width/2 + (CASE WHEN r.rotation_degrees IN (90,270) THEN r.map_height ELSE r.map_width END)/2 AS right_edge,
        p.y + r.map_height/2 - (CASE WHEN r.rotation_degrees IN (90,270) THEN r.map_width ELSE r.map_height END)/2 AS top_edge,
        p.y + r.map_height/2 + (CASE WHEN r.rotation_degrees IN (90,270) THEN r.map_width ELSE r.map_height END)/2 AS bottom_edge
      FROM public.warehouse_racks r
      JOIN jsonb_to_recordset(p_positions) AS p(id uuid,x numeric,y numeric) ON p.id=r.id
      WHERE r.is_active
    )
    SELECT 1 FROM proposed a JOIN proposed b ON a.id < b.id
    WHERE a.left_edge < b.right_edge AND b.left_edge < a.right_edge
      AND a.top_edge < b.bottom_edge AND b.top_edge < a.bottom_edge
  ) OR EXISTS (
    WITH proposed AS (
      SELECT r.id,
        p.x + r.map_width/2 - (CASE WHEN r.rotation_degrees IN (90,270) THEN r.map_height ELSE r.map_width END)/2 AS left_edge,
        p.x + r.map_width/2 + (CASE WHEN r.rotation_degrees IN (90,270) THEN r.map_height ELSE r.map_width END)/2 AS right_edge,
        p.y + r.map_height/2 - (CASE WHEN r.rotation_degrees IN (90,270) THEN r.map_width ELSE r.map_height END)/2 AS top_edge,
        p.y + r.map_height/2 + (CASE WHEN r.rotation_degrees IN (90,270) THEN r.map_width ELSE r.map_height END)/2 AS bottom_edge
      FROM public.warehouse_racks r
      JOIN jsonb_to_recordset(p_positions) AS p(id uuid,x numeric,y numeric) ON p.id=r.id
      WHERE r.is_active
    )
    SELECT 1 FROM proposed r JOIN public.warehouse_areas a ON a.is_active
    WHERE r.left_edge < a.map_x+a.map_width AND a.map_x < r.right_edge
      AND r.top_edge < a.map_y+a.map_height AND a.map_y < r.bottom_edge
  ) THEN
    RAISE EXCEPTION 'Racks cannot overlap other racks or mapped areas.' USING ERRCODE='23P01';
  END IF;

  FOR v_rack IN SELECT r.* FROM public.warehouse_racks r WHERE r.is_active ORDER BY r.id FOR UPDATE LOOP
    SELECT p.x,p.y INTO v_x,v_y
    FROM jsonb_to_recordset(p_positions) AS p(id uuid,x numeric,y numeric)
    WHERE p.id=v_rack.id;
    IF v_rack.map_x IS DISTINCT FROM v_x OR v_rack.map_y IS DISTINCT FROM v_y THEN
      v_before := to_jsonb(v_rack);
      UPDATE public.warehouse_racks SET map_x=v_x,map_y=v_y,updated_at=now()
      WHERE id=v_rack.id RETURNING * INTO v_updated;
      v_after := to_jsonb(v_updated);
      INSERT INTO public.audit_log(actor_user_id,actor_role,action,entity_type,entity_id,before_data,after_data,correlation_id)
      VALUES(auth.uid(),'warehouse_layout_writer','warehouse_rack_repositioned','warehouse_racks',v_rack.id,
        v_before,v_after,gen_random_uuid()::text);
    END IF;
  END LOOP;

  UPDATE public.warehouse_layout SET version=version+1,updated_at=now() WHERE singleton;
  RETURN v_version+1;
END;
$$;

ALTER FUNCTION public.save_warehouse_rack_positions(integer,jsonb) OWNER TO warehouse_layout_writer;
REVOKE ALL ON FUNCTION public.save_warehouse_rack_positions(integer,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_warehouse_rack_positions(integer,jsonb) TO authenticated;
REVOKE CREATE ON SCHEMA public FROM warehouse_layout_writer;

COMMIT;

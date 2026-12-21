BEGIN;
CREATE TABLE public.warehouse_areas(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar(20) NOT NULL UNIQUE,
 name varchar(100) NOT NULL, area_type varchar(30) NOT NULL CHECK(area_type IN ('floor','receiving','inspection','hold','staging','temporary','other')),
 map_x numeric NOT NULL CHECK(map_x>=0),map_y numeric NOT NULL CHECK(map_y>=0),map_width numeric NOT NULL CHECK(map_width>0),map_height numeric NOT NULL CHECK(map_height>0),
 location_id uuid REFERENCES public.locations(id) ON DELETE RESTRICT,
 is_active boolean NOT NULL DEFAULT true,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX warehouse_areas_code_lower_unique ON public.warehouse_areas(lower(code));
ALTER TABLE public.warehouse_areas ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.warehouse_areas TO authenticated;
CREATE POLICY warehouse_areas_read ON public.warehouse_areas FOR SELECT TO authenticated USING(rbac_internal.has_permission('locations','read','global'));
GRANT CREATE ON SCHEMA public TO warehouse_layout_writer;
GRANT SELECT,INSERT,UPDATE ON public.warehouse_areas TO warehouse_layout_writer;
GRANT SELECT,UPDATE ON public.warehouse_areas TO warehouse_layout_writer;
GRANT SELECT,UPDATE ON public.warehouse_layout TO warehouse_layout_writer;
GRANT SELECT ON public.locations TO warehouse_layout_writer;
GRANT INSERT ON public.audit_log TO warehouse_layout_writer;

CREATE FUNCTION public.save_warehouse_area(p_expected_version integer,p_id uuid,p_code text,p_name text,p_type text,p_x numeric,p_y numeric,p_width numeric,p_height numeric,p_location_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_version integer; v_area public.warehouse_areas%ROWTYPE; v_new_id uuid; v_code text:=upper(btrim(p_code)); v_name text:=btrim(p_name);
BEGIN
 IF auth.uid() IS NULL OR NOT rbac_internal.has_permission('locations','manage','global') THEN RAISE EXCEPTION 'Permission denied.' USING ERRCODE='42501'; END IF;
 IF v_code IS NULL OR v_code !~ '^[A-Z0-9_-]{1,20}$' OR v_name IS NULL OR length(v_name) NOT BETWEEN 1 AND 100 OR p_type IS NULL OR p_type NOT IN ('floor','receiving','inspection','hold','staging','temporary','other') OR p_x IS NULL OR p_y IS NULL OR p_width IS NULL OR p_height IS NULL OR p_x<0 OR p_y<0 OR p_width<=0 OR p_height<=0 THEN RAISE EXCEPTION 'Invalid area configuration.' USING ERRCODE='22023'; END IF;
 SELECT version INTO v_version FROM public.warehouse_layout WHERE singleton FOR UPDATE;
 IF v_version IS DISTINCT FROM p_expected_version THEN RAISE EXCEPTION 'Layout changed.' USING ERRCODE='40001'; END IF;
 IF p_location_id IS NOT NULL AND (NOT EXISTS(SELECT 1 FROM public.locations WHERE id=p_location_id AND is_active) OR EXISTS(SELECT 1 FROM public.warehouse_map_cells WHERE location_id=p_location_id) OR EXISTS(SELECT 1 FROM public.warehouse_areas WHERE location_id=p_location_id AND id IS DISTINCT FROM p_id)) THEN RAISE EXCEPTION 'Location is unavailable or already placed.' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM public.warehouse_areas a WHERE a.is_active AND a.id IS DISTINCT FROM p_id
   AND a.map_x<p_x+p_width AND p_x<a.map_x+a.map_width AND a.map_y<p_y+p_height AND p_y<a.map_y+a.map_height) THEN
   RAISE EXCEPTION 'Area overlaps another mapped area.' USING ERRCODE='23P01';
 END IF;
 IF EXISTS(
   SELECT 1 FROM public.warehouse_racks r WHERE r.is_active
    AND r.map_x+r.map_width/2-(CASE WHEN r.rotation_degrees IN (90,270) THEN r.map_height ELSE r.map_width END)/2 < p_x+p_width
    AND p_x < r.map_x+r.map_width/2+(CASE WHEN r.rotation_degrees IN (90,270) THEN r.map_height ELSE r.map_width END)/2
    AND r.map_y+r.map_height/2-(CASE WHEN r.rotation_degrees IN (90,270) THEN r.map_width ELSE r.map_height END)/2 < p_y+p_height
    AND p_y < r.map_y+r.map_height/2+(CASE WHEN r.rotation_degrees IN (90,270) THEN r.map_width ELSE r.map_height END)/2
 ) THEN RAISE EXCEPTION 'Area overlaps a rack.' USING ERRCODE='23P01'; END IF;
 IF p_id IS NULL THEN
  INSERT INTO public.warehouse_areas(code,name,area_type,map_x,map_y,map_width,map_height,location_id) VALUES(v_code,v_name,p_type,p_x,p_y,p_width,p_height,p_location_id) RETURNING id INTO v_new_id;
 ELSE
  SELECT * INTO v_area FROM public.warehouse_areas WHERE id=p_id AND is_active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Area inactive.' USING ERRCODE='22023'; END IF;
  v_new_id:=p_id;
  UPDATE public.warehouse_areas SET code=v_code,name=v_name,area_type=p_type,map_x=p_x,map_y=p_y,map_width=p_width,map_height=p_height,location_id=p_location_id,updated_at=now() WHERE id=p_id;
 END IF;
 UPDATE public.warehouse_layout SET version=version+1,updated_at=now() WHERE singleton;
 INSERT INTO public.audit_log(actor_user_id,actor_role,action,entity_type,entity_id,before_data,after_data,correlation_id)
 VALUES(auth.uid(),'warehouse_layout_writer',CASE WHEN p_id IS NULL THEN 'warehouse_area_created' ELSE 'warehouse_area_updated' END,'warehouse_areas',v_new_id,CASE WHEN p_id IS NULL THEN NULL ELSE to_jsonb(v_area) END,(SELECT to_jsonb(a) FROM public.warehouse_areas a WHERE id=v_new_id),gen_random_uuid()::text);
 RETURN jsonb_build_object('areaId',v_new_id,'version',v_version+1);
END $$;
ALTER FUNCTION public.save_warehouse_area(integer,uuid,text,text,text,numeric,numeric,numeric,numeric,uuid) OWNER TO warehouse_layout_writer;
REVOKE ALL ON FUNCTION public.save_warehouse_area(integer,uuid,text,text,text,numeric,numeric,numeric,numeric,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_warehouse_area(integer,uuid,text,text,text,numeric,numeric,numeric,numeric,uuid) TO authenticated;
CREATE FUNCTION public.archive_warehouse_area(p_expected_version integer,p_id uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_version integer; v_area public.warehouse_areas%ROWTYPE;
BEGIN
 IF auth.uid() IS NULL OR NOT rbac_internal.has_permission('locations','manage','global') THEN RAISE EXCEPTION 'Permission denied.' USING ERRCODE='42501'; END IF;
 SELECT version INTO v_version FROM public.warehouse_layout WHERE singleton FOR UPDATE;
 IF v_version IS DISTINCT FROM p_expected_version THEN RAISE EXCEPTION 'Layout changed.' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_area FROM public.warehouse_areas WHERE id=p_id AND is_active FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Area is inactive.' USING ERRCODE='22023'; END IF;
 IF v_area.location_id IS NOT NULL THEN RAISE EXCEPTION 'Unlink the location before archiving this area.' USING ERRCODE='23514'; END IF;
 UPDATE public.warehouse_areas SET is_active=false,updated_at=now() WHERE id=p_id;
 UPDATE public.warehouse_layout SET version=version+1,updated_at=now() WHERE singleton;
 INSERT INTO public.audit_log(actor_user_id,actor_role,action,entity_type,entity_id,before_data,after_data,correlation_id)
 VALUES(auth.uid(),'warehouse_layout_writer','warehouse_area_archived','warehouse_areas',p_id,to_jsonb(v_area),(SELECT to_jsonb(a) FROM public.warehouse_areas a WHERE id=p_id),gen_random_uuid()::text);
 RETURN v_version+1;
END $$;
ALTER FUNCTION public.archive_warehouse_area(integer,uuid) OWNER TO warehouse_layout_writer;
REVOKE ALL ON FUNCTION public.archive_warehouse_area(integer,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.archive_warehouse_area(integer,uuid) TO authenticated;
REVOKE CREATE ON SCHEMA public FROM warehouse_layout_writer;
COMMIT;

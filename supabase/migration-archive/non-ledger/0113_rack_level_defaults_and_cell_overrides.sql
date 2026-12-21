BEGIN;
CREATE TABLE IF NOT EXISTS public.warehouse_rack_level_defaults (
  rack_id uuid NOT NULL REFERENCES public.warehouse_racks(id) ON DELETE RESTRICT,
  level_number integer NOT NULL CHECK(level_number>0),
  length_cm numeric CHECK(length_cm>0),
  width_cm numeric CHECK(width_cm>0),
  height_cm numeric CHECK(height_cm>0),
  max_cbm numeric(10,4) CHECK(max_cbm>0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(rack_id,level_number),
  CHECK ((length_cm IS NULL AND width_cm IS NULL AND height_cm IS NULL) OR
         (length_cm IS NOT NULL AND width_cm IS NOT NULL AND height_cm IS NOT NULL))
);
ALTER TABLE public.warehouse_rack_level_defaults ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.warehouse_rack_level_defaults TO authenticated;
CREATE POLICY warehouse_level_defaults_read ON public.warehouse_rack_level_defaults FOR SELECT TO authenticated
  USING(rbac_internal.has_permission('locations','read','global'));
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='warehouse_layout_writer') THEN
    CREATE ROLE warehouse_layout_writer NOLOGIN NOINHERIT BYPASSRLS;
  END IF;
END $$;
GRANT USAGE ON SCHEMA public TO warehouse_layout_writer;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.warehouse_rack_level_defaults TO warehouse_layout_writer;
GRANT SELECT,UPDATE ON public.warehouse_layout TO warehouse_layout_writer;
GRANT SELECT ON public.warehouse_racks,public.warehouse_map_cells TO warehouse_layout_writer;
GRANT SELECT,INSERT ON public.locations TO warehouse_layout_writer;
GRANT UPDATE ON public.warehouse_map_cells TO warehouse_layout_writer;
GRANT INSERT ON public.audit_log TO warehouse_layout_writer;
GRANT CREATE ON SCHEMA public TO warehouse_layout_writer;
GRANT EXECUTE ON FUNCTION auth.uid() TO warehouse_layout_writer;
GRANT EXECUTE ON FUNCTION rbac_internal.has_permission(text,text,public.scope_kind) TO warehouse_layout_writer;

CREATE FUNCTION public.configure_warehouse_rack_level_defaults(
  p_expected_version integer,p_rack_id uuid,p_level integer,p_length_cm numeric,
  p_width_cm numeric,p_height_cm numeric,p_max_cbm numeric,p_restore boolean DEFAULT false
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_version integer; v_rack public.warehouse_racks%ROWTYPE; v_before jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT rbac_internal.has_permission('locations','manage','global') THEN
    RAISE EXCEPTION 'You do not have permission to edit this layout.' USING ERRCODE='42501';
  END IF;
  IF p_restore IS NULL OR (NOT p_restore AND
    (((p_length_cm IS NULL)::integer+(p_width_cm IS NULL)::integer+(p_height_cm IS NULL)::integer) NOT IN (0,3)
      OR (p_length_cm IS NULL AND p_max_cbm IS NULL)
      OR p_length_cm<=0 OR p_width_cm<=0 OR p_height_cm<=0 OR p_max_cbm<=0)) THEN
    RAISE EXCEPTION 'Enter three positive dimensions or a positive maximum CBM.' USING ERRCODE='22023';
  END IF;
  SELECT version INTO v_version FROM public.warehouse_layout WHERE singleton FOR UPDATE;
  IF v_version IS DISTINCT FROM p_expected_version THEN RAISE EXCEPTION 'Layout changed.' USING ERRCODE='40001'; END IF;
  SELECT * INTO v_rack FROM public.warehouse_racks WHERE id=p_rack_id AND is_active FOR UPDATE;
  IF NOT FOUND OR p_level NOT BETWEEN 1 AND v_rack.level_count THEN RAISE EXCEPTION 'Rack level is not active.' USING ERRCODE='22023'; END IF;
  SELECT to_jsonb(d) INTO v_before FROM public.warehouse_rack_level_defaults d WHERE rack_id=p_rack_id AND level_number=p_level;
  IF p_restore THEN
    DELETE FROM public.warehouse_rack_level_defaults WHERE rack_id=p_rack_id AND level_number=p_level;
  ELSE
    INSERT INTO public.warehouse_rack_level_defaults(rack_id,level_number,length_cm,width_cm,height_cm,max_cbm)
    VALUES(p_rack_id,p_level,p_length_cm,p_width_cm,p_height_cm,p_max_cbm)
    ON CONFLICT(rack_id,level_number) DO UPDATE SET length_cm=excluded.length_cm,width_cm=excluded.width_cm,
      height_cm=excluded.height_cm,max_cbm=excluded.max_cbm,updated_at=now();
  END IF;
  UPDATE public.warehouse_layout SET version=version+1,updated_at=now() WHERE singleton;
  INSERT INTO public.audit_log(actor_user_id,actor_role,action,entity_type,entity_id,before_data,after_data,correlation_id)
  VALUES(auth.uid(),'warehouse_layout_writer','warehouse_rack_level_defaults_configured','warehouse_racks',p_rack_id,
    v_before,(SELECT to_jsonb(d) FROM public.warehouse_rack_level_defaults d WHERE rack_id=p_rack_id AND level_number=p_level),gen_random_uuid()::text);
  RETURN v_version+1;
END $$;
ALTER FUNCTION public.configure_warehouse_rack_level_defaults(integer,uuid,integer,numeric,numeric,numeric,numeric,boolean) OWNER TO warehouse_layout_writer;
REVOKE ALL ON FUNCTION public.configure_warehouse_rack_level_defaults(integer,uuid,integer,numeric,numeric,numeric,numeric,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.configure_warehouse_rack_level_defaults(integer,uuid,integer,numeric,numeric,numeric,numeric,boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.create_warehouse_rack_location(
  p_expected_version integer,p_cell_id uuid,p_max_cbm numeric DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_version integer; v_cell public.warehouse_map_cells%ROWTYPE; v_rack public.warehouse_racks%ROWTYPE;
  v_level public.warehouse_rack_level_defaults%ROWTYPE; v_label text; v_location_id uuid; v_capacity numeric;
  v_length numeric; v_width numeric; v_height numeric;
BEGIN
  IF auth.uid() IS NULL OR NOT rbac_internal.has_permission('locations','manage','global') THEN
    RAISE EXCEPTION 'You do not have permission to edit the warehouse layout.' USING ERRCODE='42501';
  END IF;
  IF p_max_cbm IS NOT NULL AND (p_max_cbm<=0 OR p_max_cbm>=1000000) THEN RAISE EXCEPTION 'Invalid capacity.' USING ERRCODE='22023'; END IF;
  SELECT version INTO v_version FROM public.warehouse_layout WHERE singleton FOR UPDATE;
  IF v_version IS DISTINCT FROM p_expected_version THEN RAISE EXCEPTION 'Layout changed.' USING ERRCODE='40001'; END IF;
  SELECT c.* INTO v_cell FROM public.warehouse_map_cells c JOIN public.warehouse_racks r ON r.id=c.rack_id AND r.is_active
    WHERE c.id=p_cell_id FOR UPDATE OF c;
  IF NOT FOUND OR v_cell.location_id IS NOT NULL OR v_cell.is_disabled THEN RAISE EXCEPTION 'Choose an enabled empty cell.' USING ERRCODE='22023'; END IF;
  SELECT * INTO v_rack FROM public.warehouse_racks WHERE id=v_cell.rack_id;
  SELECT * INTO v_level FROM public.warehouse_rack_level_defaults WHERE rack_id=v_rack.id AND level_number=v_cell.level_number;
  v_capacity := coalesce(p_max_cbm,v_cell.max_cbm_override,v_level.max_cbm,v_rack.default_max_cbm);
  IF v_capacity IS NULL OR v_capacity<=0 THEN RAISE EXCEPTION 'Set a rack or level default, cell override, or enter a capacity.' USING ERRCODE='22023'; END IF;
  v_length := coalesce(v_cell.length_cm,v_level.length_cm,v_rack.default_length_cm);
  v_width := coalesce(v_cell.width_cm,v_level.width_cm,v_rack.default_width_cm);
  v_height := coalesce(v_cell.height_cm,v_level.height_cm,v_rack.default_height_cm);
  v_label := v_rack.code || v_cell.level_number::text || '-' || lpad(v_cell.position_number::text,2,'0');
  IF EXISTS(SELECT 1 FROM public.locations WHERE lower(label)=lower(v_label)) THEN RAISE EXCEPTION 'Location label already exists.' USING ERRCODE='23505'; END IF;
  INSERT INTO public.locations(zone,rack,level,position,label,location_type,max_cbm_capacity,length_cm,width_cm,height_cm,is_active)
  VALUES(v_rack.code,v_rack.code,v_cell.level_number::text,v_cell.position_number::text,v_label,'storage',v_capacity,v_length,v_width,v_height,true)
  RETURNING id INTO v_location_id;
  UPDATE public.warehouse_map_cells SET location_id=v_location_id WHERE id=p_cell_id;
  UPDATE public.warehouse_layout SET version=version+1,updated_at=now() WHERE singleton;
  INSERT INTO public.audit_log(actor_user_id,actor_role,action,entity_type,entity_id,before_data,after_data,correlation_id)
  VALUES(auth.uid(),'warehouse_layout_writer','warehouse_location_created','locations',v_location_id,NULL,
    (SELECT to_jsonb(l) FROM public.locations l WHERE id=v_location_id),gen_random_uuid()::text);
  RETURN jsonb_build_object('version',v_version+1,'locationId',v_location_id,'label',v_label,'maxCbm',v_capacity);
END $$;
ALTER FUNCTION public.create_warehouse_rack_location(integer,uuid,numeric) OWNER TO warehouse_layout_writer;
REVOKE ALL ON FUNCTION public.create_warehouse_rack_location(integer,uuid,numeric) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_warehouse_rack_location(integer,uuid,numeric) TO authenticated;
REVOKE CREATE ON SCHEMA public FROM warehouse_layout_writer;
COMMIT;

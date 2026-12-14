BEGIN;
GRANT CREATE ON SCHEMA public TO warehouse_layout_writer;
GRANT SELECT,INSERT,UPDATE ON public.warehouse_location_capacity_settings TO warehouse_layout_writer;
GRANT SELECT ON public.warehouse_map_cells,public.warehouse_racks,public.warehouse_rack_level_defaults TO warehouse_layout_writer;
GRANT SELECT,UPDATE ON public.warehouse_layout TO warehouse_layout_writer;
GRANT SELECT,UPDATE ON public.locations TO warehouse_layout_writer;
GRANT INSERT ON public.audit_log TO warehouse_layout_writer;
CREATE FUNCTION public.restore_warehouse_location_layout_defaults(p_expected_version integer,p_location_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_version integer; v_location public.locations%ROWTYPE; v_cell public.warehouse_map_cells%ROWTYPE;
 v_rack public.warehouse_racks%ROWTYPE; v_level public.warehouse_rack_level_defaults%ROWTYPE;
 v_length numeric;v_width numeric;v_height numeric;v_max numeric;v_manual numeric;v_effective numeric;
BEGIN
 IF auth.uid() IS NULL OR NOT rbac_internal.has_permission('locations','manage','global') THEN RAISE EXCEPTION 'Permission denied.' USING ERRCODE='42501'; END IF;
 SELECT version INTO v_version FROM public.warehouse_layout WHERE singleton FOR UPDATE;
 IF v_version IS DISTINCT FROM p_expected_version THEN RAISE EXCEPTION 'Layout changed.' USING ERRCODE='40001'; END IF;
 SELECT * INTO v_location FROM public.locations WHERE id=p_location_id AND is_active AND location_type='storage' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Location is not active storage.' USING ERRCODE='22023'; END IF;
 SELECT * INTO v_cell FROM public.warehouse_map_cells WHERE location_id=p_location_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Location is not linked to a rack cell.' USING ERRCODE='22023'; END IF;
 SELECT * INTO v_rack FROM public.warehouse_racks WHERE id=v_cell.rack_id AND is_active;
 SELECT * INTO v_level FROM public.warehouse_rack_level_defaults WHERE rack_id=v_cell.rack_id AND level_number=v_cell.level_number;
 v_length:=coalesce(v_cell.length_cm,v_level.length_cm,v_rack.default_length_cm,v_location.length_cm);
 v_width:=coalesce(v_cell.width_cm,v_level.width_cm,v_rack.default_width_cm,v_location.width_cm);
 v_height:=coalesce(v_cell.height_cm,v_level.height_cm,v_rack.default_height_cm,v_location.height_cm);
 v_max:=coalesce(v_cell.max_cbm_override,v_level.max_cbm,v_rack.default_max_cbm);
 v_manual:=v_max;
 v_effective:=coalesce(v_manual,round(v_length*v_width*v_height/1000000,4));
 IF v_effective IS NULL OR v_effective<=0 THEN RAISE EXCEPTION 'No usable rack defaults are configured.' USING ERRCODE='22023'; END IF;
 INSERT INTO public.warehouse_location_capacity_settings(location_id,baseline_max_cbm,baseline_length_cm,baseline_width_cm,baseline_height_cm)
 VALUES(p_location_id,v_location.max_cbm_capacity,v_location.length_cm,v_location.width_cm,v_location.height_cm) ON CONFLICT(location_id) DO NOTHING;
 UPDATE public.warehouse_location_capacity_settings SET configured_length_cm=v_length,configured_width_cm=v_width,
  configured_height_cm=v_height,manual_max_cbm=v_manual,updated_at=now() WHERE location_id=p_location_id;
 UPDATE public.locations SET length_cm=v_length,width_cm=v_width,height_cm=v_height,max_cbm_capacity=v_effective WHERE id=p_location_id;
 UPDATE public.warehouse_layout SET version=version+1,updated_at=now() WHERE singleton;
 INSERT INTO public.audit_log(actor_user_id,actor_role,action,entity_type,entity_id,before_data,after_data,correlation_id)
 VALUES(auth.uid(),'warehouse_layout_writer','warehouse_location_defaults_restored','locations',p_location_id,
  jsonb_build_object('maxCbm',v_location.max_cbm_capacity,'lengthCm',v_location.length_cm,'widthCm',v_location.width_cm,'heightCm',v_location.height_cm),
  jsonb_build_object('maxCbm',v_effective,'lengthCm',v_length,'widthCm',v_width,'heightCm',v_height),gen_random_uuid()::text);
 RETURN jsonb_build_object('version',v_version+1,'effectiveMaxCbm',v_effective);
END $$;
ALTER FUNCTION public.restore_warehouse_location_layout_defaults(integer,uuid) OWNER TO warehouse_layout_writer;
REVOKE ALL ON FUNCTION public.restore_warehouse_location_layout_defaults(integer,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.restore_warehouse_location_layout_defaults(integer,uuid) TO authenticated;
REVOKE CREATE ON SCHEMA public FROM warehouse_layout_writer;
COMMIT;

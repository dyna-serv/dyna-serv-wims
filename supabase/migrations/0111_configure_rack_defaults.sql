BEGIN;
GRANT CREATE ON SCHEMA public TO warehouse_layout_writer;
GRANT SELECT,UPDATE ON public.warehouse_racks TO warehouse_layout_writer;
CREATE FUNCTION public.configure_warehouse_rack_defaults(
  p_expected_version integer,p_rack_id uuid,p_length_cm numeric,p_width_cm numeric,
  p_height_cm numeric,p_max_cbm numeric
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_version integer; v_rack public.warehouse_racks%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT rbac_internal.has_permission('locations','manage','global') THEN
    RAISE EXCEPTION 'You do not have permission to edit this layout.' USING ERRCODE='42501';
  END IF;
  IF ((p_length_cm IS NULL)::integer+(p_width_cm IS NULL)::integer+(p_height_cm IS NULL)::integer) NOT IN (0,3)
     OR (p_length_cm IS NULL AND p_max_cbm IS NULL)
     OR p_length_cm<=0 OR p_width_cm<=0 OR p_height_cm<=0 OR p_max_cbm<=0 THEN
    RAISE EXCEPTION 'Enter all rack dimensions or a positive default CBM.' USING ERRCODE='22023';
  END IF;
  SELECT version INTO v_version FROM public.warehouse_layout WHERE singleton FOR UPDATE;
  IF v_version IS DISTINCT FROM p_expected_version THEN RAISE EXCEPTION 'Layout changed.' USING ERRCODE='40001'; END IF;
  SELECT * INTO v_rack FROM public.warehouse_racks WHERE id=p_rack_id AND is_active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Rack is not active.' USING ERRCODE='22023'; END IF;
  UPDATE public.warehouse_racks SET default_length_cm=p_length_cm,default_width_cm=p_width_cm,
    default_height_cm=p_height_cm,default_max_cbm=p_max_cbm,updated_at=now() WHERE id=p_rack_id;
  UPDATE public.warehouse_layout SET version=version+1,updated_at=now() WHERE singleton;
  INSERT INTO public.audit_log(actor_user_id,actor_role,action,entity_type,entity_id,before_data,after_data,correlation_id)
  VALUES(auth.uid(),'warehouse_layout_writer','warehouse_rack_defaults_configured','warehouse_racks',p_rack_id,
    to_jsonb(v_rack),(SELECT to_jsonb(r) FROM public.warehouse_racks r WHERE r.id=p_rack_id),gen_random_uuid()::text);
  RETURN v_version+1;
END $$;
ALTER FUNCTION public.configure_warehouse_rack_defaults(integer,uuid,numeric,numeric,numeric,numeric) OWNER TO warehouse_layout_writer;
REVOKE ALL ON FUNCTION public.configure_warehouse_rack_defaults(integer,uuid,numeric,numeric,numeric,numeric) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.configure_warehouse_rack_defaults(integer,uuid,numeric,numeric,numeric,numeric) TO authenticated;
REVOKE CREATE ON SCHEMA public FROM warehouse_layout_writer;
COMMIT;

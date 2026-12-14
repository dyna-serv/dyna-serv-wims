-- Turn an empty rack cell into a real operational storage location.
BEGIN;
GRANT CREATE ON SCHEMA public TO warehouse_layout_writer;
GRANT SELECT, INSERT ON public.locations TO warehouse_layout_writer;
GRANT UPDATE ON public.warehouse_map_cells TO warehouse_layout_writer;

CREATE FUNCTION public.create_warehouse_rack_location(
  p_expected_version integer, p_cell_id uuid, p_max_cbm numeric
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_version integer;
  v_cell public.warehouse_map_cells%ROWTYPE;
  v_rack public.warehouse_racks%ROWTYPE;
  v_label text;
  v_location_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT rbac_internal.has_permission('locations','manage','global') THEN
    RAISE EXCEPTION 'You do not have permission to edit the warehouse layout.' USING ERRCODE='42501';
  END IF;
  IF p_max_cbm IS NULL OR p_max_cbm <= 0 OR p_max_cbm >= 1000000 THEN
    RAISE EXCEPTION 'Enter a positive capacity.' USING ERRCODE='22023';
  END IF;
  SELECT version INTO v_version FROM public.warehouse_layout WHERE singleton FOR UPDATE;
  IF v_version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'The warehouse layout changed.' USING ERRCODE='40001';
  END IF;
  SELECT c.* INTO v_cell FROM public.warehouse_map_cells c
  JOIN public.warehouse_racks r ON r.id=c.rack_id AND r.is_active
  WHERE c.id=p_cell_id FOR UPDATE OF c;
  IF NOT FOUND OR v_cell.location_id IS NOT NULL OR v_cell.is_disabled THEN
    RAISE EXCEPTION 'Choose an enabled, unassigned rack cell.' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_rack FROM public.warehouse_racks WHERE id=v_cell.rack_id;
  v_label := v_rack.code || v_cell.level_number::text || '-' || lpad(v_cell.position_number::text,2,'0');
  IF EXISTS (SELECT 1 FROM public.locations WHERE lower(label)=lower(v_label)) THEN
    RAISE EXCEPTION 'The location label is already in use.' USING ERRCODE='23505';
  END IF;
  INSERT INTO public.locations(zone,rack,level,position,label,location_type,max_cbm_capacity,is_active)
  VALUES (v_rack.code,v_rack.code,v_cell.level_number::text,v_cell.position_number::text,
          v_label,'storage',p_max_cbm,true)
  RETURNING id INTO v_location_id;
  UPDATE public.warehouse_map_cells SET location_id=v_location_id WHERE id=p_cell_id;
  UPDATE public.warehouse_layout SET version=version+1,updated_at=now() WHERE singleton;
  INSERT INTO public.audit_log
    (actor_user_id,actor_role,action,entity_type,entity_id,before_data,after_data,correlation_id)
  VALUES (auth.uid(),'warehouse_layout_writer','warehouse_location_created','locations',v_location_id,
          NULL,(SELECT to_jsonb(l) FROM public.locations l WHERE l.id=v_location_id),gen_random_uuid()::text);
  RETURN jsonb_build_object('version',v_version+1,'locationId',v_location_id,'label',v_label);
END $$;
ALTER FUNCTION public.create_warehouse_rack_location(integer,uuid,numeric) OWNER TO warehouse_layout_writer;
REVOKE ALL ON FUNCTION public.create_warehouse_rack_location(integer,uuid,numeric) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_warehouse_rack_location(integer,uuid,numeric) TO authenticated;
REVOKE CREATE ON SCHEMA public FROM warehouse_layout_writer;
COMMIT;

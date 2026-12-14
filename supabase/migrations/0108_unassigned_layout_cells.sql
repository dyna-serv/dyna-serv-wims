-- Disable unused empty cells and archive empty racks without touching locations.
BEGIN;
GRANT CREATE ON SCHEMA public TO warehouse_layout_writer;
GRANT UPDATE ON public.warehouse_map_cells, public.warehouse_racks TO warehouse_layout_writer;

CREATE FUNCTION public.set_unassigned_warehouse_cell_disabled(
  p_expected_version integer, p_cell_id uuid, p_disabled boolean
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_version integer; v_cell public.warehouse_map_cells%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT rbac_internal.has_permission('locations','manage','global') THEN
    RAISE EXCEPTION 'You do not have permission to edit the warehouse layout.' USING ERRCODE='42501';
  END IF;
  SELECT version INTO v_version FROM public.warehouse_layout WHERE singleton FOR UPDATE;
  IF v_version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'The warehouse layout changed.' USING ERRCODE='40001';
  END IF;
  SELECT c.* INTO v_cell FROM public.warehouse_map_cells c
  JOIN public.warehouse_racks r ON r.id=c.rack_id AND r.is_active
  WHERE c.id=p_cell_id FOR UPDATE OF c;
  IF NOT FOUND OR v_cell.location_id IS NOT NULL OR p_disabled IS NULL THEN
    RAISE EXCEPTION 'Only an unassigned cell can be changed.' USING ERRCODE='22023';
  END IF;
  IF v_cell.is_disabled = p_disabled THEN RETURN v_version; END IF;
  UPDATE public.warehouse_map_cells SET is_disabled=p_disabled WHERE id=p_cell_id;
  UPDATE public.warehouse_layout SET version=version+1,updated_at=now() WHERE singleton;
  INSERT INTO public.audit_log
    (actor_user_id,actor_role,action,entity_type,entity_id,before_data,after_data,correlation_id)
  VALUES (auth.uid(),'warehouse_layout_writer',
    CASE WHEN p_disabled THEN 'warehouse_cell_disabled' ELSE 'warehouse_cell_enabled' END,
    'warehouse_map_cells',p_cell_id,to_jsonb(v_cell),
    (SELECT to_jsonb(c) FROM public.warehouse_map_cells c WHERE c.id=p_cell_id),
    gen_random_uuid()::text);
  RETURN v_version+1;
END $$;
ALTER FUNCTION public.set_unassigned_warehouse_cell_disabled(integer,uuid,boolean) OWNER TO warehouse_layout_writer;
REVOKE ALL ON FUNCTION public.set_unassigned_warehouse_cell_disabled(integer,uuid,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.set_unassigned_warehouse_cell_disabled(integer,uuid,boolean) TO authenticated;

CREATE FUNCTION public.archive_empty_warehouse_rack(
  p_expected_version integer, p_rack_id uuid
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_version integer; v_rack public.warehouse_racks%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT rbac_internal.has_permission('locations','manage','global') THEN
    RAISE EXCEPTION 'You do not have permission to edit the warehouse layout.' USING ERRCODE='42501';
  END IF;
  SELECT version INTO v_version FROM public.warehouse_layout WHERE singleton FOR UPDATE;
  IF v_version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'The warehouse layout changed.' USING ERRCODE='40001';
  END IF;
  SELECT * INTO v_rack FROM public.warehouse_racks WHERE id=p_rack_id AND is_active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Rack was not found.' USING ERRCODE='22023'; END IF;
  IF EXISTS (SELECT 1 FROM public.warehouse_map_cells WHERE rack_id=p_rack_id AND location_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Unlink or relocate the rack locations before archiving.' USING ERRCODE='23514';
  END IF;
  UPDATE public.warehouse_racks SET is_active=false,updated_at=now() WHERE id=p_rack_id;
  UPDATE public.warehouse_layout SET version=version+1,updated_at=now() WHERE singleton;
  INSERT INTO public.audit_log
    (actor_user_id,actor_role,action,entity_type,entity_id,before_data,after_data,correlation_id)
  VALUES (auth.uid(),'warehouse_layout_writer','warehouse_rack_archived','warehouse_racks',p_rack_id,
    to_jsonb(v_rack),(SELECT to_jsonb(r) FROM public.warehouse_racks r WHERE r.id=p_rack_id),
    gen_random_uuid()::text);
  RETURN v_version+1;
END $$;
ALTER FUNCTION public.archive_empty_warehouse_rack(integer,uuid) OWNER TO warehouse_layout_writer;
REVOKE ALL ON FUNCTION public.archive_empty_warehouse_rack(integer,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.archive_empty_warehouse_rack(integer,uuid) TO authenticated;
REVOKE CREATE ON SCHEMA public FROM warehouse_layout_writer;
COMMIT;

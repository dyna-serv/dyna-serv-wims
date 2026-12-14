-- Reconcile a legacy location with an unassigned rack cell by stable UUID.
-- This changes visual membership only; inventory and location attributes stay put.
BEGIN;

GRANT CREATE ON SCHEMA public TO warehouse_layout_writer;
GRANT SELECT ON public.locations TO warehouse_layout_writer;
GRANT UPDATE ON public.warehouse_map_cells TO warehouse_layout_writer;

CREATE FUNCTION public.link_existing_location_to_map(
  p_expected_version integer,
  p_cell_id uuid,
  p_location_id uuid
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_version integer;
  v_cell public.warehouse_map_cells%ROWTYPE;
  v_location public.locations%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT rbac_internal.has_permission('locations','manage','global') THEN
    RAISE EXCEPTION 'You do not have permission to edit the warehouse layout.' USING ERRCODE = '42501';
  END IF;
  SELECT version INTO v_version FROM public.warehouse_layout WHERE singleton FOR UPDATE;
  IF v_version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'The warehouse layout changed. Review it before saving.' USING ERRCODE = '40001';
  END IF;
  SELECT c.* INTO v_cell FROM public.warehouse_map_cells c
  JOIN public.warehouse_racks r ON r.id = c.rack_id AND r.is_active
  WHERE c.id = p_cell_id FOR UPDATE OF c;
  IF NOT FOUND OR v_cell.is_disabled OR v_cell.location_id IS NOT NULL THEN
    RAISE EXCEPTION 'This cell is no longer available.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_location FROM public.locations WHERE id=p_location_id FOR UPDATE;
  IF NOT FOUND OR NOT v_location.is_active OR v_location.location_type <> 'storage' THEN
    RAISE EXCEPTION 'Choose an active storage location.' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.warehouse_map_cells WHERE location_id=p_location_id) THEN
    RAISE EXCEPTION 'This location is already linked to a map cell.' USING ERRCODE = '23505';
  END IF;
  UPDATE public.warehouse_map_cells SET location_id=p_location_id WHERE id=p_cell_id;
  UPDATE public.warehouse_layout SET version=version+1,updated_at=now() WHERE singleton;
  INSERT INTO public.audit_log
    (actor_user_id,actor_role,action,entity_type,entity_id,before_data,after_data,correlation_id)
  VALUES
    (auth.uid(),'warehouse_layout_writer','warehouse_cell_linked','warehouse_map_cells',p_cell_id,
     to_jsonb(v_cell),
     (SELECT to_jsonb(c) FROM public.warehouse_map_cells c WHERE c.id=p_cell_id),
     gen_random_uuid()::text);
  RETURN v_version+1;
END $$;

ALTER FUNCTION public.link_existing_location_to_map(integer,uuid,uuid) OWNER TO warehouse_layout_writer;
REVOKE ALL ON FUNCTION public.link_existing_location_to_map(integer,uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_existing_location_to_map(integer,uuid,uuid) TO authenticated;
REVOKE CREATE ON SCHEMA public FROM warehouse_layout_writer;

COMMIT;

-- Serialize individual physical-limit edits with rack and bulk capacity edits.
BEGIN;

GRANT CREATE ON SCHEMA public TO warehouse_layout_writer;
GRANT SELECT, UPDATE ON public.warehouse_layout, public.locations TO warehouse_layout_writer;
GRANT INSERT ON public.audit_log TO warehouse_layout_writer;

CREATE FUNCTION public.configure_warehouse_storage_position_limits(
  p_expected_version integer,
  p_location_id uuid,
  p_max_weight_kg numeric,
  p_max_pallet_count integer,
  p_max_stack_height_cm numeric
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_version integer;
  v_location public.locations%ROWTYPE;
  v_active_count integer;
  v_staged_count integer;
  v_staged_weight numeric;
  v_staged_weight_known boolean;
  v_staged_stack_height numeric;
  v_staged_stack_known boolean;
  v_has_untracked_stock boolean;
BEGIN
  IF auth.uid() IS NULL OR NOT rbac_internal.has_permission('locations','manage','global') THEN
    RAISE EXCEPTION 'You do not have permission to change Storage position limits.' USING ERRCODE='42501';
  END IF;
  IF p_location_id IS NULL OR p_max_weight_kg IS NULL OR p_max_weight_kg<=0 OR p_max_weight_kg>=1000000 OR
     p_max_pallet_count IS NULL OR p_max_pallet_count NOT BETWEEN 1 AND 100 OR
     (p_max_pallet_count=1 AND p_max_stack_height_cm IS NOT NULL) OR
     (p_max_pallet_count>1 AND (p_max_stack_height_cm IS NULL OR p_max_stack_height_cm<=0 OR p_max_stack_height_cm>=1000000)) THEN
    RAISE EXCEPTION 'Enter a positive weight limit and valid pallet count and stacking height.' USING ERRCODE='22023';
  END IF;
  SELECT version INTO v_version FROM public.warehouse_layout WHERE singleton FOR UPDATE;
  IF v_version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'The layout changed. Review it before saving physical limits.' USING ERRCODE='40001';
  END IF;
  SELECT * INTO v_location FROM public.locations WHERE id=p_location_id AND is_active AND location_type='storage' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active Storage position.' USING ERRCODE='22023'; END IF;
  SELECT COUNT(DISTINCT p.id)::integer INTO v_active_count FROM public.pallets p
    WHERE p.status='active' AND (p.location_id=p_location_id OR EXISTS(
      SELECT 1 FROM public.pallet_location_allocations a WHERE a.pallet_uuid=p.id AND a.location_id=p_location_id));
  WITH staged AS (
    SELECT d.id,d.measured_height_cm,BOOL_AND(a.unit_weight_kg IS NOT NULL) AS weights_known,
      SUM(a.carton_count*a.unit_weight_kg) AS weight
    FROM public.receiving_pallet_drafts d JOIN public.receiving_pallet_draft_allocations a ON a.draft_id=d.id
    WHERE d.status='staged' AND a.location_id=p_location_id
    GROUP BY d.id,d.measured_height_cm
  ) SELECT COUNT(*)::integer,COALESCE(SUM(weight),0),COALESCE(BOOL_AND(weights_known),true),
      COALESCE(SUM(measured_height_cm),0),COALESCE(BOOL_AND(measured_height_cm IS NOT NULL),true)
    INTO v_staged_count,v_staged_weight,v_staged_weight_known,v_staged_stack_height,v_staged_stack_known FROM staged;
  SELECT EXISTS(SELECT 1 FROM public.inventory_units u WHERE u.location_id=p_location_id)
    OR EXISTS(SELECT 1 FROM public.lot_location_balances b WHERE b.location_id=p_location_id AND b.qty_remaining>0)
    INTO v_has_untracked_stock;
  IF p_max_pallet_count < v_active_count+v_staged_count OR
     (v_staged_count>0 AND v_staged_weight_known AND v_staged_weight>p_max_weight_kg+0.001) OR
     (v_staged_count>0 AND v_location.max_weight_kg IS NOT NULL AND p_max_weight_kg<v_location.max_weight_kg AND NOT v_staged_weight_known) OR
     (v_staged_count>1 AND p_max_pallet_count>1 AND v_staged_stack_known AND p_max_stack_height_cm IS NOT NULL
       AND v_staged_stack_height>p_max_stack_height_cm) OR
     (v_staged_count>1 AND p_max_pallet_count>1 AND v_location.max_stack_height_cm IS NOT NULL
       AND p_max_stack_height_cm<v_location.max_stack_height_cm AND NOT v_staged_stack_known) THEN
    RAISE EXCEPTION 'These limits would exceed a staged Receiving allocation. Review or complete that pallet first.' USING ERRCODE='23514';
  END IF;
  IF v_has_untracked_stock AND v_active_count=0 AND
     (p_max_pallet_count<v_location.max_pallet_count OR
      (v_location.max_weight_kg IS NOT NULL AND p_max_weight_kg<v_location.max_weight_kg) OR
      (v_location.max_stack_height_cm IS NOT NULL AND p_max_stack_height_cm<v_location.max_stack_height_cm)) THEN
    RAISE EXCEPTION 'This position has stock without pallet measurements. Review the inventory before reducing its limits.' USING ERRCODE='23514';
  END IF;
  UPDATE public.locations SET max_weight_kg=p_max_weight_kg,max_pallet_count=p_max_pallet_count,
    stacking_allowed=(p_max_pallet_count>1),max_stack_height_cm=p_max_stack_height_cm
  WHERE id=p_location_id;
  UPDATE public.warehouse_layout SET version=version+1,updated_at=now() WHERE singleton;
  INSERT INTO public.audit_log(actor_user_id,actor_role,action,entity_type,entity_id,before_data,after_data,correlation_id)
  VALUES(auth.uid(),'warehouse_layout_writer','warehouse_storage_position_limits_configured','locations',p_location_id,
    jsonb_build_object('maxWeightKg',v_location.max_weight_kg,'maxPalletCount',v_location.max_pallet_count,
      'stackingAllowed',v_location.stacking_allowed,'maxStackHeightCm',v_location.max_stack_height_cm),
    jsonb_build_object('maxWeightKg',p_max_weight_kg,'maxPalletCount',p_max_pallet_count,
      'stackingAllowed',p_max_pallet_count>1,'maxStackHeightCm',p_max_stack_height_cm),gen_random_uuid()::text);
  RETURN jsonb_build_object('version',v_version+1);
END;
$$;

ALTER FUNCTION public.configure_warehouse_storage_position_limits(integer,uuid,numeric,integer,numeric) OWNER TO warehouse_layout_writer;
REVOKE ALL ON FUNCTION public.configure_warehouse_storage_position_limits(integer,uuid,numeric,integer,numeric) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.configure_warehouse_storage_position_limits(integer,uuid,numeric,integer,numeric) TO authenticated;
REVOKE CREATE ON SCHEMA public FROM warehouse_layout_writer;
COMMIT;

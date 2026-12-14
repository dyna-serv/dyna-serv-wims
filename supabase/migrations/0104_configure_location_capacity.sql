-- Physical dimensions and optional manual CBM. Existing consumers continue
-- to read the one authoritative locations.max_cbm_capacity value.
BEGIN;

GRANT CREATE ON SCHEMA public TO warehouse_layout_writer;
GRANT SELECT, INSERT, UPDATE ON public.warehouse_location_capacity_settings TO warehouse_layout_writer;

-- Any direct location edit must preserve the saved effective capacity. The
-- controlled function updates settings first, then the canonical location.
CREATE FUNCTION public.warehouse_capacity_invariant_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_settings public.warehouse_location_capacity_settings%ROWTYPE; v_expected numeric(10,4);
BEGIN
  IF NEW.max_cbm_capacity IS DISTINCT FROM OLD.max_cbm_capacity THEN
    SELECT * INTO v_settings FROM public.warehouse_location_capacity_settings
    WHERE location_id=NEW.id;
    IF FOUND THEN
      v_expected := coalesce(v_settings.manual_max_cbm,
        round(v_settings.configured_length_cm*v_settings.configured_width_cm*v_settings.configured_height_cm/1000000,4),
        v_settings.baseline_max_cbm);
      IF NEW.max_cbm_capacity IS DISTINCT FROM v_expected THEN
        RAISE EXCEPTION 'Change this configured capacity through the warehouse layout.' USING ERRCODE = '23514';
      END IF;
    ELSIF EXISTS (SELECT 1 FROM public.warehouse_location_merge_members
                  WHERE merged_location_id=NEW.id AND ended_at IS NULL) THEN
      RAISE EXCEPTION 'Change this merged capacity through the warehouse layout.' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION public.warehouse_capacity_invariant_guard() OWNER TO warehouse_layout_writer;
REVOKE ALL ON FUNCTION public.warehouse_capacity_invariant_guard() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER warehouse_capacity_invariant_guard BEFORE UPDATE OF max_cbm_capacity
  ON public.locations FOR EACH ROW EXECUTE FUNCTION public.warehouse_capacity_invariant_guard();

CREATE FUNCTION public.configure_warehouse_location_capacity(
  p_expected_version integer,
  p_location_id uuid,
  p_length_cm numeric,
  p_width_cm numeric,
  p_height_cm numeric,
  p_manual_max_cbm numeric,
  p_restore_defaults boolean
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_version integer;
  v_location public.locations%ROWTYPE;
  v_settings public.warehouse_location_capacity_settings%ROWTYPE;
  v_effective numeric(10,4);
BEGIN
  IF auth.uid() IS NULL OR NOT rbac_internal.has_permission('locations','manage','global') THEN
    RAISE EXCEPTION 'You do not have permission to change location capacity.' USING ERRCODE = '42501';
  END IF;
  IF p_restore_defaults IS NULL
     OR (NOT p_restore_defaults AND (
       ((p_length_cm IS NULL)::integer + (p_width_cm IS NULL)::integer + (p_height_cm IS NULL)::integer) NOT IN (0,3)
       OR (p_length_cm IS NULL AND p_manual_max_cbm IS NULL)
       OR (p_length_cm IS NOT NULL AND (p_length_cm <= 0 OR p_length_cm >= 1000000))
       OR (p_width_cm IS NOT NULL AND (p_width_cm <= 0 OR p_width_cm >= 1000000))
       OR (p_height_cm IS NOT NULL AND (p_height_cm <= 0 OR p_height_cm >= 1000000))
       OR (p_manual_max_cbm IS NOT NULL AND (p_manual_max_cbm <= 0 OR p_manual_max_cbm >= 1000000))
     )) THEN
    RAISE EXCEPTION 'Enter three positive dimensions or a positive manual maximum CBM.' USING ERRCODE = '22023';
  END IF;
  SELECT version INTO v_version FROM public.warehouse_layout WHERE singleton FOR UPDATE;
  IF v_version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'The layout changed. Review it before changing capacity.' USING ERRCODE = '40001';
  END IF;
  SELECT * INTO v_location FROM public.locations WHERE id=p_location_id FOR UPDATE;
  IF NOT FOUND OR NOT v_location.is_active OR v_location.location_type <> 'storage'
     OR v_location.max_cbm_capacity IS NULL OR v_location.max_cbm_capacity <= 0 THEN
    RAISE EXCEPTION 'Choose an active storage location with a valid current capacity.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.warehouse_location_capacity_settings
    (location_id,baseline_max_cbm,baseline_length_cm,baseline_width_cm,baseline_height_cm)
  VALUES
    (p_location_id,v_location.max_cbm_capacity,v_location.length_cm,v_location.width_cm,v_location.height_cm)
  ON CONFLICT (location_id) DO NOTHING;
  SELECT * INTO v_settings FROM public.warehouse_location_capacity_settings WHERE location_id=p_location_id FOR UPDATE;
  IF p_restore_defaults THEN
    v_effective := v_settings.baseline_max_cbm;
    UPDATE public.warehouse_location_capacity_settings SET
      configured_length_cm=NULL,configured_width_cm=NULL,configured_height_cm=NULL,
      manual_max_cbm=NULL,updated_at=now() WHERE location_id=p_location_id;
    UPDATE public.locations SET
      length_cm=v_settings.baseline_length_cm,
      width_cm=v_settings.baseline_width_cm,
      height_cm=v_settings.baseline_height_cm,
      max_cbm_capacity=v_effective WHERE id=p_location_id;
  ELSE
    v_effective := coalesce(p_manual_max_cbm,round(p_length_cm*p_width_cm*p_height_cm/1000000,4));
    IF v_effective IS NULL OR v_effective <= 0 OR v_effective >= 1000000 THEN
      RAISE EXCEPTION 'Calculated CBM must be at least 0.0001 and below 1000000.' USING ERRCODE = '22023';
    END IF;
    UPDATE public.warehouse_location_capacity_settings SET
      configured_length_cm=p_length_cm,configured_width_cm=p_width_cm,
      configured_height_cm=p_height_cm,manual_max_cbm=p_manual_max_cbm,
      updated_at=now() WHERE location_id=p_location_id;
    UPDATE public.locations SET
      length_cm=coalesce(p_length_cm,v_settings.baseline_length_cm),
      width_cm=coalesce(p_width_cm,v_settings.baseline_width_cm),
      height_cm=coalesce(p_height_cm,v_settings.baseline_height_cm),
      max_cbm_capacity=v_effective WHERE id=p_location_id;
  END IF;
  UPDATE public.warehouse_layout SET version=version+1,updated_at=now() WHERE singleton;
  INSERT INTO public.audit_log
    (actor_user_id,actor_role,action,entity_type,entity_id,before_data,after_data,correlation_id)
  VALUES
    (auth.uid(),'warehouse_layout_writer','warehouse_capacity_configured','locations',p_location_id,
     jsonb_build_object('maxCbmCapacity',v_location.max_cbm_capacity,'lengthCm',v_location.length_cm,
                        'widthCm',v_location.width_cm,'heightCm',v_location.height_cm),
     jsonb_build_object('maxCbmCapacity',v_effective,'manualOverride',CASE WHEN p_restore_defaults THEN NULL ELSE p_manual_max_cbm END),
     gen_random_uuid()::text);
  RETURN jsonb_build_object('version',v_version+1,'effectiveMaxCbm',v_effective);
END $$;

ALTER FUNCTION public.configure_warehouse_location_capacity(integer,uuid,numeric,numeric,numeric,numeric,boolean) OWNER TO warehouse_layout_writer;
REVOKE ALL ON FUNCTION public.configure_warehouse_location_capacity(integer,uuid,numeric,numeric,numeric,numeric,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.configure_warehouse_location_capacity(integer,uuid,numeric,numeric,numeric,numeric,boolean) TO authenticated;
REVOKE CREATE ON SCHEMA public FROM warehouse_layout_writer;

COMMIT;

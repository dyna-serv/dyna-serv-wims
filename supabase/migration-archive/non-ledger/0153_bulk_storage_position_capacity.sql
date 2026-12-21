-- Bulk capacity edits update canonical Storage positions atomically. Rack,
-- level, and cell defaults remain defaults unless the operator explicitly
-- chooses to replace position overrides.
BEGIN;

GRANT CREATE ON SCHEMA public TO warehouse_layout_writer;
GRANT SELECT, UPDATE ON public.warehouse_map_cells TO warehouse_layout_writer;
GRANT SELECT ON public.warehouse_racks,
  public.warehouse_rack_level_defaults, public.warehouse_location_merge_members,
  public.pallets, public.pallet_location_allocations,
  public.receiving_pallet_drafts, public.receiving_pallet_draft_allocations,
  public.inventory_units, public.lot_location_balances TO warehouse_layout_writer;
GRANT SELECT, UPDATE ON public.locations, public.warehouse_layout,
  public.warehouse_location_capacity_settings TO warehouse_layout_writer;
GRANT INSERT ON public.warehouse_location_capacity_settings, public.audit_log TO warehouse_layout_writer;

CREATE FUNCTION public.bulk_configure_warehouse_storage_positions(
  p_expected_version integer,
  p_rack_ids uuid[],
  p_levels jsonb,
  p_only_empty boolean,
  p_changes jsonb,
  p_replace_overrides boolean,
  p_recalculate_cbm boolean
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_version integer;
  v_cell record;
  v_location public.locations%ROWTYPE;
  v_settings public.warehouse_location_capacity_settings%ROWTYPE;
  v_length numeric;
  v_width numeric;
  v_height numeric;
  v_manual numeric;
  v_effective numeric;
  v_weight numeric;
  v_pallet_count integer;
  v_stack_height numeric;
  v_before jsonb;
  v_after jsonb;
  v_updated integer := 0;
  v_skipped integer := 0;
  v_has_untracked_stock boolean;
  v_staged_count integer;
  v_staged_cbm numeric;
  v_staged_weight numeric;
  v_staged_weight_known boolean;
BEGIN
  IF auth.uid() IS NULL OR NOT rbac_internal.has_permission('locations','manage','global') THEN
    RAISE EXCEPTION 'You do not have permission to change Storage position capacity.' USING ERRCODE='42501';
  END IF;
  IF p_expected_version IS NULL OR p_rack_ids IS NULL OR p_levels IS NULL OR
     jsonb_typeof(p_levels) <> 'array' OR jsonb_typeof(p_changes) <> 'object' OR
     p_only_empty IS NULL OR p_replace_overrides IS NULL OR p_recalculate_cbm IS NULL OR
     p_rack_ids = '{}'::uuid[] OR p_changes = '{}'::jsonb OR
     EXISTS (SELECT 1 FROM jsonb_object_keys(p_changes) k WHERE k NOT IN
       ('lengthCm','widthCm','heightCm','maxCbm','maxWeightKg','maxPalletCount','maxStackHeightCm')) THEN
    RAISE EXCEPTION 'Choose a scope and at least one valid capacity field.' USING ERRCODE='22023';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM jsonb_each(p_changes) AS e
    WHERE e.value <> 'null'::jsonb
      AND (
        (e.key = ANY(ARRAY['lengthCm','widthCm','heightCm','maxCbm','maxWeightKg','maxStackHeightCm']::text[])
          AND (jsonb_typeof(e.value) <> 'number' OR (e.value #>> '{}')::numeric <= 0 OR (e.value #>> '{}')::numeric >= 1000000))
        OR
        (e.key='maxPalletCount'
          AND (jsonb_typeof(e.value) <> 'number' OR (e.value #>> '{}')::numeric < 1 OR (e.value #>> '{}')::numeric > 100
            OR trunc((e.value #>> '{}')::numeric) <> (e.value #>> '{}')::numeric))
      )
  ) THEN
    RAISE EXCEPTION 'Capacity values must be positive and within supported limits.' USING ERRCODE='22023';
  END IF;
  IF (p_changes ? 'maxStackHeightCm') AND (p_changes ? 'maxPalletCount') AND
     ((p_changes->>'maxPalletCount')::integer = 1 AND p_changes->'maxStackHeightCm' <> 'null'::jsonb OR
      (p_changes->>'maxPalletCount')::integer > 1 AND p_changes->'maxStackHeightCm' = 'null'::jsonb) THEN
    RAISE EXCEPTION 'A shared position needs a stacking height; a single-pallet position must leave it blank.' USING ERRCODE='22023';
  END IF;

  SELECT version INTO v_version FROM public.warehouse_layout WHERE singleton FOR UPDATE;
  IF v_version IS DISTINCT FROM p_expected_version THEN
    RAISE EXCEPTION 'The layout changed. Review the latest version before applying capacity.' USING ERRCODE='40001';
  END IF;

  FOR v_cell IN
    SELECT c.id AS cell_id,c.rack_id,c.level_number,c.position_number,c.location_id,
      c.length_cm AS cell_length,c.width_cm AS cell_width,c.height_cm AS cell_height,c.max_cbm_override,
      ld.length_cm AS level_length,ld.width_cm AS level_width,ld.height_cm AS level_height,ld.max_cbm AS level_cbm,
      r.default_length_cm,r.default_width_cm,r.default_height_cm,r.default_max_cbm,
      ((p_changes ?| ARRAY['lengthCm','widthCm','heightCm'] AND
        (c.length_cm IS NOT NULL OR c.width_cm IS NOT NULL OR c.height_cm IS NOT NULL OR
         ld.length_cm IS NOT NULL OR ld.width_cm IS NOT NULL OR ld.height_cm IS NOT NULL OR EXISTS (
           SELECT 1 FROM public.warehouse_location_capacity_settings s WHERE s.location_id=c.location_id
             AND (s.configured_length_cm IS NOT NULL OR s.configured_width_cm IS NOT NULL OR s.configured_height_cm IS NOT NULL)))
       OR ((p_changes ? 'maxCbm' OR p_recalculate_cbm) AND
        (c.max_cbm_override IS NOT NULL OR ld.max_cbm IS NOT NULL OR EXISTS (
         SELECT 1 FROM public.warehouse_location_capacity_settings s WHERE s.location_id=c.location_id AND s.manual_max_cbm IS NOT NULL))))) AS has_layout_override
    FROM public.warehouse_map_cells c
    JOIN public.warehouse_racks r ON r.id=c.rack_id AND r.is_active
    JOIN public.locations l ON l.id=c.location_id AND l.is_active AND l.location_type='storage'
    LEFT JOIN public.warehouse_rack_level_defaults ld ON ld.rack_id=c.rack_id AND ld.level_number=c.level_number
    WHERE c.location_id IS NOT NULL AND c.rack_id=ANY(p_rack_ids)
      AND (jsonb_array_length(p_levels)=0 OR EXISTS (
        SELECT 1 FROM jsonb_array_elements(p_levels) lv
        WHERE (lv->>'rackId')::uuid=c.rack_id AND (lv->>'level')::integer=c.level_number))
      AND (NOT p_only_empty OR (
        NOT EXISTS (SELECT 1 FROM public.pallets p WHERE p.status='active' AND
          (p.location_id=c.location_id OR EXISTS (SELECT 1 FROM public.pallet_location_allocations a WHERE a.pallet_uuid=p.id AND a.location_id=c.location_id))) AND
        NOT EXISTS (SELECT 1 FROM public.receiving_pallet_draft_allocations a JOIN public.receiving_pallet_drafts d ON d.id=a.draft_id
          WHERE a.location_id=c.location_id AND d.status='staged') AND
        NOT EXISTS (SELECT 1 FROM public.inventory_units u WHERE u.location_id=c.location_id) AND
        NOT EXISTS (SELECT 1 FROM public.lot_location_balances b WHERE b.location_id=c.location_id AND b.qty_remaining>0)
      ))
    ORDER BY c.rack_id,c.level_number,c.position_number
    FOR UPDATE OF c
  LOOP
    IF NOT p_replace_overrides AND v_cell.has_layout_override THEN
      v_skipped:=v_skipped+1;
      CONTINUE;
    END IF;
    SELECT * INTO v_location FROM public.locations WHERE id=v_cell.location_id FOR UPDATE;
    SELECT * INTO v_settings FROM public.warehouse_location_capacity_settings WHERE location_id=v_cell.location_id FOR UPDATE;
    v_before:=jsonb_build_object('lengthCm',v_location.length_cm,'widthCm',v_location.width_cm,
      'heightCm',v_location.height_cm,'maxCbm',v_location.max_cbm_capacity,'maxWeightKg',v_location.max_weight_kg,
      'maxPalletCount',v_location.max_pallet_count,'maxStackHeightCm',v_location.max_stack_height_cm);
    v_length:=CASE WHEN p_changes ? 'lengthCm' THEN nullif(p_changes->>'lengthCm','')::numeric ELSE v_location.length_cm END;
    v_width:=CASE WHEN p_changes ? 'widthCm' THEN nullif(p_changes->>'widthCm','')::numeric ELSE v_location.width_cm END;
    v_height:=CASE WHEN p_changes ? 'heightCm' THEN nullif(p_changes->>'heightCm','')::numeric ELSE v_location.height_cm END;
    v_manual:=CASE WHEN p_changes ? 'maxCbm' THEN nullif(p_changes->>'maxCbm','')::numeric
      WHEN p_recalculate_cbm THEN NULL ELSE v_settings.manual_max_cbm END;
    IF p_recalculate_cbm THEN
      IF v_length IS NULL OR v_width IS NULL OR v_height IS NULL THEN
        RAISE EXCEPTION 'Enter all three dimensions before recalculating CBM.' USING ERRCODE='22023';
      END IF;
      v_manual:=NULL;
      v_effective:=round(v_length*v_width*v_height/1000000,4);
    ELSE
      -- A dimension-only edit keeps the old effective CBM by recording it as
      -- a manual limit; geometry changes CBM only when the user opts in.
      IF NOT (p_changes ? 'maxCbm') AND NOT p_recalculate_cbm AND
         (p_changes ? 'lengthCm' OR p_changes ? 'widthCm' OR p_changes ? 'heightCm') AND v_manual IS NULL THEN
        v_manual:=v_location.max_cbm_capacity;
      END IF;
      v_effective:=coalesce(v_manual,v_location.max_cbm_capacity);
    END IF;
    v_weight:=CASE WHEN p_changes ? 'maxWeightKg' THEN nullif(p_changes->>'maxWeightKg','')::numeric ELSE v_location.max_weight_kg END;
    v_pallet_count:=CASE WHEN p_changes ? 'maxPalletCount' THEN (p_changes->>'maxPalletCount')::integer ELSE v_location.max_pallet_count END;
    v_stack_height:=CASE WHEN p_changes ? 'maxStackHeightCm' THEN nullif(p_changes->>'maxStackHeightCm','')::numeric ELSE v_location.max_stack_height_cm END;
    IF v_pallet_count=1 THEN v_stack_height:=NULL; END IF;
    IF v_pallet_count>1 AND v_stack_height IS NULL THEN
      RAISE EXCEPTION 'Set a stacking height when allowing more than one pallet.' USING ERRCODE='22023';
    END IF;
    IF v_effective IS NULL OR v_effective<0.0001 THEN
      RAISE EXCEPTION 'Every affected Storage position needs a positive effective CBM.' USING ERRCODE='22023';
    END IF;
    SELECT EXISTS(SELECT 1 FROM public.inventory_units u WHERE u.location_id=v_location.id)
      OR EXISTS(SELECT 1 FROM public.lot_location_balances b WHERE b.location_id=v_location.id AND b.qty_remaining>0)
      INTO v_has_untracked_stock;
    SELECT COUNT(DISTINCT d.id)::integer,COALESCE(SUM(a.carton_count*a.unit_cbm),0),
      COALESCE(SUM(a.carton_count*a.unit_weight_kg),0),COALESCE(bool_and(a.unit_weight_kg IS NOT NULL),true)
    INTO v_staged_count,v_staged_cbm,v_staged_weight,v_staged_weight_known
    FROM public.receiving_pallet_drafts d
    JOIN public.receiving_pallet_draft_allocations a ON a.draft_id=d.id
    WHERE d.status='staged' AND a.location_id=v_location.id;
    IF NOT EXISTS(SELECT 1 FROM public.pallets p WHERE p.status='active'
        AND (p.location_id=v_location.id OR EXISTS(SELECT 1 FROM public.pallet_location_allocations a WHERE a.pallet_uuid=p.id AND a.location_id=v_location.id)))
       AND (v_staged_count > v_pallet_count OR v_staged_cbm > v_effective + 0.0001
         OR (v_weight IS NOT NULL AND v_staged_weight_known AND v_staged_weight > v_weight + 0.001)
         OR (v_weight IS NOT NULL AND v_location.max_weight_kg IS NOT NULL AND v_weight < v_location.max_weight_kg AND NOT v_staged_weight_known)
         OR (v_location.length_cm IS NOT NULL AND v_length IS NOT NULL AND v_length < v_location.length_cm AND EXISTS (
           SELECT 1 FROM public.receiving_pallet_drafts d JOIN public.receiving_pallet_draft_allocations a ON a.draft_id=d.id
           WHERE d.status='staged' AND a.location_id=v_location.id AND (d.measured_length_cm IS NULL OR d.measured_width_cm IS NULL OR d.measured_height_cm IS NULL)))
         OR (v_location.width_cm IS NOT NULL AND v_width IS NOT NULL AND v_width < v_location.width_cm AND EXISTS (
           SELECT 1 FROM public.receiving_pallet_drafts d JOIN public.receiving_pallet_draft_allocations a ON a.draft_id=d.id
           WHERE d.status='staged' AND a.location_id=v_location.id AND (d.measured_length_cm IS NULL OR d.measured_width_cm IS NULL OR d.measured_height_cm IS NULL)))
         OR (v_location.height_cm IS NOT NULL AND v_height IS NOT NULL AND v_height < v_location.height_cm AND EXISTS (
           SELECT 1 FROM public.receiving_pallet_drafts d JOIN public.receiving_pallet_draft_allocations a ON a.draft_id=d.id
           WHERE d.status='staged' AND a.location_id=v_location.id AND (d.measured_length_cm IS NULL OR d.measured_width_cm IS NULL OR d.measured_height_cm IS NULL))
       )) THEN
      RAISE EXCEPTION 'These changes would exceed a staged Receiving allocation. Review or complete that pallet first.' USING ERRCODE='23514';
    END IF;
    IF EXISTS(SELECT 1 FROM public.receiving_pallet_drafts d JOIN public.receiving_pallet_draft_allocations a ON a.draft_id=d.id
      WHERE d.status='staged' AND a.location_id=v_location.id AND d.measured_length_cm IS NOT NULL
        AND v_length IS NOT NULL AND v_width IS NOT NULL AND v_height IS NOT NULL
        AND (NOT ((d.measured_length_cm<=v_length AND d.measured_width_cm<=v_width)
                OR (d.measured_width_cm<=v_length AND d.measured_length_cm<=v_width)) OR d.measured_height_cm>v_height)) THEN
      RAISE EXCEPTION 'These dimensions do not fit a measured staged pallet.' USING ERRCODE='23514';
    END IF;
    IF v_has_untracked_stock
       AND NOT EXISTS(SELECT 1 FROM public.pallets p WHERE p.status='active' AND
         (p.location_id=v_location.id OR EXISTS(SELECT 1 FROM public.pallet_location_allocations a WHERE a.pallet_uuid=p.id AND a.location_id=v_location.id)))
       AND (v_effective < v_location.max_cbm_capacity
         OR (v_location.length_cm IS NOT NULL AND v_length IS NOT NULL AND v_length < v_location.length_cm)
         OR (v_location.width_cm IS NOT NULL AND v_width IS NOT NULL AND v_width < v_location.width_cm)
         OR (v_location.height_cm IS NOT NULL AND v_height IS NOT NULL AND v_height < v_location.height_cm)
         OR v_pallet_count < v_location.max_pallet_count
         OR (v_location.max_weight_kg IS NOT NULL AND v_weight IS NOT NULL AND v_weight < v_location.max_weight_kg)
         OR (v_location.max_stack_height_cm IS NOT NULL AND v_stack_height IS NOT NULL AND v_stack_height < v_location.max_stack_height_cm)) THEN
      RAISE EXCEPTION 'This position has stock without pallet measurements. Review the inventory before reducing its limits.' USING ERRCODE='23514';
    END IF;
    IF v_settings.location_id IS NULL THEN
      INSERT INTO public.warehouse_location_capacity_settings(location_id,baseline_max_cbm,baseline_length_cm,baseline_width_cm,baseline_height_cm)
      VALUES(v_location.id,v_location.max_cbm_capacity,v_location.length_cm,v_location.width_cm,v_location.height_cm)
      ON CONFLICT(location_id) DO NOTHING;
      SELECT * INTO v_settings FROM public.warehouse_location_capacity_settings WHERE location_id=v_location.id FOR UPDATE;
    END IF;
    IF NOT (p_changes ? 'maxCbm') AND NOT p_recalculate_cbm AND
       NOT (p_changes ? 'lengthCm' OR p_changes ? 'widthCm' OR p_changes ? 'heightCm') THEN
      v_effective:=v_location.max_cbm_capacity;
    END IF;
    UPDATE public.warehouse_location_capacity_settings SET
      configured_length_cm=CASE WHEN p_changes ? 'lengthCm' OR p_changes ? 'widthCm' OR p_changes ? 'heightCm' THEN v_length ELSE configured_length_cm END,
      configured_width_cm=CASE WHEN p_changes ? 'lengthCm' OR p_changes ? 'widthCm' OR p_changes ? 'heightCm' THEN v_width ELSE configured_width_cm END,
      configured_height_cm=CASE WHEN p_changes ? 'lengthCm' OR p_changes ? 'widthCm' OR p_changes ? 'heightCm' THEN v_height ELSE configured_height_cm END,
      manual_max_cbm=v_manual,updated_at=now() WHERE location_id=v_location.id;
    IF p_replace_overrides AND v_cell.has_layout_override THEN
      UPDATE public.warehouse_map_cells SET
        length_cm=CASE WHEN p_changes ? 'lengthCm' OR p_changes ? 'widthCm' OR p_changes ? 'heightCm' THEN v_length ELSE length_cm END,
        width_cm=CASE WHEN p_changes ? 'lengthCm' OR p_changes ? 'widthCm' OR p_changes ? 'heightCm' THEN v_width ELSE width_cm END,
        height_cm=CASE WHEN p_changes ? 'lengthCm' OR p_changes ? 'widthCm' OR p_changes ? 'heightCm' THEN v_height ELSE height_cm END,
        max_cbm_override=CASE WHEN p_changes ? 'maxCbm' THEN v_manual WHEN p_recalculate_cbm THEN NULL ELSE max_cbm_override END
      WHERE id=v_cell.cell_id;
    END IF;
    UPDATE public.locations SET length_cm=v_length,width_cm=v_width,height_cm=v_height,
      max_cbm_capacity=v_effective,max_weight_kg=v_weight,max_pallet_count=v_pallet_count,
      stacking_allowed=(v_pallet_count>1),max_stack_height_cm=v_stack_height
    WHERE id=v_location.id;
    v_after:=jsonb_build_object('lengthCm',v_length,'widthCm',v_width,'heightCm',v_height,
      'maxCbm',v_effective,'maxWeightKg',v_weight,'maxPalletCount',v_pallet_count,'maxStackHeightCm',v_stack_height);
    INSERT INTO public.audit_log(actor_user_id,actor_role,action,entity_type,entity_id,before_data,after_data,correlation_id)
    VALUES(auth.uid(),'warehouse_layout_writer','warehouse_storage_capacity_bulk_configured','locations',v_location.id,
      v_before,v_after,gen_random_uuid()::text);
    v_updated:=v_updated+1;
  END LOOP;
  IF v_updated=0 THEN RAISE EXCEPTION 'No Storage positions matched this scope. Review the selected racks and filters.' USING ERRCODE='22023'; END IF;
  UPDATE public.warehouse_layout SET version=version+1,updated_at=now() WHERE singleton;
  RETURN jsonb_build_object('version',v_version+1,'updatedCount',v_updated,'skippedOverrides',v_skipped);
END;
$$;

ALTER FUNCTION public.bulk_configure_warehouse_storage_positions(integer,uuid[],jsonb,boolean,jsonb,boolean,boolean) OWNER TO warehouse_layout_writer;
REVOKE ALL ON FUNCTION public.bulk_configure_warehouse_storage_positions(integer,uuid[],jsonb,boolean,jsonb,boolean,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.bulk_configure_warehouse_storage_positions(integer,uuid[],jsonb,boolean,jsonb,boolean,boolean) TO authenticated;
REVOKE CREATE ON SCHEMA public FROM warehouse_layout_writer;
COMMIT;

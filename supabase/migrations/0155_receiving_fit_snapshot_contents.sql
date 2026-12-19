-- Bind physical-fit approval to the exact staged content manifest as well as
-- its destination allocation and measurements. Any Step 1 content edit makes
-- older approvals stale without deleting the request or changing inventory.
BEGIN;
CREATE OR REPLACE FUNCTION public.receiving_fit_snapshot(p_draft_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT jsonb_build_object('draftId',d.id,'palletId',d.pallet_id,
    'contents',COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id',dc.id,'wrrItemId',dc.wrr_item_id,'itemId',dc.item_id,'lot',dc.lot_number,
      'cartons',dc.carton_count,'quantity',dc.quantity,'spq',dc.spq_snapshot,
      'unitCbm',dc.unit_cbm_snapshot,'unitWeight',dc.unit_weight_kg_snapshot) ORDER BY dc.id)
      FROM public.receiving_pallet_draft_contents dc WHERE dc.draft_id=d.id),'[]'::jsonb),
    'allocations',COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id',a.id,'content',a.draft_content_id,'location',a.location_id,
      'cartons',a.carton_count,'cbm',a.unit_cbm,
      'positionCbm',l.max_cbm_capacity,'positionPallets',l.max_pallet_count,
      'length',l.length_cm,'width',l.width_cm,'height',l.height_cm,
      'weightLimit',l.max_weight_kg) ORDER BY a.id)
      FROM public.receiving_pallet_draft_allocations a JOIN public.locations l ON l.id=a.location_id
      WHERE a.draft_id=d.id),'[]'::jsonb),
    'measurements',jsonb_build_object('length',d.measured_length_cm,'width',d.measured_width_cm,
      'height',d.measured_height_cm,'weight',d.measured_weight_kg,'estimatedWeight',d.estimated_weight_kg))
  FROM public.receiving_pallet_drafts d WHERE d.id=p_draft_id;
$$;
REVOKE ALL ON FUNCTION public.receiving_fit_snapshot(uuid) FROM PUBLIC,anon,authenticated;
COMMIT;

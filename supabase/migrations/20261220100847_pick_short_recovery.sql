-- Record the unpicked reservation released after a short source-pallet pick.
-- Original reserved and actual picked quantities remain immutable evidence;
-- replacement approval is linked to its source allocation.
ALTER TABLE public.pallet_pick_allocations
  ADD COLUMN cartons_released integer NOT NULL DEFAULT 0 CHECK (cartons_released >= 0),
  ADD COLUMN quantity_released integer NOT NULL DEFAULT 0 CHECK (quantity_released >= 0),
  ADD COLUMN pick_condition text NOT NULL DEFAULT 'good' CHECK (pick_condition IN ('good', 'missing', 'damaged')),
  ADD COLUMN recovery_applied_at timestamptz,
  ADD COLUMN recovery_approval_request_id uuid REFERENCES public.approval_requests(id) ON DELETE RESTRICT;

ALTER TABLE public.pallet_pick_allocations
  ADD CONSTRAINT pallet_pick_allocation_release_conservation CHECK (
    quantity_released = cartons_released * spq_snapshot
    AND cartons_released <= cartons_reserved - cartons_picked
  ),
  ADD CONSTRAINT pallet_pick_allocation_recovery_applied_link CHECK (
    recovery_applied_at IS NULL OR recovery_approval_request_id IS NOT NULL
  );

CREATE INDEX pallet_pick_allocations_recovery_request_idx
  ON public.pallet_pick_allocations (recovery_approval_request_id)
  WHERE recovery_approval_request_id IS NOT NULL;

-- Consume one approved short-pick alternate only after the application has
-- revalidated and reserved the exact alternate balance in the same caller
-- transaction. The decision claim is rolled back if any later write fails.
CREATE OR REPLACE FUNCTION public.consume_short_pick_recovery_approval(
  p_request_id uuid,
  p_actor_user_id uuid,
  p_pick_list_id uuid,
  p_original_allocation_id uuid,
  p_item_id uuid,
  p_lot_id uuid,
  p_location_id uuid,
  p_party_id uuid,
  p_flow_type public.flow_type,
  p_requested_qty integer,
  p_balance_id uuid,
  p_balance_version integer
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_snapshot jsonb;
  v_decision_id uuid;
  v_current_version integer;
  v_available integer;
  v_request_party_id uuid;
BEGIN
  IF p_request_id IS NULL OR p_actor_user_id IS NULL OR p_pick_list_id IS NULL
     OR p_original_allocation_id IS NULL OR p_item_id IS NULL OR p_lot_id IS NULL
     OR p_location_id IS NULL OR p_party_id IS NULL OR p_flow_type IS NULL
     OR p_requested_qty IS NULL OR p_balance_id IS NULL OR p_balance_version IS NULL THEN
    RAISE EXCEPTION 'approval_mismatch';
  END IF;

  IF auth.uid() IS NULL
     OR auth.uid() <> p_actor_user_id
     OR NOT rbac_internal.has_permission('pick_list', 'execute', 'global') THEN
    RAISE EXCEPTION 'approval_forbidden';
  END IF;

  IF p_requested_qty <= 0 OR p_balance_version < 0 THEN
    RAISE EXCEPTION 'approval_mismatch';
  END IF;

  SELECT ar.target_snapshot, ar.party_id, ad.id
    INTO v_snapshot, v_request_party_id, v_decision_id
  FROM public.approval_requests ar
  JOIN public.approval_decisions ad ON ad.request_id = ar.id
  WHERE ar.id = p_request_id
    AND ar.approval_type = 'fifo_override'
    AND ar.requested_action = 'short_pick_alternate'
    AND ar.status = 'approved'
    AND ar.expiry_at > now()
    AND ar.requester_user_id = p_actor_user_id
    AND ar.party_id = p_party_id
    AND ad.outcome = 'approved'
    AND ad.reviewer_user_id IS DISTINCT FROM ar.requester_user_id
    AND ad.consumed_at IS NULL
  FOR UPDATE OF ar, ad;

  IF v_decision_id IS NULL THEN RAISE EXCEPTION 'approval_unavailable'; END IF;
  IF v_snapshot->>'recovery_type' IS DISTINCT FROM 'short_pick_alternate'
     OR v_snapshot->>'actor_user_id' IS DISTINCT FROM p_actor_user_id::text
     OR (v_snapshot->>'pick_list_id')::uuid IS DISTINCT FROM p_pick_list_id
     OR (v_snapshot->>'original_allocation_id')::uuid IS DISTINCT FROM p_original_allocation_id
     OR (v_snapshot->>'item_id')::uuid IS DISTINCT FROM p_item_id
     OR (v_snapshot->>'lot_id')::uuid IS DISTINCT FROM p_lot_id
     OR (v_snapshot->>'location_id')::uuid IS DISTINCT FROM p_location_id
     OR (v_snapshot->>'requested_qty')::numeric IS DISTINCT FROM p_requested_qty::numeric
     OR v_snapshot->>'flow_type' IS DISTINCT FROM p_flow_type::text
     OR (v_snapshot->>'allocation_version')::integer IS DISTINCT FROM p_balance_version
     OR (v_snapshot->>'pallet_location_allocation_id') IS NULL
     OR v_request_party_id IS DISTINCT FROM p_party_id THEN
    RAISE EXCEPTION 'approval_mismatch';
  END IF;

  SELECT llb.version, llb.qty_remaining - llb.qty_committed
    INTO v_current_version, v_available
  FROM public.lot_location_balances llb
  JOIN public.lots l ON l.id = llb.lot_id
  JOIN public.items i ON i.id = l.item_id
  WHERE llb.id = p_balance_id
    AND llb.id = (SELECT ar.target_resource_id FROM public.approval_requests ar WHERE ar.id = p_request_id)
    AND llb.lot_id = p_lot_id
    AND llb.location_id = p_location_id
    AND l.item_id = p_item_id
    AND l.flow_type = p_flow_type
    AND COALESCE(l.owner_party_id, i.default_supplier_party_id) = p_party_id
    AND l.status = 'available'
  FOR UPDATE OF llb;
  IF v_current_version IS NULL
     OR v_current_version <> p_balance_version
     OR v_available < p_requested_qty THEN
    RAISE EXCEPTION 'approval_stale';
  END IF;

  UPDATE public.approval_decisions
  SET consumed_at = now(), consumer_workflow = 'short_pick_recovery',
      resulting_reference = p_pick_list_id::text
  WHERE id = v_decision_id AND consumed_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'approval_consumed'; END IF;
  RETURN v_decision_id;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_short_pick_recovery_approval(
  uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, public.flow_type, integer, uuid, integer
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_short_pick_recovery_approval(
  uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, public.flow_type, integer, uuid, integer
) TO authenticated;
-- Preserve immutable pallet placement and record stock consumption as an
-- append-only quantity movement. No per-carton identity is introduced.
BEGIN;

CREATE TABLE IF NOT EXISTS public.pallet_allocation_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pallet_pick_allocation_id uuid NOT NULL UNIQUE
    REFERENCES public.pallet_pick_allocations(id) ON DELETE RESTRICT,
  pallet_content_id uuid NOT NULL REFERENCES public.pallet_contents(id) ON DELETE RESTRICT,
  pallet_id uuid NOT NULL REFERENCES public.pallets(id) ON DELETE RESTRICT,
  pick_list_id uuid NOT NULL REFERENCES public.pick_lists(id) ON DELETE RESTRICT,
  location_id uuid NOT NULL REFERENCES public.locations(id) ON DELETE RESTRICT,
  movement_type text NOT NULL DEFAULT 'dispatch' CHECK (movement_type = 'dispatch'),
  cartons_removed integer NOT NULL CHECK (cartons_removed > 0),
  quantity_removed integer NOT NULL CHECK (quantity_removed > 0),
  spq_snapshot integer NOT NULL CHECK (spq_snapshot > 0),
  actor_user_id uuid NOT NULL REFERENCES public.user_profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pallet_allocation_movement_quantity_conserved
    CHECK (quantity_removed = cartons_removed * spq_snapshot)
);
CREATE INDEX IF NOT EXISTS pallet_allocation_movements_content_idx
  ON public.pallet_allocation_movements (pallet_content_id, location_id);

-- Floor pick/dispatch and turnover read paths must be able to resolve the
-- pallet manifest under the same capabilities that authorize those actions.
CREATE POLICY pallet_contents_pick_dispatch_read
  ON public.pallet_contents FOR SELECT TO authenticated
  USING (
    rbac_internal.has_permission('pick_list', 'read', 'global')
    OR rbac_internal.has_permission('pick_list', 'execute', 'global')
    OR rbac_internal.has_permission('dispatch', 'read', 'global')
    OR rbac_internal.has_permission('dispatch', 'execute', 'global')
    OR rbac_internal.has_permission('parties', 'manage', 'global')
  );
CREATE POLICY pallet_location_allocations_pick_dispatch_read
  ON public.pallet_location_allocations FOR SELECT TO authenticated
  USING (
    rbac_internal.has_permission('pick_list', 'read', 'global')
    OR rbac_internal.has_permission('pick_list', 'execute', 'global')
    OR rbac_internal.has_permission('dispatch', 'read', 'global')
    OR rbac_internal.has_permission('dispatch', 'execute', 'global')
    OR rbac_internal.has_permission('parties', 'manage', 'global')
  );
CREATE POLICY pallet_events_pick_dispatch_read
  ON public.pallet_events FOR SELECT TO authenticated
  USING (
    rbac_internal.has_permission('pick_list', 'read', 'global')
    OR rbac_internal.has_permission('pick_list', 'execute', 'global')
    OR rbac_internal.has_permission('dispatch', 'read', 'global')
    OR rbac_internal.has_permission('dispatch', 'execute', 'global')
    OR rbac_internal.has_permission('parties', 'manage', 'global')
  );
CREATE POLICY pallet_pick_allocations_execute_read
  ON public.pallet_pick_allocations FOR SELECT TO authenticated
  USING (
    rbac_internal.has_permission('pick_list', 'execute', 'global')
    OR rbac_internal.has_permission('dispatch', 'execute', 'global')
    OR rbac_internal.has_permission('inventory', 'read', 'global')
  );

ALTER TABLE public.pallet_allocation_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pallet_allocation_movements FORCE ROW LEVEL SECURITY;
CREATE POLICY pallet_allocation_movements_read
  ON public.pallet_allocation_movements FOR SELECT TO authenticated
  USING (
    rbac_internal.has_permission('pick_list', 'read', 'global')
    OR rbac_internal.has_permission('pick_list', 'execute', 'global')
    OR rbac_internal.has_permission('dispatch', 'read', 'global')
    OR rbac_internal.has_permission('dispatch', 'execute', 'global')
    OR rbac_internal.has_permission('inventory', 'read', 'global')
    OR rbac_internal.has_permission('receiving', 'view', 'global')
  );
CREATE POLICY pallet_allocation_movements_insert
  ON public.pallet_allocation_movements FOR INSERT TO authenticated
  WITH CHECK (
    actor_user_id = auth.uid()
    AND rbac_internal.has_permission('dispatch', 'execute', 'global')
    AND EXISTS (
      SELECT 1 FROM public.pallet_pick_allocations a
      WHERE a.id = pallet_pick_allocation_id
        AND a.status = 'picked'
        AND a.source_pallet_id = pallet_id
        AND a.pallet_content_id = pallet_content_id
        AND a.source_location_id = location_id
        AND a.pick_list_item_id IN (
          SELECT pli.id FROM public.pick_list_items pli
          WHERE pli.pick_list_id = pallet_allocation_movements.pick_list_id
        )
        AND a.cartons_picked = cartons_removed
        AND a.quantity_picked = quantity_removed
        AND a.spq_snapshot = spq_snapshot
    )
  );
REVOKE ALL ON public.pallet_allocation_movements FROM PUBLIC, anon;
GRANT SELECT, INSERT ON public.pallet_allocation_movements TO authenticated;

CREATE OR REPLACE FUNCTION public.guard_pallet_allocation_movement_immutable()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'pallet stock movements are append-only audit records'
    USING ERRCODE = 'read_only_sql_transaction';
END;
$$;
REVOKE ALL ON FUNCTION public.guard_pallet_allocation_movement_immutable() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS pallet_allocation_movement_immutable ON public.pallet_allocation_movements;
CREATE TRIGGER pallet_allocation_movement_immutable
  BEFORE UPDATE OR DELETE ON public.pallet_allocation_movements
  FOR EACH ROW EXECUTE FUNCTION public.guard_pallet_allocation_movement_immutable();

COMMENT ON TABLE public.pallet_allocation_movements IS
  'Append-only dispatch consumption by pallet content, location and cartons. Placement allocation and content rows remain immutable; current pallet quantities subtract these movements.';

COMMIT;

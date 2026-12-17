-- Mixed-pallet receiving commits can add cartons to a WRR line/location
-- already used by another committed pallet. The previous RLS policy allowed
-- INSERT but not the conflict UPDATE required to keep the aggregate current.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = 'wrr_item_putaway_allocations'
       AND policyname = 'wrr_item_putaway_allocations_update'
  ) THEN
    CREATE POLICY wrr_item_putaway_allocations_update
      ON public.wrr_item_putaway_allocations FOR UPDATE TO authenticated
      USING (rbac_internal.has_permission('receiving', 'confirm', 'global'))
      WITH CHECK (rbac_internal.has_permission('receiving', 'confirm', 'global'));
  END IF;
END $$;

GRANT UPDATE (qty, updated_at)
  ON public.wrr_item_putaway_allocations TO authenticated;

COMMIT;

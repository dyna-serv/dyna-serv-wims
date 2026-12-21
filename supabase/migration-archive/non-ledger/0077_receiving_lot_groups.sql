-- specs/00-steering/receiving-lot-groups-and-location-customisation-amendment.md §3.1
-- specs/07-incoming-receiving/tasks.md — Amendment 2026-12-10, Phase 1.
-- Requirements: R-LG-3, R-LG-5, R-LG-6, R-LG-8.
--
-- A lot group is a set of cartons on ONE wrr_items line that share one lot
-- number and one destination (storage | inspection | missing). The lot number
-- is captured at receiving, not on the expected line, so wrr_items.lot_number
-- becomes nullable (kept for history; NOT dropped). lots.lot_number is
-- unchanged and is copied from the group at commit (Phase 3).
-- Lot identity in inventory remains lots.lot_id; lot_number is never a key.

CREATE TABLE public.receiving_lot_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  wrr_item_id uuid NOT NULL REFERENCES public.wrr_items(id) ON DELETE CASCADE,
  lot_number varchar(100) NOT NULL,
  carton_count integer NOT NULL,
  quantity integer NOT NULL,
  destination text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES public.user_profiles(id),
  CONSTRAINT receiving_lot_groups_lot_number_nonblank CHECK (btrim(lot_number) <> ''),
  CONSTRAINT receiving_lot_groups_carton_count_positive CHECK (carton_count > 0),
  CONSTRAINT receiving_lot_groups_quantity_positive CHECK (quantity > 0),
  CONSTRAINT receiving_lot_groups_destination_check
    CHECK (destination IN ('storage', 'inspection', 'missing')),
  -- R-LG-6: the same lot + destination twice on one line is the same physical
  -- group entered twice.
  CONSTRAINT receiving_lot_groups_line_lot_destination_unique
    UNIQUE (wrr_item_id, lot_number, destination)
);
--> statement-breakpoint

COMMENT ON TABLE public.receiving_lot_groups IS
  'Receiving lot groups: cartons on one WRR line sharing one lot number and one destination. One lots row is created per committed group. Amendment 2026-12-10 §3.1.';
--> statement-breakpoint
COMMENT ON COLUMN public.receiving_lot_groups.quantity IS
  'Base units (same unit as wrr_items.expected_qty).';
--> statement-breakpoint

CREATE INDEX receiving_lot_groups_wrr_item_idx ON public.receiving_lot_groups (wrr_item_id);
--> statement-breakpoint

-- The lot number moves from the expected line to the receiving group.
ALTER TABLE public.wrr_items ALTER COLUMN lot_number DROP NOT NULL;
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- Backfill: one group per legacy line that has accepted scans.
--   quantity     = scanned_qty
--   carton_count = ceil(scanned_qty / items.spq), at least 1
--   destination  = store -> storage, inspect -> inspection
-- Lines with scanned_qty = 0 get no group. A legacy line whose lot number is
-- blank cannot satisfy the group check, so it is skipped and reported rather
-- than given an invented lot number.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  skipped integer;
BEGIN
  INSERT INTO public.receiving_lot_groups (wrr_item_id, lot_number, carton_count, quantity, destination)
  SELECT
    wi.id,
    btrim(wi.lot_number),
    GREATEST(1, CEIL(wi.scanned_qty::numeric / GREATEST(COALESCE(i.spq, 1), 1))::integer),
    wi.scanned_qty,
    CASE wi.disposition WHEN 'inspect' THEN 'inspection' ELSE 'storage' END
  FROM public.wrr_items wi
  LEFT JOIN public.items i ON i.id = wi.item_id
  WHERE wi.scanned_qty > 0
    AND wi.lot_number IS NOT NULL
    AND btrim(wi.lot_number) <> '';

  SELECT count(*) INTO skipped
  FROM public.wrr_items wi
  WHERE wi.scanned_qty > 0
    AND (wi.lot_number IS NULL OR btrim(wi.lot_number) = '');
  IF skipped > 0 THEN
    RAISE NOTICE 'receiving_lot_groups backfill skipped % scanned line(s) with a blank lot number', skipped;
  END IF;
END $$;
--> statement-breakpoint

-- ---------------------------------------------------------------------------
-- RLS: mirrors wrr_items. Read inherits scope from the parent WRR; writes need
-- receiving.confirm, a WRR in receiving_in_progress, and a line that has not
-- been committed (no change after commit).
-- ---------------------------------------------------------------------------
ALTER TABLE public.receiving_lot_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receiving_lot_groups FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

CREATE POLICY receiving_lot_groups_select ON public.receiving_lot_groups
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.wrr_items wi
      JOIN public.wrr_documents wd ON wd.id = wi.wrr_id
      WHERE wi.id = receiving_lot_groups.wrr_item_id
        AND (
          rbac_internal.has_permission('receiving', 'view', 'global')
          OR rbac_internal.can_access_party_resource('wrr_documents', 'read', wd.vendor_party_id, wd.flow_type::text)
        )
    )
  );
--> statement-breakpoint

CREATE POLICY receiving_lot_groups_insert ON public.receiving_lot_groups
  FOR INSERT TO authenticated
  WITH CHECK (
    rbac_internal.has_permission('receiving', 'confirm', 'global')
    AND EXISTS (
      SELECT 1
      FROM public.wrr_items wi
      JOIN public.wrr_documents wd ON wd.id = wi.wrr_id
      WHERE wi.id = wrr_item_id
        AND wi.committed_at IS NULL
        AND wd.status = 'receiving_in_progress'
    )
  );
--> statement-breakpoint

CREATE POLICY receiving_lot_groups_update ON public.receiving_lot_groups
  FOR UPDATE TO authenticated
  USING (
    rbac_internal.has_permission('receiving', 'confirm', 'global')
    AND EXISTS (
      SELECT 1
      FROM public.wrr_items wi
      JOIN public.wrr_documents wd ON wd.id = wi.wrr_id
      WHERE wi.id = receiving_lot_groups.wrr_item_id
        AND wi.committed_at IS NULL
        AND wd.status = 'receiving_in_progress'
    )
  );
--> statement-breakpoint

CREATE POLICY receiving_lot_groups_delete ON public.receiving_lot_groups
  FOR DELETE TO authenticated
  USING (
    rbac_internal.has_permission('receiving', 'confirm', 'global')
    AND EXISTS (
      SELECT 1
      FROM public.wrr_items wi
      JOIN public.wrr_documents wd ON wd.id = wi.wrr_id
      WHERE wi.id = receiving_lot_groups.wrr_item_id
        AND wi.committed_at IS NULL
        AND wd.status = 'receiving_in_progress'
    )
  );
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON public.receiving_lot_groups TO authenticated;

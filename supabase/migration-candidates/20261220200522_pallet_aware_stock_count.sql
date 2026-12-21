-- Pallet-aware physical stock count. Pallet placement rows remain immutable;
-- count variances are appended to a dedicated signed adjustment ledger.
BEGIN;

-- Only one active physical count can claim a location at a time. The action
-- also takes a per-location transaction advisory lock to return a clear
-- active_count_exists result before this index is reached.
CREATE UNIQUE INDEX IF NOT EXISTS cycle_count_sessions_one_active_location_unique
  ON public.cycle_count_sessions (location_id)
  WHERE status IN ('counting','submitted','rejected');

ALTER TABLE public.cycle_count_lines
  ADD COLUMN IF NOT EXISTS line_kind text NOT NULL DEFAULT 'loose'
    CHECK (line_kind IN ('pallet','loose','legacy')),
  ADD COLUMN IF NOT EXISTS pallet_location_allocation_id uuid
    REFERENCES public.pallet_location_allocations(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS pallet_content_id uuid
    REFERENCES public.pallet_contents(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS system_cartons integer,
  ADD COLUMN IF NOT EXISTS counted_cartons integer,
  ADD COLUMN IF NOT EXISTS spq_snapshot integer;

-- Existing lines are aggregate rows and migrate as loose/unassigned stock.
UPDATE public.cycle_count_lines SET line_kind='legacy' WHERE source_pallet_id IS NOT NULL;
ALTER TABLE public.cycle_count_lines
  DROP CONSTRAINT IF EXISTS cycle_count_lines_session_balance_unique;
CREATE UNIQUE INDEX IF NOT EXISTS cycle_count_lines_session_pallet_allocation_unique
  ON public.cycle_count_lines (session_id, pallet_location_allocation_id)
  WHERE pallet_location_allocation_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS cycle_count_lines_session_loose_balance_unique
  ON public.cycle_count_lines (session_id, balance_id)
  WHERE line_kind = 'loose';
CREATE UNIQUE INDEX IF NOT EXISTS cycle_count_lines_session_pallet_content_unique
  ON public.cycle_count_lines (session_id, pallet_content_id, location_id)
  WHERE pallet_content_id IS NOT NULL;
ALTER TABLE public.cycle_count_lines
  ADD CONSTRAINT cycle_count_lines_pallet_shape_check CHECK (
    (line_kind = 'loose' AND pallet_location_allocation_id IS NULL
      AND pallet_content_id IS NULL AND source_pallet_id IS NULL
      AND system_cartons IS NULL AND counted_cartons IS NULL AND spq_snapshot IS NULL)
    OR (line_kind = 'pallet' AND pallet_location_allocation_id IS NOT NULL
      AND pallet_content_id IS NOT NULL AND source_pallet_id IS NOT NULL
      AND system_cartons IS NOT NULL AND system_cartons >= 0
      AND spq_snapshot IS NOT NULL AND spq_snapshot > 0
      AND (counted_cartons IS NULL OR counted_cartons >= 0))
    OR line_kind = 'legacy'
  );

CREATE TABLE IF NOT EXISTS public.pallet_count_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_count_line_id uuid NOT NULL UNIQUE
    REFERENCES public.cycle_count_lines(id) ON DELETE RESTRICT,
  cycle_count_session_id uuid NOT NULL
    REFERENCES public.cycle_count_sessions(id) ON DELETE RESTRICT,
  pallet_location_allocation_id uuid NOT NULL
    REFERENCES public.pallet_location_allocations(id) ON DELETE RESTRICT,
  pallet_content_id uuid NOT NULL REFERENCES public.pallet_contents(id) ON DELETE RESTRICT,
  pallet_id uuid NOT NULL REFERENCES public.pallets(id) ON DELETE RESTRICT,
  location_id uuid NOT NULL REFERENCES public.locations(id) ON DELETE RESTRICT,
  cartons_delta integer NOT NULL CHECK (cartons_delta <> 0),
  quantity_delta integer NOT NULL,
  spq_snapshot integer NOT NULL CHECK (spq_snapshot > 0),
  actor_user_id uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pallet_count_adjustment_quantity_conserved
    CHECK (quantity_delta = cartons_delta * spq_snapshot)
);
CREATE INDEX IF NOT EXISTS pallet_count_adjustments_pallet_location_idx
  ON public.pallet_count_adjustments (pallet_id, location_id, created_at);
CREATE INDEX IF NOT EXISTS pallet_count_adjustments_content_location_idx
  ON public.pallet_count_adjustments (pallet_content_id, location_id);

ALTER TABLE public.pallet_count_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pallet_count_adjustments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pallet_count_adjustments_read ON public.pallet_count_adjustments;
CREATE POLICY pallet_count_adjustments_read ON public.pallet_count_adjustments FOR SELECT TO authenticated
  USING (rbac_internal.has_permission('cycle_count','view','global')
    OR rbac_internal.has_permission('inventory','read','global'));
DROP POLICY IF EXISTS pallet_count_adjustments_insert ON public.pallet_count_adjustments;
CREATE POLICY pallet_count_adjustments_insert ON public.pallet_count_adjustments FOR INSERT TO authenticated
  WITH CHECK (rbac_internal.has_permission('cycle_count','post','global')
    AND actor_user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.cycle_count_sessions s
      JOIN public.cycle_count_lines cl ON cl.session_id=s.id
      JOIN public.pallet_location_allocations pla ON pla.id=cl.pallet_location_allocation_id
      WHERE s.id=pallet_count_adjustments.cycle_count_session_id AND s.status='approved'
        AND cl.id=pallet_count_adjustments.cycle_count_line_id AND cl.line_kind='pallet'
        AND cl.pallet_content_id=pallet_count_adjustments.pallet_content_id
        AND cl.source_pallet_id=pallet_count_adjustments.pallet_id
        AND cl.location_id=pallet_count_adjustments.location_id
        AND pla.id=pallet_count_adjustments.pallet_location_allocation_id
        AND pla.pallet_content_id=pallet_count_adjustments.pallet_content_id
        AND pla.pallet_uuid=pallet_count_adjustments.pallet_id
        AND pla.location_id=pallet_count_adjustments.location_id
        AND cl.spq_snapshot=pallet_count_adjustments.spq_snapshot
        AND cl.variance=pallet_count_adjustments.quantity_delta));
REVOKE UPDATE, DELETE, TRUNCATE ON public.pallet_count_adjustments FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.pallet_count_adjustments TO authenticated;

CREATE OR REPLACE FUNCTION public.pallet_count_adjustments_immutable_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'pallet count adjustments are append-only' USING ERRCODE='read_only_sql_transaction';
END $$;
REVOKE ALL ON FUNCTION public.pallet_count_adjustments_immutable_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS pallet_count_adjustments_immutable_guard ON public.pallet_count_adjustments;
CREATE TRIGGER pallet_count_adjustments_immutable_guard
  BEFORE UPDATE OR DELETE ON public.pallet_count_adjustments
  FOR EACH ROW EXECUTE FUNCTION public.pallet_count_adjustments_immutable_guard();

CREATE OR REPLACE FUNCTION public.cycle_count_pallet_line_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  current_cartons integer;
  current_status text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'authenticated cycle-count actor is required' USING ERRCODE='insufficient_privilege';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.line_kind='pallet' THEN
      IF to_regclass('public.inbound_pallet_disposition_movements') IS NULL THEN
        SELECT pla.carton_count - COALESCE(m.removed,0) + COALESCE(c.adjusted,0)
          INTO current_cartons
        FROM public.pallet_location_allocations pla
        LEFT JOIN (SELECT pallet_content_id,location_id,sum(cartons_removed)::int removed
          FROM public.pallet_allocation_movements GROUP BY pallet_content_id,location_id) m
          ON m.pallet_content_id=pla.pallet_content_id AND m.location_id=pla.location_id
        LEFT JOIN (SELECT pallet_location_allocation_id,sum(cartons_delta)::int adjusted
          FROM public.pallet_count_adjustments GROUP BY pallet_location_allocation_id) c
          ON c.pallet_location_allocation_id=pla.id
        WHERE pla.id=NEW.pallet_location_allocation_id AND pla.pallet_uuid=NEW.source_pallet_id
          AND pla.pallet_content_id=NEW.pallet_content_id AND pla.lot_id=NEW.lot_id
          AND pla.location_id=NEW.location_id AND pla.spq_snapshot=NEW.spq_snapshot;
      ELSE
        SELECT pla.carton_count - COALESCE(m.removed,0) - COALESCE(ipd.removed,0) + COALESCE(c.adjusted,0)
          INTO current_cartons
        FROM public.pallet_location_allocations pla
        LEFT JOIN (SELECT pallet_content_id,location_id,sum(cartons_removed)::int removed
          FROM public.pallet_allocation_movements GROUP BY pallet_content_id,location_id) m
          ON m.pallet_content_id=pla.pallet_content_id AND m.location_id=pla.location_id
        LEFT JOIN (SELECT pallet_location_allocation_id,sum(cartons_delta)::int adjusted
          FROM public.pallet_count_adjustments GROUP BY pallet_location_allocation_id) c
          ON c.pallet_location_allocation_id=pla.id
        LEFT JOIN (SELECT source_pallet_content_id,source_location_id,sum(carton_count)::int removed
          FROM public.inbound_pallet_disposition_movements GROUP BY source_pallet_content_id,source_location_id) ipd
          ON ipd.source_pallet_content_id=pla.pallet_content_id AND ipd.source_location_id=pla.location_id
        WHERE pla.id=NEW.pallet_location_allocation_id AND pla.pallet_uuid=NEW.source_pallet_id
          AND pla.pallet_content_id=NEW.pallet_content_id AND pla.lot_id=NEW.lot_id
          AND pla.location_id=NEW.location_id AND pla.spq_snapshot=NEW.spq_snapshot;
      END IF;
      IF NOT FOUND OR current_cartons IS DISTINCT FROM NEW.system_cartons
        OR NEW.system_qty <> NEW.system_cartons * NEW.spq_snapshot THEN
        RAISE EXCEPTION 'pallet count snapshot does not match the current allocation' USING ERRCODE='check_violation';
      END IF;
    ELSIF NEW.line_kind='loose' AND (NEW.source_pallet_id IS NOT NULL
      OR NEW.pallet_location_allocation_id IS NOT NULL OR NEW.pallet_content_id IS NOT NULL) THEN
      RAISE EXCEPTION 'loose stock count cannot claim a Pallet ID' USING ERRCODE='check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP='UPDATE' THEN
    IF ROW(NEW.session_id,NEW.balance_id,NEW.item_id,NEW.lot_id,NEW.location_id,NEW.source_pallet_id,
      NEW.line_kind,NEW.pallet_location_allocation_id,NEW.pallet_content_id,NEW.system_qty,
      NEW.balance_version,NEW.system_cartons,NEW.spq_snapshot)
      IS DISTINCT FROM
      ROW(OLD.session_id,OLD.balance_id,OLD.item_id,OLD.lot_id,OLD.location_id,OLD.source_pallet_id,
      OLD.line_kind,OLD.pallet_location_allocation_id,OLD.pallet_content_id,OLD.system_qty,
      OLD.balance_version,OLD.system_cartons,OLD.spq_snapshot) THEN
      RAISE EXCEPTION 'cycle-count snapshot identity is immutable' USING ERRCODE='check_violation';
    END IF;
    IF ROW(NEW.counted_qty,NEW.counted_cartons,NEW.variance)
      IS DISTINCT FROM ROW(OLD.counted_qty,OLD.counted_cartons,OLD.variance) THEN
      IF NOT rbac_internal.has_permission('cycle_count','count','global')
        AND NOT rbac_internal.has_permission('cycle_count','review','global') THEN
        RAISE EXCEPTION 'cycle_count.count or cycle_count.review is required' USING ERRCODE='insufficient_privilege';
      END IF;
      IF NEW.status='counted' AND (NEW.counted_qty IS NULL OR NEW.variance IS DISTINCT FROM NEW.counted_qty - NEW.system_qty
        OR (NEW.line_kind='pallet' AND (NEW.counted_cartons IS NULL
          OR NEW.counted_qty IS DISTINCT FROM NEW.counted_cartons * NEW.spq_snapshot))
        OR (NEW.line_kind<>'pallet' AND NEW.counted_cartons IS NOT NULL)) THEN
        RAISE EXCEPTION 'cycle-count physical quantity and variance must conserve' USING ERRCODE='check_violation';
      END IF;
      IF NEW.counted_by_user_id IS DISTINCT FROM auth.uid() AND NEW.status='counted' THEN
        RAISE EXCEPTION 'counted actor must match the authenticated user' USING ERRCODE='insufficient_privilege';
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'unsupported cycle-count line operation' USING ERRCODE='check_violation';
END $$;
ALTER FUNCTION public.cycle_count_pallet_line_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.cycle_count_pallet_line_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS cycle_count_pallet_line_guard ON public.cycle_count_lines;
CREATE TRIGGER cycle_count_pallet_line_guard
  BEFORE INSERT OR UPDATE ON public.cycle_count_lines
  FOR EACH ROW EXECUTE FUNCTION public.cycle_count_pallet_line_guard();

COMMENT ON TABLE public.pallet_count_adjustments IS
  'Append-only signed carton and base-unit variance per Pallet ID allocation. Aggregate lot/location quantity is updated in the same cycle-count transaction.';
COMMIT;

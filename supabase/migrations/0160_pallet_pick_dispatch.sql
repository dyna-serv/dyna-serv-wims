-- specs/23-carton-level-traceability: source-pallet allocation and outbound
-- Pallet ID manifests. Physical quantity evidence is pallet + item/lot + qty.
-- This migration is additive and must be verified against PostgreSQL/RLS
-- before deployment.

ALTER TABLE public.pallet_contents
  ADD COLUMN remaining_carton_count integer NOT NULL DEFAULT 0,
  ADD COLUMN remaining_quantity integer NOT NULL DEFAULT 0;
-- Backfill immutable manifest metadata without firing operational guards.
ALTER TABLE public.pallet_contents DISABLE TRIGGER USER;
UPDATE public.pallet_contents
  SET remaining_carton_count = carton_count, remaining_quantity = quantity;
ALTER TABLE public.pallet_contents ENABLE TRIGGER USER;
ALTER TABLE public.pallet_contents
  ALTER COLUMN remaining_carton_count SET NOT NULL,
  ALTER COLUMN remaining_quantity SET NOT NULL,
  ADD CONSTRAINT pallet_contents_remaining_nonnegative CHECK (remaining_carton_count >= 0 AND remaining_quantity >= 0),
  ADD CONSTRAINT pallet_contents_remaining_matches_spq CHECK (remaining_quantity = remaining_carton_count * spq_snapshot);
ALTER TABLE public.pallet_events DROP CONSTRAINT IF EXISTS pallet_events_type_check;
ALTER TABLE public.pallet_events ADD CONSTRAINT pallet_events_type_check
  CHECK (event_type IN ('received','label_reprinted','split','breakout','placed','released','picked','outbound_manifest_created','outbound_manifest_verified','dispatched'));
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.pallet_contents_pick_decrement_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.remaining_carton_count := NEW.carton_count;
    NEW.remaining_quantity := NEW.quantity;
    RETURN NEW;
  END IF;
  IF current_setting('app.pallet_pick_commit', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'pallet contents may be decremented only inside the audited pick transaction' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF (NEW.pallet_id, NEW.wrr_item_id, NEW.item_id, NEW.lot_id, NEW.carton_count, NEW.quantity, NEW.spq_snapshot, NEW.created_at)
     IS DISTINCT FROM
     (OLD.pallet_id, OLD.wrr_item_id, OLD.item_id, OLD.lot_id, OLD.carton_count, OLD.quantity, OLD.spq_snapshot, OLD.created_at) THEN
    RAISE EXCEPTION 'received pallet manifest rows are immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.remaining_carton_count > OLD.remaining_carton_count OR NEW.remaining_quantity > OLD.remaining_quantity
     OR NEW.remaining_carton_count * OLD.spq_snapshot <> NEW.remaining_quantity THEN
    RAISE EXCEPTION 'remaining pallet contents may only decrease in whole SPQ quantities' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT rbac_internal.has_permission('pick_list','execute','global') THEN
    RAISE EXCEPTION 'pick_list.execute is required to decrement picked pallet quantity' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER pallet_contents_pick_decrement_validate
  BEFORE INSERT OR UPDATE ON public.pallet_contents
  FOR EACH ROW EXECUTE FUNCTION public.pallet_contents_pick_decrement_guard();
CREATE POLICY pallet_contents_pick_update ON public.pallet_contents
  FOR UPDATE TO authenticated USING (rbac_internal.has_permission('pick_list','execute','global'))
  WITH CHECK (rbac_internal.has_permission('pick_list','execute','global'));
CREATE POLICY pallet_contents_pick_select ON public.pallet_contents
  FOR SELECT TO authenticated USING (
    rbac_internal.has_permission('pick_list','execute','global')
    OR rbac_internal.has_permission('dispatch','execute','global')
  );
GRANT UPDATE ON public.pallet_contents TO authenticated;
CREATE POLICY pallet_events_pick_dispatch_insert ON public.pallet_events
  FOR INSERT TO authenticated WITH CHECK (
    actor_user_id = auth.uid() AND (
      rbac_internal.has_permission('pick_list','execute','global')
      OR rbac_internal.has_permission('dispatch','execute','global')
    )
  );
--> statement-breakpoint

CREATE TABLE public.pick_list_pallet_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pick_list_item_id uuid NOT NULL REFERENCES public.pick_list_items(id) ON DELETE RESTRICT,
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  lot_id uuid NOT NULL REFERENCES public.lots(id) ON DELETE RESTRICT,
  location_id uuid NOT NULL REFERENCES public.locations(id) ON DELETE RESTRICT,
  source_pallet_id uuid NOT NULL REFERENCES public.pallets(id) ON DELETE RESTRICT,
  allocated_qty integer NOT NULL CHECK (allocated_qty > 0),
  carton_count integer NOT NULL CHECK (carton_count > 0),
  spq_snapshot integer NOT NULL CHECK (spq_snapshot > 0),
  picked_qty integer NOT NULL DEFAULT 0 CHECK (picked_qty >= 0 AND picked_qty <= allocated_qty),
  status text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved','partially_picked','picked','short','released','dispatched')),
  alternate_reason text,
  approval_request_id uuid,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by uuid NOT NULL REFERENCES public.user_profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pick_list_pallet_allocations_line_source_unique UNIQUE (pick_list_item_id, source_pallet_id, lot_id, location_id)
);
--> statement-breakpoint

CREATE INDEX pick_list_pallet_allocations_active_source_idx
  ON public.pick_list_pallet_allocations (source_pallet_id, lot_id, location_id)
  WHERE status IN ('reserved','partially_picked','picked','short');
--> statement-breakpoint
CREATE INDEX pick_list_pallet_allocations_line_idx
  ON public.pick_list_pallet_allocations (pick_list_item_id, status);
--> statement-breakpoint

CREATE TABLE public.dispatch_pallet_manifests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pick_list_id uuid NOT NULL REFERENCES public.pick_lists(id) ON DELETE RESTRICT,
  pallet_id uuid NOT NULL UNIQUE REFERENCES public.pallets(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'staged' CHECK (status IN ('staged','verified','dispatched','void')),
  client_request_id uuid NOT NULL UNIQUE,
  created_by uuid NOT NULL REFERENCES public.user_profiles(id),
  dispatched_by uuid REFERENCES public.user_profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  dispatched_at timestamptz
);
--> statement-breakpoint

CREATE INDEX dispatch_pallet_manifests_pick_list_idx
  ON public.dispatch_pallet_manifests (pick_list_id, status, created_at);
--> statement-breakpoint

CREATE TABLE public.dispatch_pallet_contents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  manifest_id uuid NOT NULL REFERENCES public.dispatch_pallet_manifests(id) ON DELETE RESTRICT,
  allocation_id uuid NOT NULL REFERENCES public.pick_list_pallet_allocations(id) ON DELETE RESTRICT,
  pick_list_item_id uuid NOT NULL REFERENCES public.pick_list_items(id) ON DELETE RESTRICT,
  source_pallet_id uuid NOT NULL REFERENCES public.pallets(id) ON DELETE RESTRICT,
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  lot_id uuid NOT NULL REFERENCES public.lots(id) ON DELETE RESTRICT,
  source_location_id uuid NOT NULL REFERENCES public.locations(id) ON DELETE RESTRICT,
  carton_count integer NOT NULL CHECK (carton_count > 0),
  quantity integer NOT NULL CHECK (quantity > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dispatch_pallet_contents_allocation_unique UNIQUE (manifest_id, allocation_id)
);
--> statement-breakpoint

CREATE INDEX dispatch_pallet_contents_manifest_idx ON public.dispatch_pallet_contents (manifest_id);
CREATE INDEX dispatch_pallet_contents_source_idx ON public.dispatch_pallet_contents (source_pallet_id, lot_id, source_location_id);
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.pick_list_pallet_allocation_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  pick_row public.pick_list_items%ROWTYPE;
  pallet_row public.pallets%ROWTYPE;
  manifest_qty integer;
  reserved_qty integer;
BEGIN
  IF NEW.allocated_qty <> NEW.carton_count * NEW.spq_snapshot THEN
    RAISE EXCEPTION 'allocated quantity must match carton count and the frozen SPQ' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO pick_row FROM public.pick_list_items WHERE id = NEW.pick_list_item_id FOR UPDATE;
  IF NOT FOUND OR pick_row.item_id <> NEW.item_id OR pick_row.lot_id <> NEW.lot_id OR pick_row.location_id <> NEW.location_id THEN
    RAISE EXCEPTION 'pallet allocation does not match its committed item, lot, or location line' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO pallet_row FROM public.pallets WHERE id = NEW.source_pallet_id FOR UPDATE;
  IF NOT FOUND OR pallet_row.status <> 'active' OR pallet_row.location_id <> NEW.location_id THEN
    RAISE EXCEPTION 'source pallet is unavailable at the allocated location' USING ERRCODE = 'check_violation';
  END IF;
  SELECT COALESCE(sum(pc.remaining_quantity),0)::integer INTO manifest_qty
    FROM public.pallet_contents pc
    WHERE pc.pallet_id = NEW.source_pallet_id AND pc.item_id = NEW.item_id AND pc.lot_id = NEW.lot_id;
  SELECT COALESCE(sum(a.allocated_qty - a.picked_qty),0)::integer INTO reserved_qty
    FROM public.pick_list_pallet_allocations a
    WHERE a.source_pallet_id = NEW.source_pallet_id AND a.item_id = NEW.item_id AND a.lot_id = NEW.lot_id
      AND a.location_id = NEW.location_id AND a.status IN ('reserved','partially_picked','picked','short');
  IF reserved_qty + NEW.allocated_qty > manifest_qty THEN
    RAISE EXCEPTION 'source pallet quantity is already reserved or no longer available' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER pick_list_pallet_allocation_validate
  BEFORE INSERT ON public.pick_list_pallet_allocations
  FOR EACH ROW EXECUTE FUNCTION public.pick_list_pallet_allocation_guard();
--> statement-breakpoint

-- Clients may update only the pick result fields. They cannot rewrite the
-- demand, source, allocation size, or creator after reservation.
CREATE OR REPLACE FUNCTION public.pick_list_pallet_allocation_update_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF (NEW.pick_list_item_id, NEW.item_id, NEW.lot_id, NEW.location_id, NEW.source_pallet_id,
      NEW.allocated_qty, NEW.carton_count, NEW.spq_snapshot, NEW.created_by, NEW.created_at)
     IS DISTINCT FROM
     (OLD.pick_list_item_id, OLD.item_id, OLD.lot_id, OLD.location_id, OLD.source_pallet_id,
      OLD.allocated_qty, OLD.carton_count, OLD.spq_snapshot, OLD.created_by, OLD.created_at) THEN
    RAISE EXCEPTION 'pallet allocation source and reserved quantity are immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.picked_qty < OLD.picked_qty OR NEW.picked_qty > OLD.allocated_qty
     OR NEW.version <> OLD.version + 1
     OR NEW.status NOT IN ('reserved','partially_picked','picked','short','released','dispatched') THEN
    RAISE EXCEPTION 'invalid pallet allocation progress transition' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT ((OLD.status = 'reserved' AND NEW.status IN ('partially_picked','picked','short','released'))
       OR (OLD.status = 'partially_picked' AND NEW.status IN ('partially_picked','picked','short','released'))
       OR (OLD.status = 'short' AND NEW.status IN ('short','released'))
       OR (OLD.status = 'picked' AND NEW.status = 'dispatched')
       OR (OLD.status = NEW.status AND OLD.picked_qty = NEW.picked_qty)) THEN
    RAISE EXCEPTION 'invalid pallet allocation status transition' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER pick_list_pallet_allocation_update_validate
  BEFORE UPDATE ON public.pick_list_pallet_allocations
  FOR EACH ROW EXECUTE FUNCTION public.pick_list_pallet_allocation_update_guard();
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.dispatch_pallet_content_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  alloc public.pick_list_pallet_allocations%ROWTYPE;
  manifest public.dispatch_pallet_manifests%ROWTYPE;
  prior_qty integer;
  prior_cartons integer;
BEGIN
  SELECT * INTO manifest FROM public.dispatch_pallet_manifests WHERE id = NEW.manifest_id FOR UPDATE;
  IF manifest.id IS NULL THEN
    RAISE EXCEPTION 'outbound manifest does not exist' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO alloc FROM public.pick_list_pallet_allocations WHERE id = NEW.allocation_id FOR UPDATE;
  IF alloc.id IS NULL OR manifest.status <> 'staged' OR manifest.pick_list_id <> (SELECT p.pick_list_id FROM public.pick_list_items p WHERE p.id = NEW.pick_list_item_id)
     OR alloc.pick_list_item_id <> NEW.pick_list_item_id OR alloc.source_pallet_id <> NEW.source_pallet_id
     OR alloc.item_id <> NEW.item_id OR alloc.lot_id <> NEW.lot_id OR alloc.location_id <> NEW.source_location_id
     OR alloc.status <> 'picked' THEN
    RAISE EXCEPTION 'outbound manifest row does not match a picked allocation' USING ERRCODE = 'check_violation';
  END IF;
  SELECT COALESCE(sum(c.quantity),0)::integer, COALESCE(sum(c.carton_count),0)::integer
    INTO prior_qty, prior_cartons FROM public.dispatch_pallet_contents c
    JOIN public.dispatch_pallet_manifests m ON m.id = c.manifest_id
    WHERE c.allocation_id = NEW.allocation_id AND m.status <> 'void';
  IF NEW.quantity <> NEW.carton_count * alloc.spq_snapshot OR prior_qty + NEW.quantity > alloc.picked_qty
     OR prior_cartons + NEW.carton_count > alloc.carton_count THEN
    RAISE EXCEPTION 'outbound manifest exceeds the confirmed picked allocation' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.dispatch_pallet_manifest_update_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  content_count integer;
  allocation_count integer;
  mismatched_count integer;
BEGIN
  IF (NEW.pick_list_id, NEW.pallet_id, NEW.client_request_id, NEW.created_by, NEW.created_at)
     IS DISTINCT FROM
     (OLD.pick_list_id, OLD.pallet_id, OLD.client_request_id, OLD.created_by, OLD.created_at) THEN
    RAISE EXCEPTION 'outbound manifest identity and ownership are immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT ((OLD.status = 'staged' AND NEW.status IN ('verified','void'))
       OR (OLD.status = 'verified' AND NEW.status = 'dispatched' AND NEW.dispatched_at IS NOT NULL)) THEN
    RAISE EXCEPTION 'invalid outbound manifest state transition' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status = 'verified' THEN
    SELECT count(*), count(DISTINCT c.allocation_id), count(*) FILTER (WHERE a.status <> 'picked' OR c.quantity <> a.picked_qty OR c.carton_count * a.spq_snapshot <> c.quantity)
      INTO content_count, allocation_count, mismatched_count
      FROM public.dispatch_pallet_contents c
      JOIN public.pick_list_pallet_allocations a ON a.id = c.allocation_id
      WHERE c.manifest_id = NEW.id;
    IF content_count = 0 OR allocation_count <> content_count OR mismatched_count > 0 THEN
      RAISE EXCEPTION 'outbound pallet manifest does not reconcile to picked source allocations' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.status = 'dispatched' AND current_setting('app.pallet_dispatch_commit', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'dispatch pallet status may change only inside the atomic dispatch transaction' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER dispatch_pallet_manifest_update_validate
  BEFORE UPDATE ON public.dispatch_pallet_manifests
  FOR EACH ROW EXECUTE FUNCTION public.dispatch_pallet_manifest_update_guard();
--> statement-breakpoint
CREATE TRIGGER dispatch_pallet_contents_validate
  BEFORE INSERT ON public.dispatch_pallet_contents
  FOR EACH ROW EXECUTE FUNCTION public.dispatch_pallet_content_guard();
--> statement-breakpoint

-- Immutable content rows: changes require voiding a staged manifest and
-- creating a new audited manifest before dispatch.
CREATE OR REPLACE FUNCTION public.dispatch_pallet_contents_immutable_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'dispatch pallet content rows are immutable; void and rebuild the staged manifest'
    USING ERRCODE = 'check_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER dispatch_pallet_contents_immutable
  BEFORE UPDATE OR DELETE ON public.dispatch_pallet_contents
  FOR EACH ROW EXECUTE FUNCTION public.dispatch_pallet_contents_immutable_guard();
--> statement-breakpoint

ALTER TABLE public.pick_list_pallet_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pick_list_pallet_allocations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.dispatch_pallet_manifests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispatch_pallet_manifests FORCE ROW LEVEL SECURITY;
ALTER TABLE public.dispatch_pallet_contents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dispatch_pallet_contents FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

CREATE POLICY pick_list_pallet_allocations_select ON public.pick_list_pallet_allocations
  FOR SELECT TO authenticated USING (
    rbac_internal.has_permission('pick_list','read','global')
    OR rbac_internal.has_permission('pick_list','execute','global')
    OR rbac_internal.has_permission('dispatch','execute','global')
    OR rbac_internal.has_permission('inventory','read','global')
  );
CREATE POLICY pick_list_pallet_allocations_insert ON public.pick_list_pallet_allocations
  FOR INSERT TO authenticated WITH CHECK (
    rbac_internal.has_permission('pick_list','execute','global') AND created_by = auth.uid()
  );
CREATE POLICY pick_list_pallet_allocations_update ON public.pick_list_pallet_allocations
  FOR UPDATE TO authenticated USING (
    rbac_internal.has_permission('pick_list','execute','global') OR rbac_internal.has_permission('dispatch','execute','global')
  ) WITH CHECK (
    rbac_internal.has_permission('pick_list','execute','global') OR rbac_internal.has_permission('dispatch','execute','global')
  );
--> statement-breakpoint

CREATE POLICY dispatch_pallet_manifests_select ON public.dispatch_pallet_manifests
  FOR SELECT TO authenticated USING (
    rbac_internal.has_permission('pick_list','read','global')
    OR rbac_internal.has_permission('pick_list','execute','global')
    OR rbac_internal.has_permission('dispatch','execute','global')
    OR rbac_internal.has_permission('inventory','read','global')
  );
CREATE POLICY dispatch_pallet_manifests_insert ON public.dispatch_pallet_manifests
  FOR INSERT TO authenticated WITH CHECK (
    rbac_internal.has_permission('pick_list','execute','global') AND created_by = auth.uid() AND status = 'staged'
  );
CREATE POLICY dispatch_pallet_manifests_update ON public.dispatch_pallet_manifests
  FOR UPDATE TO authenticated USING (
    rbac_internal.has_permission('dispatch','execute','global')
  ) WITH CHECK (rbac_internal.has_permission('dispatch','execute','global'));
--> statement-breakpoint

CREATE POLICY dispatch_pallet_contents_select ON public.dispatch_pallet_contents
  FOR SELECT TO authenticated USING (
    rbac_internal.has_permission('pick_list','read','global')
    OR rbac_internal.has_permission('dispatch','execute','global')
    OR rbac_internal.has_permission('inventory','read','global')
  );
CREATE POLICY dispatch_pallet_contents_insert ON public.dispatch_pallet_contents
  FOR INSERT TO authenticated WITH CHECK (
    rbac_internal.has_permission('pick_list','execute','global') AND EXISTS (
      SELECT 1 FROM public.dispatch_pallet_manifests m WHERE m.id = manifest_id AND m.status = 'staged'
    )
  );
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.outbound_pallet_consumption_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF OLD.status = 'active' AND NEW.status = 'consumed'
     AND EXISTS (SELECT 1 FROM public.dispatch_pallet_manifests m WHERE m.pallet_id = OLD.id)
     AND current_setting('app.pallet_dispatch_commit', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'outbound pallet may be consumed only inside the atomic dispatch transaction' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER outbound_pallet_consumption_validate
  BEFORE UPDATE ON public.pallets
  FOR EACH ROW EXECUTE FUNCTION public.outbound_pallet_consumption_guard();
--> statement-breakpoint

-- Outbound Pallet IDs are created by authorized pick/dispatch server commands.
DROP POLICY IF EXISTS pallets_insert ON public.pallets;
CREATE POLICY pallets_insert ON public.pallets FOR INSERT TO authenticated
  WITH CHECK (
    (rbac_internal.has_permission('receiving','confirm','global')
      OR rbac_internal.has_permission('pick_list','execute','global')
      OR rbac_internal.has_permission('dispatch','execute','global'))
    AND status = 'active'
  );
--> statement-breakpoint

REVOKE ALL ON public.pick_list_pallet_allocations, public.dispatch_pallet_manifests, public.dispatch_pallet_contents FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.pick_list_pallet_allocations TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.dispatch_pallet_manifests TO authenticated;
GRANT SELECT, INSERT ON public.dispatch_pallet_contents TO authenticated;
--> statement-breakpoint

COMMENT ON TABLE public.pick_list_pallet_allocations IS 'Reserved source pallet quantities under a customer item code pick-list line; no physical carton identity.';
COMMENT ON TABLE public.dispatch_pallet_manifests IS 'Outbound Pallet ID manifests tied to pick lists and dispatch status.';
COMMENT ON TABLE public.dispatch_pallet_contents IS 'Immutable outbound pallet item/lot/source allocation rows.';
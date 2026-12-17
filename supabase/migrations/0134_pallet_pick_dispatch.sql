-- Pallet-only pick, outbound manifest attestation, and pause/resume audit.
-- Keeps historical carton columns/data but prevents new physical carton IDs.
BEGIN;

ALTER TABLE public.inventory_units ALTER COLUMN carton_id DROP NOT NULL;
COMMENT ON COLUMN public.inventory_units.carton_id IS
  'Legacy physical-label identifier, retained for historical audit only. New rows must leave this NULL; current operator identity is Pallet ID.';

-- Retire the former per-item carton scanning mode. Keep the columns for
-- compatibility, but normalize existing rows and enforce pallet-only going forward.
ALTER TABLE public.items DROP CONSTRAINT IF EXISTS items_scan_mode_valid;
UPDATE public.items SET scan_mode = 'pallet' WHERE scan_mode IS DISTINCT FROM 'pallet';
ALTER TABLE public.items ADD CONSTRAINT items_scan_mode_valid CHECK (scan_mode = 'pallet');
COMMENT ON COLUMN public.items.scan_mode IS
  'Compatibility field. Physical identity is pallet-only; items use pallet mode.';

ALTER TABLE public.receiving_lot_groups DROP CONSTRAINT IF EXISTS receiving_lot_groups_scan_mode_valid;
UPDATE public.receiving_lot_groups SET scan_mode = 'pallet' WHERE scan_mode IS DISTINCT FROM 'pallet';
ALTER TABLE public.receiving_lot_groups ADD CONSTRAINT receiving_lot_groups_scan_mode_valid CHECK (scan_mode = 'pallet');

CREATE OR REPLACE FUNCTION public.inventory_units_no_new_carton_identity()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.carton_id IS NOT NULL THEN
    RAISE EXCEPTION 'new carton identifiers are retired; use the Pallet ID QR'
      USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.carton_id IS DISTINCT FROM OLD.carton_id THEN
    RAISE EXCEPTION 'historical carton identifiers are immutable and cannot be assigned to new stock'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.inventory_units_no_new_carton_identity() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS inventory_units_no_new_carton_identity ON public.inventory_units;
CREATE TRIGGER inventory_units_no_new_carton_identity
  BEFORE INSERT OR UPDATE ON public.inventory_units
  FOR EACH ROW EXECUTE FUNCTION public.inventory_units_no_new_carton_identity();

ALTER TABLE public.pick_lists
  ADD COLUMN IF NOT EXISTS paused_at timestamptz,
  ADD COLUMN IF NOT EXISTS paused_by_user_id uuid REFERENCES public.user_profiles(id),
  ADD COLUMN IF NOT EXISTS pause_reason text,
  ADD COLUMN IF NOT EXISTS paused_phase text,
  ADD COLUMN IF NOT EXISTS pause_progress jsonb,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS approved_by_user_id uuid REFERENCES public.user_profiles(id);

CREATE TABLE IF NOT EXISTS public.pallet_pick_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pick_list_item_id uuid NOT NULL REFERENCES public.pick_list_items(id) ON DELETE RESTRICT,
  source_pallet_id uuid NOT NULL REFERENCES public.pallets(id) ON DELETE RESTRICT,
  pallet_content_id uuid NOT NULL REFERENCES public.pallet_contents(id) ON DELETE RESTRICT,
  source_location_id uuid NOT NULL REFERENCES public.locations(id) ON DELETE RESTRICT,
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  lot_id uuid NOT NULL REFERENCES public.lots(id) ON DELETE RESTRICT,
  item_code_snapshot text NOT NULL,
  lot_number_snapshot text NOT NULL,
  source_pallet_id_snapshot text NOT NULL,
  location_label_snapshot text NOT NULL,
  spq_snapshot integer NOT NULL CHECK (spq_snapshot > 0),
  cartons_reserved integer NOT NULL CHECK (cartons_reserved > 0),
  quantity_reserved integer NOT NULL CHECK (quantity_reserved > 0),
  cartons_picked integer NOT NULL DEFAULT 0 CHECK (cartons_picked >= 0),
  quantity_picked integer NOT NULL DEFAULT 0 CHECK (quantity_picked >= 0),
  status text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved','picked','short','voided','dispatched')),
  reserved_by_user_id uuid NOT NULL REFERENCES public.user_profiles(id),
  picked_by_user_id uuid REFERENCES public.user_profiles(id),
  picked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pallet_pick_allocation_spq_conservation CHECK (
    quantity_reserved = cartons_reserved * spq_snapshot
    AND quantity_picked = cartons_picked * spq_snapshot
    AND cartons_picked <= cartons_reserved
    AND quantity_picked <= quantity_reserved
  ),
  CONSTRAINT pallet_pick_allocation_source_unique UNIQUE
    (pick_list_item_id, pallet_content_id, source_location_id)
);
CREATE INDEX IF NOT EXISTS pallet_pick_allocations_list_status_idx
  ON public.pallet_pick_allocations (pick_list_item_id, status);
CREATE INDEX IF NOT EXISTS pallet_pick_allocations_source_idx
  ON public.pallet_pick_allocations (source_pallet_id, source_location_id, status);

CREATE TABLE IF NOT EXISTS public.pick_list_lifecycle_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pick_list_id uuid NOT NULL REFERENCES public.pick_lists(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN ('approved','paused','resumed','cancelled','draft_revised','pick_confirmed','pick_short','manifest_created','manifest_verified','dispatched','alternate_pick_requested','alternate_pick_approved','alternate_pick_rejected')),
  reason text,
  phase text,
  progress jsonb NOT NULL DEFAULT '{}'::jsonb,
  actor_user_id uuid NOT NULL REFERENCES public.user_profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pick_list_lifecycle_events_timeline_idx
  ON public.pick_list_lifecycle_events (pick_list_id, created_at);

CREATE TABLE IF NOT EXISTS public.outbound_pallet_manifests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_request_id uuid NOT NULL UNIQUE,
  pick_list_id uuid NOT NULL REFERENCES public.pick_lists(id) ON DELETE RESTRICT,
  pallet_id uuid NOT NULL UNIQUE REFERENCES public.pallets(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','frozen','verified','dispatched','void')),
  created_by_user_id uuid NOT NULL REFERENCES public.user_profiles(id),
  frozen_by_user_id uuid REFERENCES public.user_profiles(id),
  frozen_at timestamptz,
  verified_by_user_id uuid REFERENCES public.user_profiles(id),
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS outbound_pallet_manifests_list_idx
  ON public.outbound_pallet_manifests (pick_list_id, status);

CREATE TABLE IF NOT EXISTS public.outbound_pallet_manifest_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  manifest_id uuid NOT NULL REFERENCES public.outbound_pallet_manifests(id) ON DELETE RESTRICT,
  pick_list_item_id uuid NOT NULL REFERENCES public.pick_list_items(id) ON DELETE RESTRICT,
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  lot_id uuid NOT NULL REFERENCES public.lots(id) ON DELETE RESTRICT,
  item_code_snapshot text NOT NULL,
  lot_number_snapshot text NOT NULL,
  cartons_expected integer NOT NULL CHECK (cartons_expected > 0),
  quantity_expected integer NOT NULL CHECK (quantity_expected > 0),
  spq_snapshot integer NOT NULL CHECK (spq_snapshot > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT outbound_manifest_line_quantity_conserved CHECK
    (quantity_expected = cartons_expected * spq_snapshot),
  CONSTRAINT outbound_manifest_line_key UNIQUE (manifest_id, pick_list_item_id)
);

CREATE TABLE IF NOT EXISTS public.outbound_pallet_manifest_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  manifest_line_id uuid NOT NULL REFERENCES public.outbound_pallet_manifest_lines(id) ON DELETE RESTRICT,
  pallet_pick_allocation_id uuid NOT NULL REFERENCES public.pallet_pick_allocations(id) ON DELETE RESTRICT,
  cartons integer NOT NULL CHECK (cartons > 0),
  quantity integer NOT NULL CHECK (quantity > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT outbound_manifest_source_unique UNIQUE (manifest_line_id, pallet_pick_allocation_id)
);
CREATE INDEX IF NOT EXISTS outbound_manifest_source_allocation_idx
  ON public.outbound_pallet_manifest_sources (pallet_pick_allocation_id);

-- One counted row for every expected or physically discovered item/lot. An
-- unexpected pair uses expected_quantity=0 and remains a dispatch blocker.
CREATE TABLE IF NOT EXISTS public.outbound_pallet_observations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  manifest_id uuid NOT NULL REFERENCES public.outbound_pallet_manifests(id) ON DELETE RESTRICT,
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  lot_id uuid NOT NULL REFERENCES public.lots(id) ON DELETE RESTRICT,
  item_code_snapshot text NOT NULL,
  lot_number_snapshot text NOT NULL,
  cartons_expected integer NOT NULL DEFAULT 0 CHECK (cartons_expected >= 0),
  quantity_expected integer NOT NULL DEFAULT 0 CHECK (quantity_expected >= 0),
  cartons_observed integer NOT NULL CHECK (cartons_observed >= 0),
  quantity_observed integer NOT NULL CHECK (quantity_observed >= 0),
  condition text NOT NULL CHECK (condition IN ('good','damaged','missing','extra')),
  counted_by_user_id uuid NOT NULL REFERENCES public.user_profiles(id),
  counted_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT outbound_observation_key UNIQUE (manifest_id, item_id, lot_id)
);

CREATE TABLE IF NOT EXISTS public.outbound_pallet_observation_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  observation_id uuid NOT NULL REFERENCES public.outbound_pallet_observations(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN ('initial_count','recount')),
  previous_observation jsonb,
  current_observation jsonb NOT NULL,
  reason text,
  actor_user_id uuid NOT NULL REFERENCES public.user_profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS outbound_observation_events_timeline_idx
  ON public.outbound_pallet_observation_events (observation_id, created_at);

-- Frozen outbound manifests and their contents are audit evidence. Permit only
-- the lifecycle status transitions and append-only physical recount evidence.
CREATE OR REPLACE FUNCTION public.guard_outbound_manifest_update()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'outbound pallet manifests are retained for audit';
  END IF;
  IF (NEW.id, NEW.client_request_id, NEW.pick_list_id, NEW.pallet_id, NEW.created_by_user_id, NEW.created_at)
     IS DISTINCT FROM
     (OLD.id, OLD.client_request_id, OLD.pick_list_id, OLD.pallet_id, OLD.created_by_user_id, OLD.created_at) THEN
    RAISE EXCEPTION 'outbound pallet manifest identity is immutable';
  END IF;
  IF NOT (
    (OLD.status = 'draft' AND NEW.status IN ('frozen','void')) OR
    (OLD.status = 'frozen' AND NEW.status IN ('verified','void')) OR
    (OLD.status = 'verified' AND NEW.status IN ('frozen','dispatched'))
  ) THEN
    RAISE EXCEPTION 'invalid outbound manifest status transition';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_outbound_manifest_update() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS outbound_manifest_update_guard ON public.outbound_pallet_manifests;
CREATE TRIGGER outbound_manifest_update_guard
  BEFORE UPDATE OR DELETE ON public.outbound_pallet_manifests
  FOR EACH ROW EXECUTE FUNCTION public.guard_outbound_manifest_update();

CREATE OR REPLACE FUNCTION public.guard_outbound_manifest_child()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE v_manifest_status text;
BEGIN
  IF TG_OP = 'DELETE' OR TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'outbound manifest lines and sources are immutable';
  END IF;
  SELECT status INTO v_manifest_status FROM public.outbound_pallet_manifests WHERE id = NEW.manifest_id;
  IF v_manifest_status <> 'draft' THEN
    RAISE EXCEPTION 'manifest contents can only be added while the manifest is draft';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_outbound_manifest_child() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS outbound_manifest_lines_guard ON public.outbound_pallet_manifest_lines;
CREATE TRIGGER outbound_manifest_lines_guard BEFORE INSERT OR UPDATE OR DELETE ON public.outbound_pallet_manifest_lines
  FOR EACH ROW EXECUTE FUNCTION public.guard_outbound_manifest_child();
DROP TRIGGER IF EXISTS outbound_manifest_sources_guard ON public.outbound_pallet_manifest_sources;
CREATE TRIGGER outbound_manifest_sources_guard BEFORE INSERT OR UPDATE OR DELETE ON public.outbound_pallet_manifest_sources
  FOR EACH ROW EXECUTE FUNCTION public.guard_outbound_manifest_child();

ALTER TABLE public.pallet_pick_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pallet_pick_allocations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.pick_list_lifecycle_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pick_list_lifecycle_events FORCE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_pallet_manifests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_pallet_manifests FORCE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_pallet_manifest_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_pallet_manifest_lines FORCE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_pallet_manifest_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_pallet_manifest_sources FORCE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_pallet_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_pallet_observations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_pallet_observation_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_pallet_observation_events FORCE ROW LEVEL SECURITY;

CREATE POLICY pallet_pick_allocations_read ON public.pallet_pick_allocations
  FOR SELECT TO authenticated USING (
    rbac_internal.has_permission('pick_list','read','global') OR rbac_internal.has_permission('dispatch','read','global')
  );
CREATE POLICY pallet_pick_allocations_insert ON public.pallet_pick_allocations
  FOR INSERT TO authenticated WITH CHECK (reserved_by_user_id = auth.uid() AND
    (rbac_internal.has_permission('pick_list','execute','global') OR rbac_internal.has_permission('dispatch','execute','global')));
CREATE POLICY pallet_pick_allocations_update ON public.pallet_pick_allocations
  FOR UPDATE TO authenticated USING (
    rbac_internal.has_permission('pick_list','execute','global') OR rbac_internal.has_permission('dispatch','execute','global')
  ) WITH CHECK (
    rbac_internal.has_permission('pick_list','execute','global') OR rbac_internal.has_permission('dispatch','execute','global')
  );
CREATE POLICY pick_list_lifecycle_events_read ON public.pick_list_lifecycle_events
  FOR SELECT TO authenticated USING (
    rbac_internal.has_permission('pick_list','read','global') OR rbac_internal.has_permission('dispatch','read','global')
  );
CREATE POLICY pick_list_lifecycle_events_insert ON public.pick_list_lifecycle_events
  FOR INSERT TO authenticated WITH CHECK (
    actor_user_id = auth.uid() AND (rbac_internal.has_permission('pick_list','execute','global') OR rbac_internal.has_permission('dispatch','execute','global'))
  );
CREATE POLICY outbound_pallet_manifests_read ON public.outbound_pallet_manifests
  FOR SELECT TO authenticated USING (
    rbac_internal.has_permission('pick_list','read','global') OR rbac_internal.has_permission('dispatch','read','global')
  );
CREATE POLICY outbound_pallet_manifests_insert ON public.outbound_pallet_manifests
  FOR INSERT TO authenticated WITH CHECK (created_by_user_id = auth.uid() AND rbac_internal.has_permission('dispatch','execute','global'));
CREATE POLICY outbound_pallet_manifests_update ON public.outbound_pallet_manifests
  FOR UPDATE TO authenticated USING (rbac_internal.has_permission('dispatch','execute','global'))
  WITH CHECK (rbac_internal.has_permission('dispatch','execute','global'));
CREATE POLICY outbound_pallet_manifest_lines_read ON public.outbound_pallet_manifest_lines
  FOR SELECT TO authenticated USING (rbac_internal.has_permission('pick_list','read','global') OR rbac_internal.has_permission('dispatch','read','global'));
CREATE POLICY outbound_pallet_manifest_lines_insert ON public.outbound_pallet_manifest_lines
  FOR INSERT TO authenticated WITH CHECK (rbac_internal.has_permission('dispatch','execute','global'));
CREATE POLICY outbound_pallet_manifest_sources_read ON public.outbound_pallet_manifest_sources
  FOR SELECT TO authenticated USING (rbac_internal.has_permission('pick_list','read','global') OR rbac_internal.has_permission('dispatch','read','global'));
CREATE POLICY outbound_pallet_manifest_sources_insert ON public.outbound_pallet_manifest_sources
  FOR INSERT TO authenticated WITH CHECK (rbac_internal.has_permission('dispatch','execute','global'));
CREATE POLICY outbound_pallet_observations_read ON public.outbound_pallet_observations
  FOR SELECT TO authenticated USING (rbac_internal.has_permission('pick_list','read','global') OR rbac_internal.has_permission('dispatch','read','global'));
CREATE POLICY outbound_pallet_observations_insert ON public.outbound_pallet_observations
  FOR INSERT TO authenticated WITH CHECK (counted_by_user_id = auth.uid() AND rbac_internal.has_permission('dispatch','execute','global'));
CREATE POLICY outbound_pallet_observations_update ON public.outbound_pallet_observations
  FOR UPDATE TO authenticated USING (rbac_internal.has_permission('dispatch','execute','global'))
  WITH CHECK (counted_by_user_id = auth.uid() AND rbac_internal.has_permission('dispatch','execute','global'));
CREATE POLICY outbound_observation_events_read ON public.outbound_pallet_observation_events
  FOR SELECT TO authenticated USING (rbac_internal.has_permission('dispatch','read','global') OR rbac_internal.has_permission('pick_list','read','global'));
CREATE POLICY outbound_observation_events_insert ON public.outbound_pallet_observation_events
  FOR INSERT TO authenticated WITH CHECK (actor_user_id = auth.uid() AND rbac_internal.has_permission('dispatch','execute','global'));

REVOKE ALL ON public.pallet_pick_allocations, public.pick_list_lifecycle_events,
  public.outbound_pallet_manifests, public.outbound_pallet_manifest_lines,
  public.outbound_pallet_manifest_sources, public.outbound_pallet_observations,
  public.outbound_pallet_observation_events
  FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.pallet_pick_allocations TO authenticated;
GRANT SELECT, INSERT ON public.pick_list_lifecycle_events TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.outbound_pallet_manifests TO authenticated;
GRANT SELECT, INSERT ON public.outbound_pallet_manifest_lines TO authenticated;
GRANT SELECT, INSERT ON public.outbound_pallet_manifest_sources TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.outbound_pallet_observations TO authenticated;
GRANT SELECT, INSERT ON public.outbound_pallet_observation_events TO authenticated;

COMMIT;

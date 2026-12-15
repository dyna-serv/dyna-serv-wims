-- Preserve original pallet provenance while tracking the pallet/tote currently
-- holding each digital carton. Aggregate quantities remain in lot_location_balances.
BEGIN;

ALTER TABLE public.pallets
  ADD COLUMN IF NOT EXISTS handling_unit_type text NOT NULL DEFAULT 'pallet';
ALTER TABLE public.pallets
  DROP CONSTRAINT IF EXISTS pallets_handling_unit_type_check;
ALTER TABLE public.pallets
  ADD CONSTRAINT pallets_handling_unit_type_check
  CHECK (handling_unit_type IN ('pallet', 'tote'));
COMMENT ON COLUMN public.pallets.handling_unit_type IS
  'Physical unit represented by this server-issued QR. Receiving roots are pallets; separated outbound groups may be totes.';

ALTER TABLE public.pallet_events
  DROP CONSTRAINT IF EXISTS pallet_events_type_check;
ALTER TABLE public.pallet_events
  ADD CONSTRAINT pallet_events_type_check
  CHECK (event_type IN ('received', 'label_reprinted', 'split', 'breakout', 'placed', 'released', 'outbound_created', 'outbound_verified', 'outbound_dispatched'));

-- Receiving pallets reconcile against pallet_contents. Outbound totes instead
-- reconcile against the immutable outbound_created event manifest because the
-- receiving-only pallet_contents relation is not writable for dispatch flows.
CREATE OR REPLACE FUNCTION public.pallet_contents_total_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  target_ids uuid[];
  target_id uuid;
  p public.pallets%ROWTYPE;
  total_cartons integer;
  content_count integer;
  event_cartons integer;
  event_count integer;
BEGIN
  IF TG_TABLE_NAME = 'pallets' THEN
    IF TG_OP = 'DELETE' THEN target_ids := ARRAY[OLD.id]; ELSE target_ids := ARRAY[NEW.id]; END IF;
  ELSIF TG_OP = 'INSERT' THEN
    target_ids := ARRAY[NEW.pallet_id];
  ELSIF TG_OP = 'DELETE' THEN
    target_ids := ARRAY[OLD.pallet_id];
  ELSE
    target_ids := ARRAY[OLD.pallet_id, NEW.pallet_id];
  END IF;

  FOREACH target_id IN ARRAY target_ids LOOP
    SELECT * INTO p FROM public.pallets WHERE id = target_id;
    IF NOT FOUND OR p.status <> 'active' THEN CONTINUE; END IF;

    IF p.handling_unit_type = 'tote' THEN
      SELECT count(*)::integer,
        COALESCE(sum((manifest_row.value->>'cartons')::integer), 0)::integer
      INTO event_count, event_cartons
      FROM public.pallet_events pe
      CROSS JOIN LATERAL jsonb_array_elements(COALESCE(pe.event_data->'manifest', '[]'::jsonb)) AS manifest_row(value)
      WHERE pe.pallet_id = target_id
        AND pe.event_type = 'outbound_created'
        AND COALESCE((pe.event_data->>'cartonCount')::integer, -1) = p.carton_count;
      IF event_count = 0 OR event_cartons <> p.carton_count THEN
        RAISE EXCEPTION 'active outbound tote requires a matching outbound manifest'
          USING ERRCODE = 'check_violation';
      END IF;
      CONTINUE;
    END IF;

    SELECT count(*), COALESCE(sum(pc.carton_count), 0)
      INTO content_count, total_cartons FROM public.pallet_contents pc WHERE pc.pallet_id = target_id;
    IF content_count = 0 OR total_cartons <> p.carton_count THEN
      RAISE EXCEPTION 'active pallet carton count must equal the sum of its content rows'
        USING ERRCODE = 'check_violation';
    END IF;
    IF p.item_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.pallet_contents pc WHERE pc.pallet_id = target_id
        AND (pc.item_id <> p.item_id OR pc.lot_id <> p.lot_id)
    ) THEN
      RAISE EXCEPTION 'single-content pallet summary must match its content row'
        USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
ALTER FUNCTION public.pallet_contents_total_guard() OWNER TO postgres;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.pallet_contents_total_guard() FROM PUBLIC, anon, authenticated;

ALTER TABLE public.inventory_units
  ADD COLUMN IF NOT EXISTS current_handling_unit_ref uuid
  REFERENCES public.pallets(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS inventory_units_current_handling_unit_idx
  ON public.inventory_units (current_handling_unit_ref, status)
  WHERE current_handling_unit_ref IS NOT NULL;
COMMENT ON COLUMN public.inventory_units.current_handling_unit_ref IS
  'Current physical pallet/tote. pallet_ref remains immutable original receiving provenance.';

-- Existing pallet links are reliable source data; legacy rows without a pallet
-- link remain unassigned and continue through the existing carton workflow.
UPDATE public.inventory_units iu
SET current_handling_unit_ref = iu.pallet_ref
FROM public.pallets p
WHERE p.id = iu.pallet_ref
  AND p.status = 'active'
  AND p.location_id IS NOT DISTINCT FROM iu.location_id
  AND iu.status IN ('available', 'reserved', 'selected', 'quarantined')
  AND iu.current_handling_unit_ref IS NULL;

CREATE OR REPLACE FUNCTION public.inventory_units_current_handling_unit_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  api_role boolean := NOT (
    current_user IN ('postgres', 'service_role', 'supabase_admin')
    OR COALESCE((SELECT r.rolsuper FROM pg_catalog.pg_roles r WHERE r.rolname = current_user), false)
  );
  unit_row public.pallets%ROWTYPE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.current_handling_unit_ref IS NULL THEN
      NEW.current_handling_unit_ref := NEW.pallet_ref;
    END IF;
  ELSIF NEW.current_handling_unit_ref IS DISTINCT FROM OLD.current_handling_unit_ref THEN
    IF api_role AND NOT (
      rbac_internal.has_permission('receiving', 'confirm', 'global')
      OR rbac_internal.has_permission('transfer', 'execute', 'global')
      OR rbac_internal.has_permission('pick_list', 'execute', 'global')
      OR rbac_internal.has_permission('dispatch', 'execute', 'global')
      OR rbac_internal.has_permission('pallets', 'split', 'global')
      OR rbac_internal.has_permission('cartons', 'breakout', 'global')
      OR rbac_internal.has_permission('inspection', 'perform', 'global')
    ) THEN
      RAISE EXCEPTION 'an authorized receiving, transfer, pick, dispatch or inspection action is required to change the current handling unit'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  IF NEW.current_handling_unit_ref IS NOT NULL THEN
    SELECT * INTO unit_row
    FROM public.pallets
    WHERE id = NEW.current_handling_unit_ref
    FOR SHARE;
    IF NOT FOUND OR unit_row.status <> 'active' THEN
      RAISE EXCEPTION 'current handling unit must reference an active pallet or tote'
        USING ERRCODE = 'foreign_key_violation';
    END IF;
    -- Moving cartons from the original pallet into storage positions leaves
    -- them linked by pallet_ref and location_id. Clear the current physical
    -- unit association when that original pallet remains at another location;
    -- this is a location split, not creation of a new QR/group identity.
    IF TG_OP = 'UPDATE'
       AND NEW.location_id IS DISTINCT FROM OLD.location_id
       AND NEW.location_id IS DISTINCT FROM unit_row.location_id
       AND NEW.current_handling_unit_ref = NEW.pallet_ref THEN
      NEW.current_handling_unit_ref := NULL;
      RETURN NEW;
    END IF;
    IF NEW.status IN ('available', 'reserved', 'selected', 'quarantined')
       AND NEW.location_id IS DISTINCT FROM unit_row.location_id THEN
      RAISE EXCEPTION 'carton and current handling unit must have the same current location'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
ALTER FUNCTION public.inventory_units_current_handling_unit_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.inventory_units_current_handling_unit_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS inventory_units_current_handling_unit_guard ON public.inventory_units;
CREATE TRIGGER inventory_units_current_handling_unit_guard
  BEFORE INSERT OR UPDATE ON public.inventory_units
  FOR EACH ROW EXECUTE FUNCTION public.inventory_units_current_handling_unit_guard();

-- Keep the type fixed after a QR is issued. The existing pallet row and event
-- history are reused for outbound totes; no parallel handling-unit ledger.
CREATE OR REPLACE FUNCTION public.pallets_handling_unit_type_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF NEW.handling_unit_type IS DISTINCT FROM OLD.handling_unit_type THEN
    RAISE EXCEPTION 'handling unit type is immutable after its QR is issued'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
ALTER FUNCTION public.pallets_handling_unit_type_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.pallets_handling_unit_type_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS pallets_handling_unit_type_guard ON public.pallets;
CREATE TRIGGER pallets_handling_unit_type_guard
  BEFORE UPDATE ON public.pallets
  FOR EACH ROW EXECUTE FUNCTION public.pallets_handling_unit_type_guard();

-- Receiving issues pallet QR IDs; pick/dispatch issues new IDs only when a
-- separated outbound physical group is actually formed.
CREATE OR REPLACE FUNCTION public.issue_handling_unit_id()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT (
    rbac_internal.has_permission('pick_list', 'execute', 'global')
    OR rbac_internal.has_permission('dispatch', 'execute', 'global')
    OR rbac_internal.has_permission('transfer', 'execute', 'global')
    OR rbac_internal.has_permission('pallets', 'split', 'global')
    OR rbac_internal.has_permission('cartons', 'breakout', 'global')
  ) THEN
    RAISE EXCEPTION 'permission to create a handling unit is required'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN 'DSGC-HU-'
    || to_char((now() AT TIME ZONE 'Asia/Manila')::date, 'YYYYMMDD')
    || '-' || lpad(nextval('public.pallet_id_seq')::text, 6, '0');
END;
$$;
--> statement-breakpoint
ALTER FUNCTION public.issue_handling_unit_id() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.issue_handling_unit_id() FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.issue_handling_unit_id() TO authenticated;

-- Current-HU updates follow the same online, transaction-scoped roles that
-- can move/commit stock. No permission is granted by this row policy alone;
-- callers remain gated by application authorization and the trigger above.
DROP POLICY IF EXISTS inventory_units_update ON public.inventory_units;
CREATE POLICY inventory_units_update ON public.inventory_units
  FOR UPDATE TO authenticated
  USING (
    rbac_internal.has_permission('pick_list', 'generate', 'global')
    OR rbac_internal.has_permission('pick_list', 'execute', 'global')
    OR rbac_internal.has_permission('dispatch', 'execute', 'global')
    OR rbac_internal.has_permission('transfer', 'execute', 'global')
    OR rbac_internal.has_permission('pallets', 'split', 'global')
    OR rbac_internal.has_permission('inspection', 'perform', 'global')
  )
  WITH CHECK (
    rbac_internal.has_permission('pick_list', 'generate', 'global')
    OR rbac_internal.has_permission('pick_list', 'execute', 'global')
    OR rbac_internal.has_permission('dispatch', 'execute', 'global')
    OR rbac_internal.has_permission('transfer', 'execute', 'global')
    OR rbac_internal.has_permission('pallets', 'split', 'global')
    OR rbac_internal.has_permission('inspection', 'perform', 'global')
  );

-- Transfer commits write location-only carton history after updating each
-- digital unit. Preserve existing workflow writers and admit transfer.execute.
DROP POLICY IF EXISTS carton_status_history_insert ON public.carton_status_history;
CREATE POLICY carton_status_history_insert ON public.carton_status_history
  FOR INSERT TO authenticated
  WITH CHECK (
    changed_by_user_id = auth.uid()
    AND (
      rbac_internal.has_permission('receiving', 'confirm', 'global')
      OR rbac_internal.has_permission('pick_list', 'generate', 'global')
      OR rbac_internal.has_permission('pick_list', 'execute', 'global')
      OR rbac_internal.has_permission('dispatch', 'execute', 'global')
      OR rbac_internal.has_permission('transfer', 'execute', 'global')
    )
  );

-- The atomic transfer command writes its immutable inventory transaction in
-- the same transaction as the balance and carton-location changes.
CREATE POLICY inventory_transactions_transfer_insert ON public.inventory_transactions
  FOR INSERT TO authenticated
  WITH CHECK (
    movement_type = 'transfer'
    AND performed_by_user_id = auth.uid()
    AND rbac_internal.has_permission('transfer', 'execute', 'global')
  );

DROP POLICY IF EXISTS pallets_insert ON public.pallets;
CREATE POLICY pallets_insert ON public.pallets
  FOR INSERT TO authenticated
  WITH CHECK (
    status = 'active'
    AND CASE
      WHEN handling_unit_type = 'pallet' AND parent_pallet_id IS NULL
        THEN rbac_internal.has_permission('receiving', 'confirm', 'global')
      WHEN handling_unit_type = 'pallet' AND parent_pallet_id IS NOT NULL
        THEN rbac_internal.has_permission('pallets', 'split', 'global')
      WHEN handling_unit_type = 'tote' THEN (
        rbac_internal.has_permission('pick_list', 'execute', 'global')
        OR rbac_internal.has_permission('dispatch', 'execute', 'global')
        OR rbac_internal.has_permission('transfer', 'execute', 'global')
      )
      ELSE false
    END
  );

-- Existing event rows remain append-only history. Allow the same operational
-- capabilities to record a handling unit leaving service after its cartons
-- have been dispatched.
DROP POLICY IF EXISTS pallet_events_insert ON public.pallet_events;
CREATE POLICY pallet_events_insert ON public.pallet_events
  FOR INSERT TO authenticated
  WITH CHECK (
    actor_user_id = public.receiving_actor_id()
    AND (
      rbac_internal.has_permission('receiving', 'confirm', 'global')
      OR rbac_internal.has_permission('pallets', 'split', 'global')
      OR rbac_internal.has_permission('pick_list', 'execute', 'global')
      OR rbac_internal.has_permission('dispatch', 'execute', 'global')
      OR rbac_internal.has_permission('transfer', 'execute', 'global')
    )
  );

COMMIT;

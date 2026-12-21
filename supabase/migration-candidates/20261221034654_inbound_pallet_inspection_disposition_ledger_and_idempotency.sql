BEGIN;

-- Keep the generic pallet update guard's separation-of-duties rule, with one
-- transaction-bound exception for the exact held pallet leaving the facility
-- through an inbound inspection return or write-off outcome.
CREATE OR REPLACE FUNCTION public.pallets_update_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  api_role boolean := NOT (current_user IN ('postgres','service_role','supabase_admin')
    OR coalesce((SELECT r.rolsuper FROM pg_catalog.pg_roles r WHERE r.rolname=current_user),false));
  disposition_command_id uuid;
  disposition_exit boolean := false;
BEGIN
  IF OLD.status <> 'active' THEN RAISE EXCEPTION 'pallet % is % and is read-only history',OLD.pallet_id,OLD.status USING ERRCODE='check_violation'; END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.pallet_id IS DISTINCT FROM OLD.pallet_id OR NEW.item_id IS DISTINCT FROM OLD.item_id
     OR NEW.lot_number IS DISTINCT FROM OLD.lot_number OR NEW.lot_id IS DISTINCT FROM OLD.lot_id
     OR NEW.wrr_item_id IS DISTINCT FROM OLD.wrr_item_id OR NEW.parent_pallet_id IS DISTINCT FROM OLD.parent_pallet_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN RAISE EXCEPTION 'pallet identity columns are immutable' USING ERRCODE='check_violation'; END IF;
  BEGIN disposition_command_id := nullif(current_setting('wims.inbound_disposition_command_id',true),'')::uuid;
  EXCEPTION WHEN invalid_text_representation THEN disposition_command_id := NULL; END;
  IF disposition_command_id IS NOT NULL AND NEW.location_id IS NULL AND NEW.carton_count=OLD.carton_count
    AND ((NEW.status='released' AND EXISTS (
      SELECT 1 FROM public.inspection_dispositions d JOIN public.inspection_case_pallet_holds h ON h.id=d.source_hold_id
      WHERE d.command_id=disposition_command_id AND d.disposition_type='return_to_party' AND d.applied_by=auth.uid() AND h.pallet_id=OLD.id))
    OR (NEW.status='consumed' AND EXISTS (
      SELECT 1 FROM public.inspection_dispositions d JOIN public.inspection_case_pallet_holds h ON h.id=d.source_hold_id
      WHERE d.command_id=disposition_command_id AND d.disposition_type='write_off' AND d.applied_by=auth.uid() AND h.pallet_id=OLD.id))) THEN
    disposition_exit := true;
  END IF;
  IF NEW.external_reference IS DISTINCT FROM OLD.external_reference THEN
    IF OLD.external_reference IS NOT NULL OR NEW.external_reference IS NULL THEN RAISE EXCEPTION 'external_reference can only be set once, while empty' USING ERRCODE='check_violation'; END IF;
    IF api_role AND NOT rbac_internal.has_permission('receiving','confirm','global') THEN RAISE EXCEPTION 'receiving.confirm is required to set external_reference' USING ERRCODE='insufficient_privilege'; END IF;
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status='active' THEN RAISE EXCEPTION 'pallet status can only move from active to released or consumed' USING ERRCODE='check_violation'; END IF;
    IF api_role AND NOT (rbac_internal.has_permission('pick_list','execute','global') OR rbac_internal.has_permission('dispatch','execute','global') OR disposition_exit) THEN
      RAISE EXCEPTION 'pick_list.execute, dispatch.execute or exact inbound disposition is required to release or consume a pallet' USING ERRCODE='insufficient_privilege'; END IF;
  END IF;
  IF NEW.carton_count IS DISTINCT FROM OLD.carton_count THEN
    IF NEW.carton_count>OLD.carton_count THEN RAISE EXCEPTION 'carton_count can only decrease' USING ERRCODE='check_violation'; END IF;
    IF api_role AND NOT (rbac_internal.has_permission('pick_list','execute','global') OR rbac_internal.has_permission('dispatch','execute','global')) THEN RAISE EXCEPTION 'pick_list.execute or dispatch.execute is required to reduce carton_count' USING ERRCODE='insufficient_privilege'; END IF;
  END IF;
  IF NEW.location_id IS DISTINCT FROM OLD.location_id AND (NEW.status IS DISTINCT FROM OLD.status OR NEW.carton_count IS DISTINCT FROM OLD.carton_count) AND NOT disposition_exit THEN
    RAISE EXCEPTION 'a pallet move cannot be combined with a release or carton_count change in one update' USING ERRCODE='check_violation'; END IF;
  IF NEW.location_id IS DISTINCT FROM OLD.location_id AND NOT disposition_exit AND api_role
    AND NOT (rbac_internal.has_permission('receiving','confirm','global') OR rbac_internal.has_permission('transfer','execute','global') OR rbac_internal.has_permission('inspection','perform','global')) THEN
    RAISE EXCEPTION 'receiving.confirm, transfer.execute or inspection.perform is required to move a pallet' USING ERRCODE='insufficient_privilege'; END IF;
  NEW.updated_at := now(); RETURN NEW;
END $$;
ALTER FUNCTION public.pallets_update_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.pallets_update_guard() FROM PUBLIC,anon,authenticated;

ALTER TABLE public.inspection_cases
  ADD COLUMN IF NOT EXISTS resolution_version integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pallet_holds_finalized_at timestamptz,
  ADD CONSTRAINT inspection_cases_resolution_version_nonnegative
    CHECK (resolution_version >= 0);

CREATE TABLE IF NOT EXISTS public.inspection_case_pallet_holds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inspection_case_id uuid NOT NULL REFERENCES public.inspection_cases(id) ON DELETE RESTRICT,
  pallet_id uuid NOT NULL REFERENCES public.pallets(id) ON DELETE RESTRICT,
  pallet_content_id uuid NOT NULL REFERENCES public.pallet_contents(id) ON DELETE RESTRICT,
  inspection_location_id uuid NOT NULL REFERENCES public.locations(id) ON DELETE RESTRICT,
  source_allocation_id uuid REFERENCES public.pallet_location_allocations(id) ON DELETE RESTRICT,
  lot_id uuid NOT NULL REFERENCES public.lots(id) ON DELETE RESTRICT,
  carton_count integer NOT NULL CHECK (carton_count > 0),
  quantity integer NOT NULL CHECK (quantity > 0),
  spq_snapshot integer NOT NULL CHECK (spq_snapshot > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inspection_case_pallet_holds_quantity_conserved
    CHECK (quantity = carton_count * spq_snapshot),
  CONSTRAINT inspection_case_pallet_holds_source_unique
    UNIQUE (inspection_case_id, pallet_content_id, inspection_location_id)
);
CREATE INDEX IF NOT EXISTS inspection_case_pallet_holds_case_idx
  ON public.inspection_case_pallet_holds (inspection_case_id);
CREATE INDEX IF NOT EXISTS inspection_case_pallet_holds_pallet_idx
  ON public.inspection_case_pallet_holds (pallet_id, inspection_location_id);

CREATE TABLE IF NOT EXISTS public.inbound_pallet_disposition_commands (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inspection_case_id uuid NOT NULL REFERENCES public.inspection_cases(id) ON DELETE RESTRICT,
  idempotency_key uuid NOT NULL,
  payload_fingerprint text NOT NULL CHECK (payload_fingerprint ~ '^[0-9a-f]{64}$'),
  request_payload jsonb NOT NULL,
  expected_case_version integer NOT NULL CHECK (expected_case_version >= 0),
  actor_user_id uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  terminal boolean NOT NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inbound_pallet_disposition_commands_case_key_unique
    UNIQUE (inspection_case_id, idempotency_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS inbound_pallet_disposition_commands_terminal_case_unique
  ON public.inbound_pallet_disposition_commands (inspection_case_id) WHERE terminal;
CREATE INDEX IF NOT EXISTS inbound_pallet_disposition_commands_case_created_idx
  ON public.inbound_pallet_disposition_commands (inspection_case_id, created_at DESC);

ALTER TABLE public.inspection_dispositions
  ADD COLUMN IF NOT EXISTS command_id uuid,
  ADD COLUMN IF NOT EXISTS outcome_line_key text,
  ADD COLUMN IF NOT EXISTS source_hold_id uuid;

CREATE TABLE IF NOT EXISTS public.inbound_pallet_disposition_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  command_id uuid NOT NULL,
  outcome_line_key text NOT NULL,
  inspection_disposition_id uuid NOT NULL REFERENCES public.inspection_dispositions(id) ON DELETE RESTRICT,
  inspection_case_id uuid NOT NULL REFERENCES public.inspection_cases(id) ON DELETE RESTRICT,
  source_hold_id uuid NOT NULL REFERENCES public.inspection_case_pallet_holds(id) ON DELETE RESTRICT,
  source_pallet_id uuid NOT NULL REFERENCES public.pallets(id) ON DELETE RESTRICT,
  source_pallet_content_id uuid NOT NULL REFERENCES public.pallet_contents(id) ON DELETE RESTRICT,
  source_allocation_id uuid REFERENCES public.pallet_location_allocations(id) ON DELETE RESTRICT,
  source_location_id uuid NOT NULL REFERENCES public.locations(id) ON DELETE RESTRICT,
  lot_id uuid NOT NULL REFERENCES public.lots(id) ON DELETE RESTRICT,
  outcome_type text NOT NULL CHECK (outcome_type IN ('store','return_to_party','write_off')),
  destination_pallet_id uuid REFERENCES public.pallets(id) ON DELETE RESTRICT,
  destination_pallet_content_id uuid REFERENCES public.pallet_contents(id) ON DELETE RESTRICT,
  destination_location_id uuid REFERENCES public.locations(id) ON DELETE RESTRICT,
  recipient_party_id uuid REFERENCES public.parties(id) ON DELETE RESTRICT,
  carton_count integer NOT NULL CHECK (carton_count > 0),
  quantity integer NOT NULL CHECK (quantity > 0),
  spq_snapshot integer NOT NULL CHECK (spq_snapshot > 0),
  inventory_transaction_id uuid NOT NULL UNIQUE REFERENCES public.inventory_transactions(id) ON DELETE RESTRICT,
  reason text,
  physical_attested_by_user_id uuid REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  physical_attested_at timestamptz,
  write_off_confirmed_by_user_id uuid REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  write_off_confirmed_at timestamptz,
  actor_user_id uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inbound_pallet_disposition_movements_quantity_conserved
    CHECK (quantity = carton_count * spq_snapshot),
  CONSTRAINT inbound_pallet_disposition_movements_command_line_unique
    UNIQUE (command_id, outcome_line_key),
  CONSTRAINT inbound_pallet_disposition_movements_destination_check CHECK (
    (outcome_type = 'store' AND destination_pallet_id IS NOT NULL AND destination_pallet_content_id IS NOT NULL AND destination_location_id IS NOT NULL AND recipient_party_id IS NULL AND physical_attested_by_user_id IS NULL AND write_off_confirmed_by_user_id IS NULL)
    OR (outcome_type = 'return_to_party' AND destination_location_id IS NULL AND recipient_party_id IS NOT NULL AND physical_attested_by_user_id IS NOT NULL AND physical_attested_at IS NOT NULL AND write_off_confirmed_by_user_id IS NULL)
    OR (outcome_type = 'write_off' AND destination_location_id IS NULL AND recipient_party_id IS NULL AND physical_attested_by_user_id IS NOT NULL AND physical_attested_at IS NOT NULL AND write_off_confirmed_by_user_id IS NOT NULL AND write_off_confirmed_at IS NOT NULL AND btrim(COALESCE(reason,'')) <> '')
  )
);
CREATE INDEX IF NOT EXISTS inbound_pallet_disposition_movements_case_created_idx
  ON public.inbound_pallet_disposition_movements (inspection_case_id, created_at DESC);
CREATE INDEX IF NOT EXISTS inbound_pallet_disposition_movements_source_idx
  ON public.inbound_pallet_disposition_movements (source_hold_id, created_at);

-- A transaction-scoped authorization row lets the pallet-content trigger admit
-- only a child manifest created by this exact, already validated disposition
-- outcome. It has no client grants and is deleted immediately after insertion.
CREATE TABLE IF NOT EXISTS public.inbound_pallet_disposition_content_staging (
  command_id uuid NOT NULL,
  outcome_line_key text NOT NULL,
  source_hold_id uuid NOT NULL REFERENCES public.inspection_case_pallet_holds(id) ON DELETE RESTRICT,
  source_pallet_id uuid NOT NULL REFERENCES public.pallets(id) ON DELETE RESTRICT,
  child_pallet_id uuid NOT NULL REFERENCES public.pallets(id) ON DELETE RESTRICT,
  wrr_item_id uuid NOT NULL REFERENCES public.wrr_items(id) ON DELETE RESTRICT,
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  lot_id uuid NOT NULL REFERENCES public.lots(id) ON DELETE RESTRICT,
  destination_location_id uuid REFERENCES public.locations(id) ON DELETE RESTRICT,
  carton_count integer NOT NULL CHECK (carton_count > 0),
  quantity integer NOT NULL CHECK (quantity > 0),
  spq_snapshot integer NOT NULL CHECK (spq_snapshot > 0),
  actor_user_id uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE RESTRICT,
  PRIMARY KEY (command_id, outcome_line_key),
  CHECK (quantity = carton_count * spq_snapshot)
);
ALTER TABLE public.inbound_pallet_disposition_content_staging ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inbound_pallet_disposition_content_staging FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.inbound_pallet_disposition_content_staging FROM PUBLIC, anon, authenticated;

-- Keep the prior receiving-draft/turnover insert contract and add only the
-- exact child content authorized by the disposition function's staging row.
CREATE OR REPLACE FUNCTION public.pallet_contents_staged_draft_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT'
     AND EXISTS (
       SELECT 1 FROM public.inbound_pallet_disposition_content_staging s
       JOIN public.pallets child ON child.id=s.child_pallet_id
       WHERE s.child_pallet_id=NEW.pallet_id
         AND s.command_id=nullif(current_setting('wims.inbound_disposition_command_id',true),'')::uuid
         AND s.wrr_item_id=NEW.wrr_item_id AND s.item_id=NEW.item_id AND s.lot_id=NEW.lot_id
         AND s.carton_count=NEW.carton_count AND s.quantity=NEW.quantity AND s.spq_snapshot=NEW.spq_snapshot
         AND s.actor_user_id=auth.uid()
         AND child.parent_pallet_id=s.source_pallet_id
         AND child.location_id IS NOT DISTINCT FROM s.destination_location_id
         AND EXISTS (SELECT 1 FROM public.inspection_case_pallet_holds h
           JOIN public.inspection_cases c ON c.id=h.inspection_case_id
           WHERE h.id=s.source_hold_id AND h.pallet_id=s.source_pallet_id
             AND c.context_type='inbound' AND c.source_ref_type='wrr_item' AND c.status='open')
     ) THEN
    RETURN NEW;
  END IF;
  IF TG_OP <> 'INSERT' OR NOT EXISTS (
    SELECT 1 FROM public.pallets p JOIN public.receiving_pallet_drafts d ON d.pallet_id=p.pallet_id
    WHERE p.id=NEW.pallet_id AND p.status='active' AND d.status='staged'
  ) THEN
    IF TG_OP = 'INSERT' AND NEW.wrr_item_id IS NULL AND NEW.migration_batch_id IS NOT NULL
       AND rbac_internal.has_permission('parties','manage','global')
       AND EXISTS (SELECT 1 FROM public.migration_batches b WHERE b.id=NEW.migration_batch_id AND b.status='committed') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'pallet contents may only be appended by a staged receiving draft, approved turnover, or exact inbound disposition outcome'
      USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.pallet_contents_staged_draft_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.pallet_contents_staged_draft_guard() FROM PUBLIC, anon, authenticated;

-- The existing allocation trigger keeps receiving-draft and transfer checks.
-- Inbound disposition may add a destination allocation only when the exact
-- child manifest is staged by the currently executing disposition command.
CREATE OR REPLACE FUNCTION public.pallet_location_allocation_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  pallet_row record;
  content_row record;
  location_row record;
  allocated_cartons integer;
  allocated_quantity integer;
  transfer_out_cartons integer;
  transfer_out_quantity integer;
  dispatched_cartons integer;
  dispatched_quantity integer;
BEGIN
  IF NEW.draft_allocation_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.receiving_pallet_draft_allocations a
      WHERE a.id=NEW.draft_allocation_id AND a.draft_id=NEW.draft_id
        AND a.wrr_item_id=NEW.wrr_item_id AND a.item_id=NEW.item_id
        AND a.item_code=NEW.item_code AND a.lot_number=NEW.lot_number
        AND a.location_id=NEW.location_id AND a.carton_count=NEW.carton_count
        AND a.quantity=NEW.quantity AND a.spq_snapshot=NEW.spq_snapshot AND a.unit_cbm=NEW.unit_cbm
    ) THEN RAISE EXCEPTION 'committed pallet allocation must match its saved draft allocation' USING ERRCODE='23514'; END IF;
  ELSIF NOT EXISTS (
    SELECT 1 FROM public.pallet_transfer_movements m
    WHERE m.actor_user_id=NEW.committed_by_user_id
      AND m.destination_pallet_id=NEW.pallet_uuid AND m.destination_content_id=NEW.pallet_content_id
      AND m.destination_location_id=NEW.location_id AND m.carton_count=NEW.carton_count
      AND m.quantity=NEW.quantity AND m.spq_snapshot=NEW.spq_snapshot
  ) AND NOT EXISTS (
    SELECT 1 FROM public.inbound_pallet_disposition_content_staging s
    JOIN public.inspection_case_pallet_holds h ON h.id=s.source_hold_id
    JOIN public.inspection_cases c ON c.id=h.inspection_case_id
    WHERE s.command_id=nullif(current_setting('wims.inbound_disposition_command_id',true),'')::uuid
      AND s.child_pallet_id=NEW.pallet_uuid AND s.source_pallet_id=h.pallet_id
      AND s.actor_user_id=NEW.committed_by_user_id AND s.actor_user_id=auth.uid()
      AND s.wrr_item_id=NEW.wrr_item_id AND s.item_id=NEW.item_id AND s.lot_id=NEW.lot_id
      AND s.destination_location_id=NEW.location_id AND s.carton_count=NEW.carton_count
      AND s.quantity=NEW.quantity AND s.spq_snapshot=NEW.spq_snapshot
      AND c.context_type='inbound' AND c.source_ref_type='wrr_item' AND c.status='open'
  ) THEN
    RAISE EXCEPTION 'destination allocation requires a matching transfer or exact inbound disposition outcome' USING ERRCODE='23514';
  END IF;

  SELECT p.status,p.parent_pallet_id INTO pallet_row FROM public.pallets p WHERE p.id=NEW.pallet_uuid;
  IF NOT FOUND OR pallet_row.status<>'active' THEN RAISE EXCEPTION 'allocation must reference an active pallet' USING ERRCODE='23514'; END IF;
  SELECT pc.pallet_id,pc.wrr_item_id,pc.item_id,pc.lot_id,pc.carton_count,pc.quantity,pc.spq_snapshot
    INTO content_row FROM public.pallet_contents pc WHERE pc.id=NEW.pallet_content_id;
  IF NOT FOUND OR content_row.pallet_id IS DISTINCT FROM NEW.pallet_uuid
    OR content_row.wrr_item_id IS DISTINCT FROM NEW.wrr_item_id OR content_row.item_id IS DISTINCT FROM NEW.item_id
    OR content_row.lot_id IS DISTINCT FROM NEW.lot_id OR content_row.spq_snapshot IS DISTINCT FROM NEW.spq_snapshot THEN
    RAISE EXCEPTION 'committed pallet allocation must match its pallet content' USING ERRCODE='23514';
  END IF;
  SELECT COALESCE(sum(a.carton_count),0)::int,COALESCE(sum(a.quantity),0)::int INTO allocated_cartons,allocated_quantity
    FROM public.pallet_location_allocations a WHERE a.pallet_content_id=NEW.pallet_content_id;
  SELECT COALESCE(sum(m.carton_count),0)::int,COALESCE(sum(m.quantity),0)::int INTO transfer_out_cartons,transfer_out_quantity
    FROM public.pallet_transfer_movements m WHERE m.source_content_id=NEW.pallet_content_id;
  SELECT COALESCE(sum(m.cartons_removed),0)::int,COALESCE(sum(m.quantity_removed),0)::int INTO dispatched_cartons,dispatched_quantity
    FROM public.pallet_allocation_movements m
    WHERE m.pallet_content_id=NEW.pallet_content_id AND m.pallet_id=NEW.pallet_uuid;
  IF allocated_cartons+NEW.carton_count-transfer_out_cartons-dispatched_cartons>content_row.carton_count
    OR allocated_quantity+NEW.quantity-transfer_out_quantity-dispatched_quantity>content_row.quantity THEN
    RAISE EXCEPTION 'committed pallet allocations exceed their pallet content' USING ERRCODE='23514';
  END IF;
  SELECT l.is_active,l.location_type INTO location_row FROM public.locations l WHERE l.id=NEW.location_id;
  IF NOT FOUND OR location_row.is_active IS DISTINCT FROM true OR location_row.location_type<>'storage' THEN
    RAISE EXCEPTION 'committed pallet allocations require an active storage location' USING ERRCODE='23514';
  END IF;
  IF TG_OP='UPDATE' OR TG_OP='DELETE' THEN RAISE EXCEPTION 'committed pallet allocations are immutable' USING ERRCODE='read_only_sql_transaction'; END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.pallet_location_allocation_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.pallet_location_allocation_guard() FROM PUBLIC, anon, authenticated;

-- The turnover guard must constrain turnover lots only. Ordinary receiving
-- lots (migration_batch_id IS NULL) still need status transitions after an
-- Inspection disposition commits.
CREATE OR REPLACE FUNCTION public.guard_migration_lot_palletization_transition()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v_command_id uuid;
BEGIN
  IF OLD.migration_batch_id IS NULL AND NEW.migration_batch_id IS NULL THEN
    IF (to_jsonb(NEW) - 'status' - 'updated_at') IS DISTINCT FROM
       (to_jsonb(OLD) - 'status' - 'updated_at') THEN
      RAISE EXCEPTION 'lot identity and provenance are immutable' USING ERRCODE='check_violation';
    END IF;
    IF OLD.status IS NOT DISTINCT FROM NEW.status THEN RETURN NEW; END IF;
    v_command_id := nullif(current_setting('wims.inbound_disposition_command_id',true),'')::uuid;
    IF v_command_id IS NOT NULL AND NEW.status IN ('available'::public.lot_status,'depleted'::public.lot_status,'quarantined'::public.lot_status)
       AND EXISTS (
         SELECT 1 FROM public.inspection_dispositions d
         JOIN public.inspection_cases ic ON ic.id=d.inspection_case_id
         JOIN public.inspection_case_pallet_holds h ON h.id=d.source_hold_id
         WHERE d.command_id=v_command_id AND d.applied_by=auth.uid()
           AND d.inspection_case_id=ic.id AND h.lot_id=OLD.id
           AND ic.lot_id=OLD.id AND ic.context_type='inbound' AND ic.source_ref_type='wrr_item'
           AND ic.resolved_by=auth.uid() AND ic.status IN ('passed','failed')
           AND d.disposition_type IN ('store','return_to_party','write_off')
       ) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'non-turnover lot status may change only during its authorized inbound disposition'
      USING ERRCODE='check_violation';
  END IF;
  IF (to_jsonb(NEW) - 'status' - 'updated_at') IS DISTINCT FROM
     (to_jsonb(OLD) - 'status' - 'updated_at') THEN
    RAISE EXCEPTION 'turnover palletization cannot rewrite lot identity or provenance'
      USING ERRCODE='check_violation';
  END IF;
  IF OLD.status IS DISTINCT FROM NEW.status AND NOT (
    OLD.status='staged' AND NEW.status='available'
    AND OLD.migration_batch_id IS NOT NULL
    AND OLD.migration_batch_id IS NOT DISTINCT FROM NEW.migration_batch_id
    AND rbac_internal.has_permission('parties','manage','global')
    AND EXISTS (
      SELECT 1 FROM public.pallet_contents pc
      JOIN public.pallets p ON p.id=pc.pallet_id
      WHERE pc.lot_id=OLD.id AND pc.migration_batch_id=OLD.migration_batch_id
        AND pc.migration_source_row_id=OLD.migration_source_row_id
        AND p.status='active' AND p.migration_batch_id=OLD.migration_batch_id
    )
  ) THEN
    RAISE EXCEPTION 'only a physically palletized turnover lot may become available'
      USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.guard_migration_lot_palletization_transition() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.guard_migration_lot_palletization_transition() FROM PUBLIC, anon, authenticated;

ALTER TABLE public.inspection_dispositions
  ADD CONSTRAINT inspection_dispositions_command_fk
    FOREIGN KEY (command_id) REFERENCES public.inbound_pallet_disposition_commands(id)
    ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
  ADD CONSTRAINT inspection_dispositions_source_hold_fk
    FOREIGN KEY (source_hold_id) REFERENCES public.inspection_case_pallet_holds(id) ON DELETE RESTRICT,
  ADD CONSTRAINT inspection_dispositions_command_line_unique
    UNIQUE (command_id, outcome_line_key);

ALTER TABLE public.pallet_events DROP CONSTRAINT IF EXISTS pallet_events_type_check;
ALTER TABLE public.pallet_events ADD CONSTRAINT pallet_events_type_check CHECK (
  event_type IN ('received','label_reprinted','split','breakout','placed','released','picked',
    'outbound_created','outbound_verified','outbound_dispatched','outbound_label_print_requested',
    'outbound_manifest_created','outbound_manifest_verified','dispatched',
    'source_pick_consumed','turnover_palletized','opening_migration_committed',
    'inspection_hold','source_reconciled','inspection_disposition',
    'inspection_disposition_split','inspection_disposition_store',
    'inspection_disposition_return_to_party','inspection_disposition_write_off')
);
ALTER TABLE public.inbound_pallet_disposition_movements
  ADD CONSTRAINT inbound_pallet_disposition_movements_command_fk
    FOREIGN KEY (command_id) REFERENCES public.inbound_pallet_disposition_commands(id)
    ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED;

CREATE OR REPLACE FUNCTION public.reject_inbound_disposition_evidence_mutation()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'inbound disposition evidence is immutable' USING ERRCODE = 'check_violation';
END;
$$;
DROP TRIGGER IF EXISTS inbound_pallet_disposition_commands_immutable ON public.inbound_pallet_disposition_commands;
CREATE TRIGGER inbound_pallet_disposition_commands_immutable
  BEFORE UPDATE OR DELETE ON public.inbound_pallet_disposition_commands
  FOR EACH ROW EXECUTE FUNCTION public.reject_inbound_disposition_evidence_mutation();
DROP TRIGGER IF EXISTS inbound_pallet_disposition_movements_immutable ON public.inbound_pallet_disposition_movements;
CREATE TRIGGER inbound_pallet_disposition_movements_immutable
  BEFORE UPDATE OR DELETE ON public.inbound_pallet_disposition_movements
  FOR EACH ROW EXECUTE FUNCTION public.reject_inbound_disposition_evidence_mutation();
DROP TRIGGER IF EXISTS inspection_case_pallet_holds_immutable ON public.inspection_case_pallet_holds;
CREATE TRIGGER inspection_case_pallet_holds_immutable
  BEFORE UPDATE OR DELETE ON public.inspection_case_pallet_holds
  FOR EACH ROW EXECUTE FUNCTION public.reject_inbound_disposition_evidence_mutation();

ALTER TABLE public.inspection_case_pallet_holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inspection_case_pallet_holds FORCE ROW LEVEL SECURITY;
ALTER TABLE public.inbound_pallet_disposition_commands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inbound_pallet_disposition_commands FORCE ROW LEVEL SECURITY;
ALTER TABLE public.inbound_pallet_disposition_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inbound_pallet_disposition_movements FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS inspection_case_pallet_holds_read ON public.inspection_case_pallet_holds;
CREATE POLICY inspection_case_pallet_holds_read ON public.inspection_case_pallet_holds
  FOR SELECT TO authenticated USING (rbac_internal.has_permission('receiving','view','global'));
DROP POLICY IF EXISTS inbound_pallet_disposition_commands_read ON public.inbound_pallet_disposition_commands;
CREATE POLICY inbound_pallet_disposition_commands_read ON public.inbound_pallet_disposition_commands
  FOR SELECT TO authenticated USING (rbac_internal.has_permission('receiving','view','global'));
DROP POLICY IF EXISTS inbound_pallet_disposition_movements_read ON public.inbound_pallet_disposition_movements;
CREATE POLICY inbound_pallet_disposition_movements_read ON public.inbound_pallet_disposition_movements
  FOR SELECT TO authenticated USING (rbac_internal.has_permission('receiving','view','global'));
REVOKE ALL ON public.inspection_case_pallet_holds, public.inbound_pallet_disposition_commands,
  public.inbound_pallet_disposition_movements FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.inspection_case_pallet_holds, public.inbound_pallet_disposition_commands,
  public.inbound_pallet_disposition_movements TO authenticated;

CREATE OR REPLACE FUNCTION rbac_internal.register_inbound_inspection_pallet_hold(
  p_case_id uuid,
  p_pallet_id uuid,
  p_pallet_content_id uuid,
  p_inspection_location_id uuid,
  p_source_allocation_id uuid,
  p_cartons integer,
  p_quantity integer,
  p_spq integer
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_case record;
  v_content record;
  v_location record;
  v_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT rbac_internal.has_permission('receiving','confirm','global') THEN
    RAISE EXCEPTION 'receiving.confirm is required' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT id, status, context_type, source_ref_id, lot_id, item_id, lot_group_id
    INTO v_case FROM public.inspection_cases WHERE id=p_case_id FOR UPDATE;
  IF NOT FOUND OR v_case.context_type <> 'inbound' OR v_case.status <> 'open' THEN
    RAISE EXCEPTION 'inbound inspection case is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  SELECT id, pallet_id, wrr_item_id, item_id, lot_id, carton_count, quantity, spq_snapshot
    INTO v_content FROM public.pallet_contents
    WHERE id=p_pallet_content_id AND pallet_id=p_pallet_id FOR UPDATE;
  IF NOT FOUND OR v_content.wrr_item_id IS DISTINCT FROM v_case.source_ref_id
     OR v_content.item_id IS DISTINCT FROM v_case.item_id OR v_content.lot_id IS DISTINCT FROM v_case.lot_id
     OR v_content.carton_count < p_cartons OR v_content.quantity < p_quantity
     OR v_content.spq_snapshot <> p_spq OR p_cartons <= 0 OR p_quantity <> p_cartons*p_spq THEN
    RAISE EXCEPTION 'inspection hold source or quantity mismatch' USING ERRCODE = 'check_violation';
  END IF;
  SELECT id, is_active, location_type INTO v_location FROM public.locations WHERE id=p_inspection_location_id FOR UPDATE;
  IF NOT FOUND OR v_location.is_active IS DISTINCT FROM true OR v_location.location_type::text <> 'inspection' THEN
    RAISE EXCEPTION 'active Inspection location is required' USING ERRCODE = 'check_violation';
  END IF;
  IF p_source_allocation_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.pallet_location_allocations a
    WHERE a.id=p_source_allocation_id AND a.pallet_uuid=p_pallet_id
      AND a.pallet_content_id=p_pallet_content_id AND a.location_id=p_inspection_location_id
      AND a.carton_count=p_cartons AND a.quantity=p_quantity AND a.spq_snapshot=p_spq
  ) THEN RAISE EXCEPTION 'inspection source allocation mismatch' USING ERRCODE='check_violation'; END IF;
  INSERT INTO public.inspection_case_pallet_holds
    (inspection_case_id,pallet_id,pallet_content_id,inspection_location_id,source_allocation_id,lot_id,carton_count,quantity,spq_snapshot)
  VALUES (p_case_id,p_pallet_id,p_pallet_content_id,p_inspection_location_id,p_source_allocation_id,v_case.lot_id,p_cartons,p_quantity,p_spq)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;
ALTER FUNCTION rbac_internal.register_inbound_inspection_pallet_hold(uuid,uuid,uuid,uuid,uuid,integer,integer,integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION rbac_internal.register_inbound_inspection_pallet_hold(uuid,uuid,uuid,uuid,uuid,integer,integer,integer) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION rbac_internal.register_inbound_inspection_pallet_hold(uuid,uuid,uuid,uuid,uuid,integer,integer,integer) TO authenticated;

CREATE OR REPLACE FUNCTION rbac_internal.finalize_inbound_inspection_case_holds(p_case_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_case record;
  v_sum record;
  v_group record;
BEGIN
  IF auth.uid() IS NULL OR NOT rbac_internal.has_permission('receiving','confirm','global') THEN
    RAISE EXCEPTION 'receiving.confirm is required' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT ic.id,ic.context_type,ic.status,ic.source_ref_id,ic.lot_id,ic.lot_group_id,ic.held_quantity,ic.held_carton_count,ic.pallet_holds_finalized_at
    INTO v_case FROM public.inspection_cases ic WHERE ic.id=p_case_id FOR UPDATE;
  IF NOT FOUND OR v_case.context_type <> 'inbound' OR v_case.status <> 'open' THEN
    RAISE EXCEPTION 'inbound inspection case is unavailable' USING ERRCODE='check_violation';
  END IF;
  IF v_case.pallet_holds_finalized_at IS NOT NULL THEN RETURN true; END IF;
  SELECT carton_count,quantity,lot_id INTO v_group FROM public.receiving_lot_groups WHERE id=v_case.lot_group_id FOR UPDATE;
  SELECT coalesce(sum(carton_count),0)::integer cartons,coalesce(sum(quantity),0)::integer quantity,count(*)::integer rows
    INTO v_sum FROM public.inspection_case_pallet_holds WHERE inspection_case_id=p_case_id;
  IF NOT FOUND OR v_sum.rows < 1 OR v_sum.cartons <> v_group.carton_count OR v_sum.quantity <> v_group.quantity OR v_case.lot_id <> v_group.lot_id THEN
    RAISE EXCEPTION 'inspection pallet hold slices do not conserve the receiving lot group' USING ERRCODE='check_violation';
  END IF;
  UPDATE public.inspection_cases SET held_carton_count=v_sum.cartons, held_quantity=v_sum.quantity,
    pallet_holds_finalized_at=now(), resolution_version=0
    WHERE id=p_case_id AND pallet_holds_finalized_at IS NULL;
  RETURN true;
END;
$$;
ALTER FUNCTION rbac_internal.finalize_inbound_inspection_case_holds(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION rbac_internal.finalize_inbound_inspection_case_holds(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION rbac_internal.finalize_inbound_inspection_case_holds(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION rbac_internal.commit_inbound_pallet_disposition(
  p_case_id uuid,
  p_idempotency_key uuid,
  p_expected_case_version integer,
  p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_case record;
  v_existing record;
  v_hold record;
  v_outcome jsonb;
  v_payload_fingerprint text;
  v_command_id uuid := gen_random_uuid();
  v_disposition_id uuid;
  v_transaction_id uuid;
  v_child_pallet_id uuid;
  v_child_content_id uuid;
  v_child_code text;
  v_source_whole boolean;
  v_source_content record;
  v_location record;
  v_destination_location_id uuid;
  v_balance record;
  v_rows integer;
  v_cartons integer;
  v_quantity integer;
  v_type text;
  v_status text;
  v_total_cartons integer := 0;
  v_total_quantity integer := 0;
  v_has_failed boolean := false;
  v_result jsonb;
  v_movement_ids jsonb := '[]'::jsonb;
  v_destination jsonb;
  v_actor_role text := 'supervisor';
  v_is_admin boolean := false;
BEGIN
  IF v_actor IS NULL OR NOT rbac_internal.has_permission('inspection','resolve','global') THEN
    RAISE EXCEPTION 'inspection.resolve is required' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.roles r ON r.id=ur.role_id AND r.is_active
    WHERE ur.user_id=v_actor AND r.key='administrator' AND ur.revoked_at IS NULL
      AND ur.valid_from <= now() AND (ur.valid_until IS NULL OR ur.valid_until > now())) INTO v_is_admin;
  IF v_is_admin THEN v_actor_role := 'administrator'; END IF;
  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object'
     OR p_expected_case_version < 0 OR p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'invalid disposition input' USING ERRCODE='check_violation';
  END IF;
  v_payload_fingerprint := encode(sha256(convert_to(p_payload::text,'UTF8')),'hex');

  SELECT * INTO v_case FROM public.inspection_cases WHERE id=p_case_id FOR UPDATE;
  IF NOT FOUND OR v_case.context_type <> 'inbound' OR v_case.source_ref_type <> 'wrr_item' THEN
    RAISE EXCEPTION 'inbound inspection case not found' USING ERRCODE='no_data_found';
  END IF;
  SELECT * INTO v_existing FROM public.inbound_pallet_disposition_commands
    WHERE inspection_case_id=p_case_id AND idempotency_key=p_idempotency_key;
  IF FOUND THEN
    IF v_existing.actor_user_id <> v_actor OR v_existing.payload_fingerprint <> v_payload_fingerprint THEN
      RAISE EXCEPTION 'idempotency key was reused with a different actor or payload' USING ERRCODE='unique_violation';
    END IF;
    RETURN v_existing.result || jsonb_build_object('replayed',true);
  END IF;
  IF v_case.status <> 'open' THEN RAISE EXCEPTION 'inspection case is already terminal' USING ERRCODE='check_violation'; END IF;
  IF v_case.opened_by = v_actor THEN RAISE EXCEPTION 'the case opener cannot resolve the same inbound case' USING ERRCODE='insufficient_privilege'; END IF;
  IF v_case.pallet_holds_finalized_at IS NULL OR v_case.resolution_version <> p_expected_case_version THEN
    RAISE EXCEPTION 'inspection case version or pallet hold manifest is stale' USING ERRCODE='serialization_failure';
  END IF;
  SELECT coalesce(sum(carton_count),0)::integer cartons,coalesce(sum(quantity),0)::integer quantity,count(*)::integer rows
    INTO v_cartons, v_quantity, v_rows FROM public.inspection_case_pallet_holds WHERE inspection_case_id=p_case_id;
  IF v_cartons <> v_case.held_carton_count OR v_quantity <> v_case.held_quantity OR v_rows < 1 THEN
    RAISE EXCEPTION 'case pallet holds do not match held quantities' USING ERRCODE='check_violation';
  END IF;

  IF p_payload->>'mode' = 'hold' THEN
    IF jsonb_typeof(coalesce(p_payload->'outcomes','[]'::jsonb)) <> 'array'
       OR jsonb_array_length(coalesce(p_payload->'outcomes','[]'::jsonb)) <> 0
       OR btrim(coalesce(p_payload->>'holdReason','')) = '' THEN
      RAISE EXCEPTION 'hold requires a reason and no terminal outcomes' USING ERRCODE='check_violation';
    END IF;
    FOR v_hold IN SELECT * FROM public.inspection_case_pallet_holds WHERE inspection_case_id=p_case_id ORDER BY id FOR UPDATE LOOP
      INSERT INTO public.inspection_dispositions
        (inspection_case_id,disposition_type,quantity_affected,notes,applied_by,command_id,outcome_line_key,source_hold_id)
      VALUES (p_case_id,'hold',v_hold.quantity,btrim(p_payload->>'holdReason'),v_actor,v_command_id,'hold:'||v_hold.id::text,v_hold.id);
    END LOOP;
    UPDATE public.inspection_cases SET resolution_version=resolution_version+1 WHERE id=p_case_id;
    v_result := jsonb_build_object('caseId',p_case_id,'status','open','commandId',v_command_id,'replayed',false,'movementIds',v_movement_ids);
    INSERT INTO public.inbound_pallet_disposition_commands
      (id,inspection_case_id,idempotency_key,payload_fingerprint,request_payload,expected_case_version,actor_user_id,terminal,result)
    VALUES (v_command_id,p_case_id,p_idempotency_key,v_payload_fingerprint,p_payload,p_expected_case_version,v_actor,false,v_result);
    INSERT INTO public.audit_log (actor_user_id,actor_role,action,entity_type,entity_id,audit_module,audit_severity,diff_data,correlation_id)
    VALUES (v_actor,v_actor_role,'inbound_pallet_disposition_applied','inspection_cases',p_case_id,'floor_stock','warning',jsonb_build_object('mode','hold','reason',btrim(p_payload->>'holdReason'),'caseVersion',p_expected_case_version),v_command_id);
    RETURN v_result;
  END IF;

  IF p_payload->>'mode' <> 'terminal' OR jsonb_typeof(p_payload->'outcomes') <> 'array'
     OR jsonb_array_length(p_payload->'outcomes') = 0 THEN
    RAISE EXCEPTION 'terminal disposition requires outcomes' USING ERRCODE='check_violation';
  END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(p_payload->'outcomes'))
     <> (SELECT count(DISTINCT outcome.value->>'outcomeLineKey')
         FROM jsonb_array_elements(p_payload->'outcomes') AS outcome(value)) THEN
    RAISE EXCEPTION 'outcome line keys must be unique' USING ERRCODE='unique_violation';
  END IF;
  FOR v_hold IN SELECT * FROM public.inspection_case_pallet_holds WHERE inspection_case_id=p_case_id ORDER BY id FOR UPDATE LOOP
    SELECT coalesce(sum((outcome.value->>'cartons')::integer),0)::integer cartons,
           coalesce(sum((outcome.value->>'quantity')::integer),0)::integer quantity
      INTO v_cartons,v_quantity
      FROM jsonb_array_elements(p_payload->'outcomes') AS outcome(value)
      WHERE outcome.value->>'sourceHoldId'=v_hold.id::text;
    IF v_cartons <> v_hold.carton_count OR v_quantity <> v_hold.quantity THEN
      RAISE EXCEPTION 'outcome rows must conserve every source pallet hold' USING ERRCODE='check_violation';
    END IF;
  END LOOP;

  PERFORM set_config('wims.inbound_disposition_command_id',v_command_id::text,true);

  FOR v_outcome IN SELECT outcome.value FROM jsonb_array_elements(p_payload->'outcomes') AS outcome(value)
    ORDER BY outcome.value->>'outcomeLineKey' LOOP
    v_destination_location_id := NULL;
    SELECT * INTO v_hold FROM public.inspection_case_pallet_holds
      WHERE id=(v_outcome->>'sourceHoldId')::uuid AND inspection_case_id=p_case_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'outcome source hold is not part of this case' USING ERRCODE='foreign_key_violation'; END IF;
    v_cartons := (v_outcome->>'cartons')::integer;
    v_quantity := (v_outcome->>'quantity')::integer;
    v_type := v_outcome->>'type';
    IF v_cartons <= 0 OR v_quantity <> v_cartons * v_hold.spq_snapshot
       OR (v_outcome->>'spqSnapshot')::integer <> v_hold.spq_snapshot THEN
      RAISE EXCEPTION 'outcome quantity does not conserve cartons and SPQ' USING ERRCODE='check_violation';
    END IF;
    IF v_type NOT IN ('store','return_to_party','write_off') THEN RAISE EXCEPTION 'unsupported inbound outcome' USING ERRCODE='check_violation'; END IF;
    IF v_type='store' THEN
      SELECT id,is_active,location_type INTO v_location FROM public.locations
        WHERE id=(v_outcome->>'destinationLocationId')::uuid FOR UPDATE;
      IF NOT FOUND OR v_location.is_active IS DISTINCT FROM true OR v_location.location_type::text <> 'storage' THEN
        RAISE EXCEPTION 'active Storage destination is required' USING ERRCODE='check_violation';
      END IF;
      v_destination_location_id := v_location.id;
    ELSIF v_type='return_to_party' THEN
      IF (v_outcome->>'recipientPartyId') IS NULL
         OR (v_outcome->>'recipientPartyId')::uuid <> v_case.party_id
         OR v_outcome->>'physicalAttested' <> 'true'
         OR btrim(coalesce(v_outcome->>'reason','')) = '' THEN
        RAISE EXCEPTION 'party return requires recipient, reason, and physical departure attestation' USING ERRCODE='check_violation';
      END IF;
      v_has_failed := true;
    ELSE
      IF NOT v_is_admin OR v_outcome->>'administratorConfirmed' <> 'true'
         OR v_outcome->>'physicalAttested' <> 'true' OR btrim(coalesce(v_outcome->>'reason','')) = '' THEN
        RAISE EXCEPTION 'write-off requires Administrator confirmation, reason, and physical removal attestation' USING ERRCODE='insufficient_privilege';
      END IF;
      v_has_failed := true;
    END IF;
    v_total_cartons := v_total_cartons + v_cartons;
    v_total_quantity := v_total_quantity + v_quantity;

    SELECT p.id,p.pallet_id,p.status,p.location_id,pc.carton_count,pc.wrr_item_id,pc.item_id,pc.lot_id,
      pc.unit_cbm_snapshot,pc.unit_weight_kg_snapshot,coalesce(i.code,'') item_code,l.lot_number,l.flow_type
      INTO v_source_content
      FROM public.pallets p JOIN public.pallet_contents pc ON pc.id=v_hold.pallet_content_id AND pc.pallet_id=p.id
      JOIN public.items i ON i.id=pc.item_id JOIN public.lots l ON l.id=pc.lot_id
      WHERE p.id=v_hold.pallet_id FOR UPDATE OF p,pc;
    IF NOT FOUND OR v_source_content.status <> 'active' OR v_source_content.location_id IS DISTINCT FROM v_hold.inspection_location_id THEN
      RAISE EXCEPTION 'source Pallet ID is no longer at the Inspection location' USING ERRCODE='serialization_failure';
    END IF;
    SELECT coalesce(sum(pc.carton_count),0)::integer into v_rows FROM public.pallet_contents pc WHERE pc.pallet_id=v_hold.pallet_id;
    SELECT count(*)::integer INTO v_quantity FROM jsonb_array_elements(p_payload->'outcomes') AS outcome(value)
      WHERE outcome.value->>'sourceHoldId'=v_hold.id::text;
    v_source_whole := v_source_content.carton_count = v_hold.carton_count AND v_rows = v_hold.carton_count AND v_quantity=1;

    SELECT id,qty_remaining,qty_committed,version INTO v_balance FROM public.lot_location_balances
      WHERE lot_id=v_hold.lot_id AND location_id=v_hold.inspection_location_id FOR UPDATE;
    IF NOT FOUND OR v_balance.qty_remaining < v_cartons*v_hold.spq_snapshot
       OR v_balance.qty_remaining - v_balance.qty_committed < v_cartons*v_hold.spq_snapshot THEN
      RAISE EXCEPTION 'Inspection balance is insufficient or reserved' USING ERRCODE='serialization_failure';
    END IF;
    UPDATE public.lot_location_balances SET qty_remaining=qty_remaining-v_cartons*v_hold.spq_snapshot,
      version=version+1,updated_at=now() WHERE id=v_balance.id;

    IF v_type='store' THEN
      INSERT INTO public.lot_location_balances (lot_id,location_id,qty_received,qty_remaining,qty_committed)
      VALUES (v_hold.lot_id,v_destination_location_id,v_cartons*v_hold.spq_snapshot,v_cartons*v_hold.spq_snapshot,0)
      ON CONFLICT (lot_id,location_id) DO UPDATE SET qty_remaining=public.lot_location_balances.qty_remaining+EXCLUDED.qty_remaining,
        version=public.lot_location_balances.version+1,updated_at=now();
    END IF;

    INSERT INTO public.inventory_transactions
      (transaction_number,lot_id,item_id,movement_type,from_location_id,to_location_id,qty,flow_type,performed_by_user_id)
    VALUES ('IPD-'||left(replace(p_case_id::text,'-',''),12)||'-'||substr(md5(p_idempotency_key::text||(v_outcome->>'outcomeLineKey')),1,8),
      v_hold.lot_id,v_source_content.item_id,CASE WHEN v_type='store' THEN 'transfer'::public.movement_type ELSE 'inventory_reconciliation'::public.movement_type END,
      v_hold.inspection_location_id,v_destination_location_id,v_cartons*v_hold.spq_snapshot,v_source_content.flow_type,v_actor)
    RETURNING id INTO v_transaction_id;

    INSERT INTO public.inspection_dispositions
      (inspection_case_id,disposition_type,quantity_affected,notes,applied_by,command_id,outcome_line_key,source_hold_id)
    VALUES (p_case_id,v_type,v_cartons*v_hold.spq_snapshot,nullif(btrim(v_outcome->>'reason'),''),v_actor,v_command_id,
      v_outcome->>'outcomeLineKey',v_hold.id) RETURNING id INTO v_disposition_id;

    IF v_source_whole THEN
      IF v_type='store' THEN
        UPDATE public.pallets SET location_id=v_destination_location_id,updated_at=now() WHERE id=v_hold.pallet_id;
        v_child_pallet_id := v_hold.pallet_id;
        v_child_content_id := v_hold.pallet_content_id;
      ELSE
        UPDATE public.pallets SET status=CASE WHEN v_type='return_to_party' THEN 'released' ELSE 'consumed' END,
          location_id=NULL,updated_at=now() WHERE id=v_hold.pallet_id;
        v_child_pallet_id := v_hold.pallet_id;
        v_child_content_id := v_hold.pallet_content_id;
      END IF;
    ELSE
      v_child_code := 'DSGC-PLT-'||to_char((now() AT TIME ZONE 'Asia/Manila')::date,'YYYYMMDD')||'-'||lpad(nextval('public.pallet_id_seq')::text,6,'0');
      INSERT INTO public.pallets
        (pallet_id,handling_unit_type,item_id,lot_id,lot_number,wrr_item_id,carton_count,status,parent_pallet_id,location_id,
         length_cm,width_cm,height_cm,weight_kg)
      SELECT v_child_code,'pallet',sc.item_id,sc.lot_id,sc.lot_number,sc.wrr_item_id,v_cartons,
        CASE WHEN v_type='store' THEN 'active' WHEN v_type='return_to_party' THEN 'released' ELSE 'consumed' END,
        v_hold.pallet_id,v_destination_location_id,
        p.length_cm,p.width_cm,p.height_cm,p.weight_kg
      FROM public.pallets p CROSS JOIN (SELECT v_source_content.item_id item_id,v_source_content.lot_id lot_id,
        v_source_content.lot_number lot_number,v_source_content.wrr_item_id wrr_item_id) sc
      WHERE p.id=v_hold.pallet_id RETURNING id INTO v_child_pallet_id;
      INSERT INTO public.inbound_pallet_disposition_content_staging
        (command_id,outcome_line_key,source_hold_id,source_pallet_id,child_pallet_id,wrr_item_id,item_id,lot_id,
         destination_location_id,carton_count,quantity,spq_snapshot,actor_user_id)
      VALUES (v_command_id,v_outcome->>'outcomeLineKey',v_hold.id,v_hold.pallet_id,v_child_pallet_id,
        v_source_content.wrr_item_id,v_source_content.item_id,v_source_content.lot_id,
        v_destination_location_id,v_cartons,v_cartons*v_hold.spq_snapshot,
        v_hold.spq_snapshot,v_actor);
      INSERT INTO public.pallet_contents
        (pallet_id,wrr_item_id,item_id,lot_id,carton_count,quantity,spq_snapshot,unit_cbm_snapshot,unit_weight_kg_snapshot)
      SELECT v_child_pallet_id,v_source_content.wrr_item_id,v_source_content.item_id,v_source_content.lot_id,
        v_cartons,v_cartons*v_hold.spq_snapshot,v_hold.spq_snapshot,v_source_content.unit_cbm_snapshot,v_source_content.unit_weight_kg_snapshot
      RETURNING id INTO v_child_content_id;
    END IF;

    -- Placement rows are immutable. The disposition movement below removes
    -- stock from the source allocation; storage creates a new destination row.
    IF v_type='store' THEN
      INSERT INTO public.pallet_location_allocations
        (pallet_uuid,pallet_content_id,wrr_item_id,item_id,item_code,lot_id,lot_number,location_id,carton_count,quantity,spq_snapshot,
         unit_cbm,unit_weight_kg,committed_by_user_id)
      VALUES (v_child_pallet_id,v_child_content_id,v_source_content.wrr_item_id,v_source_content.item_id,v_source_content.item_code,
        v_source_content.lot_id,v_source_content.lot_number,v_destination_location_id,v_cartons,v_cartons*v_hold.spq_snapshot,v_hold.spq_snapshot,
        v_source_content.unit_cbm_snapshot,v_source_content.unit_weight_kg_snapshot,v_actor);
    END IF;

    INSERT INTO public.inbound_pallet_disposition_movements
      (command_id,outcome_line_key,inspection_disposition_id,inspection_case_id,source_hold_id,source_pallet_id,
       source_pallet_content_id,source_allocation_id,source_location_id,lot_id,outcome_type,destination_pallet_id,
       destination_pallet_content_id,destination_location_id,recipient_party_id,carton_count,quantity,spq_snapshot,
       inventory_transaction_id,reason,physical_attested_by_user_id,physical_attested_at,write_off_confirmed_by_user_id,
       write_off_confirmed_at,actor_user_id)
    VALUES (v_command_id,v_outcome->>'outcomeLineKey',v_disposition_id,p_case_id,v_hold.id,v_hold.pallet_id,
      v_hold.pallet_content_id,v_hold.source_allocation_id,v_hold.inspection_location_id,v_hold.lot_id,v_type,
      CASE WHEN v_type='store' OR NOT v_source_whole THEN v_child_pallet_id ELSE NULL END,
      CASE WHEN v_type='store' OR NOT v_source_whole THEN v_child_content_id ELSE NULL END,
      v_destination_location_id,
      CASE WHEN v_type='return_to_party' THEN (v_outcome->>'recipientPartyId')::uuid ELSE NULL END,
      v_cartons,v_cartons*v_hold.spq_snapshot,v_hold.spq_snapshot,v_transaction_id,nullif(btrim(v_outcome->>'reason'),''),
      CASE WHEN v_type IN ('return_to_party','write_off') THEN v_actor ELSE NULL END,
      CASE WHEN v_type IN ('return_to_party','write_off') THEN now() ELSE NULL END,
      CASE WHEN v_type='write_off' THEN v_actor ELSE NULL END,
      CASE WHEN v_type='write_off' THEN now() ELSE NULL END,v_actor);

    IF v_type='store' AND NOT v_source_whole THEN
      INSERT INTO public.pallet_events (pallet_id,event_type,event_data,actor_user_id)
      VALUES (v_hold.pallet_id,'inspection_disposition_split',jsonb_build_object('caseId',p_case_id,'childPalletId',v_child_pallet_id,'cartons',v_cartons),v_actor),
        (v_child_pallet_id,'inspection_disposition_store',jsonb_build_object('caseId',p_case_id,'sourcePalletId',v_hold.pallet_id,'locationId',v_destination_location_id,'cartons',v_cartons),v_actor);
    ELSE
      INSERT INTO public.pallet_events (pallet_id,event_type,event_data,actor_user_id)
      VALUES (v_hold.pallet_id,'inspection_disposition_'||v_type,jsonb_build_object('caseId',p_case_id,'cartons',v_cartons,'locationId',v_destination_location_id),v_actor);
    END IF;
    DELETE FROM public.inbound_pallet_disposition_content_staging
      WHERE command_id=v_command_id AND outcome_line_key=v_outcome->>'outcomeLineKey';
    v_movement_ids := v_movement_ids || jsonb_build_array(v_transaction_id);
  END LOOP;

  IF EXISTS (SELECT 1 FROM public.inbound_pallet_disposition_content_staging WHERE command_id=v_command_id) THEN
    RAISE EXCEPTION 'inbound disposition child manifest staging was not cleared' USING ERRCODE='check_violation';
  END IF;

  -- A source pallet with no remaining allocated quantity is no longer active.
  UPDATE public.pallets p SET status='consumed',updated_at=now()
  WHERE p.status='active' AND p.id IN (
    SELECT DISTINCT h.pallet_id FROM public.inbound_pallet_disposition_movements m
    JOIN public.inspection_case_pallet_holds h ON h.id=m.source_hold_id
    WHERE m.command_id=v_command_id
  ) AND NOT EXISTS (
    SELECT 1 FROM public.pallet_location_allocations a
    WHERE a.pallet_uuid=p.id AND a.carton_count
      - coalesce((SELECT sum(pm.cartons_removed) FROM public.pallet_allocation_movements pm
        WHERE pm.pallet_content_id=a.pallet_content_id AND pm.location_id=a.location_id),0)
      - coalesce((SELECT sum(im.carton_count) FROM public.inbound_pallet_disposition_movements im
        WHERE im.source_pallet_content_id=a.pallet_content_id AND im.source_location_id=a.location_id),0)
      + coalesce((SELECT sum(c.cartons_delta) FROM public.pallet_count_adjustments c
        WHERE c.pallet_location_allocation_id=a.id),0) > 0
  );

  v_status := CASE WHEN v_has_failed THEN 'failed' ELSE 'passed' END;
  UPDATE public.inspection_cases SET status=v_status,resolved_by=v_actor,resolved_at=now(),resolution_version=resolution_version+1
    WHERE id=p_case_id AND status='open' AND resolution_version=p_expected_case_version;
  IF NOT FOUND THEN RAISE EXCEPTION 'inspection case changed during disposition' USING ERRCODE='serialization_failure'; END IF;
  UPDATE public.lots SET status=CASE
    WHEN EXISTS (SELECT 1 FROM public.inspection_cases ic WHERE ic.lot_id=public.lots.id AND ic.context_type='inbound' AND ic.status='open') THEN 'quarantined'::public.lot_status
    WHEN coalesce((SELECT sum(b.qty_remaining) FROM public.lot_location_balances b WHERE b.lot_id=public.lots.id),0)=0 THEN 'depleted'::public.lot_status
    ELSE 'available'::public.lot_status END
    WHERE id=v_case.lot_id;

  v_result := jsonb_build_object('caseId',p_case_id,'status',v_status,'commandId',v_command_id,'replayed',false,'movementIds',v_movement_ids,
    'cartons',v_total_cartons,'quantity',v_total_quantity);
  INSERT INTO public.inbound_pallet_disposition_commands
    (id,inspection_case_id,idempotency_key,payload_fingerprint,request_payload,expected_case_version,actor_user_id,terminal,result)
  VALUES (v_command_id,p_case_id,p_idempotency_key,v_payload_fingerprint,p_payload,p_expected_case_version,v_actor,true,v_result);
  INSERT INTO public.audit_log (actor_user_id,actor_role,action,entity_type,entity_id,audit_module,audit_severity,diff_data,correlation_id)
  VALUES (v_actor,v_actor_role,'inbound_pallet_disposition_applied','inspection_cases',p_case_id,'floor_stock',
    CASE WHEN v_status='failed' THEN 'warning'::public.audit_severity ELSE 'info'::public.audit_severity END,
    jsonb_build_object('status',v_status,'cartons',v_total_cartons,'quantity',v_total_quantity,'outcomes',p_payload->'outcomes'),v_command_id);
  RETURN v_result;
END;
$$;
ALTER FUNCTION rbac_internal.commit_inbound_pallet_disposition(uuid,uuid,integer,jsonb) OWNER TO postgres;
REVOKE ALL ON FUNCTION rbac_internal.commit_inbound_pallet_disposition(uuid,uuid,integer,jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION rbac_internal.commit_inbound_pallet_disposition(uuid,uuid,integer,jsonb) TO authenticated;

INSERT INTO public.audit_action_catalog (action,audit_module,audit_severity,description)
VALUES ('inbound_pallet_disposition_applied','floor_stock','warning','An inbound Inspection quantity was held, stored, returned, or written off with pallet provenance.')
ON CONFLICT (action) DO UPDATE SET audit_module=EXCLUDED.audit_module,audit_severity=EXCLUDED.audit_severity,description=EXCLUDED.description;

COMMIT;

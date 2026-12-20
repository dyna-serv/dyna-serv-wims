-- Spec 24 approved opening-stock Palletize workflow.
-- Staging remains isolated from canonical stock until atomic commit.
CREATE TABLE public.migration_opening_counts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES public.migration_batches(id) ON DELETE CASCADE,
  source_row_id uuid NOT NULL UNIQUE,
  flow_type flow_type NOT NULL,
  item_id uuid NOT NULL REFERENCES public.items(id) ON DELETE RESTRICT,
  owner_party_id uuid REFERENCES public.parties(id) ON DELETE RESTRICT,
  lot_number varchar(100) NOT NULL,
  source_location_id uuid NOT NULL REFERENCES public.locations(id) ON DELETE RESTRICT,
  book_quantity integer NOT NULL CHECK (book_quantity > 0),
  counted_quantity integer CHECK (counted_quantity IS NULL OR counted_quantity >= 0),
  variance_resolution_note text,
  variance_resolved_by_user_id uuid,
  variance_resolved_at timestamptz,
  spq_snapshot integer NOT NULL CHECK (spq_snapshot > 0),
  count_attested boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT migration_opening_counts_source_batch_fk
    FOREIGN KEY (source_row_id, batch_id)
    REFERENCES public.migration_source_rows(id, batch_id) ON DELETE RESTRICT,
  CONSTRAINT migration_opening_counts_owner_check
    CHECK (flow_type <> 'vmi' OR owner_party_id IS NOT NULL),
  CONSTRAINT migration_opening_counts_attested_check
    CHECK (NOT count_attested OR counted_quantity IS NOT NULL),
  CONSTRAINT migration_opening_counts_variance_resolution_check
    CHECK ((variance_resolution_note IS NULL AND variance_resolved_by_user_id IS NULL AND variance_resolved_at IS NULL)
        OR (length(btrim(variance_resolution_note)) > 0 AND variance_resolved_by_user_id IS NOT NULL AND variance_resolved_at IS NOT NULL))
);
CREATE INDEX migration_opening_counts_batch_idx ON public.migration_opening_counts(batch_id);

CREATE TABLE public.migration_opening_manifests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES public.migration_batches(id) ON DELETE CASCADE,
  client_key uuid NOT NULL,
  issued_pallet_id varchar(40) NOT NULL UNIQUE,
  location_id uuid NOT NULL REFERENCES public.locations(id) ON DELETE RESTRICT,
  parent_manifest_id uuid REFERENCES public.migration_opening_manifests(id) ON DELETE RESTRICT,
  pallet_id uuid UNIQUE REFERENCES public.pallets(id) ON DELETE RESTRICT,
  location_verified_by_user_id uuid,
  location_verified_at timestamptz,
  status varchar(20) NOT NULL DEFAULT 'staged' CHECK (status IN ('staged', 'committed')),
  created_by_user_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (batch_id, client_key),
  UNIQUE (id, batch_id),
  CONSTRAINT migration_opening_manifests_location_verification_check
    CHECK ((location_verified_at IS NULL AND location_verified_by_user_id IS NULL)
        OR (location_verified_at IS NOT NULL AND location_verified_by_user_id IS NOT NULL))
);
CREATE INDEX migration_opening_manifests_batch_idx ON public.migration_opening_manifests(batch_id, status);

CREATE TABLE public.migration_opening_manifest_contents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES public.migration_batches(id) ON DELETE CASCADE,
  manifest_id uuid NOT NULL REFERENCES public.migration_opening_manifests(id) ON DELETE CASCADE,
  source_row_id uuid NOT NULL REFERENCES public.migration_source_rows(id) ON DELETE RESTRICT,
  quantity integer NOT NULL CHECK (quantity > 0),
  carton_count integer NOT NULL CHECK (carton_count >= 0),
  loose_quantity integer NOT NULL DEFAULT 0 CHECK (loose_quantity >= 0),
  spq_snapshot integer NOT NULL CHECK (spq_snapshot > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT migration_opening_manifest_quantity_matches_spq
    CHECK (quantity = carton_count * spq_snapshot + loose_quantity),
  CONSTRAINT migration_opening_manifest_contents_source_batch_fk
    FOREIGN KEY (source_row_id, batch_id)
    REFERENCES public.migration_source_rows(id, batch_id) ON DELETE RESTRICT,
  CONSTRAINT migration_opening_manifest_contents_manifest_batch_fk
    FOREIGN KEY (manifest_id, batch_id)
    REFERENCES public.migration_opening_manifests(id, batch_id) ON DELETE CASCADE,
  UNIQUE (manifest_id, source_row_id)
);
CREATE INDEX migration_opening_manifest_contents_source_idx
  ON public.migration_opening_manifest_contents(source_row_id);

ALTER TABLE public.pallets
  ADD CONSTRAINT pallets_migration_has_no_wrr
    CHECK (migration_batch_id IS NULL OR wrr_item_id IS NULL);

ALTER TABLE public.pallet_contents
  ALTER COLUMN wrr_item_id DROP NOT NULL,
  DROP CONSTRAINT IF EXISTS pallet_contents_provenance_required,
  ADD CONSTRAINT pallet_contents_provenance_required CHECK (
    (wrr_item_id IS NOT NULL AND migration_batch_id IS NULL AND migration_source_row_id IS NULL)
    OR (wrr_item_id IS NULL AND migration_batch_id IS NOT NULL AND migration_source_row_id IS NOT NULL)
  );
CREATE UNIQUE INDEX pallet_contents_migration_source_unique
  ON public.pallet_contents(pallet_id, migration_source_row_id)
  WHERE migration_source_row_id IS NOT NULL;

ALTER TABLE public.pallet_location_allocations
  ADD COLUMN loose_quantity integer NOT NULL DEFAULT 0 CHECK (loose_quantity >= 0);
ALTER TABLE public.pallet_location_allocations
  DROP CONSTRAINT IF EXISTS pallet_location_allocations_quantity_matches_spq,
  ADD CONSTRAINT pallet_location_allocations_quantity_matches_spq CHECK (
    quantity = (carton_count - CASE WHEN loose_quantity > 0 THEN 1 ELSE 0 END) * spq_snapshot + loose_quantity
    AND loose_quantity < spq_snapshot
  );

ALTER TABLE public.pallet_events DROP CONSTRAINT IF EXISTS pallet_events_type_check;
ALTER TABLE public.pallet_events ADD CONSTRAINT pallet_events_type_check CHECK (
  event_type IN ('received','label_reprinted','split','breakout','placed','released','outbound_created','outbound_verified','outbound_dispatched','outbound_label_print_requested','source_pick_consumed','turnover_palletized','opening_migration_committed')
);

DROP POLICY IF EXISTS pallet_location_allocations_opening_migration_insert ON public.pallet_location_allocations;
CREATE POLICY pallet_location_allocations_opening_migration_insert
  ON public.pallet_location_allocations FOR INSERT TO authenticated
  WITH CHECK (
    migration_batch_id IS NOT NULL
    AND migration_source_row_id IS NOT NULL
    AND committed_by_user_id = public.receiving_actor_id()
    AND rbac_internal.has_permission('parties', 'manage', 'global')
  );

-- Opening balances can produce one stock-effect transaction per physical
-- destination location when a real source balance is split across pallets.
DROP INDEX public.inventory_transactions_historical_source_unique;
CREATE UNIQUE INDEX inventory_transactions_historical_source_location_unique
  ON public.inventory_transactions(
    migration_batch_id,
    migration_source_row_id,
    movement_type,
    COALESCE(to_location_id, from_location_id)
  ) WHERE origin_type = 'historical_import';

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'migration_opening_counts',
    'migration_opening_manifests',
    'migration_opening_manifest_contents'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (rbac_internal.has_permission(''parties'', ''manage'', ''global'')) WITH CHECK (rbac_internal.has_permission(''parties'', ''manage'', ''global''))',
      t || '_admin_only', t
    );
  END LOOP;
END $$;

ALTER TABLE public.pallet_contents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pallet_contents FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pallet_contents_migration_insert ON public.pallet_contents;
CREATE POLICY pallet_contents_migration_insert ON public.pallet_contents
  FOR INSERT TO authenticated
  WITH CHECK (
    migration_source_row_id IS NOT NULL
    AND rbac_internal.has_permission('parties', 'manage', 'global')
  );

DROP POLICY IF EXISTS lot_location_balances_opening_migration_insert ON public.lot_location_balances;
CREATE POLICY lot_location_balances_opening_migration_insert
  ON public.lot_location_balances FOR INSERT TO authenticated
  WITH CHECK (rbac_internal.has_permission('parties', 'manage', 'global'));
DROP POLICY IF EXISTS lot_location_balances_opening_migration_update ON public.lot_location_balances;
CREATE POLICY lot_location_balances_opening_migration_update
  ON public.lot_location_balances FOR UPDATE TO authenticated
  USING (rbac_internal.has_permission('parties', 'manage', 'global'))
  WITH CHECK (rbac_internal.has_permission('parties', 'manage', 'global'));
GRANT UPDATE ON public.lot_location_balances TO authenticated;

CREATE OR REPLACE FUNCTION public.pallet_contents_integrity_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  lot_item uuid;
  lot_line uuid;
  line_owner uuid;
  item_owner uuid;
  item_active boolean;
  lot_batch_id uuid;
  pallet_batch_id uuid;
BEGIN
  SELECT item_id, migration_batch_id, wrr_item_id INTO lot_item, lot_batch_id, lot_line
    FROM public.lots WHERE id = NEW.lot_id;
  SELECT migration_batch_id INTO pallet_batch_id
    FROM public.pallets WHERE id = NEW.pallet_id;
  IF NEW.wrr_item_id IS NULL THEN
    IF NEW.migration_source_row_id IS NULL
       OR pallet_batch_id IS NULL
       OR NOT rbac_internal.has_permission('parties', 'manage', 'global')
       OR (lot_batch_id IS NOT NULL AND lot_batch_id IS DISTINCT FROM pallet_batch_id)
       OR NOT EXISTS (
         SELECT 1 FROM public.migration_source_rows r
         JOIN public.migration_batches b ON b.id = r.batch_id
         JOIN public.migration_sheet_scopes s ON s.id = r.scope_id
         JOIN public.items i ON i.id = NEW.item_id
         JOIN public.lots l ON l.id = NEW.lot_id
         WHERE r.id = NEW.migration_source_row_id AND r.batch_id = pallet_batch_id
           AND r.phase = 'opening_snapshot' AND b.status IN ('approved', 'committed')
           AND s.flow_type = l.flow_type AND i.id = l.item_id AND lower(l.lot_number) = lower(r.normalized_data->>'lot_number')
           AND lower(i.code) = lower(r.normalized_data->>'item_code')
           AND ((s.flow_type <> 'vmi' AND l.owner_party_id IS NOT DISTINCT FROM (SELECT p.id FROM public.parties p WHERE lower(p.name)=lower(r.normalized_data->>'owner_party') LIMIT 1))
             OR (s.flow_type = 'vmi' AND l.owner_party_id=(SELECT p.id FROM public.parties p WHERE lower(p.name)=lower(r.normalized_data->>'owner_party') LIMIT 1)))
       ) THEN
      RAISE EXCEPTION 'migration pallet contents require an approved opening source row and matching batch'
        USING ERRCODE = 'check_violation';
    END IF;
    SELECT is_active INTO item_active FROM public.items WHERE id = NEW.item_id;
    IF item_active IS DISTINCT FROM true OR lot_item IS DISTINCT FROM NEW.item_id THEN
      RAISE EXCEPTION 'migration pallet content item must be active and match its lot'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  SELECT wi.item_id INTO lot_item FROM public.wrr_items wi WHERE wi.id = NEW.wrr_item_id;
  SELECT l.wrr_item_id INTO lot_line FROM public.lots l WHERE l.id = NEW.lot_id;
  IF lot_item IS DISTINCT FROM NEW.item_id OR lot_line IS DISTINCT FROM NEW.wrr_item_id THEN
    RAISE EXCEPTION 'pallet content item, lot and WRR line must identify the same enrolled item and receipt'
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT wd.vendor_party_id INTO line_owner
    FROM public.wrr_items wi JOIN public.wrr_documents wd ON wd.id = wi.wrr_id
    WHERE wi.id = NEW.wrr_item_id;
  SELECT i.default_supplier_party_id, i.is_active INTO item_owner, item_active
    FROM public.items i WHERE i.id = NEW.item_id;
  IF item_active IS DISTINCT FROM true OR item_owner IS DISTINCT FROM line_owner THEN
    RAISE EXCEPTION 'pallet content item must be active and enrolled to the WRR organization'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.pallet_contents_integrity_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.pallet_contents_integrity_guard() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.pallet_location_allocation_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  draft_row record;
  draft_allocation_row record;
  pallet_row record;
  content_row record;
  location_row record;
  lot_row record;
  allocated_cartons integer;
  allocated_quantity integer;
BEGIN
  IF NEW.migration_batch_id IS NOT NULL THEN
    IF NOT rbac_internal.has_permission('parties', 'manage', 'global')
       OR NEW.committed_by_user_id IS DISTINCT FROM public.receiving_actor_id()
       OR NEW.migration_source_row_id IS NULL
       OR NEW.draft_id IS NOT NULL OR NEW.draft_allocation_id IS NOT NULL OR NEW.wrr_item_id IS NOT NULL THEN
      RAISE EXCEPTION 'administrator and exact migration provenance are required for turnover allocation'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    SELECT p.status, p.parent_pallet_id, p.migration_batch_id, p.location_id
      INTO pallet_row FROM public.pallets p WHERE p.id = NEW.pallet_uuid;
    IF NOT FOUND OR pallet_row.status <> 'active' OR pallet_row.parent_pallet_id IS NOT NULL
       OR pallet_row.migration_batch_id IS DISTINCT FROM NEW.migration_batch_id
       OR pallet_row.location_id IS DISTINCT FROM NEW.location_id THEN
      RAISE EXCEPTION 'turnover allocation must match its active pallet and storage position'
        USING ERRCODE = 'check_violation';
    END IF;
    SELECT pc.pallet_id, pc.wrr_item_id, pc.migration_batch_id, pc.migration_source_row_id,
           pc.item_id, pc.lot_id, pc.carton_count, pc.quantity, pc.spq_snapshot
      INTO content_row FROM public.pallet_contents pc WHERE pc.id = NEW.pallet_content_id;
    IF NOT FOUND OR content_row.pallet_id IS DISTINCT FROM NEW.pallet_uuid
       OR content_row.wrr_item_id IS NOT NULL
       OR content_row.migration_batch_id IS DISTINCT FROM NEW.migration_batch_id
       OR content_row.migration_source_row_id IS DISTINCT FROM NEW.migration_source_row_id
       OR content_row.item_id IS DISTINCT FROM NEW.item_id
       OR content_row.lot_id IS DISTINCT FROM NEW.lot_id
       OR content_row.carton_count IS DISTINCT FROM NEW.carton_count
       OR content_row.quantity IS DISTINCT FROM NEW.quantity
       OR content_row.spq_snapshot IS DISTINCT FROM NEW.spq_snapshot THEN
      RAISE EXCEPTION 'turnover allocation must exactly match its pallet content row'
        USING ERRCODE = 'check_violation';
    END IF;
    SELECT l.migration_batch_id, l.migration_source_row_id, l.item_id, l.lot_number,
           l.spq_snapshot, i.code
      INTO lot_row FROM public.lots l JOIN public.items i ON i.id = l.item_id WHERE l.id = NEW.lot_id;
    IF NOT FOUND OR lot_row.migration_batch_id IS DISTINCT FROM NEW.migration_batch_id
       OR lot_row.migration_source_row_id IS DISTINCT FROM NEW.migration_source_row_id
       OR lot_row.item_id IS DISTINCT FROM NEW.item_id
       OR lot_row.lot_number IS DISTINCT FROM NEW.lot_number
       OR lot_row.code IS DISTINCT FROM NEW.item_code
       OR lot_row.spq_snapshot IS DISTINCT FROM NEW.spq_snapshot
       OR NEW.quantity <> (NEW.carton_count - CASE WHEN NEW.loose_quantity > 0 THEN 1 ELSE 0 END) * NEW.spq_snapshot + NEW.loose_quantity THEN
      RAISE EXCEPTION 'turnover allocation must match its migrated lot and saved SPQ'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.migration_source_rows sr
      JOIN public.locations loc ON loc.id = NEW.location_id
      WHERE sr.id = NEW.migration_source_row_id
        AND sr.batch_id = NEW.migration_batch_id
                AND (
          (sr.phase = 'opening_balances'
            AND sr.normalized_data->>'itemCode' = NEW.item_code
            AND sr.normalized_data->>'lotNumber' = NEW.lot_number
            AND sr.normalized_data->>'locationLabel' = loc.label)
          OR
          (sr.phase = 'opening_snapshot'
            AND lower(sr.normalized_data->>'item_code') = lower(NEW.item_code)
            AND lower(sr.normalized_data->>'lot_number') = lower(NEW.lot_number)
            AND lower(sr.normalized_data->>'location') = lower(loc.label))
        )
    ) THEN
      RAISE EXCEPTION 'turnover allocation source row does not match its item, lot and location'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    IF NOT rbac_internal.has_permission('receiving', 'confirm', 'global')
       OR NEW.committed_by_user_id IS DISTINCT FROM public.receiving_actor_id() THEN
      RAISE EXCEPTION 'receiving.confirm and the current receiving actor are required for a committed pallet allocation'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    SELECT d.status, d.id INTO draft_row FROM public.receiving_pallet_drafts d WHERE d.id = NEW.draft_id;
    IF NOT FOUND OR draft_row.status NOT IN ('staged', 'committed') THEN
      RAISE EXCEPTION 'committed pallet allocation requires its receiving draft' USING ERRCODE = 'check_violation';
    END IF;
    SELECT a.draft_id, a.wrr_item_id, a.item_id, a.item_code, a.lot_number,
           a.location_id, a.carton_count, a.quantity, a.spq_snapshot, a.unit_cbm
      INTO draft_allocation_row FROM public.receiving_pallet_draft_allocations a WHERE a.id = NEW.draft_allocation_id;
    IF NOT FOUND OR draft_allocation_row.draft_id IS DISTINCT FROM NEW.draft_id
       OR draft_allocation_row.wrr_item_id IS DISTINCT FROM NEW.wrr_item_id
       OR draft_allocation_row.item_id IS DISTINCT FROM NEW.item_id
       OR draft_allocation_row.item_code IS DISTINCT FROM NEW.item_code
       OR draft_allocation_row.lot_number IS DISTINCT FROM NEW.lot_number
       OR draft_allocation_row.location_id IS DISTINCT FROM NEW.location_id
       OR draft_allocation_row.carton_count IS DISTINCT FROM NEW.carton_count
       OR draft_allocation_row.quantity IS DISTINCT FROM NEW.quantity
       OR draft_allocation_row.spq_snapshot IS DISTINCT FROM NEW.spq_snapshot
       OR draft_allocation_row.unit_cbm IS DISTINCT FROM NEW.unit_cbm THEN
      RAISE EXCEPTION 'committed pallet allocation must match its saved draft allocation' USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  SELECT p.status, p.parent_pallet_id INTO pallet_row FROM public.pallets p WHERE p.id = NEW.pallet_uuid;
  IF NOT FOUND OR pallet_row.status <> 'active' OR pallet_row.parent_pallet_id IS NOT NULL THEN
    RAISE EXCEPTION 'a committed storage allocation must reference one active original pallet' USING ERRCODE = 'check_violation';
  END IF;
  SELECT pc.pallet_id, pc.wrr_item_id, pc.item_id, pc.lot_id, pc.carton_count, pc.quantity, pc.spq_snapshot
    INTO content_row FROM public.pallet_contents pc WHERE pc.id = NEW.pallet_content_id;
  IF NOT FOUND OR content_row.pallet_id IS DISTINCT FROM NEW.pallet_uuid
     OR content_row.wrr_item_id IS DISTINCT FROM NEW.wrr_item_id
     OR content_row.item_id IS DISTINCT FROM NEW.item_id
     OR content_row.lot_id IS DISTINCT FROM NEW.lot_id
     OR content_row.spq_snapshot IS DISTINCT FROM NEW.spq_snapshot THEN
    RAISE EXCEPTION 'committed pallet allocation must match its pallet content' USING ERRCODE = 'check_violation';
  END IF;
  SELECT COALESCE(sum(a.carton_count), 0)::int, COALESCE(sum(a.quantity), 0)::int
    INTO allocated_cartons, allocated_quantity FROM public.pallet_location_allocations a
   WHERE a.pallet_content_id = NEW.pallet_content_id;
  IF allocated_cartons + NEW.carton_count > content_row.carton_count
     OR allocated_quantity + NEW.quantity > content_row.quantity THEN
    RAISE EXCEPTION 'committed pallet allocations exceed their pallet content' USING ERRCODE = 'check_violation';
  END IF;
  SELECT l.is_active, l.location_type INTO location_row FROM public.locations l WHERE l.id = NEW.location_id;
  IF NOT FOUND OR location_row.is_active IS DISTINCT FROM true OR location_row.location_type <> 'storage' THEN
    RAISE EXCEPTION 'committed pallet allocations require an active storage location' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'UPDATE' OR TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'committed pallet allocations are immutable' USING ERRCODE = 'read_only_sql_transaction';
  END IF;
  RETURN NEW;
END;
$$;
ALTER FUNCTION public.pallet_location_allocation_guard() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.pallet_location_allocation_guard() FROM PUBLIC, anon, authenticated;

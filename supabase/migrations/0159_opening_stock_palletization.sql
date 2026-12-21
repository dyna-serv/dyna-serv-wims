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
  ADD CONSTRAINT pallet_contents_source_check
    CHECK (wrr_item_id IS NOT NULL OR migration_source_row_id IS NOT NULL);
CREATE UNIQUE INDEX pallet_contents_migration_source_unique
  ON public.pallet_contents(pallet_id, migration_source_row_id)
  WHERE migration_source_row_id IS NOT NULL;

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
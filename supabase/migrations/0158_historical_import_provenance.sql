-- Approved Spec 01/04/07/08/24 historical import scope and provenance.
-- Historical records are ledger history, not a second current-stock ledger.

ALTER TABLE public.migration_batches
  ALTER COLUMN organization_name DROP NOT NULL,
  ALTER COLUMN flow_type DROP NOT NULL,
  ALTER COLUMN opening_date DROP NOT NULL;

CREATE TABLE public.migration_sheet_scopes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES public.migration_batches(id) ON DELETE CASCADE,
  organization_party_id uuid NOT NULL REFERENCES public.parties(id) ON DELETE RESTRICT,
  flow_type flow_type NOT NULL,
  profile_key varchar(100) NOT NULL,
  profile_version varchar(40) NOT NULL DEFAULT '1',
  profile_role varchar(60) NOT NULL,
  sheet_names text[] NOT NULL,
  column_mappings jsonb NOT NULL DEFAULT '[]'::jsonb,
  date_boundary_strategy varchar(30) NOT NULL,
  boundary_start_date date,
  boundary_end_date date,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT migration_sheet_scopes_boundary_check
    CHECK (
      (date_boundary_strategy = 'evidence_only' AND boundary_start_date IS NULL AND boundary_end_date IS NULL)
      OR (date_boundary_strategy = 'replay_interval' AND boundary_start_date IS NOT NULL AND boundary_end_date IS NOT NULL AND boundary_start_date <= boundary_end_date)
      OR (date_boundary_strategy = 'snapshot_then_movements' AND boundary_start_date IS NOT NULL AND boundary_end_date IS NULL)
    )
);
CREATE INDEX migration_sheet_scopes_batch_idx ON public.migration_sheet_scopes(batch_id);
CREATE INDEX migration_sheet_scopes_party_idx ON public.migration_sheet_scopes(organization_party_id);

ALTER TABLE public.migration_source_rows
  ADD COLUMN scope_id uuid REFERENCES public.migration_sheet_scopes(id) ON DELETE RESTRICT;
CREATE INDEX migration_source_rows_scope_idx ON public.migration_source_rows(scope_id);

ALTER TABLE public.inventory_transactions
  ALTER COLUMN performed_by_user_id DROP NOT NULL,
  ADD COLUMN origin_type varchar(30) NOT NULL DEFAULT 'operational',
  ADD COLUMN migration_batch_id uuid REFERENCES public.migration_batches(id) ON DELETE RESTRICT,
  ADD COLUMN migration_source_row_id uuid REFERENCES public.migration_source_rows(id) ON DELETE RESTRICT,
  ADD COLUMN recorded_by_user_id uuid,
  ADD COLUMN source_performer_status varchar(20),
  ADD COLUMN occurred_at timestamptz,
  ADD COLUMN counterparty_party_id uuid REFERENCES public.parties(id) ON DELETE RESTRICT,
  ADD COLUMN affects_current_stock boolean NOT NULL DEFAULT true;

ALTER TABLE public.inventory_transactions
  ADD CONSTRAINT inventory_transactions_origin_check
    CHECK (origin_type IN ('operational', 'historical_import')),
  ADD CONSTRAINT inventory_transactions_historical_attribution_check
    CHECK (
      (origin_type = 'operational'
        AND performed_by_user_id IS NOT NULL
        AND migration_batch_id IS NULL
        AND migration_source_row_id IS NULL
        AND recorded_by_user_id IS NULL
        AND source_performer_status IS NULL
        AND affects_current_stock = true)
      OR
      (origin_type = 'historical_import'
        AND performed_by_user_id IS NULL
        AND migration_batch_id IS NOT NULL
        AND migration_source_row_id IS NOT NULL
        AND recorded_by_user_id IS NOT NULL
        AND source_performer_status IS NOT NULL)
    ),
  ADD CONSTRAINT inventory_transactions_source_performer_status_check
    CHECK (source_performer_status IS NULL OR source_performer_status IN ('identified', 'unknown', 'not_supplied'));

CREATE UNIQUE INDEX migration_source_rows_id_batch_unique
  ON public.migration_source_rows(id, batch_id);
CREATE UNIQUE INDEX migration_source_rows_scoped_stable_identity_unique
  ON public.migration_source_rows(batch_id, scope_id, sheet_name, row_key)
  WHERE scope_id IS NOT NULL AND row_key IS NOT NULL;

ALTER TABLE public.inventory_transactions
  ADD CONSTRAINT inventory_transactions_historical_batch_source_fk
    FOREIGN KEY (migration_source_row_id, migration_batch_id)
    REFERENCES public.migration_source_rows(id, batch_id)
    ON DELETE RESTRICT;

CREATE UNIQUE INDEX inventory_transactions_historical_source_unique
  ON public.inventory_transactions(migration_batch_id, migration_source_row_id)
  WHERE origin_type = 'historical_import';
CREATE INDEX inventory_transactions_counterparty_idx
  ON public.inventory_transactions(counterparty_party_id, created_at DESC);
CREATE INDEX inventory_transactions_historical_event_idx
  ON public.inventory_transactions(occurred_at DESC)
  WHERE origin_type = 'historical_import';

CREATE POLICY inventory_transactions_historical_import_insert ON public.inventory_transactions
  FOR INSERT TO authenticated
  WITH CHECK (
    origin_type = 'historical_import'
    AND rbac_internal.has_permission('parties', 'manage', 'global')
  );

ALTER TABLE public.migration_sheet_scopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.migration_sheet_scopes FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON public.migration_sheet_scopes TO authenticated;
CREATE POLICY migration_sheet_scopes_admin_select ON public.migration_sheet_scopes
  FOR SELECT TO authenticated
  USING (rbac_internal.has_permission('parties', 'manage', 'global'));
CREATE POLICY migration_sheet_scopes_admin_write ON public.migration_sheet_scopes
  FOR ALL TO authenticated
  USING (rbac_internal.has_permission('parties', 'manage', 'global'))
  WITH CHECK (rbac_internal.has_permission('parties', 'manage', 'global'));

COMMENT ON COLUMN public.inventory_transactions.origin_type IS
  'Operational movement or imported historical ledger event; imported history never implies a WIMS workflow occurred.';
COMMENT ON COLUMN public.inventory_transactions.affects_current_stock IS
  'True only for live operations or complete, reconciled post-cutoff historical movements; snapshot-covered history is false.';
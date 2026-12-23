-- Spec 24: typed migration batches and parentless Organization imports.
-- Existing batches/scopes are intentionally retained as `mixed`.

BEGIN;

ALTER TABLE public.migration_batches
  ADD COLUMN import_type varchar(30) NOT NULL DEFAULT 'mixed',
  ADD CONSTRAINT migration_batches_import_type_check
    CHECK (import_type IN ('organizations', 'items', 'incoming', 'outgoing', 'opening_inventory', 'mixed'));

ALTER TABLE public.migration_sheet_scopes
  ALTER COLUMN organization_party_id DROP NOT NULL,
  ALTER COLUMN flow_type DROP NOT NULL,
  ADD COLUMN import_type varchar(30) NOT NULL DEFAULT 'mixed',
  ADD CONSTRAINT migration_sheet_scopes_import_type_check
    CHECK (import_type IN ('organizations', 'items', 'incoming', 'outgoing', 'opening_inventory', 'mixed')),
  ADD CONSTRAINT migration_sheet_scopes_organization_import_scope_check
    CHECK (import_type <> 'organizations' OR (profile_role = 'master_data' AND organization_party_id IS NULL AND flow_type IS NULL)),
  ADD CONSTRAINT migration_sheet_scopes_organization_model_required_check
    CHECK (import_type = 'organizations' OR (organization_party_id IS NOT NULL AND flow_type IS NOT NULL));

CREATE FUNCTION public.enforce_migration_scope_import_type()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  batch_import_type varchar(30);
BEGIN
  SELECT import_type INTO batch_import_type
  FROM public.migration_batches
  WHERE id = NEW.batch_id
  FOR UPDATE;

  IF batch_import_type IS NULL THEN
    RAISE EXCEPTION 'Migration batch is unavailable for this scope.';
  END IF;
  IF NEW.import_type <> batch_import_type THEN
    RAISE EXCEPTION 'Migration scope import type must match its batch.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER migration_scope_import_type_guard
  BEFORE INSERT OR UPDATE OF batch_id, import_type
  ON public.migration_sheet_scopes
  FOR EACH ROW EXECUTE FUNCTION public.enforce_migration_scope_import_type();

CREATE FUNCTION public.prevent_migration_batch_import_type_mismatch()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.migration_sheet_scopes scope
    WHERE scope.batch_id = NEW.id AND scope.import_type <> NEW.import_type
  ) THEN
    RAISE EXCEPTION 'Migration batch import type cannot change after scopes are staged.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER migration_batch_import_type_guard
  BEFORE UPDATE OF import_type
  ON public.migration_batches
  FOR EACH ROW EXECUTE FUNCTION public.prevent_migration_batch_import_type_mismatch();

COMMENT ON COLUMN public.migration_batches.import_type IS
  'User-selected import type; legacy multi-scope batches retain mixed.';
COMMENT ON COLUMN public.migration_sheet_scopes.organization_party_id IS
  'Nullable only for Organization master-data/archive scopes; all other import types require a canonical organization.';

COMMIT;

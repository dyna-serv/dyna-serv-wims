-- Organization workbooks may explicitly retain unrelated worksheets as evidence.
ALTER TABLE public.migration_sheet_scopes
  DROP CONSTRAINT migration_sheet_scopes_organization_import_scope_check,
  ADD CONSTRAINT migration_sheet_scopes_organization_import_scope_check
    CHECK (
      import_type <> 'organizations'
      OR (profile_role IN ('master_data', 'archive_only')
        AND organization_party_id IS NULL AND flow_type IS NULL)
    );

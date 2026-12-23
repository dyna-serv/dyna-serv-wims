-- Store operator-approved mapping templates with the structure they were reviewed against.
ALTER TABLE public.migration_sheet_scopes
  ADD COLUMN header_structure text[],
  ADD COLUMN save_mapping_template boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT migration_sheet_scopes_saved_mapping_template_structure_check
    CHECK (NOT save_mapping_template OR (header_structure IS NOT NULL AND cardinality(header_structure) > 0 AND jsonb_typeof(column_mappings) = 'array'));

CREATE INDEX migration_sheet_scopes_saved_template_idx
  ON public.migration_sheet_scopes(import_type, organization_party_id, flow_type)
  WHERE save_mapping_template = true;

COMMENT ON COLUMN public.migration_sheet_scopes.header_structure IS
  'Exact ordered worksheet headers used to revalidate saved mapping templates.';
COMMENT ON COLUMN public.migration_sheet_scopes.save_mapping_template IS
  'Operator explicitly approved this scope mapping for reuse when the exact header structure matches.';

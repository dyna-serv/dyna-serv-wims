-- Preserve the operator-confirmed worksheet header and data boundaries.
ALTER TABLE public.migration_sheet_scopes
  ADD COLUMN header_row_number integer,
  ADD COLUMN data_start_row_number integer,
  ADD COLUMN data_end_row_number integer,
  ADD CONSTRAINT migration_sheet_scopes_selected_source_rows_check
    CHECK (
      (header_row_number IS NULL OR header_row_number > 0)
      AND (data_start_row_number IS NULL OR data_start_row_number > COALESCE(header_row_number, 0))
      AND (data_end_row_number IS NULL OR data_end_row_number >= COALESCE(data_start_row_number, header_row_number, 1))
    );

COMMENT ON COLUMN public.migration_sheet_scopes.header_row_number IS
  'Operator-confirmed worksheet header row. Null for legacy scopes staged before this field existed.';

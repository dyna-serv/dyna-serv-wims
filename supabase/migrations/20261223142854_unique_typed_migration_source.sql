-- One typed import may stage a source workbook/profile once, including under concurrent requests.
CREATE UNIQUE INDEX migration_batches_typed_source_profile_unique
  ON public.migration_batches(source_file_hash, profile_key, import_type)
  WHERE import_type <> 'mixed';

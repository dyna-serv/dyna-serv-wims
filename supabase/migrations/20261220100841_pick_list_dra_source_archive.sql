-- Retain the original Release Advice file on the resulting pick list so the
-- Documents archive can show the source alongside, but separately from, the
-- generated pick list and acknowledgement receipt.
ALTER TABLE public.pick_lists
  ADD COLUMN dra_source_path text,
  ADD COLUMN dra_source_file_name text,
  ADD COLUMN dra_source_mime_type text,
  ADD COLUMN dra_source_sha256 varchar(64),
  ADD COLUMN dra_source_uploaded_at timestamptz,
  ADD COLUMN dra_source_uploaded_by_user_id uuid REFERENCES public.user_profiles(id);

ALTER TABLE public.pick_lists
  ADD CONSTRAINT pick_lists_dra_source_metadata_complete CHECK (
    (dra_source_path IS NULL AND dra_source_file_name IS NULL AND dra_source_mime_type IS NULL
      AND dra_source_sha256 IS NULL AND dra_source_uploaded_at IS NULL AND dra_source_uploaded_by_user_id IS NULL)
    OR
    (dra_source_path IS NOT NULL AND dra_source_file_name IS NOT NULL AND dra_source_mime_type IS NOT NULL
      AND dra_source_sha256 IS NOT NULL AND dra_source_uploaded_at IS NOT NULL AND dra_source_uploaded_by_user_id IS NOT NULL)
  );

CREATE INDEX pick_lists_dra_source_uploaded_idx
  ON public.pick_lists (dra_source_uploaded_at DESC)
  WHERE dra_source_path IS NOT NULL;

-- The existing private bucket was originally writable only after execution.
-- DRA source retention happens as part of authorized pick-list generation.
DROP POLICY IF EXISTS dra_documents_insert ON storage.objects;
CREATE POLICY dra_documents_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'dra-documents'
    AND (
      rbac_internal.has_permission('pick_list', 'generate', 'global')
      OR rbac_internal.has_permission('pick_list', 'execute', 'global')
      OR rbac_internal.has_permission('dispatch', 'execute', 'global')
    )
  );

DROP POLICY IF EXISTS dra_documents_select ON storage.objects;
CREATE POLICY dra_documents_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'dra-documents'
    AND (
      rbac_internal.has_permission('documents', 'read', 'global')
      OR rbac_internal.has_permission('pick_list', 'read', 'global')
    )
  );
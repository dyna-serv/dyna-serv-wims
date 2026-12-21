-- `cipl-documents` accepts the spreadsheet formats the CIPL import actually
-- parses. Nothing else about the bucket changes: it stays private, stays at
-- 10 MB, and both of its policies (0030) are untouched.
--
-- Finding (import-pipeline audit A8 follow-up, 2026-12-11): 0030 created the
-- bucket with
--   array['application/pdf', 'image/png', 'image/jpeg']
-- while `lib/parsers/cipl-parser.ts` parses .xlsx/.xls/.csv and PDF, and the
-- production sample in `test-samples/` is an .xls. Storage rejects an upload
-- whose declared MIME type is outside `allowed_mime_types`, so every
-- spreadsheet CIPL failed to store. `uploadAndParseCiplDocument` swallows that
-- rejection (the parse result is still returned), so the operator saw a
-- successful import while the object was never written -- and A8's work, which
-- links the stored object to `wrr_documents.cipl_file_url` and writes the
-- `wrr_imported_from_cipl` audit row, could only ever fire for a PDF.
--
-- The three types added are the ones browsers declare for these files, and
-- they are the same three `lib/receiving/cipl-upload.ts`'s
-- CIPL_ALLOWED_MIME_TYPES already documented as accepted. An empty declared
-- type is not addable here: Supabase Storage matches the declared value, and
-- the client always sends one (the import action passes `file.type`, which the
-- browser fills from the extension for these formats).
--
-- Traceability:
--   specs/04-services-and-infrastructure/design.md §10.1 (bucket plan),
--     §10.3 (upload flow: validate declared MIME, extension, and size).
--   specs/07-incoming-receiving/design.md §5.1b (CIPL import runtime
--     contract -- accepted formats, document link and audit record).
--   supabase/migrations/0030_cipl_documents_storage.sql (bucket creation).

BEGIN;

UPDATE storage.buckets
SET allowed_mime_types = array[
  'application/pdf',
  'image/png',
  'image/jpeg',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', -- .xlsx
  'application/vnd.ms-excel',                                          -- .xls
  'text/csv'                                                           -- .csv
]
WHERE id = 'cipl-documents';

COMMIT;

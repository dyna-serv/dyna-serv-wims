-- Facility logo storage.
--
-- Traceability: specs/04-services-and-infrastructure/design.md §10.5.
-- The bucket is intentionally public-read because the logo is printed on
-- documents distributed outside the warehouse. Writes remain gated by the
-- General Settings capability and the object path is branding-only.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'branding-assets',
  'branding-assets',
  true,
  1048576,
  ARRAY['image/png', 'image/jpeg']
)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;
--> statement-breakpoint

DROP POLICY IF EXISTS branding_assets_select ON storage.objects;
--> statement-breakpoint

CREATE POLICY branding_assets_select ON storage.objects
  FOR SELECT TO public
  USING (bucket_id = 'branding-assets');
--> statement-breakpoint

DROP POLICY IF EXISTS branding_assets_insert ON storage.objects;
--> statement-breakpoint

CREATE POLICY branding_assets_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'branding-assets'
    AND name LIKE 'branding/general/%'
    AND rbac_internal.has_permission('settings', 'manage', 'global')
  );
--> statement-breakpoint

DROP POLICY IF EXISTS branding_assets_update ON storage.objects;
--> statement-breakpoint

CREATE POLICY branding_assets_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'branding-assets'
    AND name LIKE 'branding/general/%'
    AND rbac_internal.has_permission('settings', 'manage', 'global')
  )
  WITH CHECK (
    bucket_id = 'branding-assets'
    AND name LIKE 'branding/general/%'
    AND rbac_internal.has_permission('settings', 'manage', 'global')
  );
--> statement-breakpoint

DROP POLICY IF EXISTS branding_assets_delete ON storage.objects;
--> statement-breakpoint

CREATE POLICY branding_assets_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'branding-assets'
    AND name LIKE 'branding/general/%'
    AND rbac_internal.has_permission('settings', 'manage', 'global')
  );

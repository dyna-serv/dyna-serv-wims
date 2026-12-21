-- Repair approved Settings capability grants for databases where migration
-- 0095 was skipped or only partially applied, and ensure the Profile password
-- timestamp contract from 0083 exists before the app reads it.
--
-- Traceability:
-- - specs/02-rbac-roles/design.md amendment §§E-F (settings capability gates)
-- - specs/21-user-profile-and-settings/design.md §4 (password change)
-- - specs/00-steering/settings-page-audit-2026-12-11.md finding S1

-- Keep the schema addition safe for databases that already ran 0083.
ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS password_changed_at timestamptz;
--> statement-breakpoint

COMMENT ON COLUMN public.user_profiles.password_changed_at IS
  'When this account last set its password through the application. NULL means never recorded; the expiry policy treats NULL as not expired.';
--> statement-breakpoint

UPDATE public.user_profiles
   SET password_changed_at = activated_at
 WHERE password_changed_at IS NULL
   AND activated_at IS NOT NULL;
--> statement-breakpoint

CREATE INDEX IF NOT EXISTS user_profiles_password_changed_at_idx
    ON public.user_profiles (password_changed_at);
--> statement-breakpoint

-- Reassert the approved catalog rows if 0095 was missed. The capability
-- strings and descriptions are the canonical 02 design values.
INSERT INTO public.permissions (resource, action, description)
VALUES
  ('settings', 'read', 'View system configuration settings.'),
  ('settings', 'manage', 'Change facility identity, scanner, alerts, print-template, and general settings.'),
  ('settings', 'security_manage', 'Change password rules, MFA, session timeouts, and network enforcement settings.')
ON CONFLICT (resource, action) DO UPDATE
SET description = EXCLUDED.description,
    is_active = true,
    updated_at = now();
--> statement-breakpoint

-- Preserve the 0095 compatibility grant for existing roles with global
-- users.read, and explicitly repair the built-in administrator grant even if
-- its users.read row was also damaged or absent.
INSERT INTO public.role_permissions (role_id, permission_id, scope_kind)
SELECT DISTINCT rp.role_id, settings_permission.id, 'global'::scope_kind
FROM public.role_permissions rp
JOIN public.permissions users_read
  ON users_read.id = rp.permission_id
 AND users_read.resource = 'users'
 AND users_read.action = 'read'
JOIN public.permissions settings_permission
  ON settings_permission.resource = 'settings'
 AND settings_permission.action IN ('read', 'manage', 'security_manage')
WHERE rp.scope_kind = 'global'
ON CONFLICT (role_id, permission_id, scope_kind) DO NOTHING;
--> statement-breakpoint

INSERT INTO public.role_permissions (role_id, permission_id, scope_kind)
SELECT r.id, p.id, 'global'::scope_kind
FROM public.roles r
CROSS JOIN public.permissions p
WHERE r.key = 'administrator'
  AND p.resource = 'settings'
  AND p.action IN ('read', 'manage', 'security_manage')
ON CONFLICT (role_id, permission_id, scope_kind) DO NOTHING;
--> statement-breakpoint

-- Make a partially applied 0095 converge to the same key-scoped policy state.
DROP POLICY IF EXISTS system_settings_write ON public.system_settings;
DROP POLICY IF EXISTS system_settings_general_write ON public.system_settings;
DROP POLICY IF EXISTS system_settings_security_write ON public.system_settings;
--> statement-breakpoint

CREATE POLICY system_settings_general_write ON public.system_settings
  FOR ALL TO authenticated
  USING (
    key = 'general'
    AND rbac_internal.has_permission('settings', 'manage', 'global')
  )
  WITH CHECK (
    key = 'general'
    AND rbac_internal.has_permission('settings', 'manage', 'global')
  );
--> statement-breakpoint

CREATE POLICY system_settings_security_write ON public.system_settings
  FOR ALL TO authenticated
  USING (
    key = 'security'
    AND rbac_internal.has_permission('settings', 'security_manage', 'global')
  )
  WITH CHECK (
    key = 'security'
    AND rbac_internal.has_permission('settings', 'security_manage', 'global')
  );

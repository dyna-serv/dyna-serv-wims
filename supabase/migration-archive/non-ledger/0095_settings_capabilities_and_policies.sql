-- Settings capability split and key-scoped system_settings writes.
--
-- Traceability: specs/02-rbac-roles/design.md amendment §F and
-- specs/04-services-and-infrastructure/design.md §10.5.5.
--
-- The seed runs before the policy replacement. Roles that already held the
-- old users.read-gated write path retain equivalent settings access, including
-- custom roles created through the dynamic-RBAC migration.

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

DROP POLICY IF EXISTS system_settings_write ON public.system_settings;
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

-- Personal dashboard layout/configuration and its owner-only access boundary.
-- 27-dashboard-customization; no inventory or workflow data is stored here.

CREATE TABLE public.dashboard_configurations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  title varchar(120) NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 120),
  description varchar(500),
  widgets jsonb NOT NULL CHECK (jsonb_typeof(widgets) = 'array'),
  schema_version integer NOT NULL DEFAULT 1 CHECK (schema_version > 0),
  is_customized boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dashboard_configurations_user_unique UNIQUE (user_id)
);

CREATE INDEX dashboard_configurations_updated_idx
  ON public.dashboard_configurations (updated_at DESC);

ALTER TABLE public.dashboard_configurations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dashboard_configurations FORCE ROW LEVEL SECURITY;

CREATE POLICY dashboard_configurations_select_own
  ON public.dashboard_configurations
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE POLICY dashboard_configurations_insert_own
  ON public.dashboard_configurations
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY dashboard_configurations_update_own
  ON public.dashboard_configurations
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY dashboard_configurations_delete_own
  ON public.dashboard_configurations
  FOR DELETE TO authenticated
  USING (user_id = auth.uid());

GRANT SELECT, INSERT, UPDATE, DELETE
  ON public.dashboard_configurations TO authenticated;

INSERT INTO public.permissions (resource, action, description)
VALUES (
  'dashboard',
  'customize',
  'Customize the personal office dashboard layout and presentation.'
)
ON CONFLICT (resource, action) DO UPDATE
SET description = EXCLUDED.description,
    is_active = true;

INSERT INTO public.role_permissions (role_id, permission_id, scope_kind)
SELECT r.id, p.id, 'global'::public.scope_kind
FROM public.roles r
JOIN public.permissions p
  ON p.resource = 'dashboard'
 AND p.action = 'customize'
WHERE r.key IN ('administrator', 'supervisor')
ON CONFLICT (role_id, permission_id, scope_kind) DO NOTHING;

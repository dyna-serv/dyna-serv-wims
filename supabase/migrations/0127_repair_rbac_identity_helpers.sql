-- Transaction-local settings can become an empty string after a transaction
-- ends. Treat that state as an unauthenticated request.
CREATE OR REPLACE FUNCTION rbac_internal.current_uid()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid;
$$;
ALTER FUNCTION rbac_internal.current_uid() OWNER TO rbac_definer;
REVOKE ALL ON FUNCTION rbac_internal.current_uid() FROM PUBLIC;

-- The RBAC definer cannot access the managed auth schema in some hosted
-- projects. Resolve the same identity through the private helper.
CREATE OR REPLACE FUNCTION rbac_internal.current_user_is_active()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT wims_security.password_allowed() AND EXISTS (
    SELECT 1 FROM public.user_profiles up
    WHERE up.id = rbac_internal.current_uid() AND up.status = 'active'
  );
$$;

-- Password age is recorded by Supabase Auth itself, including recovery and
-- administrative password changes. Legacy credentials have no authoritative
-- change date. Give every legacy account 14 days to change its password.
CREATE SCHEMA IF NOT EXISTS wims_security;
REVOKE ALL ON SCHEMA wims_security FROM PUBLIC;
GRANT USAGE ON SCHEMA wims_security TO authenticated;

CREATE TABLE wims_security.credential_clock (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  changed_at timestamptz NOT NULL
);
CREATE TABLE wims_security.password_rollout (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  legacy_grace_until timestamptz NOT NULL
);
REVOKE ALL ON ALL TABLES IN SCHEMA wims_security FROM PUBLIC, anon, authenticated;
INSERT INTO wims_security.password_rollout VALUES (true, now() + interval '14 days');

CREATE FUNCTION wims_security.record_password_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.encrypted_password IS NOT NULL AND NEW.encrypted_password <> '' AND
     (TG_OP = 'INSERT' OR NEW.encrypted_password IS DISTINCT FROM OLD.encrypted_password) THEN
    INSERT INTO wims_security.credential_clock(user_id, changed_at)
    VALUES (NEW.id, clock_timestamp())
    ON CONFLICT (user_id) DO UPDATE SET changed_at = EXCLUDED.changed_at;
    IF TG_OP = 'UPDATE' THEN
      INSERT INTO public.audit_log
        (actor_user_id, actor_role, action, entity_type, entity_id, diff_data, correlation_id)
      VALUES
        (NEW.id, 'auth', 'auth_password_changed', 'user_credentials', NEW.id,
         '{"event":"password_updated"}'::jsonb, gen_random_uuid()::text);
    END IF;
    UPDATE public.user_profiles SET password_changed_at = clock_timestamp()
      WHERE id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION wims_security.record_password_change() FROM PUBLIC;
CREATE TRIGGER wims_record_password_change
  AFTER INSERT OR UPDATE OF encrypted_password ON auth.users
  FOR EACH ROW EXECUTE FUNCTION wims_security.record_password_change();

-- Never rely on the legacy profile timestamp for access decisions. Its
-- historical values were inferred from activation and can be edited by a user.
CREATE FUNCTION wims_security.password_allowed_for(uid uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  days integer;
  changed timestamptz;
  grace timestamptz;
  configured jsonb;
BEGIN
  IF uid IS NULL THEN RETURN false; END IF;
  SELECT value #> '{authRules,passwordExpiryDays}' INTO configured
    FROM public.system_settings WHERE key = 'security';
  IF configured IS NULL THEN
    days := 90;
  ELSIF jsonb_typeof(configured) <> 'number' OR configured::text !~ '^[0-9]+$' THEN
    RETURN false;
  ELSE
    days := configured::text::integer;
    IF days > 3650 THEN RETURN false; END IF;
  END IF;
  IF days = 0 THEN RETURN true; END IF;
  SELECT changed_at INTO changed FROM wims_security.credential_clock WHERE user_id = uid;
  IF changed IS NOT NULL THEN RETURN changed + make_interval(days => days) > now(); END IF;
  SELECT legacy_grace_until INTO grace FROM wims_security.password_rollout WHERE singleton;
  RETURN coalesce(grace > now(), false);
EXCEPTION WHEN OTHERS THEN
  RETURN false;
END;
$$;
REVOKE ALL ON FUNCTION wims_security.password_allowed_for(uuid) FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA wims_security TO service_role;
GRANT EXECUTE ON FUNCTION wims_security.password_allowed_for(uuid) TO service_role;

CREATE FUNCTION wims_security.password_allowed() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT wims_security.password_allowed_for(auth.uid());
$$;
REVOKE ALL ON FUNCTION wims_security.password_allowed() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION wims_security.password_allowed() TO authenticated;
CREATE FUNCTION public.password_access_allowed() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT wims_security.password_allowed();
$$;
REVOKE ALL ON FUNCTION public.password_access_allowed() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.password_access_allowed() TO authenticated;

-- Restrictive policies compose with existing permissive policies. Apply only
-- to tables already protected by RLS; new tables must add the same policy.
DO $$
DECLARE t record;
BEGIN
  FOR t IN
    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relrowsecurity
  LOOP
    EXECUTE format('CREATE POLICY password_age_guard ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING ((SELECT wims_security.password_allowed())) WITH CHECK ((SELECT wims_security.password_allowed()))', t.relname);
  END LOOP;
END;
$$;

CREATE FUNCTION public.password_access_state() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM public.user_profiles WHERE id = auth.uid() AND status = 'invited') THEN 'invited'
    WHEN wims_security.password_allowed() THEN 'allowed'
    ELSE 'change_required'
  END;
$$;
REVOKE ALL ON FUNCTION public.password_access_state() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.password_access_state() TO authenticated;

-- The RBAC helper is also used by SECURITY DEFINER writer functions whose
-- execution role may bypass table policies.
GRANT USAGE ON SCHEMA wims_security TO rbac_definer;
GRANT EXECUTE ON FUNCTION wims_security.password_allowed() TO rbac_definer;
CREATE OR REPLACE FUNCTION rbac_internal.current_user_is_active() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT wims_security.password_allowed() AND EXISTS (
    SELECT 1 FROM public.user_profiles up
    WHERE up.id = auth.uid() AND up.status = 'active'
  );
$$;

-- The document counter is also called by trusted server transactions. Keep
-- that path available while requiring a valid credential for user calls.
ALTER FUNCTION public.generate_document_number(text) RENAME TO generate_document_number_internal;
REVOKE ALL ON FUNCTION public.generate_document_number_internal(text) FROM PUBLIC, anon, authenticated;
CREATE FUNCTION public.generate_document_number(p_type text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF (auth.uid() IS NOT NULL OR current_setting('role', true) = 'authenticated')
     AND NOT wims_security.password_allowed() THEN
    RAISE EXCEPTION 'Password change required' USING ERRCODE = '42501';
  END IF;
  RETURN public.generate_document_number_internal(p_type);
END;
$$;
REVOKE ALL ON FUNCTION public.generate_document_number(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_document_number(text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.emit_stock_expiry_alerts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.emit_stock_expiry_alerts() TO service_role;

-- Authenticated Storage requests use their own schema and must also honor
-- the password policy. Public bucket URLs remain public by design.
CREATE POLICY password_age_guard ON storage.objects AS RESTRICTIVE FOR ALL
TO authenticated USING ((SELECT wims_security.password_allowed()))
WITH CHECK ((SELECT wims_security.password_allowed()));

-- Views normally evaluate with their owner's privileges. Guard all public
-- views exposed to authenticated users so owner privileges cannot bypass
-- password expiry. Trusted server and service-role reads remain available.
DO $$
DECLARE v record; definition text;
BEGIN
  FOR v IN
    SELECT c.oid, c.relname
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'v'
      AND has_table_privilege('authenticated', c.oid, 'SELECT')
  LOOP
    definition := regexp_replace(pg_get_viewdef(v.oid, true), ';[[:space:]]*$', '');
    EXECUTE format(
      'CREATE OR REPLACE VIEW public.%I AS SELECT q.* FROM (%s) q WHERE (auth.uid() IS NULL AND current_setting(''role'', true) IS DISTINCT FROM ''authenticated'') OR wims_security.password_allowed()',
      v.relname, definition
    );
  END LOOP;
END;
$$;

-- App-owned, minimized health snapshots. Each environment provisions exactly
-- one matching collector login out of band and its credential in Vault.
CREATE TABLE IF NOT EXISTS public.system_health_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_key text NOT NULL CHECK (service_key IN ('wims_app', 'database')),
  environment text NOT NULL CHECK (environment IN ('development', 'preview', 'staging', 'production')),
  bucket_start timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('ok', 'degraded', 'unavailable', 'unknown')),
  finding_code text NOT NULL CHECK (finding_code IN ('ready', 'configuration_missing', 'schema_incomplete', 'dependency_unreachable', 'check_failed', 'not_checked')),
  latency_ms integer CHECK (latency_ms IS NULL OR latency_ms BETWEEN 0 AND 30000),
  observed_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT system_health_snapshots_bucket_unique UNIQUE (service_key, environment, bucket_start),
  CONSTRAINT system_health_snapshots_bucket_5m CHECK (date_trunc('minute', bucket_start) = bucket_start AND extract(minute FROM bucket_start)::integer % 5 = 0)
);

CREATE INDEX IF NOT EXISTS system_health_snapshots_latest_idx ON public.system_health_snapshots (environment, service_key, observed_at DESC);
CREATE INDEX IF NOT EXISTS system_health_snapshots_retention_idx ON public.system_health_snapshots (observed_at);

ALTER TABLE public.system_health_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_health_snapshots FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.system_health_snapshots FROM PUBLIC, anon, authenticated, service_role;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'health_snapshot_collector_development') THEN CREATE ROLE health_snapshot_collector_development NOLOGIN NOINHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'health_snapshot_collector_preview') THEN CREATE ROLE health_snapshot_collector_preview NOLOGIN NOINHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'health_snapshot_collector_staging') THEN CREATE ROLE health_snapshot_collector_staging NOLOGIN NOINHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'health_snapshot_collector_production') THEN CREATE ROLE health_snapshot_collector_production NOLOGIN NOINHERIT; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'health_snapshot_writer') THEN
    CREATE ROLE health_snapshot_writer NOLOGIN NOINHERIT;
  END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS health_internal;
REVOKE ALL ON SCHEMA health_internal FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA health_internal TO health_snapshot_collector_development, health_snapshot_collector_preview, health_snapshot_collector_staging, health_snapshot_collector_production, health_snapshot_writer;
GRANT CREATE ON SCHEMA health_internal TO health_snapshot_writer;
GRANT SELECT ON public.system_health_snapshots TO authenticated;
DROP POLICY IF EXISTS system_health_snapshots_admin_read ON public.system_health_snapshots;
CREATE POLICY system_health_snapshots_admin_read ON public.system_health_snapshots
  FOR SELECT TO authenticated
  USING (rbac_internal.has_permission('diagnostics', 'read', 'global'::public.scope_kind));
DROP POLICY IF EXISTS system_health_snapshots_writer_insert ON public.system_health_snapshots;
CREATE POLICY system_health_snapshots_writer_insert ON public.system_health_snapshots
  FOR INSERT TO health_snapshot_writer WITH CHECK (true);
GRANT INSERT ON public.system_health_snapshots TO health_snapshot_writer;

INSERT INTO public.permissions (resource, action, description)
VALUES ('diagnostics', 'read', 'Read sanitized WIMS service health snapshots')
ON CONFLICT (resource, action) DO UPDATE SET is_active = true;
INSERT INTO public.role_permissions (role_id, permission_id, scope_kind)
SELECT r.id, p.id, 'global'::public.scope_kind
FROM public.roles r CROSS JOIN public.permissions p
WHERE r.key = 'administrator' AND p.resource = 'diagnostics' AND p.action = 'read'
ON CONFLICT DO NOTHING;

-- Fixed, narrow SECURITY DEFINER function. Its NOLOGIN owner has INSERT only;
-- each environment's login gets EXECUTE only and is bound to one environment.
CREATE OR REPLACE FUNCTION health_internal.record_system_health_snapshot(
  p_service_key text,
  p_environment text,
  p_status text,
  p_finding_code text,
  p_latency_ms integer DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_service_key NOT IN ('wims_app', 'database')
     OR p_environment NOT IN ('development', 'preview', 'staging', 'production')
     OR p_status NOT IN ('ok', 'degraded', 'unavailable', 'unknown')
     OR p_finding_code NOT IN ('ready', 'configuration_missing', 'schema_incomplete', 'dependency_unreachable', 'check_failed', 'not_checked')
     OR (p_latency_ms IS NOT NULL AND p_latency_ms NOT BETWEEN 0 AND 30000)
     THEN
    RAISE EXCEPTION 'health_snapshot_invalid' USING ERRCODE = '22023';
  END IF;
  IF session_user <> ('health_snapshot_collector_' || p_environment) THEN
    RAISE EXCEPTION 'health_snapshot_environment_mismatch' USING ERRCODE = '42501';
  END IF;
  -- Derive the idempotency bucket in the database; callers cannot choose it.
  INSERT INTO public.system_health_snapshots (
    service_key, environment, bucket_start, status, finding_code, latency_ms
  ) VALUES (
    p_service_key, p_environment,
    date_trunc('hour', now()) + floor(extract(minute FROM now()) / 5) * interval '5 minutes',
    p_status, p_finding_code, p_latency_ms
  ) ON CONFLICT (service_key, environment, bucket_start) DO NOTHING;
END;
$$;

GRANT health_snapshot_writer TO postgres WITH SET TRUE;
ALTER FUNCTION health_internal.record_system_health_snapshot(text, text, text, text, integer) OWNER TO health_snapshot_writer;
REVOKE CREATE ON SCHEMA health_internal FROM health_snapshot_writer;
COMMENT ON ROLE health_snapshot_writer IS 'Non-login, INSERT-only function owner for sanitized health collection.';
SET ROLE health_snapshot_writer;
REVOKE ALL ON FUNCTION health_internal.record_system_health_snapshot(text, text, text, text, integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION health_internal.record_system_health_snapshot(text, text, text, text, integer) TO health_snapshot_collector_development, health_snapshot_collector_preview, health_snapshot_collector_staging, health_snapshot_collector_production;
RESET ROLE;

CREATE OR REPLACE FUNCTION public.purge_system_health_snapshots()
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE deleted_count integer;
BEGIN
  DELETE FROM public.system_health_snapshots WHERE observed_at < now() - interval '30 days';
  GET DIAGNOSTICS deleted_count = ROW_COUNT;
  RETURN deleted_count;
END;
$$;
REVOKE ALL ON FUNCTION public.purge_system_health_snapshots() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.purge_system_health_snapshots() TO postgres;

-- Relay schedules are created inactive. Provision the named Vault secrets,
-- deploy the authenticated Edge Function, then enable both jobs per environment.
DO $$ BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA extensions;
EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'pg_cron unavailable; health schedules remain disabled'; END $$;
DO $$ BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'pg_net unavailable; health schedules remain disabled'; END $$;

DO $$ BEGIN
  IF to_regclass('cron.job') IS NULL OR to_regclass('vault.decrypted_secrets') IS NULL THEN
    RAISE NOTICE 'cron or Vault unavailable; health schedules not registered';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'system-health-snapshot-trigger') THEN
    PERFORM cron.unschedule('system-health-snapshot-trigger');
  END IF;
  PERFORM cron.schedule('system-health-snapshot-trigger', '*/5 * * * *', $job$
    SELECT net.http_post(
      url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'system_health_snapshot_trigger_url'),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'system_health_snapshot_trigger_auth_token'),
        'x-wims-trigger-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'system_health_snapshot_trigger_secret')
      ), body := jsonb_build_object('triggered_at', now())
    );
  $job$);
  PERFORM cron.alter_job((SELECT jobid FROM cron.job WHERE jobname = 'system-health-snapshot-trigger'), active := false);

  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'system-health-snapshot-purge') THEN
    PERFORM cron.unschedule('system-health-snapshot-purge');
  END IF;
  PERFORM cron.schedule('system-health-snapshot-purge', '15 3 * * *', 'SELECT public.purge_system_health_snapshots()');
  PERFORM cron.alter_job((SELECT jobid FROM cron.job WHERE jobname = 'system-health-snapshot-purge'), active := false);
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'health schedules not registered; enable only after operator setup';
END $$;

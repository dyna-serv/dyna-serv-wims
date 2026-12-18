-- Run with `supabase test db` after local migrations.
BEGIN;
SELECT plan(21);
SELECT has_table('public', 'system_health_snapshots', 'health snapshot table exists');
SELECT has_table('ai_internal', 'assistant_knowledge_vectors', 'vector table exists in private schema');
SELECT ok(EXISTS (
  SELECT 1 FROM public.role_permissions rp
  JOIN public.roles r ON r.id = rp.role_id
  JOIN public.permissions p ON p.id = rp.permission_id
  WHERE r.key = 'administrator' AND p.resource = 'diagnostics' AND p.action = 'read'
    AND rp.scope_kind = 'global'
), 'Administrator has global diagnostics.read');
SELECT is((SELECT count(*)::integer FROM public.role_permissions rp
  JOIN public.roles r ON r.id = rp.role_id
  JOIN public.permissions p ON p.id = rp.permission_id
  WHERE r.key <> 'administrator' AND p.resource = 'diagnostics' AND p.action = 'read'),
  0, 'no other role has diagnostics.read');
SELECT ok(NOT has_table_privilege('health_snapshot_collector_production', 'public.system_health_snapshots', 'INSERT,SELECT,UPDATE,DELETE'), 'production collector login has no direct table access');
SELECT ok(has_function_privilege('health_snapshot_collector_production', 'health_internal.record_system_health_snapshot(text,text,text,text,integer)', 'EXECUTE'), 'production collector can execute fixed recorder');
SELECT ok((SELECT prosecdef FROM pg_proc WHERE oid = 'health_internal.record_system_health_snapshot(text,text,text,text,integer)'::regprocedure), 'health recorder is SECURITY DEFINER');
SELECT ok(NOT has_table_privilege('health_snapshot_writer', 'public.system_health_snapshots', 'SELECT'), 'health function owner cannot read snapshots');
SELECT ok(NOT (SELECT rolbypassrls FROM pg_roles WHERE rolname = 'health_snapshot_writer'), 'health function owner does not bypass RLS');
SELECT ok(NOT has_table_privilege('assistant_knowledge_indexer', 'ai_internal.assistant_knowledge_vectors', 'INSERT,SELECT,UPDATE,DELETE'), 'indexer login has no direct table access');
SELECT ok(has_function_privilege('assistant_knowledge_indexer', 'ai_internal.upsert_assistant_knowledge_vector(text,text,text,text[],text,extensions.vector)', 'EXECUTE'), 'indexer can execute fixed upsert function');
SELECT ok(NOT (SELECT rolbypassrls FROM pg_roles WHERE rolname = 'assistant_knowledge_index_writer'), 'vector function owner does not bypass RLS');
SELECT ok((SELECT prosecdef FROM pg_proc WHERE oid = 'ai_internal.upsert_assistant_knowledge_vector(text,text,text,text[],text,extensions.vector)'::regprocedure), 'vector indexer uses narrow fixed SECURITY DEFINER function');
SELECT ok(EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'ai_internal.assistant_knowledge_vectors'::regclass AND polname = 'assistant_knowledge_vectors_read'), 'vector table has a read policy');
SELECT ok(EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'public.system_health_snapshots'::regclass AND polname = 'system_health_snapshots_admin_read'), 'health table has an administrator read policy');
SELECT ok(to_regclass('cron.job') IS NULL OR EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'system-health-snapshot-trigger' AND NOT active), 'health collector schedule is disabled until operator setup');
SELECT ok(to_regclass('cron.job') IS NULL OR EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'system-health-snapshot-purge' AND NOT active), 'health purge schedule is disabled until operator setup');
SELECT ok(position('inventory' IN pg_get_expr(polqual, polrelid)) > 0 AND position('reporting' IN pg_get_expr(polqual, polrelid)) > 0, 'vector RLS requires an internal global capability')
FROM pg_policy WHERE polrelid = 'ai_internal.assistant_knowledge_vectors'::regclass AND polname = 'assistant_knowledge_vectors_read';
SELECT throws_ok(
  $$SELECT health_internal.record_system_health_snapshot('unknown_service', 'production', 'ok', 'ready', NULL)$$,
  '22023', 'health_snapshot_invalid', 'health recorder rejects unknown service keys'
);
SET ROLE assistant_knowledge_indexer;
SELECT throws_ok(
  $$SELECT ai_internal.upsert_assistant_knowledge_vector('sample-help', 'v1', 'party', ARRAY[]::text[], 'text-embedding-3-small', array_fill(0::real, ARRAY[1536])::extensions.vector)$$,
  '22023', 'assistant_vector_invalid', 'indexer RPC rejects party audience labels'
);
RESET ROLE;
INSERT INTO public.system_health_snapshots (service_key, environment, bucket_start, status, finding_code)
VALUES
  ('wims_app', 'preview', date_trunc('hour', now() - interval '31 days') + floor(extract(minute FROM now() - interval '31 days') / 5) * interval '5 minutes', 'ok', 'ready'),
  ('database', 'preview', date_trunc('hour', now()) + floor(extract(minute FROM now()) / 5) * interval '5 minutes', 'ok', 'ready');
SELECT is(public.purge_system_health_snapshots(), 1, 'purge removes rows older than 30 days');
SELECT is((SELECT count(*)::integer FROM public.system_health_snapshots WHERE environment = 'preview'), 1, 'purge retains current health snapshots');
SELECT * FROM finish();
ROLLBACK;

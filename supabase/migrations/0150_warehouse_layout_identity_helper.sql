-- Hosted Supabase owns the auth schema, so the application migration role
-- cannot grant its USAGE to warehouse_layout_writer. Preserve the existing
-- session identity contract through a narrowly granted public helper.
BEGIN;

CREATE OR REPLACE FUNCTION public.warehouse_layout_actor_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
  )::uuid;
$$;
REVOKE ALL ON FUNCTION public.warehouse_layout_actor_id() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.warehouse_layout_actor_id() TO warehouse_layout_writer;

DO $$
DECLARE v_function record;
BEGIN
  FOR v_function IN
    SELECT p.oid, pg_get_functiondef(p.oid) AS definition
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.prokind='f'
      AND pg_get_userbyid(p.proowner)='warehouse_layout_writer'
      AND pg_get_functiondef(p.oid) LIKE '%auth.uid()%'
  LOOP
    EXECUTE replace(v_function.definition, 'auth.uid()', 'public.warehouse_layout_actor_id()');
  END LOOP;
END $$;

COMMIT;

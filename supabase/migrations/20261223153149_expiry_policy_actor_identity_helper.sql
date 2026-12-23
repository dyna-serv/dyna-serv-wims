-- Hosted Supabase owns the auth schema and does not preserve direct auth
-- schema USAGE for the expiry writer role. Route identity through a restricted
-- SECURITY DEFINER helper owned by postgres, as other guarded workflows do.
CREATE OR REPLACE FUNCTION public.expiry_policy_actor_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$ SELECT auth.uid() $fn$;
ALTER FUNCTION public.expiry_policy_actor_id() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.expiry_policy_actor_id() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expiry_policy_actor_id() TO expiry_policy_writer;

DO $$
DECLARE v_definition text;
BEGIN
  SELECT pg_get_functiondef('public.guard_expiry_commitment_line_acknowledgement()'::regprocedure)
    INTO v_definition;
  IF position('auth.uid()' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'expected auth.uid() identity check was not found';
  END IF;
  EXECUTE replace(v_definition, 'auth.uid()', 'public.expiry_policy_actor_id()');
END $$;

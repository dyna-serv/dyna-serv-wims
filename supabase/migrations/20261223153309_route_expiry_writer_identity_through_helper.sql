-- The expiry writer role cannot use the hosted auth schema directly. Route
-- every expiry-policy definer function's actor check through the restricted
-- postgres-owned helper instead.
DO $$
DECLARE v_function record;
BEGIN
  FOR v_function IN
    SELECT p.oid, pg_get_functiondef(p.oid) AS definition
    FROM pg_proc p
    WHERE p.proowner = (SELECT oid FROM pg_roles WHERE rolname = 'expiry_policy_writer')
      AND p.prokind = 'f'
      AND pg_get_functiondef(p.oid) LIKE '%auth.uid()%'
  LOOP
    EXECUTE replace(v_function.definition, 'auth.uid()', 'public.expiry_policy_actor_id()');
  END LOOP;
END $$;

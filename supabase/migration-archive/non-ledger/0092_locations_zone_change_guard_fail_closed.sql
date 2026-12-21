-- locations_zone_change_guard fails closed if its owner cannot bypass RLS.
--
-- Requirements: specs/23-carton-level-traceability/amendment-one-pallet-per-position.md
--   R-PP-1 (one active pallet per storage position). The guard (0079) keeps
--   pallets.location_zone true while an active pallet is located somewhere,
--   which the R-PP-1 index (0080) depends on.
-- Residual R1 from the 0078-0082 gap analysis: the guard is SECURITY DEFINER
-- and reads pallets (FORCE RLS) with EXISTS. If its owner is later changed to
-- a role without BYPASSRLS, it sees no pallets and silently allows every zone
-- change and deactivation (fails open). 0079 only asserts the owner at deploy
-- time.
--
-- The other canonical definer guards fail closed with a plain owner because a
-- row they cannot see is rejected as "not found". This guard needs an absence
-- to allow, so it checks its own owner at run time: inside a SECURITY DEFINER
-- function current_user is the owner, and if that role is neither superuser
-- nor BYPASSRLS every zone / is_active change is refused. Behaviour with a
-- correct owner is unchanged. The deploy-time assertion is repeated.

BEGIN;

CREATE OR REPLACE FUNCTION public.locations_zone_change_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Fail closed: this guard must see every pallet row.
  IF NOT COALESCE((
       SELECT r.rolsuper OR r.rolbypassrls
       FROM pg_catalog.pg_roles r WHERE r.rolname = current_user
     ), false) THEN
    RAISE EXCEPTION 'location zone/active change refused: locations_zone_change_guard owner cannot read all pallets (owner must be superuser or BYPASSRLS)'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NEW.zone IS DISTINCT FROM OLD.zone
     AND EXISTS (
       SELECT 1 FROM public.pallets p
       WHERE p.location_id = OLD.id AND p.status = 'active'
     ) THEN
    RAISE EXCEPTION 'location zone cannot change while an active pallet is located there'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.is_active AND NOT NEW.is_active
     AND EXISTS (
       SELECT 1 FROM public.pallets p
       WHERE p.location_id = OLD.id AND p.status = 'active'
     ) THEN
    RAISE EXCEPTION 'location cannot be deactivated while an active pallet is located there; move the pallets out first'
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

DO $$
DECLARE
  r text;
BEGIN
  REVOKE ALL ON FUNCTION public.locations_zone_change_guard() FROM PUBLIC;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION public.locations_zone_change_guard() FROM %I', r);
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') THEN
    ALTER FUNCTION public.locations_zone_change_guard() OWNER TO postgres;
  END IF;
END $$;
--> statement-breakpoint

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_roles r ON r.oid = p.proowner
    WHERE p.oid = 'public.locations_zone_change_guard()'::regprocedure
      AND (r.rolsuper OR r.rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'public.locations_zone_change_guard() must be owned by a superuser or BYPASSRLS role';
  END IF;
END $$;

COMMIT;

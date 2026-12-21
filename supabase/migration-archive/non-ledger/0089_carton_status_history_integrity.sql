-- carton_status_history: history rows cannot be forged.
--
-- Requirement: specs/23-carton-level-traceability/requirements.md R3
--   ("Carton lifecycle changes SHALL be append-only in an immutable history")
--   and R14 (carton history SHALL stay consistent with the carton it records).
-- Table: 0043_carton_identity_and_history.sql; insert policy last replaced in
--   0075_reserve_cartons_at_pick_commitment.sql.
--
-- Before this migration any caller with receiving.confirm, pick_list.generate,
-- pick_list.execute or dispatch.execute could insert a history row attributed
-- to another user, naming a carton_id or location that is not the unit's, with
-- any created_at.
--
-- Writers (every INSERT into this table in migrations, lib/, app/ and
-- scripts/, read 2026-12-11):
--   W1 lib/actions/withdrawals.ts commitWithdrawal (RLS transaction as the
--      session user): SELECTs the cartons FOR UPDATE, UPDATEs them to
--      'reserved', THEN inserts history (previous 'available', new 'reserved',
--      the unit's own carton_id and location_id). Unit status at insert time
--      = new_status.
--   W2 0076 release_expiry_blocked_pick_list (SECURITY DEFINER, owner
--      expiry_policy_writer, BYPASSRLS, holds SELECT on inventory_units):
--      inserts history (previous = the unit's current status, new
--      'available') THEN UPDATEs the unit to 'available'. Unit status at
--      insert time = previous_status.
--   No other writer exists (0072 offline replay does not write this table;
--   0057-0065 only read it; scripts/wipe-database.ts truncates it).
--
-- 1. INSERT policy: same capabilities as 0075, plus
--    changed_by_user_id = auth.uid().
-- 2. carton_status_history_0_read_guard (BEFORE INSERT, SECURITY INVOKER, fires
--    first): the caller must be able to SELECT the unit under their own
--    inventory_units RLS. W1 already reads the units it writes history for;
--    W2 runs as a BYPASSRLS role with SELECT. A user who cannot read a unit
--    cannot write its history.
-- 3. carton_status_history_a_insert_guard (BEFORE INSERT, SECURITY DEFINER):
--    carton_id must equal the unit's carton_id, and location_id must be NULL
--    or equal the unit's current location_id. created_at is always set to
--    now() (the transaction start time).
-- 4. Per-row, per-unit-per-transaction status rule, checked at commit.
--    An insert-time rule cannot fit both writers (W1 updates the unit first,
--    W2 after), so the rule is checked when the transaction commits:
--    a. inventory_units_status_baseline (AFTER UPDATE ON inventory_units,
--       SECURITY DEFINER): when a unit's status changes, records the unit's
--       status before this transaction first changed it, in
--       carton_status_tx_baselines keyed by the top-level transaction id
--       (pg_current_xact_id(), not xmin: a row's xmin is a subtransaction id
--       after a savepoint). The row is written in the same (sub)transaction as
--       the unit update, so a rolled-back savepoint takes it back too. Rows
--       left by finished transactions are removed a few at a time by later
--       captures (SKIP LOCKED, so no lock waits).
--    b. carton_status_history_status_matches_unit (constraint trigger, AFTER
--       INSERT, DEFERRABLE INITIALLY DEFERRED, SECURITY DEFINER), for EVERY
--       history row: at commit the unit's status must have changed in this
--       transaction (a baseline exists and differs from the final status),
--       new_status must equal the unit's final status, and previous_status
--       must equal the status before this transaction changed it.
--    W1 (update, then history available->reserved) and W2 (history
--    reserved->available, then update) both satisfy this. Rejected: rows for
--    a unit whose status did not change, rows naming an intermediate or
--    unrelated status, and rows whose previous_status is not the real one.
--
-- Not enforced: "every unit status change has a history row". R3 asks for
-- it, but existing writers change status without history (read 2026-12-11):
--   lib/actions/withdrawals.ts selectPickUnit (UPDATE to 'selected', and
--     INSERTs new 'selected' units) - no history;
--   lib/actions/withdrawals.ts dispatchPickList (UPDATE 'selected' ->
--     'dispatched') - no history.
-- Enforcing it would break those paths; it is left to the app owner (08/23).
-- Every rejection from 2-4 uses one message, so the guards do not reveal
-- whether a unit id exists. The guards run for every role, including BYPASSRLS
-- definer writers.
-- Not changed here: UPDATE/DELETE are blocked only by missing grants for API
-- roles; there is no append-only trigger on this table.

BEGIN;

-- Per-transaction status baselines (rule 4a). No API access: RLS on with no
-- policies and no grants; only the BYPASSRLS/superuser-owned definer
-- functions below read or write it.
CREATE TABLE IF NOT EXISTS public.carton_status_tx_baselines (
  txid xid8 NOT NULL,
  inventory_unit_id uuid NOT NULL,
  before_status varchar(30) NOT NULL,
  PRIMARY KEY (txid, inventory_unit_id)
);
--> statement-breakpoint
ALTER TABLE public.carton_status_tx_baselines ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.carton_status_tx_baselines FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DO $$
DECLARE
  r text;
BEGIN
  REVOKE ALL ON TABLE public.carton_status_tx_baselines FROM PUBLIC;
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.carton_status_tx_baselines FROM %I', r);
    END IF;
  END LOOP;
END $$;
--> statement-breakpoint
COMMENT ON TABLE public.carton_status_tx_baselines IS
  'Transient: status of each inventory unit before the current transaction first changed it. Read by the carton_status_history commit-time check (0089). Not business data.';
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.inventory_units_status_baseline_capture()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Visible rows with another txid belong to finished transactions.
  DELETE FROM public.carton_status_tx_baselines b
   WHERE b.ctid IN (
     SELECT s.ctid FROM public.carton_status_tx_baselines s
      WHERE s.txid <> pg_catalog.pg_current_xact_id()
      LIMIT 100
      FOR UPDATE SKIP LOCKED);
  INSERT INTO public.carton_status_tx_baselines (txid, inventory_unit_id, before_status)
  VALUES (pg_catalog.pg_current_xact_id(), OLD.id, OLD.status)
  ON CONFLICT (txid, inventory_unit_id) DO NOTHING;
  RETURN NULL;
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS inventory_units_status_baseline ON public.inventory_units;
--> statement-breakpoint
CREATE TRIGGER inventory_units_status_baseline
  AFTER UPDATE ON public.inventory_units
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION public.inventory_units_status_baseline_capture();
--> statement-breakpoint

DROP POLICY IF EXISTS carton_status_history_insert ON public.carton_status_history;
--> statement-breakpoint
CREATE POLICY carton_status_history_insert ON public.carton_status_history
  FOR INSERT TO authenticated
  WITH CHECK (
    changed_by_user_id = auth.uid()
    AND (
      rbac_internal.has_permission('receiving', 'confirm', 'global')
      OR rbac_internal.has_permission('pick_list', 'generate', 'global')
      OR rbac_internal.has_permission('pick_list', 'execute', 'global')
      OR rbac_internal.has_permission('dispatch', 'execute', 'global')
    )
  );
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.carton_status_history_insert_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  u record;
BEGIN
  SELECT iu.carton_id, iu.location_id INTO u
  FROM public.inventory_units iu WHERE iu.id = NEW.inventory_unit_id;
  IF NOT FOUND
     OR NEW.carton_id IS DISTINCT FROM u.carton_id
     OR (NEW.location_id IS NOT NULL AND NEW.location_id IS DISTINCT FROM u.location_id) THEN
    RAISE EXCEPTION 'carton_id and location_id must match the carton unit (violates the carton history rule)'
      USING ERRCODE = 'check_violation';
  END IF;
  NEW.created_at := now();
  RETURN NEW;
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS carton_status_history_a_insert_guard ON public.carton_status_history;
--> statement-breakpoint
CREATE TRIGGER carton_status_history_a_insert_guard
  BEFORE INSERT ON public.carton_status_history
  FOR EACH ROW EXECUTE FUNCTION public.carton_status_history_insert_guard();
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.carton_status_history_read_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  visible boolean;
BEGIN
  BEGIN
    PERFORM 1 FROM public.inventory_units iu WHERE iu.id = NEW.inventory_unit_id;
    visible := FOUND;
  EXCEPTION WHEN insufficient_privilege THEN
    visible := false;
  END;
  IF NOT visible THEN
    RAISE EXCEPTION 'carton_id and location_id must match the carton unit (violates the carton history rule)'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS carton_status_history_0_read_guard ON public.carton_status_history;
--> statement-breakpoint
CREATE TRIGGER carton_status_history_0_read_guard
  BEFORE INSERT ON public.carton_status_history
  FOR EACH ROW EXECUTE FUNCTION public.carton_status_history_read_guard();
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.carton_status_history_status_check()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  unit_status text;
  before_status text;
BEGIN
  SELECT iu.status INTO unit_status FROM public.inventory_units iu WHERE iu.id = NEW.inventory_unit_id;
  SELECT b.before_status INTO before_status
    FROM public.carton_status_tx_baselines b
   WHERE b.txid = pg_catalog.pg_current_xact_id()
     AND b.inventory_unit_id = NEW.inventory_unit_id;
  IF unit_status IS NULL
     OR before_status IS NULL                         -- status not changed in this transaction
     OR before_status = unit_status                   -- changed and changed back: no net change
     OR NEW.new_status IS DISTINCT FROM unit_status   -- not the unit's final status
     OR NEW.previous_status IS DISTINCT FROM before_status THEN
    RAISE EXCEPTION 'carton_id and location_id must match the carton unit (violates the carton history rule)'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS carton_status_history_status_matches_unit ON public.carton_status_history;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER carton_status_history_status_matches_unit
  AFTER INSERT ON public.carton_status_history
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION public.carton_status_history_status_check();
--> statement-breakpoint

-- Function hygiene (0079 pattern): no direct EXECUTE for API roles; owner
-- postgres when it exists (BYPASSRLS on Supabase) so the definer functions can
-- read inventory_units and carton_status_history under FORCE RLS.
DO $$
DECLARE
  fn text;
  r text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'public.carton_status_history_insert_guard()',
    'public.carton_status_history_read_guard()',
    'public.carton_status_history_status_check()',
    'public.inventory_units_status_baseline_capture()'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', fn, r);
      END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') THEN
      EXECUTE format('ALTER FUNCTION %s OWNER TO postgres', fn);
    END IF;
  END LOOP;
END $$;
--> statement-breakpoint

-- Deploy-time assertion (same as 0079/0081/0082): the definer functions read
-- tables under FORCE RLS; a plain owner is a deployment error.
DO $$
DECLARE
  fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'public.carton_status_history_insert_guard()',
    'public.carton_status_history_status_check()',
    'public.inventory_units_status_baseline_capture()'
  ] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner
      WHERE p.oid = fn::regprocedure AND (r.rolsuper OR r.rolbypassrls)
    ) THEN
      RAISE EXCEPTION '% must be owned by a superuser or BYPASSRLS role', fn;
    END IF;
  END LOOP;
END $$;

COMMIT;

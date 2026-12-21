-- specs/01-core-data-model/design.md
--   "Reconciled schema — item scan mode and customer proof requirement" items 1-4.
-- specs/01-core-data-model/tasks.md
--   "Reconciled tasks — item scan mode and customer proof requirement".
--   The design names this migration 0083; it is 0086 because 0083-0085 are
--   taken on other branches.
-- specs/08-outgoing-withdrawal-and-two-stage-commitment/requirements.md D-PK1
--   (count-level proof by default; carton-level where the item is in carton
--   scan mode or the customer requires it; the customer requirement overrides
--   the item setting). Choosing the proof level is application logic at
--   commitment (08), not a database rule. This migration only stores the
--   inputs (items.scan_mode, parties.proof_requirement) and the per-line
--   snapshot (pick_list_items.proof_level).

-- One explicit transaction: a failure anywhere leaves nothing behind, so a
-- corrected file can be re-applied (also without psql -1).
--
-- Re-runnable (same pattern as 0078-0082 and 0087-0093): columns use ADD
-- COLUMN IF NOT EXISTS, CHECK constraints are dropped if present and re-added,
-- triggers are dropped if present and re-created, functions use CREATE OR
-- REPLACE, the role is created only if missing, and grants are idempotent.
-- The receiving_lot_groups backfill touches only rows whose scan_mode is still
-- NULL, so a re-run changes no snapshot (the immutability triggers would
-- refuse it anyway) and reports no backfill. First-apply behaviour is
-- unchanged: on first apply every row is NULL.
BEGIN;

-- ===========================================================================
-- Item 1: master-data settings. The column default is the backfill, so every
-- existing item reads 'pallet' and every existing party reads 'count'. No
-- existing row changes meaning.
-- ===========================================================================
ALTER TABLE public.items
  ADD COLUMN IF NOT EXISTS scan_mode text NOT NULL DEFAULT 'pallet';
--> statement-breakpoint
ALTER TABLE public.items DROP CONSTRAINT IF EXISTS items_scan_mode_valid;
--> statement-breakpoint
ALTER TABLE public.items
  ADD CONSTRAINT items_scan_mode_valid CHECK (scan_mode IN ('pallet', 'carton'));
--> statement-breakpoint

ALTER TABLE public.parties
  ADD COLUMN IF NOT EXISTS proof_requirement text NOT NULL DEFAULT 'count';
--> statement-breakpoint
ALTER TABLE public.parties DROP CONSTRAINT IF EXISTS parties_proof_requirement_valid;
--> statement-breakpoint
ALTER TABLE public.parties
  ADD CONSTRAINT parties_proof_requirement_valid CHECK (proof_requirement IN ('count', 'carton'));
--> statement-breakpoint

COMMENT ON COLUMN public.items.scan_mode IS
  'pallet | carton. How this item is received and proved at pick. Default pallet. 01 design "scan mode" item 1.';
--> statement-breakpoint
COMMENT ON COLUMN public.parties.proof_requirement IS
  'count | carton. Customer proof requirement at pick; carton overrides items.scan_mode (08 D-PK1, applied by the app at commitment). 01 design "scan mode" item 1.';
--> statement-breakpoint

-- ===========================================================================
-- Item 2a: pick_list_items.proof_level, set at commitment.
--
-- The DEFAULT 'count' stays. Reasons:
--   * 'count' is the D-PK1 default proof level, so the default is the correct
--     value for every line that has no carton requirement.
--   * The live commitment insert (lib/actions/withdrawals.ts, commitWithdrawal
--     stage 1) does not name this column yet, and this phase may not change
--     application code. Without a default every withdrawal commit would fail
--     with a NOT NULL violation.
--   * The value written at insert is the value at commitment: the trigger
--     below makes it immutable afterwards.
-- The carton override (item in carton mode, or customer proof_requirement =
-- carton) must be set explicitly by 08's commitment code. Until that code
-- exists, such lines are stored as 'count'.
-- ===========================================================================
ALTER TABLE public.pick_list_items
  ADD COLUMN IF NOT EXISTS proof_level text NOT NULL DEFAULT 'count';
--> statement-breakpoint
ALTER TABLE public.pick_list_items DROP CONSTRAINT IF EXISTS pick_list_items_proof_level_valid;
--> statement-breakpoint
ALTER TABLE public.pick_list_items
  ADD CONSTRAINT pick_list_items_proof_level_valid CHECK (proof_level IN ('count', 'carton'));
--> statement-breakpoint

COMMENT ON COLUMN public.pick_list_items.proof_level IS
  'count | carton. Snapshot set at commitment by 08 (D-PK1). Immutable after insert. Default count is the D-PK1 default.';
--> statement-breakpoint

-- ===========================================================================
-- Item 2b: receiving_lot_groups.scan_mode, copied from items.scan_mode.
--
-- No column default after the backfill: the correct value depends on the
-- line's item, so a constant default could stamp a carton-mode item's group
-- as 'pallet'. No application insert path for receiving_lot_groups exists yet;
-- the receiving commit code must supply the item's scan_mode.
--
-- Backfill: from items.scan_mode through wrr_items.item_id. At this point
-- every item reads 'pallet' (item 1 default). A legacy group whose line has
-- no item_id (on-the-fly enrollment not yet resolved) gets 'pallet', the value
-- every item had before this migration, and is counted in a NOTICE.
-- Both updates touch only rows whose scan_mode is still NULL: on a re-run the
-- column is NOT NULL, so nothing is updated and no NOTICE is raised.
-- ===========================================================================
ALTER TABLE public.receiving_lot_groups ADD COLUMN IF NOT EXISTS scan_mode text;
--> statement-breakpoint

DO $$
DECLARE
  v_unresolved integer;
BEGIN
  UPDATE public.receiving_lot_groups g
     SET scan_mode = i.scan_mode
    FROM public.wrr_items wi
    JOIN public.items i ON i.id = wi.item_id
   WHERE wi.id = g.wrr_item_id
     AND g.scan_mode IS NULL;

  UPDATE public.receiving_lot_groups SET scan_mode = 'pallet' WHERE scan_mode IS NULL;
  GET DIAGNOSTICS v_unresolved = ROW_COUNT;
  IF v_unresolved > 0 THEN
    RAISE NOTICE 'receiving_lot_groups.scan_mode backfill: % group(s) on lines with no item_id set to pallet', v_unresolved;
  END IF;
END $$;
--> statement-breakpoint

ALTER TABLE public.receiving_lot_groups
  ALTER COLUMN scan_mode SET NOT NULL;
--> statement-breakpoint
ALTER TABLE public.receiving_lot_groups DROP CONSTRAINT IF EXISTS receiving_lot_groups_scan_mode_valid;
--> statement-breakpoint
ALTER TABLE public.receiving_lot_groups
  ADD CONSTRAINT receiving_lot_groups_scan_mode_valid CHECK (scan_mode IN ('pallet', 'carton'));
--> statement-breakpoint

COMMENT ON COLUMN public.receiving_lot_groups.scan_mode IS
  'pallet | carton. Snapshot of items.scan_mode for the line''s item. Immutable after insert. No default.';
--> statement-breakpoint

-- ===========================================================================
-- Item 2: snapshots are not changed by later edits. Applies to every caller,
-- including service_role, so a later items.scan_mode or
-- parties.proof_requirement edit can never be copied back onto history.
-- ===========================================================================
CREATE OR REPLACE FUNCTION public.guard_pick_list_item_proof_level_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'pick_list_item_proof_level_is_immutable' USING ERRCODE = '23514';
END $$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS pick_list_items_proof_level_immutable ON public.pick_list_items;
--> statement-breakpoint
CREATE TRIGGER pick_list_items_proof_level_immutable
  BEFORE UPDATE ON public.pick_list_items
  FOR EACH ROW WHEN (OLD.proof_level IS DISTINCT FROM NEW.proof_level)
  EXECUTE FUNCTION public.guard_pick_list_item_proof_level_immutable();
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.guard_pick_list_item_proof_level_immutable() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.guard_receiving_lot_group_scan_mode_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'receiving_lot_group_scan_mode_is_immutable' USING ERRCODE = '23514';
END $$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS receiving_lot_groups_scan_mode_immutable ON public.receiving_lot_groups;
--> statement-breakpoint
CREATE TRIGGER receiving_lot_groups_scan_mode_immutable
  BEFORE UPDATE ON public.receiving_lot_groups
  FOR EACH ROW WHEN (OLD.scan_mode IS DISTINCT FROM NEW.scan_mode)
  EXECUTE FUNCTION public.guard_receiving_lot_group_scan_mode_immutable();
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.guard_receiving_lot_group_scan_mode_immutable() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint

-- ===========================================================================
-- Item 3: no new policies. items_update (items.manage) and parties_update
-- (parties.manage) from 0023 already cover the new columns.
-- ===========================================================================

-- ===========================================================================
-- Item 4: audit. Same pattern as 0076 items_expiry_policy_guard: a SECURITY
-- DEFINER trigger owned by a NOLOGIN, BYPASSRLS writer role whose only table
-- privilege is INSERT on audit_log (audit_log has FORCE RLS; its only INSERT
-- policy, 0039's audit_log_insert_trading_price_override, is for
-- authenticated callers holding trading_prices.override and does not cover
-- this role, so BYPASSRLS is what lets the trigger write). Correction
-- 2026-12-11: that 0039 policy's WITH CHECK names no action or entity, so an
-- authenticated trading_prices.override holder can insert any audit_log row,
-- including a forged scan_mode_changed row; a follow-up migration narrows it.
--
-- New role master_data_audit_writer, shared by the items and parties
-- triggers. Not reused:
--   * expiry_policy_writer also holds SELECT on inventory and pick tables,
--     UPDATE(id) on items/lots/wrr_items, and owns the expiry release
--     functions. A parties trigger has no need for any of that.
--   * rbac_admin_writer owns the RBAC administration functions and is scoped
--     to roles and user records.
-- The triggers need auth.uid(), INSERT on audit_log, and read access to the
-- RBAC catalog to record the actor's role (below).
--
-- actor_role: 0076 and 0071 hard-code a label. Here it records the caller's
-- actual role, matching the app convention (lib/db/schema/audit.ts: "role
-- snapshot at event time"; app writes use the user's active role key). It is
-- the key of an active role, held by the actor, that grants the permission
-- the RLS update policy checks (items.manage / parties.manage, global scope),
-- using exactly the filter of rbac_internal.has_permission (active user
-- profile, active role, active permission, unrevoked assignment within its
-- validity window). If several
-- roles grant it, the first key in sort order is used. If none does (a
-- BYPASSRLS session such as service_role acting with a user's claims), the
-- session role is recorded instead, so a bypass is visible in the log.
-- Truncated to 50 characters to fit audit_log.actor_role (roles.key allows 100).
--
-- A change with no authenticated actor (auth.uid() IS NULL, for example a
-- service_role call without user claims) is refused: audit_log.actor_user_id
-- is NOT NULL, and an unaudited change would break item 4.
-- Inserts are not audited here: item 4 covers changes to the field.
-- ===========================================================================
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'master_data_audit_writer') THEN
    CREATE ROLE master_data_audit_writer NOLOGIN NOINHERIT BYPASSRLS;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'postgres') THEN
    GRANT master_data_audit_writer TO postgres;
  END IF;
END $$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public, auth TO master_data_audit_writer;
GRANT EXECUTE ON FUNCTION auth.uid() TO master_data_audit_writer;
GRANT INSERT ON public.audit_log TO master_data_audit_writer;
GRANT SELECT ON public.user_profiles, public.user_roles, public.roles,
  public.role_permissions, public.permissions TO master_data_audit_writer;
-- ALTER ... OWNER TO requires the new owner to hold CREATE on the function's
-- schema. A superuser skips that check; Supabase's hosted postgres role is not
-- a superuser, so the check applies there (same cause as the 0008 fix in
-- revision-log.md, 2026-08-08). CREATE is granted only for the two ownership
-- changes below and revoked at the end of this file, as 0071 and 0072 do.
-- Ownership stays after the revoke; only a later ALTER ... OWNER TO this role
-- would need the grant again.
GRANT CREATE ON SCHEMA public TO master_data_audit_writer;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.audit_item_scan_mode_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_actor uuid; v_role text;
BEGIN
  v_actor := auth.uid();
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'scan_mode_change_requires_actor' USING ERRCODE = '42501';
  END IF;
  -- Same filter as rbac_internal.has_permission (0008), with the role key returned.
  SELECT r.key INTO v_role
    FROM public.user_profiles up
    JOIN public.user_roles ur ON ur.user_id = up.id
    JOIN public.roles r ON r.id = ur.role_id AND r.is_active
    JOIN public.role_permissions rp ON rp.role_id = ur.role_id AND rp.scope_kind = 'global'
    JOIN public.permissions p ON p.id = rp.permission_id AND p.is_active
   WHERE up.id = v_actor
     AND up.status = 'active'
     AND ur.revoked_at IS NULL
     AND ur.valid_from <= now()
     AND (ur.valid_until IS NULL OR ur.valid_until > now())
     AND p.resource = 'items'
     AND p.action = 'manage'
   ORDER BY r.key LIMIT 1;
  v_role := left(COALESCE(v_role, NULLIF(current_setting('role', true), 'none'), session_user::text), 50);
  INSERT INTO public.audit_log(actor_user_id, actor_role, action, entity_type, entity_id, before_data, after_data, correlation_id)
  VALUES(v_actor, v_role, 'scan_mode_changed', 'items', NEW.id,
    jsonb_build_object('scanMode', OLD.scan_mode),
    jsonb_build_object('scanMode', NEW.scan_mode),
    gen_random_uuid()::text);
  RETURN NULL;
END $$;
--> statement-breakpoint
ALTER FUNCTION public.audit_item_scan_mode_change() OWNER TO master_data_audit_writer;
REVOKE ALL ON FUNCTION public.audit_item_scan_mode_change() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
DROP TRIGGER IF EXISTS items_scan_mode_audit ON public.items;
--> statement-breakpoint
CREATE TRIGGER items_scan_mode_audit
  AFTER UPDATE ON public.items
  FOR EACH ROW WHEN (OLD.scan_mode IS DISTINCT FROM NEW.scan_mode)
  EXECUTE FUNCTION public.audit_item_scan_mode_change();
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.audit_party_proof_requirement_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_actor uuid; v_role text;
BEGIN
  v_actor := auth.uid();
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'proof_requirement_change_requires_actor' USING ERRCODE = '42501';
  END IF;
  -- Same filter as rbac_internal.has_permission (0008), with the role key returned.
  SELECT r.key INTO v_role
    FROM public.user_profiles up
    JOIN public.user_roles ur ON ur.user_id = up.id
    JOIN public.roles r ON r.id = ur.role_id AND r.is_active
    JOIN public.role_permissions rp ON rp.role_id = ur.role_id AND rp.scope_kind = 'global'
    JOIN public.permissions p ON p.id = rp.permission_id AND p.is_active
   WHERE up.id = v_actor
     AND up.status = 'active'
     AND ur.revoked_at IS NULL
     AND ur.valid_from <= now()
     AND (ur.valid_until IS NULL OR ur.valid_until > now())
     AND p.resource = 'parties'
     AND p.action = 'manage'
   ORDER BY r.key LIMIT 1;
  v_role := left(COALESCE(v_role, NULLIF(current_setting('role', true), 'none'), session_user::text), 50);
  INSERT INTO public.audit_log(actor_user_id, actor_role, action, entity_type, entity_id, before_data, after_data, correlation_id)
  VALUES(v_actor, v_role, 'proof_requirement_changed', 'parties', NEW.id,
    jsonb_build_object('proofRequirement', OLD.proof_requirement),
    jsonb_build_object('proofRequirement', NEW.proof_requirement),
    gen_random_uuid()::text);
  RETURN NULL;
END $$;
--> statement-breakpoint
ALTER FUNCTION public.audit_party_proof_requirement_change() OWNER TO master_data_audit_writer;
REVOKE ALL ON FUNCTION public.audit_party_proof_requirement_change() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
DROP TRIGGER IF EXISTS parties_proof_requirement_audit ON public.parties;
--> statement-breakpoint
CREATE TRIGGER parties_proof_requirement_audit
  AFTER UPDATE ON public.parties
  FOR EACH ROW WHEN (OLD.proof_requirement IS DISTINCT FROM NEW.proof_requirement)
  EXECUTE FUNCTION public.audit_party_proof_requirement_change();
--> statement-breakpoint

REVOKE CREATE ON SCHEMA public FROM master_data_audit_writer;

COMMIT;

-- Store audit classification at write time and move ledger filtering off the
-- client. Existing audit rows are classified before the columns become NOT
-- NULL; unknown historical actions remain visible as unclassified/info.
--
-- Traceability: specs/01-core-data-model/design.md amendment §C–§L.

CREATE TYPE public.audit_module AS ENUM (
  'floor_stock',
  'financial_billing',
  'rbac_admin',
  'security_byod',
  'system_config',
  'unclassified'
);
--> statement-breakpoint

CREATE TYPE public.audit_severity AS ENUM ('info', 'warning', 'critical');
--> statement-breakpoint

ALTER TABLE public.audit_log
  ADD COLUMN audit_module public.audit_module,
  ADD COLUMN audit_severity public.audit_severity;
--> statement-breakpoint

CREATE TABLE public.audit_action_catalog (
  action varchar(100) PRIMARY KEY,
  audit_module public.audit_module NOT NULL,
  audit_severity public.audit_severity NOT NULL,
  description text NOT NULL
);
--> statement-breakpoint

INSERT INTO public.audit_action_catalog (action, audit_module, audit_severity, description)
VALUES
  ('user_invited', 'rbac_admin', 'info', 'An administrator invited a team member.'),
  ('invite_resent', 'rbac_admin', 'info', 'An unaccepted invitation was sent again.'),
  ('admin_password_reset_initiated', 'security_byod', 'warning', 'An administrator initiated a credential reset for another account.'),
  ('invite_cancelled', 'rbac_admin', 'info', 'An administrator cancelled an invitation.'),
  ('user_onboarded_and_activated', 'rbac_admin', 'info', 'An invited account completed onboarding.'),
  ('profile_updated', 'rbac_admin', 'info', 'A user profile was updated.'),
  ('dynamic_role_saved', 'rbac_admin', 'critical', 'A role permission set was changed.'),
  ('dynamic_role_deactivated', 'rbac_admin', 'critical', 'A custom role was deactivated.'),
  ('user_roles_replaced', 'rbac_admin', 'critical', 'A user role assignment set was replaced.'),
  ('user_reactivated', 'rbac_admin', 'info', 'A suspended user account was reactivated.'),
  ('user_suspended', 'rbac_admin', 'critical', 'A user account was suspended.'),
  ('auth_password_changed', 'security_byod', 'info', 'A user changed their own password.'),
  ('session_revoked', 'security_byod', 'warning', 'A device session was revoked.'),
  ('emergency_killswitch_executed', 'security_byod', 'critical', 'All mobile sessions were terminated.'),
  ('general_settings_updated', 'system_config', 'info', 'General system settings were changed.'),
  ('security_policy_updated', 'system_config', 'warning', 'Security policy settings were changed.'),
  ('trading_price_override', 'financial_billing', 'warning', 'A trading price was overridden.'),
  ('receiving_discrepancy_resolved', 'floor_stock', 'info', 'A receiving discrepancy was resolved.'),
  ('pick_list_shortage_reported', 'floor_stock', 'warning', 'A picker reported a location shortage.'),
  ('wrr_imported_from_cipl', 'floor_stock', 'info', 'A WRR was created from an imported CIPL.'),
  ('expiry_policy_changed', 'floor_stock', 'warning', 'An item expiry policy was changed.'),
  ('expiry_recovery', 'floor_stock', 'critical', 'An expiry recovery operation cancelled a pick list.'),
  ('scan_mode_changed', 'floor_stock', 'warning', 'An item scan-proof policy was changed.'),
  ('proof_requirement_changed', 'floor_stock', 'warning', 'A party proof requirement was changed.')
ON CONFLICT (action) DO UPDATE
SET audit_module = EXCLUDED.audit_module,
    audit_severity = EXCLUDED.audit_severity,
    description = EXCLUDED.description;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.audit_log_classify()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  catalog_module public.audit_module;
  catalog_severity public.audit_severity;
BEGIN
  IF NEW.audit_module IS NULL OR NEW.audit_severity IS NULL THEN
    SELECT c.audit_module, c.audit_severity
      INTO catalog_module, catalog_severity
      FROM public.audit_action_catalog c
     WHERE c.action = NEW.action;

    NEW.audit_module := COALESCE(catalog_module, 'unclassified'::public.audit_module);
    NEW.audit_severity := COALESCE(catalog_severity, 'info'::public.audit_severity);
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint

DROP TRIGGER IF EXISTS audit_log_classify_before_insert ON public.audit_log;
--> statement-breakpoint

CREATE TRIGGER audit_log_classify_before_insert
BEFORE INSERT ON public.audit_log
FOR EACH ROW
EXECUTE FUNCTION public.audit_log_classify();
--> statement-breakpoint

-- This is the one documented migration-only exception to audit immutability:
-- add classification only, with row security explicitly disabled so a runner
-- cannot silently update zero rows under FORCE RLS.
SET LOCAL row_security = off;
--> statement-breakpoint

DO $$
DECLARE
  expected_count bigint;
  updated_count bigint;
BEGIN
  SELECT count(*) INTO expected_count FROM public.audit_log;

  UPDATE public.audit_log AS l
     SET audit_module = COALESCE(
           (SELECT c.audit_module FROM public.audit_action_catalog c WHERE c.action = l.action),
           'unclassified'::public.audit_module
         ),
         audit_severity = COALESCE(
           (SELECT c.audit_severity FROM public.audit_action_catalog c WHERE c.action = l.action),
           'info'::public.audit_severity
         );

  GET DIAGNOSTICS updated_count = ROW_COUNT;
  IF updated_count <> expected_count THEN
    RAISE EXCEPTION 'audit_log classification backfill updated %, expected %', updated_count, expected_count;
  END IF;
END;
$$;
--> statement-breakpoint

ALTER TABLE public.audit_log
  ALTER COLUMN audit_module SET NOT NULL,
  ALTER COLUMN audit_severity SET NOT NULL;
--> statement-breakpoint

CREATE INDEX audit_log_module_created_idx
  ON public.audit_log (audit_module, created_at DESC);
--> statement-breakpoint

CREATE INDEX audit_log_severity_created_idx
  ON public.audit_log (audit_severity, created_at DESC);
--> statement-breakpoint

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;
--> statement-breakpoint

CREATE INDEX audit_log_action_trgm_idx
  ON public.audit_log USING gin (action extensions.gin_trgm_ops);
--> statement-breakpoint

CREATE INDEX audit_log_entity_type_trgm_idx
  ON public.audit_log USING gin (entity_type extensions.gin_trgm_ops);

-- Classification is maintained by migrations and read by the definer trigger.
ALTER TABLE public.audit_action_catalog ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.audit_action_catalog FROM PUBLIC, anon, authenticated;
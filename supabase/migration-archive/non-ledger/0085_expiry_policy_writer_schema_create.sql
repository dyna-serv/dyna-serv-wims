-- Material expiry policy amendment (2026-11-04) -- privilege fix to 0076.
-- specs/01-core-data-model/tasks.md "Material expiry policy amendment
-- (2026-11-04)" (Status: Approved); specs/00-steering/material-expiry-policy-amendment.md.
-- Not new schema: this only adds a schema privilege 0076 relies on.
--
-- Why: 0076_material_expiry_policy.sql reassigns nine functions with
-- `ALTER FUNCTION public.... OWNER TO expiry_policy_writer`. Postgres requires
-- the NEW owner of an object to hold CREATE on that object's schema before
-- `ALTER ... OWNER TO` succeeds (separate from the session role being a member
-- of the new owner, which 0076's `GRANT expiry_policy_writer TO postgres`
-- covers). A true superuser bypasses that check, so the omission is invisible
-- on vanilla Postgres, but hosted Supabase's `postgres` is NOSUPERUSER
-- CREATEROLE BYPASSRLS and fails with "permission denied for schema public".
-- Same failure and same fix as rbac_definer in 0008_rls_policies.sql
-- (`GRANT CREATE ON SCHEMA public TO rbac_definer`, with its explanatory
-- comment, caught against hosted Supabase on 2026-08-08).
--
-- Repo/hosted reconciliation: the hosted project applied a different committed
-- copy of 0076 (origin/bam, 19ea4e88) that already includes
-- `GRANT CREATE ON SCHEMA public TO expiry_policy_writer;`; the hosted catalog
-- shows `expiry_policy_writer=UC/pg_database_owner` on schema public. This
-- migration records that grant in this line's chain.
--
-- Product Owner decision (2026-12-10): this line's 0076 was synced to the
-- copy hosted actually applied (bam), so 0076 itself now grants CREATE before
-- its OWNER TO statements and fresh non-superuser replays succeed. 0085 is
-- kept as an idempotent safety net for any database that already ran the
-- earlier text of 0076 (e.g. a superuser local/test database, where the
-- missing grant went unnoticed), so every database converges on the same
-- end state. On hosted, and after the synced 0076, the GRANT is a no-op.
--
-- Safety: expiry_policy_writer is NOLOGIN and is not granted to
-- `authenticated` or `anon`, so this does not expand what any externally
-- reachable session can do. It only lets the trusted migration role (a member
-- of expiry_policy_writer) reassign ownership of objects in schema public.
--
-- Guarded on the role existing: if 0076 has not created it, skip silently.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'expiry_policy_writer') THEN
    GRANT CREATE ON SCHEMA public TO expiry_policy_writer;
  END IF;
END $$;
--> statement-breakpoint

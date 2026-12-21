-- specs/21-user-profile-and-settings/design.md §5 ("Password change")
-- specs/00-steering/settings-page-audit-2026-12-11.md finding S1
--
-- Settings > Security > Authentication & Access Rules exposes a "Password
-- Expiry Interval" policy (`authRules.passwordExpiryDays`). The value was
-- persisted but could never be enforced: nothing in the schema recorded WHEN a
-- credential was last set, so "older than N days" was not a question the system
-- could answer.
--
-- user_profiles gains a nullable password_changed_at. Nullable is deliberate
-- and load-bearing: a NULL means "never recorded by this system" (every account
-- that predates this migration, and every invited account that has not yet
-- accepted). The application treats NULL as "not expired" rather than
-- "infinitely old", so turning the policy on cannot lock out the existing
-- user base — including the last administrator — on the day it ships. Accounts
-- begin accruing an age the first time they set a password after this lands.
--
-- Backfill: activated accounts are seeded from activated_at, which is the
-- closest truthful proxy the schema holds (an account is activated by accepting
-- an invite, and accepting an invite sets a password). Accounts with no
-- activated_at stay NULL.
--
-- RLS: user_profiles' existing row policies (0013) already govern who may read
-- or update a profile row; this column introduces no new access path and
-- therefore no new policy. It is written only by the password-change and
-- invite-acceptance server actions, both of which already operate on the
-- caller's own row.
--
-- Not covered: credential rotation performed directly in the Supabase Auth
-- dashboard or via the Admin API does not pass through those server actions and
-- so does not update this column.

ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS password_changed_at timestamptz;

COMMENT ON COLUMN public.user_profiles.password_changed_at IS
  'When this account last set its password through the application. NULL means never recorded; the expiry policy treats NULL as not expired.';

UPDATE public.user_profiles
   SET password_changed_at = activated_at
 WHERE password_changed_at IS NULL
   AND activated_at IS NOT NULL;

-- Expiry sweeps filter on this column across the whole table.
CREATE INDEX IF NOT EXISTS user_profiles_password_changed_at_idx
    ON public.user_profiles (password_changed_at);

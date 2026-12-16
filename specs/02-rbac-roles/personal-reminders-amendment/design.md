# Personal Reminders — Authorization Design Amendment

Status: Approved
Updated: 2026-12-16

## Enforcement contract

Use the canonical `personal_reminders.user_id` ownership column. RLS is enabled and forced for the table. Authenticated SELECT and DELETE policies require `user_id = auth.uid()`. INSERT requires that predicate in `WITH CHECK`. UPDATE requires ownership in both `USING` and `WITH CHECK`, preventing reassignment. Grant only the table operations needed by the authenticated UI; no broad role grants are added.

The application action resolves the active user using the existing session/profile contract, validates only `title`, `due_date`, `priority`, and `is_complete`, and binds owner identity from the session. The action cannot accept an owner ID from form data or dashboard JSON. It must use the authenticated request context so RLS sees the caller. It must not use a service-role client to read/write reminder rows.

No permission string or role permission seed changes are needed. The authorization boundary is self-ownership, not a role capability. Dashboard layout authorization remains independent. A direct route/API call with another user's reminder UUID is denied at both application and database layers.

## Migration request

This amendment participates in `dashboard-calendar-personal-reminders-2026-12-16` and reserved migration `0130_personal_reminders.sql`. Require independent real-Postgres verification of all four operations, forged owner IDs, direct Data API access, and inactive-session rejection before the table is used.

## Sign-off

- Technical Lead: User-reported approval, 2026-12-16.
- Product/Operations Lead: User-reported approval, 2026-12-16.

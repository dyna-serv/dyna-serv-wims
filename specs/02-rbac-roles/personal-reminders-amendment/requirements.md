# Personal Reminders — Authorization Amendment

Status: Approved
Updated: 2026-12-16
Depends on: Approved `02-rbac-roles`; approved core data contract `01-core-data-model/personal-reminders-amendment`.

## Requirements

1. An authenticated active user SHALL read, create, update, complete and delete only rows in `personal_reminders` whose `user_id` equals the authenticated identity.
2. The server SHALL derive `user_id` from the verified session; clients SHALL NOT choose or override the owner ID.
3. PostgreSQL RLS SHALL enforce self-only SELECT, INSERT, UPDATE and DELETE for the authenticated role, with matching `USING` and `WITH CHECK` ownership predicates. RLS remains authoritative for direct data access as well as application server actions.
4. The server action SHALL require an active authenticated session, validate the approved fields, and execute through the caller's authenticated/RLS context. Service-role bypass SHALL NOT be used for reminder read/write operations.
5. No new RBAC capability is added. No administrator, manager, supervisor, party-user, or other-user access is implied by their role. Dashboard visibility or possession of a reminder ID grants no access.
6. Reminder mutation is self-service content only and SHALL NOT invoke or authorize any WIMS workflow mutation.

## Acceptance

- Cross-user SELECT/INSERT/UPDATE/DELETE attempts are denied by RLS.
- A forged `user_id`, stale session, or inactive profile cannot create or access a reminder.
- No new permission catalog or role grant is introduced.

## Sign-off

- Technical Lead: User-reported approval, 2026-12-16.
- Product/Operations Lead: User-reported approval, 2026-12-16.

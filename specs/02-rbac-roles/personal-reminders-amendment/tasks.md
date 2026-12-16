# Personal Reminders — Authorization Tasks

Status: Approved
Updated: 2026-12-16

## Gate and verification

- [x] Add the self-only policies/grants in `0130_personal_reminders.sql` through accepted migration request `dashboard-calendar-personal-reminders-2026-12-16`; no capability seed changes.
- [ ] Independent real-Postgres tests cover self read/create/update/delete, cross-user denial for all four operations, forged ownership, row reassignment, inactive users and direct authenticated API access.
- [ ] Verify server reads and mutations use the caller's authenticated context and do not use service-role bypass.
- [ ] Verify reminder actions cannot call WIMS workflow commands.

## Sign-off

- Technical Lead: User-reported approval, 2026-12-16.
- Product/Operations Lead: User-reported approval, 2026-12-16.

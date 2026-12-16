# Personal Reminders — Core Data Model Tasks

Status: Approved
Updated: 2026-12-16

## Gate

- [x] Submit and accept migration request `dashboard-calendar-personal-reminders-2026-12-16`; assign `database-builder` as the sole migration/schema writer. The user explicitly directed production application of `0130_personal_reminders.sql` on 2026-12-16 before independent database/RLS verification; the verifier remains outstanding.
- [x] Confirm identity lifecycle and set owner FK to `ON DELETE CASCADE`: normal lifecycle deactivates/suspends profiles; Auth deletion is limited to invite rollback before profile creation. No account deletion path is added.

## Verification

- [ ] Database tests cover schema, title bounds, priority checks, date-only due date, owner FK/index, and owner deletion with no expiry job.
- [ ] Confirm no workflow, notification, recurrence, financial or audit-content fields were added.

## Sign-off

- Technical Lead: User-reported approval, 2026-12-16.
- Product/Operations Lead: User-reported approval, 2026-12-16.

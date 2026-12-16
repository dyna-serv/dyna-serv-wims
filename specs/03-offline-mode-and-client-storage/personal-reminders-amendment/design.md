# Personal Reminders — Offline Design Amendment

Status: Approved
Updated: 2026-12-16

## Tier classification

| Operation | Tier | Behavior |
| --- | --- | --- |
| Read reminders | Tier 2 | Online authenticated read only; no offline cache. |
| Create/edit reminder | Tier 2 | Online-only; reject offline; never enqueue. |
| Toggle completion | Tier 2 | Online-only server mutation; never enqueue. |
| Delete reminder | Tier 2 | Online-only server mutation; never enqueue. |
| Calendar date navigation | Presentation-only | May change local visible month/date; no data mutation. Offline data state remains unavailable. |

Personal reminders contain user-entered content and are outside warehouse floor work. They do not use IndexedDB/outbox, service-worker background sync, optimistic offline completion, or reconnect replay. The UI may retain an unsubmitted form draft only in the active page session; it must not claim the change was saved. On network restoration, reload the authoritative self-owned server data and require an explicit user retry for any prior failed mutation.

## Migration and verification

This Tier 2 contract is part of migration request `dashboard-calendar-personal-reminders-2026-12-16` and schema/RLS migration `0130_personal_reminders.sql`. Application integration tests must prove offline rejection/no queue/no replay in addition to the real-Postgres authorization tests owned by Spec 02.

## Sign-off

- Technical Lead: User-reported approval, 2026-12-16.
- Product/Operations Lead: User-reported approval, 2026-12-16.

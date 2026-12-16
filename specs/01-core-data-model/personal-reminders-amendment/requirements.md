# Personal Reminders — Core Data Model Amendment

Status: Approved
Updated: 2026-12-16
Depends on: Approved `01-core-data-model`; approved dashboard calendar/reminders amendment in `27-dashboard-customization/calendar-and-tasks-amendment`.

## Requirements

1. The canonical schema SHALL define a separate `personal_reminders` table for self-owned reminders, not a WIMS workflow record and not a dashboard preference.
2. Each row SHALL contain `id` (UUID primary key), `user_id` (required owner foreign key to `user_profiles.id`), `title` (required, trimmed length 1–160 characters), nullable `due_date` (date only), nullable `priority` (`low`, `normal`, or `high`), `is_complete` (boolean, default false), `created_at` and `updated_at` (server timestamps).
3. The database SHALL constrain title, priority and required fields. No recurrence, notification, assignee, workflow foreign key, financial field or client-supplied ownership field is part of this table.
4. An owner may delete their reminder. Reminders have no automatic expiry and are retained until owner deletion. The owner FK SHALL use `ON DELETE CASCADE` for eventual profile removal, consistent with `user_preferences` and `dashboard_configurations`; normal account lifecycle deactivates/suspends profiles, and no new identity deletion path is created.
5. Reminder content SHALL NOT be copied into audit metadata. The table is outside the permanent-retention classifications for audit, lot-history exports, generated documents and policy acceptances.

## Acceptance

- Required fields and checks reject empty/oversized titles and unknown priority values.
- Due dates store calendar dates without a time component.
- No workflow table or workflow mutation is introduced.
- Owner deletion removes the reminder; there is no time-based cleanup job.

## Sign-off

- Technical Lead: User-reported approval, 2026-12-16.
- Product/Operations Lead: User-reported approval, 2026-12-16.

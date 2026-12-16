# Dashboard Activity Calendar and Personal Reminders — Amendment

Status: Approved
Updated: 2026-12-16
Depends on: Approved `27-dashboard-customization` and `daily-productivity-amendment`; approved amendment contracts under `01-core-data-model/personal-reminders-amendment`, `02-rbac-roles/personal-reminders-amendment`, and `03-offline-mode-and-client-storage/personal-reminders-amendment`. `05-ui-shell-and-navigation` and `16-reporting-and-analytics` remain authoritative for dashboard and activity query behavior. Spec 19 is deferred and is not used.

## 1. Purpose and scope

Add a read-only monthly historical WIMS Activity Calendar and a self-owned Personal Reminders widget to the authenticated office dashboard. Preserve the approved dashboard widgets and floor-first workflows. The calendar reports recorded activity; it is not an appointment calendar, staffing schedule, delivery schedule, or forecast. The personal reminder list is not a WIMS work queue.

The user reported approval of this amendment for both required leads on 2026-12-16. Approval applies to the scope below and the three focused core-data, authorization, and offline amendments linked above.

## 2. Requirements

### R1 — Historical activity calendar

WHEN an authorized office user views a month, THE SYSTEM SHALL summarize historical warehouse activity by business date using only canonical `inventory_transactions.created_at` timestamps and the existing authorized activity query contract, SO THAT users can review when recorded movements occurred. The calendar SHALL label the content as activity, show no future appointments or inferred schedule, and SHALL NOT change a source record when users navigate or select a date.

Calendar activity SHALL be limited to committed inventory transaction records returned by the existing server-side activity/analytics loader. The loader SHALL enforce its existing capability and row scope, use the Asia/Manila business-date boundary already used by the dashboard, and return only non-financial fields needed for the display (date, permitted movement category, and bounded activity count). A selected date MAY open an authorized read-only activity detail route if the owning loader already supports it; otherwise it remains a summary selection.

### R2 — Personal reminder list

WHEN an authenticated user views Personal Reminders, THE SYSTEM SHALL show only reminders owned by that user and provide title, optional date-only due date, optional priority, and a completion toggle, SO THAT a user can track their own reminders alongside but separate from WIMS work.

The server SHALL derive the owner from the authenticated identity. A create, edit, completion toggle, or delete SHALL affect only that user's reminder record and SHALL NOT mutate any receiving, pick-list, inspection, approval, inventory, stock-count, delivery, or other WIMS workflow record. Do not add recurrence, notifications, assignment to another user, shared reminders, workflow links that imply completion, or offline queueing.

Personal reminders SHALL use the separate canonical `personal_reminders` table owned by the personalization feature; they are not stored in `dashboard_configurations`, browser storage, or a WIMS workflow table. Retain each reminder until its owner deletes it; do not add automatic expiry. Reminder rows are outside the permanent retention classes for `audit_log`, `lot_history_export`, `generated_documents`, and policy acceptances. Do not place reminder content in audit metadata.

### R3 — Authorization and isolation

WHEN either widget loads or a reminder mutation is requested, THE SYSTEM SHALL resolve the current authenticated identity and current server-side access, SO THAT saved layouts and client state cannot grant data access. Calendar reads SHALL use the existing activity loader's capability and RLS scope. Reminder reads and writes SHALL use self-only row ownership enforced in the database and server command; no manager/admin cross-user access is implied and no new capability is introduced.

### R4 — Offline behavior and states

WHEN the Activity Calendar is offline or unavailable, THE SYSTEM SHALL show an unavailable state rather than claim current activity. Reminder reads and mutations SHALL be Tier 2 and online-only. A reminder mutation attempted offline SHALL be blocked and SHALL NOT enter the warehouse Tier 1 outbox. Loading, empty, unavailable, forbidden, offline, and failed states remain distinct; no sample rows or fabricated counts are permitted.

### R5 — Reference sections

WHEN a reference section duplicates an approved WIMS widget, THE SYSTEM SHALL reuse the existing widget and source contract. Operations overview/key metrics, stock movement, zone utilization, low-stock alerts, and recent activity reuse their approved dashboard equivalents. The To-do concept maps to Personal Reminders under R2, separate from My Work Queue. The monthly calendar maps only to the historical activity calendar under R1.

“Stock by category,” “Hourly throughput,” and generic “Order pipeline” are excluded until an owning spec defines the canonical source, metric, permission/scope, and loader contract. Do not invent an `orders` entity or relabel WRRs/pick lists as orders.

### R6 — Interaction and accessibility

WHEN users navigate the calendar or reminders, THE SYSTEM SHALL support keyboard and pointer operation, visible focus, screen-reader names, responsive reflow, existing office touch-target minimums, and non-color status cues. Calendar dates and list rows SHALL have stable, readable hierarchy and clear loading, empty, error, and unavailable states. These widgets SHALL not alter the floor presentation, active scan loops, or portal.

## 3. Acceptance criteria

1. Calendar counts derive only from authorized `inventory_transactions` records using `created_at`; no `created_at` from unrelated tables is treated as an event date.
2. Calendar days use the Asia/Manila business-date boundary, show historical activity only, and expose no future scheduled events.
3. Calendar query scope, capability, bounds, and permitted display fields match the approved activity loader; no financial fields are returned.
4. Reminder records persist across refresh and authorized devices, but one user's account cannot read, change, complete, or delete another user's reminders.
5. Reminder fields are limited to title, optional due date, optional priority, completion state, and system metadata; recurrence, notifications and shared assignment are absent.
6. Completion toggles only the personal reminder row; no workflow action, WIMS ledger, or inventory balance changes.
7. Owner deletion removes the reminder; there is no automatic expiry and no reminder content copied into audit metadata.
8. Offline mutations are blocked and never queued. No mock values or fabricated success/empty states appear.
9. Keyboard, assistive technology, responsive layout and floor/portal non-regression are verified.

## 4. Out of scope

- Appointments, scheduled arrivals, staffing shifts, dispatch/delivery calendars, forecast activity, and Spec 19 behavior.
- Recurring reminders, reminders/notifications sent outside the dashboard, reminders assigned to others, or integrations with calendar providers.
- Personal task completion that mutates WIMS work; workflow approvals/actions from these widgets.
- Stock-by-category, hourly-throughput, and generic order-pipeline widgets until their owning source contracts exist.
- Financial metrics on `/`, new permission capabilities, mock/sample data, browser-only persistence, and any floor editor.

## 5. Implementation dependencies and migration gate

The following focused amendment docs are part of this approval bundle and establish the separate personal reminder record, self-only access, and Tier 2 classification:

- `01-core-data-model/personal-reminders-amendment/` defines the canonical table and lifecycle.
- `02-rbac-roles/personal-reminders-amendment/` defines owner-only RLS and commands without new capabilities.
- `03-offline-mode-and-client-storage/personal-reminders-amendment/` defines online-only behavior and no queueing.

Before changing schema, submit cross-track migration request `dashboard-calendar-personal-reminders-2026-12-16`; the next migration number reserved for planning is `0130_personal_reminders.sql` after current migration `0129`. The migration must not be applied until the named request is coordinated, file ownership is assigned, and the independent database/RLS verifier approves it. These approvals do not authorize application implementation or migration application before that gate.

## Sign-off

- Technical Lead: User-reported approval, 2026-12-16.
- Product/Operations Lead: User-reported approval, 2026-12-16.

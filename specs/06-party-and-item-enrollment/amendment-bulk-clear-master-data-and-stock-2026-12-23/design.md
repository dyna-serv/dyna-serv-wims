# Design amendment — bulk clear Data Management records and current stock

Status: Approved

## Dependencies

Depends on Approved `06-party-and-item-enrollment`, `01-core-data-model`,
`02-rbac-roles`, and `00-steering/ui-ux-design-plan.md`,
`error-message-writing-guide.md`, and `revision-log.md`. Master tables are
`parties`, `items`, and `locations`. Current stock is `lot_location_balances`;
history and traceability remain in `lots`, `inventory_transactions`, pallet
records, commitments, counts, and permanent `audit_log`.

## Transaction contract

The section clear command enumerates the entire table set in deterministic ID
order, locks every target, discovers all public foreign-key references, and
checks audit references before writing. Any blocker aborts the transaction
before the first delete. If clear, the command records the actor, target type,
stable IDs, reason, and before snapshot in the same RLS transaction, then
deletes the complete set with restrictive foreign keys as the final guard.
No cascade is allowed. Permissions are `parties.manage`, `items.manage`, and
`locations.manage` for master sections.

The current-stock command requires `inventory.manage`. It locks all balance
rows and checks all foreign-key children, positive/committed quantities,
active pick commitments, count-line references, and live pallet quantity
allocations. Any blocker aborts the whole command. If clear, it writes one
per-balance critical audit event with the deleted balance snapshot and reason,
then deletes only `lot_location_balances`. It does not alter `lots`,
`inventory_transactions`, pallet IDs/contents, or prior audit entries. A
database FK failure or stale balance aborts the complete transaction.

## UI

Each Data Management tab exposes one section-level **Clear all** action above
the complete list. It is not tied to the current page or search. A centered
confirmation dialog names the exact record set, requires a reason and typed
confirmation, states that all-or-nothing means any linked record blocks the
entire operation, and provides Cancel and Clear all. The stock action appears
on Locations and names current stock balances explicitly. A server-blocked
operation leaves all data intact and shows blocked record names/categories.
Success is reported only after the server confirms the complete transaction.

Reviewed Apple HIG Alerts, Feedback, Modality, Layout, Typography, and
Accessibility. Apply relevant web patterns for consequential confirmation,
specific actions, clear result feedback, readable content, keyboard/touch
operation, and responsive dialogs. Do not claim Apple-platform conformance.
Local `/ui-ux-pro-max` guidance is required for final UI review.

## Approval

Product Owner: User, explicit request for all-or-nothing section-level clears
and direct deletion of current stock records, 2026-12-23.
Technical/design approver: System after review of RLS transaction, foreign-key,
reservation, pallet-tracking, and permanent-audit safeguards, 2026-12-23.

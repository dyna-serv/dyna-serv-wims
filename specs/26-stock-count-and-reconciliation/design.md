# Stock Count & Reconciliation — Design

Status: Approved
Updated: 2026-10-27

## 1. Ownership

Stock Count & Reconciliation is initiated from Master Inventory/Stock View. It uses the canonical `lot_location_balances` read model and posts through the existing inventory transaction contract. It does not reuse Data Migration or Receiving tables.

Inspection remains responsible for quality/aging/damage dispositions. A count variance is a quantity-control issue; if the counter finds damage, the line may be routed to the existing Inspection workflow before reconciliation is posted.

## 2. Persistence model

Add feature-owned staging/audit tables:

- `cycle_count_sessions`: count number, scope, status, snapshot timestamp, actors, version, and final reason.
- `cycle_count_lines`: session, item, lot, location, system quantity snapshot, counted quantity, variance, current balance version, and line status.
- `cycle_count_events`: append-only count/recount/scan/exception evidence with actor, raw value, quantity, and timestamp.

These are not a second stock ledger. Only approved posting updates `lot_location_balances` and inserts `inventory_transactions` with `movement_type = 'inventory_reconciliation'`.

## 3. Server commands

1. `createCycleCount` snapshots selected canonical stock rows.
2. `recordCycleCount` records a counted base-unit quantity or accepted scan evidence.
3. `submitCycleCount` validates that every required line is counted and freezes the session.
4. `requestCycleCountRecount` reopens only the affected lines with an audit event.
5. `approveCycleCount` requires supervisor approval and rejects self-approval.
6. `postCycleCount` re-reads and locks each balance, verifies the version and committed quantity, applies the variance atomically, and inserts one idempotent reconciliation transaction per non-zero line.
7. `rejectCycleCount` returns the session for correction without changing inventory.

All mutations use the authenticated RLS transaction wrapper, capability checks, optimistic versions, and an idempotency key.

## 4. UI

The Stock Count tab contains:

- current count sessions and statuses;
- a `Start Count` action with searchable location scope;
- system quantity, physical quantity input/scan, variance, committed quantity, and exception state;
- recount and explanation controls;
- supervisor review with before/after preview;
- a final `Post Reconciliation` action that is disabled until all validations pass.

The page must never show an editable system quantity field. It is a snapshot supplied by the server.

## 5. Authorization

The feature requires explicit RBAC capabilities `cycle_count.view`, `cycle_count.create`, `cycle_count.count`, `cycle_count.review`, and `cycle_count.post`. Warehouse Staff receive view/create/count; Supervisor receives view/review/post; Administrator receives oversight/recovery; Party User receives none. The RBAC catalog and RLS policies must be added in the same approved feature migration.

## 6. Verification

Unit tests cover variance math, zero counts, duplicate scans, committed quantities, and stale versions. Real-Postgres tests cover RLS, role boundaries, self-approval, concurrent posting, rollback, idempotency, and canonical balance/transaction results. Browser tests cover mobile counting, desktop review, recount, rejection, and post confirmation.

## Sign-off

- Technical Lead: User / System, 2026-10-27
- Product/Operations Lead: User / System, 2026-10-27

## Approved design amendment — pallet-specific stock count (2026-12-21)

The `cycle_count_lines` staging model SHALL add the exact source
`pallet_content_id` and `source_pallet_id`, while preserving the existing
`lot_location_balance_id` and its snapshot/version. The line also binds the
physical `location_id` and snapshots the pallet-content and pallet-location
allocation quantities and freshness. Session creation expands the selected
location scope to one count line per pallet content and location; it SHALL NOT
collapse multiple Pallet IDs into an item/lot/location total.

Posting SHALL acquire locks in a consistent order for the session, count line,
pallet content, pallet-location allocation, lot-location balance, and affected
reservations. It validates all stored identities and versions, cartons × SPQ,
and available quantity after committed stock. On an approved variance, one
transaction updates the exact pallet content and location allocation, the
matching balance, the immutable inventory reconciliation transaction, the
count event, and audit history. A rollback leaves all records and quantities
unchanged. The standard balance snapshot remains a reconciliation check; it is
not a substitute for exact-pallet evidence.

The mobile count list identifies each row by Pallet ID and location, then item
and lot. It uses manual/keyboard entry and scanner text-input fallback, gives
each input an accessible name, and shows explicit stale, blocked, saved, and
posted feedback. Raw internal carton IDs and carton QR identifiers are never
shown. Apple HIG Accessibility and Feedback guidance is applied as accessible
responsive web patterns; no native Apple-platform conformance is claimed.

Approval: Product Owner User; second approver System standing approval
convention, 2026-12-21.

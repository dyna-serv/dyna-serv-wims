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
- `cycle_count_pallet_lines`: one snapshot/count row per Pallet ID × pallet content × storage allocation and a distinct loose-stock row per item/lot/location when canonical stock is not assigned to a Pallet ID. Persist expected carton/base-unit quantities, counted carton/base-unit quantities, SPQ snapshot, source allocation and Pallet ID, balance version, status, and current counter. Recount evidence remains append-only in `cycle_count_events`.
- `cycle_count_events`: append-only count/recount/scan/exception evidence with actor, raw value, quantity, and timestamp.

These are not a second stock ledger. Only approved posting updates `lot_location_balances` and inserts `inventory_transactions` with `movement_type = 'inventory_reconciliation'`.

## 3. Server commands

1. `createCycleCount` snapshots selected canonical stock rows and enumerates every active pallet allocation at each selected location. It calculates loose quantity as canonical balance less active pallet-allocated quantity and adds a loose-stock line only when that quantity is positive. Snapshot validation blocks negative loose stock or pallet totals greater than the canonical balance.
2. `recordCycleCount` records a pallet carton count for pallet lines or cartons plus loose pieces for loose stock. The system converts quantities using the immutable SPQ snapshot. Floor staff see expected, actual, and variance values during counting.
3. `submitCycleCount` validates that every required line is counted and freezes the session.
4. `requestCycleCountRecount` reopens only the affected lines with an audit event.
5. `approveCycleCount` requires supervisor approval and rejects self-approval.
6. `postCycleCount` locks the session, every affected pallet allocation, and aggregate balance in stable ID order; validates balance and pallet snapshots and committed quantity; then applies each pallet line variance to its pallet trace and the net pallet-plus-loose variance to the aggregate balance atomically. It inserts immutable reconciliation records keyed per count line and finalizes the session exactly once. A same-item/lot net-zero pallet variance still writes pallet-level adjustment history but does not change aggregate quantity.
7. `rejectCycleCount` returns the session for correction without changing inventory.

All mutations use the authenticated RLS transaction wrapper, capability checks, optimistic versions, and an idempotency key.

## 4. UI

The Stock Count tab contains:

- current count sessions and statuses;
- a `Start Count` action with searchable location scope;
- a floor-first sequence of Pallet ID → item/lot allocation → carton count, with a separate loose-stock row where applicable;
- expected quantity, physical quantity input/scan, variance, committed quantity, and exception state during count and review;
- recount and explanation controls;
- supervisor review with before/after preview;
- a final `Post Reconciliation` action that is disabled until all validations pass.

The page must never show an editable system quantity field. It is a snapshot supplied by the server.

## 5. Authorization

The feature requires explicit RBAC capabilities `cycle_count.view`, `cycle_count.create`, `cycle_count.count`, `cycle_count.review`, and `cycle_count.post`. Warehouse Staff receive view/create/count; Supervisor receives view/review/post; Administrator receives oversight/recovery; Party User receives none. The RBAC catalog and RLS policies must be added in the same approved feature migration.

## 6. Verification

Unit tests cover variance math, zero counts, duplicate scans, committed quantities, and stale versions. Real-Postgres tests cover RLS, role boundaries, self-approval, concurrent posting, rollback, idempotency, and canonical balance/transaction results. Browser tests cover mobile counting, desktop review, recount, rejection, and post confirmation.

Pallet-count verification additionally covers multi-pallet same-item/lot at one location, split locations, loose stock, SPQ conversion, a zero-content pallet, unmatched Pallet IDs, same-location transfers after snapshot, opposite per-pallet variances that net to zero, concurrent pallet movement, and rollback if either trace or aggregate update fails.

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

## Approved design amendment — pallet-first floor count (2026-12-27)

The Stock Count landing page uses a compact header, location search and zone /
count-state controls, then a responsive table of stocked locations. Its rows
show the canonical location label, zone, active pallet count, recorded
remaining cartons, most recent session date, and the available Start Count or
View Session action. Count session history follows this list in the existing
shared table interaction pattern and exposes detail rows for pallet/item/lot
inspection.

The floor surface is organized as Identify Pallet, Count Physical Stock,
Review Count, and Submit for Review. Manual Pallet ID input is primary, with
the existing camera QR scanner available below it. A submitted scan resolves
only to an existing pallet allocation in the session location. A scan from a
different location produces a clear mismatch state; repeated scans in one
session are idempotently ignored. The existing session snapshot remains the
source of expected quantities, with manual selection available if camera
scanning is unavailable. No QR format, pallet ID, allocation, or stock record
is created or rewritten by scanning.

Floor count cards group all snapshotted item/lot lines by pallet. Each line
shows expected cartons/units, editable actual cartons and (for loose stock)
pieces, and variance. The UI uses existing `cycle_count_lines` snapshots and
server `recordCycleCount` validation; it does not create a second inventory
model. Mobile layouts stack line details and retain wide table access through
responsive cards. Session review shows coverage and mismatch/variance totals;
submission freezes entered counts and leaves existing Supervisor approval,
recount, and atomic posting commands in force.

The user’s 2026-12-27 explicit direction supersedes the 2026-12-21 floor-entry
visibility rule: expected values are visible during physical counting. The
approval boundary remains unchanged: counters cannot post, and inventory is
not adjusted until the approved reconciliation posts.

Reviewed UI guidance: Apple Human Interface Guidelines topics Accessibility,
Layout, Inputs, and Feedback (reviewed 2026-12-27); `/ui-ux-pro-max` local UX
guidance on mobile table overflow and card layouts (reviewed 2026-12-27).
Applied as accessible responsive web patterns; no Apple-platform conformance
is claimed.

Approval: Product Owner User (explicit implementation plan, 2026-12-27);
second approver System standing approval convention.

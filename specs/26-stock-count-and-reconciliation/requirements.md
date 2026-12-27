# Stock Count & Reconciliation — Requirements

Status: Approved
Updated: 2026-10-27

## 1. Purpose

Stock Count & Reconciliation verifies physical warehouse stock against the system's current inventory and records approved variances. It covers cycle counts, scheduled stocktakes, recounts, shortages, surpluses, unmatched stock, and count adjustments.

It is not inbound Receiving and not Data Migration. Receiving handles arriving WRR/CIPL shipments. Data Migration handles opening/legacy stock imports.

## 2. Workflow

`create count → snapshot system stock → count/scan physical stock → review variance → recount or explain → supervisor approval → post reconciliation → audit/history`

1. A count session is scoped to one or more active locations and captures a system snapshot before counting starts.
2. Count lines are based on canonical `lot_location_balances`, item, lot, location, and committed quantity data.
3. A counter enters or scans the physical quantity. The system calculates `variance = physical_qty - system_qty`.
4. Zero is a valid physical count and must not be confused with an uncounted line.
5. Unmatched physical stock may be recorded as an exception, but it cannot be posted without item, lot, location, owner, and Inventory Model resolution.
6. A recount may replace an unsubmitted count while retaining the prior value and actor history.
7. A supervisor reviews every non-zero variance and approves or rejects the session. The counter cannot approve their own session.
8. Posting updates the canonical location balance and writes an immutable `inventory_reconciliation` transaction. Direct quantity edits are prohibited.

## 3. UI and placement

1. The feature is a `Stock Count` tab inside Master Inventory, alongside Stock View, Pick Lists, and Inspection.
2. The page is office-and-floor responsive: supervisors can create/review sessions on desktop; warehouse staff can count with large mobile controls.
3. Locations are selected manually/searchably. A destination/location QR is not required.
4. The page must not contain migration upload controls, WRR/CIPL fields, inbound receiving controls, or duplicate stock-owner selectors.

## 4. Quantity and adjustment rules

1. System quantity is the available quantity at the snapshot location/lot; committed quantity remains protected.
2. A negative variance cannot reduce a balance below its committed quantity.
3. A positive variance requires an existing resolved item/lot/location context and an explanation.
4. Count quantities are integer base units and must be compatible with the enrolled UOM/SPQ policy; partial cartons may be counted only when the item packaging policy allows piece-level counts.
5. Posting is idempotent. A retry cannot create a second adjustment.
6. The count snapshot is not a new inventory ledger and does not change stock until approved posting.

## 5. Roles and edge cases

1. Warehouse Staff may view assigned count work and record counts.
2. Supervisors may review, request recount, approve, reject, and post; self-approval is prohibited.
3. Administrators have oversight and controlled recovery access.
4. Party Users cannot perform warehouse counts.
5. Location becomes inactive after snapshot: posting blocks and requires reassignment/recount.
6. Stock moves after snapshot: posting rechecks the current balance/version and blocks stale lines for recount.
7. Physical quantity is less than committed quantity: posting blocks and requires reservation/dispatch resolution.
8. Duplicate scan: idempotently ignored and shown to the counter.
9. Unmatched scan: held as an exception; never auto-created as stock.
10. Damaged/quarantined stock: remains in the appropriate status/location and is not silently made available.
11. Session abandoned: remains resumable or may be cancelled with an audit reason; no stock mutation occurs.

## 6. Acceptance criteria

- A count compares a server snapshot with a physical count and clearly displays the variance.
- Zero counts, shortages, surpluses, recounts, stale snapshots, and committed reservations have visible resolutions.
- Only approved posting changes canonical inventory.
- Every adjustment records the session, reason, actor, before/after quantity, and immutable transaction.
- Stock View, FIFO/FEFO, Pick Lists, reports, and history read the resulting canonical balance.
- Migration and Receiving remain separate and are not duplicated.

## Approved amendment — pallet-specific stock count (2026-12-21)

1. Every physical count line SHALL identify exactly one `pallet_contents.id`,
   its parent Pallet ID, item, lot, and storage location. A balance-level line
   aggregated across pallets is not physical count evidence.
2. The server snapshot SHALL retain the exact pallet content and pallet-location
   allocation quantities, their current update/version values, and the matching
   lot-location balance/version. Unidentified or unlinked stock stays blocked.
3. Posting SHALL lock and reconcile the counted pallet content, pallet-location
   allocation, and lot-location balance together. It SHALL preserve carton/SPQ
   rules, committed reservations, conservation, and immutable audit history.
   Any stale source, missing pallet/content, moved location, or reservation
   conflict requires a recount and cannot be repaired by changing a balance
   alone.
4. The count record and UI SHALL show Pallet ID, location, item/lot, cartons,
   base-unit quantities, system snapshot, physical count, and variance. Raw
   internal carton IDs remain hidden; no carton QR identity is introduced.

Approval: Product Owner User; second approver System standing approval
convention, 2026-12-21.

## Approved amendment — pallet-first floor count and compact history (2026-12-27)

1. The Stock Count landing surface SHALL use a compact `Physical Stock Count`
   heading, location search, zone/count-state filters, and a responsive location
   table with location, zone, active pallet count, recorded cartons, latest
   count date, and Start Count / View Session action. Existing session history
   remains below the location list in a compact searchable/paginated table.
2. A floor session SHALL identify pallets by the existing Pallet ID/QR value.
   Staff can enter or scan a Pallet ID, or select a snapshotted pallet manually.
   The server resolves the pallet against the selected location, reports
   location mismatches, and prevents a pallet from being counted twice in one
   session. QR identity and pallet records are unchanged.
3. Floor count lines SHALL show the expected snapshot beside physical count
   and variance while counting. Expected quantities are current available
   recorded stock at the selected location, not original receiving quantity.
   Count each pallet item/lot independently. Pallet cartons convert through
   snapshotted SPQ; loose stock remains a separate count of cartons and loose
   pieces/base units. Invalid or negative quantities are rejected.
4. Count review SHALL show expected/actual totals, pallet coverage, missing,
   unidentified, or wrong-location pallets, and item/lot variances. Staff may
   return to count entry without losing saved values. Submission records the
   counter and timestamp and freezes the snapshot; it never posts inventory.
5. Supervisor approval/rejection/recount and atomic, idempotent reconciliation
   rules remain unchanged. Reconciliation revalidates current balances,
   reservations, pallet contents, allocations, and versions before posting.
6. History SHALL show session reference, location, count date, counter, pallet
   count, variance, review state, and action, with expandable pallet/item/lot
   details. Existing Receiving, inventory, Pick List, and Dispatch contracts
   are preserved.

Approval: Product Owner User (explicit implementation plan, 2026-12-27);
second approver System standing approval convention.

## Sign-off

- Technical Lead: User / System, 2026-10-27
- Product/Operations Lead: User / System, 2026-10-27

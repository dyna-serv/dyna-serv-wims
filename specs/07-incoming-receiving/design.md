# Incoming Receiving — Design

Status: Approved
Historical incoming import design is amended by [amendment-historical-import.md](amendment-historical-import.md); original design remains otherwise unchanged.
Updated: 2026-12-17

## Dependencies and authoritative records

Specs 01, 02, 06, 11, 18, 23, and 24. WRR lines own expected item quantities. `receiving_pallet_drafts` and `receiving_pallet_draft_contents` own mutable receiving work. `pallets` and `pallet_contents` own the committed physical pallet and manifest. `lots` and `lot_location_balances` own item-scoped stock and authoritative quantities. `inventory_transactions`, `pallet_events`, and audit records are immutable history.

## Workflow and command boundary

1. Review/create WRR expected item lines and source evidence. CIPL import is local draft fill followed by explicit operator review.
2. At arrival, record actual item/lot quantities and exceptions independently from expected values.
3. Build staged manifests from the physical pallet arrangement. A row resolves to exact WRR line, item, item-scoped lot, carton count, base quantity, and SPQ snapshot. Permit one-to-many WRR-line/pallet mapping and mixed pallets.
4. Split before commit when contents need separate destinations. Each child is a real physical handling unit with unique server-issued Pallet ID and parent lineage. Verify row-by-row conservation.
5. Select eligible destination(s), display live capacity and occupancy, and revalidate under lock during commit.
6. Issue the ID-only pallet label; staff print/apply, scan Pallet ID and destination, review the live manifest, and confirm physical presence.
7. A single idempotent server transaction creates/links stock lot segments, inserts pallet and manifest rows, updates authoritative lot/location balances, creates inventory transactions and pallet events, and commits the draft. Every guard is repeated inside the transaction.

## Data and validation rules

- Lot text never substitutes for `lot_id`; item/owner context is visible with every lot choice.
- Carton count is derived/validated against the frozen SPQ and base-unit quantity. No physical identity is assigned per carton.
- Missing, damage, inspection, rejection, and authorized overage are separate quantity dispositions. Only accepted Storage quantities become available.
- Internal unit accounting records may be retained for ledger compatibility, but are not physical labels, QR payloads, scan inputs, or allocation authority.
- Every active pallet has one location. `pallet_contents` totals must reconcile with represented location balances; parent and child totals cannot be simultaneously active.
- Capacity, pallet version, WRR remaining quantity, authorization, and idempotency are checked at server command time.

## Failure and retry behavior

Invalid scans and changed capacity leave the staged draft intact and offer refresh/rescan/location selection. Unresolved quantity discrepancies remain visible and block completion. A timeout reuses the same idempotency key and returns the original result. A failed print does not lose or replace the issued Pallet ID. No optimistic success state is shown for stock placement.

## Screen responsibilities

- WRR detail: expected lines, source documents, import review, expected/actual/remaining totals, discrepancy routing.
- Pallet builder: item/lot autosuggest, carton and base-unit quantity, SPQ conversion, manifest visualization, remaining WRR allocation.
- Location/split: eligible location autosuggest with live availability, capacity, before/after split manifests, conservation summary.
- Label and confirmation: 2×2 ID-only Pallet QR; print state; source/destination scan; manifest attestation; explicit commit state.
- Master Inventory: item/lot/location stock view with pallet links and a separate searchable Pallets register/detail.

## Security and audit

Server actions use session-derived authorization and caller-authenticated RLS. No client-supplied ID, quantity, destination, or version is authoritative. Append events include actor, timestamp, source/document reference, item/lot quantities, location, operation, and resolution reason. Audit/history records are retained under the permanent tiered-retention policy.


## Spec 14 pending-work notification contract (2026-12-18)

When `createWrr` commits a new record in `staged_pending_arrival`, it emits a `receiving_pending` attention event to users with the current global `receiving.confirm` capability. WRR creator is not treated as receiver; the event body is generic and links to the Receiving queue. Spec 14 delivery is advisory and never starts or confirms receiving.

Approval: Product Owner User and standing second approver, 2026-12-18, under the approved Spec 14 per-user-work-routing amendment.

# Amendment — Mixed Pallet Contents and Pallet-Level Receipt Commit

Status: **Approved 2026-12-13 — Product Owner and second approval conveyed collectively by User. Implementation authorized subject to dependent schema/RLS and verification tasks.**
Affects: `23-carton-level-traceability`, `07-incoming-receiving`, `01-core-data-model`, `06-party-and-item-enrollment`, and `18-barcode-integration`.
Supersedes where conflicting: `amendment-pallet-label-format.md` R-PL-3's single-item/single-lot pallet rule and `07`'s whole-line placement commit. All other pallet identity, one-pallet-per-position, scan, and retained carton identity decisions remain in force.

## Contract

1. A pallet is one physical handling unit with exactly one destination/location at a time. It may contain multiple enrolled items and multiple item-scoped lots. A content row identifies the WRR line, `lot_id`, carton quantity, and validated base-unit quantity. A WRR item/lot may be distributed among multiple pallets.
2. The persisted model separates pallet identity from content using a pallet-to-content relationship. Repeated lot-number text does not merge lots: each content row resolves to the correct `lot_id` for its item and WRR line.
3. At receiving, contents are allocated from remaining WRR/CIPL item-and-lot expectations to each actual pallet. No item/lot/pallet relationship is guessed. Supplied packing data may be shown as optional, unverified guidance; it does not replace floor confirmation.
4. On saving a pallet's content allocation, the server issues one unique Pallet ID. Its QR machine payload is only that ID. The readable label lists all item/lot/owner/carton-count rows. Staff print and apply the label before scanning the Pallet ID with a valid destination.
5. The receipt/placement transaction is pallet-scoped, atomic, and idempotent. It validates every content row, destination, expected remaining quantity, and explicit discrepancy resolution; commits the pallet and all content together; updates every represented WRR line's received totals; and does not make stock available before placement is committed. Duplicate scans are rejected.
6. Every item/lot row on a pallet inherits the pallet destination. A differing destination requires a recorded split/breakout before placement. Child pallets or loose cartons receive separately tracked identities and positions; counts conserve the parent quantity. Per-carton physical labels are limited to breakout or an independently approved exception.
7. WRR reconciliation is computed across all committed pallet-content rows. Shortage/overage is explicit. Confirmation requires each expected item/lot to be reconciled or its discrepancy to have an explicit recorded resolution.
8. Database authorization/RLS, item-Organization ownership, item/lot consistency, pallet-content quantity constraints, shared Storage-position capacity limits (per the approved 2026-12-18 amendment), immutable scan/commit history, and authorization for splits are enforced at the database and server-command boundaries.

## Verification

Require tests for mixed item/lot pallets, one expected line split over multiple pallets, server-generated unique IDs and ID-only QR payload, duplicate scans, invalid destinations, mixed-destination rejection until split, quantity conservation, expected-total reconciliation, transaction rollback, and idempotent retry. Verify RLS and constraints against real PostgreSQL before checking off schema tasks.

## Approval gate

- [x] Product Owner approval — User, 2026-12-13 (“we approve”).
- [x] Second approval — conveyed collectively by User, 2026-12-13 (“we approve”).
- [x] Reconcile `23` requirements/design/tasks and dependent `01`/`07`/`06` contracts; implementation items remain unchecked until verified.
- [x] Owning feature tasks are Approved with both approvals recorded above.

# Amendment — Organization-Owned Pre-Alerts and Mixed-Pallet Receiving

**Current identity and placement follow the 2026-12-17 pallet-only receiving contract in `requirements.md`.** Preserve mixed item/lot pallet contents and atomic location allocations; use the Pallet ID placement flow.

Status: **Approved 2026-12-13 — Product Owner and second approval conveyed collectively by User. Implementation authorized subject to the dependent schema/RLS and verification tasks below.**
Owner: Product Owner (business decisions), implementation lead (design and delivery)
Affects: `07-incoming-receiving`, `23-carton-level-traceability`, `06-party-and-item-enrollment`, `01-core-data-model`, `18-barcode-integration`, and the receiving/CIPL runtime.
Supersedes where conflicting: `07`'s single-line placement commit assumptions and `23`'s one-item/one-lot-per-pallet assumption. Other approved pallet identity, location, split, audit, and retention decisions remain in force unless amended here.

## 1. Pre-alert and enrolled item contract

1. A WRR/CIPL pre-alert records expected totals by the enrolled item identity and lot identity. It retains parsed lot number and source carton/package quantity through review and WRR creation. When SPQ is known, carton/package quantity may be reconciled to base units; unresolved or inconsistent conversion requires review and is never silently guessed.
2. Optional pallet packing details from a source document may be retained as unverified import metadata. A CIPL does not establish which contents are on each physical pallet unless that packing detail was explicitly supplied.
3. The selected source Organization is established before item selection. Selectable and imported lines must resolve to an active item explicitly enrolled to that Organization. An item assigned to another Organization or with no Organization assignment is ineligible. Server actions repeat this check for every line. Legacy unassigned items require Master Data enrollment before WRR staging/receipt.
4. Remove the non-Trading ` (Supplier)` label suffix. Preserve model-specific item-code semantics, including the DSGC item number for Trading. Remove the “Use … as CIPL code” fallback; a typed value cannot become an item code, enroll an item, or change the WRR shipment CIPL reference. Provide an explicit “Enroll item in Master Data” recovery path scoped to the chosen Organization. An unresolved line cannot be received.
5. WRR line creation does not preview carton QR labels. It retains expected quantity and SPQ validation. Pallet labels are created only in the receiving pallet workflow.

## 2. Physical pallet receiving

1. The operator records each actual physical pallet at the dock. A pallet may contain multiple rows, each referring to an existing WRR item and its item-scoped lot identity, with a carton quantity. One WRR item/lot expectation may be allocated across multiple pallets.
2. The receiving view shows remaining expected carton quantity by WRR item and lot. The operator allocates known pre-alert contents to the physical pallet. The system never infers pallet contents from aggregate CIPL totals. Unknown contents or actual variances require explicit discrepancy handling.
3. A pallet and all its contents have one destination and one location. Contents cannot be independently placed. Different destinations require a recorded breakout/split first, with child pallet or loose-carton identities and separate locations.
4. Saving pallet contents issues exactly one unique Pallet ID server-side for that physical pallet. The QR payload contains only the Pallet ID. Readable label text shows item, lot, owner, and carton counts for every content row. The label is printed/applied before the pallet is scanned with its destination.
5. Scanning is per physical pallet. Duplicate scans and invalid destinations are rejected. The pallet contents and placement are committed atomically and idempotently. Inventory is not available before placement commit. One pallet commit updates received totals for all represented WRR lines.
6. Reconcile every item/lot total against the pre-alert. Surface shortages and overages; the WRR becomes confirmed when all expected lines are reconciled or every discrepancy has an explicitly recorded resolution.
7. Carton-level identity remains in the database. Ordinary receiving does not issue physical carton labels. Carton labels are printed only for a recorded breakout or another approved exception.

## 3. Data model and transaction contract

- A pallet is a physical handling unit independent of its contents. A pallet-content relation supports many item/lot rows per pallet and many pallets per WRR item/lot row.
- Lot identity is the item-scoped lot record (`lot_id`); the lot-number string is not globally unique.
- Pallet content rows preserve WRR line, lot, carton quantity, and corresponding base-unit quantity where conversion is valid. No inventory balance, available stock, or receipt ledger entry is published before pallet placement commit.
- The pallet placement command validates WRR ownership, active enrolled item ownership, item/lot consistency, remaining expected quantities, discrepancy authorization, location validity/capacity, one-position-per-pallet, unique Pallet ID, and idempotency key in one transaction. It creates/links lots and carton identity rows as needed and posts all represented WRR totals atomically.
- Split/breakout records are required before any child contents can use another destination. Parent/child quantity conservation is enforced. Existing immutable audit and retention contracts apply.

## 4. Focused verification required before tasks can be checked off

Tests must cover organization ownership (including unassigned legacy items) on UI, direct server writes, and imported CIPL lines; preservation of CIPL item/lot/carton quantities; unresolved item enrollment; mixed pallet rows; one WRR line split across pallets; unique system Pallet ID issuance; QR payload contents; duplicate scan rejection; invalid and conflicting destinations; recorded split/location rules; short/over reconciliation; atomic rollback; and idempotent pallet placement. Add real-Postgres RLS/transaction checks and focused receiving UI/browser verification where required by the owning specs.

## 5. Approval gate

- [x] Product Owner approval — User, 2026-12-13 (“we approve”).
- [x] Second approval — conveyed collectively by User, 2026-12-13 (“we approve”).
- [x] Reconcile `07` requirements/design/tasks and `23` requirements/design/tasks with this amendment; implementation items remain unchecked until verified.
- [x] Owning feature tasks are Approved with both approvals recorded above.

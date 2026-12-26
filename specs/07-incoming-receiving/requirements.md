# Incoming Receiving — Requirements

Status: Approved
Historical incoming import requirements are amended by [amendment-historical-import.md](amendment-historical-import.md); original requirements remain otherwise unchanged.
Updated: 2026-12-17

## Approval and dependencies

- Product/Operations Lead: User, 2026-12-17, approving the Pallet-Only Workflow and edge-case table.
- Technical Lead: User / System standing approval convention, 2026-12-17.
- Depends on Specs 01, 02, 06, 11, 18, 23, and 24.

## Functional requirements

### R1. Expected shipment and CIPL review

1. WRR is the expected shipment record, organized by item/WRR line and expected base-unit quantity. It contains source Organization, item/customer codes, lot reference when known, UOM/SPQ snapshot, regulatory/commercial references, and CIPL evidence.
2. CIPL import populates a reviewable draft only. Unknown/ambiguous item mapping, invalid UOM/SPQ, unresolved lot, and quantity discrepancies remain explicit; no silent row dropping or stock mutation.
3. WRR creation generates no pallet identity and no available inventory. Source Organization, Inventory Model, actor scope, and active item mappings are checked server-side.
4. After successful WRR creation, the user SHALL land on the WRRs work-queue tab and see a confirmation summary identifying the created WRR and its shipment context. The new WRR SHALL remain available in the normal queue for review and receiving.
5. Supplier advance-notice intake remains owned by Spec 22. Its `WAN:<uuid>` identifier is not a warehouse stock identity.

### R2. Actual receiving and pallet manifests

1. Staff compare actual arrival to WRR by item code and item-scoped lot. Expected and actual totals remain separately visible.
2. Build one draft per actual physical pallet. Each content row identifies exact WRR line, internal item, item-scoped `lot_id`, carton count, base-unit quantity, and frozen SPQ. A pallet may mix items/lots; one WRR line may span pallets.
3. There are no physical carton identities or labels. Quantities are count-attested against item/lot manifest rows.
4. Unknown or ambiguous items/lots block that row for authorized mapping or explicit discrepancy resolution. Do not infer identity from description or repeated lot text.
5. Short, over, damaged, rejected, and inspection quantities remain distinct from accepted-to-store quantities. Overages require authorization; missing quantities create an OS&D discrepancy and no stock.
6. Every edit to a staged pallet recalculates WRR remaining and pallet totals. Staged contents are editable; posted pallets are changed only by authorized commands.

### R3. Location and split

1. Each final pallet has one or more eligible Storage destinations. Searchable suggestions show active status, location type, and current remaining CBM.
2. Receiving capacity is based on combined allocated CBM, not a one-pallet-per-location rule or the location's configured pallet-slot count. Multiple pallets may share a Storage location while combined CBM stays within its configured capacity. Inactive, wrong-type, or over-CBM destinations block commit and provide a recovery choice.
3. When item/lot contents require different destinations, split into separately handled child pallets, issue new Pallet IDs, keep parent lineage, and conserve each item/lot quantity. Never record one active pallet at multiple locations.
4. Explicitly unpalletized quantities are supported only where the inventory model allows them; do not create a virtual pallet to force reconciliation.

### R4. Label, scan, and atomic placement

1. After manifest and destination are finalized, the server issues one unique, never-reused Pallet ID. The physical QR payload is only that ID. The label is 2×2 inches; reprint uses the same ID and appends an actor/time event.
2. Staff print, attach, and inspect the label, then scan the Pallet ID and assigned location. The system presents expected/scanned identities and the live manifest for confirmation.
3. The command rechecks authorization, WRR and item/lot consistency, expected/actual/discrepancy state, SPQ conversion, location eligibility/capacity, current versions, idempotency, and quantity conservation.
4. Successful placement atomically creates/activates the pallet and manifest, updates lot/location balances, posts immutable inventory transactions/events, and marks the draft committed. No available-stock success appears before server confirmation.
5. Wrong, duplicate, stale, retired, or mismatched pallet/location scan does not mutate stock. Retry uses the same idempotency identity and returns the original confirmed result.
6. Printed labels or scanned observations alone never imply a stock commit.

7. An authorized receiver can discard a staged pallet with an immutable
   release record. Its cartons return to WRR availability without posting
   inventory. The operator confirms the cancellation before it is submitted.
8. Each staged pallet has a read-only details option showing item, lot,
   carton and unit quantities, and IP Number.

### R5. Reconciliation and history

1. WRR expected, actual received, accepted-to-storage, inspection/quarantined, missing, damaged, and overage quantities reconcile per item and item-scoped lot.
2. A WRR remains open while unresolved quantities/discrepancies exist. An authorized resolution records actor, reason, before/after totals, and linked evidence.
3. Pallet events and inventory transactions are append-only. Corrections add reversal/adjustment records; they do not rewrite past receipts.
4. Pallet detail, Incoming Ledger, and audit exports show WRR/source references, item/lot, pallet, location, quantity, actor, time, and resolution reason.

## Required exception handling

| Exception | Resolution |
|---|---|
| Duplicate or wrong Pallet ID | Reject with expected/scanned identity and rescan action; no stock mutation. |
| Duplicate/retried placement | Return the committed outcome for the same idempotency key; never post twice. |
| Location became occupied/inactive/too small | Preserve staged pallet; refresh candidate locations or split the physical load. |
| WRR short | Record accepted actual and outstanding shortage; no phantom stock. |
| WRR over | Hold overage outside available stock until authorized approval/disposition. |
| Damaged/inspection count | Create quarantined quantity and inspection case, not pickable stock. |
| Mixed item/lot pallet | Keep each item-scoped row separate; validate individually under one pallet/location. |
| Different destination needed | Split to child pallets, conserve each row, repeat location/label/scan loop. |
| Ambiguous or repeated lot text | Resolve by exact item/owner-scoped `lot_id`; never merge text matches. |
| Printer/network failure | Keep draft staged and ID reserved; retry same label or commit request. |
| Manifest mismatch | Keep staged, show row-level variance, require correction or authorized exception. |
| Concurrent edit/commit | Version check and row lock; stale client refreshes without partial writes. |

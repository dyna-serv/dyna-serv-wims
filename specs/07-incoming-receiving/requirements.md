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
3. When the physical load is separated into distinct pallets, split into separately handled child pallets, issue new Pallet IDs, keep parent lineage, and conserve each item/lot quantity. When only storage destinations differ for one logical pallet, use the approved shared-ID location-label amendment below.
4. Explicitly unpalletized quantities are supported only where the inventory model allows them; do not create a virtual pallet to force reconciliation.

#### Approved amendment — location-specific labels for one pallet identity (2026-12-26)

For carton splits of one logical pallet across Storage locations, the selected
allocations stay attached to the same receiving pallet draft and committed
pallet. They do not issue child Pallet IDs or QR values. The earlier child-pallet
rule applies only when the physical handling unit itself is split into separate
pallets, not when one pallet's cartons are allocated to multiple locations.

Each distinct assigned location produces one printable label. All location
labels for the logical pallet use its exact existing Pallet ID and QR payload;
each shows its location and the total cartons stored there. Staff can print one
location label or all labels. Label details come from current saved allocations
so edited locations/counts update labels without changing QR identity.

The on-screen label preview continues to show pallet contents for review. The
printed label output contains only the QR code, Pallet ID, and location; it
omits the brand heading and item/lot/carton contents. This output-only rule
applies equally to individual-label and print-all actions.

When the shared QR is scanned, show the Pallet ID and all assigned locations
with their carton quantities. Require the receiver to attest that the displayed
location allocations match the physical placement before commit. This does not
create a QR identity or inventory quantity per location.

#### Approved amendment — receiving step navigation and QR visibility (2026-12-26)

Remove the Back control from pallet grouping (Step 1) and location assignment
(Step 2). Keep Step 4's Back navigation to the label step, and show the existing
Pallet ID QR on Step 4 beside the saved location/carton summary and scanner.
The visible QR uses the same Pallet ID payload as the printed location labels.
Do not change scan matching or placement authorization.

#### Approved amendment — scan each location label and show split placement (2026-12-28)

For one logical pallet allocated to multiple distinct locations, require a
successful scan of its shared Pallet ID QR once per location-specific printed
label before final placement. Show the number scanned and required. Before
commit, recheck the submitted scan count against the current distinct saved
locations. Keep one-location pallets at one required scan and retain the
existing physical location/carton confirmation and atomic commit.

After commit, Pallet Monitoring must show the first current location and the
number of additional locations in its compact row. Expanded details must show
each current location and its live carton count, so a 40-carton pallet split
evenly across two locations shows 20 cartons at each. A committed split
allocation must not be labeled Placement pending. No schema change is required.

#### Approved amendment — sequential scan-to-place Receiving batch (2026-12-28)

In Step 4, each successful scan of a staged pallet's shared Pallet ID is the
physical verification for one of its saved location labels. Count one scan per
distinct saved destination and show progress while a pallet needs more than
one scan. A scan that identifies a different staged pallet in the same WRR
counts as that pallet's first scan; do not ask the operator to scan that QR a
second time after opening its page. When the required scans for a pallet are
complete, commit that pallet through the existing atomic placement command and
advance to the next staged pallet. After the last pallet is committed, show the
confirmed completion state. Remove the separate location-verification
checkbox; matching scans of the required location-specific labels provide
that confirmation. Preserve expiry review, authorization, capacity,
idempotency, exact allocation revalidation, and quantity conservation.

### R4. Label, scan, and atomic placement

1. After manifest and destination allocations are finalized, the server issues one unique, never-reused Pallet ID for the logical pallet. The physical QR payload is only that ID. Print compact 2×2-inch location-specific label copies with the same QR/ID and their own location/carton details.
2. Staff print, attach, and inspect the location label, then scan the shared Pallet ID. A matching scan for each distinct saved destination provides physical confirmation; show expected/scanned identities and every location/carton allocation while scans are in progress.
3. The command rechecks authorization, WRR and item/lot consistency, expected/actual/discrepancy state, SPQ conversion, location eligibility/capacity, current versions, idempotency, and quantity conservation.
4. Successful placement atomically creates/activates the pallet and manifest, updates lot/location balances, posts immutable inventory transactions/events, and marks the draft committed. No available-stock success appears before server confirmation.
5. Wrong, duplicate, stale, retired Pallet ID scans or unconfirmed/mismatched location allocations do not mutate stock. Retry uses the same idempotency identity and returns the original confirmed result.
6. A complete set of matching scans for the saved locations authorizes the existing atomic placement command; incomplete or mismatched scans never imply a stock commit.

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
| One pallet uses multiple destinations | Keep the same Pallet ID, print one label per destination, and confirm all location/carton allocations after scanning. Split child pallets only when the physical load is separated. |
| Ambiguous or repeated lot text | Resolve by exact item/owner-scoped `lot_id`; never merge text matches. |
| Printer/network failure | Keep draft staged and ID reserved; retry same label or commit request. |
| Manifest mismatch | Keep staged, show row-level variance, require correction or authorized exception. |
| Concurrent edit/commit | Version check and row lock; stale client refreshes without partial writes. |

# Outgoing Withdrawal & Two-Stage Commitment — Design
> **Current pallet-only contract (2026-12-17):** Physical cartons have no individual IDs, QR codes, labels, or scan workflow. Current operations identify a physical pallet by its Pallet ID QR and record carton quantities by item, lot, and location. Any older carton-identity or carton-scan language below is superseded and must not be implemented; retain deployed historical fields and audit data only.


Status: Approved
Updated: 2026-11-04 (DRA import runtime contract; approval unchanged)

## Approved pallet-based handling-unit amendment — 2026-12-15

The current amended allocation, physical pick, staging, and dispatch contract is Pallet ID only. Keep existing commercial lines, pricing, FIFO/FEFO, commitment rows, quantity authority, and final dispatch transaction. Add source-pallet quantity allocations and outbound Pallet ID manifest verification to that same authority. Dispatch scans the Pallet ID and attests item/lot quantities against its frozen manifest. No physical carton QR or legacy carton scan path is available to current operators.

## 1. Design intent

Outbound withdrawal is an authoritative pick-list-generation-and-execution workflow, not a single “click to subtract stock” action. It starts from the Master Inventory surface and keeps the final inventory decrement at a server transaction boundary. There is no separate withdrawal-request entity.

The design follows the settled document model: an operational `pick_list` is generated at commitment/pick confirmation, and a priced `acknowledgement_receipt` is generated for handoff. Neither is replaced by a `withdrawal_slip`, and the signed paper receipt is not scanned back as a required state transition.

## 2. Foundational dependencies and core tables

Depends on:

- `00-steering/product.md`, `tech.md`, `structure.md`, `testing.md`, `ui-ux-design-plan.md`, and `revision-log.md`.
- `01-core-data-model` for parties/items/locations/lots, FIFO/FEFO eligibility, pick-list records, and immutable transactions.
- `02-rbac-roles` for capabilities, party/flow scope, RLS, and approval authorization.
- `03-offline-mode-and-client-storage` for the limited physical-observation queue and replay reauthorization.
- `04-services-and-infrastructure` for server transactions/idempotency, Auth, Storage, jobs, monitoring, and document failure handling.
- `05-ui-shell-and-navigation` for office/floor routes and shell contracts.
- `09-approval-queue` for FIFO override decisions.
- `10-pick-list-and-acknowledgement-receipt` for document generation/printing.
- `12-vmi-billing` and `13-trading-orders-and-pricing` for price/reference semantics.

### Core tables touched

| Table | Use | Boundary |
|---|---|---|
| `parties` | Resolve destination/customer/requesting party. | Master data owned by `06`; scope enforced by RBAC/RLS. |
| `items` | Resolve item, barcode, UOM, SPQ, roll/meter, and packaging data. | Master data owned by `06`. |
| `locations` | Resolve source/pick/dispatch locations. | Location master owned by its owning feature/core design. |
| `lots` | Read lot identity/status/order. | Core inventory boundary owns lifecycle invariants. |
| `lot_location_balances` | Allocate and update the exact lot/location quantity and commitment row. | Core inventory boundary owns quantity/concurrency invariants. |
| `inventory_commitments` / `inventory_commitment_lines` | Store durable Stage 1 reservation ownership and Stage 2 execution/release state. | Core inventory boundary owns lifecycle and idempotency invariants. |
| `pick_lists` | Store committed operational outbound document/status. | Final schema/status and commitment linkage must be reconciled with `01`. |
| `pick_list_items` | Store item/lot/location/quantity/SPQ/box/price snapshot for the pick list. | Must distinguish requested, committed, and executed quantities if required. |
| `inventory_transactions` | Insert immutable `pick` movement at final dispatch, with `pick_list_id` set to the dispatched pick list (added 2026-08-07, mirroring `wrr_id`); read outgoing ledger. | No updates/deletes. |

The core contract is now resolved: distributed quantity lives in
`lot_location_balances`; `qty_available` is derived through
`lot_inventory_totals`; and durable reservation ownership lives in
`inventory_commitments` / `inventory_commitment_lines`. This feature must not
add fields to `lots` or create a second reservation ledger.

## 3. Route and shell integration

The target route shape is provisional:

```text
app/(authenticated)/
  inventory/
    page.tsx                    # office withdrawal hub — Pick Lists tab
                                 #   (committed pick lists) + Ledger tab
                                 #   (read-only outgoing ledger). Item
                                 #   selection / FIFO allocation / pick-list
                                 #   GENERATION UI IS NOT YET BUILT HERE —
                                 #   explicitly open, not silently
                                 #   implemented; see the note below.
  pick-lists/
    [pickListId]/page.tsx       # committed pick-list detail
    [pickListId]/pick/page.tsx  # approval/review (existing route)
    [pickListId]/pick-work/page.tsx  # pallet source picking (new execution route)
    [pickListId]/dispatch/page.tsx # floor direct dispatch confirmation
```

**2026-08-09 restructuring — what actually exists today.** `inventory/page.tsx` now exists and matches this route block's originally-approved path (superseding the 2026-08-08 registry note that had temporarily renamed it to `/pick-lists`). It currently holds exactly two tabs, moved verbatim from what had briefly existed as standalone sibling routes: **Pick Lists** (the list of committed pick lists, formerly `pick-lists/page.tsx`) and **Ledger** (the read-only Outgoing Ledger, formerly `outgoing-ledger/page.tsx`). The item-selection/FIFO-allocation/pick-list-generation UI this section's original text describes ("item selection and pick-list generation") is **not yet built** — this is an open gap, tracked here rather than silently treated as done. The former standalone `outgoing-ledger/page.tsx` route no longer exists as a separate sibling; it is the Ledger tab on `inventory/page.tsx`. The floor pick/dispatch execution routes under `pick-lists/[pickListId]/...` are unchanged and were not moved.

The final route naming must align with `05` and `10`. The earlier desktop three-panel pattern (`search | cart | summary`) may remain an office request-builder enhancement, but it is not the floor baseline. Floor pick/dispatch uses a single-column, one-task-per-screen pattern at 375–430px with no persistent sidebar during active scanning.

### 3.1 Multi-item Pick Lists-tab draft

The **Pick Lists** tab is the office creation surface. It starts with an empty, client-local draft and does not create a database record or reservation while the user is adding, changing, or removing lines.

```text
Pick Lists tab
  → choose one Organization + Inventory Model
  → add multiple item-code rows
  → select the source lot/location and boxes for each row
  → review the table-like draft queue
  → Generate Pick List (one server command)
  → atomic reservations + one pick_list + one committed line set
  → request pick-list PDF from the immutable committed snapshot
  → To Pick queue + confirmation + View / PDF + Review & Approve
```

Each row displays item code, customer item code, item description, lot number, selected location, boxes, UOM/SPQ, and source availability. The UI may show the FIFO/FEFO recommendation, but every selection is revalidated by the server. The draft can contain many item codes, but only one Organization and Inventory Model; a mixed-organization or mixed-model request is rejected before any reservation is made.

The existing direct single-item Stock View control is replaced by a navigation affordance to this draft. It must not create a one-line list through a separate implementation path.

The `/outgoing` page header exposes only actions that have an immediate operational result. A generic Filter button is omitted unless a corresponding filter panel is implemented in the active view; contextual controls belong beside the queue or ledger they affect.

The active work view separates lifecycle phases rather than interleaving them in one list. `status = 'allocated'` renders under **To Pick** with the Start Pick action; `status = 'picked'` renders under **To Dispatch** with the Dispatch action. Each section has an independent count and empty state. Blue/amber cues identify pending picking, while emerald readiness cues distinguish work that can leave the warehouse.

### 3.2 DRA import runtime contract (implemented 2026-11-04)

`DraImportReview.tsx` is the multi-item draft's review surface. The authorized `parseDraDocumentAction` accepts Excel (`.xlsx`, `.xls`, `.csv`) and searchable PDF files up to 10 MB. `lib/parsers/dra-parser.ts` returns header metadata, every extracted demand row with its source-row number, and worksheet/header/column metadata for spreadsheet remapping. Unknown headers do not default to arbitrary code/quantity positions. PDF extraction uses the installed `PDFParse` v2 API and closes its parser on success or failure; OCR is not part of this implementation.

The review retains unresolved rows and permits explicit exclusion. A unique exact/canonical code match can preselect an enrolled item; fuzzy, ambiguous, and description-only matches require manual selection. Organization/model changes rebuild the eligible item catalog and recipient choices. A new worksheet or unknown/changed recipient clears stale recipient suggestions; a document/requesting-Organization mismatch requires acknowledgement. Optional Customer item code is editable and capped at 100 characters. Conflicting references for one item block apply because the commitment snapshot stores one reference for each item/source: the operator must reconcile the codes, exclude the affected row, or create separate pick lists.

Review quantities explicitly use boxes or base units. Enrolled SPQ controls conversion to whole boxes. Document SPQ/box/unit discrepancies require an explicit correction acknowledgement. Duplicate demand for the same item/reference is combined, and all repeated demand for an item consumes availability cumulatively. The existing allocator supplies FIFO/FEFO rank → lot → location suggestions. A shortage keeps the full requested demand and the partial suggested allocation visible; it cannot create a committable partial release.

Applying review replaces draft rows only after confirmation when entered work exists. It neither reserves inventory nor writes a pick list. The operator reviews or edits lot/location quantities in the normal draft, and the normal Stage 1 command revalidates scope, stock, FIFO/FEFO, and concurrent reservations before committing. Physical carton IDs are not part of the current dispatch contract; outbound Pallet ID scanning and frozen-manifest quantity attestation are specified below.

> **Historical state diagram, superseded 2026-12-17:** The following success-path diagram shows one QR per carton. Current dispatch scans outbound Pallet IDs and attests aggregate item/lot quantities from frozen manifests.

## 4. State and ownership model — historical diagram followed by current amendment

```text
Pick-list generation input from Master Inventory
    │ authoritative allocation
    ▼
Available lots + current FEFO/FIFO plan
    │ standard FIFO/FEFO (no approval needed)
    │ or FIFO override → 09-approval-queue → approved
    ▼
Committed reservation + pick_list(allocated)
    │ qty_committed incremented on lot_location_balances
    │ qty_remaining unchanged
    │ pick-list PDF provides physical staging instructions
    ▼
picked / dispatch_ready
    │
    └── one QR from each line's preassigned carton set confirms that line → authoritative dispatch commit
    │       ├── qty_remaining decremented on lot_location_balances
    │       ├── qty_committed released (decremented) on lot_location_balances
    │       ├── inventory_commitment_lines → executed
    │       ├── inventory_transaction(movement_type='pick') inserted
    │       ├── pick_list → dispatched
    │       └── acknowledgement_receipt generation request → 10
    │
```

**Pick-list status values (reconciled 2026-12-10; cancellation scope amended 2026-12-17).** `pick_lists.status` is `allocated | picked | dispatched | cancelled`, matching `01`'s `pick_list_status` enum and `10`'s pick-list status set. The older expiry-only cancellation limitation is superseded by the approved full CRUD amendment below: cancellation is allowed through a reasoned, audited release before dispatch; when physical picks exist, a safe supervisor disposition is required.

Ownership boundaries:

- `08` owns pick-list generation/commit/physical execution state and domain commands.
- `09` owns the approval decision for FIFO override.
- `10` owns document templates, generated artifacts, printing, and document-specific presentation.
- `13` supplies Trading document pricing; `12` owns the authoritative VMI period bill.
- `19` owns later dispatch scheduling and delivery tracking.

## 5. Allocation and FIFO/FEFO design

The allocation command queries current authoritative state and applies:

1. `lots.status = 'available'` as the sole eligibility gate from the core model;
2. FEFO by expiry for perishable items and FIFO by approved received/created ordering for non-perishable items;
3. flow-specific SPQ/UOM rules;
4. existing reservations/commitments;
5. location quantities across dispersed locations.

The displayed rank is a date group: non-perishable lots sharing a recorded receipt calendar date share one FIFO rank; perishable lots sharing an expiry calendar date share one FEFO rank. Lots are never merged. Within a rank, lots retain timestamp/sequence ordering and the stable lot-number/lot-ID tie-breaker; each lot contains its individually ordered locations. The pick-list draft and its DRA-import preview use this same hierarchy and allocator.

The grouped plan is the allocation editor: operators select location checkboxes and edit box quantities inside each lot card, without a separate add-location dropdown. Within one rank, repeated business lot numbers share a display card even when imported opening balances retain separate internal lot IDs. Each location control preserves its exact balance/lot/location identities; this presentation grouping never merges inventory records. Displayed allocations reflect the current draft, including manual changes, rather than the original recommendation. Selecting a location prefills only its available capacity up to the unallocated demand.

The output is a deterministic allocation plan containing item, lot, location, requested/allocated quantity, SPQ/box conversion, and ordering explanation. Client-supplied lot selection is treated as a request and is revalidated server-side.

If the selected plan is out of sequence, the server creates an explicit FIFO override approval request for `09`. Standard FIFO/FEFO plans proceed directly to pick-list generation. A pending, rejected, expired, or mismatched override approval blocks generation. The final command rechecks the plan because available stock and approvals can change between screens.

## 6. Stage 1 commitment transaction

The online pick-list generation command receives the selected destination/flow/item quantities, expected inventory version, allocation plan, optional FIFO override reference, pricing-reference context as allowed by the owning pricing spec, and an idempotency key.

Within one authoritative transaction it:

1. authenticates and authorizes the current actor and destination/flow scope;
2. locks or safely version-checks the selected item/lot/location state and reservation state;
3. revalidates status, availability, SPQ/UOM, FEFO/FIFO, and approval;
4. validates `item_code_is_provisional` for every requested line and aborts the entire generation with a recoverable, item-naming error if any line's flag is true;
5. writes one `inventory_commitments` header record and one `inventory_commitment_line` per selected lot/location row, then atomically increments `lot_location_balances.qty_committed` by the committed quantity for each affected row;
6. creates the `pick_list` and `pick_list_items` snapshot atomically with the commitment records;
7. records commitment/audit data and returns the authoritative pick-list reference.

**Provisional item-code gate.** Step 4 checks `item_code_is_provisional` as defined by `01-core-data-model/design.md`'s `master_inventory_tracking` read model (`displayed_item_code`/`item_code_is_provisional`, added 2026-08-07): for Trading/Supplies lines this is true whenever `items.dsgc_item_number IS NULL`, i.e. no Purchase Order has yet been raised for that item; for VMI lines it is true whenever `items.supplier_item_code IS NULL`, which should not normally arise since that field is populated at receiving. This check must run before step 5, because `pick_list_items.item_code` (see `01-core-data-model/design.md`'s `pick_list_items` table) is written once as a permanent snapshot and is never recomputed later. Step 5's snapshot is the last point in the generation sequence where a provisional/fallback internal `items.code` could still be corrected before it is baked, unrecoverably, into a priced, customer-facing `pick_list`/`acknowledgement_receipt` document. A blocked line SHALL surface a recoverable "pending PO/DSGC-number assignment" attention state directing the user to complete that item's DSGC-number assignment before retrying generation; it SHALL NOT allow the rest of the requested lines to generate a partial pick list.

**Quantity semantics at Stage 1.** `qty_available = qty_remaining − qty_committed` is derived by the `lot_inventory_totals` view and is never stored as a column. Stage 1 increments `qty_committed` only; `qty_remaining` is not touched. On-hand stock remains physically and systemically on the shelf. The cross-row invariant `qty_committed ≤ qty_remaining` is enforced by the locking/version-check transaction, not by a single-table CHECK constraint alone.

It does not decrement on-hand inventory or insert the final `pick` transaction. A duplicate idempotency key returns the existing committed result. A stale selection/plan returns a conflict requiring fresh allocation.

## 7. Physical pick confirmation and Stage 2 dispatch transaction

Pick-list generation creates an `allocated` list in the **To Pick** queue. An
authorized reviewer reviews Customer Part Number, adjacent Item Code,
description, and the committed FIFO/FEFO lot/location allocations. **Review &
Approve** moves the list into the quantity-picking workflow without decrementing
inventory or changing reservations.

The pick checklist groups source allocations by storage location and shows
source Pallet ID, lot, location, cartons, and units. The mapped warehouse route
is a proximity estimate and checklist only; the picker can complete stops in
any order. Each submitted count is saved by the server and its progress is
announced. No source identity or location scan is required.

When all demanded quantities are picked, staff assign picked quantities to one
or more outbound pallets. The same source allocation can be divided across
outbound pallets, while item/lot rows are grouped into a separate frozen
manifest per outbound Pallet ID. Each manifest prints an ID-only Pallet QR on
2 × 2 inch media. Dispatch scans each outbound Pallet ID, then records observed
cartons, units, and condition per item-scoped lot. Recounts append evidence and
an unresolved difference blocks dispatch.

**`dispatch` disposition.** The final transaction rechecks:

- current actor/capability/scope;
- pick-list status and commitment ownership;
- every source allocation was picked and assigned exactly once in aggregate;
- every outbound Pallet ID belongs to this pick list and has a frozen verified manifest;
- physical observation count, item, lot, carton, unit, and condition match each manifest;
- quantities and any approved partial/exception rule;
- current lot status, selected lot/location balance, and reservation state;
- required pricing/document snapshot availability.

On successful dispatch, one atomic transaction:

1. decrements `lot_location_balances.qty_remaining` by the executed quantity for each affected row;
2. decrements `lot_location_balances.qty_committed` by the same quantity (releasing the reservation);
3. transitions each `inventory_commitment_line` to `executed` and sets `qty_executed`;
4. transitions the `inventory_commitments` header to `executed` and stamps `completed_at`;
5. inserts an immutable `inventory_transactions` row with `movement_type = 'pick'` and `pick_list_id` set to the dispatched `pick_lists.id` (the pick list being dispatched is already known at this point in the command);
6. transitions the `pick_list` to `dispatched`;
7. emits the document-generation event/command for `10`.

**`pick_list_id` on the recorded transaction.** `01-core-data-model/design.md`'s `inventory_transactions` table gained a nullable `pick_list_id` column (added 2026-08-07) mirroring the existing `wrr_id` column's role for incoming movements: `wrr_id` links an incoming transaction to its vendor via `wrr_documents.vendor_party_id`, and `pick_list_id` is the symmetric link for an outgoing transaction to its customer via `pick_lists.customer_party_id`. Step 5 above is where this column is populated — the dispatch command already holds the `pick_list` reference it is executing, so no lookup or backfill is required. This closes an asymmetry that existed before 2026-08-07: incoming transactions could already be traced to a vendor party through `wrr_id`, but outgoing transactions had no equivalent document link to the customer.

Email or PDF generation failure cannot roll back the committed stock movement; the document remains in an observable retry/attention state.

There is intentionally no outbound inspection disposition. If stock requires aging or internal inspection, it must be resolved by `11` before it is selected and committed for picking. Once scans are accepted, dispatch is direct.

## 8. Pricing and document boundary

`08` consumes a typed pricing result/snapshot; it does not calculate a final Trading price or VMI billing amount.

- Trading price on the acknowledgement receipt is final for that document, supplied by `13`.
- VMI price on the document is a per-release reference only. The authoritative VMI bill is the period-average calculation owned by `12`.
- Supplies pricing/reference behavior must be explicitly defined by its owning requirements before any non-zero document semantics are implemented.
- `10` owns the pick-list and acknowledgement-receipt layouts, artifact storage, print behavior, and safe re-generation. `08` owns the event that makes the document eligible.

## 9. Outgoing ledger design

The Outgoing Ledger is a read-only, scope-filtered query over `inventory_transactions`, primarily `movement_type = 'pick'`. Transfer rows are included only under the final transfer/ledger contract. It joins approved pick-list, item, lot, location, party, user, and acknowledgement-receipt references without becoming a mutable reporting table.

**Reached via `/inventory`, not a separate route (updated 2026-08-09).** The Outgoing Ledger is the "Ledger" tab on `inventory/page.tsx`, alongside the "Pick Lists" tab (the list of committed pick lists). There is no standalone `/outgoing-ledger` route — see §3's route block.

Item code is the prominent first field in office review. Floor screens do not use the ledger's dense table; they use task cards and scan feedback.

**Column list (added 2026-08-08)**, mirroring `07-incoming-receiving`'s Incoming Ledger column list and `01-core-data-model`'s `location_transaction_ledger`/`party_transaction_ledger` field set/Reference-column convention (design.md §3 item 4), so all of this project's transaction-ledger surfaces read consistently:

| Column | Source |
| --- | --- |
| Date/time | `inventory_transactions.created_at` (dispatch event timestamp) |
| Transaction # | `inventory_transactions.transaction_number` |
| Item code | `items.code` via `inventory_transactions.item_id` — prominent first field per the paragraph above |
| Item name | `items.name` |
| Lot number | `lots.lot_number` via `inventory_transactions.lot_id` |
| Qty | `inventory_transactions.qty` |
| From location | `locations.label` via `inventory_transactions.from_location_id` |
| Pick list # | `pick_lists.pick_list_number` via `inventory_transactions.pick_list_id` |
| End customer | `parties.name`/`code` via `pick_lists.end_customer_party_id` |
| Acknowledgement receipt # | `acknowledgement_receipts.document_number`, resolved via the same `pick_list_id` (per `10`) |
| Performed by | `performed_by_user_id` resolved to display name |
| Reference | `inventory_transactions.ar_reference_no` |

`to_location_id` is not shown — outgoing/dispatch movements leave the warehouse (no destination location within the facility), so this column is intentionally omitted rather than displayed empty. Flow type (`inventory_transactions.flow_type`) is available for filtering (VMI/Trading/Supplies) but not a default visible column, same as the Incoming Ledger. Once the transfer/ledger contract referenced above is finalized, transfer rows (`movement_type = 'transfer'`) will need their own `from`/`to` location pair shown instead of the pick-list columns — flagged here, not yet resolved.

## 10. Offline, security, and infrastructure boundary

- Request creation, allocation, FIFO override, commitment, release, pricing, and final dispatch are Tier 2/online-only.
- Physical scan observations may be queued as Tier 1 if the owning policy is approved; replay invokes the current Auth/capability/scope/domain/RLS checks and idempotency.
- Cached availability, lot order, reservation, approval, and pricing never authorize a final outcome.
- The service worker, if enabled, only wakes/request sync; it does not perform privileged domain writes itself.
- Party-scoped documents use private Storage and authorized signed/session access.
- Realtime events invalidate/refetch current pick-list/attention state; they do not grant approval or establish availability.

## 11. Design verification before approval

- [x] Reconcile pick-list status, reservation/commitment representation, executed quantities, and any acknowledgement-receipt linkage with the resolved `01` balance/commitment contract and `10` design.
- [ ] Confirm exact FIFO/FEFO and SPQ/UOM validation with core inventory rules.
- [ ] Confirm override request/approval contract with `09` and RBAC capability catalog.
- [ ] Confirm Tier 1 physical-observation command and rejection UX with `03`.
- [ ] Confirm pricing snapshots/reference semantics with `12` and `13`.
- [ ] Confirm document event/storage/print failure behavior with `10` and `04`.
- [ ] Confirm route/floor interaction patterns with `05`.
- [ ] Have `offline-sync-reviewer`, `rbac-rls-reviewer`, `design-system-auditor`, and `db-migration-verifier` review before approval.

## 12. Approved amendment — end-customer selection and snapshot (2026-10-22)

The Stage 1 request carries `endCustomerPartyId`. The server validates that the party is active and enrolled with `end_customer`, then writes it to `pick_lists.end_customer_party_id` inside the commitment transaction. VMI retains `customerPartyId` for customer/ownership and billing semantics. For the same-party default, both IDs are equal. The floor pick and dispatch commands only read this immutable snapshot; they cannot change the recipient.
### 12.1 Flow-specific recipient interpretation

The command normalizes the outbound recipient before writing the immutable snapshot. In Trading, the recipient is always `customerPartyId` and must represent the selected `trading_customer`; any separate end-customer value from a client is ignored. In VMI, the recipient is `endCustomerPartyId` and must be an active party with the `end_customer` role, while `customerPartyId` remains the VMI stock owner/customer. The UI therefore exposes one `Customer / Recipient` selector for Trading and separate `VMI Customer / Stock Owner` plus `End Customer / Recipient` selectors for VMI.

## 13. Approved amendment — selector dependency and server-validation matrix (2026-10-22)

| Inventory Model | Header fields | Allowed Organization relationship | Snapshot semantics |
|---|---|---|---|
| VMI | VMI Customer; End Customer | `vmi_customer`; `end_customer` | owner/customer → `customer_party_id`; physical recipient → `end_customer_party_id` |
| Trading | Trading Customer | `trading_customer` | direct recipient → both compatibility columns |
| Supplies | Internal Supplies Organization | `internal_supplies` role only | consuming recipient → both compatibility columns |

The form never renders an irrelevant field. It clears model-incompatible header values and every draft allocation when a controlling value changes, requiring confirmation before discarding draft lines. Only exactly one eligible Internal Supplies Organization can be auto-defaulted; zero choices produce a configuration error and multiple choices require explicit selection.

For VMI, the selected Organization is both the source stock context and the
VMI Customer / stock owner. The form does not render a second ownership row or
selector. The commitment transaction derives `customer_party_id` from
`party_id` for VMI, so a direct or stale client payload cannot substitute
another owner. The End Customer / Recipient remains an independent required
selection.

`createPickList` (or its successor) repeats all checks inside the commitment transaction: active Organization, exact relationship, user/RLS scope, model-compatible item/lot/location/stock context, concurrency version, and current allocation. Failure leaves no commitment, pick list, or document snapshot. Legacy generic customer rows are read-compatible but fail new-write validation with a remediation error. This contract also applies to imported DRA values, stale browser state, URL parameters, and direct action calls.

> **Historical model, superseded 2026-12-17:** The following exact-carton reservation and carton-scan procedure is retained for audit history. Current operations reserve pallet-backed item/lot/location quantities, record picking manually, and scan only outbound Pallet IDs against frozen aggregate manifests.

## 14. Approved amendment — reserve cartons and confirm one line per dispatch scan (historical; superseded 2026-12-17)

The To Pick review/approval route is non-scanning. After reviewing the
committed lines and carton assignments, an authorized user approves the list
before the warehouseman begins picking. The warehouseman uses the listed
item, lot, location, and box quantity to gather the assigned cartons.

During Stage 1, after FIFO/FEFO and any required override decision are
revalidated, the server locks and reserves exactly `number_of_boxes` existing
`inventory_units` rows for every committed line. Each row must match that
line's lot and location (the lot determines the item) and have available
status. Carton IDs are never accepted from the browser as allocation
authority. If aggregate quantities are available but there are not enough
eligible carton identities, the transaction fails closed.

After the physical pick, Dispatch accepts one QR from the exact reserved
carton set for each line. The scan records the representative carton and
confirms the full preassigned set as an operator attestation. It does not
independently verify every carton. The line confirmation transitions every
reserved carton assigned to that line to `selected`; selected therefore means
the line was confirmed, not that every carton QR was scanned. A split
lot/location has a separate line and a separate scan. No pick-list scan,
per-carton scan loop, or second line scan is required.

The final online dispatch command rechecks one accepted confirmation per
committed line, the exact assignment and carton count, statuses, balances,
and commitment state. It then transitions those same rows to `dispatched` and
appends transaction-linked carton history while atomically applying aggregate
inventory and commitment changes.

Commitment expiry/release returns only reserved cartons to available and
clears their pick-list links in the same transaction as aggregate reservation
release. A line-confirmed set cannot be silently released or substituted; it
requires an explicit approved exception/reallocation contract. Idempotent
dispatch retries preserve one line confirmation and one transition/history
event per assigned carton.

The To Pick page shows the reserved carton count and authorized carton-ID
manifest with the non-scanning review/approval action. Dispatch shows confirmed
lines versus total lines and separately states assigned carton counts; it
never reports assigned cartons as individually scanned.

### Amendment sign-off

- Product Owner: Lauren, 2026-11-04 (explicit approval of one assigned-carton QR scan per line in Dispatch).
- Second approver: System standing approval convention, 2026-11-04.

## Material expiry policy amendment (2026-11-04)

Status: Approved

The [Material expiry policy amendment](../00-steering/material-expiry-policy-amendment.md) R1–R8 and D1–D5 is incorporated into this feature's requirements/design/tasks. Product Owner explicitly approved implementation on 2026-11-04; System supplies the second specification sign-off under the standing convention after design reconciliation. Canonical storage/state/security choices are in `01`/`02`. Runtime implementation and verification remain separately tracked; approval is not a claim that tests or deployment passed.

Use the shared expiry predicate for manual and DRA allocation; record exact-lot acknowledgements, revalidate at dispatch, and provide reviewed replacement/shortage recovery for affected reservations.

The linked approved amendment governs this feature's expiry behavior. Its specification sign-offs authorize implementation; applicable unit, real-Postgres, security, integration and E2E checks remain mandatory before implementation completion is claimed.

## Reconciled design — position-directed picks and breakout (2026-12-10)

Reconciled 2026-12-10 from approved amendments. Approval recorded in `00-steering/revision-log.md` (2026-12-10 approval entries). Open questions inside each amendment remain open.

- Stage 1 still reserves exact `inventory_units` rows. Those rows exist from receiving with derived identity, so reservations stay exact.
- Breakout writes the carton label event and a carton history row in the same transaction as the reservation change.
- Position is taken from `locations`. A position may contain several source Pallet IDs only within its configured capacity; source-pallet allocation remains explicit in the pick plan. Pick sequence follows `locations.pick_sequence` (lot-group draft R-LG-15).

## Decisions — partial-pick proof and short-count approval (2026-12-10)

Decision recorded 2026-12-10 (Product Owner, in conversation).

- **Proof level.** Stop records store `proof_level` (`count` or `carton`), resolved from the item's scan mode and any customer override at pick-list creation. `count` stops record pallet ID, position, and count taken. `carton` stops record one breakout event and carton label per carton.
- **Short counts.** A `short` stop records the missing quantity. The alternate-pallet proposal is a `09` approval request with the stop, the missing quantity, and the candidate pallets. On approval, the alternate pallet's cartons are reserved to the stop in the same transaction as the release of any unusable reservation. On rejection, the line stays open with the shortfall visible.
- **No dispatch with a shortfall.** Final dispatch rejects any line whose stops do not sum to the line quantity.

## Approved design — pallet-only pick/dispatch, CRUD, and pause (2026-12-17)

The latest source of truth is the customer item code demand line with separate item-scoped FIFO/FEFO lot, location, and source Pallet ID allocation rows. No current workflow may create, print, expose, accept, or request a physical carton ID/QR. Historical carton rows are retained only where required for existing audit and compatibility; aggregate quantities remain authoritative in `lot_location_balances` and pallet quantity/location allocation records.

The canonical floor handoff is Review & Approve → Pick checklist → Resolve exceptions → Build outbound pallets → Verify and dispatch. The approved route opens the pick checklist after approval. Picking has no QR scan requirement: each checklist stop shows Customer Part Number, adjacent Item Code, description, FIFO lot, stored location name/code, source Pallet ID for traceability, and planned carton quantity. The operator records the observed carton count and condition. A short/damage/mismatch blocks dispatch and preserves the unresolved demand. Alternate candidates follow FIFO/FEFO; Spec 09 approval reserves the exact approved replacement once, atomically releasing any invalid reservation. Rejected requests keep the line open.

The map-based pick route groups reservations by location and suggests a visit order using mapped location positions. This is a proximity estimate because the saved map has rack geometry rather than a walkable-aisle graph. It is an advisory checklist, never a required sequence. Pickers may complete any stop; each stop becomes complete only after its quantity is saved by the server. Unmapped locations remain listed in a fallback section and do not block completion solely because map coordinates are missing.

Dispatch is the only pallet QR scan stage. Each outbound pallet has an ID-only Pallet QR tied to its frozen item/lot manifest. After scanning the outbound Pallet ID, the operator records physical item/lot quantities and condition; discrepancies block dispatch until resolved. There is no location QR scan.

Outbound staging may combine allocation rows from different source pallets and locations into mixed-item/lot outbound pallets. The manifest freezes each row back to its customer item code, lot, source location/Pallet ID, count, and units. The operator scans each outbound Pallet ID and attests the observed item/lot quantities row by row. The system compares those observations with the frozen manifest; missing/extra/damaged results remain blocked and auditable. Each outbound label is 2 × 2 inches and contains only the Pallet ID. Reprints use the same ID. Final dispatch revalidates all rows and commits exact quantity decrements, commitment releases, inventory transactions, pallet events, priced document data, and list status once in one transaction.

CRUD is constrained by workflow state. A draft/allocated list may be revised with optimistic version checks and atomic reservation reconciliation. Once picking begins, edits require a superseding revision or an authorized cancellation/disposition that accounts for physically moved stock. Cancelled records and outbound IDs are tombstoned, never reused or hard-deleted. A staged manifest may be revised or voided before final dispatch, with each revision recorded and the live manifest shown on its existing Pallet ID. A dispatched record is immutable; corrections append linked compensating transactions.

Pause is a persisted lifecycle state for approved pick work and pre-commit dispatch. It records the actor, time, reason, phase, and progress, disables further mutation, and retains reservations until resume or cancellation per the Product Owner's 2026-12-17 decision. Resume revalidates the current permission, reserved quantities and versions, expiry eligibility, source pallet content/location, short/damage resolution, outbound manifest, and physical attestations. If any check fails, keep the record paused and route it to the named exception. The final dispatch transaction cannot be paused after commit.

The mobile floor layout uses a single-column sequence and clear stop cards; all key steps remain available without camera access using the scanner/manual entry path. Use explicit labels and descriptions, predictable focus order and return focus after errors, live status/error announcements, contrast and text/icons beyond color, no horizontal scrolling, 44 × 44 CSS pixel minimum control hit areas, and the existing 64-pixel primary CTA. Record review of Apple's HIG Layout, Accessibility, VoiceOver, Buttons, Text Fields, and Writing topics. Translate the guidance to accessible web patterns without claiming native Apple conformance.

### Amendment sign-off

- Product Owner: User, explicit approval in conversation, 2026-12-17.
- Second approver: System standing approval convention, 2026-12-17.

## Approved design amendment — source-specific outbound discrepancy recount (2026-12-21)

Aggregate item/lot observations remain dispatch evidence, not a source
reconciliation ledger. Each discrepancy binds one frozen manifest source to
its exact allocation, pallet content, Pallet ID, and location. Recount evidence
records physical cartons/base quantity, operator, time, and reason; a distinct
`pick_recovery.approve` actor decides the disposition. Only an idempotent,
transaction-bound resolver may update source content, reservations, balance,
and approved alternate reservation together. Unidentified extras cannot be
assigned stock provenance by counting alone.

Approval: Product Owner User; second approver System standing approval
convention, 2026-12-21.

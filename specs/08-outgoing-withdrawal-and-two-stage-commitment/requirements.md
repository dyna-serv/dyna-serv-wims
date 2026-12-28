# Outgoing Withdrawal & Two-Stage Commitment — Requirements

## Approved amendment — source pallet QR reminder (2026-12-27)

The Picking scan screen SHALL show this exact compact informational notice
below the source pallet details:

> Reminder: If picking only part of this pallet, leave the pallet QR attached
> to the remaining cartons. Remove the QR only when the entire pallet is
> dispatched. Re-palletized cartons need a new pallet QR.

The notice SHALL use a subtle amber or blue info treatment with an info icon,
fit mobile screens, and SHALL NOT add a large card, another step, or block
scanning or picking. The Pick List confirmation step SHALL repeat the notice
only when picked cartons are less than the required cartons. Full-pallet
dispatch SHALL allow the pallet QR to travel with the dispatched pallet.

Product Owner approval: User, explicit implementation request, 2026-12-27.
Second approval: System standing technical approval convention.

## Approved UI amendment — compact responsive queue rows and search (2026-12-26)

Picking and Dispatch Queue rows SHALL share a responsive card layout. Each row
SHALL show the Pick List ID first, with customer, Inventory Model, and created
date together as secondary metadata. Status and the available primary action
SHALL remain together at the trailing edge on wider screens and stack without
overflow on mobile. Rows SHALL omit picked-carton counts. Search SHALL update
the existing server-filtered queue after a short typing debounce without a
separate Search button. Existing status filters, database-derived counts,
query rules, navigation, and action eligibility SHALL remain unchanged.

Product Owner approval: User, explicit implementation request,
2026-12-26. Second approval: System standing technical approval convention,
2026-12-26.

## Approved amendment — simpler Outgoing queue rows (2026-12-26)

Picking Queue and Dispatch Queue rows SHALL omit picked-carton counts. A
pending dispatch-review row SHALL show the status label **Pending Approval**
without an additional Awaiting Supervisor message. Its read-only state and
the rule that only `for_dispatch` records can start dispatch remain unchanged.

Product Owner approval: User, explicit instruction in conversation,
2026-12-26. Second approval: System standing technical approval convention,
2026-12-26.

## Approved amendment — direct Pick List approval decisions (2026-12-26)

Pick List approval SHALL present direct Approve and Reject actions without
approval notes, rejection explanations, or an extra confirmation step. The
decision record SHALL retain the reviewer, outcome, and timestamp; its optional
reason SHALL be NULL when no reason is supplied. Existing authorization,
self-review, freshness, expiry, and single-decision guards remain authoritative.

Product Owner approval: User, explicit instruction in conversation,
2026-12-26. Second approval: System standing technical approval convention,
2026-12-26.

## Approved amendment — no Pick List reservation or review expiry (2026-12-26)

Pick List commitments and their initial-picking and dispatch-approval requests
SHALL NOT expire based on elapsed time. A reservation remains active, and a
pending Pick List review remains actionable, until an authorized workflow
transition releases, executes, rejects, or cancels it. Dispatch Queue
visibility SHALL depend on `pick_lists.status = 'for_dispatch'` and an active
commitment, not `expires_at`. Dispatch SHALL still revalidate the active
commitment and approved picking snapshot, but SHALL NOT reject solely because
a timestamp passed.

The `expires_at` and `approval_requests.expiry_at` fields remain available for
other commitment and approval types. Pick List commitment and Pick List review
records use NULL to express no time limit. Lot/manufacturing/expiry-date
eligibility and its acknowledgement remain unchanged. Do not rewrite existing
inventory quantities, commitments, or approval history to make statuses appear
consistent.

Product Owner approval: User, explicit instruction in conversation,
2026-12-26. Second approval: System standing technical approval convention,
2026-12-26.

## Approved amendment — compact Outgoing queues (2026-12-26)

Outgoing SHALL present compact Picking Queue and Dispatch Queue pages with
search by Pick List number or customer. Dispatch SHALL distinguish all,
pending Supervisor dispatch approval, and approved-for-dispatch work with
database-derived counts. Picking SHALL distinguish all, untouched For Picking,
and In Progress, where In Progress requires saved picking activity. Rows SHALL
show Pick List, customer, creation date, and the relevant carton progress or
picked total. Pending dispatch approval is read-only and SHALL show Awaiting
Supervisor; only `for_dispatch` records may enter QR verification. Untouched
approved picking work shows Start Picking and saved work shows Resume Picking.
The two-step picking and existing Dispatch QR/inventory mutation contracts
remain unchanged. Successful dispatch leaves the active queue and remains in
the Outgoing Ledger.

Product Owner approval: User, explicit implementation request, 2026-12-26.
Second approval: System standing technical approval convention, 2026-12-26.

## Approved amendment — dispatch review rejection correction (2026-12-28)

When a Supervisor rejects dispatch approval after picking, the Pick List SHALL
transition to `needs_revision` and remain the same Pick List record. It SHALL
not appear as ordinary new picking work or in Dispatch Queue. The Pick List
details and correction route SHALL identify the rejected state and provide a
floor user with an explicit correction path. Before editing, the correction
command SHALL reverse previously picked quantities back to their exact source
pallet contents and clear only the current picked projection, atomically;
it SHALL preserve reservations, released quantities, approval decisions, and
the Pick List number. It SHALL fail closed if the list has a non-void outbound
manifest or if restoring source contents would exceed the original pallet
content quantities. No inventory ledger or location balance mutation SHALL be
performed by this correction.

After correction, floor staff SHALL be able to pick again and submit a new
dispatch review. The new request SHALL append approval history and SHALL not
replace or mutate the rejected request. Dispatch SHALL continue to accept only
`for_dispatch` Pick Lists. Rejected dispatch reviews SHALL not create an
Outgoing Ledger record or deduct stock.

Approval: Product Owner User, explicit instruction in conversation,
2026-12-28. Second approval: System standing technical approval convention.

## Approved amendment — centered queue date and status (2026-12-27)

Picking and Dispatch queue rows SHALL show the Pick List creation date and time
in a centered middle column between record details and status. Status badges
SHALL be vertically centered with the date and action. At narrow widths, the
date remains centered and the status/action group wraps or stacks without
horizontal overflow.

Product Owner approval: User, explicit instruction in conversation,
2026-12-27. Second approval: System standing technical approval convention.

## Approved amendment — compact Pick List register actions (2026-12-26)

The Pick Lists register SHALL place a short creation Date first, keep Pick List
numbers as plain text, and use compact rows and icons. Its only row actions
SHALL be PDF, Edit, and Delete. Edit and Delete SHALL appear only before any
initial approval request has been submitted. Delete SHALL atomically release
the committed stock reservation, void source allocations, and soft-delete the
record. Approval and physical picking remain on their owning detail and
Outgoing surfaces. Rows may still open read-only details.

Status: Approved. Product Owner approval: User, explicit instruction in chat,
2026-12-26. Second approval: System standing approval convention, 2026-12-26.

Status: Approved
Historical outgoing import requirements are amended by [amendment-historical-outgoing-import.md](amendment-historical-outgoing-import.md); original requirements remain otherwise unchanged.
Updated: 2026-12-24 (Pick List item identity field contract; approval unchanged)

## Approved amendment — archive initial Supervisor rejections (2026-12-28)

When a Supervisor rejects a Pick List's initial picking approval, the system
SHALL atomically set the Pick List status to `rejected`, release its active
inventory commitment, void its untouched reserved pallet allocations, and
retain the approval request and decision history. The rejected Pick List
SHALL leave Open Queue and appear in Archived with the visible status
**Rejected**. Rejected requests SHALL not be editable, picked, or dispatched.
No physical inventory quantity SHALL be deducted. Rejection of dispatch
approval continues to return the Pick List to `for_picking` for correction.

Approval: Product Owner User, explicit instruction in conversation,
2026-12-28. Second approval: System standing technical approval convention.

## Approved amendment — Outgoing picking queue and two-stage Pick List review (2026-12-26)

The Pick List lifecycle SHALL be `allocated` (Pending Picking Approval) →
`for_picking` → `pending_dispatch_approval` → `for_dispatch` → `dispatched`.
`allocated` is the committed request awaiting first-stage review. Only the
submitted request snapshot is locked; unsubmitted correction drafts remain
editable. A rejected initial review sets the Pick List to `rejected`, releases
its untouched reservation, and moves it to Archived. A replacement request
must be created for corrections. A rejected dispatch review SHALL return the
record to `for_picking` so floor staff can resolve and resubmit actual pick
evidence.

The Pick Lists page SHALL show the pending picking-approval request queue and
read-only history only; it SHALL NOT duplicate the active Picking or Dispatch
queues. Table rows SHALL open request details. Table-level Continue Picking and
Request Picking Approval actions SHALL be removed. Edit/Delete SHALL only be
available for an unsubmitted correction draft; submitted snapshots and
approved records SHALL be read-only except for the owning physical workflow.

Outgoing SHALL have three tabs: Picking Queue (`for_picking`), Dispatch Queue
(`for_dispatch`), and Outgoing Ledger. The Picking Queue SHALL reuse the
existing source-Pallet QR scan, manual entry, camera scan, and exact pick
confirmation UI. Completing picking SHALL validate all reserved allocations,
actual picked cartons, pallet identities, and unresolved discrepancies, then
submit the immutable actual-pick snapshot to `pick_list_dispatch_review` and
set `pending_dispatch_approval`. Picking SHALL NOT decrement lot/location
inventory balances. Only supervisor approval SHALL set `for_dispatch` and make
the list visible in Dispatch Queue. Dispatch SHALL reuse its existing QR
verification UI and keep final inventory/ledger mutation idempotent. Successful
dispatch SHALL set `dispatched` and archive the Pick List. No normal dispatch
UI redesign is included.

## Approved amendment — Dispatch Queue pending-review visibility (2026-12-26)

After warehouse staff complete picking, the action SHALL submit the exact
picked snapshot for Supervisor dispatch approval and route the operator to
Outgoing → Dispatch Queue. The queue SHALL show both `pending_dispatch_approval`
and `for_dispatch` records. Pending records SHALL be clearly labeled as waiting
for Supervisor approval and SHALL NOT offer dispatch or QR verification.
Approval SHALL transition the same record to `for_dispatch`, making Dispatch
available in that queue. Successful QR dispatch SHALL route directly to
Outgoing → Outgoing Ledger after the existing atomic inventory and ledger
transaction succeeds.

Product Owner approval: User, explicit instruction in conversation, 2026-12-26.
Second approval: System standing technical approval convention, 2026-12-26.

Only the existing `pick_list.approve` capability may decide either Pick List
review. Rejection requires a reason. Approval decisions remain append-only.
The implementation SHALL reuse existing statuses, approval request types,
revision snapshots, pallet allocations, commitments, and dispatch transaction
logic. No migration is required unless Preview inspection proves one of those
already approved database contracts is missing.

Product Owner approval: User, explicit instruction in conversation,
2026-12-26. Second approval: System standing technical approval convention,
2026-12-26.

## Approved amendment — Pick List queue archive (2026-12-26)

1. The Open Queue SHALL contain undeleted Pick Lists with `status = allocated`.
2. When a Pick List is approved for picking and transitions to `picked`, it SHALL leave Open Queue and appear in Archived while continuing in the Dispatch workflow. Other undeleted non-`allocated` statuses SHALL also appear in Archived.
3. Soft-deleted Pick Lists SHALL appear in a separate Deleted view. Archive and Deleted views SHALL remain available for later status and record filtering.

Product Owner approval: User, explicit instruction in conversation, 2026-12-26. System standing second sign-off applies.

## Approved amendment — WRR-derived Pick List Item Code (2026-12-26)

1. The editable Pick List `Item Code` field SHALL initialize only from the
   selected/recommended stock source's originating WRR `customer_item_code`.
   If that value is NULL or blank, the field SHALL remain blank; neither the
   catalog Item Code nor Customer PN SHALL be used as a fallback.
2. The operator may edit this value before generation. The submitted value,
   including an intentional blank, SHALL be saved to `pick_list_items.item_code`
   independently of the Customer PN selector and its snapshot.
3. Changing the selected source resets the default from that source's WRR.
   Remove the base-units-per-box helper sentence from the line editor while
   preserving unit calculation and SPQ/quantity validation.

Product Owner approval: User, explicit instruction in conversation,
2026-12-26. System standing second sign-off applies. This amendment supersedes
the 2026-12-24 identity-field display rule for the Pick List Item Code field.

## 1. Purpose and scope

This feature governs outbound withdrawal from the **Stock View** (Master Inventory) surface through FIFO/FEFO allocation, pick-list generation, commitment, physical picking/dispatch scan, inventory decrement, and handoff to priced **Delivery Receipt / Acknowledgement Receipt** documents.

The core safety rule is two-stage commitment:
- **Stage 1 — commitment:** reserve eligible stock and create the operational `pick_list`; inventory remains physically on hand and is not decremented.
- **Stage 2 — physical dispatch confirmation:** verify physical scan at `/pick-lists/[id]/dispatch`, decrement inventory, release reservation, write immutable pick transaction, and produce priced Delivery Receipt / Acknowledgement Receipt.

### Terminology & Sub-tab Alignment
Across all user-facing outgoing screens, forms, headers, and document references:
- **Organization** replaces Party.
- **Inventory Model** replaces Flow Type.
- **Organization Portal** replaces Party Portal.
- **Stock View** replaces Master Inventory.
- **Delivery Receipt / Acknowledgement Receipt** replaces Acknowledgement Receipt in UI labels.
- Outgoing Page Sub-tabs: **Outgoing Ledger**, **Logistics**.

*(Note: `parties`, `flow_type`, and `acknowledgement_receipt` remain canonical database identifiers.)*

## 2. Actors and workflow surfaces

- **Inventory operator** — selects item, destination Organization, Inventory Model, quantity, and allocation action directly from **Stock View** (`/inventory`).
- **Warehouse staff** — executes committed pick/dispatch flows at `/pick-lists/[id]/pick` and `/pick-lists/[id]/dispatch` using portrait handheld screens.
- **Supervisor** — approves FIFO overrides through `09-approval-queue`.
- **Organization user** — views authorized pick lists/documents in **Organization Portal** (`/portal/documents`).

## 3. Sub-Tab Architecture

The Outgoing page (`/outgoing`) features 2 primary sub-tabs:
1. **Outgoing Ledger**: Read-only, paginated audit view of all outbound inventory transactions (`movement_type = 'pick'`).
2. **Logistics**: Active pick list execution queue and dispatch tracking.

## 4. Functional requirements

### R1. Pick-list generation from Stock View

1. An authorized user SHALL initiate pick-list generation from the **Pick Lists** tab of Master Inventory (`/inventory?tab=pick-lists`). One draft selects exactly one destination Organization and one **Inventory Model** (`vmi`, `trading`, `supplies`).
2. A draft SHALL allow multiple item-code lines. Each line records item code, selected lot/location, quantity in boxes, UOM/SPQ, customer item code, and description. The same item may occupy multiple lines only when a distinct source lot/location is required.
2a. For manually entered demand, the Qty (Boxes) control SHALL cap input at the item's currently available whole-box stock, subtracting demand already entered for the same item on other draft lines. The control SHALL provide explicit minus and plus buttons and SHALL NOT permit a manual quantity above that cap. Imported DRA quantities remain reviewable as source demand and may show a shortage until the operator resolves the import.
3. The user SHALL review the draft in a table-like queue before generation. Removing or editing a draft line changes only the draft; it does not reserve stock.
4. **Generate Pick List** SHALL validate and commit every draft line atomically into one `pick_list`. It SHALL either reserve all lines and create one document number, or reserve none.
5. On a successful commitment, the system SHALL create the operational pick-list PDF from the committed snapshot and expose it for preview/download/print. A PDF failure must surface document attention without reversing the committed pick list.
6. The command SHALL validate active item references, Organization/Inventory Model scope, UOM, and item-specific SPQ policy. Supplies defaults to loose-unit issue; VMI and Trading default to full SPQ multiples. Explicit item/model policies may be `required`, `advisory`, or `loose_allowed`. The user SHALL see pack/base-unit equivalence without rounding. Stage 1 SHALL revalidate current policy, SPQ, stock, and reservations atomically and snapshot the effective policy, SPQ, pack count, and base-unit quantity. A `required` policy rejects nonmultiples unless an authorized one-time `pick_list.loose_unit_override` with reason is approved. Missing/non-positive SPQ blocks enforced pack withdrawal; SPQ 1 means one base unit per pack. SPQ changes SHALL NOT rewrite stock or historical documents.
7. The command SHALL refuse allocation if `item_code_is_provisional` is true for any requested line, displaying a 3-component error (**What happened**, **Why it failed**, **Next Action / Solution**).
8. **DRA Document Parsing (Excel & PDF)**: The system SHALL offer an optional Delivery Release Advice (DRA) import in Excel (`.xlsx`, `.xls`, `.csv`) and PDF (`.pdf`) formats prior to pick list generation. The parser SHALL identify/map the requesting Organization first using a trusted Organization code or approved alias, then derive or request confirmation of the Inventory Model and role. It SHALL extract requested item codes (`item_code` / `customer_item_code`) and requested box/unit quantities, match them against available inventory balances (`qty_remaining - qty_committed`), auto-suggest FIFO/FEFO lot/location allocations, and present a pre-commitment preview queue highlighting any stock shortages or provisional items for review. Ambiguous or unmatched Organization references SHALL block generation until reviewed.

#### R1.8 implementation contract (2026-11-04)

- Import reviews every extracted source row before applying it to the browser-local draft. Unmatched, ambiguous, invalid, and zero-quantity rows remain visible until corrected or explicitly excluded; no partial row set is silently accepted.
- Excel/CSV review supports worksheet selection, the header row, and explicit source-column mappings. Searchable PDFs use text extraction; scanned image PDFs require a searchable PDF or Excel/CSV copy. Uploads are limited to 10 MB.
- Review confirms the requesting Organization, its Inventory Model, and the model-specific recipient. Unknown or changed recipient text clears an incompatible suggestion. A requesting-Organization mismatch requires an explicit acknowledgement before applying the import.
- Only a unique exact or canonical item-code match may be selected automatically. Uncertain or description-only matches require manual item selection. The Internal Item Code selector is the primary item identity control. Customer Part Number is inherited from the selected Data Management item and displayed read-only; imported customer references may help match a row but cannot override the enrolled item's saved value.
- Quantities distinguish boxes/cartons from base units and use enrolled SPQ for conversion. Conflicts with the document's box count, quantity, or SPQ require correction acknowledgement. Repeated demand is allocated cumulatively using FIFO/FEFO; shortages retain the requested quantity and block generation until resolved.
- Applying an import requires confirmation before replacing an existing draft. Parsing and review never reserve stock or decrement inventory; the existing Stage 1 commitment remains authoritative.

#### Approved amendment — scanned source-pallet picking and direct dispatch (2026-12-24)

- Picking SHALL accept a scan of any source Pallet ID assigned to the approved Pick List, in any order. The server SHALL match the scanned Pallet ID against its current allocations and display the frozen item, lot, location, and remaining reserved cartons for that source.
- Normal pick confirmation SHALL record the full remaining reserved carton quantity only after an explicit Confirm Pick action. The user SHALL NOT re-enter a quantity for a normal pick. A compact Report Issue path SHALL retain the existing short, damage, partial-pick, recount, and approved recovery safeguards.
- Unknown, unrelated, inactive, stale, or already-confirmed source Pallet ID scans SHALL be rejected with a clear recovery action. Picking progress and completion SHALL be derived from server-confirmed allocation records.
- Dispatch SHALL NOT require outbound pallet grouping, newly generated outbound Pallet IDs, outbound pallet QR verification, or a second physical quantity attestation in the normal flow. It SHALL display a summary derived from server-confirmed pick allocations and offer one final Confirm Dispatch action.
- The final dispatch command SHALL revalidate the shared allocation readiness result, active reservation/commitment, source and lot eligibility, expiry acknowledgement, and unresolved exceptions under the existing transaction and idempotency safeguards. It SHALL execute the outgoing inventory transaction once, only at final confirmation.
- Existing outbound manifest and discrepancy records SHALL remain intact. Any existing unresolved discrepancy remains a dispatch blocker; no migration or UI simplification may delete or bypass it.

#### Approved UI clarification — Data Management item identity (2026-12-24)

- The Pick List draft SHALL show the Internal Item Code selector before Customer Part Number.
- Customer Part Number SHALL be read-only and populated from the selected item's Data Management record. Changing the selected item refreshes this inherited value. DRA customer references may support matching, but the selected catalog item's value is authoritative.
- The field order and read-only value SHALL be consistent across manual and imported draft lines.

### R2. FIFO/FEFO allocation & Stage 1 commitment

1. Allocation considers only lots with `status = 'available'`.
2. FEFO applies to perishable items, FIFO to non-perishable items.
2a. The plan SHALL assign one FIFO rank per recorded receipt calendar date, or one FEFO rank per expiry calendar date. Distinct lots within a rank remain separate and ordered by the recorded receipt timestamp/sequence and stable lot-number/ID tie-breaker; locations remain nested within their lot and follow the configured pick sequence or stable location-label fallback. The pick-list draft and DRA preview SHALL show the same rank → lot → location hierarchy. Locations SHALL be selectable with editable box quantities inside that hierarchy. Repeated business lot numbers within a rank SHALL share one visual card while every stock allocation retains its exact internal lot/location/balance identity.
3. If allocation bypasses FIFO/FEFO, the system SHALL block generation and route an override request to `09-approval-queue`.
4. Stage 1 commitment atomically reserves stock and increments `qty_committed` without decrementing `qty_remaining`.
5. The creation UI SHALL show the recommended FIFO/FEFO source by default and offer an explicit **Choose another source** path. An alternate selection requires a reason, identifies one exact item/lot/location/source Pallet ID/quantity/version, and remains unreserved until another authorized actor approves it.
6. An approved override SHALL be consumable once only. Pick-list generation SHALL reject an expired, changed, mismatched, self-approved, or already-consumed decision.

#### Approved amendment — location splits within the same lot batch (2026-12-28)

FIFO/FEFO override checks compare the requested quantity by lot/batch, not by
location. The operator may split that same batch across any of its eligible
locations without a FIFO/FEFO override. The server SHALL reserve the exact
selected locations after checking their current capacity and availability. A
selection that changes the lot/batch quantity away from the authoritative
FIFO/FEFO plan still requires the existing supervisor approval.

For pickability and pallet traceability, stock split across locations SHALL
resolve source Pallet IDs and available cartons from committed
`pallet_location_allocations`, subtracting recorded movements and active pick
reservations for each content/location pair. A null `pallets.location_id` on a
split pallet SHALL NOT make its allocated stock appear to have missing source
records.

Product Owner approval: User, explicit instruction, 2026-12-28. System
standing technical approval convention applies.

### R3. Physical picking and Stage 2 dispatch confirmation

1. Pick-list generation creates an `allocated` list and staged pick PDF. It exposes **View / PDF** and **Review & Approve**.
2. To Pick is a non-scanning, non-mutating reviewer gate. It shows frozen customer item code demand, requested quantity, FIFO/FEFO lot rank, location, source Pallet ID, and reserved quantity. Approval moves only the document to the picking queue.
3. Floor picking groups stops by location and source Pallet ID while preserving every demand/allocation row. Scan source location then source Pallet ID, verify assigned item/lot, record actual quantity picked, and append actor/reason evidence. Partial remainder remains on source pallet; physically separated stock receives a child/outbound Pallet ID.
4. A short/damaged/mismatched pick remains unresolved demand and blocks dispatch. Record observation/reason and request a specific alternate FIFO/FEFO source with independent approval where required.
5. Group confirmed picks into one or more outbound pallets. Each manifest row links customer-code demand, item-scoped lot, source location/Pallet ID, allocation, and picked quantity. One outbound pallet may combine multiple items/lots while keeping rows separate.
6. Dispatch scans each outbound Pallet ID and validates its frozen manifest against approved and confirmed allocation quantities. Wrong-list, duplicate, stale, unassigned, incomplete, or mismatched pallet blocks dispatch without balance change.
7. One explicit dispatch command atomically consumes exact reserved quantities, decrements `qty_remaining`, releases `qty_committed`, appends immutable pick/dispatch transactions and pallet events, and finalizes the priced document snapshot. Retries return the original result. Receipt generation retry does not undo confirmed dispatch.

### R4. Visual design & touch target enforcement

1. Floor screens (`/pick-lists/[id]/pick`, `/pick-lists/[id]/dispatch`) enforce 64px full-width primary CTAs in the bottom third thumb zone, 56px default controls, 16px minimum font size, and zero glassmorphism.
2. Shell navigation is strictly hidden during active scan loops.
3. Surfaces use the cool blue-gray application canvas (`#F3F6FE`) and Level 1 Solid White (`#FFFFFF`) cards with `#0A2FAE` Vibrant Blue primary accents. Bold titles use Inter.
4. The Outgoing page header SHALL omit a generic Filter button when the active view exposes no corresponding filter panel; only contextual, functioning controls SHALL be displayed.
5. The active work surface SHALL present allocated documents in a distinct **To Pick** queue and picked documents in a distinct **To Dispatch** queue. Each queue SHALL retain its own count, empty state, status treatment, and phase-correct action.

### R5. Outgoing Ledger & Delivery Conformance KPI

1. The Outgoing Ledger (`/outgoing?tab=ledger`) SHALL present an interactive KPI card computing overall Delivery Conformance Rate:
   $$\text{Conformance Rate (\%)} = \left(\frac{\text{Conforming Dispatches (Signed POD Uploaded)}}{\text{Total Dispatched Shipments}}\right) \times 100$$
2. The KPI card SHALL feature an interactive dropdown filter allowing operators to toggle the transaction view between:
   - **All Dispatches**: displays all completed outgoing transactions.
   - **Conforming — Signed DR Attached**: filters transactions to only dispatches with confirmed uploaded/approved PODs.
   - **Pending POD / Missing DR**: isolates dispatches lacking physical proof-of-delivery documents for priority follow-up.
3. The KPI card SHALL provide a direct navigation link to the Delivery Conformance Trend Line Graph on the Reports page (`/reports#conformance`).

## 5. Acceptance criteria

- [ ] Pick list generation initiates directly from Stock View (`/inventory`).
- [ ] A Pick Lists-tab draft supports one Organization and multiple item-code/source-location lines, then commits them as one atomic pick list.
- [ ] A successful committed multi-item pick list exposes its generated PDF without using the PDF as the source of inventory truth.
- [ ] User-facing UI labels use Organization, Inventory Model, Stock View, Delivery Receipt / Acknowledgement Receipt, Outgoing Ledger, and Logistics.
- [ ] Stage 1 commitment increments `qty_committed`; Stage 2 dispatch decrements `qty_remaining` and generates Delivery Receipt / Acknowledgement Receipt.
- [ ] 3-component error feedback is displayed on all validation/scan errors.
- [ ] Visual design system rules (#0A2FAE, #33414F, #5A6787, #F3F6FE, #FFFFFF, Inter + JetBrains Mono typography, 64px floor CTAs) are fully satisfied.
- [ ] Alternate-pallet requests cannot reserve stock until approved and can only generate the exact approved one-time allocation.
- [ ] Stage 1 reserves full demand with normalized source Pallet ID allocations by item/lot/location/quantity; short stock blocks commitment without shrinking demand.
- [ ] Picking records actual quantity against scanned source location and Pallet ID; partial remainder and short/damaged/alternate flows preserve quantity conservation and audit evidence.
- [ ] Dispatch validates every outbound Pallet ID manifest against approved, confirmed pick allocations and atomically commits all quantities or none.
- [ ] The Outgoing header contains no non-functional or redundant generic Filter action.
- [ ] Allocated and picked documents are visually separated into To Pick and To Dispatch queues and cannot expose the wrong phase action.
- [ ] Generation creates an allocated list in To Pick; only the explicit non-scan Review & Approve action moves it to To Dispatch and enables Dispatch.
- [ ] Outgoing Ledger displays Delivery Conformance KPI card, live status filter dropdown, and direct link to dashboard conformance line graph.

## 6. Approved amendment — end-customer recipient workflow (2026-10-22)

1. Pick-list generation SHALL select an active enrolled `end_customer` organization before allocation is committed.
2. For VMI, the VMI customer remains the commercial/ownership party and the end customer defaults to that same organization; a different end customer may be selected when the request identifies a downstream recipient.
3. For Trading, the selected end customer is the sale recipient; the supplier is inbound procurement context and is not the dispatch recipient.
4. The selected recipient SHALL be snapshotted in `pick_lists.end_customer_party_id` and shown in the ICL/Pick Lists queue, pick-list print, dispatch screen, Outgoing Ledger, and acknowledgement receipt.
5. The recipient is locked after commitment. A correction requires release/reissue or an authorized superseding document; dispatch never accepts a new recipient from the floor client.
6. If customer and end customer are the same party, the UI displays one combined `Customer / End Customer` value.
## 13. Approved clarification - flow-specific outbound recipient (2026-10-22)

The outbound recipient contract is flow-specific:

1. **Trading**: Dyna-Serv ships warehouse-owned stock to the selected organization enrolled as `trading_customer`. `customer_party_id` and the recipient snapshot identify that trading customer. A separate `end_customer` selection is not shown or required.
2. **VMI**: the organization enrolled as `vmi_customer` is the stock owner and commercial customer. The operator must select an active downstream organization enrolled as `end_customer`; that organization is the recipient snapshot.
3. The immutable database column `pick_lists.end_customer_party_id` is retained as the physical-recipient snapshot for compatibility. For Trading it contains the direct trading customer; for VMI it contains the downstream end customer.
4. Queue, pick-list, dispatch, ledger, print, and acknowledgement-receipt surfaces label the value as `Customer / Recipient` for Trading and `End Customer` for VMI (or the neutral `Recipient` where a shared table cannot use a flow-specific header).

## 14. Approved amendment — full outbound Organization-selector contract (2026-10-22)

This section supersedes any earlier generic destination/end-customer wording.

1. The operator selects Inventory Model first. The valid header matrix is VMI → active VMI Customer plus active End Customer; Trading → active Trading Customer; Supplies → active Internal Supplies Organization.
2. Trading and Supplies SHALL not display an End Customer field. VMI SHALL require both role-specific fields; a VMI Customer is never inferred from a selected End Customer, or the reverse.
3. Supplies auto-selects the Internal Supplies Organization only where there is exactly one active, authorized choice. With no eligible choice, the form blocks and names the missing configuration; with multiple choices, it requires an explicit selection from that restricted list.
4. On an Inventory Model or header-Organization change, the UI clears incompatible recipient data, all dependent item/lot/location candidates, and all draft lines after explicit discard confirmation. No hidden stale IDs may be submitted.
5. The generation transaction validates the current active Organization-role/relationship, actor scope, stock owner/source, item/lot/location Inventory Model, and version before any commitment or pick-list snapshot is created. Client filtering, import values, deep links, and cached dropdown values are non-authoritative.
6. The immutable compatibility column `end_customer_party_id` stores the physical recipient snapshot: the End Customer for VMI, the Trading Customer for Trading, and Internal Supplies Organization for Supplies. It must be labelled `Recipient` or a flow-aware term outside VMI; this does not confer the End Customer business role.
7. Generic/missing legacy relationships remain visible on historical records but are not selectable for new commitments. The operator receives a named Organization-enrollment recovery path. Internal Supplies remains a role classification and must not acquire a `party_flow_relationships` row.

## 15. Approved amendment — VMI owner derives from Organization (2026-10-27)

For VMI pick-list generation, the selected Organization is the VMI Customer
and stock owner. The UI SHALL not render a second VMI Customer / Stock Owner
selector. The server SHALL derive `customer_party_id` from the selected
Organization (`party_id`) and ignore any conflicting client value. The End
Customer / Recipient selector remains separate because the physical recipient
may differ from the stock owner.

## Approved amendment — pallet source allocation and outbound manifests (2026-12-17)

The 2026-11-04 physical identity assignment and line-scan approach is superseded. The customer item code remains the demand identity; Stage 1 stores a source allocation per item-scoped lot, location, source Pallet ID, and quantity. Picking scans source location and Pallet ID and confirms actual quantity. Dispatch scans outbound Pallet IDs and validates immutable manifests against pick allocations before one atomic inventory commit. No individual carton identity is exposed, printed, or scanned. See Spec 23 for complete edge-case resolutions.

- Product Owner sign-off: User, 2026-12-17.
- Technical Lead sign-off: User / System standing approval convention, 2026-12-17.

## Approved amendment — pick-list CRUD and pause/resume (2026-12-17)

1. Authorized users SHALL be able to create, read, update, and delete/cancel pick-list work through state-appropriate actions, with status, current allocations, completed pick observations, and lifecycle history visible on the record.
2. Users SHALL be able to pause and resume an in-progress pick list and its pre-commit dispatch work. Pausing SHALL preserve the confirmed progress and record who paused it and when; resuming SHALL revalidate current authorization, reservation, expiry, pallet, lot, and location state before further work is accepted.
3. Updates and cancellation SHALL preserve quantity conservation and audit history. Draft changes may be edited directly; once reservations or physical picks exist, changes/cancellation SHALL use an authorized, atomic resolution that accounts for reservations and any stock already physically moved.
4. A posted dispatch and its inventory transactions SHALL NOT be hard-deleted or silently rewritten. Corrections after dispatch SHALL use an authorized compensating transaction with linked audit evidence.
5. A paused pick list SHALL not be treated as completed or dispatchable. Final dispatch remains an online, atomic, idempotent action; pause is unavailable after that commit, where correction follows requirement 4.

### Amendment sign-off

- Product Owner: User, explicit approval in conversation, 2026-12-17.
- Second approver: System standing approval convention, 2026-12-17.

## Approved amendment — remove new pick-list pause controls (2026-12-24)

New pick-list pause actions and reason entry are removed from review, picking,
and dispatch surfaces. Existing paused records remain intact and retain their
resume and revalidation path, so removal does not strand reservations or
rewrite lifecycle history. Existing pause guards remain active for those
records until they are resumed or resolved.

Approval: Product Owner User, explicit request in conversation, 2026-12-24;
second approver System standing approval convention, 2026-12-24.

## Approved amendment — pallet-only floor workflow and recoveries (2026-12-20)

This amendment supersedes earlier requirements for source location/Pallet ID scans during picking and resolves the previously open recovery and pause policies.

1. The pick list SHALL present customer part number first, then internal item code and description, with item-scoped FIFO/FEFO lot allocations, locations, source Pallet IDs, quantities, and an optional route-sequence checklist. Route order is advisory. Pickers SHALL record actual whole-carton quantities manually; picking SHALL NOT require a location label or source Pallet ID scan.
2. A partial pick SHALL decrement only the physically confirmed quantity from the source pallet/location, preserve the remainder there, and keep unmet demand open. A short count SHALL require recount and an auditable, supervisor-authorized source adjustment. Adjustment alone SHALL NOT satisfy demand. A distinct exact alternate allocation SHALL be FIFO/FEFO ordered and separately approved before reservation; pending/rejected cases keep the line open and dispatch blocked.
3. Damaged stock SHALL be linked to an Inspection case and isolated from pickable balances through an atomic quantity/location split. A child Pallet ID is created only for physical separation onto a different pallet, with parent lineage. Evidence photos/notes may queue encrypted offline for upload on reconnect; scans, quantity changes, and resolution are online-only.
4. Pausing SHALL preserve all current reservations and progress until resume or authorized cancellation. Resume SHALL revalidate current authorization, expiry, source stock and locations, allocation versions, and progress. A started pick list cannot be cancelled until a physical recount and supervisor-approved reconciliation account for picked, damaged, short, moved, and remaining stock; reservation release is atomic and limited to valid remaining amounts.
5. Dispatch SHALL scan each outbound Pallet ID and require accountable item/lot/carton quantity attestation against its frozen manifest. Any unverified, wrong, duplicate, stale, missing, or extra quantity blocks dispatch until a recount matches confirmed picks. Final dispatch consumes exact source allocations and releases reservations exactly once in one online idempotent transaction.
6. Outbound Pallet IDs SHALL have ID-only 2×2-inch labels with bulk printing and controlled reprint. No individual carton QR is generated, shown, printed, or scanned.
7. Mobile and desktop workflow surfaces SHALL expose loading, empty, error, offline, blocked, pending approval, paused, partial, verified, and success states with keyboard/screen-reader semantics, visible focus, non-color-only status, large touch targets, and canonical feedback wording.

Approval: Product Owner User; second approver System standing approval convention, 2026-12-20. Apple HIG topics reviewed for the interface: Accessibility, Color, and Dark Mode, applied as accessible web patterns.

## Approved amendment — source-specific outbound discrepancy recount (2026-12-21)

1. A missing, damaged, wrong, or extra outbound item/lot count SHALL open a durable discrepancy linked to the exact frozen manifest line and exact manifest source/allocation. It SHALL preserve the source Pallet ID, pallet-content ID, source location, expected cartons/base quantity, observed cartons/base quantity, actor, timestamp, reason, and allocation version.
2. Aggregate item/lot count evidence SHALL NOT close a source discrepancy. A recount SHALL be recorded against the same source allocation and physical pallet content; changed counts require a reason and append-only event history.
3. Resolution SHALL require a distinct `pick_recovery.approve` actor. Count, recount, or approval alone SHALL NOT mutate source stock. One atomic online transaction SHALL revalidate and reconcile source content, allocation reservation, physical observation, and demand before resolving the case.
4. Alternate recovery SHALL identify an exact item/lot/location/source Pallet ID allocation, follow the approved FIFO/FEFO order, and require independent approval before reservation. Unidentified extra stock SHALL remain blocked until its provenance is verified; it SHALL NOT be added to the manifest or inventory by counting alone.
5. A stale version, concurrent recount/dispatch, mismatched provenance, or retry with a different operation request SHALL leave the discrepancy open and all stock/reservation quantities unchanged. A repeated idempotency key SHALL return the original confirmed result.

Approval: Product Owner User, explicit request in conversation, 2026-12-21; second approver System standing approval convention. Runtime, PostgreSQL/RLS, concurrency, rollback, and production migration verification remain open.

## Approved clarification — damage counts and Pallet ID preservation (2026-12-21)

1. A physical allocation reconciliation SHALL record cumulative good, damaged, and missing whole-carton counts separately. Good cartons include both already-picked good cartons and good cartons remaining at the source; picked cartons remain a separate sub-count of good. All counts SHALL be non-negative, picked SHALL NOT exceed good, and good + damaged + missing SHALL equal the allocation's reserved carton quantity; base quantities SHALL equal each carton count multiplied by the frozen SPQ. A recount that cannot account for the complete reserved quantity SHALL leave the allocation and demand blocked.
2. Moving an intact whole pallet to Inspection SHALL preserve its existing Pallet ID. A child Pallet ID SHALL be issued only when damaged stock is physically separated onto a different pallet, and SHALL retain the source pallet as parent.
3. Reconciliation, source reservation release, Inspection isolation, and corresponding audit/movement records SHALL commit atomically and idempotently. The system SHALL NOT create a child identity solely to satisfy a database constraint.

Approval: Product Owner User, explicit answers in conversation, 2026-12-21; second approver System standing approval convention.

## Material expiry policy amendment (2026-11-04)

Status: Approved

The [Material expiry policy amendment](../00-steering/material-expiry-policy-amendment.md) R1–R8 and D1–D5 is incorporated into this feature's requirements/design/tasks. Product Owner explicitly approved implementation on 2026-11-04; System supplies the second specification sign-off under the standing convention after design reconciliation. Canonical storage/state/security choices are in `01`/`02`. Runtime implementation and verification remain separately tracked; approval is not a claim that tests or deployment passed.

Use the shared expiry predicate for manual and DRA allocation; record exact-lot acknowledgements, revalidate at dispatch, and provide reviewed replacement/shortage recovery for affected reservations.

The linked approved amendment governs this feature's expiry behavior. Its specification sign-offs authorize implementation; applicable unit, real-Postgres, security, integration and E2E checks remain mandatory before implementation completion is claimed.

## Reconciled amendments — picking by position and breakout (2026-12-10)

Reconciled 2026-12-10 from approved amendments. Approval recorded in `00-steering/revision-log.md` (2026-12-10 approval entries). Open questions inside each amendment remain open.

Sources: `23` pallet, position, and label amendments.

- **Picks direct to a storage position** (one pallet per position). A whole-pallet pick scans the pallet at its position (R-PP-4).
- **Partial picks record quantities against a source Pallet ID.** Any remainder stays on the same pallet and location. If the physical remainder is separated or moved, create a child pallet with parent lineage before movement; individual cartons receive no WIMS identity or label.
- **Quarantined stock is never picked** (R-IN-9).
- **Dispatch** keeps one scan per committed line (R-12 and R5 unchanged).

## Decisions — partial-pick proof and short-count approval (2026-12-10)

Decision recorded 2026-12-10 (Product Owner, in conversation).

- **D-PK1 Proof for partial picks.** Pallet ID + source location + item/lot quantity attestation is the proof. Any customer requirement for more detail is recorded as an authorized quantity/count attestation; it does not create carton labels or scans.
- **D-PK2 Short counts.** When a stop is short, the stop is marked short and the system shows the quantity still missing. Alternate pallets are proposed in FIFO/FEFO order. A picker cannot use an alternate pallet until a supervisor approves it. The request goes through the approval queue (`09`). The line stays open until the request is approved or rejected. It is never committed or dispatched with a shortfall.

## Approved amendment — two supervisor approval checkpoints (2026-12-24)

1. A committed Pick List SHALL enter a first supervisor-review checkpoint before source-pallet picking. The server SHALL require `pick_list.approve` to approve or reject it. The approval request/decision and reviewer, timestamp, outcome, and remarks SHALL use durable Spec 09 approval records. Warehouse staff SHALL NOT pick until a current first approval exists.
2. After all assigned source allocations are physically confirmed, an authorized warehouse user SHALL submit the exact verified-pick snapshot for second supervisor review. Submission and approval SHALL fail while an allocation is incomplete or a discrepancy remains unresolved.
3. Dispatch SHALL require a current approved second review whose immutable snapshot matches current pick-list lines, confirmed allocations, and resolved discrepancy state. Final dispatch SHALL preserve Stage 2 locks, reservation/stock checks, idempotency, and exactly-once inventory deduction.
4. Rejection SHALL preserve the Pick List and approval history and return the workflow for correction. A changed demand, allocation, picked quantity, condition, or discrepancy after approval invalidates the affected approval. Existing approval records remain durable; no duplicate decision fields are added.
5. Both checkpoints SHALL be visible in the workflow. Approve/Reject controls SHALL be limited to authorized reviewers and enforced server-side.

Approval: Product Owner User, explicit instruction in conversation, 2026-12-24; second approver System standing approval convention, 2026-12-24.

## Approved amendment — three-stage Receiving-aligned dispatch review (2026-12-24)

This amendment supersedes the four-stage dispatch UI clarification where it
conflicts with these steps. The dispatch floor surface presents three stages:

1. **Scan** combines the Pick List summary and confirmed source allocations
   with camera, handheld, or manual source Pallet ID input. Each scan must
   match a source pallet with picked cartons in this Pick List; unknown,
   unrelated, and repeated scans are rejected. A scan identifies the source
   pallet but never implies that every carton on it is dispatched. The compact
   allocation cards show item/lot, carton, unit, source location, and scan
   status. Original pallet contents and this Pick List's exact allocations are
   shown after verification. Mixed source pallets show each allocated
   item/lot separately.
2. **Verify** summarizes scanned source identities and server-confirmed picked
   cartons and units. Scan evidence does not replace or alter the existing
   picked-quantity, source-conservation, readiness, or supervisor-approval
   checks. Workers can return to Scan without losing in-page scan progress.
3. **Complete** uses the existing explicit, online Stage 2 command. The success
   surface appears only after that command confirms the inventory transaction
   and reservation release. It links to the Outgoing Ledger and Picking Queue
   and expands per-source item/lot quantities.
4. The picking surface SHALL use compact vertical spacing and a single-row
   desktop summary where the viewport allows, while retaining readable labels
   and touch targets suitable for warehouse use.

The scan surface is a second source-identity check for the operator. It adds
no carton-level scan, outbound pallet identity, quantity write, inventory
write, or independent source of truth. Final dispatch continues to revalidate
current allocations, confirmed quantities, exact reservations, supervisor
approval, expiry acknowledgement, and idempotency in the existing server
transaction. No schema migration or data rewrite is required.

UI review: Apple HIG Layout, Accessibility, and Inputs; local
`/ui-ux-pro-max`; the approved WIMS floor design plan; Receiving's breadcrumb,
step indicator, camera scan, confirmation card, and completion patterns.
Apply relevant guidance as responsive accessible web behavior, preserving
WIMS workflow and brand contracts; no Apple-platform conformance is claimed.

## Approved amendment — compact integrated source-pallet scan panel (2026-12-25)

1. The Picking scan surface SHALL present one compact card with the heading
   **Scan source pallet**, a concise verified-allocation count, a Pallet ID
   entry field and adjacent Scan action, then a secondary outlined camera
   action below the manual input. The field SHALL accept handheld scanner
   keyboard input and manual entry.
2. Before a successful scan, the card SHALL show no pallet allocation previews
   or pallet information rows. After a successful match, the same card SHALL
   reveal the scanned Pallet ID once and compact matching allocation details:
   Item Code, Description, Lot, Source Location, Picked Cartons, Units, and
   Remaining Cartons. Use one column on narrow screens and two columns at
   suitable wider widths. Multiple allocations for one pallet remain compact
   separated rows.
3. A QR scan SHALL only identify and reveal the matching allocation. It SHALL
   NOT confirm a pick, dispatch inventory, alter quantities, or change the
   existing validation, partial-pick, discrepancy, approval, or ledger logic.
   Confirmation and issue controls remain explicit and server-authoritative.
4. Allocation previews SHALL NOT be rendered as a separate list beneath the
   scanning card. Scan feedback and matched verification details stay within
   the card; the ID and picked quantity SHALL NOT be repeated in another card.

Approval: Product Owner User, explicit implementation request, 2026-12-25;
second approver System standing approval convention, 2026-12-25.

## Approved amendment — Dispatch landing and resume (2026-12-26)

1. Entering Dispatch from its queue SHALL show a landing page with a clear
   three-stage stepper and brief descriptions for Scan, Verify, and Complete.
   It SHALL summarize the Pick List number, source pallets, picked cartons,
   and picked units before the operator continues.
2. The landing action SHALL start the workflow or continue at the saved stage.
   The current stage and verified source Pallet IDs SHALL be retained for the
   browser session and restored when the operator returns to the same Pick
   List. Restored IDs SHALL be limited to current picked source pallets.
3. A visible breadcrumb/back link SHALL return directly to the Dispatch Queue.
   Existing scan matching, approval, expiry, transactional validation, and
   idempotent posting requirements remain unchanged.

Approval: Product Owner User, explicit implementation request, 2026-12-26;
second approver System standing approval convention, 2026-12-26.

## Approved amendment — FIFO approval creates the Pick List (2026-12-26)

An approved FIFO override SHALL resume the exact saved generation payload and
create its Pick List through `commitWithdrawal` after current stock and the
one-time approval are revalidated. A successful commit SHALL appear in Open
Queue and return the reviewer to that created list. If the authoritative
recheck fails, preserve the recorded approval, explain that no Pick List was
created, and require a fresh request against current stock.

Approval: Product Owner User, explicit instruction in conversation,
2026-12-26; second approver System standing approval convention, 2026-12-26.

## Approved amendment — separate request register from physical queues (2026-12-26)

The Pick Lists Open Queue SHALL contain only `allocated` requests awaiting
initial Supervisor approval. Rejected initial reviews SHALL be archived.
After initial approval, picking work SHALL appear only in
Outgoing → Picking Queue. `pending_dispatch_approval`, `for_dispatch`, and
non-completed operational records SHALL not be duplicated in the Pick Lists
page. Their approval history remains in Approval Queue and their operational
work remains in Outgoing. Pick List table rows open read-only details; request
submission and correction controls live in that detail flow. The Pick Lists
Archive contains dispatched, cancelled, and rejected records; outgoing queue cards and
approval details link to read-only Pick List details while work is active.

Approval: Product Owner User, explicit instruction in conversation,
2026-12-26; second approver System standing approval convention, 2026-12-26.

## Approved amendment — route Pick Lists through two queue checkpoints (2026-12-26)

1. An allocated Pick List is shown in the active Pick List queue as **Pending Picking Approval** until an authorized Supervisor approves its current immutable initial snapshot. Approval moves it to **For Picking** in that same active queue; it does not put it in Dispatch.
2. Warehouse picking remains available from the active Pick List queue after first approval. Completing all required source-pallet picks submits the exact ready snapshot and changes the status to **Pending Dispatch Approval**. Incomplete allocations or unresolved discrepancies block submission.
3. Second Supervisor approval moves the record to **For Dispatch**, removes it from the active Pick List queue, and makes it available in the existing Dispatch Queue. No Dispatch UI redesign is in scope.
4. Successful existing QR verification and final dispatch changes status to **Dispatched**, writes Outgoing Ledger/inventory effects exactly once, and moves the Pick List to Archive. Existing archive/deleted behavior remains durable.
5. Reject decisions require a reason, preserve request/decision history, and keep the Pick List recoverable. Corrected snapshots can be resubmitted; stale approvals and duplicate decisions cannot advance state.

Approval: Product Owner User, explicit instruction in conversation,
2026-12-26; second approver System standing approval convention, 2026-12-26.

## Approved amendment — two-step dispatch floor flow (2026-12-26)

The dispatch floor experience SHALL present two steps only: **Scan** and
**Verify**. Scan identifies each source Pallet ID allocated to the approved
Pick List and shows the matching pallet/item summary. Verify shows a concise
summary of the scanned pallet identities and server-confirmed picked totals,
with the explicit **Confirm Dispatch** action in the same step. The separate
Complete step and landing-page step card SHALL be removed.

This is a presentation simplification. The final dispatch command SHALL retain
its current server-side checks for the approved Pick List, complete source
identity set, allocations, picked quantities, expiry acknowledgements,
unresolved discrepancies, current reservations, authorization, idempotency,
and exactly-once inventory/ledger posting. Scanning a pallet SHALL NOT itself
post dispatch or imply that unpicked cartons are loaded.

Product Owner approval: User, explicit instruction in conversation,
2026-12-26. Second approval: System standing technical approval convention,
2026-12-26.
## Approved amendment — single-page physical dispatch confirmation (2026-12-26)

- Dispatch SHALL remove its Scan → Verify stepper, manual Pallet ID entry,
  camera scanning, and QR-verification prerequisite. Picking and Receiving QR
  workflows and pallet QR identifiers/generation SHALL remain unchanged.
- The Dispatch page SHALL show the Pick List ID, customer, inventory model,
  approved status, source Pallet IDs and locations, item description, customer
  item code, lot, category, approved picked cartons and units, and compact
  item/lot, pallet, carton, and unit totals.
- Each approved item/lot/source-pallet allocation SHALL have a physical-match
  checkbox. Confirm Dispatch SHALL remain disabled until every displayed line
  is checked. Dispatch quantities are read-only. A mismatch blocks dispatch
  and directs the operator to the correction and Supervisor reapproval path.
- The server SHALL validate submitted checked allocation IDs against the
  complete current picked allocation snapshot, then revalidate `for_dispatch`,
  current Supervisor approval, allocation readiness, expiry requirements, and
  unresolved exceptions inside the existing atomic, idempotent dispatch
  transaction. Client checks SHALL not alter quantities or authorize posting.
- Successful confirmation SHALL keep the existing transaction's dispatcher,
  timestamp, quantity, inventory, pallet movement, ledger, and archive
  behavior. No QR or stock schema/data migration is needed for this UI change.
- An expired or inactive commitment SHALL override the approved badge, disable
  physical checks and dispatch confirmation, and leave the ready Dispatch Queue
  instead of appearing dispatchable.
- The compact page SHALL retain a Back/breadcrumb link to Dispatch Queue and
  show success only after the server confirms the atomic dispatch.

Guidance reviewed: current Apple HIG Lists and Tables, Feedback, Buttons, and
Toggles (checkbox semantics); local `ui-ux-pro-max`; WIMS floor design plan.
Use concise scan-friendly rows, visible status text, accessible checkbox labels,
and responsive touch targets as web patterns; no Apple-platform conformance is
claimed.

Product Owner approval: User, explicit implementation request, 2026-12-26.
Second approval: System standing technical approval convention, 2026-12-26.

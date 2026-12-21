# Outgoing Withdrawal & Two-Stage Commitment — Requirements
> **Current pallet-only contract (2026-12-17):** Physical cartons have no individual IDs, QR codes, labels, or scan workflow. Current operations identify a physical pallet by its Pallet ID QR and record carton quantities by item, lot, and location. Any older carton-identity or carton-scan language below is superseded and must not be implemented; retain deployed historical fields and audit data only.


Status: Approved
Updated: 2026-11-04 (DRA import implementation contract; approval unchanged)

## Approved pallet-based picking and dispatch amendment — 2026-12-15

See [`../23-carton-level-traceability/requirements.md`](../23-carton-level-traceability/requirements.md). Stage 1 retains FIFO/FEFO and commitment authority while linking reserved quantities to source Pallet IDs and locations. Picking records observed quantities without scanning. Dispatch scans each frozen outbound Pallet ID manifest and attests item/lot quantities before finalizing the commitment.

## 1. Purpose and scope

This feature governs outbound withdrawal from the **Stock View** (Master Inventory) surface through FIFO/FEFO allocation, pick-list generation, commitment, physical picking/dispatch scan, inventory decrement, and handoff to priced **Delivery Receipt / Acknowledgement Receipt** documents.

The core safety rule is two-stage commitment:
- **Stage 1 — commitment:** reserve eligible stock and create the operational `pick_list`; inventory remains physically on hand and is not decremented.
- **Stage 2 — physical dispatch confirmation:** verify outbound Pallet ID and manifest observations at `/pick-lists/[id]/dispatch`, decrement inventory, release reservation, write immutable pick transaction, and produce priced Delivery Receipt / Acknowledgement Receipt.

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
- **Warehouse staff** — reviews/approves at `/pick-lists/[id]/pick`, executes source-pallet work at `/pick-lists/[id]/pick-work`, and verifies/dispatches at `/pick-lists/[id]/dispatch` using portrait handheld screens.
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
3. The user SHALL review the draft in a table-like queue before generation. Removing or editing a draft line changes only the draft; it does not reserve stock.
4. **Generate Pick List** SHALL validate and commit every draft line atomically into one `pick_list`. It SHALL either reserve all lines and create one document number, or reserve none.
5. On a successful commitment, the system SHALL create the operational pick-list PDF from the committed snapshot and expose it for preview/download/print. A PDF failure must surface document attention without reversing the committed pick list.
6. The command SHALL validate active item references, Organization/Inventory Model scope, UOM, and SPQ rules.
7. The command SHALL refuse allocation if `item_code_is_provisional` is true for any requested line, displaying a 3-component error (**What happened**, **Why it failed**, **Next Action / Solution**).
8. **DRA Document Parsing (Excel & PDF)**: The system SHALL offer an optional Delivery Release Advice (DRA) import in Excel (`.xlsx`, `.xls`, `.csv`) and PDF (`.pdf`) formats prior to pick list generation. The parser SHALL identify/map the requesting Organization first using a trusted Organization code or approved alias, then derive or request confirmation of the Inventory Model and role. It SHALL extract requested item codes (`item_code` / `customer_item_code`) and requested box/unit quantities, match them against available inventory balances (`qty_remaining - qty_committed`), auto-suggest FIFO/FEFO lot/location allocations, and present a pre-commitment preview queue highlighting any stock shortages or provisional items for review. Ambiguous or unmatched Organization references SHALL block generation until reviewed.

#### R1.8 implementation contract (2026-11-04)

- Import reviews every extracted source row before applying it to the browser-local draft. Unmatched, ambiguous, invalid, and zero-quantity rows remain visible until corrected or explicitly excluded; no partial row set is silently accepted.
- Excel/CSV review supports worksheet selection, the header row, and explicit source-column mappings. Searchable PDFs use text extraction; scanned image PDFs require a searchable PDF or Excel/CSV copy. Uploads are limited to 10 MB.
- Review confirms the requesting Organization, its Inventory Model, and the model-specific recipient. Unknown or changed recipient text clears an incompatible suggestion. A requesting-Organization mismatch requires an explicit acknowledgement before applying the import.
- Only a unique exact or canonical item-code match may be selected automatically. Uncertain or description-only matches require manual item selection. Customer item code remains editable, is limited to 100 characters, and conflicting references for the same item must be reconciled, excluded, or placed on separate pick lists.
- Quantities distinguish boxes/cartons from base units and use enrolled SPQ for conversion. Conflicts with the document's box count, quantity, or SPQ require correction acknowledgement. Repeated demand is allocated cumulatively using FIFO/FEFO; shortages retain the requested quantity and block generation until resolved.
- Applying an import requires confirmation before replacing an existing draft. Parsing and review never reserve stock or decrement inventory; the existing Stage 1 commitment remains authoritative.

### R2. FIFO/FEFO allocation & Stage 1 commitment

1. Allocation considers only lots with `status = 'available'`.
2. FEFO applies to perishable items, FIFO to non-perishable items.
2a. The plan SHALL assign one FIFO rank per recorded receipt calendar date, or one FEFO rank per expiry calendar date. Distinct lots within a rank remain separate and ordered by the recorded receipt timestamp/sequence and stable lot-number/ID tie-breaker; locations remain nested within their lot and follow the configured pick sequence or stable location-label fallback. The pick-list draft and DRA preview SHALL show the same rank → lot → location hierarchy. Locations SHALL be selectable with editable box quantities inside that hierarchy. Repeated business lot numbers within a rank SHALL share one visual card while every stock allocation retains its exact internal lot/location/balance identity.
3. If allocation bypasses FIFO/FEFO, the system SHALL block generation and route an override request to `09-approval-queue`.
4. Stage 1 commitment atomically reserves stock and increments `qty_committed` without decrementing `qty_remaining`.
5. The creation UI SHALL show the recommended FIFO/FEFO source by default and offer an explicit **Choose another pallet** path. An alternate selection requires a reason, identifies one exact lot/location/quantity/version, and remains unreserved until another authorized actor approves it.
6. An approved override SHALL be consumable once only. Pick-list generation SHALL reject an expired, changed, mismatched, self-approved, or already-consumed decision.

### R3. Physical picking and Stage 2 dispatch confirmation

1. Pick-list generation creates an `allocated` list. `/pick` is review and approval; `/pick-work` is the manual source-pallet quantity checklist; `/dispatch` builds and verifies outbound pallets.
2. The review screen SHALL show Customer Part Number beside internal Item Code, description beneath, and committed FIFO/FEFO lots and locations. Approval does not decrement inventory and does not mean physical picking is complete.
3. The picker records actual carton quantities and condition for each reserved source Pallet ID and location. No scan is required during picking. A short or damaged observation preserves open demand and blocks completion until supervisor-authorized recovery is resolved.
4. Picked quantities may be split across multiple outbound pallets. Each outbound Pallet ID SHALL have its own frozen manifest of item-scoped lot quantities and source allocations. One source allocation may contribute to multiple manifests if assigned carton totals are conserved.
5. Dispatch SHALL scan each outbound Pallet ID against the current pick list, then record observed carton count, unit quantity, and condition for every item/lot row. Unknown, cross-list, missing, extra, damaged, or mismatched counts block dispatch and require an auditable recount or disposition.
6. Final dispatch SHALL revalidate source allocations, outbound manifests, observations, commitment balances, and expiry rules, then consume inventory and release the reservation exactly once in one transaction.
7. A lot stored in multiple locations remains separate in FIFO/FEFO allocation rows. Each row keeps its location and source Pallet ID through picking and outbound manifest assignment.

### R4. Visual design & touch target enforcement

1. Floor screens (`/pick-lists/[id]/pick-work`, `/pick-lists/[id]/dispatch`) enforce 64px full-width primary CTAs in the bottom third thumb zone, 56px default controls, 16px minimum font size, and zero glassmorphism. `/pick-lists/[id]/pick` remains the approval/review screen.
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
- [x] Superseded 2026-12-17: Stage 1 reserves aggregate carton quantity by item-scoped lot, location, and source Pallet ID. No physical carton identity is allocated.
- [x] Current pallet-only dispatch confirmation: scan each outbound Pallet ID, then attest the frozen manifest's item/lot carton quantities and condition. Picking does not scan source pallets or cartons; location and source Pallet ID are reserved allocation evidence.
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

## Superseded allocation evidence amendment

Current pick allocations are quantity reservations by item-scoped lot,
location, and source Pallet ID. Picking records a quantity attestation without
a scan. Dispatch verifies the outbound pallet ID and its frozen manifest.
Earlier implementation details in this section have been retired; current
requirements are defined in R3 and the 2026-12-17 pallet-only amendment.

## Approved amendment — source-specific outbound discrepancy recount (2026-12-21)

1. A missing, damaged, wrong, or extra outbound item/lot count SHALL open a durable discrepancy linked to the exact frozen manifest line and exact manifest source/allocation. It SHALL preserve the source Pallet ID, pallet-content ID, source location, expected cartons/base quantity, observed cartons/base quantity, actor, timestamp, reason, and allocation version.
2. Aggregate item/lot count evidence SHALL NOT close a source discrepancy. A recount SHALL be recorded against the same source allocation and physical pallet content; changed counts require a reason and append-only event history.
3. Resolution SHALL require a distinct `pick_recovery.approve` actor. Count, recount, or approval alone SHALL NOT mutate source stock. One atomic online transaction SHALL revalidate and reconcile source content, allocation reservation, physical observation, and demand before resolving the case.
4. Alternate recovery SHALL identify an exact item/lot/location/source Pallet ID allocation, follow the approved FIFO/FEFO order, and require independent approval before reservation. Unidentified extra stock SHALL remain blocked until its provenance is verified; it SHALL NOT be added to the manifest or inventory by counting alone.
5. A stale version, concurrent recount/dispatch, mismatched provenance, or retry with a different operation request SHALL leave the discrepancy open and all stock/reservation quantities unchanged. A repeated idempotency key SHALL return the original confirmed result.

Approval: Product Owner User, explicit request in conversation, 2026-12-21; second approver System standing approval convention. Runtime, PostgreSQL/RLS, concurrency, rollback, and production migration verification remain open.

## Material expiry policy amendment (2026-11-04)

Status: Approved

The [Material expiry policy amendment](../00-steering/material-expiry-policy-amendment.md) R1–R8 and D1–D5 is incorporated into this feature's requirements/design/tasks. Product Owner explicitly approved implementation on 2026-11-04; System supplies the second specification sign-off under the standing convention after design reconciliation. Canonical storage/state/security choices are in `01`/`02`. Runtime implementation and verification remain separately tracked; approval is not a claim that tests or deployment passed.

Use the shared expiry predicate for manual and DRA allocation; record exact-lot acknowledgements, revalidate at dispatch, and provide reviewed replacement/shortage recovery for affected reservations.

The linked approved amendment governs this feature's expiry behavior. Its specification sign-offs authorize implementation; applicable unit, real-Postgres, security, integration and E2E checks remain mandatory before implementation completion is claimed.

## Reconciled amendments — picking by position and breakout (2026-12-10)

Reconciled 2026-12-10 from approved amendments. Approval recorded in `00-steering/revision-log.md` (2026-12-10 approval entries). Open questions inside each amendment remain open.

Sources: `23` pallet, position, and label amendments.

- **Picks direct to a storage position**. Record source Pallet ID, location, item/lot, and quantity; picking does not scan.
- **Partial picks break out digitally.** Record the source Pallet ID, location, item/lot, quantity, and event while preserving pallet provenance. Any newly formed physical pallet receives its own Pallet ID.
- **Quarantined stock is never picked** (R-IN-9).
- **Dispatch** scans outbound Pallet IDs and compares physical item/lot quantities with each frozen manifest.

## Decisions — partial-pick proof and short-count approval (2026-12-10)

Decision recorded 2026-12-10 (Product Owner, in conversation).

- **D-PK1 Proof level.** Physical pick evidence records Pallet ID, item-scoped lot, storage location, quantity, condition, actor, time, and reason. Dispatch adds a Pallet ID scan and per-manifest item/lot count attestation.
- **D-PK2 Short counts.** When a stop is short, the stop is marked short and the system shows the quantity still missing. Alternate pallets are proposed in FIFO/FEFO order. A picker cannot use an alternate pallet until a supervisor approves it. The request goes through the approval queue (`09`). The line stays open until the request is approved or rejected. It is never committed or dispatched with a shortfall.

## Approved amendment — pallet-only pick/dispatch, CRUD, and pause (2026-12-17)

This amendment supersedes all earlier requirements that create, reserve, display, or scan a physical carton ID/QR for current receiving, picking, or dispatch. Historical carton records may remain for audit and migration compatibility. A new physical handling identity is one unique ID-only Pallet ID QR per pallet; lot numbers and lot QR features remain separate. The existing `/pick` route remains approval/review; source-pallet execution is `/pick-work`, followed by manifest verification and dispatch at `/dispatch`.

1. The Customer Part Number SHALL be the primary visible demand identifier, with the internal Item Code adjacent and the item description as supporting context. Each demand line SHALL retain its item ID and allocate its requested quantity by FIFO/FEFO item-scoped lot, storage location, source Pallet ID, carton count, and base-unit quantity. One demand line may draw from several lots, locations, and source pallets; each allocation remains distinct and auditable.
2. The floor sequence SHALL be Review & Approve → Pick source pallets → Resolve exceptions → Build outbound pallet manifests → Verify and dispatch. After approval, the primary action opens the first eligible source-pallet stop. The user is not required to discover picking from a dispatch screen.
3. A source stop SHALL identify the expected Customer Part Number, Item Code, description, lot, location, reserved source Pallet ID, and allocated quantity. Picking SHALL NOT require scanning a pallet, location, item, or carton. The operator follows the reservation checklist and records the actual whole-carton count and condition. The server records actor, timestamp, expected quantity, actual quantity, outcome, and reason in one authorized transaction.
4. A partial pick SHALL consume only the attested quantity from the source pallet and preserve the exact source remainder and its position. A short, damaged, wrong-item/lot, or mismatch observation SHALL preserve the missing demand and block completion. Alternate stock is proposed in FIFO/FEFO order and cannot be used until a supervisor approves the exact item/lot/location/Pallet ID/quantity once through Spec 09. Rejection leaves the demand open. No physical carton label or scan is introduced for breakout; a physically separated remainder receives a new child Pallet ID before it is moved.
5. Confirmed allocation rows may be grouped into one or more outbound pallets. Each physical outbound pallet SHALL have a unique ID-only Pallet QR and a frozen manifest whose rows retain customer item code, item, item-scoped lot, source location/Pallet ID, carton count, and quantity. After scanning the outbound Pallet ID, the operator attests each item/lot count against the manifest. Missing, extra, or damaged quantity creates a blocked discrepancy; the system SHALL not label an unobserved manifest as physically matched.
6. Every outbound pallet SHALL have a printable/reprintable 2 × 2 inch label encoding only its Pallet ID. A printed label does not itself verify contents or dispatch. Label reprints retain the same pallet identity and are auditable.
7. Final dispatch SHALL revalidate every demand/allocation/manifest/attestation and atomically consume exact stock, release reservations, append inventory transactions and pallet events, finalize the priced document snapshot, and transition the pick list once. A failed check or retry SHALL not double-decrement inventory.
8. Pick-list CRUD SHALL be state-aware: authorized users can create and read lists; edit drafts directly; revise committed but not yet picked allocations only through an atomic versioned reallocation; and cancel work through an audited transition that reconciles physical stock and releases remaining reservations. Deletion SHALL never hard-delete a committed workflow or audit event. Outbound manifests can be created, reviewed, revised, or voided before final dispatch; dispatched manifests and inventory transactions are immutable. Post-dispatch corrections use linked compensating transactions.
9. Authorized users SHALL be able to pause and resume in-progress picking and pre-commit dispatch. Pause records actor, timestamp, reason, stage, and completed progress; it blocks further mutations and **retains reservations until resumed or cancelled**. Resume rechecks authorization, reservation/version, lot expiry, pallet contents/location, unresolved exceptions, and outbound manifest parity. Failed revalidation keeps the work paused and presents the required resolution. Final atomic dispatch cannot be paused after commit.
10. Mobile floor screens SHALL reflow to a single-column, no-horizontal-scroll layout; expose labeled controls and manual quantity entry; keep focus and status feedback accessible; provide non-color-only states and touch targets of at least 44 × 44 CSS pixels (with the primary floor action following the 64-pixel steering target). Dispatch scans only the outbound Pallet ID QR. Apply the UI design plan and reviewed Apple HIG topics using accessible web patterns; do not claim Apple-platform conformance.

## Approved clarification — DRA demand, FIFO location split, and advisory route (2026-12-17)

- DRA import supplies carton demand by Customer Part Number; it does not choose lots or locations. The system maps the Customer Part Number to the internal Item Code, verifies the requested carton quantity against SPQ, then applies FIFO/FEFO to select lots. Within each selected lot, it allocates the needed cartons across that lot's available locations and source pallets before moving to the next eligible lot.
- The floor view keeps Customer Part Number and Item Code adjacent, with item description beneath. It shows each planned FIFO lot/location/source-pallet quantity; the picker records actual carton quantities manually against the reservation.
- Pallet and location QR scanning do not occur during picking. The location is shown by its stored name/code and may be visually confirmed; no physical location QR is assumed. Dispatch scans the outbound Pallet ID QR and verifies the pallet's frozen item/lot manifest and physical quantities.
- A map-based route suggestion groups work by location and orders mapped stops by map proximity. The route is advisory: pickers can complete stops in any order, and a persistent checklist reports saved progress. Unmapped stops remain available in the checklist. No completion state is inferred before the server confirms the quantity record.
- HIG feedback uses in-context progress and polite status announcements for saved work, with inline actionable errors. Alerts are reserved for critical decisions; routine route changes and out-of-sequence visits do not interrupt work.

Product Owner approval: User, 2026-12-17. Second approval: System standing approval convention, 2026-12-17.

### Amendment sign-off

- Product Owner: User, explicit approval in conversation, 2026-12-17.
- Second approver: System standing approval convention, 2026-12-17.


## Shared Storage position read contract amendment (2026-12-18)

Pick availability and source-location displays MUST account for every active
Pallet ID at a shared Storage position. A position may hold multiple pallets
only under the approved per-position count, effective CBM, weight, dimensions,
and stacking limits in `specs/00-steering/storage-position-shared-pallet-capacity-amendment-2026-12-18.md`.
Inventory quantities remain sourced from lot-location balances; pallet counts
are sourced from distinct original Pallet IDs, never allocation-row count.

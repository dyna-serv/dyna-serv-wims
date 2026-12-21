# Pallet-Only Warehouse Workflow, Screen Flow, and CRUD Proposal

**Status:** Approved for implementation by the Product Owner on 2026-12-17. Receiving changes already in progress remain in place; picking, dispatch, migration, inventory, and data-contract work now follow this approved operating contract and its reconciled feature specs.

**Decision captured:** The WRR is expected-stock-by-item-code. Physical pallet composition is determined at actual receiving. One Pallet ID QR identifies each physical pallet. There are no physical carton QR labels or scans. Internal digital inventory-unit rows may remain for quantity reconciliation and server-side reservation, but no carton QR ID is exposed or required.

## 1. The organizing model

There are two related but different ways to look at stock:

- **Item-first view:** Which customer item code is needed, which lots satisfy it, and where those lots are stored? This is the main Stock View and pick-list workflow.
- **Pallet-first view:** What is physically on this pallet, where is it, which WRR created it, and what has happened to it? This is the Pallets register and pallet detail.

Neither view replaces the other. Every inventory balance must reconcile across the item/lot/location ledger and its active pallet contents. A physical pallet is at one location at a time. Its contents can include multiple item/lot rows, and one item/lot can be distributed across multiple pallets and locations.

### Identity and quantity rules

| Concept | Business meaning | System record / identifier | QR behavior |
| --- | --- | --- | --- |
| Customer item code | Customer-facing item identity and primary pick-list demand key | Immutable snapshot on pick-list demand row, resolved to internal `item_id` | Not a pallet label |
| WRR line | Expected quantity for an item code before arrival | `wrr_items`; expected base-unit quantity with SPQ/UOM conversion | No Pallet ID assigned at WRR creation |
| Lot | Item/owner-scoped stock batch | Internal `lot_id`; lot number is display text and may repeat across items | No carton QR. Existing lot-code behavior is a separate barcode contract |
| Pallet | Physical handling unit | `pallets.pallet_id`; stable, unique, never reused | One ID-only QR per physical pallet |
| Pallet manifest row | Item, lot, carton count, base quantity, WRR provenance on a pallet | `pallet_contents` | Loaded from the database when the Pallet ID is scanned |
| Internal inventory unit | Optional per-carton digital accounting/reservation row | Internal UUID in `inventory_units`; not a physical barcode identity | No visible or scannable Carton ID |
| Pick allocation | Demand quantity sourced from a specific lot/location/pallet | Child allocation linked to the customer-code demand row and internal IDs | Pallet scan provides source-unit evidence; quantity is confirmed by the operator |
| Outbound pallet | Picked quantities grouped for dispatch | Pallet record and frozen manifest linked to pick allocations | One Pallet ID QR per outbound pallet |

**Lot-number rule:** A lot-number string is not globally unique. It may appear on different item codes or owners. Allocation, availability, and audit use `lot_id` with its item/owner context. Never merge rows just because their printed lot text matches.

**Pallet QR payload:** Encode only the Pallet ID. Do not embed item, lot, quantity, location, WRR, or mutable contents. The scan resolves the current pallet and manifest from the server, so partial picks and authorized content changes do not require a new label. A child physical pallet gets a new Pallet ID and a parent link. Moving the same intact pallet preserves its ID.

## 2. Where pallet IDs and contents live

Use the existing pallet model rather than inventing a “pallet group” as another inventory table:

| Data | Owning record | Lifecycle |
| --- | --- | --- |
| Generated Pallet ID | `receiving_pallet_drafts.pallet_id` while staged; same ID becomes `pallets.pallet_id` on successful commit | Server-generated after the physical grouping and destination are finalized; never client-chosen or reused |
| Draft contents | `receiving_pallet_draft_contents` | Editable while staged; tied to exact WRR line, item, lot text, carton count, quantity, and SPQ snapshot |
| Committed/current contents | `pallet_contents` | One row per pallet + WRR line + item-scoped lot; changes only through authorized receiving, split, transfer, pick, dispatch, or reconciliation commands |
| Current location | `pallets.location_id` and the authoritative location/lot quantity balance | One active location for each physical pallet; changed only by a committed movement |
| Physical pallet history | `pallet_events` plus immutable inventory transactions/audit events | Append-only; records actor, event, time, source/destination, quantities, references, and reason |
| Digital carton accounting | `inventory_units` internal UUID rows if retained by the approved ledger model | Server-only reconciliation/reservation detail; no physical carton QR, printable carton ID, or scan requirement |

The QR image itself is rendered from `pallets.pallet_id` when printing or reprinting. The Pallet ID is the stored identity; the QR is a representation of it, not a separate database entity. A reprint logs actor/time and reuses the same ID. Staged drafts that are cancelled keep their issued ID as retired history; an ID is never reused.

### Inventory navigation recommendation

Add a **Pallets** tab/register within Master Inventory. Do not add a separate “Pallet Groups” master-data area, hide pallet identity in a lot dropdown, or make a modal the only route to pallet records.

- **Stock View stays item-first:** customer/internal item code → lot → location → pallets and available quantity. Expanding a lot/location shows the Pallet IDs and each pallet's contribution.
- **Pallets tab is pallet-first:** search/filter all active and historical pallets, including mixed pallets whose rows would otherwise be scattered across several item/lot groups.
- **Pallet detail is a durable route** (the repo's proposed route is `/inventory/pallets/[pallet_id]`). A desktop drawer may provide quick inspection, but the detail route is canonical and becomes a full-screen page on handhelds.
- **Item detail modal is a summary/drill-down only:** show a “Pallets at these locations” section with counts and links. Keep full manifests, lineage, reprint, split, move, and history on pallet detail.
- **Lot dropdown is for lot selection:** searchable suggestions show item code, lot number, expiry/received date, and available quantity by location/pallet. It is not the pallet directory and must not contain a confusing list of pallet QR codes as lot choices.
- Existing Lot QR is a distinct lot-level identifier; do not treat it as a pallet or carton label. Retain or revise it only under its owning barcode contract.

## 3. End-to-end workflow

### A0. One-time turnover migration and opening pallets

Include pallet creation as a **Palletize** tab inside each migration batch review. It should not be global navigation and should not be part of WRR creation. This keeps opening-stock palletization tied to its source workbook, physical count, approver, and reconciliation report.

1. Upload the authoritative opening-stock workbook and keep the batch staged. For the current UBoT profile, `Location Matrix` remains opening-stock authority and `Inventory` remains a check source.
2. Resolve item codes, owner/model, item-scoped lots, exact rack-slot locations, UOM/SPQ, and source-row links. Unmatched data stays in review; do not invent missing IDs or values.
3. Physically count current stock by item, lot, and exact rack location. The Palletize tab shows each opening balance with its source row, physical count, and quantity still unassigned to a pallet.
4. Build a manifest for each real physical pallet. A pallet may contain several item/lot rows; one item/lot/location balance may be split across multiple pallets. The assigned manifest total must equal the counted amount.
5. Assign each pallet to one exact location. If goods are physically loose and cannot reasonably be palletized during cutover, retain them as an explicitly supported loose location balance; never invent a virtual pallet to make totals fit.
6. Once each manifest and destination are final, issue and print one Pallet ID QR per physical pallet. Scan the Pallet ID and location to verify the label-to-stock mapping. This creates no receiving or WRR transaction.
7. Reconcile the source opening totals, physical counts, and sum of pallet manifests per item + lot + location. Correct or explicitly resolve every variance. Unassigned quantities and blocking issues prevent approval.
8. Approve and commit opening balances, pallet records/manifests, source links, and migration transactions together. Use an idempotent all-or-none transaction. Do not create synthetic WRRs to satisfy a pallet-content foreign key; add explicit migration provenance to the pallet-content model.
9. After cutover, use normal WIMS workflows. The workbook becomes reference evidence, not a live synchronization source.

**Migration Palletize loop:** select source balance → verify item/lot and physical count → assign quantity to a pallet manifest → select exact rack location → repeat until assigned or explicitly held as loose/unresolved → print/scan Pallet ID → reconcile → approve.

This is reasonable when the warehouse can physically count and identify each pallet. It does not require repalletizing stock that is already safely arranged; record the physical handling units that really exist. Where practical, group one item/lot per pallet to simplify FIFO picking. Mixed pallets remain supported through separate manifest rows.

### A. Create and stage the WRR — expected item lines, no pallet assumptions

1. Select the source Organization; the system resolves its receiving relationship/Inventory Model.
2. Add expected lines by item code, customer item code where supplied, lot reference where known, expected base-unit quantity, UOM, SPQ snapshot, and document references.
3. Importing CIPL data fills a review draft. The operator confirms item-code matching, lot text, quantity/UOM conversion, and discrepancies before staging.
4. Show expected quantity in the entered/base UOM and derived carton count separately. The WRR records expected shipment content; it does not decide how many physical pallets arrive.
5. A staged WRR creates no available stock, Pallet IDs, location reservations, or inventory transactions.

**WRR loop:** each expected item/lot line is unresolved → reviewed → staged. Correct, explicitly exclude, or flag each bad import row; never silently discard it.

### B. Start actual receiving and inspect what arrived

1. Open the staged WRR from Work Queue and start the receiving session.
2. Review expected lines by item code. Enter actual received item/lot and count after viewing the physical shipment. Preserve expected and actual independently.
3. Record damaged/inspection quantities separately from accepted-to-store quantities. Inspection stock is quarantined and unavailable until disposition.
4. If the actual item code is unknown or ambiguous, stop that row for authorized enrollment/mapping. Do not silently map by description.
5. Compare totals to the WRR by item code and item-scoped lot. The operator records observations; an authorized supervisor resolves over/short/damaged variances.

### C. Build actual pallet manifests

The pallet builder follows what is physically on the dock, not the WRR line structure:

1. Create a draft for each physical pallet or independently handled pallet unit.
2. Add one or more content rows. Each row selects an expected WRR line/item code, actual lot, carton count, and UOM/SPQ-derived base quantity.
3. One WRR line can be split across many physical pallets. A physical pallet can combine rows from many WRR lines, item codes, and lots.
4. A searchable item/lot combobox suggests only compatible lines/lots and shows item code in every lot result. Entering a duplicate lot-number string for another item creates a separate item-scoped lot resolution, not a merge.
5. Show per-line allocated/remaining quantities and a WRR reconciliation strip. `Remaining = expected - accepted allocation`; overage is a separate discrepancy, not a negative remainder.
6. Verify conservation: sum of staged pallet content rows + explicit missing/rejected/inspection dispositions equals the actual received quantity; expected-vs-actual variance remains visible.

**Pallet builder loop:** add content row → enter carton count → show converted base units/CBM → update remaining-by-WRR-line → repeat until the physical pallet is represented. Edit/remove rows only while the pallet is staged; each edit recalculates all affected totals.

### D. Assign locations and split physical pallets

1. Assign one destination to each final physical pallet. The location autosuggest searches by code/name and shows type, active status, occupancy, remaining CBM/capacity, and eligibility.
2. Capacity refreshes while the page is open and is rechecked by the server at commit.
3. If contents need different storage positions, use a split planner to move selected item/lot quantities into separate child physical pallet drafts. Show before/after counts and verify each item/lot quantity is conserved.
4. Every child pallet represents a real separately handled physical unit and gets its own Pallet ID. Preserve the original/parent pallet link. Never make one active pallet appear at multiple locations.
5. If the physical pallet stays together but contains multiple item/lot rows, keep one Pallet ID and one destination.
6. If loose cartons are stored without a pallet, record them as item/lot location quantities with pallet ancestry where known; do not create a fictitious Pallet ID for loose stock and do not claim carton-level scan traceability.

### E. Generate and apply the Pallet ID QR

1. Once pallet contents and destination are finalized, the server issues the stable Pallet ID and stores it on the staged receiving draft.
2. Render a 2×2 inch label with ID-only QR payload and human-readable Pallet ID; show a compact item/lot/count summary as print text only where legible and safe for mixed contents.
3. Print, attach, and visually inspect the label. The QR does not encode the summary.
4. Reprinting uses the same Pallet ID, is watermarked as a reprint, and adds a reprint event. Printer failure leaves the staged draft intact; it does not post stock.
5. If the pallet contents change before storage confirmation, update the staged manifest under the same draft and revalidate the WRR/capacity. The QR remains valid because it only identifies the pallet. If the physical pallet is actually split into children, retire the parent draft and issue distinct IDs for child units.

### F. Scan and confirm putaway — atomic stock posting

1. Scan the labeled Pallet ID. Resolve the expected draft, WRR, manifest, and assigned destination from the server.
2. Scan the assigned location label. The UI must make the expected and scanned Pallet ID/location explicit before commit.
3. Confirm physical presence and the manifest count. Pallet scan is evidence for the handling unit; carton quantity is an operator count, not a carton QR scan.
4. The server rechecks authorization, expected/actual/discrepancy state, item/lot identity, SPQ conversion, exact pallet contents, location eligibility/capacity/occupancy, idempotency, and current versions in one transaction.
5. On success, atomically create/activate the Pallet record, post `pallet_contents`, update lot/location balances and internal unit rows if used, write inventory transactions and pallet events, and mark the draft committed. Stock becomes available only after this succeeds.
6. On timeout/retry, the same idempotency key returns the original result; it never posts the pallet twice.

**Placement loop:** one finalized pallet → scan Pallet ID → scan assigned location → attest → commit → show confirmed outcome and next pallet. Repeat until every received pallet and every variance/disposition is reconciled.

### G. Master Inventory, pallet CRUD, and audit views

The pallet record is created by an authorized workflow command, not generic form CRUD.

| Action | Allowed behavior |
| --- | --- |
| Create | Create a staged pallet from actual receiving contents; assign server-issued ID after destination/grouping are ready |
| Read/search | Search Pallet ID, item/customer code in manifest, lot, location, WRR, status, received date, parent/child ID |
| Update staged | Edit staged contents/location before commit; validate conservation and write draft revision/actor history |
| Update active | No direct edit. Use split, combine (only if approved), transfer, pick, dispatch, inspection, or reconciliation command |
| Delete | Never delete a Pallet ID or posted stock. Cancel a staged draft; retain retired ID and reason |
| Reprint | Same ID, watermark, audit event; no inventory change |
| Split | Create child physical pallet IDs, conserve every content row, close parent as split/historical; never count parent with children |
| Transfer | Scan source location and Pallet ID, choose/scan eligible destination, commit location change and movement event; same Pallet ID |
| Reconcile | Count actual item/lot quantities under scanned pallet/location; post reviewed adjustment transaction and append event; do not edit old transaction |

Pallet detail should show current manifest, current location, WRR and source documents, contents grouped by item code and lot, carton count and base quantity, SPQ snapshot, parent/child chain, status, recent pick/transfer/inspection history, and a time-ordered event log. Sensitive price fields do not belong on floor inventory screens.

### H. Build the pick list — customer item code remains the demand identity

1. Start a pick-list draft from Stock View or an approved demand import.
2. Enter one demand line per customer item code and requested quantity. Keep the customer's code as the primary visible and immutable business identifier on the list and its documents. Resolve it to one internal `item_id` and capture a snapshot; an ambiguous mapping blocks allocation.
3. Show the previous flow hierarchy beneath each demand line:

   **Customer item code → FIFO/FEFO rank → lot → location → source Pallet ID → available cartons/units**

4. Auto-allocate earliest eligible lots first. For perishable items use FEFO; otherwise use FIFO. Within the selected lot, follow configured location pick sequence, then list pallets and available quantities at each location.
5. A lot may have multiple location balances and multiple pallets. Each source row remains separate by internal item, `lot_id`, location, pallet, and allocated quantity, even if customer item code or printed lot text repeats.
6. Let the operator review/edit draft allocations within policy. An out-of-sequence source requires a reason and supervisor approval where policy says so; do not silently skip older eligible stock.
7. Stage 1 commit validates all rows and reserves the full demand atomically. If stock is short, retain the full requested quantity and show the shortage; do not silently shrink or substitute. Reservations may use internal `inventory_units` UUIDs server-side if that is required by the current ledger, but no Carton ID is shown or scanned.
8. Freeze the customer item code, requested quantity, item, lot/location/pallet allocations, pricing snapshots, and proof/attestation contract on the committed document.

**Lot/location allocation example:** `CUST-PN-44` asks for 80 cartons. FIFO Lot A has 25 at Location 01 across Pallets P1/P2 and 20 at Location 02 on P3. Lot B has 35 at Location 04 on P4. The generated allocation keeps three/four source rows under the one customer-code demand line, depending on actual pallet distribution. A repeated lot-number string under another item code remains a different lot.

### I. To Pick review and floor picking

1. To Pick is a supervisor/reviewer queue. Review customer item code, demand, lot/location/pallet allocations, totals, exceptions, and reserved quantity. Review/Approve is not a scan and does not decrement stock.
2. Build floor stops grouped by location and Pallet ID, while preserving each underlying pick allocation row. Each stop shows customer item code first, then internal item description, lot, source pallet, and count to take.
3. At each stop, scan the source location and Pallet ID. The system confirms that this pallet contains the assigned item/lot and reserved quantity.
4. Enter/confirm the actual carton count picked. If the pallet contains multiple items/lots, the operator selects only the assigned line(s) and the server checks each manifest allocation.
5. For a partial pick, preserve the unpicked remainder on the source pallet. If the physical stock is separated into a new independently handled pallet, create a child pallet with new Pallet ID and source link; do not duplicate the quantity.
6. Picked quantities are grouped onto one or more outbound pallet IDs. Each manifest row references customer item code demand line, internal item, exact lot/location/source pallet allocation, and quantity.
7. Short count: keep the line incomplete, record found/missing quantity and reason, and request an alternate source in FIFO/FEFO order. A supervisor approves a specific alternate pallet/quantity before the picker proceeds. Never dispatch an unresolved short line.

### J. Pack and dispatch

1. To Dispatch shows outbound Pallet IDs and their frozen manifests. One outbound pallet can contain several customer item codes, lots, and source allocations; every row remains individually visible.
2. Scan each outbound Pallet ID. Validate that the ID belongs to the active pick list and that the manifest matches committed quantities, source lots, approved substitutions, and pick completion state.
3. Show verified rows and outstanding exceptions. The Pallet ID scan plus operator attestation verifies the handling unit and manifest; it is not proof that each individual carton was scanned.
4. Confirm Dispatch once. In one transaction, consume the exact reservations/quantities, decrement aggregate availability, transition retained internal unit rows if used, write immutable pick/dispatch transactions and pallet events, and mark outbound pallets consumed/dispatched.
5. Generate the priced acknowledgement/delivery receipt from the committed snapshot. A document-generation failure does not undo dispatch; show confirmed dispatch and a retry action for the document.
6. Duplicate, stale, unassigned, wrong-list, or manifest-mismatch Pallet IDs are rejected without a balance change. Timeout retries return the original dispatch result.

### K. Post-receipt transfers, inspection, and cycle counts

- **Whole pallet move:** scan source location and Pallet ID; choose and scan an eligible destination; confirm; atomically update location and append a movement event. Pallet ID remains unchanged.
- **Pallet split:** scan source location and Pallet ID; allocate item/lot quantities to child pallets/destinations; validate capacity and conservation; create child IDs/parent links; close parent as non-active; commit once.
- **Inspection:** open an inspection case by lot group and pallet/source location. Record sample quantity, findings, and disposition; quarantine/release/reject quantities transactionally. No carton QR label or scan.
- **Cycle count:** scan Pallet ID and location, count each item/lot manifest row, compare with book quantity, and submit variance. Supervisor reviews material variances; approved adjustment is a new transaction with reason and before/after values.
- **Reconciliation:** compare WRR expected lines to committed pallet manifests and exceptions, then compare pallet manifests to lot/location balances and internal unit quantities. The same unit/quantity must never be counted at both parent and child or both source and outbound pallet.

## 4. Screen and component plan

All screens inherit the existing Dyna-Serv mobile-first visual system and approved workflow copy. Floor actions use one clear primary action, readable 16px-or-larger text, scanner-friendly focus, and a persistent next step. Desktop may use split panes and dense tables; handheld switches to stacked rows/cards and a large bottom action.

| Screen / route | Core components | Primary action and states |
| --- | --- | --- |
| `/migration` → batch review · **Palletize** tab (proposed) | `MigrationBatchStepper`, `OpeningBalanceSourceTable`, `PhysicalCountInput`, `MigrationPalletBuilder`, `PalletContentsEditor`, `LocationCombobox`, `PalletSplitPlanner`, `PalletQrLabelPreview`, `MigrationPalletScan`, `MigrationReconciliationSummary` | Build/count opening pallets before approval; show source row and unassigned quantity; block commit while unresolved |
| `/receiving` Work Queue | `WrrQueueTable`, status/count badges, search, discrepancy summary | Open WRR; loading/empty/unavailable and needs-resolution states |
| WRR detail / step 1 | `WrrExpectedLines`, `ShipmentReconciliationBar`, source documents, import review | Start actual receiving; show expected vs actual by item code |
| Pallet builder | `ReceivingStepper`, `PalletBuilder`, `PalletContentsEditor`, `ItemLotSearchCombobox`, `QuantityInput`, `SpqConversionSummary`, `PalletIllustration`, `ItemColorLegend` | Save staged pallet; inline row validation and remaining-to-allocate feedback |
| Location / split / step 2 | `LocationCombobox` with live availability, `PalletDestinationCard`, `PalletSplitPlanner`, before/after manifest, `CapacityMeter` | Assign one destination or split into child physical pallets; stale availability revalidation |
| Label / step 3 | `PalletQrLabelPreview` (2×2), `PrintPalletLabelButton`, `ReprintWatermark`, print status | Print/apply; same-ID reprint path; no stock success claim |
| Confirm / step 4 | `PalletScanInput`, `LocationScanInput`, `ManifestConfirmation`, `DiscrepancySummary`, `CommitPlacementButton` | Scan Pallet ID + location and confirm; wrong/duplicate/offline/loading/committed states |
| Master Inventory · Stock View | Existing item-first register, `LotGroup`, `LocationAvailabilityRow`, `PalletSummaryLink`, item detail modal | Expand item → lot → location; inspect linked pallets |
| Master Inventory · Pallets | `PalletSearch`, `PalletsFilterableTable`, manifest chips, status/location filters, pagination/export if supported | Open Pallet detail; search Pallet ID or manifest contents |
| Pallet detail `/inventory/pallets/[palletId]` (proposed durable route) | `PalletDetailHeader`, `PalletContentsTable`, `PalletLineage`, `PalletLocationCard`, `PalletEventTimeline`, `SourceDocuments`, `PalletActionMenu` | Read, reprint, authorized move/split/reconcile; no generic edit/delete |
| Pick list draft | `CustomerItemCodeSearch`, `DemandLineEditor`, `AllocationReview`, `FifoLotGroup`, `LocationAllocationRow`, `PalletAvailabilityRow`, `ShortagePanel` | Allocate/commit all lines or return with full shortage |
| To Pick | `PickApprovalTable`, line expansion, audit/approval panel | Review & Approve without scanning |
| Pick task | `PickStopHeader`, location/pallet scan fields, `AllocationQuantityInput`, `RemainderCard`, `AlternateSourceRequest` | Scan source unit and confirm count; short/alternate/retry states |
| Outbound pallet / To Dispatch | `OutboundManifestBuilder`, `OutboundPalletCard`, Pallet ID label/scan, `ManifestVerificationTable` | Freeze manifest, scan outbound Pallet IDs, then Confirm Dispatch |
| Dispatch receipt / ledger | `DispatchOutcome`, priced receipt download/retry, immutable transaction table | Show confirmed dispatch only after database success |
| Inspection / cycle count | `LotPalletSearch`, `PalletScan`, `CountManifestForm`, `VarianceReview`, `DispositionSelector`, event timeline | Record/approve count or disposition; no carton QR interaction |

### Pallet illustration and responsive behavior

- A simple data-driven pallet/box illustration may show item composition using distinct item colors and carton counts, with a legend and selectable item highlight. It supplements the manifest table; it never replaces readable item/lot/quantity text.
- Do not imply that illustrated boxes map to individually identified cartons. Boxes are a quantity visualization unless there is a separately approved physical identity mechanism.
- On 375–430px handhelds, show one pallet at a time, collapse long manifests by item code, keep scan field and primary action in reach, and show the current step/location/pallet continuously. Avoid horizontal scrolling for essential actions.
- Search comboboxes are searchable autosuggests, not filter panels. Suggestions include enough context to disambiguate (item code + lot, or location + zone + remaining capacity). Keyboard, touch, and scanner input all work.
- Errors follow the project message contract: what happened, why it failed, and next action. Success copy describes only a confirmed result and names the next step.

### Important interactive states

| Component | States the UI must represent |
| --- | --- |
| `ItemLotSearchCombobox` | Idle, typing, suggestions, selected, no match, ambiguous item mapping, inactive/unavailable lot, loading/error |
| `LocationCombobox` | Searching, eligible results with live remaining capacity, no eligible location, stale availability, inactive/occupied/over-capacity rejection |
| `PalletContentsEditor` | Empty pallet, partial contents, mixed item/lot contents, over-allocated line, reconciled, discrepancy pending, saved draft |
| `QuantityInput` | Empty, valid, exceeds available, exceeds expected, invalid UOM/SPQ conversion, scan-entered, manually corrected with audit reason |
| `PalletQrLabelPreview` | ID ready, printing, print failed, reprint watermark, retired/cancelled ID; never imply inventory committed just because a label printed |
| `PalletScanInput` / `LocationScanInput` | Awaiting expected code, match, wrong ID/location, duplicate, stale, offline, camera permission unavailable, keyboard-wedge scan |
| `ManifestConfirmation` | Loading, balanced, mismatch by item/lot, quantity changed, inspection hold, ready to commit, committing, committed, retry returns prior result |
| `PickAllocationRow` | FIFO/FEFO suggested, fully allocated, partial/short, alternate pending approval, stale availability, reserved/frozen |
| `DispatchManifest` | Not started, some outbound pallets scanned, manifest mismatch, all verified, committing, confirmed, document retry |

All actions must work without hover. Use visible labels, keyboard-operable search/list behavior, focus indicators, announced scan results, and text alongside status colors. The pallet illustration is decorative/supporting for assistive technology; a structured manifest remains available to every operator.

### UI/UX guidance reviewed

- Impeccable Operate mode: familiar controls, dense but scannable data, inline validation, visible component states, no decorative motion, and use modal/drawer only for quick inspection rather than as the only navigation surface.
- Local `/ui-ux-pro-max`: accessibility first; 44×44px minimum interactive targets; visible labels and inline errors; mobile-first responsive hierarchy; 16px base text; avoid color-only meaning and horizontal-scroll essentials.
- Apple Human Interface Guidelines reviewed 2026-12-17: [Entering Data](https://developer.apple.com/design/human-interface-guidelines/entering-data), [Search Fields](https://developer.apple.com/design/human-interface-guidelines/search-fields), [Lists and Tables](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables), and [Feedback](https://developer.apple.com/design/human-interface-guidelines/feedback). Apply relevant ideas as accessible web patterns: validate as users enter values, use clear labeled search suggestions, preserve hierarchy in lists, and give timely contextual feedback. This is not a claim of Apple-platform conformance.
- Project sources: `specs/00-steering/ui-ux-design-plan.md`, `specs/00-steering/error-message-writing-guide.md`, and approved specifications listed below.

## 5. Workflow loops and edge-case resolution

| Condition | Required resolution |
| --- | --- |
| One WRR item code arrives on multiple pallets | Allocate each physical pallet separately; sum all content rows back to the WRR line and show the remaining quantity after each save/commit. |
| One pallet mixes item codes or lots | Add distinct item/lot manifest rows under one Pallet ID and one destination; validate each row's WRR/item/SPQ relationship. |
| A lot number appears under multiple item codes | Keep separate item-scoped `lot_id` records and show item code beside every lot suggestion/row. Never merge by text. |
| Item code is unknown, ambiguous, or mapped to multiple items | Block row confirmation; route to authorized enrollment/mapping. No automatic description match. |
| Lot is unknown or conflicts with expected lot | Hold that row as an explicit discrepancy; require authorized resolution before posting. Preserve expected and actual lot references. |
| Actual quantity is short | Record actual accepted quantity; leave shortage outstanding on WRR or resolve through an authorized disposition. No phantom stock. |
| Actual quantity exceeds expected | Keep overage separate and unavailable; require authorized approval/receipt exception before adding it to inventory. |
| Damaged or inspection quantity | Put into inspection/quarantine disposition, not available storage. Track by item, lot, pallet, count, and case. |
| SPQ or UOM conversion is invalid/changed | Freeze the accepted SPQ snapshot on the draft. Block invalid conversion; do not silently recalculate historical rows from a changed item master. |
| Pallet content totals fail to reconcile | Keep draft staged; highlight the specific item/lot delta. Prevent QR/placement completion until corrected or explicitly resolved. |
| Location inactive, wrong type, occupied, or too small | Do not commit. Refresh suggestions and require a new eligible location or a physical split; server rechecks at commit. |
| Same physical pallet assigned to two locations | Reject; split into child pallets with new IDs/parent links and conserved quantities. |
| Split creates three or more destinations | Repeat child split until every physical pallet has one location. Each child gets one unique ID and an independent commit. |
| Printer is offline/label unreadable | Preserve staged pallet and issued ID; retry same label. Do not claim stored/available. |
| Pallet ID scanned twice or wrong Pallet ID | Show expected vs scanned ID; duplicate returns original committed result or is rejected as already complete; never duplicate stock. |
| Location scan does not match selected destination | Reject and retain staged state; let operator reselect/re-scan. No silent destination substitution. |
| Contents changed after QR printed, before commit | Update staged manifest, revalidate reconciliation/capacity and retain same ID if the physical pallet is the same; print summary may be refreshed, QR stays valid. |
| Pallet split after it has been placed | Use authorized split transaction; parent becomes historical/non-active, children have new Pallet IDs, and totals conserve. Never edit the parent manifest in place without events. |
| No available stock for all pick demand | Preserve full customer-code demand; show shortage by FIFO/FEFO source. Do not generate a silently reduced list. |
| Alternate lot/location/pallet requested | Require reason and approval at exact item/lot/location/pallet/quantity; revalidate stock version and consume approval once. |
| FIFO ties, same-date lots, expired/blocked lot | Apply deterministic tie-break from the approved allocator; expired/blocked/quarantined stock is excluded or requires the relevant approved disposition. Show why a lot is skipped. |
| Lot quantity is split across multiple locations | Keep one lot group with separate location allocation rows ordered by configured pick sequence; each location's pallets remain separate child rows. |
| Several pallets at one location share a lot | List each Pallet ID and available quantity. Reserve exact quantity across pallets; preserve source identity and avoid double count. |
| Customer item code maps ambiguously | Stop draft generation until the customer-code-to-item mapping is resolved; preserve the customer code snapshot on the document. |
| Pick stop is short/damaged | Record actual count and reason; leave remaining qty open; request next FIFO/FEFO source and approval. No dispatch while short. |
| Partial pick leaves a source remainder | Keep remainder assigned to the source Pallet ID and update the pallet manifest; if physically separated, create child pallet(s). |
| Picked quantities combine across lots/items | Keep separate manifest rows under the outbound Pallet ID; dispatch validates every row against its committed allocation. |
| Duplicate/stale/unassigned outbound Pallet ID | Reject without decrementing balances; show expected pick list/manifest and recovery path. |
| Dispatch request times out or repeats | Idempotency key returns the original result. Never decrement, release, or write transactions twice. |
| Count variance after placement | Freeze affected quantity as policy requires, route for authorized review, and append adjustment/reversal event; never overwrite original movement. |
| Legacy carton QR is encountered | Do not accept it for active receiving, picking, dispatch, or stock movement. Retain prior scan/history only for authorized audit lookup; pallet workflow remains the current contract. |
| Network loss during commit/dispatch | Do not claim success or allow a duplicate new request. Preserve draft/scan evidence per offline policy and retry online with the same idempotency identity. |
| Opening stock is not physically palletized | Count and locate the actual goods. Keep an explicit loose/unpalletized balance only if the approved model supports it; do not fabricate a pallet or receiving WRR. |
| Workbook location differs from physical location | Record a cutover exception; resolve the exact rack slot before approval rather than silently moving the book balance. |
| Migrated pallet content has no WRR line | Link it to the migration batch and source balance row through explicit migration provenance. Never manufacture a synthetic receiving line. |
| Pallet manifest differs from source total or count | Keep the batch unapproved; show the item/lot/location variance and require correction or authorized exception resolution. |
| Migration retry follows a timeout | Batch-level idempotency returns the original outcome or commits no duplicate opening balance. |

## 6. Screen-to-screen flow map

```mermaid
flowchart TD
  A[WRR queue and expected item-code lines] --> B[Actual arrival count and inspection]
  B --> C[Build one physical pallet manifest]
  C --> D{More pallets or lines to group?}
  D -- Yes --> C
  D -- No --> E[Assign destination and check live capacity]
  E --> F{One physical pallet needs multiple locations?}
  F -- Yes --> G[Split into child pallet manifests; conserve every item and lot]
  G --> E
  F -- No --> H[Issue and print one Pallet ID QR per final physical pallet]
  H --> I[Scan Pallet ID and assigned location]
  I --> J{Pallet, location, manifest, capacity all match?}
  J -- No --> E
  J -- Yes --> K[Atomic placement commit and WRR reconciliation]
  K --> L[Master Inventory: Stock View or Pallets register]
  L --> M[Pick-list demand by customer item code]
  M --> N[Allocate FIFO/FEFO lot, then location, then pallet quantity]
  N --> O{All demand covered and authorized?}
  O -- No --> P[Show shortage or request approved alternate source]
  P --> N
  O -- Yes --> Q[Stage 1: reserve and freeze pick list]
  Q --> R[To Pick review and approval; no scan]
  R --> S[Pick stops: scan source location and Pallet ID; confirm count]
  S --> T{Short or damaged?}
  T -- Yes --> P
  T -- No --> U[Build outbound pallet manifest and Pallet ID]
  U --> V[To Dispatch: scan outbound Pallet ID(s)]
  V --> W{Manifest matches committed allocations?}
  W -- No --> U
  W -- Yes --> X[Atomic dispatch, priced receipt, immutable ledger]
```

The one-time turnover path stays separate from WRR receiving:

```mermaid
flowchart LR
  A[Upload opening workbook] --> B[Resolve items, lots, owners, locations]
  B --> C[Physically count by item/lot/location]
  C --> D[Palletize tab: build actual pallet manifests]
  D --> E[Assign rack slots; split physical pallets if needed]
  E --> F[Issue/print one Pallet ID per pallet]
  F --> G[Scan Pallet ID and location]
  G --> H[Reconcile workbook, counts, and manifests]
  H --> I{All rows resolved and totals match?}
  I -- No --> C
  I -- Yes --> J[Approve and atomically commit opening stock and pallets]
  J --> K[Normal WIMS workflows after cutover]
```

## 7. Approved contract and delivery boundaries

The Product Owner's explicit “we approve all” decision on 2026-12-17 approves this end-to-end contract and the edge-case resolutions in §5. The prior physical per-carton label and scan requirements in Specs 01, 03, 07, 08, 10, 11, 18, 23, 24, and 26 are superseded. Their active requirements, designs, and tasks must be reconciled before each affected implementation is marked complete. Historic revision-log entries and immutable audit evidence remain historical records; they do not authorize new individual-carton labels, payloads, or scans.

Implementation priority is: (1) pallet-level source allocations, pick observations, outbound manifests, and atomic dispatch; (2) inventory detail and migration palletization; (3) remaining receiving, movement, inspection, count, and reconciliation seams. Each data-contract change uses a forward-only migration, caller-authenticated RLS, and real-PostgreSQL verification before hosted application. Migration 0131 is reserved for pallet pick allocations and outbound manifests; it is not yet database-verified or approved for production deployment.

Internal quantity-ledger rows may remain if they are not exposed as physical identities and do not authorize operator actions. Opening-stock pallet records link to migration source rows; no synthetic WRRs are allowed.

## 8. Source contracts and review references

- `specs/00-steering/pallet-only-physical-identity-amendment-2026-12-17.md`
- `specs/00-steering/implementation-plan-receiving-and-carton-traceability.md`
- `specs/00-steering/revision-log.md` (especially the pallet/mixed receiving and outbound proof decisions)
- `specs/00-steering/ui-ux-design-plan.md`
- `specs/00-steering/error-message-writing-guide.md`
- `specs/07-incoming-receiving/{requirements,design,tasks}.md` and mixed-pallet amendments
- `specs/08-outgoing-withdrawal-and-two-stage-commitment/{requirements,design,tasks}.md`
- `specs/10-pick-list-and-acknowledgement-receipt/{requirements,design,tasks}.md`
- `specs/23-carton-level-traceability/` pallet label, scan, and mixed-content amendments
- Existing schema owners: `pallets`, `pallet_contents`, `receiving_pallet_drafts`, `receiving_pallet_draft_contents`, `pallet_events`, `inventory_units`, `lots`, `lot_location_balances`, `pick_list_items`, and `inventory_transactions`.

# Incoming Receiving — Design

## Approved 2026-12-17 Receiving and Inventory integration refinement

See [Receiving and Inventory Integration + Mobile Refinement](amendment-receiving-inventory-integration-mobile-refinement-2026-12-17.md). The approval preserves the four-step receiving flow and existing inventory balance source. `inventory_units.pallet_ref`, `lot_id`, and `location_id` expose the Item → Lot → Original Pallet → Location → Digital Cartons hierarchy; Pallet Monitoring remains the primary traceability workspace. Migrations 0132–0133 provide split-location commits; migration 0134 enables the receiving-authorized aggregate update required when multiple pallets contribute to one WRR line/location.

The visual review recorded Apple HIG Layout, Accessibility, Buttons, Inputs, Feedback, and Navigation and Search topics alongside the steering UI plan and `ui-ux-pro-max` guidance. Use semantic state labels and announced errors, keep controls keyboard-operable, and make long IDs safe to wrap on narrow screens. This is web guidance, not a claim of Apple-platform conformance.

Status: Approved

## Receiving report sign-off area (2026-12-21)

The printable Warehouse Receiving Report places three blank handwriting lines
for **Received by**, **QC verified by**, and **Authorized supervisor** at the
bottom of the report after the item table and total quantities. Reserve enough
space beside the totals or move the signature block to a new final page when
needed. Keep the names and order clear, and do not interpret these lines as
electronic approval or as a change to the WRR's confirmed status.

Reviewed Apple HIG Layout, Typography, and Accessibility guidance for clear
grouping, readable labels, and adequate space to interact; applied these as
print-document principles without claiming Apple-platform conformance.

## Compact Step 3 pallet label actions (2026-12-21)

Keep label actions within the existing receiving content width. Present Print
Label first as the outlined action, Continue to Scan second as the solid
primary action, then Edit Pallet and Save & Exit as equal secondary actions in
one row. For staged batches, keep the existing Print All action alongside
Print Label. Use 44px controls on narrow screens and 48px controls at the
desktop breakpoint, with 18px icons, short labels, visible focus, and hover and
pressed states. Preserve each action's current print, edit, resume, or exit
destination and keep print output unchanged.

Reviewed Apple HIG Buttons, Layout, and Accessibility guidance and the
`ui-ux-pro-max` touch, responsive layout, hierarchy, and state feedback rules.
Applied these principles as accessible web patterns; no Apple-platform
conformance is claimed.

## Compact mobile WRR scanner controls (2026-12-21)

Keep the WRR number field, **Open WRR**, and camera control on one row. Let
the input take the remaining width, keep the submit action compact, and use a
44px icon-only camera button with an accessible name and title. Preserve the
existing scanner toggle and WRR navigation behavior on narrow screens.

Apple HIG Search Fields, Buttons, Layout, and Accessibility were reviewed for
contextual search placement, touch targets, responsive fit, and an accessible
name for the icon-only camera control. Apply those principles to this web
interface with existing Dyna-Serv styles; do not claim Apple-platform
conformance.

## Staged pallet restart action (2026-12-21)

While editing a staged pallet, expose a clearly labeled **Discard & start
over** action. Use the existing staged-pallet release operation: mark the
draft cancelled, keep its audit history, return its cartons to the WRR, and
post no inventory. A successful discard returns to fresh pallet grouping.
Keep the action out of normal new-pallet entry.

Apple HIG Buttons, Feedback, and Alerts were reviewed for clear action naming,
destructive-action feedback, and avoiding unnecessary interruption when the
operator deliberately chooses discard. Apply the guidance as accessible web
behavior; do not claim Apple-platform conformance.

> **Current pallet-only identity (2026-12-17):** Operators record item/lot carton quantities and use one Pallet ID QR per physical pallet. They choose/search a storage location before scanning that Pallet ID to confirm placement. No carton IDs, carton labels, carton scans, or location QR scans are part of current receiving. Any earlier design text describing those operations is superseded; retain historical records only.

## Storage-only pallet location splits (approved 2026-12-17)

**Capacity supersession (2026-12-18):** staged pallets and active pallets may
share one Storage position within the approved per-position count, volume,
weight, dimensional, and stacking limits. Same-pallet rows are aggregated and
counted once. The one-pallet-per-position reservation is superseded by the
[shared pallet capacity amendment](../00-steering/storage-position-shared-pallet-capacity-amendment-2026-12-18.md).

The storage-only split model retains one physical pallet identity while making
its digital destination allocations explicit. A new draft allocation relation
is keyed by receiving pallet draft, WRR item/lot, and destination location and
stores carton quantity and the unit-CBM snapshot. Its rows are persisted in
Step 2 and are the only planned-location source; the existing location/capacity
query remains the canonical candidate provider.

## Approved pallet label gallery layout amendment — 2026-12-19

Step 3 uses a responsive label gallery capped at three columns on wide screens.
Single-label and two-label groups are centered in the available page width;
each card has a constrained width so QR labels do not expand with the viewport.
The QR preview is 112px on screen. The print stylesheet continues to produce
one 50mm label per page with its existing 15mm printed QR; screen layout changes
do not alter physical label output. Apple HIG Layout and Accessibility guidance
was reviewed for responsive grouping, centered single-item layout, and
readability; this is web guidance, not a claim of Apple-platform conformance.

At commit, allocation rows are validated under lock, conserved against the
draft contents, and posted atomically. The server creates one `pallets` row and
one Pallet ID/QR. `pallets.location_id` is set only when all allocations share
one Storage location; it is null for a multi-location split. Each committed
allocation creates its destination balance/transaction and one
`inventory_units` row per carton, all carrying the same original pallet
reference. No child pallet, carton QR, or second inventory ledger is created.

The four-step UI is batch-aware: Step 2 shows one allocation editor for the
currently selected staged pallet and a compact status list for the other
pallets. Pending pallets can be opened after the current allocation is saved;
completed staged allocations remain editable through an Edit action. A
Storage location occupied by another active pallet is unavailable; a staged
single-location pallet reserves its position, while multi-location pallets
can share positions with each other subject to combined CBM capacity. Pending
status includes saved allocations that are
incomplete or conflict with an active pallet or another staged
single-location pallet. Step 2 prevents continuation until every pallet has
valid, conserved allocations; Step 3 shows
one label card per original pallet; Step 4 requires the
original QR before a Continue action commits the current pallet. Step 4 shows
Pending, Verified, and Completed states and clears the scanner after a
successful verification so the next pallet starts with an empty scanner. It
does not repeat location scans, allocation counts, or a general presence
attestation. The server still validates persisted allocations and all commit
invariants. Expiry acknowledgement remains an exception-only prompt when the
approved policy requires it. See
[`amendment-step4-scan-and-continue-2026-12-17.md`](amendment-step4-scan-and-continue-2026-12-17.md).
Master Inventory and Location queries join through the allocation-bearing
pallet/carton records so an original pallet QR reveals its complete
distribution.

If the final database position constraint detects an occupied Storage
location during commit, Step 4 reports a location conflict and offers a path
back to Step 2 to change the saved allocation.

After Step 2 saves a pallet, batch routing excludes that saved pallet from the
pending queue. It opens another Pending pallet when one remains; otherwise it
opens Step 3. The primary button label reflects only other pallets that still
need location allocations.

If carton identity cannot be reliably tied to an allocation, the server returns
an identification issue and leaves inventory unchanged. The UI must show the
issue and a recovery action rather than inventing a child identity.
Updated: 2026-12-11 (CIPL import runtime contract recorded in §5.1b, reconciling this document with the 2026-08-28 adoption; approval unchanged).
Previously updated: 2026-11-04 (Product Owner decision: carton destination is authoritative; the floor Hold toggle is retired).

## Approved pallet handling-unit integration — 2026-12-15

The cross-module receiving output contract is in [`../23-carton-level-traceability/amendment-pallet-based-end-to-end-workflow.md`](../23-carton-level-traceability/amendment-pallet-based-end-to-end-workflow.md): one physical pallet QR resolves to its committed mixed-item/lot manifest and current location; digital carton rows preserve original pallet provenance; quantities and receiving transactions are committed atomically. Draft pallets remain unavailable stock. In pallet mode the floor sequence is: count and enter item/lot carton quantities (no individual carton QR is needed), print and apply the pallet's single QR, scan that pallet QR, then scan or choose its one destination. The placement transaction verifies the scanned value against the staged Pallet ID and records the verification with the received-pallet event.

### Concise receiving step transitions (2026-12-17)

After pallet grouping, the receiving queue identifies the next action with one
primary button shown at a time. Forward actions use the concise label
“Proceed to Step N” and the same primary color at each step. The location
workspace keeps the four-step indicator and a short step title. Allocation fields and confirmation checks remain visible where the
approved workflow requires them; explanatory copy is kept brief. Step 2 omits
the batch progress banner and duplicate pallet summary card; item, lot, and
carton counts remain in the location allocation editor. Location choices use
a searchable combobox with three visible results and a scrollable suggestion
list; typing filters all eligible locations by their label.
The batch list uses Completed and Pending states. Selecting another Pending
pallet or editing a Completed pallet submits the current complete allocation
form first, persists it, then opens only the selected pallet's Step 2 editor.
Step 2 keeps Back and its save-and-continue action together at the top of the
allocation workspace, so returning from Step 3 leaves a clear path forward.
For each item/lot, carton counts are conserved across location rows: each row's
maximum is the total cartons minus the cartons already assigned to other
locations, and edits are capped to that remaining quantity.

When Step 1 has allocated every expected carton and staged pallets remain, the
grouping route shows Step 2 as current and provides “Proceed to Step 2” to the
first staged pallet's location editor. After all allocations are saved, Step 3
opens the pallet label batch; Step 4 scans and confirms placement. This lets
staff resume without opening an empty pallet form. Apple HIG Design Principles
and Accessibility were reviewed on 2026-12-18 for predictable next actions,
accessible status cues, and clear keyboard/touch navigation; platform-only
patterns do not apply to this web workflow.

Apple HIG review (2026-12-17): Feedback informed visible, contextual status and
clear next actions; Accessibility informed concise, predictable controls and
textual step labels so progress is not conveyed by color alone. The existing
mobile web targets and WIMS visual system remain in use; Apple platform-only
patterns do not apply.

## 1. Design intent

Incoming Receiving is a two-surface workflow:

1. An office-oriented pre-receiving surface encodes and prints a WRR from an external CIPL/packing-list reference.
2. A floor-oriented receiving surface reconciles physical carton scans and inbound inspection results, then submits one authoritative receipt commit.

The design preserves the boundary between expectation and inventory: `wrr_documents`/`wrr_items` describe expected inbound goods; active lots and `inventory_transactions` are created only by the authorized commit transaction. The floor placement selector is authoritative per carton: storage assignments post available stock, inspection assignments post quarantined stock, and Missing assignments post no inventory. The legacy line-level disposition remains a pre-receiving/default field and compatibility summary, not the source of a carton's committed status.

## 2. Foundational dependencies and core tables

Depends on:

- `00-steering/product.md`, `tech.md`, `structure.md`, `testing.md`, `ui-ux-design-plan.md`, and `revision-log.md`.
- `01-core-data-model` for the canonical inbound schema and immutable ledger design.
- `02-rbac-roles` for capabilities, party/flow scope, RLS, and current-request authorization.
- `03-offline-mode-and-client-storage` for the limited Tier 1 scan queue and replay rules.
- `04-services-and-infrastructure` for Supabase Auth, private Storage, server transactions, Realtime, email, monitoring, and migration boundaries.
- `05-ui-shell-and-navigation` for authenticated route/layout, floor/office surfaces, page headers, and shared status/error regions.
- `06-party-and-item-enrollment` for online unknown-item resolution.
- `11-transfer-and-inspection` as the shared inspection handler for quarantined-lot resolution and evidence after the commit emits an inspection case event.
- `22-parties-portal` (**added 2026-08-06**) requirements.md R11 / design.md §7c, as the originating requirement for §5.5's supplier advance-notice intake — `22` owns the party-facing submission surface and the `wrr_advance_notices` write; `07` owns confirmation/rejection and the physical-scan match.
- `18-barcode-integration` (**added 2026-08-06**) requirements.md FR-2.3, for the 1D/Code 128 decode of the `WAN:<uuid>` advance-notice payload at the receiving bay, consumed by this spec's existing R3/§6 barcode-reconciliation flow.

### Tables touched by this feature

| Table | Use | Boundary |
| --- | --- | --- |
| `parties` | Resolve source party and authorized party/flow context. | Master data owned by `06`; receiving does not edit parties. |
| `items` | Resolve barcode/item identity and read packaging/UOM/volume/perishability data. | Master data owned by `06`; unknown items follow its enrollment path. |
| `locations` | Resolve `receiving_bay`, `inspection` (for quarantined inbound stock), and putaway recommendations/confirmation. | Location master/physical configuration is owned by the appropriate core/location feature. |
| `lots` | Create one available and/or quarantined inbound lot segment per carton destination type during receipt commit. Segments share the WRR business `lot_number` and source line when a placement is mixed. | Core/inventory transaction boundary owns invariant enforcement. |
| `lot_location_balances` | Created at commit for each selected Storage or Inspection allocation. These rows are the authoritative source for `lot_inventory_totals`. | Core schema owns fields and constraints; receiving inserts via the commit transaction. |
| `wrr_documents` | Store staged WRR header and lifecycle. | Core schema owns fields/status constraints; receiving owns workflow commands. |
| `wrr_items` | Store expected lines, scan reconciliation state, and per-line disposition. | Core schema owns fields; receiving owns matching behavior. `putaway_location_id` is set only for a single-location commit and left unset once a `store` line's batch placement splits across more than one location (§5.1, §8) — `lot_location_balances` is authoritative. |
| `wrr_item_putaway_allocations` (migration `0032_wrr_item_putaway_allocations.sql`, migrated and live) | Staged, non-inventory record of Storage placement quantities, posted alongside the line's single commit for audit/traceability. | Receiving owns the write; inserted for Storage allocations in the same transaction as `lot_location_balances`/`inventory_transactions`. |
| `inventory_units` (added 2026-08-23/24, `01-core-data-model` schema, not redefined here) | One durable row per physical carton/box QR, layered on top of `lot_location_balances` (not a replacement stock table). Written once per box during the line's single batch commit (§9), consumed by `08`'s exact-box dispatch scan (requirements.md R3.3). | Core/inventory transaction boundary owns invariant enforcement; receiving only inserts it inside the same line-commit transaction that already creates the matching `lot_location_balances`/`inventory_transactions` rows. |
| `wrr_inspection_logs` | Store inbound physical conformance/non-conformance observations during arrival. Distinct from post-commit quarantine resolution owned by `11`. | Retained by approved core schema; receiving owns the write path during the scan/conformance phase. |
| `inventory_transactions` | Insert immutable receiving movements through server transactions for every assigned Storage or Inspection location. | No updates/deletes; inventory transaction boundary is authoritative. |
| `wrr_advance_notices` (**added 2026-08-06, schema amendment not yet through `db-migration-verifier`** — see `01-core-data-model` design.md §6) | Confirm (creating/matching a staged `wrr_items` line) or reject a party-submitted pre-arrival label; resolve its `matched_wrr_item_id` at a physical scan of its `WAN:<uuid>` barcode. | Written by `22-parties-portal`'s party-facing surface only. `07` owns the confirm/reject transition and the scan-match consumption; `07` never writes an initial `wrr_advance_notices` row. |

Receipt confirmation creates one or more `lots` plus one `lot_location_balances` row per assigned destination. This design does not invent `stock_levels` or another duplicate ledger table.

## 3. Route and shell integration

### WRR detail navigation and line search amendment (2026-12-16)

The WRR detail page exposes a clear “Incoming Shipment Details” jump control
when the detail section is below the current viewport. Activating it selects
the shipment-details tab if putaway routing is open, then scrolls the section
heading into view and moves focus to the heading so keyboard and
assistive-technology users receive the same navigation result. The heading is
the target and retains a visible focus indicator. Smooth scrolling respects
the user's reduced-motion preference.

The incoming shipment table provides an inline, labeled search field with
contextual suggestions drawn only from that WRR's already-authorized line
data. Searchable identity includes the item code, customer/supplier item codes,
lot/group identifiers, and relevant line text. Selecting a suggestion scrolls
the matching line into view and briefly highlights it; it does not change the
line or WRR. Typing narrows the suggestions; clearing the query restores the
full suggestion set. Keyboard selection, clear, and empty-result behavior
follow the shared autosuggest control contract. Scanner verification inputs
remain exact-match and unchanged.

Apple HIG review (2026-12-16): Search Fields and Searching informed immediate
search, clearable input, scoped suggestions, and relevance; Accessibility and
Focus and Selection informed labeled keyboard access, predictable focus, and
a visible temporary match highlight. These principles are translated to the
existing accessible web components and WIMS brand; no Apple-platform
conformance is claimed.

Provisional App Router surfaces:

```text
app/(authenticated)/
  receiving/
    page.tsx                         # WRR list / receiving work queue, with a
                                      #   "Ledger" tab (confirmed-only,
                                      #   read-only transaction view) —
                                      #   merged 2026-08-09; see below
    new/page.tsx                     # office pre-receiving form
    [wrrId]/page.tsx                 # WRR detail/review
    [wrrId]/print/page.tsx           # printable WRR
    [wrrId]/receive/page.tsx         # floor scan/reconciliation flow
    [wrrId]/inspection/page.tsx      # inbound inspection/conformance
```

**2026-08-09 restructuring**: the standalone `incoming-ledger/page.tsx` route
that previously sat here as a sibling of `receiving/` has been removed. The
Incoming Ledger is now the "Ledger" tab on `receiving/page.tsx` itself
(`?tab=ledger`), not a separate top-level route — the Product Owner
corrected an earlier build mistake where it had been split into its own
route despite this design's own §10 describing it as part of the receiving
work-queue surface. `receiving/page.tsx`'s default tab ("Work Queue") is
unchanged from before. Tabs are used here because this specific page (the
WRR list/queue) is functionally an office review/list screen — glassmorphism
Level 1 cards, table, hover states — per `ui-ux-design-plan.md` §3's rule
that tabs are an office pattern; the floor-oriented scan/reconciliation
route (`[wrrId]/receive/page.tsx`) is unaffected and remains a
single-column, one-primary-action floor screen.

Route names and capability references remain provisional until `05`, `02`, and the feature route inventory are approved.

- Office routes use the shared office shell and page-header/list/form contracts.
- The floor receive route opts into the floor surface: 16px padding, solid surfaces, scanner-ready input, no dense table, no persistent sidebar during active scanning, and one primary action.
- The print route uses the brand system as the source of truth for generated documents and is not a second editable WRR form.
- Feature content owns scan feedback, remaining-quantity cards, inspection choices, disposition display, and receipt confirmation. The shell owns global session/navigation/status boundaries.

## 4. State model and command boundaries

**Updated 2026-11-04**: each WRR line commits as its own atomic carton-placement step, replacing the old floor Store/Hold actions. The WRR only reaches `confirmed` once every line has reached a terminal commit outcome.

```text
Create WRR → staged_pending_arrival
                  │ print/review
                  ▼
          start receiving command
                  ▼
         receiving_in_progress
          ├── scan/reconcile (per carton/pallet, §6)
          ├── "Confirm carton placement" (§6.2d) →
          │     Storage cartons: available lot segment + balances/units/ledger
          │     Inspection cartons: quarantined lot segment + case event for 11
          │     Missing cartons: OS&D discrepancy only
          └── exception resolution
                  │ every line reaches a terminal commit outcome (or the
                  │ line is discarded/cancelled) — `receiving_in_progress`
                  │ covers this whole window, whether 0 or N-1 of N lines
                  │ are committed (resolved 2026-08-10, §9)
                  ▼
               confirmed
          └── putaway suggestion shown once a line has its first accepted
              scan (§6.2, §6.2a, §10)
```

Every mutation is a server action/route-handler command with this sequence:

```text
session → capability/scope → input/schema → current WRR state
       → domain checks → idempotency key → database transaction
       → safe result + revalidation
```

No client command directly updates `lots`, `lot_location_balances`, or `inventory_transactions`. Each line's carton-placement command owns its own database transaction, checks that line's prerequisites, writes the resulting records for every assigned destination, and records the immutable ledger outcome. If a line's transaction fails, that line remains in a safe prior (scanned-not-committed) state; every other line's already-committed state is unaffected.

## 5. Pre-receiving WRR design

The office form captures the approved CIPL/packing-list reference and structured expected lines. The CIPL file is stored privately and remains the authoritative external reference.

**Amended 2026-08-28; this section reconciled 2026-12-11.** Structured CIPL parsing **is** in scope and is implemented. This paragraph previously read "it is stored privately and is not machine-parsed in v1. Structured CIPL parsing is not in scope" — that statement was superseded by the Product Owner's 2026-08-28 adoption (recorded in `tasks.md`'s implementation gate and specified in `requirements.md` R1a), but the text here was never updated, so the design contradicted both the approved requirement and the shipped code for three and a half months. The runtime contract is §5.1b. Parsing pre-fills draft expected lines only: it does not skip back-office review, and it changes nothing about the receipt commit invariants in §9.

### 5.1 Expected line fields

### 5.1a Source Organization selector contract (approved 2026-10-22)

The WRR/CIPL header identifies source Organization first. The form inherits
the Inventory Model from that Organization's single active receiving
relationship; the operator cannot override it in the WRR. The allowed matrix
is VMI → VMI Customer, Trading → Supplier, and Supplies → Internal Supplies.
An Organization with no valid relationship or more than one active receiving
model is blocked as a master-data configuration error rather than guessed.
`vendor_party_id` remains the physical compatibility column for the selected
Organization ID; all product labels use the model-specific Organization label,
never the column's historical vendor meaning.

Changing source Organization invalidates all dependent draft state. If expected lines exist, the operator must explicitly discard them; the UI then clears them and refetches candidates. A server transaction re-resolves the Organization and inherited model and verifies role/scope/item compatibility immediately before writing. Missing, ambiguous, or generic legacy relationships are remediated in Organization enrollment and are not valid new-write fallbacks.

The expected-line item picker is organization-scoped: it presents only active
materials whose Material Origin Organization is the selected source
Organization. Unassigned materials and materials assigned to another
Organization are not valid WRR-line candidates. The server repeats this
assignment check for submitted item IDs and never auto-assigns a master-data
item as a side effect of WRR staging; the recovery path is to assign the
material in `06` and then reload the WRR form.

All fields confirmed from the approved `01-core-data-model` schema, plus the `disposition` field to be added via `01` amendment:

| Field | Column | Notes |
| --- | --- | --- |
| Resolved item | `wrr_items.item_id` | Nullable until enrollment; required for commit. |
| Supplier part number | `wrr_items.item_code` | From CIPL. |
| Customer part number | `wrr_items.customer_item_code` | From CIPL. |
| Lot number | `wrr_items.lot_number` | **Single canonical business lot identifier.** `NOT NULL`. Copied verbatim to `lots.lot_number` at commit. There is no vendor lot number field; this is the only lot identifier on the line. |
| Manufacture date | `wrr_items.manufacture_date` | Optional supplier-declared date. Copied to `lots.manufacture_date` at commit. |
| Expected quantity | `wrr_items.expected_qty` | Authoritative total base units in the line. Complete-carton QR count is derived as `expected_qty / items.spq`; no expected-carton field is persisted. |
| Scanned quantity | `wrr_items.scanned_qty` | Running accepted physical carton scan total; default 0. It is compared with the derived complete-carton count. |
| Unit CBM | `wrr_items.unit_cbm` | Per-carton CBM for putaway calculations. |
| UOM | `wrr_items.uom` | Unit of measure. |
| Remarks | `wrr_items.remarks` | Optional CIPL/receiving note. It is evidence only and cannot adjust quantity. |
| Disposition | `wrr_items.disposition` | `store` or `inspect`. Retained for pre-receiving defaults and compatibility; carton destination determines committed status and posting location. To be added to `01` via schema amendment. |
| Putaway location | `wrr_items.putaway_location_id` | Nullable compatibility field. It is populated only for a whole-line single Storage destination; mixed or Inspection placement is represented by `lot_location_balances` and `inventory_units`. |

### 5.1b CIPL import runtime contract (adopted 2026-08-28; implementation recorded 2026-12-11)

Covers `requirements.md` R1a. The import is an optional fast-intake path on the
staging form; every field it writes is a draft the operator reviews.

**Entry point and authorization.** `CiPlImportModal.tsx` on `/receiving/new` calls
the `uploadAndParseCiplDocument` Server Action, which requires `receiving.confirm`
— the same capability `createWrr` and `uploadCiplFile` require, and the one the
bucket's own INSERT policy checks (`0030_cipl_documents_storage.sql`). The WRR id
is generated in the browser before the row exists, so the action validates it as a
UUID before it reaches the Storage object path and writes with `upsert: false`.
The file is stored in the private `cipl-documents` bucket under
`04-services-and-infrastructure` design.md §10.2's path convention. Accepts Excel
(`.xlsx`, `.xls`, `.csv`) and searchable PDF up to 10 MB; PDF text extraction uses
the installed `PDFParse` v2 API and releases the parser on both the success and
failure paths. OCR is not part of this implementation; a text-free PDF is reported
as a probable scan.

**Column identification.** One matcher resolves a header label to a field. The top
header cell is tested before the two-row combined label, so a header split across
rows ("UBoT" above "P/N") still resolves without a single-row header absorbing the
first data value. Unknown headers **never** fall back to fixed column positions —
the same rule `08-outgoing-withdrawal-and-two-stage-commitment` design.md §3.2
states for the DRA import — and an unrecognized layout returns zero rows with a
warning naming the next action. Pack-size headers are matched before carton-count
headers, since several ("PCS/CTN", "Units/CTN", "Standard Pkg") contain a
carton-count substring. An index column (`Item`, `No.`, `#`, `S/N`, `Line`) is
matched as a line number and stands in for the item code only when the table has
no other code column, so a document that heads its index "Item" and its real code
"UBoT P/N" yields the part number. A blank row is never a header candidate.

**Dates.** Manufacture and expiry cells are converted from the raw Excel serial
with exact epoch arithmetic. SheetJS's `cellDates` option is deliberately not used:
it builds `Date` objects by subtracting the host timezone offset, which shifts the
calendar date by a day for any warehouse outside UTC — material, since
`lots.manufacture_date` and the expiry policy consume these values.

**Quantity.** Per R1a item 2, cartons are never silently treated as total units.
The parser assumes no unit of measure when the document states none, and skips the
`package_count × SPQ` derivation when the document's UOM names a carton. The review
table then requires an explicit per-row choice between base units and cartons,
seeded from the document's UOM rather than assumed; it adopts the enrolled SPQ when
an item is selected, shows the resolved base-unit total and carton count, blocks
the apply action while a mapped row has no resolvable quantity, and reports a
document whose own quantity, carton count and SPQ disagree instead of choosing one.
The modal emits `expected_qty` as a base-unit total in every case, with the carton
count carried separately to the line form (§5.1's table: `expected_qty` is
authoritative total base units; no expected-carton field is persisted).

**File validation.** Validation checks the extension and detected file bytes;
the browser's declared MIME type is not trusted. PDF, image, legacy Excel, and
XLSX signatures are checked before parsing or storage. CSV has no file signature,
so it must be valid UTF-8 text without binary NUL bytes. The parsing path accepts
`.xlsx`, `.xls`, `.csv` and `.pdf`; the reference-attachment path (`uploadCiplFile`)
additionally accepts `.png` and `.jpeg`, matching the bucket's allowed types
(`04` §10.1). The parser then validates the document structure. A quantity cell
that cannot be read as a number produces a per-row
warning naming the source row rather than a silently absent quantity, and thousands
separators are stripped before the read. Summary and footer rows are identified
from the **first populated cell**, so a line whose description reads "TOTAL MIX CAP"
is kept.

**Item resolution.** Catalog matching is a suggestion surface only. A resolved
`item_id` remains the operator's decision, and the staging and commit paths repeat
every organization-scope and activation check on the submitted ids (§5.1a). A match
is committed to the row without confirmation only when it is a **unique** scorer at
**95 or above on a field other than the item name** — the rule `08`'s DRA review
already applied, now the single shared predicate `isAutomaticIdentity`
(`lib/parsers/item-matcher.ts`) so the two review surfaces cannot drift apart.
Uniqueness is part of the rule because the matcher returns 100 on its first exact
field hit: without it, two catalog rows carrying the same code resolve to whichever
the query returned first. Anything weaker renders as an unselected suggestion.

**Document link and audit.** The action returns the stored object's path, the modal
carries it to the staging form, and `createWrr` persists it to
`wrr_documents.cipl_file_url` in the same insert that creates the header — so a WRR
populated from a CIPL links back to the file it was parsed from. The path is
client-supplied, so `validateCreateWrr` confines it to this WRR's own
`cipl/{wrr_id}/` prefix before it is stored; the detail page later signs that path
for download, and an unconfined value would let a caller read another
organization's document. On success `createWrr` writes one `audit_log` row
(`action = 'wrr_imported_from_cipl'`, `entity_type = 'wrr_documents'`) naming the
actor, the object path, the invoice reference and the line count. It is written
outside the RLS transaction deliberately: `audit_log` has FORCE RLS and its only
`INSERT` policy for `authenticated` is `0039`'s trading-price-override one, so the
transaction-bound client cannot write there — the same path
`lib/actions/receiving-discrepancies.ts` and `lib/actions/trading-pricing.ts`
already take. A failed audit write is logged and does not fail the WRR, which is
already committed.

**Orphaned objects — decided 2026-12-11.** The file is uploaded at parse time,
before the `wrr_documents` row exists, so a staging form the operator abandons
leaves an object no row references. Those objects are **reclaimable rather than
prevented**: every one is written under `cipl/{wrr_id}/`, so an object whose
`wrr_id` segment matches no `wrr_documents` row is unreferenced by construction and
can be swept. Deferring the upload to submit was considered and not taken — the
parse needs the bytes on the server anyway, and holding a 10 MB workbook in the
browser across the whole staging session to re-send it at submit costs more than
the sweep. No sweep job is scheduled yet; it is a housekeeping task, not a
correctness one.

**Open items at the time of writing** (tracked in
`specs/00-steering/import-pipeline-audit-2026-12-11.md`, none of which change this
contract): no browser or UAT verification of the rebuilt review modal, no
`design-system-auditor` pass over it, no real CIPL PDF run end to end, and no
scheduled sweep for unreferenced objects.

**Review-surface UI pass — 2026-12-20.** The compact WRR line review follows the
Stock View's dense table rhythm while retaining its own fields. The pass
consulted Apple HIG Layout, Lists and Tables, and Accessibility topics alongside
the steering UI plan and local `/ui-ux-pro-max` guidance: preserve clear column
alignment, allow horizontal scrolling at constrained widths, keep a visible
keyboard file chooser alongside drag-and-drop, and retain legible type and focus
states. This changes presentation only; the import workflow and field contract
remain as specified above.

**Inline item recovery pass — 2026-12-21 (superseded by approved amendment).**
The initial implementation used an in-context dialog and preserved the parent
form in React state. This was superseded by the approved server-persisted resume
contract in [`../00-steering/wrr-item-enrollment-resume-amendment.md`](../00-steering/wrr-item-enrollment-resume-amendment.md).

**Resumable item enrollment — 2026-12-21.** An unmapped imported line saves
the complete WRR form into `wrr_creation_drafts` before navigating to the
existing `/master-data/items/new` form. The saved draft is separate from
`wrr_documents` and cannot create or count as receiving inventory. The page
passes an opaque context containing draft ID and stable line key; server-side
checks re-resolve ownership, `receiving.confirm`, source scope, and the
`items.manage` gate. Existing item form validation and `createItem` remain
authoritative. On success, return loads the saved payload, applies only the
new item mapping, recalculates total units/carton conversion from enrolled SPQ
and UOM, and scrolls/highlights the target line. Failed save remains on the
item form with entered values; cancel returns to the draft with no item write.
The draft is deleted only with successful WRR creation. Draft upsert and
callback are idempotent; repeated clicks cannot create extra drafts or replace
the resolved line item. RLS denies cross-user and out-of-scope access. Reviewed
Apple HIG Navigation, Entering Data, and Feedback guidance alongside the approved UI
plan and `06`/`07` specs; use accessible web navigation, visible return context,
field-preserving validation, and confirmed success feedback.

### 5.2 Scan-line state and discrepancy

Each `wrr_items` row tracks scanned physical cartons against the derived count `expected_qty / enrolled_item.spq`. The division must be exact before labels can be generated or the line committed. Discrepancy states:

| State | Condition | Confirmable? |
| --- | --- | --- |
| Matched | `scanned_qty = expected_qty / items.spq` and the division is exact | Yes |
| Under-scanned | `scanned_qty < expected_qty / items.spq` | No — resolve by scanning more or approving a shortage discrepancy |
| Over-scanned | `scanned_qty > expected_qty / items.spq` | Rejected at scan time; not silently accepted |
| Invalid packaging | Item/SPQ is unresolved, or `expected_qty % items.spq <> 0` | No — resolve enrollment, total units, or an approved packaging exception |
| Exception/unresolved | Rejected scan, unknown item, or pending inspection decision | No |

`wrr_inspection_logs` records physical conformance observations per line during the scan phase. Its `action_taken` field (`'accepted_with_variance'`, `'quarantined'`, `'returned_to_vendor'`) captures the immediate physical resolution outcome. This is distinct from the carton destination assignment, which determines where each committed carton is posted.

### 5.2a Visual receiving inspection

Visual inspection is an explicit floor step after scan reconciliation and before confirmation. A WRR line may split into conformant, `on_hold`, and `reject` quantities. `on_hold` records a controlled reason, mandatory remarks, exact quantity, actor, timestamps, and holding `location`; `reject` records the same evidence, routes to an enrolled rejects `location`, and creates the linked RTV workflow. No rejected or held quantity is eligible available stock.

### 5.3 WRR printed fields

The generated WRR document SHALL include the following fields:

**Header section (all values are rendered from the WRR record, never re-entered in the print/read-only view):**

- WRR number rendered as a scannable barcode (e.g. `WRR-2026-00001`)
- Received date — `confirmed_at` when confirmed; otherwise `Pending receipt`
- CIPL/commercial invoice reference number (Invoice #)
- Source Organization name and code (Customer Name)
- Flow type (`vmi` / `trading` / `supplies`)
- PEZA permit number and import permit (IP) number where applicable
- MAWB/MBL (Master Air Waybill / Bill of Lading) number where applicable

**Per-line section (one row per `wrr_items` record):**

- Item code — supplier PN (`wrr_items.item_code`) and Dyna-Serv code (`items.code`)
- Customer item code
- Item name/description
- Shipping lot / canonical lot number
- Manufacturing date
- In-transit quantity and UOM — expected quantity/UOM
- Actual item received quantity and UOM — scan/commit-derived; blank until receiving starts
- Remarks

**Footer section:**

- Prepared by and date — staged-by user and WRR creation date
- Inspected by and date — inspector/inspection timestamp when an inspection record exists
- Total in-transit quantity and total actual received quantity, grouped by UOM
- Warehouse stamp area

### 5.4 Print and reprint behavior

Printing is generated from the staged server record and does not create a receipt outcome. Any user with the `receiving.view` capability MAY reprint a WRR at any lifecycle status. A reprint SHALL be visibly watermarked "REPRINT" with the reprint timestamp and the identity of the reprinting user. Reprinting does not change WRR status, does not create inventory, and does not alter the scan baseline.

The WRR form is the sole CRUD surface for these commercial/header and expected-line values. It supports draft validation before save, server uniqueness/relationship checks, and an explicit transition to staged status. The WRR detail, receipt view, and print route are read-only projections of the persisted values. Editing is allowed while staged; once receiving starts, the scan baseline and actual receipt values are immutable or change only through a visible versioned correction flow.

### 5.5 Supplier advance-notice intake

**Added 2026-08-06**, formally adopting `22-parties-portal` design.md §7c's confirmed matching flow into `07`, per that spec's blocking dependency (c). This covers requirements.md R1a.

`wrr_advance_notices` is written exclusively by `22-parties-portal`'s party-facing portal, under its proposed `shipment_labels.generate` (`assigned_party`) capability, restricted to a caller whose party holds an inbound-supplying `party_roles` value (`vendor`/`supplier`). `07` never grants a party user any write path into this table or into `wrr_items`/WRR creation — R1.1's reservation of WRR creation to an authorized back-office user is unchanged.

**Flow:**

1. The party submits the thin form (item, non-authoritative `declared_qty`, optional `supplier_lot_number`), creating a `wrr_advance_notices` row with `status = 'pending_review'`.
2. A back-office user holding `receiving.view` (review/read) and `receiving.confirm` (confirm/reject/match), using the existing global capabilities from `02-rbac-roles` design.md §3.2, in a new review surface on this feature's WRR work queue, sees pending advance notices and reviews each against the actual CIPL they have separately received. They either:
   - **Confirm**: create a new staged `wrr_items` line (or match to one they are already staging) — carrying over `item_id` and `party_id`/`vendor_party_id` reference, and starting `expected_qty` from the advance notice's `declared_qty` as an editable, non-authoritative default the back-office user adjusts against the actual CIPL. This sets `wrr_advance_notices.matched_wrr_item_id`, `status = 'confirmed'`, `confirmed_at`, `confirmed_by_user_id`.
   - **Reject/flag**: set `status = 'rejected'`, `confirmed_at`, `confirmed_by_user_id`, with no `wrr_items` line created or matched. The discrepancy is handled through the same manual-follow-up path this spec already uses for other pre-receiving discrepancies.

   Both the confirm and reject write are performed through `02-rbac-roles` design.md §7.4a's controlled `SECURITY DEFINER` function, not an ordinary Server Action with only an app-layer role check — the function independently re-verifies `receiving.confirm` inside its own transaction, the same defense-in-depth requirement `02` §8 applies to every other privileged function in that spec. This is stated here explicitly (rather than left to be inferred from `02` alone) so an implementation built from this document's own text doesn't default to a weaker app-layer-only check.

   **Self-review prohibition (added 2026-08-06, `rbac-rls-reviewer` finding)**: the confirming/rejecting function additionally verifies the caller is not the same identity as the `party_user` who submitted the advance notice being acted on. Nothing in `02`'s role model makes `party_user` and internal-staff role grants mutually exclusive on a single account, so this cannot be assumed from role separation alone — it requires the same explicit, named check `02` §3.4 already applies to FIFO-override self-approval (comparing the acting user against the submitting identity, not just checking that the acting user holds the confirm/reject capability). The exact field/mechanism is `02`'s to define alongside the confirm/reject capability name itself (§7.4a); this paragraph states the requirement so it isn't silently dropped when that capability is named.
3. At the receiving bay, `18-barcode-integration` requirements.md FR-2.3's 1D/Code 128 decode resolves a `WAN:<uuid>` payload to its `wrr_advance_notices` row. §6's matcher below resolves the linked `wrr_items` line via `matched_wrr_item_id` and proceeds through the existing scan-reconciliation path (scanned-vs-expected tracking, over/duplicate rejection) exactly as it would for any other WRR line.
4. **If the advance notice was never confirmed before the scan occurs** (still `pending_review`, or `rejected`), the scan resolves no `wrr_items` line and falls through to §6's existing unknown/unmatched exception path (requirements.md R3.3) unchanged — no new bespoke error state is introduced for this case.

This is a pure intake/matching addition to the existing pre-receiving/receiving-bay design; it introduces no new commit-transaction behavior in §9 and no new lot-posting path in §7 — a confirmed advance notice only ever results in an ordinary staged `wrr_items` line, which then goes through this spec's existing commit path exactly like a line created without an advance notice. The confirm/reject/match capability decision is resolved by reusing the existing global `receiving.confirm` capability; the controlled function must independently re-check it.

## 6. Floor scan and reconciliation design

The scan screen is a card/list workflow, not a dense table. It shows one current line/next action, expected total units, expected cartons, scanned cartons, remaining cartons, and a clear exception state. Scanner input is treated as keyboard-like input per `testing.md`; the feature may provide a manual recovery input with the same validation path.

The matcher resolves:

```text
scanned barcode → active item identity → current WRR line(s)
                  → expected quantity/UOM/lot context
```

It rejects wrong WRR, wrong item, unknown item, duplicate/over quantity, invalid UOM, unresolved lot context, and — **added 2026-08-10** — flow-type mismatch (below). A rejected scan does not increment the accepted line count.

**Added 2026-08-06**: a `WAN:<uuid>` payload (per `18-barcode-integration` requirements.md FR-2.3) resolves through a distinct lookup path — `wrr_advance_notices.id` → `matched_wrr_item_id` → the linked `wrr_items` line — before the same scanned-vs-expected reconciliation applies. If the advance notice has no `matched_wrr_item_id` (never confirmed), this falls through to the unknown/unmatched exception path below, per §5.5.

If the item is unknown, the screen routes to the online `06` enrollment flow or records an exception. After enrollment, the scan is repeated and revalidated; the original rejected event is not retroactively accepted.

The legacy disposition value may remain visible in office review, but it is not an action on the floor. The floor supervisor assigns each carton to Storage, Inspection, or Missing before triggering the carton-placement confirmation.

### 6.1 Flow-type cross-check (added 2026-08-10)

**No manual flow-type selection at scan time.** `flow_type` is already required and captured on `wrr_documents` at WRR creation (§2's table, `wrr_documents.flow_type NOT NULL`) and independently on each `items` row at enrollment (`01-core-data-model` design.md §5.7, the unified enrollment form's primary `flow_type` selection). Staff scanning at the receiving bay are never asked to pick a flow — they don't know what's arriving until they scan.

Instead, the matcher adds one more check to the resolution sequence in §6: once a scanned barcode resolves to an active `item`, its own `items.flow_type` is compared against the current WRR's `wrr_documents.flow_type`. A mismatch is rejected through the same exception path as any other wrong-item/wrong-WRR scan (§6, requirements.md R3.3) — this is an additive rejection reason on the existing exception UI, not a new screen or a new UI step.

### 6.2 Carton placement sequence: scan, assign destinations, then confirm (amended 2026-11-04)

One accepted carton/pallet scan identifies the WRR line and makes it eligible for placement; the remaining cartons do not need to be individually re-scanned. Staff then assign the full derived carton count by indexed destination: Storage, Inspection, or Missing. One "Confirm carton placement" command commits the line atomically. Each posted inventory quantity is the assigned carton quantity multiplied by the enrolled item's SPQ.

Sequence for a receiving line:

```text
scan one carton/pallet barcode from the line
   → matches expected WRR line (§6 reconciliation: right WRR, right item,
     flow-type match §6.1, not over/duplicate-scanned)
   → line becomes eligible for placement (line has >= 1 accepted scan and
     is not yet committed)
   → system displays eligible Storage candidates with capacity and active
     Inspection candidates (§6.2a, §10)
   → staff assigns every declared carton to Storage, Inspection, or Missing
     (§6.2b/§6.2d)
   → staff attests that present and Missing cartons are accurately represented
   → staff taps "Confirm carton placement" once for the whole line
   → immediate line commit (§9): creates available and/or quarantined lot
     segments, balances and inventory units for non-Missing cartons, an
     inspection case for Inspection cartons, and an OS&D discrepancy for
     Missing cartons
   → visible per-line "committed" success state
```

`wrr_items.putaway_location_id` is written only when the whole line goes to one Storage location. The commit-time re-validation of every assigned destination's state/type still applies — the suggestion is a recommendation, not a bypass of that check.

### 6.2a Multiple candidate locations per suggestion, not a single recommendation (amended 2026-08-24, carries forward the 2026-08-20 multi-candidate contract unchanged)

**Generalizes, rather than replaces, §10's existing "location/capacity suggestion interface."** §10 already described the interface's data contract as "remaining CBM vs. candidate `locations`" (plural), and the app's `suggestPutawayLocations` query/UI already returns and renders an array of candidates — this section makes the multi-candidate contract explicit for the batch model, unchanged in substance from the 2026-08-20 wording it carries forward (only the calling grain moved back from per-unit to per-line, per §6.2).

The location suggestion, shown once a line has its first accepted scan, SHALL list **every** active `storage`-type `location` that currently has available remaining CBM capacity for at least one more carton of the line's item — not narrowed to a single "best" pick. The selector also lists active `inspection` locations. Staff distribute the line's full declared carton quantity across the listed destinations, with Missing used for cartons that did not arrive.

### 6.2b Quantity split across multiple locations within one line's single commit (amended 2026-11-04)

A line's declared quantity MAY be assigned across more than one Storage or Inspection location within its single batch commit. Storage cartons and Inspection cartons are grouped into separate lot segments because `lots.status` is lot-level; each segment shares the WRR business `lot_number` and source line, while its `lot_location_balances` and `inventory_units` retain the destination-specific quantity/status. Missing slots create no inventory row. The batch model's split is explicit and posts atomically together. See §6.2d and §9 for the exact commit mechanics.

### 6.2c One-QR line confirmation and missing-box placement (approved 2026-09-02)

The Work Queue and staged WRR already provide the expected lines and quantities. The receiving QR scan is a line-identity and physical-confirmation step: one valid QR identifies the matching WRR line and opens that line for placement. It does not create expected lines or require scanning every related label.

The placement selector shows the declared boxes for the confirmed line. Each box is assigned to an eligible Storage location, an Inspection location, or `Missing`. A `Missing` selection is not a location and cannot create an inventory row. The single line commit posts only assigned boxes, creates inventory units only for those boxes, and records the missing count as an OS&D variance. Other WRR lines remain available for receiving while this line is committed.

The parent WRR stays `receiving_in_progress` until every line has a terminal outcome. It then moves to `confirmed`; any shortage is represented by the line quantities and the OS&D summary, not by a new `partial` WRR status.

### 6.2d Carton destination assignment (approved 2026-11-04)

After the one-QR line confirmation, every declared carton is represented in the placement array. Each slot contains either an active storage location, an active inspection location, or `Missing`. The floor screen has no separate Hold/Store disposition toggle.

The commit groups present cartons by destination type. Storage cartons are posted to an available lot segment; inspection cartons are posted to a quarantined lot segment and open an inbound inspection case; Missing cartons are recorded only in the receiving discrepancy. If a line contains both storage and inspection cartons, the two lot segments share the same business `lot_number` and WRR source line but have independent lifecycle status, balances, and receiving transactions.

### 6.3 Inspect-disposition ("Hold") sequence: location first, then scan (legacy compatibility)

An `inspect`-disposition line is **not** scan-first, and this is not inconsistent with §6.2: the putaway suggestion in §6.2 needs the item's CBM/quantity to check remaining storage capacity, but the `inspection` location is a real, enrolled `locations` record with `location_type = 'inspection'` (§2's table; `01-core-data-model` `locationTypeEnum`) — typically a small, fixed set of locations, not a capacity-suggestion problem. There is no reason to gate confirming the hold location behind a scan.

Sequence for an `inspect`-disposition line:

```text
staff selects/confirms the active inspection location
   → staff scans the item
   → matches expected WRR line (§6 reconciliation, including §6.1's
     flow-type check)
   → staff taps "Hold"
   → immediate per-line commit (§9): quarantined lot, lot_location_balances
     at the inspection location, inventory_transactions row, and the
     inspection case event for `11` (§7.3) — all created for this line
     alone
```

This sequence remains supported for pre-receiving compatibility, but the current floor placement flow uses §6.2d: each carton's selected destination determines its outcome and the floor no longer exposes a separate Hold action.

### 6.4 Per-unit Hold override on an otherwise store-disposition line — superseded by carton destination assignment

**Historical context, retained rather than deleted.** A 2026-08-20 Product Owner decision proposed a per-unit "Hold" escape hatch alongside the then-current per-unit "Store" action (former §6.2): each individually scanned unit on a `store`-disposition line would get its own "Hold" button, so one physical unit could be quarantined while the rest of the same line's units proceeded to Store. That proposal was flagged, not resolved — it required a `01-core-data-model` amendment to represent "some units of this line are available, other units of the same line are quarantined," since §7's disposition model assigns exactly one `lots` row with one `status` per WRR line, and no such amendment was ever drafted or approved.

The old per-unit Hold proposal is replaced by §6.2d. The approved carton placement model uses existing `inventory_units` for carton-specific status and creates separate lot segments when one line contains both available and quarantined cartons.


## 7. Inbound receiving disposition

The placement model determines the lot status and inventory posting location created for each carton at confirmation time. The legacy disposition field remains required for WRR compatibility and pre-receiving defaults, but it does not override the committed carton placement.

### 7.1 Legacy disposition compatibility

The legacy disposition value (`store` or `inspect`) remains on each `wrr_items` line for pre-receiving defaults and compatibility. The default is `store`. The system may set or recommend `inspect` automatically when:

- the item's `is_perishable` flag or an explicit inspection-required item flag is active;
- the `flow_type` or vendor party configuration mandates inspection;
- a supervisor explicitly overrides the disposition to `inspect` before confirmation.

The back-office user sets the initial value in the pre-receiving form. It does not replace the floor destination assignment: the selected location type remains authoritative for each carton.

**Updated 2026-11-04 — see §6.2d.** A line may produce one available lot segment, one quarantined lot segment, or both. The line-level field is retained for compatibility; the selected location type is authoritative for each carton.

### 7.2 Storage destination path

```text
scan confirmed + cartons assigned to Storage
        │
        ▼
commit transaction:
  lots created:
    lot_number  = wrr_items.lot_number   (single canonical identifier)
    wrr_item_id = wrr_items.id
    status      = 'available'
        │
        ▼
  lot_location_balances at putaway location:
    qty_received  = confirmed_qty
    qty_remaining = confirmed_qty
    qty_committed = 0
        │
        ▼
  inventory_transactions:
    movement_type  = 'receiving'
    to_location_id = putaway location
        │
        ▼
lot immediately eligible for FIFO/FEFO allocation
```

### 7.3 Inspection destination path

```text
scan confirmed + cartons assigned to Inspection
        │
        ▼
commit transaction:
  lots created:
    lot_number  = wrr_items.lot_number   (single canonical identifier)
    wrr_item_id = wrr_items.id
    status      = 'quarantined'
        │
        ▼
  lot_location_balances at inspection location:
    qty_received  = confirmed_qty
    qty_remaining = confirmed_qty
    qty_committed = 0
    qty_available (derived) = 0   ← NOT allocatable
        │
        ▼
  inventory_transactions:
    movement_type  = 'receiving'
    to_location_id = inspection location
        │
        ▼
inspection case event emitted → 11-transfer-and-inspection owns resolution
```

The `inspection` location is a distinct enrolled `locations` record with `location_type = 'inspection'`. Multiple quarantined lots coexist at this location; each has its own `lot_location_balances` row (the `unique(lot_id, location_id)` constraint ensures one row per lot-location pair).

### 7.4 Quarantined lot: state while awaiting inspection

While a lot is in `quarantined` status at the inspection location:

- `lot_location_balances.qty_remaining` holds the physical quantity.
- `lot_location_balances.qty_committed = 0`; derived `qty_available = qty_remaining - qty_committed = 0`.
- The lot is excluded from all FIFO/FEFO allocation queries. The eligibility gate is `lots.status = 'available'` (see `01-core-data-model` §3, workflow 3); a quarantined lot never satisfies this gate.
- The lot appears in inspection queues and inventory reporting but is clearly marked non-available.
- No pick-list or commitment may be created against this lot until `11` transitions it to `available`.

### 7.5 Resolution paths (owned by `11-transfer-and-inspection`)

All post-quarantine state transitions are owned by `11`. The `07` commit emits the inspection case event; it does not implement or duplicate resolution logic.

| Inspection result | Action | Resulting lot state |
| --- | --- | --- |
| Pass | `lots.status` → `available`; `lot_location_balances` updated or transferred to putaway location; `inventory_transactions` with `movement_type = 'transfer'` from inspection to putaway. | `available` at putaway location |
| Fail — return to party | Return-to-party process; `lots.status` → `depleted`; inventory transaction records the return quantity. | `depleted` |
| Fail — hold | Lot remains `quarantined`; held pending further review or escalation. | `quarantined` (held) |
| Fail — write-off | Write-off process; `lots.status` → `depleted`; inventory transaction records the write-off quantity. | `depleted` |

**State diagram:**

```text
             quarantined
                  │
      ┌───────────┼────────────────────┐
      ▼           ▼                    ▼
[inspection    [fail: hold]     [fail: return /
    pass]                         write-off]
      │           │                    │
      ▼           ▼                    ▼
  available   quarantined           depleted
  (transferred  (held, pending     (returned to
  to putaway)    review)            party or
                                   written off)
```

## 8. Inbound inspection design

Inbound physical inspection is recorded during the `receiving_in_progress` phase, before confirmation. It captures conformance/non-conformance for physical issues found at arrival (wrong items, damaged cartons, quantity mismatches, paperwork failures).

This is distinct from the post-commit quarantine resolution described in §7.5:

- `wrr_inspection_logs` records the physical conformance observation during receiving.
- The carton destination assignment determines where each committed carton is posted at confirmation time.
- Post-commit inspection of a quarantined lot is owned by `11`.

Inspection observations during receiving:

- Conformance allows the related line to proceed to confirmation.
- Non-conformance (`actionTaken = 'quarantined'`) indicates the goods need post-commit inspection; affected cartons should be assigned to an active `inspection` location.
- Non-conformance (`actionTaken = 'returned_to_vendor'`) means the goods are rejected outright and SHALL NOT be committed as inventory.
- Non-conformance (`actionTaken = 'accepted_with_variance'`) allows commit with noted variance; disposition may be `store` or `inspect` depending on the nature of the variance.

Evidence uses private Supabase Storage and inherits WRR/party scope. Automated email alerts, if required, are emitted from the committed server/domain event through `04` and do not determine whether inventory was posted.

`11-transfer-and-inspection` may later define transfer-specific inspection state; it must not reuse inbound WRR conformance statuses or silently change receiving commit rules.

## 9. Receipt commit and idempotency

**Updated 2026-11-04 (supersedes the floor Store/Hold wording):** each WRR line commits as its own atomic step when staff confirm the carton placement. The commit may post storage cartons, inspection cartons, both, or only a shortage outcome. This preserves the per-line transaction boundary while making the carton destination authoritative.

**History note (2026-08-20 → 2026-08-24).** Between these dates, this section briefly described a finer-grained per-unit commit loop — the atomic step being one physical unit rather than one line — implemented as `commitStoreUnit`/`commitInspectLine` and real-Postgres-verified 2026-08-21. A separate branch (`fix-it-felix`) proposed a batch/whole-line commit model instead; the two were merged 2026-08-24 as a genuine unresolved contradiction (former §9.0). **Product Owner decision, 2026-08-24: the batch/whole-line model below is authoritative; the per-unit model is retired and has been deleted from the codebase** — `commitStoreUnit`, `commitInspectLine`, and the per-unit idempotency-key mechanism no longer exist. `commitWrrLine` (`lib/actions/receiving.ts`) is the one commit function for both dispositions. `08-outgoing-withdrawal-and-two-stage-commitment` requirements.md R3.3's exact-box dispatch-scan guarantee, which the per-unit model was originally checked against, is preserved under the batch model because `inventory_units` (step 8 below) is still populated from each physical box's actually-assigned location at the line's single commit, using a deterministically derived identity rather than an unverified freehand slot number — see step 8.

### Line commit command — the current, authoritative sequence

Each line's commit receives the WRR ID, the specific `wrr_items.id`, and the line's placement — either a single `location_id` (the whole line to one place) or a batch placement (`allocations`: explicit per-location carton quantities, or `unit_location_ids`: one destination per physical carton, index-aligned with the line's derived carton count; an empty slot means `Missing`) plus a placement attestation. Within one transaction, for that line alone, it:

1. verifies the line is still in a commit-eligible state (`wrr_documents.status = 'receiving_in_progress'`, this line not already committed — the idempotency check described below);
2. verifies the line's active item/party references, flow partition, and required lot metadata (a resolved `itemId` and a compatible legacy disposition value);
3. resolves the requested placement — a single `location_id`, or a batch placement derived from `allocations`/`unit_location_ids`. A batch placement requires the placement attestation and an index for every declared carton. The assigned total may be lower than the derived carton count only when the remaining slots are explicitly `Missing`;
4. verifies every assigned location is active and has the matching type (`storage` or `inspection`) and re-checks storage capacity at commit time;
5. creates an available lot segment for storage cartons and a quarantined lot segment for inspection cartons, copying the same canonical `lot_number` and WRR source line to each segment;
6. inserts one `wrr_item_putaway_allocations` row per assigned storage location — a staged/audit record of the placement, not itself a stock table;
7. inserts one `lot_location_balances` row per assigned location, with that location's assigned quantity as both `qty_received` and `qty_remaining`, `qty_committed = 0`;
8. inserts one `inventory_units` row per non-Missing physical box, keyed to a stable, reprint-safe identity derived from `(wrr_item_id, box_index)` and that box's assigned `location_id`, with status derived from the destination type;
9. sets `wrr_items.putaway_location_id` to the single assigned Storage location when the whole line went to one place (§5.1), and leaves it unset for mixed, split, or Inspection placement;
10. inserts one immutable `inventory_transactions` row per assigned location, each with `movement_type = 'receiving'` and `to_location_id` set to that allocation's location;
11. for any inspection assignment, emits an inspection case event for each quarantined lot segment linked to the lot and WRR line;
12. marks the line's terminal committed state (`wrr_items.committed_at`) and re-evaluates the parent WRR's aggregate completion state, updating `wrr_documents.status` accordingly (see the `wrr_status` note below);
13. records audit/correlation data according to the approved cross-cutting design.

The `lot_location_balances` rows created by each commit are the authoritative source for `lot_inventory_totals`. No other balance ledger or aggregate table is created or maintained by this feature.

**Idempotency (re-affirmed 2026-08-24, retires the 2026-08-20 per-unit-scoped mechanism).** `wrr_items.committed_at` is both the line's terminal-state marker and its idempotency gate: a conditional `UPDATE ... WHERE committed_at IS NULL` claims the right to post this line's inventory rows — exactly as it did before the 2026-08-20 per-unit re-scoping temporarily split those two roles apart into a line-level terminal marker plus a separate per-unit idempotency-key mechanism (§4). A retried or duplicate commit request for an already-committed line observes the prior successful result rather than re-posting inventory. The existing `BEFORE UPDATE` trigger protection (`wrr_items_protect_committed_at`, migration `0022_receiving_inventory_insert_policies.sql`) is unaffected — it still only ever transitions `NULL → non-NULL` once.

A failed line commit rolls back completely for that line only; it remains in its pre-commit scanned/pending state and the result is a safe, recoverable error. A failure on one line has no effect on any other line's already-committed state.

**Resolved 2026-08-10, re-affirmed 2026-08-24 (Product Owner decision)**: `wrr_status` stays as-is — `staged_pending_arrival`, `receiving_in_progress`, `confirmed`, `cancelled`. No new enum value is added. `receiving_in_progress` covers the entire window from the first line committing through the last, whether 0 or N-1 of N lines are done; which lines are committed and which are pending is tracked at the `wrr_items` row level (§5.2's scan-line state), not on the parent WRR status. `wrr_documents.status` transitions to `confirmed` only once every line on the WRR has reached a terminal committed state. (The brief 2026-08-20/21 per-unit re-scoping applied this same reasoning one level down, to units within a line; that finer-grained window no longer exists now that the per-unit model is retired, so this resolution reverts to its original, simpler 2026-08-10 form.)

This also corrects a stale reference: the 2026-08-09 cancellation-resolution entry in `revision-log.md` described a cancelled-with-some-lines-committed WRR as closing with "`partial` status" — that value was never actually added to the schema, and per this decision it never will be. A cancelled WRR with some lines already committed closes with `wrr_status = 'cancelled'`; the already-committed lines' `lots`/`lot_location_balances`/`inventory_transactions` rows stand as posted (nothing about those rows is undone by cancellation). "Partial" describes the *outcome* in prose, not a distinct status value. See `revision-log.md`'s 2026-08-10 entry for the correction.

**Added 2026-08-10 (rbac-rls-reviewer gap fix, `0022_receiving_inventory_insert_policies.sql`), unaffected by the 2026-08-24 batch-model decision**: two contained gaps in the line commit path's DB-layer protection are closed. (1) `lots`, `lot_location_balances`, and `inventory_transactions` previously had SELECT-only RLS policies and grants — `commitWrrLine`'s inserts into all three were relying on no enforced INSERT policy at all. INSERT policies gated on `receiving.confirm` (and, for `inventory_transactions` only, also `dispatch.execute`, since `dispatchPickList` in `08` also inserts there) plus matching narrow `GRANT INSERT` are added; `wrr_item_putaway_allocations` (migration `0032`) carries its own equivalent INSERT policy gated on `receiving.confirm`. (2) `wrr_items.committed_at` (this section's idempotency gate) had no protection against being reset from a timestamp back to `NULL` by a later UPDATE — a `BEFORE UPDATE` trigger (`wrr_items_protect_committed_at`) now rejects any attempt to change `committed_at` once it is non-NULL, closing the double-post risk without adding a `WITH CHECK` clause to `wrr_items_update` (which deliberately has none, per its own comment in `0012_receiving_disposition_and_policies.sql`).

## 10. Putaway and incoming ledger

Receiving consumes the approved location/capacity suggestion interface. It may display remaining CBM and candidate `locations`, but it does not create a second capacity calculation or own location enrollment. Storage recommendations apply to available lot segments; quarantined segments at `inspection` locations are handed off to `11` for resolution before any putaway recommendation applies.

The location suggestion interface is invoked after the first accepted scan, before the carton-placement commit: scan → suggested destinations → assign placement → confirm carton placement. This is not a new capacity calculation or location-enrollment path.

**Granularity:** the interface is called once per line, after that line's first accepted scan. It returns eligible Storage candidates with capacity and the active Inspection candidates; the floor placement selector lets staff assign each carton to Storage, Inspection, or Missing.

The Incoming Ledger is a server-side query/view over `inventory_transactions` filtered by `movement_type IN ('receiving', 'putaway')`, joined through approved relationships for WRR, item, lot, party, user, and location display. The query validates date range, inventory model, search length, and bounded pagination before SQL. It is read-only and permission-gated; historical corrections are new domain transactions, never ledger edits.

**Reached via `/receiving`, not a separate route (updated 2026-08-09).** The Incoming Ledger is the "Ledger" tab on `receiving/page.tsx` (`?tab=ledger`), confirmed-only with no status filter shown, alongside the default "Work Queue" tab (all statuses, filterable) that was already `receiving/page.tsx`'s existing content. There is no standalone `/incoming-ledger` route — see §3's route block.

The WRR queue status selector submits its server-query form immediately on selection. The selected status remains encoded in the URL for refresh, sharing, pagination, and authorized server-side filtering; there is no separate visible Apply control or redundant page-header Filter action.

**Column list (added 2026-08-08)**, following the same field set and "Reference" column convention already established for `01-core-data-model`'s `location_transaction_ledger`/`party_transaction_ledger` (design.md §3 item 4), so all of this project's transaction-ledger surfaces read consistently:

| Column | Source |
| --- | --- |
| Date/time | `inventory_transactions.created_at` |
| Transaction # | `inventory_transactions.transaction_number` |
| Movement type | `inventory_transactions.movement_type` (`receiving` \| `putaway`) |
| Item | `items.code` / `items.name` via `inventory_transactions.item_id` |
| Lot number | `lots.lot_number` via `inventory_transactions.lot_id` |
| Qty | `inventory_transactions.qty` |
| To location | `locations.label` via `inventory_transactions.to_location_id` (the putaway or inspection location) |
| WRR # | `wrr_documents.wrr_number` via `inventory_transactions.wrr_id` |
| Vendor party | `parties.name`/`code` via `wrr_documents.vendor_party_id` |
| Performed by | `performed_by_user_id` resolved to display name |
| Reference | `inventory_transactions.commercial_invoice_no` |

`from_location_id` is not shown — incoming movements originate outside the warehouse (no source location), so this column is intentionally omitted rather than displayed empty. Flow type (`inventory_transactions.flow_type`) is available for filtering (VMI/Trading/Supplies) but not a default visible column, consistent with the collapsed-row density this table targets.

## 11. Offline, realtime, and infrastructure boundaries

- Only scan/reconciliation capture may be proposed for Tier 1 offline support, and each operation needs an explicit policy from this spec plus `03`.
- WRR creation/edit, CIPL upload, unknown item enrollment, inspection resolution, receipt confirmation, and carton placement confirmation are Tier 2/online-only in v1. Scanning/reconciling a carton (recording that it was seen) remains the only Tier 1 candidate; destination suggestions and the carton-placement commit require an online round trip.
- On replay, the server re-authenticates and rechecks WRR status, current capability/scope, item/party state, quantity, disposition values, and idempotency. Offline data cannot create inventory directly.
- Realtime may invalidate a WRR list/attention state; authoritative refetch is required.
- CIPL/evidence files use private Storage and signed/session-authorized access.
- Sentry/monitoring receives redacted correlation/error data only.

## 12. Design verification before approval

- [x] Reconcile WRR status, line, inspection, lot, and ledger columns with approved `01-core-data-model`; confirmed from approved schema — all field names, types, and relationships verified. The `disposition` field on `wrr_items` is the only net-new field identified; a `01` schema amendment is required before implementation.
- [x] Confirm whether `wrr_inspection_logs` is retained as the inbound inspection record and define its final resolution fields — confirmed retained; `conformance_status`, `non_conformance_reason`, `remarks`, `evidence_photo_url`, and `action_taken` are confirmed from the approved schema.
- [ ] Confirm receipt commit and RLS policy matrix with `02-rbac-roles`.
- [ ] Confirm the exact Tier 1 scan command and rejection behavior with `03-offline-mode-and-client-storage`.
- [ ] Confirm Auth, Storage, email, idempotency, and server transaction boundaries with `04-services-and-infrastructure`.
- [ ] Confirm floor/office routes and feedback contracts with `05-ui-shell-and-navigation`.
- [ ] Confirm unknown item recovery with `06-party-and-item-enrollment`.
- [ ] Confirm inspection case event contract and resolution state transitions with `11-transfer-and-inspection`.
- [ ] Have `offline-sync-reviewer`, `rbac-rls-reviewer`, and `design-system-auditor` review before approval.
- [x] **Added 2026-08-06, resolved 2026-08-06**: `01-core-data-model`'s `wrr_advance_notices` schema amendment (design.md §6) has passed three real-Postgres `db-migration-verifier` passes (schema, full RLS policy, remaining test scenarios — all PASS), and `02-rbac-roles`'s `shipment_labels.generate`/`wrr_advance_notices` RLS pattern (design.md §3.2/§7.4/§7.4a) has been through two `rbac-rls-reviewer` rounds with every finding closed and confirmed (see `revision-log.md`'s 2026-08-06 entries). This closes the specific gate this checkbox named — it does not by itself constitute `01`'s or `02`'s own approval process reopening (both remain `Approved` for their prior content), and it does not cover `07`'s own new §5.5/§6 additions, which are a separate, narrower `rbac-rls-reviewer` pass (in progress).
- [ ] **Added 2026-08-10, not yet resolved, scope updated 2026-08-24, `commit-validation.ts` defect fixed 2026-08-24 (see note below)**: the per-line-immediate-commit / scan-then-suggest-location design (§4, §5.1, §6.1–§6.3, §9, §10) has not been through `db-migration-verifier` or `rbac-rls-reviewer` in its current (batch, 2026-08-24) form. This checkbox stays open until `lib/receiving/wrr-schema.ts`, `lib/receiving/scan-matcher.ts`, `lib/receiving/commit-validation.ts` (now reconciled to the batch model, code-side — see the note below), `lib/actions/receiving.ts`, and the floor UI (`app/(authenticated)/receiving/[wrrId]/receive/page.tsx`, `PutawayLocationSelector.tsx`) go through the actual `db-migration-verifier`/`rbac-rls-reviewer` passes named above, which have not happened yet.
- [x] **Added 2026-08-10, resolved 2026-08-10, re-affirmed 2026-08-24**: `wrr_status` needs no new value for the per-line-commit normal path — Product Owner decided `receiving_in_progress` already covers "some lines posted, not yet all," since per-line completion is tracked on `wrr_items`, not the parent WRR status. See §9's resolution and `revision-log.md`'s 2026-08-10 entry, which also corrects the 2026-08-09 cancellation entry's stale "`partial` status" wording (no such enum value exists or will be added; a cancelled-with-partial-completion WRR closes as `cancelled`).
- [x] **Added 2026-08-20, RESOLVED 2026-08-24 — moot, not by `01`'s process but by retirement of the mechanism it depended on**: §6.4's per-unit Hold override on an otherwise `store`-disposition line is superseded — the per-unit commit loop it would have attached to no longer exists. `01-core-data-model` is not being asked to resolve the underlying lot/status representation question at this time; if a batch-model-shaped successor is ever drafted (requirements.md §5a Item 4), it will need its own verification pass then.
- [x] **Added 2026-08-20, RESOLVED 2026-08-24**: the per-unit scan-suggest-commit loop, its multi-candidate location list, and its multi-location split are retired along with the rest of the per-unit model (§6.2–§6.2b now describe the batch model instead). The multi-candidate location list and multi-location split concepts carry forward into the batch model unchanged in substance — see the checkbox above for the batch model's own outstanding verification gate.
- [x] **Added 2026-08-24 (merge reconciliation), RESOLVED 2026-08-24 (Product Owner decision)**: the batch putaway allocation model (formerly §9.0) is authoritative; the per-unit scan-suggest-commit model is retired. `08-outgoing-withdrawal-and-two-stage-commitment` requirements.md R3.3's exact-box dispatch-scan guarantee is preserved because `inventory_units` is still populated from each physical box's actually-assigned location at the line's single commit (§9 step 8), using a deterministically derived identity, not an unverified freehand slot number. See `specs/00-steering/revision-log.md`'s 2026-08-24 entry for the full account.
- [x] **Added 2026-08-24, RESOLVED same day (code fix)**: `lib/receiving/commit-validation.ts`'s `validateLineCommit` and its test file had encoded the retired per-unit model's scan-completeness gate for `store` lines (rejecting a commit whenever `scannedQty >= expectedQty`), which `commitWrrLine`'s batch path (forcing `scannedQty = expectedQty`) would have always failed as "already fully committed." Root cause: `fix-it-felix` never touched this file, so git's clean auto-merge silently kept `v1`'s stale per-unit version. Fixed by replacing both files wholesale with `fix-it-felix`'s already-batch-compatible versions. `npx tsc --noEmit` and the full `npx vitest run` (1894 tests) are clean. Real-Postgres re-verification of this path remains open — see `revision-log.md`'s 2026-08-24 entry and the checkbox above.

## Material expiry policy amendment (2026-11-04)

Status: Approved

The [Material expiry policy amendment](../00-steering/material-expiry-policy-amendment.md) R1–R8 and D1–D5 is incorporated into this feature's requirements/design/tasks. Product Owner explicitly approved implementation on 2026-11-04; System supplies the second specification sign-off under the standing convention after design reconciliation. Canonical storage/state/security choices are in `01`/`02`. Runtime implementation and verification remain separately tracked; approval is not a claim that tests or deployment passed.

Evaluate expiry at receipt commit; block-policy expired cartons go to Inspection, while permissive-policy Storage acceptance requires recorded acknowledgement and reason.

The linked approved amendment governs this feature's expiry behavior. Its specification sign-offs authorize implementation; applicable unit, real-Postgres, security, integration and E2E checks remain mandatory before implementation completion is claimed.

## Superseded 2026-12-13 design amendment

The [mixed-pallet receiving amendment](amendment-mixed-pallet-receiving.md) supplied the pallet-scoped staging and commit baseline. Its storage-location behavior is superseded by the approved 2026-12-17 storage-only location-split amendment above: one original pallet/QR is retained while destination allocations are persisted separately.

## Reconciled design — receiving line loop and placement commit (2026-12-10)

Reconciled 2026-12-10 from approved amendments. Approval recorded in `00-steering/revision-log.md` (2026-12-10 approval entries). Open questions inside each amendment remain open.

**Dependencies (added):** `01-core-data-model` (`wrr_items`, `receiving_lot_groups`, `lots`, `lot_location_balances`, `inventory_units`, `pallets`, `locations`), `23-carton-level-traceability` (pallet and carton identity, label rules), `11-transfer-and-inspection` (inspection cases), `06-party-and-item-enrollment` (unknown-item hold), `03-offline-mode-and-client-storage` (commit is online-only).

### Replaces design §6.2 for pallet-mode items

Sequence per line:

1. Select line. Enter lot groups (lot number, destination, blind count per pallet).
2. Scan each pallet. Print its pallet label.
3. Unwrap and split if needed (child pallets, counts re-verified).
4. Place each pallet or loose group: scan empty position, then pallet, then confirm.
5. Confirm placement: one command commits the line. Creates lot segments, `lot_location_balances`, `inventory_units`, and `inventory_transactions`. Missing creates nothing.

§6.2 per-carton scan wording still applies to `carton` scan-mode items.

### Inspection

Inspection destination creates quarantined stock and one inspection case per lot group (`11` reconciliation). A discrepancy and an inspection case are separate records.

### Open design points

Commit grain (whole line or per pallet), blocked-line handling, and lot pre-fill are open (`amendment-receiving-line-loop.md` §5).

## Approved amendment — pallet-only physical identity (2026-12-17)

For new receiving workflows, the physical handling identity is one ID-only QR per pallet. Receiving SHALL record item/lot/carton quantities through the approved receiving manifest; it SHALL not generate, require, accept, or print per-carton identity or labels. The Pallet ID QR is printed, applied, scanned for placement, and resolves to the live pallet manifest/location. Existing carton rows and historical scan data may remain for audit and migration compatibility, but are not new operator identity or proof requirements.

- Product Owner: User, approved in conversation, 2026-12-17.
- Second approver: System standing approval convention, 2026-12-17.

## Superseded amendment — Receiving physical-fit approval (2026-12-19)

Superseded by the Product Owner's 2026-12-19 Receiving Step 2 correction. Receiving does not require physical-fit checks or supervisor approval. Missing location dimensions or weight limits cannot block location assignment, saving, or confirmation. Preserve active Storage location, CBM capacity, pallet-count, carton conservation, expiry, identity, authorization, and transaction safeguards. This does not change physical-fit controls for unrelated workflows.

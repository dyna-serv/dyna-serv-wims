# Outgoing Withdrawal & Two-Stage Commitment — Design

## Approved UI amendment — source pallet QR reminder (2026-12-27)

Place a compact inline info notice directly after the grouped source-pallet
details on the Picking scan step. Use the exact approved reminder copy, a
decorative info icon, a subtle semantic amber or blue surface, and wrapping
text. On Confirm Picking, repeat the notice only if the selected carton count
for any scanned source allocation is below its required available count; in
the completed confirmation state, show it only if recorded picked cartons are
below the allocated required cartons after released quantities. The notice is
informational and does not change scan inputs, picking actions, or dispatch
eligibility. A full-pallet dispatch may carry its QR attached to the pallet.

Reviewed current Apple HIG Layout, Color, and Accessibility guidance. Applied
compact responsive layout, contrast, and text-plus-icon information cues as
accessible web patterns; no Apple-platform conformance is claimed. Follow the
WIMS mobile-first floor UI plan and the canonical user-facing message guide.

Product Owner approval: User, explicit implementation request, 2026-12-27.
Second approval: System standing technical approval convention.

## Approved UI amendment — compact responsive queue rows and search (2026-12-26)

Use one queue card structure for Picking and Dispatch. The leading block
contains the semibold navy Pick List ID and one compact wrapping line for
customer, Inventory Model, and created date. The trailing block contains the
status badge and existing next action. At mobile widths, metadata wraps and the
status/action block stacks; at wider sizes, details and status/actions align
left and right in a compact row. Search is controlled in the client and
debounced before replacing the current queue URL, which continues to load
server-filtered results. Search does not alter queue status counts or row
eligibility.

Reviewed current Apple HIG Lists and Tables, Search Fields, Layout, and
Accessibility guidance with local `ui-ux-pro-max` responsive, compact
hierarchy, keyboard-focus, and touch-target guidance. Applied accessible web
patterns using the existing WIMS navy and semantic status colors. No
Apple-platform conformance is claimed.

Product Owner approval: User, explicit implementation request,
2026-12-26. Second approval: System standing technical approval convention,
2026-12-26.

## Approved amendment — simpler Outgoing queue rows (2026-12-26)

Picking and Dispatch rows omit picked-carton counts. Pending dispatch-review
rows use the existing **Pending Approval** status badge as the sole pending
state label and render no Awaiting Supervisor text or action. Dispatch remains
available only for current `for_dispatch` records.

Reviewed current Apple HIG Lists and Tables and Accessibility guidance, along
with local `ui-ux-pro-max` compact layout, status visibility, and accessibility
recommendations. Kept the status explicit and the rows scannable using the
existing responsive web pattern. No Apple-platform conformance is claimed.

Product Owner approval: User, explicit instruction in conversation,
2026-12-26. Second approval: System standing technical approval convention,
2026-12-26.

## Approved amendment — direct Pick List approval decisions (2026-12-26)

Pick List review shows direct Approve and Reject buttons. It has no decision
note inputs or intermediate confirmation step. An omitted reason is stored as
NULL on the append-only decision record; actor, outcome, and timestamp remain
recorded. Server authorization, self-review, expiry, target freshness, and
one-decision transition checks remain unchanged.

Reviewed current Apple HIG Buttons and Accessibility guidance, plus the local
`ui-ux-pro-max` accessibility, touch-target, and feedback guidance. Applied
these through semantic web buttons, visible keyboard focus, and at least 44px
action targets. No Apple-platform conformance is claimed.

Product Owner approval: User, explicit instruction in conversation,
2026-12-26. Second approval: System standing technical approval convention,
2026-12-26.

## Approved amendment — no Pick List reservation or review expiry (2026-12-26)

New Pick List `inventory_commitments` and Pick List initial/dispatch
`approval_requests` store NULL in their respective expiry fields. Read and
decision paths treat those Pick List workflow records as non-expiring while
continuing to require `status = 'active'` for a commitment. Dispatch readiness
and dispatch execution do not compare Pick List reservation timestamps with
the current time. Disable the Pick List commitment expiry sweep so it cannot
release reserved balances on a timer. Preserve status-transition, approval,
snapshot, CAS, and idempotency guards. Other approval/commitment types keep
their own expiry behavior, and lot expiry eligibility is unchanged.

No historical quantities, balances, commitment rows, pallet allocations, or
movement records are rewritten. Existing Pick List records that are still
active remain active even if they carry an old elapsed timestamp.

Product Owner approval: User, explicit instruction in conversation,
2026-12-26. Second approval: System standing technical approval convention,
2026-12-26.

## Approved amendment — compact Outgoing queues (2026-12-26)

Keep the existing queue records, transitions, and QR screens. Replace the
oversized queue headers and cards with a shared compact list treatment. Use
server-side Pick List/customer search. Dispatch counts query undeleted
`pending_dispatch_approval` and `for_dispatch` records. Picking counts query
all undeleted `for_picking` records, then identify progress from persisted
`pick_list_pallet_allocations.picked_qty` and recorded allocation activity;
never infer progress from opening the screen. Count queries cover the full
queue independent of row limits. Rows show status, creation date, customer,
and picked cartons/progress. A pending dispatch-review row has an Awaiting
Supervisor label and no dispatch link; approved rows retain the existing
Dispatch route. Picking rows preserve the existing pick route, with Start or
Resume determined from saved activity. This is a queue presentation/search
change only; existing scanning interfaces and inventory mutations are not
changed.

Reviewed current Apple HIG Lists and Tables, Tab bars, Accessibility, and
Notifications guidance. Apply concise scan-friendly rows, responsive
navigation, clear actionable badges, and visible statuses with WIMS web
patterns; no Apple-platform conformance is claimed.

Product Owner approval: User, explicit implementation request, 2026-12-26.
Second approval: System standing technical approval convention, 2026-12-26.

## Approved amendment — dispatch review rejection correction (2026-12-28)

Dispatch rejection projects `needs_revision`, distinct from `for_picking`.
The Pick List register exposes a correction action to the existing pallet
picking surface. A guarded correction command locks the list, latest rejected
dispatch-review request, allocations, and source contents; it restores only
already-picked cartons/units to their original `pallet_contents` rows, clears
the picked projection, appends pallet event evidence, and preserves all
reservations and released quantities. A non-void outbound manifest or any
source-content conservation violation blocks correction. This operation does
not write inventory transactions or change location balances. Normal scan,
pick, and snapshot submission then operate on the same Pick List, with a new
append-only dispatch-review request after resubmission. Dispatch guards remain
`for_dispatch` only.

Reviewed Apple HIG Layout, Feedback, and Accessibility topics alongside the
WIMS UI/UX design plan and canonical message guide. Applied clear status,
recovery action, and keyboard-accessible form controls as web patterns.

Approval: Product Owner User, explicit instruction in conversation,
2026-12-28. Second approval: System standing technical approval convention.

## Approved UI amendment — centered queue date and status (2026-12-27)

At wide sizes, each shared Picking/Dispatch queue row uses four aligned
regions: Pick List and customer/model details at the leading edge, date/time
centered in the middle, status centered vertically, and the existing action at
the trailing edge. At narrower sizes, retain the same reading order and let
date and status/action use separate centered rows. The date must not be folded
back into the customer metadata line. Use the existing compact spacing, colors,
and minimum touch targets.

Reviewed current Apple HIG Layout and Lists and Tables guidance. Applied
deliberate alignment, content-driven responsive layout, and readable row
scanning. Reviewed local `ui-ux-pro-max` touch-spacing and responsive-layout
guidance; retained at least 8px between adjacent controls and the WIMS design
system. No Apple-platform conformance is claimed.

Product Owner approval: User, explicit instruction in conversation,
2026-12-27. Second approval: System standing technical approval convention.

## Approved amendment — compact Pick List register actions (2026-12-26)

The table uses Date, Pick List #, Inventory Model, Recipient, Status, and
Actions. Date is short and sortable; Pick List # is plain text. A row opens
read-only details, while action controls stop row navigation. PDF is always
available. Edit/Delete require `allocated`, no prior initial review request,
and `pick_list.execute`. The server repeats those checks under row locks.
Delete releases active `inventory_commitment_lines` and matching
`lot_location_balances.qty_committed`, voids reserved
`pallet_pick_allocations`, releases `inventory_commitments`, and sets
`pick_lists.deleted_at` in one transaction. Existing `pick_lists` and approval
tables remain authoritative; no migration is needed. Keep the existing WIMS
table design and compact touch targets. Previous Apple HIG Lists and Tables,
Disclosure Controls, Buttons, and Accessibility review applies to this
targeted register change.

Status: Approved. Product Owner approval: User, explicit instruction in chat,
2026-12-26. Second approval: System standing approval convention, 2026-12-26.

## Approved amendment — Dispatch Queue pending-review visibility (2026-12-26)

The existing Dispatch Queue query includes both `pending_dispatch_approval`
and `for_dispatch`. The row status badge distinguishes pending Supervisor
review from approved dispatch work. Pending rows have no dispatch link or QR
verification control; `for_dispatch` rows use the existing dispatch route.
Successful final dispatch redirects to Outgoing → Outgoing Ledger only after
the existing idempotent inventory/ledger command confirms success. Completing
picking redirects to Outgoing → Dispatch Queue, with the pending row visible.

Product Owner approval: User, explicit instruction in conversation, 2026-12-26.
Second approval: System standing technical approval convention, 2026-12-26.

## Approved amendment — Outgoing picking queue and two-stage Pick List review (2026-12-26)

The existing `pick_lists.status`, generic `approval_requests` and append-only
`approval_decisions` remain authoritative. First-stage review type is
`pick_list_initial_review`; dispatch-stage review is
`pick_list_dispatch_review`. The server owns the transition graph:
`allocated` → `for_picking` → `pending_dispatch_approval` → `for_dispatch` →
`dispatched`. Initial rejection archives the request as `rejected` and releases
its untouched reservation; corrections require a replacement Pick List. A
dispatch-review rejection returns the record to `for_picking`; no inventory
ledger mutation occurs at either rejection.

The Pick Lists route is a request register, not an execution queue. Its Open
Queue contains `allocated` requests only; history shows the non-deleted later
statuses and Deleted remains separate. Rows open compact read-only details. The
table does not render Continue Picking or Request Picking Approval actions.
The detail/review surface may submit the initial request and may edit only an
unsubmitted or rejected request through the existing revision-safe command.
Pending request payloads are immutable. Delete/cancel remains unavailable once
a request has been submitted or physical evidence exists.

The Outgoing route presents three tabs: Picking Queue, Dispatch Queue, and
Outgoing Ledger. The Picking Queue selects undeleted `for_picking` records and
links directly to the existing `/pick-lists/[id]/pick/pallets` interface. That
interface keeps its QR/camera/manual scan controls and exact pick confirmation.
Complete Picking validates server-confirmed source-pallet allocations,
conservation against line demand, and unresolved discrepancies. It freezes an
actual pick snapshot, writes one pending dispatch-review request, and moves the
list to `pending_dispatch_approval` in the same transaction. It does not change
`lot_location_balances.qty_remaining` or `qty_committed`.

Supervisor approval rechecks request snapshot freshness and
`pick_list.approve`; approval moves the list to `for_dispatch`, which alone
feeds the Dispatch Queue. Rejection records its required reason and moves the
list back to `for_picking` for physical correction. The current
`/pick-lists/[id]/dispatch` QR verification surface and
`dispatchPickList` command remain the final mutation boundary. They revalidate
approved actual picks, reserved quantities, expiry, and discrepancies and
write the existing inventory transaction exactly once. Success sets
`dispatched` and places the record in the Pick Lists archive. The Outgoing
Ledger remains read-only and unchanged.

The existing status migration and text-valued approval types are reused. Do
not introduce a duplicate queue table, a new inventory deduction at picking,
or a Dispatch UI redesign. Verify the Preview migration state before deciding
whether any additive migration is necessary.

## Approved UI amendment — outgoing queue placement

The active physical work queues live only under Outgoing. Pick Lists retains
request submission, correction, PDF, read-only detail/history, and archive
views. Queue tabs and row status copy must identify `Pending Picking Approval`,
`For Picking`, `Pending Dispatch Approval`, `For Dispatch`, and `Dispatched`.
Approval Queue keeps the Picking Approval and Dispatch Approval categories;
each decision panel shows its frozen request snapshot and approval history.
Picking Queue and Dispatch Queue share the existing compact row hierarchy and
status treatment. Dispatch scanning controls and page flow stay as implemented.

Status: Approved
Historical outgoing import design is amended by [amendment-historical-outgoing-import.md](amendment-historical-outgoing-import.md); original design remains otherwise unchanged.
Updated: 2026-11-04 (DRA import runtime contract; approval unchanged)

## 1. Design intent

### Approved amendment — WRR-derived Pick List Item Code (2026-12-26)

Keep the Customer PN selector and Pick List Item Code as separate values. On
item selection, initialize the editable Item Code from the recommended source
lot's WRR `customerItemCode`, or `""` when unavailable. An explicit source
selection refreshes that default; operator edits then stay in the draft. Send
the value with each source allocation and persist it to
`pick_list_items.item_code`, preserving `""`. This snapshot is descriptive;
the server still validates enrolled item identity, stock, lot, location,
quantity, SPQ, and allocation. Do not show the base-units-per-box helper copy;
keep the calculated units value and all existing quantity checks.

Reviewed current Apple HIG Text Fields, Labels, and Accessibility topics on
2026-12-26. Applied clear persistent labeling, direct editability, and
keyboard-accessible focus as web patterns; no Apple-platform conformance is
claimed.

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
    [pickListId]/pick/page.tsx  # floor pick execution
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

Each row displays the selectable Internal Item Code first, then the read-only Customer Part Number inherited from that item's Data Management record, followed by item description, lot number, selected location, boxes, UOM/SPQ, and source availability. DRA customer references can assist matching but do not replace the selected catalog value. The UI may show the FIFO/FEFO recommendation, but every selection is revalidated by the server. The draft can contain many item codes, but only one Organization and Inventory Model; a mixed-organization or mixed-model request is rejected before any reservation is made. For this identity-field clarification, reviewed Apple HIG Text Fields and Labels guidance: label fields clearly, keep inherited information uneditable, and retain legible, consistently spaced form controls; applied as web UI guidance.

## Approved floor workflow amendment — scan source, confirm pick, confirm dispatch (2026-12-24)

Picking uses the committed allocation board as its authority. A scanner may read any assigned source Pallet ID in any order. The server resolves the scan to the pick list's current source allocations and returns the item, lot, location, and remaining reserved carton quantity. A successful scan only selects/reviews the source; it does not mutate inventory. The user then explicitly confirms the normal pick, which records the exact remaining reserved cartons. There is no editable quantity input in the normal path. Report Issue exposes the existing partial/short/damage/recovery flow.

Picking completion and Dispatch both use `evaluatePalletPickReadiness` over current server-loaded allocation records and committed demand. The pick route only enables continuation from that result; the final dispatch transaction repeats the same validation while holding the existing pick-list/allocation locks. Released cartons are never counted as picked and unresolved source discrepancies remain blocking.

Dispatch is a concise review step. It presents the confirmed pick allocation summary and one final Confirm Dispatch action. The normal path does not group cartons, issue outbound pallet IDs, scan outbound labels, or ask for a second physical count. The existing Stage 2 transaction remains the sole outgoing inventory commit: its idempotency and balance concurrency checks run after readiness validation, and one successful transaction writes each committed line's outgoing record exactly once. Existing outbound manifest/discrepancy rows are retained; unresolved discrepancy records still block confirmation.

For this floor workflow change, reviewed Apple HIG guidance for scanning/input, labels, feedback, and layout alongside the Receiving floor pattern. Applied as accessible web patterns: scanner-ready input with manual fallback, clearly associated labels, immediate status feedback, compact cards, and responsive stacked layouts. This does not claim Apple-platform conformance.

The existing direct single-item Stock View control is replaced by a navigation affordance to this draft. It must not create a one-line list through a separate implementation path.

The `/outgoing` page header exposes only actions that have an immediate operational result. A generic Filter button is omitted unless a corresponding filter panel is implemented in the active view; contextual controls belong beside the queue or ledger they affect.

For the proposed SPQ workflow, Apple HIG Accessibility, Layout, Inputs, Controls, and Feedback guidance was reviewed on 2026-12-21. Apply clear reading/focus order, explicit labels and validation announcements, predictable numeric inputs, multiple input methods, readable responsive conversion summaries, and clear server-confirmed feedback as accessible web patterns. Preserve the approved Dyna-Serv floor design and do not claim Apple-platform conformance.

For the 2026-12-23 Master Inventory → Pick Lists layout review, Apple HIG Layout and Buttons guidance was reviewed. Keep the primary queue action beside its heading at wide widths, allow it to wrap below the heading on narrow screens, and keep secondary queue detail compact using responsive web patterns. Preserve the approved colors, typography, card styling, and workflow.

The active work view separates lifecycle phases rather than interleaving them in one list. `status = 'allocated'` renders under **To Pick** with the Start Pick action; `status = 'picked'` renders under **To Dispatch** with the Dispatch action. Each section has an independent count and empty state. Blue/amber cues identify pending picking, while emerald readiness cues distinguish work that can leave the warehouse.

### 3.2 DRA import runtime contract (implemented 2026-11-04)

`DraImportReview.tsx` is the multi-item draft's review surface. The authorized `parseDraDocumentAction` accepts Excel (`.xlsx`, `.xls`, `.csv`) and searchable PDF files up to 10 MB. `lib/parsers/dra-parser.ts` returns header metadata, every extracted demand row with its source-row number, and worksheet/header/column metadata for spreadsheet remapping. Unknown headers do not default to arbitrary code/quantity positions. PDF extraction uses the installed `PDFParse` v2 API and closes its parser on success or failure; OCR is not part of this implementation.

The review retains unresolved rows and permits explicit exclusion. A unique exact/canonical code match can preselect an enrolled item; fuzzy, ambiguous, and description-only matches require manual selection. Organization/model changes rebuild the eligible item catalog and recipient choices. A new worksheet or unknown/changed recipient clears stale recipient suggestions; a document/requesting-Organization mismatch requires acknowledgement. Optional Customer item code is editable and capped at 100 characters. Conflicting references for one item block apply because the commitment snapshot stores one reference for each item/source: the operator must reconcile the codes, exclude the affected row, or create separate pick lists.

Review quantities explicitly use packs or canonical base units. The item policy defined in `01` controls whether SPQ multiples are required: Supplies defaults to loose-unit issue, while VMI and Trading default to full packs; an explicit per-item/model policy may make SPQ advisory. Show `packs × SPQ = base units` and preserve integer base units as the inventory grain. Never round silently. The manual Qty (Boxes) control is capped at currently available whole boxes for the item after accounting for demand on other lines, with explicit minus/plus controls. DRA import retains the source-requested demand for review when it exceeds stock and shows partial suggestions; it cannot create a committable partial release. Drafts store policy/SPQ snapshots and Stage 1 revalidates them with current stock and reservations under the same transaction. If a changed SPQ/policy invalidates demand, leave the draft, reservations, documents, and audit history unchanged and ask the operator to revise it. Documents retain full pack count, loose base-unit remainder, SPQ, base-unit quantity, and displayed unit label. VMI release pricing remains a per-release reference; Trading document price remains final. Duplicate demand for the same item/reference is combined, and all repeated demand consumes availability cumulatively. The existing allocator supplies FIFO/FEFO rank → lot → location suggestions.

Floor entry exposes a labeled packs field and a labeled canonical base-unit field with a live, non-rounded equivalence. At 375–430px, stack fields and conversion summary, keep the next action in the thumb zone, and provide keyboard/manual entry alongside scanner-ready input. Validation names the current SPQ, the submitted amount, and nearby valid pack quantities. Loading, unavailable, offline, rejected, and confirmed states follow the canonical message guide and never claim a commit before server confirmation.

Applying review replaces draft rows only after confirmation when entered work exists. It neither reserves inventory nor writes a pick list. The operator reviews or edits lot/location quantities in the normal draft, and the normal Stage 1 command revalidates scope, stock, FIFO/FEFO, and concurrent reservations before committing. This import implementation changes no dispatch scan or carton-identity behavior.

An unresolved imported item keeps its Customer PN search, source-row identity,
requested quantity, and mapping actions together in a full-width responsive
mapping panel. The panel offers **Select Existing Item** and, when authorized,
**Add to Master Data**; the item fields and quantity controls retain their
normal grid alignment below it. Keep the source details readable at narrow and
wide widths and announce the unresolved mapping as status, with the next action
beside it. Reviewed Apple HIG Layout, Accessibility, Controls, Labels, and
Writing guidance: preserve predictable relationships between controls and
content, clear labels and focus order, readable adaptable text, and concise
feedback. Applied as accessible web guidance; Apple-platform-only behavior is
not applicable.

## 4. State and ownership model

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
    └── outbound Pallet ID(s) verify frozen manifest → atomic dispatch commit
    │       ├── qty_remaining decremented on lot_location_balances
    │       ├── qty_committed released (decremented) on lot_location_balances
    │       ├── inventory_commitment_lines → executed
    │       ├── inventory_transaction(movement_type='pick') inserted
    │       ├── pick_list → dispatched
    │       └── acknowledgement_receipt generation request → 10
    │
```

**Pick-list status values (amended 2026-12-28).** `pick_lists.status` is `allocated | for_picking | pending_dispatch_approval | for_dispatch | dispatched | cancelled | rejected`; legacy `picked` is retained only for compatibility and is reconciled to `for_picking`. `allocated` is pending initial Supervisor review; approval changes it to `for_picking`, while rejection changes it to `rejected` and releases its untouched reservation. Warehouse completion submits the immutable actual-pick snapshot and changes it to `pending_dispatch_approval`; Supervisor approval changes it to `for_dispatch`. The Dispatch Queue shows both `pending_dispatch_approval` and `for_dispatch`; only `for_dispatch` can open QR verification. Successful exact QR verification and the atomic inventory/ledger transaction change it to `dispatched`, which is a Pick List Archive state. Rejection of the second review returns the list to `for_picking` for correction and resubmission. `cancelled` remains reserved for expiry recovery; it is not a manual cancellation feature.

**Pick Lists queue views (amended 2026-12-28).** Open Queue contains undeleted `allocated` lists. Approval of the initial review moves a list to `for_picking`; rejection moves it to `rejected` and Archived. Other undeleted non-`allocated` lifecycle states also appear in Archived. Soft-deleted lists appear separately in Deleted. These views are derived from `status` and `deleted_at`; they do not change the pick-list lifecycle or dispatch eligibility.

**Initial rejection archive transition (2026-12-28).** A rejected initial
Supervisor review changes `pick_lists.status` to `rejected` in the decision
transaction. Before writing the decision, the transaction locks and validates
the active commitment, all commitment lines, their balance rows, and the
Pick List's pallet allocations. It then releases the committed quantities,
marks commitment lines released, marks the commitment released, and voids the
untouched reserved allocations. The approval request and decision remain
durable. Open Queue remains the `allocated` view; Archive includes `rejected`.
No `qty_remaining` or physical stock is changed. Dispatch-review rejection
continues to return the Pick List to `for_picking`.

Product Owner approval: User, explicit instruction in conversation,
2026-12-28. Second approval: System standing technical approval convention.

**UI guidance reviewed (2026-12-26).** Apple HIG Navigation and search, Accessibility, and Layout; local `/ui-ux-pro-max` accessibility, keyboard navigation, touch target, and responsive layout rules. The archive views use labeled, keyboard-focusable links with the established flat underline tabs, and status is stated as text. Apple-specific controls are not applicable to this web surface.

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

### Approved amendment — same-batch location splits (2026-12-28)

FIFO/FEFO order applies to the lot/batch quantity. The operator can split that
quantity among eligible locations within the same lot/batch without an
override. The UI and server compare selected totals by lot/batch against the
current allocation plan, then reserve the exact selected location rows after
revalidating availability and eligibility. Selecting stock from a later lot or
batch still follows the existing override approval path.

Stock View pallet-source previews resolve split pallet contents through
`pallet_location_allocations` for the selected location, then subtract that
location's recorded allocation movements and outstanding pick reservations.
The parent pallet's nullable `location_id` is not authoritative for split
location traceability; direct-location legacy pallets remain supported when
they have no committed location-allocation rows.

Pallet Monitoring counts every active unpicked `pallet_pick_allocations` row as
reserved, including allocations on a Pick List awaiting initial review. The
pending approval state does not make reserved source cartons available again.
Quarantined cartons are shown separately and are not combined with pick
reservations.

The Pick List draft's allocation summary SHALL show the location labels and
aging for the currently allocated location rows. It must update when the
operator changes a fixed location or edits a multi-location split; the FIFO
recommendation is shown separately and must not stand in for the selection.

Product Owner approval: User, explicit instruction, 2026-12-28. System
standing technical approval convention applies.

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

## 7. Physical pick confirmation and Stage 2 dispatch scan/transaction

Pick-list generation creates an `allocated` list in the **To Pick** queue. An authorized reviewer reviews customer item code demand and pallet source allocations, then uses **Review & Approve** before warehouse picking begins. This non-scan command transitions only that list to `picked`; it neither decrements inventory nor changes the reservation. Floor picking scans source location then source Pallet ID and confirms actual quantity against the allocation. Confirmed picked quantities are grouped into outbound Pallet ID manifests. No scan occurs during To Pick review.

The Dispatch view presents outbound Pallet ID tasks with frozen manifests. Each scan resolves the current server-side pallet and validates the pallet's pick-list membership, every item/lot/source allocation row, quantity, and picked state. A missing, extra, stale, duplicate, wrong-list, or mismatched row blocks dispatch. Partial picks preserve source remainder; physically consolidated stock belongs to a separately identified outbound pallet. Final dispatch revalidates all rows and commits once. Local scan observations are not final inventory outcomes.

After every committed line has one accepted identifying scan, the floor user or supervisor can submit the final dispatch command. The command receives the pick-list ID and server-recorded line states; browser-supplied line identifiers do not choose the scan target or establish quantity. It reuses the accepted dispatch evidence and does not request a second scan.

**`dispatch` disposition.** The final dispatch command rechecks:

- current actor/capability/scope;
- pick-list status and commitment ownership;
- accepted dispatch-scan, item/barcode/lot/location identity;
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

## 14. Approved amendment — source Pallet ID quantity picks and outbound manifests (2026-12-17)

Stage 1 atomically reserves source pallet quantities for each customer-code
demand line, item-scoped lot, location, and Pallet ID. Concurrent commitments
cannot reserve the same pallet quantity twice. To Pick approval remains
non-scanning and does not mutate stock.

Picking scans the source location then Pallet ID and records actual carton
count/base units by allocation. A source pallet may serve several demand
lines; each item/lot row is validated separately. A partial pick reduces only
the confirmed quantity; remainder stays on the source pallet. A physically
separated pick is recorded on an outbound/child pallet with source lineage.

Short/damaged/mismatch results retain demand, write an observation with
reason/actor, and block dispatch. A supervisor-approved alternate is exact to
item/lot/location/source Pallet ID/quantity and is revalidated when consumed.
FIFO/FEFO rank remains visible so a later source cannot be selected silently.

Outbound manifests contain frozen item/lot/source allocation quantities under
one or more outbound Pallet IDs. Dispatch scans every assigned outbound Pallet
ID, validates complete manifest parity, then consumes all exact allocations in
one transaction. Wrong-list, duplicate, stale, incomplete, or mismatched
manifests do not change inventory. Same-key retries return the original result.
Receipt generation is retriable without undoing dispatch.

### Amendment sign-off

- Product Owner: User, pallet-only source allocation and outbound manifest workflow, 2026-12-17.
- Technical Lead: User / System standing approval convention, 2026-12-17.

## Material expiry policy amendment (2026-11-04)

Status: Approved

The [Material expiry policy amendment](../00-steering/material-expiry-policy-amendment.md) R1–R8 and D1–D5 is incorporated into this feature's requirements/design/tasks. Product Owner explicitly approved implementation on 2026-11-04; System supplies the second specification sign-off under the standing convention after design reconciliation. Canonical storage/state/security choices are in `01`/`02`. Runtime implementation and verification remain separately tracked; approval is not a claim that tests or deployment passed.

Use the shared expiry predicate for manual and DRA allocation; record exact-lot acknowledgements, revalidate at dispatch, and provide reviewed replacement/shortage recovery for affected reservations.

The linked approved amendment governs this feature's expiry behavior. Its specification sign-offs authorize implementation; applicable unit, real-Postgres, security, integration and E2E checks remain mandatory before implementation completion is claimed.

## Approved design — pallet quantity pick and dispatch (2026-12-17)

Reconciled 2026-12-10 from approved amendments. Approval recorded in `00-steering/revision-log.md` (2026-12-10 approval entries). Open questions inside each amendment remain open.

- Stage 1 reserves normalized per-source-pallet quantities; `lot_location_balances` remains authoritative.
- Breakout and partial pick append pallet events and quantity transactions; they do not create individual handling identities.
- Position is taken from `locations` (one active pallet per position). Pick sequence follows `locations.pick_sequence`.

## Approved design amendment — pick-list CRUD and pause/resume (2026-12-17)

The pick-list record is managed through state-aware CRUD. Creation produces a draft or an allocated record according to the existing generation flow. Read surfaces show the customer item code demand, item-scoped FIFO/FEFO lot allocations, source locations and Pallet IDs, reservations, completed quantity observations, current status, and audit history. Draft edits are direct; after commitment, edits require an explicit revision/reallocation action that locks the current version and atomically reconciles old and new reservations. Client edits never rewrite a completed physical observation or posted transaction.

Delete means a recorded cancellation/tombstone, not a hard delete. An uncommitted draft can be removed. A committed record can be cancelled only through an authorized transaction that releases its remaining reservations and records a reason; if physical picking has started, cancellation first requires an explicit disposition/reconciliation for stock already moved. A dispatched record and its inventory transactions are immutable. Post-dispatch corrections use linked compensating transactions.

Pause/resume applies to pick work and staged, pre-commit dispatch work. Pause records the actor, timestamp, and reason and freezes further pick/dispatch mutations while retaining the progress already confirmed. Resume rechecks authorization, current reservation/version, lot expiry eligibility, source Pallet ID and position, and manifest quantities before enabling work. Any failed revalidation leaves the record paused and opens the corresponding resolution path. Final dispatch remains one online atomic commit; it cannot be paused after commit.

The implementation task must settle the reservation policy for long-paused work (retained reservation versus timed release and reallocation) and the exact permissions for edit, cancel, pause, and resume before application code is written. Whichever policy is selected must prevent double reservation, retain actor/reason/timestamp evidence, and make released reservations visible in the lifecycle history. *(Superseded 2026-12-20: paused reservations remain held until resumed or authorized cancellation; paused work is excluded from automatic expiry release. Resume revalidates expiry and current stock.)*

### Amendment sign-off

- Product Owner: User, explicit approval in conversation, 2026-12-17.
- Second approver: System standing approval convention, 2026-12-17.

## Approved design amendment — remove new pick-list pause controls (2026-12-24)

Do not expose a pause action or pause-reason form in review, picking, or
dispatch. Preserve pause columns, event history, mutation guards, and the
revalidated resume path for records already paused before this removal. No
existing lifecycle data is backfilled or deleted.

Approval: Product Owner User, explicit request in conversation, 2026-12-24;
second approver System standing approval convention, 2026-12-24.

## Decisions — partial-pick proof and short-count approval (2026-12-10)

Decision recorded 2026-12-10 (Product Owner, in conversation).

- **Proof level.** Every stop records Pallet ID, source position, item-scoped lot, expected/actual quantity, operator, and outcome. Physical proof is pallet identification plus quantity attestation.
- **Short counts.** A `short` stop records the missing quantity. The alternate-pallet proposal is a `09` approval request with the stop, the missing quantity, and the candidate pallets. On approval, the alternate pallet's cartons are reserved to the stop in the same transaction as the release of any unusable reservation. On rejection, the line stays open with the shortfall visible.
- **No dispatch with a shortfall.** Final dispatch rejects any line whose stops do not sum to the line quantity.

## Spec 14 pending-work notification contract (2026-12-18)

When `commitWithdrawal` commits a new pick list as `allocated`, it emits `pick_pending` to users with the current global `pick_list.execute` capability. When `completeExactPick` commits `allocated` → `picked`, it emits `dispatch_pending` to users with the current global `dispatch.execute` capability. The creator/picker is not treated as assignee. Bodies are generic and links return to the owning queues. These advisory notices do not claim work or mutate pick/dispatch state; no Spec 19 scheduling behavior is introduced.

Approval: Product Owner User and standing second approver, 2026-12-18, under the approved Spec 14 per-user-work-routing amendment.

## Approved amendment — pallet-only pick and dispatch operating contract (2026-12-20)

This amendment supersedes any earlier requirement or task in this spec that asks a picker to scan a source Pallet ID or location, treats all under-picks as rejected, excludes manual cancellation, or requires a physical scan for each pick line.

- **Pick sequence:** the committed pick list remains customer-part-number led, with internal item code and item description beside it. Each item line expands into FIFO/FEFO lot allocations, then the source locations and Pallet IDs, quantities, and a route-sequence checklist. Route sequence is guidance; a worker may perform stops in another order. The picker records actual whole cartons manually. No source location QR or source Pallet ID scan is required at pick time.
- **Partial pick:** actual picked cartons are conserved against the allocation and source balance; unpicked cartons stay at their source pallet/location. Remaining demand stays open and proceeds through eligible reserved allocations or a reviewed alternate.
- **Shortage:** worker recount is required. A supervisor-authorized source adjustment records the confirmed discrepancy with actor, reason, before/after quantity and references. This does not itself satisfy demand. Missing demand remains open until a distinct exact FIFO/FEFO alternate allocation is approved and reserved; pending or rejected approval blocks completion and dispatch.
- **Damage:** good cartons continue through picking. Damaged quantity is removed from pickable source balance only through a linked Inspection case and an atomic quantity/location split. Create a child Pallet ID only if the damaged goods are physically placed on a separate pallet at an Inspection location; preserve parent lineage. Inspection evidence may queue offline, but scans, quantity changes, and case resolution require online authority.
- **Pause and cancellation:** pause/resume records actor/time/reason and retains reservations. Resume revalidates authorization, expiry, stock, allocations, and progress. Drafts can be removed; committed work can be cancelled only with authorization and a reason. Once physical work starts, cancellation stays blocked until recount and supervisor-approved reconciliation account for every picked, damaged, short, moved, and remaining quantity. Only then may valid remaining reservations be released atomically.
- **Dispatch:** scan every outbound Pallet ID. For each frozen manifest, an accountable operator verifies item/lot/carton quantities against the physical pallet. Any missing, extra, wrong, duplicate, stale, or unverified pallet blocks dispatch until a recount matches confirmed picks. Final dispatch atomically consumes exact source allocations and releases reservations once; retries are idempotent.
- **Labels:** every physical outbound pallet has an ID-only 2×2-inch Pallet QR label with bulk-print and reprint support. No carton QR identity, label, scan, or user-visible internal carton ID is used.
- **UI states:** floor screens are mobile-first, touch accessible, keyboard/screen-reader usable, with clear focus, non-color-only status, and canonical feedback copy from `00-steering/error-message-writing-guide.md`. Route sequence is a checklist, not a hard gate. Apple HIG topics reviewed: Accessibility, Color, and Dark Mode, translated to semantic responsive web patterns.

Approval: Product Owner User; second approver System standing approval convention, 2026-12-20. Owning requirements/tasks and dependent specs are amended in the same reconciliation.

## Approved design amendment — source-specific outbound discrepancy recount (2026-12-21)

The aggregate `outbound_pallet_observations` row remains physical evidence for an item/lot on an outbound pallet. It is not a source-resolution ledger. Add canonical `outbound_pallet_discrepancies` and append-only `outbound_pallet_discrepancy_events` records. A discrepancy references one `outbound_pallet_manifest_lines` row and one `outbound_pallet_manifest_sources` row, whose `pallet_pick_allocation_id` identifies the exact source pallet, pallet content, source location, and reservation. The discrepancy stores frozen source identity and expected quantity so later UI state cannot silently retarget it.

The lifecycle is `open → recounted → approved → resolved`, with `recount_required` and `rejected` retaining the block. A database guard validates that the manifest source belongs to the manifest line, the allocation belongs to that source, and snapshots match the allocation. RLS permits scoped read to pick/dispatch readers, opening/count evidence to authenticated dispatch executors, and independent decisions to `pick_recovery.approve`. A requester cannot approve their own discrepancy. Only the atomic recovery command may set `resolved`; ordinary updates cannot.

The command locks the pick list, discrepancy, manifest line/source, allocation, pallet content, pallet, and location. It validates current allocation/content versions and conservation, persists recount evidence, and requires a distinct supervisor approval. For an approved alternate, it also revalidates the exact alternate allocation and FIFO/FEFO order before replacing reservation quantity. Posting adjusts only the exact source and reservation deltas, appends audit and discrepancy events, and uses one idempotency key. Any mismatch or exception rolls back the whole command. Unidentified extras have no valid source allocation and stay blocked pending provenance resolution.

Schema dependency remains Spec 01; this amendment adds a source-specific case relation and does not create a second inventory ledger. Verify RLS, triggers, replay/rollback, quantity conservation, retries, and concurrent dispatch in disposable real PostgreSQL before applying its additive timestamped migration to production.

Approval: Product Owner User; second approver System standing approval convention, 2026-12-21.

## Approved design clarification — damage count conservation and Pallet IDs (2026-12-21)

At allocation reconciliation, the latest physical observation records cumulative `good_cartons`, `damaged_cartons`, and `missing_cartons`. Good includes already-picked cartons plus good cartons remaining at source; `picked_cartons` is a separate sub-count of good. All counts are non-negative, picked does not exceed good, good + damaged + missing equals `cartons_reserved`, and each corresponding base quantity is derived from frozen SPQ. A partial/unaccounted observation remains open and blocks demand completion and dispatch. The actor, reason, idempotency key, prior observation, and current observation are retained in event history.

An intact physical pallet moved as a whole to an Inspection position retains the same Pallet ID. When only part of its contents is moved onto another physical pallet, the separated pallet receives one child Pallet ID with parent lineage. A child ID is not a database-only workaround. Same-ID whole-pallet movement is allowed only when the pallet's complete contents and every affected allocation/reservation are included in the atomic move; otherwise the damaged quantity must be physically separated and assigned a child ID.

The online RLS transaction locks the pick list, source allocation, source pallet/content/location, affected reservation rows, destination Inspection location, and linked case. It records the complete count reconciliation, stock/reservation deltas, Inspection case and physical pallet/location movement, and append-only audit events with one idempotency key. Any failed provenance, conservation, capacity, authorization, or concurrency check rolls the whole transaction back.

Approval: Product Owner User, explicit answers in conversation, 2026-12-21; second approver System standing approval convention.

## Approved amendment — two review gates reuse Spec 09 records (2026-12-24)

Register `pick_list_initial_review` and `pick_list_dispatch_review` in the Spec 09 approval policy. Both use `approval_requests` and append-only `approval_decisions`; add only `pick_list.approve`, globally granted to Supervisor. Requests target `pick_lists.id` and carry immutable snapshots. The initial snapshot contains committed demand and source allocations. The dispatch snapshot contains demand, confirmed cartons/base quantity/status/source pallet, and discrepancy IDs/status/version. Existing `pick_lists.approved_at` and `approved_by_user_id` remain the first-checkpoint projection, not the audit record.

Initial approval requests are created transactionally with Stage 1 commitment. Reviewer decisions lock request and Pick List, validate request type/status/expiry/capability/self-approval/snapshot freshness, append a decision, and transition the request. Picking requires an approved current initial request. Rejection leaves data and history intact; correction uses a replacement draft.

After shared server readiness passes, the floor action may submit a dispatch-review request. Identical pending snapshots are idempotent. Changed snapshots leave prior requests in history but cannot authorize dispatch. The final dispatch transaction locks and revalidates the approved snapshot in the same transaction as outgoing inventory posting. Terminal Pick List state prevents reuse and duplicate deduction.

UI guidance reviewed: Apple HIG Design principles, Writing, and Toolbars/navigation; `/ui-ux-pro-max`; approved floor design plan. Apply as accessible web patterns with clear workflow state and feedback, retaining the WIMS brand and Receiving layout.

Approval: Product Owner User, explicit instruction in conversation, 2026-12-24; second approver System standing approval convention, 2026-12-24.

## Dispatch floor presentation — three-stage amendment (2026-12-24)

The `/pick-lists/[id]/dispatch` route uses the Receiving floor workspace width,
breadcrumb treatment, connected three-step indicator, solid card surfaces,
scan input/camera pattern, quantity summary, and completion layout. Its stages
are Scan, Verify, and Complete. Scan combines the picked-material summary with
source Pallet ID scanning. Stage content stays compact and mobile-first, with
one full-width primary action per stage and a responsive desktop width.
The picking surface keeps the summary metrics in a single row on wider screens,
reduces excess card and section padding, and preserves readable text and
warehouse-friendly touch target sizes.

The Scan step verifies each source Pallet ID against current picked source
allocations for this Pick List and displays its exact allocated item/lot/carton
quantities. Mixed source pallets remain separate item/lot lines. Repeated or
unrelated IDs get inline recovery feedback. Verify displays server-confirmed
pick values as reserved and verified quantities; it does not pretend the
source scan is a second carton count. Scan state remains in the page while
navigating between stages. The server action rechecks the submitted source ID
set against current picked allocations before invoking the existing atomic
dispatch command.

After the command confirms dispatch, the success state shows Pick List and
dispatch references, pallet/carton/unit totals, date, responsible personnel,
expandable source details, and links to Outgoing Ledger and the Picking Queue.
No success copy or screen is rendered before server confirmation. This UI
amendment adds no database objects and does not alter the inventory ledger.

Guidance reviewed: current Apple HIG Layout, Accessibility, and Inputs; local
`/ui-ux-pro-max`; WIMS floor design plan; Receiving layout and scanner
components. Use accessible labels, status text in addition to color, readable
focus, keyboard and touch operation, and narrow-to-wide responsive layout as
web patterns. Apple-specific controls are not copied.

## Picking source scan — compact integrated panel (2026-12-25)

The Picking route presents one scan card. Its header contains only “Scan source
pallet” and a compact verified count. Manual/handheld input and the Scan
action share the first control row; the outlined camera action sits below.
Until an ID matches, no allocation preview is rendered. A matching scan
reveals one compact verification section inside the same card. It shows the
Pallet ID once and item code, description, lot, source location, actual picked
cartons and units, remaining cartons, and the existing explicit pick or issue
controls. Multiple allocations on one pallet appear as compact divided rows.
The details use one column on narrow screens and two columns at the `md`
breakpoint. The old queue of pallet allocation cards below the scan panel is
removed. Scan remains identification only; current server validation and
confirmation own all physical quantity changes.

Reviewed current Apple HIG Layout, Accessibility, and Text Fields guidance for
progressive disclosure, readable responsive groupings, accessible input
purpose, and multiple input methods. Applied `/ui-ux-pro-max` guidance for
responsive layout, keyboard operation, nearby feedback, and 44px minimum
targets, alongside the WIMS floor design plan. These are web patterns; no
Apple-platform conformance is claimed.

## Dispatch landing and resume shell — 2026-12-26

The Dispatch Queue entry opens a short landing page before the Scan stage. It
shows the Pick List number, source-pallet count, picked cartons and units, a
three-stage progress indicator, and one brief action description per stage:
Scan source pallets, Verify picked quantities, and Complete dispatch. The
primary action starts or continues the workflow. The breadcrumb returns to the
Dispatch Queue directly. If the operator leaves the route, the active stage
and verified source Pallet IDs are retained in the current browser session and
restored on return. Restored IDs are limited to current sources; the existing
server command still rechecks the exact source set and all dispatch guards
before posting. No database objects or inventory behavior change.

Reviewed current Apple HIG Navigation and Search, Layout, Buttons, and
Accessibility alongside the WIMS floor design plan and Receiving's staged
resume screen. Applied as accessible responsive web patterns; no
Apple-platform conformance is claimed.

## Approved amendment — explicit Pick List status routing (2026-12-26)

Use `allocated` for the initial approval pending state, `for_picking` after the
first approved review, `pending_dispatch_approval` while the second review is
pending, and `for_dispatch` after its approval. Approval requests and decisions
remain the durable review history. First approval atomically changes the list
from `allocated` to `for_picking`; second approval atomically changes it from
`pending_dispatch_approval` to `for_dispatch`. Final dispatch accepts only
`for_dispatch` plus a current matching approved dispatch snapshot, then retains
its existing exactly-once posting and transitions to `dispatched`.

The active Pick List queue includes allocated, for-picking, and pending-dispatch
approval work. The existing `/outgoing` Dispatch Queue shows pending dispatch approvals and
for-dispatch work; only `for_dispatch` opens QR verification. The Pick List Archive contains dispatched records. Legacy `picked` rows
are migrated to `for_picking`, so existing approved work is not lost or exposed
to Dispatch before second review. No inventory or ledger quantity changes occur
in this reconciliation.

For approval UI, keep separate Picking Approval and Dispatch Approval views,
retain Other approvals for existing FIFO/recovery types, and keep existing
Archive/Deleted history filters. Use 10 rows by default, with search and the
existing filtering/pagination controls. Dispatch surface and QR flow are not
redesigned.

Reviewed Apple HIG Lists and Tables, Navigation, Feedback, and Accessibility
for compact queue scanning, clear stage naming, status and decision feedback,
and accessible controls. Apply the local `ui-ux-design-plan.md` patterns using
accessible web semantics and WIMS tokens; no Apple-platform conformance is
claimed.

Approval: Product Owner User, explicit instruction in conversation,
2026-12-26; second approver System standing approval convention, 2026-12-26.

## Pick List request register and Outgoing queue ownership (2026-12-26)

The Pick List Open Queue filters to `allocated` only. It is the register for
initial approval requests and returned corrections. The Pick List table has no
operational picking or dispatch actions; a row opens its detail view. The
existing Pick List review route submits the initial immutable approval
snapshot. Pending snapshots reject edits server-side; after rejection, edits
use the existing atomic revision/reallocation command and retain the rejected
request in approval history.

Outgoing owns the `for_picking` and `for_dispatch` operational queues. The
Picking Queue reuses the source pallet scanner and records actual picked
cartons without decrementing stock. Complete Picking submits the dispatch
review snapshot. Only Supervisor approval moves the list to `for_dispatch`,
which enters the existing Dispatch Queue and existing QR verification page.
`pending_dispatch_approval` is visible in Approval Queue, Pick List detail,
and as a blocked pending row in the Dispatch Queue. Archive lists dispatched and cancelled
Pick Lists; Outgoing queue entries link to read-only detail while work is
active. Final dispatch, inventory writes, and ledger posting remain in the
existing exactly-once transaction.

Guidance reviewed: Apple HIG Lists and Tables, Navigation and Accessibility;
local `/ui-ux-pro-max` accessibility, touch, responsive layout and navigation
guidance; the WIMS floor design plan. Applied as accessible web row navigation,
predictable tabs, keyboard activation, explicit statuses, and existing WIMS
tokens. No Apple-platform conformance is claimed.

Approval: Product Owner User, explicit instruction in conversation,
2026-12-26; second approver System standing approval convention, 2026-12-26.

## Approved design amendment — two-step dispatch floor flow (2026-12-26)

The dispatch route presents **Scan** followed by **Verify**. The landing page
and connected stepper both show these two stages. Scan retains the Pick List
summary, allocated source Pallet IDs, item/lot/location/carton context, manual
and camera scanning, and clear accepted/rejected scan feedback. Verify is a
short review of the exact scanned source identities and server-confirmed
picked totals; its primary action is **Confirm Dispatch**. There is no
additional Complete screen. The verified source IDs and resume behavior remain
intact.

The Verify action submits to the existing final dispatch command. The command
continues to enforce supervisor approval, exact current source identity and
allocation state, picked quantity/readiness, expiry acknowledgements,
unresolved discrepancies, authorization, concurrency, and idempotency before
its atomic inventory/ledger transaction. The UI reduction removes a redundant
navigation step and does not remove any server guard or physical evidence.
Only server confirmation may show the existing dispatch success state.

Review guidance: current Apple HIG Buttons, Alerts, and Feedback; local
`/ui-ux-pro-max`; approved WIMS floor design plan. Apply clear verb-first
primary action, restrained confirmation, responsive touch targets, and
accessible status feedback as web patterns; no Apple-platform conformance is
claimed.

Product Owner approval: User, explicit instruction in conversation,
2026-12-26. Second approval: System standing technical approval convention,
2026-12-26.
## Approved design amendment — single-page physical dispatch confirmation (2026-12-26)

Replace the Dispatch-only Scan and Verify interface with one server-rendered
confirmation view. Keep the Dispatch Queue breadcrumb and show pick-list header
metadata (customer, inventory model, and `for_dispatch` approval state), then
compact totals and grouped allocation rows. Each row is one picked
item/lot/source-pallet allocation and shows source Pallet ID, source location,
description, customer item code, lot, category, picked cartons, and picked
units. The physical-match checkbox is associated with the whole row; all rows
must be checked before the final action is enabled. The values come from the
current persisted pick snapshot and are never editable here. An observed
mismatch sends the operator to Picking for correction and another Supervisor
dispatch approval.

Submit only checked allocation IDs plus the existing expiry acknowledgement.
The server compares them with the complete set of current picked allocation
IDs, but treats that comparison only as physical-attestation completeness. The
existing `dispatchPickList` transaction remains authoritative for permission,
Pick List row lock and `for_dispatch`, current approved review, readiness,
expiry, unresolved discrepancy, reservation, stock CAS, inventory transaction,
commitment execution, status transition, and idempotency. It records the
dispatcher through existing `performed_by_user_id` and the confirmed per-line
quantities through the resulting immutable inventory transactions and
`created_at`. No client snapshot or checkbox value supplies a quantity.

Retain the existing completion feedback and Outgoing Ledger navigation after
the command succeeds. Remove the Dispatch scanner import, step state, browser
session scan draft, scan action, and scan-specific props only from the Dispatch
surface. Picking and Receiving scanner routes and QR generation remain intact.
No schema migration is needed. Layout is a compact mobile-first list with a
short totals strip, clear readable checkboxes, and one primary Confirm Dispatch
action.

The detail view and Dispatch Queue also verify that the reservation is active
and not past `expires_at`. Expired or otherwise inactive commitments take
precedence over the Supervisor approval badge, disable line checkboxes and
confirmation, and are excluded from ready-for-dispatch results. The existing
dispatch transaction remains the final expiry authority.

Guidance reviewed: current Apple HIG Lists and Tables, Feedback, Buttons, and
Toggles; local `/ui-ux-pro-max`; WIMS floor design plan. Apply readable grouped
rows, direct labels, visible success/error feedback, and touch-sized controls
as web patterns without claiming Apple-platform conformance.

Product Owner approval: User, explicit implementation request, 2026-12-26.
Second approval: System standing technical approval convention, 2026-12-26.

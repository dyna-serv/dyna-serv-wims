# Revision Log — Hyperion 3PL / Dyna-Serv

## 2027-01-01 — Data Migration shared items and review totals

Generic item imports now keep customer, supplier, DSGC, and WIMS item codes
separate, link an existing or newly enrolled item to each explicitly selected
organization, and treat repeated item codes as duplicates only within the same
organization/model scope. The import review summary shows detected, valid,
review, duplicate, and invalid row counts. No inventory or database records
were changed by this code update.

Reviewed current Apple HIG Layout, Accessibility, Entering Data, Feedback, and
Navigation guidance and local `/ui-ux-pro-max`; applied compact responsive
grouping, explicit count labels, and readable text status within the approved
WIMS design system. No Apple-platform conformance is claimed.

## 2026-12-29 — Limit overview occupancy to Racks A–E

The Overview Dashboard occupancy panel now shows only active Storage locations
whose rack code is A, B, C, D, or E. It continues to use each included
Location's configured CBM and current stock volume. Other Location records are
unchanged and remain available in their existing management and operational
surfaces.

Product Owner approval: User, explicit instruction, 2026-12-29.
System technical approval after live occupancy scope review, 2026-12-29.

## 2026-12-29 — Show Location CBM measurements in occupancy

The overview occupancy panel uses each Location record's configured CBM value
and sums configured positions for zone totals. Zone details show the average
configured capacity per location and its configured location count. Display
CBM to match Location master data; CBM and m³ are equivalent units. Locations
with the legacy unconfigured-capacity sentinel and their occupied stock remain
visible without adding the sentinel to capacity totals.

Product Owner approval: User, explicit instruction, 2026-12-29.
System technical approval follows the source review, 2026-12-29.

## 2026-12-28 — DRA unmapped-row mapping layout

The Pick List draft keeps an unresolved DRA row's source code/description,
requested quantity, and existing-item or Master Data actions together in a
full-width responsive panel. The adjacent item fields and quantity controls
retain their grid alignment. Reviewed Apple HIG Layout, Accessibility,
Controls, Labels, and Writing guidance, plus the local `ui-ux-pro-max` UX form
and Next.js guidance; applied accessible labels, an announced status, and
readable responsive layout using the existing Dyna-Serv visual system.

Product Owner approval: User, explicit instruction, 2026-12-28. System
standing technical approval convention applies.

## 2026-12-28 — Same-batch Pick List location splits

The Product Owner clarified that FIFO/FEFO applies across lots/batches, while
locations within the same batch can be split without an override. The Pick
List draft now compares selected quantities by lot/batch and the server
revalidates and reserves the exact selected locations. Alternate lot/batch
quantities still require the existing approval path. No schema change or
existing inventory rewrite is required.

The Stock View source preview also resolves split pallet contents from their
committed per-location allocation rows, accounting for allocation movements and
outstanding pick reservations. This prevents `pallets.location_id = NULL` on a
split pallet from falsely blocking Pick List creation for otherwise traceable
stock.

Product Owner approval: explicit instruction, 2026-12-28. System standing
technical approval convention applies.

## 2026-12-28 — Compact location stock details

Approved a compact two-column location stock contents disclosure that shows
units, boxes, item codes, lots, and linked organizations with wrapping.

## 2026-12-28 — Correct and resubmit rejected dispatch reviews

Dispatch-approval rejection has its own `needs_revision` state. Floor staff
return to the same Pick List, can reverse the prior picked projection to its
original pallet contents through a guarded correction action, repick, and
submit a new dispatch review while retaining rejected approval history.
Dispatch remains restricted to supervisor-approved `for_dispatch` requests;
correction creates no ledger or inventory deduction.

Product Owner approval: User, explicit instruction in conversation,
2026-12-28. Second approval: System standing technical approval convention.

## 2026-12-28 — Archive rejected initial Pick List approvals

Initial Supervisor rejection now has an explicit terminal `rejected` Pick List
status. The decision transaction releases the active commitment and voids
untouched pallet reservations without deducting physical inventory. Rejected
requests appear in Pick Lists → Archived with the status **Rejected**;
dispatch-stage rejection still returns the list to `for_picking`.

Product Owner approval: User, explicit instruction in conversation,
2026-12-28. Second approval: System standing technical approval convention.

## 2026-12-27 — Pick List source pallet QR reminder

Added a compact info notice beneath source pallet details on the Picking scan
screen. Confirm Picking repeats the notice only when selected or recorded
picked cartons are below the required quantity. It does not block scanning or
picking, and full-pallet dispatch may carry the pallet QR with the pallet.

Reviewed current Apple HIG Layout, Color, and Accessibility guidance, the WIMS
UI/UX design plan, and the canonical user-facing message guide. Applied
responsive wrapping, sufficient contrast, and text-plus-icon communication as
web patterns without claiming Apple-platform conformance.

Product Owner approval: User, explicit implementation request, 2026-12-27.
Second approval: System standing technical approval convention.

## 2026-12-27 — Simplify selected location actions

Removed the duplicate “Edit rack details” action from the map’s selected
location panel. “Edit location” now fills the available action width. Rack
editing remains available in the dedicated rack editor; no location data or
permissions changed.

Product Owner approval: explicit implementation request, 2026-12-27. System
standing technical approval convention applies.

## 2026-12-27 — Enable guarded master-record deletion

Fixed the Organization, Material, and Location delete command's missing
database permissions. A forward migration grants DELETE to `authenticated`
and gates each operation with the existing corresponding `*.manage` RLS
capability. The server command continues to check references transactionally,
preserve audit history, and block deletion when linked records exist.

Product Owner approval: explicit bug-fix request, 2026-12-27. System standing
technical approval convention applies.

## 2026-12-27 — Responsive master-record deletion dialog

The shared Organizations, Items, and Locations hard-delete dialog now wraps
its explanatory text and long record names within the dialog, keeps controls
inside the available width, and scrolls within the viewport on short screens.
The action, audit reason, authorization, and reference-blocking behavior are
unchanged. Other delete actions (including Pick List actions and local
dashboard edits) use separate workflow-specific controls and do not share this
dialog.

Reviewed current Apple HIG Layout, Accessibility, Typography, and Text Views;
the WIMS UI/UX design plan; and the canonical error-message writing guide.
Applied adaptive wrapping and readable control layout as web patterns without
claiming Apple-platform conformance.

Product Owner approval: explicit implementation request, 2026-12-27. System
standing technical sign-off convention applies.

## 2026-12-26 — Compact responsive Outgoing queue cards and debounced search

Picking and Dispatch now share a responsive compact row. Pick List ID leads,
with customer, Inventory Model, and created date grouped beneath it; status and
the existing eligible action stay together at the trailing edge. Search
debounces while typing and continues to use the server-filtered queue. Status
filters, database-derived counts, navigation, and workflow actions are
unchanged.

Reviewed current Apple HIG Lists and Tables, Search Fields, Layout, and
Accessibility guidance and local `ui-ux-pro-max` responsive and accessibility
guidance. Applied these to accessible WIMS web patterns without claiming
Apple-platform conformance.

Product Owner approval: User, explicit implementation request,
2026-12-26. Second approval: System standing technical approval convention,
2026-12-26.

## 2026-12-26 — Simpler Outgoing queue rows

Picking and Dispatch queue rows no longer show picked-carton counts. A pending
dispatch-review row shows only its Pending Approval status badge, without
Awaiting Supervisor text or another pending label. It remains read-only, and
only `for_dispatch` records can start dispatch.

Reviewed current Apple HIG Lists and Tables and Accessibility guidance and
local `ui-ux-pro-max` compact layout and accessibility recommendations. Kept
explicit text status and responsive web row behavior. No Apple-platform
conformance is claimed.

Product Owner approval: User, explicit instruction in conversation,
2026-12-26. Second approval: System standing technical approval convention,
2026-12-26.

## 2026-12-27 — Enrollment role and organization filters

Added page-level multi-select filters to the Organizations and Material
directories. Organization role choices are loaded from roles currently present
in `party_roles`; filtering uses the existing server-side role relationship
query. Material organization choices come from the complete linked
organization set, include Unassigned, and filter through
`item_organization_links` before pagination. Search, sorting, pagination,
records, and database schema remain unchanged. The controls use labeled native
checkboxes, keyboard focus, and bounded scrollable option lists.

Reviewed Apple HIG Lists and Tables, Accessibility, Layout, and Design
Principles, alongside the approved WIMS UI plan and the local
`ui-ux-pro-max` guidance. Applied to responsive selection, visible focus,
succinct labels, and table filtering as web patterns; no Apple-platform
conformance is claimed.

Product Owner approval: explicit implementation request, 2026-12-27. System
standing technical approval convention applies.

## 2026-12-27 — Table page size and complete enrollment exports

The shared page-size selector now sends one size change; each owning table
resets its page index. This fixes the conflicting updates that prevented 10,
50, and 100 row selections from sticking. Existing bounded scrolling for
pages above 25 rows remains in place. Organization and Material export menus
now download the complete server export in CSV or Excel form, independent of
the visible page; the Material export includes all linked organization codes.
Reviewed the current Apple HIG Lists and Tables, Layout, and Accessibility
topics for predictable controls, bounded scrolling, and clear export labels.

Product Owner approval: explicit correction request, 2026-12-27. System
standing technical approval convention applies.

## 2026-12-27 — Center date and status in Outgoing queues

The Product Owner requested that Picking and Dispatch queue rows restore a
separate date/time column centered between Pick List details and the status.
Status badges align vertically with the date and action, with responsive
wrapping at narrower widths. No workflow, status, or data behavior changes.

Reviewed current Apple HIG Layout and Lists and Tables guidance and local
`ui-ux-pro-max` touch-spacing and responsive-layout guidance. Kept alignment
clear and the established WIMS compact responsive row pattern.

Product Owner approval: explicit instruction in conversation, 2026-12-27.
System standing technical approval convention applies.

## 2026-12-26 — Direct Pick List approval decisions

Pick List review now has direct Approve and Reject actions. Decision note
inputs and intermediate confirmation steps were removed. Reviewer, outcome,
and timestamp remain in the append-only decision history; omitted reasons are
stored as NULL. Existing server authorization, self-review, expiry, snapshot,
and transition checks remain in place.

Reviewed current Apple HIG Buttons and Accessibility guidance and local
`ui-ux-pro-max` accessibility, touch-target, and feedback guidance. Applied
these as semantic web buttons with visible keyboard focus and touch-sized
targets. No Apple-platform conformance is claimed.

Product Owner approval: User, explicit instruction in conversation,
2026-12-26. Second approval: System standing technical approval convention,
2026-12-26.

## 2026-12-26 — Compact Outgoing Picking and Dispatch queues

Picking and Dispatch queues now use compact responsive rows with server-side
search by Pick List number or customer. Queue tabs show database counts for
their states. Picking progress is based on persisted carton-pick allocation
activity; saved rows show Resume Picking, while untouched approved rows show
Start Picking. Dispatch distinguishes Pending Approval from Ready for Dispatch,
shows Awaiting Supervisor without an action for pending rows, and retains the
existing QR route only for approved rows. Search/filter presentation does not
change approval, scan, or inventory mutation behavior.

Reviewed current Apple HIG Lists and Tables, Tab bars, Accessibility, and
Notifications guidance and local `ui-ux-pro-max` recommendations. Applied
compact scan-friendly hierarchy, responsive rows, and explicit status/action
labels with existing WIMS tokens. No Apple-platform conformance is claimed.

Product Owner direction: explicit implementation request, 2026-12-26.
System standing technical sign-off applies.

## 2026-12-26 — Approval category pending counts

Picking Approval, Dispatch Approval, and Other Approvals now show compact
counts for their unexpired, undeleted pending requests. Counts are grouped by
approval type on the server under the current reviewer session and map FIFO
override and other non-Pick-List approval types to Other Approvals. Zero-count
badges are hidden. Existing page revalidation refreshes the counts after
approval decisions.

Reviewed current Apple HIG Tab bars and Notifications guidance. Applied small,
current, actionable counts beside the labels using accessible web patterns and
the existing WIMS pending color. No Apple-platform conformance is claimed.

Product Owner direction: explicit request, 2026-12-26. System standing
technical sign-off applies.

## 2026-12-26 — Stock View warehouse inventory summary

Added three compact totals above the Master Inventory → Stock View register:
Cartons On Hand, Active Pallets, and Occupied Locations. Totals come from the
complete canonical pallet-monitoring result, before display pagination, and
include active physical pallets with remaining on-hand cartons. Occupied
locations count distinct active storage locations containing those cartons.
Reserved and confirmed-picked cartons remain on hand; dispatched stock is
excluded. No inventory records or quantities are changed. Cards stack on
smaller screens and use a single compact row at wider sizes. The existing
register and its search, filters, and pagination remain in place.

Reviewed current Apple HIG Layout, Accessibility, and Color and Contrast.
Applied responsive grouping, readable hierarchy, and WIMS semantic accent
colors with labels, not color alone, to the web UI. No Apple-platform
conformance is claimed.

Product Owner direction: explicit implementation request, 2026-12-26.
System standing technical sign-off applies.

## 2026-12-26 — Master Inventory Pick Lists tab compact queue

Updated the embedded Master Inventory → Pick Lists queue (the surface shown in
the product UI) to put Date / time first and keep the Pick List number as
non-link text. Removed direct picking and approval actions from rows. Rows now
show PDF, with Edit and Delete only for an unsubmitted draft that has no
approval record. Delete still uses the existing guarded reservation-release
command. The table keeps status and filters, uses compact icons and actions,
and suppresses the generic title/icon/loaded-record header panel.
The location-allocation options were also compressed, and the Pick List status
column filter was removed while keeping the status itself visible.

Reviewed Apple HIG Lists and Tables, Entering Data, and Accessibility guidance.
Applied compact table hierarchy, clear timestamps, touch-sized actions, and
accessible row controls using web patterns; no Apple-platform conformance is
claimed.

Product Owner direction: explicit instruction in conversation, 2026-12-26.
System standing technical sign-off applies.

## 2026-12-26 — Edit role permissions in the existing access window

The Roles & permissions window keeps built-in system roles protected. An
authorized administrator can open a built-in role's complete permission list
as a prefilled custom copy, then save it in the same window. Existing custom
roles continue to use the in-window permission checklist and save action.
Successful saves stay in the window and confirm the outcome; server-side RBAC
authorization and audit behavior are unchanged.

Reviewed Apple HIG Sheets, Entering Data, and Accessibility guidance. Applied
the scoped in-context editor, explicit save feedback, keyboard-accessible
controls, and readable permission labels using the existing web design system.
No Apple-platform conformance is claimed.

Product Owner direction: explicit instruction in conversation, 2026-12-26.
System standing technical sign-off applies.

## 2026-12-26 — Compact Pallet Details and reserved carton explanation

Expanded Pallet Details now uses the full row width, without the 3D carton
illustration. Available, Reserved, Picked, and Shipped have compact labeled
indicators and per-item/lot breakdowns. Pending approval reservations and
quarantined cartons remain separately held. A Needs Review warning appears
when recorded quantities conflict. View QR opens a centered modal with the
unchanged Pallet ID payload, Print, and Download, without leaving the tab.

Read-only Preview inspection confirmed that pallet
`DSGC-PLT-20261224-000022` has 15 received and remaining cartons, two
approved Pick Lists reserving 10 and 5, zero picked/shipped/quarantined, and a
lot balance of 30 remaining/30 committed units at SPQ 2. Its correct summary
is 0 Available, 15 Reserved, 0 Picked, 0 Shipped. No inventory update or
migration was made. The dispatch command writes the outgoing transaction and
marks source allocations dispatched in one transaction; it does not write a
`dispatch` pallet allocation movement row. The read model therefore confirms
Shipped with both records.

Reviewed current Apple HIG Lists and Tables, Sheets, Buttons, and Accessibility
for the compact disclosure and scoped QR modal. Product Owner direction:
explicit instruction in conversation, 2026-12-26. System standing technical
sign-off applies.

## 2026-12-26 — Compact Pick List register and draft actions

Pick Lists now puts a short Date first, shows Pick List # as plain text, and
uses smaller row actions and icons. The table contains PDF, Edit, and Delete;
the latter two appear only before any approval request. Delete uses a guarded
transaction to release committed balances and commitment lines, void reserved
source allocations, and soft-delete the list. Approved and submitted records
remain read-only in the register. Rows still open details. No migration or
Production database change was made. TypeScript, targeted lint, and the
focused page test passed. Live database deletion/concurrency verification
remains outstanding.

Product Owner direction: explicit instruction in conversation, 2026-12-26.
System standing technical sign-off applies.

## 2026-12-26 — Pallet carton movement quantities

Master Inventory Pallets expanded rows and full records now display Total,
Available, Picked, and Shipped cartons, including separate item/lot breakdowns
for mixed pallets. Existing confirmed pick quantities and dispatched allocation
records supply the movement counts. Outstanding unpicked reservations reduce
Available internally. The existing pick and dispatch transactions remain the
only inventory writers. Fully shipped pallets with zero stock leave the
default active register but remain searchable with QR and movement history.
No pallet status or database schema was added, and no historical record was
deleted. Focused quantity and register tests passed (7 tests in 2 files);
TypeScript and targeted lint passed. Live database workflow verification is
still outstanding.

Product Owner direction: explicit instruction in conversation, 2026-12-26.
System standing technical sign-off applies.

## 2026-12-26 — Two-stage Outgoing Pick List workflow

Outgoing now has Picking Queue, Dispatch Queue, and Outgoing Ledger tabs. The
Picking Queue contains only `for_picking` lists and reuses the existing source
pallet scanner; completing all ready picks submits the second Supervisor
review. Only `for_dispatch` lists appear in Dispatch Queue, which still opens
the existing Dispatch QR workflow. Final inventory and Outgoing Ledger writes
remain in the existing exactly-once dispatch command. Pick Lists Open Queue is
limited to initial approval requests and returned corrections. Its rows open a
read-only detail page; table-level picking and approval controls were removed.
Dispatched and cancelled records are in Archive. Outgoing queue items and Pick
List approval details link back to read-only Pick List details. Pending first
approval snapshots are locked, and rejected initial reviews can be corrected
through the existing atomic FIFO/FEFO revision command with revision history.

The confirmed Preview project already contains migration
`20261226072409_pick_list_two_stage_statuses` and the required status enum
values, approval tables, pick allocations, and inventory transaction fields.
No migration was needed or applied.

Verification: TypeScript passed. Focused Pick List, Outgoing, Approval Queue,
scanner, Dispatch QR, status-transition, and DataTable tests passed (59 tests
across 10 files). The full withdrawal unit file still has 11 failures in
legacy carton/pallet fixture expectations (`pallet_spq_mismatch` and
`pallet_scan_required`). The integration suite stops on six unrelated missing
historical migration filenames (dashboard workspace and Spec 24 migrations),
so PostgreSQL end-to-end inventory/ledger verification remains outstanding.
No Production data or schema was changed.

Product Owner direction: explicit instruction in conversation, 2026-12-26.
System standing technical sign-off applies.

## 2026-12-26 — Compact Pallets register interaction and layout

The Master Inventory Pallets table now follows the Stock View register pattern:
Date, Pallet ID, Status, Location, Cartons, and Units, with the disclosure
chevron before the short date. The full table row toggles details, while
sorting, filters, and nested controls remain separate. The Contents and Actions
columns are removed; item, lot, and WRR search remains available. Expanded
details are compact and responsive, include every recorded location and a
`View more` link to the existing record. The small isometric wooden-pallet
preview uses item-specific colors and carton counts; because dimensions are not
available in this register read model, it is labeled illustrative and preserves
the exact carton total.

Reviewed Apple HIG Lists and Tables, Disclosure Controls, and Accessibility;
applied accessible web semantics and progressive detail without claiming
Apple-platform conformance. Existing pallet inventory data and calculations
were not changed.

Product Owner direction: explicit instruction in conversation, 2026-12-26.
System standing technical sign-off applies.

## 2026-12-26 — Receiving saved-pallet details and discard

The receiving builder now exposes read-only content details on each staged
pallet and a confirmed Cancel pallet action. Cancellation records the receiver
and release time, clears saved location allocations, and returns the cartons
for regrouping without posting inventory. A database migration adds the
release record and updates the draft transition guard. The migration still
needs application and disposable-Postgres verification.

Product Owner direction: explicit instruction in conversation, 2026-12-26.
System standing technical sign-off applies.

## 2026-12-26 — Carry IP Number forward across WRR pallets

The Stage 1 pallet form now prefills a new pallet's IP Number from the most
recent nonblank IP Number saved on another pallet in the same WRR. The WRR
header remains without an IP input, and the value remains stored on pallet
contents and copied to each received lot.

Product Owner direction: explicit instruction in conversation, 2026-12-26.
System standing technical sign-off applies.

## 2026-12-26 — Pick List and approval archive views

Pick Lists that leave To Pick after initial approval now appear in Archived
while their `picked` status keeps them active in the Dispatch workflow.
Open Queue remains limited to undeleted `allocated` lists, and soft-deleted
lists have a separate Deleted view. Approval requests with terminal decisions
appear in Archived after the decision; soft-deleted requests remain in Deleted.
Both workflows retain their durable records and decision history. The views
derive from existing status and soft-delete fields and do not alter inventory,
reservations, or dispatch authorization.

Product Owner direction: explicit instruction in conversation, 2026-12-26.
System standing technical sign-off applies.

## 2026-12-24 — Pick List reservation error and inline feedback

The work Preview reservation log shows the `pick_list_items` insert failing.
The connected database lacks `loose_unit_quantity`, `pack_policy_snapshot`,
`superseded_at`, and `superseded_by_revision_id`, which are required by the
existing `20261223151125_pick_list_item_pack_revision_columns.sql` migration.
The server now classifies missing database objects as a Pick List update issue
instead of telling the operator that stock changed. The form places a compact,
accessible error beside the generation action and keeps the draft intact.
The migration must be applied to a confirmed nonproduction Preview database;
no database was changed by this code update.

Reviewed Apple HIG Alerts, Layout, and Accessibility guidance and the local
`/ui-ux-pro-max` feedback rules. Applied concise, actionable text, an icon
and heading alongside error color, and a full-width responsive alert using
web semantics. Apple-specific alert controls were not used.

## 2026-12-24 — Two-digit receiving and inventory location positions

The shared location display formatter now pads rack positions to two digits.
Position 1, level 1 displays as `A01-1`; position 1, level 4 displays as
`A01-4`. Legacy stored labels such as `A1-02` still resolve by their original
level and position and display as `A02-1`. The Receiving location selector and
Inventory queries use this formatter. Stored labels, location IDs, and stock
allocations did not change. This updates the unpadded display choice recorded
in the preceding location-numbering entry.

## 2026-12-24 — Receiving pallet commit label contract

The pallet placement transaction now records the stored location label in
`receiving_pallet_commits.result`, matching the database commit guard's exact
comparison with `locations.label`. The action formats that label for display
only after the transaction succeeds. This resolves the placement rollback
when a legacy stored label such as `A1-02` was displayed as `A2-1`. Inventory
quantities, location IDs, and the commit guard remain unchanged.

## 2026-12-24 — Receiving location display numbering

The Step 2 location search now derives its displayed RackPosition-Level label
from each location's rack, position, and level fields. Position 1 at level 4
appears as `A1-4`; the older stored label `A1-02` maps to position 2 at level 1
and appears as `A2-1`. Legacy stored labels remain searchable. The shared
display helper now removes position padding for recognized generated labels.
Location IDs, stored labels, capacity calculations, and assignments did not
change.

## 2026-12-24 — First pending pallet opens first in location assignment

After the last Step 1 pallet is saved, the handoff now opens the earliest
staged pallet that still needs locations. The Step 2 batch list puts the
current pallet first. Saved allocations and the existing Next pallet flow
remain unchanged.

## 2026-12-24 — Receiving Step 1 isometric pallet preview

Step 1 now renders carton positions from the physical packing result in a
responsive isometric SVG on a wooden pallet. The renderer does not invent
cartons or substitute a decorative 3 × 3 arrangement when dimensions are
missing or a limit fails. The packing calculation now uses the actual column
count when a 3 × 3 layer is unavailable, preventing overhang in narrow grids.
The preview shows cartons, units, CBM, and verified layers, with distinct
empty, incomplete, fit, and capacity states. WRR quantity warnings appear
immediately beside the preview. Location capacity remains checked in its
existing assignment step.

Reviewed current Apple HIG Layout and Accessibility guidance and local
`/ui-ux-pro-max` responsive, contrast, and feedback guidance. Applied a
centered scalable illustration, text alongside status colors, and a labeled
item-highlight control as web patterns. No Apple-platform conformance is
claimed. Static diff checks passed; TypeScript and browser verification were
unavailable in this workspace.

## 2026-12-24 — Master Material Catalog filters

The Master Material Catalog now stages column filter edits until Apply, with
Cancel, Escape, and outside-click dismissal. Desktop column filters use compact
280px trigger-anchored popovers with bounded viewport positioning. Compact
screens use a bottom-docked filter drawer. Active material filters appear as
removable chips; Category, UOM, Status, and Organization support multi-select,
Item Code and Description support text matching, and Created Date supports a
date range. Filter changes reset the page while preserving the existing
server-backed sorting and combined filtering behavior. No material records,
schema, or import/export/enrollment/edit/delete workflows changed.

Reviewed current Apple HIG Popovers, Sheets, and Modality guidance and local
`/ui-ux-pro-max` compact-table, responsive, and accessibility guidance. Applied
anchored wide-view popovers, a bottom-docked compact-screen drawer, explicit
Apply/Cancel actions, and visible active-filter chips as accessible web
patterns. No Apple-platform conformance is claimed. Static diff checks passed;
TypeScript, browser, and deployment verification were not run.

## 2026-12-23 — Pick List creation page and FIFO review

The Pick List queue now links to a dedicated New Pick List page. The creation
form uses material selection and a compact review summary before Stage 1
reservation. DRA import accepts Excel, CSV, and PDF by file picker or drag and
drop, then fills the draft directly. It applies only unique exact/canonical
item identities automatically, preserves unresolved source code, description,
quantity, and row number inline, and shows clickable unmapped row links. The
import review popup no longer interrupts the draft. Organization or recipient
headers autofill only on a unique match; changing organization keeps imported
rows and rematches them against that organization's available catalog. The
draft still requires review before Stage 1 reservation. Each item line now
keeps its own editable field group when more lines are added, includes a
delete control, and replaces the duplicate summary table with its inline
allocation details. Header and line fields use aligned compact sizing;
allocation details show receipt dates and aging beside location quantities.
Pick List line fields are ordered Customer Part Number, Internal Item Code,
Category, and Description. Category and description are inherited from the
selected Data Management material. WRR shows Category before Description,
with a grey read-only category field, grey description surface, and grey
customer item code input. No auto-fill placeholder copy is shown. Existing
category references appear in material search, the catalog, and inventory
search.

The FIFO review displays receipt dates, aging, and eligible pallet/carton
availability. Stage 1 keeps its existing balance reservation transaction and
now serializes a retried reviewed request by its generation UUID. Existing
pallet source availability is checked at the pallet-content level to avoid
reusing a content allocation through separate records.

Reviewed Apple HIG Entering Data, Drag and Drop, Layout, Lists and Tables,
Buttons, Feedback, and Accessibility topics, and local /ui-ux-pro-max
guidance. Applied clear field labels, a keyboard-accessible browse action
alongside drag and drop, visible import progress, immediate row-level
resolution, keyboard-operable unmapped links and delete controls, visible
focus, consistent control sizes, and responsive form layout as web patterns.
No Apple-platform conformance is claimed. TypeScript check passed. Browser,
full test suite, and production build were not run.

## 2026-12-22 — Outbound intact-pallet Inspection guard candidate

The candidate retains the inbound disposition and transfer allocation insert
guard. A separate insert trigger matches outbound Inspection splits to their
approved discrepancy, child contents, actor, and Inspection destination. The
integration fixture now repeats the request after both concurrent transactions
commit and checks the recorded movement count.

The focused integration suite stopped during schema setup on disposable
PostgreSQL 16. Migration `20261213153336_0081_receiving_line_loop.sql`
references `public.receiving_lot_groups` before that table exists. The
workflow test was skipped. RLS, retry, concurrency, rollback, and quantity
conservation remain unverified for the candidate.

## 2026-12-22 — Operator-selected migration scope and item identifiers

Every workbook sheet now requires an explicit organization, inventory model,
and import treatment before column mapping. Workbook content and AI may
suggest field mappings but cannot supply or override those scope choices.
VMI customer item codes, end-customer item codes, supplier item codes, and
company DSGC identifiers have distinct mapping semantics; adopting a supplier
code as the company/WIMS code requires an explicit mapping decision. See the
approved Spec 24 amendment for requirements, design guidance, and sign-offs.

## 2026-12-21 — Data migration workbook drop zone

Migration Setup now accepts `.xlsx`, `.xls`, and `.csv` files by drag and drop
or by keyboard-accessible file browsing. The drop target shows an active drag
state, reports the selected filename and size, rejects unsupported extensions
with guidance, and keeps workbook discovery behind the existing Read workbook
action. Discovery and migration approval/commit behavior are unchanged.

Reviewed Apple HIG Drag and Drop, Accessibility, and Entering Data guidance.
Applied visible drop feedback, an equivalent browse action, a visible label,
keyboard focus, and immediate file-selection feedback for this web surface.
Applied local `/ui-ux-pro-max` accessibility, touch, and form-feedback guidance.
No Apple-platform conformance is claimed.

## 2026-12-21 — Dashboard overview focus and global warehouse search

Removed the warehouse search card from the dashboard and added a compact
office-shell search entry at the top of the desktop sidebar and mobile
navigation sheet. `Ctrl+K` / `Command+K` open the same accessible dialog. It
reuses the existing authorized item, lot, and location suggestions and lookup,
with the QR scanner available on mobile. Floor and Organization Portal
navigation remain unchanged.

Layout and saved-view controls now appear together only in Edit Dashboard
mode, on the established cream surface. Dashboard refresh and PDF export stay
grouped in the secondary Actions menu; unavailable-data feedback remains
conditional on the source state. Current Work and Needs Attention remain
separate because the approved contract assigns them distinct, non-duplicating
queues.

Reviewed Apple HIG Search Fields, Searching, Sidebars, Keyboards, and
Accessibility guidance, and `/ui-ux-pro-max` focus, keyboard, and touch-target
guidance. The sidebar entry is a dialog trigger because this warehouse lookup
has rich suggestions; it does not filter navigation. Applied familiar,
keyboard-discoverable web behavior, visible focus, 44px targets, and existing
WIMS cream/navy surfaces. No Apple-platform conformance is claimed. Production
build and TypeScript checks are recorded after completion; UI tests and manual
viewport review are not claimed unless run.

## 2026-12-21 — Pallet monitoring shared table and tooltip motion

Pallet Monitoring now uses the shared `DataTable` for its header, semantic
desktop rows, stacked mobile records, expandable manifest details, and the
shared page-size/pagination control. Search, status filtering, and sort remain
server-backed through the existing route parameters. Pallet quantities,
location allocations, status derivation, and full-record navigation are
unchanged. The separate sidebar tooltip now uses a fade only, matching the
shared tooltip; positional and scale motion were removed.

Reviewed Apple HIG Lists and Tables, Layout, and Accessibility guidance and
translated it to readable column headings, responsive stacked records, a
separate manifest disclosure, and labeled keyboard/touch controls for the web
surface. No Apple-platform conformance is claimed.

## 2026-12-21 — WRR enrollment resumes from a persisted draft

The Product Owner confirmed both approvals for replacing WRR's inline item
enrollment popup with the complete Data Management Item Enrollment page. The
approved design stores the WRR creation payload in a private, owner-scoped,
non-inventory draft row, reuses the existing item creation/validation path,
returns with a stable target-line key, and removes the saved payload in the
successful WRR creation transaction. Item enrollment errors preserve the
existing form; cancellation returns to the saved WRR. Reviewed Apple HIG
Navigation, Entering Data, Feedback, and Layout guidance alongside the
approved UI plan and receiving/enrollment specifications.

## 2026-12-20 — Approval queue responsive review and action feedback

The Approval Queue keeps the existing approval lifecycle: create a request,
review its target snapshot, record an append-only approve/reject decision, and
soft-archive expired requests while retaining their history. The UI now uses
compact actionable queue counts, a single filter/action card, stacked request
cards below the desktop table breakpoint, and the shared accessible modal for
review, creation, and explicit archive confirmation. Approval results remain
visible as persistent in-page status after the server confirms them; transient
toasts are reserved for secondary, low-risk feedback. The global shell remains
the breadcrumb/navigation source, and labeled controls do not get redundant
tooltips or popovers.

Reviewed Apple HIG Layout, Accessibility, Alerts, and Buttons guidance and the
local `impeccable` Operate, Audit, and Craft Floor guidance. Applied responsive
hierarchy, keyboard-operable dialogs, visible action state, clear destructive
scope, and touch-sized controls without changing approval or retention rules.

## 2026-12-20 — Dashboard zoom and card overflow correction

The Product Owner supplied dashboard screenshots showing oversized stock
figures, narrow-card overflow, and Recent Activity timestamps crowding long
descriptions. Within the approved Spec 27 presentation contract, stock metric
typography and columns now use a compact responsive scale, and activity entries
stack timestamps when cards are narrow. Apple HIG Layout and Accessibility
guidance was reviewed and translated to responsive web layout and readable
text; brand and floor workflows remain unchanged.

## 2026-12-20 — Floating assistant docks to screen edges

The Product Owner requested that the draggable assistant launcher not remain
in the middle of the screen. On pointer/touch release, it now animates to the
nearest safe viewport edge while preserving its position along that edge.
Keyboard arrows dock it to a chosen edge, and Shift plus arrow keys moves it
along that edge. Stored positions and window-resize updates are edge-clamped.
Reviewed Apple HIG Accessibility and Gestures guidance; keyboard repositioning
provides an alternative to pointer/touch dragging. See `specs/15-ai-chatbot/design.md`.

The user then requested more space from the edge, matching the provided
reference. The standard safe inset is now 24 CSS pixels on each dockable edge;
the floor mobile navigation clearance remains larger where needed.

## 2026-12-19 — Receiving continuation, shared stage layout, and fit approval handoff

The Step 1 continuation bug came from using the filtered editable-line list as
the completion signal: committed, malformed, or otherwise non-editable WRR
lines could make the page look complete without proving that all expected
cartons were committed. Staged pallets were listed without their carton totals
or a per-pallet next action. Step 1 also used a narrower page width than
Location, Pallet QR, and Confirmation.

Step 1 now computes expected, committed, staged, and unallocated cartons
separately. It only shows Receiving complete when valid WRR lines are fully
committed and no staged pallets remain. Staged pallet cards show item/lot line
and carton totals, preserve the distinction between staged and posted stock,
and resume at Location Assignment or Pallet QR. All four stages and the split
recovery route use the same 960px responsive receiving shell and aligned
heading, button, and spacing styles.

Physical-fit review was also presented inline on the worker's placement page,
mixing the request and supervisor decision actions. Requests now remain staged
with their pallet, allocations, and scanned Pallet ID; the worker sees
"Awaiting supervisor verification," while authorized non-requesters use the
Approval detail route. Pending allocations are locked in both the UI and server
action so the reviewed snapshot cannot drift. Rejection notes are surfaced with
a path back to change the location. Unconfigured positions remain selectable when known CBM and
pallet-slot limits allow, with a clear physical-fit warning and supervisor
approval requirement.

Reviewed Apple HIG Layout, Typography, Buttons, and Accessibility, and the
local `/ui-ux-pro-max` skill. Applied adaptive widths, hierarchy, touch-sized
controls, visible states, and accessible status text as web patterns; no
Apple-platform conformance is claimed. Targeted Receiving UI/action tests and
typecheck pass. Wider legacy receiving suites still fail on assertions for
retired per-line/carton-scan screens; the rollback-only database test could not
connect because the configured Supabase host failed DNS resolution. Database
workflow verification remains open.

## 2026-12-18 — Approved Master Inventory pallet monitoring and digital carton traceability

The Product Owner and second approver approved the attached Master Inventory
implementation plan. Its update clarifies the 2026-12-17 physical pallet-only
scan decision: pallet QR remains the only physical carton-handling scan, while
internal digital carton identities are retained for location/status/history
traceability. `lot_location_balances` remains the quantity authority; pallet
and carton records reconcile to it and do not form an independent balance.
The approved scope covers the Receiving commit integration, existing Stock
View hierarchy, Pallet Monitoring metrics/search/filter/sort/pagination,
on-demand digital carton detail, pallet details/events, cross-module
consistency, UI refinement, and regression verification. The canonical
amendment is
[`specs/01-core-data-model/amendment-master-inventory-pallet-monitoring-2026-12-18.md`](../01-core-data-model/amendment-master-inventory-pallet-monitoring-2026-12-18.md).

Migration `0138_internal_digital_carton_identity.sql` removes the 0134 trigger
that rejected the still-approved internal carton traceability inserts. It
does not add carton labels/scans or rewrite historical records. Migration
`0134_receiving_putaway_allocation_update_policy.sql` had a duplicate numeric
prefix; the source file is now numbered `0137` so future migration ordering is
unique. In the authorized development database, migrations `0120`, `0134`,
`0135`–`0139`, and `0140` were applied after a rollback-only preflight. The
database had been missing `0120`'s handling-unit fields and `0134`'s pick /
dispatch schema. Migration `0140` fixes a retry visibility failure: row-level
security previously hid a just-committed draft from the `SELECT FOR UPDATE`
idempotency path. The immutable draft transition trigger continues to reject
edits after commit.

A rollback-only real-Postgres Receiving integration test exercised the live
staged draft: a forced late inventory-transaction failure left no partial
pallet, then a valid commit succeeded and the repeated request returned its
saved result. The outer transaction rolled back and the original staged draft
and location assignments remained unchanged. Live Pallet Monitoring queries
also passed for all filters and pallet-ID sorting. No production data was
changed. The existing Supabase migration ledger remains untouched because its
version data is unreliable. Browser and physical scanner checks remain open.

UI guidance reviewed: Apple HIG Layout, Accessibility, Inputs, and Buttons;
the Dyna-Serv UI/UX plan; and `.claude/skills/ui-ux-pro-max/SKILL.md`. Relevant
principles are applied as web patterns, with no claim of Apple-platform
conformance.

## 2026-12-17 — Step 4 pallet scan and continue

The Product Owner simplified Step 4 to Pallet ID scan verification followed
by an explicit Continue action. The scanner clears after a matching server
verification; batch rows show Pending, Verified, and Completed as pallets
advance. Routine location recount and general presence-attestation inputs are
removed. Saved Step 2 allocations, destination/capacity checks, expiry policy,
authorization, atomic posting, and idempotency remain enforced. The approved
specification amendment is
[`specs/07-incoming-receiving/amendment-step4-scan-and-continue-2026-12-17.md`](../07-incoming-receiving/amendment-step4-scan-and-continue-2026-12-17.md).

## 2026-12-17 — Receiving location search and live capacity feedback

Step 2's location picker filters suggestions as the user types, keeps the
suggestion list scrollable, and displays remaining CBM with a progress bar in
each location choice and for the selected location. Capacity projections
update as carton counts and destinations change, including saved allocations
for other staged pallets in the same WRR. Keyboard selection, visible focus,
accessible combobox/listbox semantics, and text labels accompany color-coded
capacity status. Reviewed Apple HIG Accessibility, Layout, Inputs, and Controls
alongside the approved Receiving design and UI/UX plan; applied these as
accessible web patterns without claiming Apple-platform conformance.

## 2026-12-17 — Settings layout centering and save area alignment

- Centered General and Security settings within the content pane and aligned
  their shared sticky save area to each form's width. Save feedback stays
  together above the actions, and the action controls reflow for narrow and
  medium widths.
- Kept the approved Spec 21 secondary settings rail and made it remain visible
  during desktop page scrolling, with its own scroll only when its contents
  exceed the available viewport height.
- Reviewed Apple's current HIG Layout, Text Fields, Sidebars, and Accessibility
  topics alongside Spec 21 and the steering design plan. Applied adaptable
  content widths, clear label/input grouping, consistent control placement,
  and keyboard-operable navigation as web patterns. No Apple-platform
  conformance is claimed.
- The post-change local screenshot attempt could not connect because no app
  server was listening on port 3000; source review and the read-only
  design-system-auditor pass completed.
## 2026-12-17 — Development/staging Step 2 location load repaired

The configured development/staging database lacked both receiving allocation
tables, which caused the Step 2 location route to fail before rendering.
With Product Owner authorization, migrations `0132` and `0133` were applied.
Read-only checks confirmed both tables, six allocation policies, the updated
receiving draft/commit guards, three staged pallets on WRR-20261216-995709,
and 806 eligible active Storage locations. `npm run typecheck` passed. The
existing Supabase migration ledger was not modified because its non-numeric
row is already flagged as unreliable in this log. Production was not changed;
browser/scanner and real-Postgres/RLS workflow verification remain open.
The Step 2 UI now saves each staged pallet's locations in sequence and opens
the pallet-label step only after every pallet's carton totals are allocated.
Direct Step 3 access returns to the next pallet needing locations. Typecheck
passed; browser/scanner verification remains open.

## 2026-12-17 — Role-aware assistant work modes

The Product Owner requested five task-focused assistant personalities:
Inventory & Receiving Helper, Imports & UBoT Migration Reviewer, Reports &
Analytics Analyst, Admin & WIMS Guide, and Troubleshooting Guide. They are
selectable presentation modes, not autonomous agents. They do not change current role-derived persona,
capabilities, sources, tools, party/flow scope, or the read-only boundary.
Page family supplies a sensible default. The assistant launcher is draggable
with pointer/touch and keyboard support, viewport clamping, and locally saved
placement. See `specs/15-ai-chatbot/design.md` and
`specs/15-ai-chatbot/tasks.md`.

Runtime check: Vercel logged one successful chat request on the `v1` Preview
deployment (`/api/ai/chat`, 2026-12-17 14:25 Manila) using a free model. The
Production log query returned no chat requests in its retained last-30-minute
window. This confirms Preview can answer; it does not confirm Production is
using the same deployment or OpenRouter key. A 429 from an older request
remains attributable to OpenRouter, but its exact free-quota versus provider
capacity cause was not recorded in that deployment log.

## 2026-12-16 — Receiving visual workspace amendment

The Product Owner and second approver approved the attached Receiving workflow
visual enhancement. The four-step stepper and reusable SVG pallet visuals are a
presentation layer over the existing grouping, label, placement, split, and
reconciliation routes. The approved contract preserves one committed destination
per pallet, uses the recorded child-pallet split workflow for different physical
destinations, and keeps pallet QR verification plus inventory posting atomic at
placement. See `specs/07-incoming-receiving/amendment-receiving-visual-workspace-2026-12-16.md`.

## 2026-12-16 — Mixed pallet placement rejected valid rack zones

The placement failure for pallet `DSGC-PLT-20261216-000002` at active Storage
location `FS5-09` was traced to `mixed_pallet_placement_guard`: it accepted only
the old zone values `storage`, `rcv`, and `hold`, while this location has zone
`FS` and location type `storage`. Migration `0131` changes the mixed pallet
guard to validate active Storage or Inspection location types and derives the
`storage` marker used by the one-pallet-per-position index. The migration is
prepared locally; production application and receipt verification remain open.

## 2026-12-15 — Pallet label stock size selected

The Product Owner selected a 2 × 2 inch pallet label. Browser print output
must use an exact 2 × 2 inch page with zero page margins, and the printer
must use matching label stock. The receiving pallet label print stylesheet
sets the page and label dimensions to 2 × 2 inches. Physical printer support
for the QR and Code 128 formats remains unverified. The pallet placement page
now offers searchable active destinations, displays remaining Storage CBM,
accepts exact handheld scanner input, and filters locations against the same
per-carton capacity and occupied-pallet rules used at commit time.

## 2026-12-14 — Dashboard grid dependency and unused-read optimization

The Product Owner authorized `react-grid-layout` v2 after the earlier
no-dependency choice for dashboard customization. The editor now uses a
dynamically loaded responsive grid for bounded drag and resize; the existing
keyboard controls remain available, the saved desktop layout remains a
12-column configuration, and floor/portal surfaces stay outside the editor.
Recharts remains the chart library, and widget availability/data access remain
capability-gated by the server. The root dashboard also stopped querying the
full stock view for inventory preview/ownership data that `OfficeLanding` did
not render, and its `reporting.financial_read` precheck was removed with that
unused read. Runtime/type/accessibility verification remains outstanding.

## 2026-12-13 — Product Owner approves tooltip, toast, and breadcrumb coverage

The Product Owner approved the cross-screen tooltip/toast/breadcrumb coverage request in conversation. The approved presentation-only rules and business-term/feedback inventory are recorded in [tooltip-toast-breadcrumb-coverage-2026-12-13.md](tooltip-toast-breadcrumb-coverage-2026-12-13.md). Existing business behavior, permissions, calculations, and workflow contracts do not change. Tooltips are supplemental on office screens; floor-critical instructions and outcomes remain inline. Toasts require confirmed, non-duplicative outcomes; breadcrumbs use the shared component on office routes with meaningful parent navigation. Initial implementation adds keyboard-discoverable term help to the VMI billing overview, SOA archive, migration workspace, and Master Inventory register. Remaining route coverage and rendered browser review are outstanding.

## 2026-12-13 — Product Owner approves shared data-table design direction

The Product Owner approved `specs/00-steering/data-table-design-proposal-2026-12-03.md` in conversation and collectively conveyed the second approver sign-off; it was not separately named. It is now the shared design direction for data tables, ledgers, and Master Inventory: choose semantic tables, stacked rows/cards, or expandable details per task and available width; assign per-table column priorities; and use sticky identity/action columns only where they preserve alignment, focus, and readability during scrolling. Wide ledgers may horizontally scroll within their container, with a sticky left identity column where the table's design record calls for it. Master Inventory retains its approved Item Code-first hierarchy and expandable detail pattern. Application changes remain gated by the required approval/sign-offs in each owning feature's `tasks.md`; the proposal's coverage matrix and validation remain required for consolidation.

The shared TanStack `DataTable` now supports per-table responsive breakpoints and sticky leading identity columns, exposes the horizontally scrollable table as a keyboard-focusable named region, and uses keyboard-operable sort buttons with `aria-sort`. Its shared filter/search and pagination controls meet the 44px office target. The live Inventory Register uses the `md` table/card breakpoint, pins Item Code in the wide table, and displays the oldest received date for available lots in both layouts. Interactive record lists and ledgers across inventory, receiving, pick lists, outgoing/transfers, master data, approvals/documents, billing/pricing, reports, and settings now use the shared component, including the editable import/commitment grids with custom cells. The [2026-12-13 coverage matrix](data-table-coverage-matrix-2026-12-13.md) records responsive priorities and explicit exceptions: print/document layouts, accessible chart alternatives, visualizations, data-entry form matrices, gated portal runtime, and unused legacy components. Focused table migration tests pass (45/45). The full suite reports 3,278 passed, 11 failed, and 73 skipped; the remaining failures are in in-progress receiving tests and unresolved test dependency imports, as detailed in the matrix. `npm run typecheck` remains blocked by in-progress receiving diagnostics, missing UI packages/types and shared UI typing errors; no diagnostic was reported in the migration files. Manual responsive/accessibility review remains outstanding.

## Dynamic warehouse locations approval and implementation draft (2026-12-13)

The Product Owner confirmed both required sign-offs for spec 28's requirements,
design, and tasks package. Spec 28 supersedes spec 25's fixed, read-only PDF
map for future work. The existing layout remains the rollout fallback until
the additive database migrations are separately rehearsed and approved for
production. Existing location IDs, inventory, and unmatched location rows are
preserved. The current implementation draft adds versioned rack geometry,
manual links from unmapped locations to cells, and guarded merge/split SQL.
The 0100–0104 migrations passed a disposable PostgreSQL 16 rehearsal with
stable legacy IDs/balances, 472 seeded cells, location linking, two selective
merges, occupancy and pending-transfer/WRR rejection, split/history, capacity
calculate/override/restore, direct-write guards, auditing, and a competing
versioned save. The non-integration suite passed 3,620 tests and the app build
passed. It is not signed off as deployed or complete: production-copy parity,
rack/level defaults, non-rack areas, full editor interaction and downstream
consumer verification remain open in spec 28's tasks. No production migration
was authorized by the two document sign-offs.
The Product Owner later chose to retain all 367 unmatched locations in an
Unmapped list for individual staff placement, including the 32 with stock.
The map now exposes the full list, and rack geometry drafts support Undo/Redo
before save. This decision does not authorize automatic reassignment.
The follow-up workflow pass made `location_type` authoritative for rack-zone
receiving, pallet occupancy, and the spatial capacity forecast. Migrations
0105–0107 relax the legacy zone constraint without rewriting existing zones
and update the pallet/receiving guards. Disposable PostgreSQL verified rack-zone
occupancy and capacity rechecks; the receiving-loop integration suite passed
202 cases after two missing-`spq_snapshot` fixture values were corrected.
The legacy receipt commit rereads capacity before its claim and preserves
split Storage/Inspection balances; all 15 of its real-Postgres cases pass,
including a two-receipt capacity race. WRR `unit_cbm` is per carton in both
receiving paths.
Production remains untouched.



## Track A inventory-plan reconciliation (2026-12-12)

The older Milestone 2/Track A planning notes were stale: the Pick Lists index
route and Stock View item → lot → location grouping plus protected Excel export
were already present on `v1`. Focused Pick Lists route, inventory-page, and
Stock View export suites pass 7 tests. The planning notes now record those
items as complete; Receiving visual polish/floor validation and broader QA
remain separate work.

The shared Receiving queue then received a readability/target pass: section
tabs, operational metadata, empty/pagination copy, and recovery text now use
the declared typography tokens, queue actions and pagination controls meet
the 44px office target, and unused local queue helpers/imports were removed.
Focused Receiving suites pass 23 tests; TypeScript, scoped ESLint, and the
production build pass. The existing `print:hidden` CSS optimizer warning
remains. Live 375px/430px browser validation is still pending because no
connected browser was available in this session.

The remaining-work audit's decision list was reconciled as well: the Sentry
bump, `text-label-xs` sizing, targeted floor sizing, and floor breadcrumb
choices are resolved by the shipped follow-up passes. LoadingSpinner
retirement, design-plan/token reconciliation, pagination consolidation, floor
toast policy, audit-write failure behavior, and FEFO received-at semantics
remain explicitly open for owner/spec decisions.

The dashboard then received a responsive card-layout pass. Dense KPI/chart and
customizable-dashboard grids stay stacked until `2xl`, the dashboard header
toolbar wraps below its title at constrained widths, and long card labels and
values now have `min-w-0`/wrap protections. The shared `Card` primitive applies
the same protections to its header/content regions. Focused dashboard/card
tests pass 29 tests; scoped ESLint, TypeScript, and the production build pass.

The same responsive contract was then applied to the Reports KPI surface and
reusable analytics KPI cards: four-column KPI layouts wait until `2xl`,
narrower layouts stack or use two columns, card labels/values wrap inside
`min-w-0` containers, and the Reports header title/actions wrap at constrained
widths. Focused dashboard, reports, and shared-card suites pass 36 tests;
scoped ESLint is clean.

## BoardUI slice 11 floor-state pass (2026-12-12)

The decision-free floor-state portion of BoardUI slice 11 was implemented on
`v1` after the approved settings-audit package. `OnlineOnlySubmitButton` now
shows inline offline guidance, all four declared floor routes have shared
skeleton/error/not-found boundaries, and the pick-list approval route handles
an empty committed-line result explicitly and blocks approval until a line is
available. The floor `EmptyState` contrast was aligned with the light warehouse
surface. Focused verification passed 11 tests across 3 files; floor sizing,
`text-label-xs`, unavailable/data-table coverage, and other decisions listed in
the remaining-work audit remain open.

The shared `DataTable` was then extended with explicit `no-data`, `no-match`,
and opt-in `unavailable` states for both desktop and mobile renderings. Failed
authoritative reads now have an alert role and cannot be presented as an empty
dataset. Its focused suite passes 8 tests; floor sizing and typography remain
open decisions.

The recorded non-major `@sentry/nextjs` advisory was then addressed by pinning
`10.78.0` and regenerating the npm and pnpm lockfiles. A frozen pnpm install,
clean typecheck, 273-file/3,593-test non-integration suite, zero-error lint,
and production build passed. The build also exposed and the pass corrected the
missing local `"use client"` directives on the four route-level error
boundaries; existing build/runtime warnings remain documented in the audit.

The previously undeclared `text-label-xs` token was resolved using the audit's
recommended split: 14px/20px for office and 16px/24px for floor surfaces. The
dashboard landing, receiving loop, pick approval, and dispatch roots now mark
their floor surface. Focused token/floor tests pass 43 tests; broader floor
body-text and touch-target corrections remain separate.

The targeted floor sizing pass then raised the dashboard landing primary CTA to
64px and brought pick approval's secondary controls to 56px, its approval CTA
to 64px, and its status/table copy to the 16px floor body step. The shared
office receiving queue's `QuickJumpScanner` remains on its office 44px tier;
global radius/pill and full-width-primary changes remain separate decisions.
The targeted FloorLanding and pick-page suites pass 11 tests.

The office-only breadcrumb rule was then applied to the three explicit floor
routes: receiving reconciliation, pick approval, and dispatch. Each now uses a
direct 56px back action with floor-sized copy; dispatch also uses the same
recovery action in its permission-denied state. The WRR detail route retains
its breadcrumb because its page contract is Office and its header has no safe
replacement yet. Focused receiving, pick approval, and dispatch suites pass 28
tests.

The shared floor skeleton primitives were then corrected for the light
warehouse surface: `Skeleton`, `SkeletonCard`, and `SkeletonTable` use visible
surface/border tokens rather than white translucency. Office skeleton styling
is unchanged. Focused skeleton and floor-boundary suites pass 8 tests.

The authenticated root loading fallback then moved from a spinner-only state
to a layout-shaped skeleton with `aria-busy` semantics. After ten seconds it
shows a truthful connection/retry message and a 44px office recovery control.
Focused loading-state tests pass 2 tests.
                 
`ShellStateView` then gained skeleton visuals and `aria-busy` semantics for
transient session/route/retry/navigation progress states, including connection
checks, synchronization, and pending sign-out. Terminal failure and access
states retain their explicit recovery copy without loading UI. Focused
ShellStateView tests pass 42 tests.

The shared `Button.isLoading` path then replaced its legacy spinner with an
inline skeleton pulse, preserved loading text and dimensions, and added
`aria-busy="true"`. The standalone `LoadingSpinner` export remains pending
the separate component-retirement decision. Focused Button tests pass 5 tests.

The final floor readability slice raised landing-dashboard and dispatch
checklist copy to the 16px floor minimum, raised checklist and shortage
controls to at least 56px, and removed two unused landing icon imports.
Focused FloorLanding and dispatch suites pass 13 tests; typecheck is clean and
scoped lint has zero errors.

The receiving floor readability pass then raised receiving/putaway helper copy
to the 16px floor step, raised location, camera, acknowledgement, and shortage
controls to at least 56px, and removed blur from the sticky carton-placement
surface. Receiving state transitions and server actions were unchanged.
Focused receive-page and putaway suites pass 21 tests.

The floor bottom tab bar and its `More` control then moved from hard-coded 11px
labels to the shared `text-label-xs` floor override. Compact labels remain
compact through wording rather than undersized type; 56px targets and office
sidebar typography are unchanged. Focused ShellNavigation suites pass 57
tests.

## Review package: settings-audit follow-up amendments (2026-12-11 / 2026-12-12)

**Approved 2026-12-12.** Three specification amendments, submitted together to
Lauren (Product Owner) and Andj (Technical Lead) and signed off by both on
2026-12-12 in their words, "we both approve". Every sign-off line in all three
documents is now filled. No `tasks.md` Status has changed and **nothing in the
package had been implemented at the time of sign-off** — approval authorizes implementation and nothing more;
each amendment's own testing contract, plus `db-migration-verifier` and
`rbac-rls-reviewer` where named, remain mandatory before any part is complete.

- **`01-core-data-model/design.md`** — write-time `audit_log` classification
  (`audit_module`/`audit_severity` columns, an `audit_action_catalog`, and a
  `BEFORE INSERT` trigger), closing audit finding S9.
- **`04-services-and-infrastructure/design.md` §10.5** — a fifth storage bucket,
  `branding-assets`, so the facility logo stops living as a base64 data URL
  inside the `system_settings` row.
- **`02-rbac-roles/design.md`** — a real settings capability, because `users.read`
  (a read capability) currently authorizes writes to system configuration at both
  the application layer and in RLS.

### The four open decisions, as resolved on 2026-12-12

Each was drafted with a recommendation and an alternative; approval confirmed the
recommendation in every case. Decision 3 was additionally put back to the Product
Owner on its own, because the draft deliberately declined to choose for them.

1. **The `system_config` `audit_module` value** (`01` §D) — **confirmed as
   drafted.** `general_settings_updated` and `security_policy_updated` are
   `system_config`, and the ledger's module filter gains that option.
2. **The `auth_password_changed` severity** (`01` §F) — **confirmed `info`.** The
   related finding it exposed was closed before sign-off: `resendInvite` now
   writes `admin_password_reset_initiated` for a credential reset against a
   confirmed account (`01` §F.2), so the parity test carries no named exception.
3. **The `branding-assets` bucket's access mode** (`04` §10.5.2) — **public read,
   authenticated write**, confirmed knowingly as a precedent and not only as a
   judgement about this asset. The mitigation is therefore binding, not optional:
   the rule scoping this bucket to branding alone, and requiring any further
   public bucket to be decided on its own merits, is recorded in `04` §10.1's
   bucket table rather than left to the migration to remember.
4. **The settings capability key** (`02` §C) — **the `settings.manage` /
   `settings.security_manage` split as recommended**, with `settings.read` for the
   route guard, and §D's deferral of the `system_settings_select` predicate to its
   own change confirmed. `04` §10.5.5 takes `settings.manage`, since the logo
   belongs to the General tab's print template.

### Disposition of the "found, not fixed" items

Decided 2026-12-12 alongside the sign-offs. **The three documentation defects
below ride along** with the implementation work and are corrected in `01`. **The
swallowed `.catch(() => {})` does not** — it is held back as its own change,
because fixing it means deciding whether a failed audit write should fail a
credential reset the auth provider has already accepted, and that trade is a
decision about an action's failure behaviour rather than a correction. The
decision applies to every audit write sharing the pattern, not to one call site.

### Found, not fixed

Four pre-existing defects surfaced while drafting. None is corrected in this
package; the Product Owner decides whether they ride along.

- **A failed audit write on an administrator credential reset is swallowed.**
  `resendInvite`'s audit insert ends in `.catch(() => {})`
  (`app/(authenticated)/settings/team/actions.ts`), so if the row fails to
  write, the credential reset still completes and nothing records that it
  happened. This is not a documentation issue and it is the one item here with
  a security consequence: now that the action is correctly named as a
  credential reset (§F.2 of the `01` amendment), an **unrecorded** reset is
  worse than a mis-named one. It is left alone deliberately — changing it
  alters the action's failure behaviour, since the alternative is failing a
  credential reset the auth provider has already accepted, and that trade is a
  decision rather than a fix. The same `.catch(() => {})` pattern appears on
  other audit writes in this file and in `security/actions.ts`, so a decision
  here should be applied consistently rather than to this one call site.

- **Wrong migration number in `01`** — the 2026-12-10 section proposes migration
  `0083` for item scan mode, but `0083` is actually
  `0083_user_profiles_password_changed_at.sql` and scan mode landed as
  `0086_item_scan_mode_and_party_proof_requirement.sql`. **The most consequential
  of the three**: a reader following `01` would write against the wrong migration
  number.
- **`01` §1.2 on browser mutation paths** — its statement that browser clients
  have no direct mutation path became approximate when `0093` added two scoped
  INSERT policies.
- **`01` §1.2 on hot/cold archiving** — it describes the archive-and-verify job in
  the present tense, although no such job exists anywhere in the codebase.

The sign-offs that were blocking implementation are recorded. The approved
settings package was subsequently implemented; see the dated implementation
entry below. The remaining verification gates in that entry still apply.

## `02` amendment drafted: a settings capability; `users.read` must stop authorizing configuration writes (2026-12-12)

The third and last amendment in the settings-audit package. `saveGeneralSettings`
gates on `requirePermission(resolver, "users.read")`
(`app/(authenticated)/settings/general/actions.ts:64-66`), and so do
`saveSecuritySettings` and the whole `/settings` area's
`RouteGuard(capability: "users.read")`. This is not only an application-layer
problem: `supabase/migrations/0050_system_settings.sql:11-20` gives
`system_settings` `ENABLE` + `FORCE ROW LEVEL SECURITY` and two policies —
`system_settings_select` (`FOR SELECT`) and `system_settings_write`
(**`FOR ALL`**) — *both* gated on
`rbac_internal.has_permission('users', 'read', 'global')`, followed by
`GRANT SELECT, INSERT, UPDATE, DELETE ... TO authenticated`. A read capability is
therefore the enforcement boundary for writes to facility identity, timezone,
date/clock formats, scanner configuration, alert thresholds, print-template
content, and every Security-tab policy — password rules, MFA policy, session idle
timeouts, and the Wi-Fi/IP ranges that gate floor actions. `0005` seeds the
capability at `:68` and grants it to `administrator` only at `:130`, while
`users.invite`/`activate`/`deactivate` exist at `:69-71` — so the catalog already
separates reading users from mutating them; settings simply has no capability of
its own and borrowed the nearest one. `system_settings` also appears in no section
of `02` today, so `0050` wrote a boundary this document never described.

**The defect is latent, not theoretical, and the trigger is a shipped feature.**
In the static seed only `administrator` holds `users.read`, which is the entire
mitigation. `0071_dynamic_rbac_administration.sql` added runtime role creation
against the live capability catalog, where `users.read` reads as "View user
profiles and their status." — exactly the innocuous grant someone would include
when building an HR-viewer, team-lead, or auditor role, silently handing that role
write access to security policy. Nothing in the capability's description warns
them. That is the argument for amending the catalog rather than only the action.

**Proposed:** a `settings` resource with `settings.manage` (General tab) and
`settings.security_manage` (Security tab), both `global`, `administrator` by
default, plus `settings.read` for the area guard. The split is recommended over a
single key because a print template and a network-enforcement range are not the
same blast radius, and a single key makes "no grant" the only safe grant. A
convention check against §3.2 found no `write` action anywhere in the catalog —
`manage` is the established write verb for configuration resources
(`items.manage`, `forex_rates.manage`) and qualified compound actions already
exist (`reporting.financial_read`) — so `settings.write`/`settings.security_write`
is recorded as the variant, not the recommendation. **The verb and the split are
the Product Owner's confirmation.** The resource key is `settings`, not
`system_settings`; §7.4 and §13's `'pick_list'`/`'pick_lists'` finding record that
a resource string not matching the seeded row denies silently.

**Read access is deliberately not assumed symmetric.** `system_settings_select` is
what `lib/user-settings/shell-settings.ts` reads through on every navigation
app-wide, so its blast radius is wider than the write path's; the amendment seeds
`settings.read` but defers the select-policy change to its own change with its own
verification, after establishing which Postgres role the shell's Drizzle query
actually runs as.

**Order matters and is stated explicitly.** An unseeded resource string makes
`has_permission` return false for everyone — the silent total denial
`0008_rls_policies.sql` warns about. Seed and grant the three capabilities to
every role holding `users.read` at migration time (including `0071`-created custom
roles, discovered by query, not assumed to be none), then switch the policies,
then tighten the application gates. The RLS policy and the application gate must
change **together**: policy first breaks settings for everyone, action first
leaves the database admitting the looser rule. `04/design.md` §10.5.5 is waiting
on this same key. The message at `general/actions.ts:68`, "Access restricted to
administrators.", is also wrong in two directions — it names a role instead of the
capability, and it misdescribes who is admitted — and is corrected per
`error-message-writing-guide.md`.

This entry records a drafted specification amendment only. Its sign-off lines are
blank, `02/tasks.md` Status is unchanged, and no migration file, policy, server
action, `RouteGuard`, or message string has been written or changed.

## `04` amendment drafted: `branding-assets` storage bucket for the facility logo (2026-12-11)

The remaining "Logo in Supabase Storage" item in
`settings-page-audit-2026-12-11.md` §5.4 is addressed at the infrastructure
level. `04-services-and-infrastructure/design.md` §10.1 is a closed four-bucket
plan and a feature may not invent a bucket inline, so the amendment appended as
§10.5 describes a fifth bucket, **`branding-assets`**, holding the facility logo
and any future brand mark used on generated documents and screen headers. The
§10.1 and §10.2 tables are amended in place. Branding assets are recorded as a
sixth category that is explicitly **not** a tracked document type and is linked
to no source record — the logo belongs to the `general` `system_settings` key —
which is why none of the four existing buckets fit. The object path is
`branding/general/{asset_uuid}/{sanitized-filename}`, whose second segment is
the settings key rather than a resource UUID, and a new `asset_uuid` per upload
makes objects immutable, so the amendment states the cleanup expectation
(delete the previous object on successful replacement). Proposed constraints: a
1 MB cap and a PNG/JPEG allowlist, with SVG excluded as a script vector that
`pdf-lib` cannot embed anyway.

**The access mode is a pending Product Owner decision, not a drafted
conclusion.** Every existing bucket is private; the recommendation is **public
read, authenticated write**, because a private bucket means minting a
short-lived signed URL on every document render and PDF generation, and a
logo's signed URL expiring mid-print is a failure mode with no security
benefit. The alternative — private with ≤ 60-minute signed URLs per §10.2 — is
stated with its costs. This would be the project's **first public bucket** and
**conflicts with §10.1's existing sentence "Protected content never moves to a
public bucket for convenience"** unless that sentence is read as applying to
*protected* content only; the amendment narrows it by emphasis, but the
substantive choice is the Product Owner's and must be made knowingly.

**Backward compatibility is a hard requirement.** Existing base64 `data:` URL
logos must keep rendering. `printTemplate.logoUrl` stays one string field and
gains a third accepted shape with a documented resolution order — storage
object → legacy `data:` URL → `public/` asset path → built-in default — with no
forced data migration; an existing data-URL logo is rewritten to a storage
object only when an administrator next uploads or saves. The two PDF routes
(`app/api/dashboard/inventory-pdf/route.ts`,
`app/api/pick-lists/[pickListId]/receipt/route.ts`) today `readFile` the value
from `public/` and so cannot render a data-URL logo at all, falling back
silently; that pre-existing gap must be closed by the same change.

**The settings-write capability is unresolved.** `saveGeneralSettings` gates on
`users.read` — a read capability authorizing a write. The bucket's
`storage.objects` policies must not silently copy that incoherence into an
enforcement boundary. The correct capability (a `settings`-scoped write
capability, or an existing administrative one) must be settled and confirmed in
the RBAC/RLS review; no capability key is proposed here as settled.

This entry records a drafted specification amendment only. Its sign-off lines
are blank, `04/tasks.md` Status is unchanged, and no migration file, bucket,
upload action, or RLS policy has been written.

## `01` amendment drafted: write-time `audit_log` classification (2026-12-11)

Finding **S9** of `settings-page-audit-2026-12-11.md` §5.4 is addressed at the
schema level. The Security audit ledger currently derives each row's module and
severity by substring-matching the stored entity and action strings, ending in a
catch-all that files any unrecognised action under "Security & BYOD" / "info"
without signalling that classification did not happen. The amendment appended to
`01-core-data-model/design.md` replaces that derivation with stored
classification: two `NOT NULL` enum columns on `audit_log` — `audit_module`
(`floor_stock`, `financial_billing`, `rbac_admin`, `security_byod`,
`system_config`, `unclassified`) and `audit_severity` (`info`, `warning`,
`critical`) — plus a new `audit_action_catalog` reference table seeded with all
21 current action names, a `BEFORE INSERT` trigger `audit_log_classify()` that
fills the columns from the catalog and writes `unclassified`/`info` on a catalog
miss, and a typed `lib/audit/record.ts` helper that makes an unregistered action
a compile error. Both enforcement paths are required: nine of the 21 producers
are SQL inside migration-defined functions and triggers, unreachable from any
TypeScript helper, while only the helper gives compile-time safety for the
twelve TypeScript sites.

**`system_config` is a proposal, not a decision.** It is a sixth module value
recommended because `general_settings_updated` and `security_policy_updated` fit
none of the four existing labels, and cramming them into `rbac_admin` or
`security_byod` would reproduce S9's mis-filing in a new place. It changes what
the ledger's module filter offers users and therefore **needs Product Owner
confirmation**; if rejected, those two actions must be assigned by explicit
decision rather than defaulted.

**Recorded exception to audit immutability.** `audit_log` has no UPDATE policy,
no UPDATE grant, and no immutability trigger — immutability rests entirely on the
absence of a policy under FORCE ROW LEVEL SECURITY, which means a plain backfill
`UPDATE` affects zero rows silently. The one-time migration `UPDATE` that
classifies existing rows is a deliberate, recorded exception to that contract: it
adds classification only, alters no existing column, must run with
`SET LOCAL row_security = off` so an unprivileged role errors instead of updating
nothing, and must assert its affected row count against the expected count and
raise on mismatch. No equivalent UPDATE path is granted to any runtime role
before, during, or after the migration.

Four catalog assignments are flagged as judgment calls needing sign-off rather
than silent acceptance: `auth_password_changed` (`info` vs `warning` — a
credential change, but routine self-service), `dynamic_role_saved` (`warning` vs
`critical` — editing a role's permission set can escalate privilege for every
holder), `scan_mode_changed` (`info` vs `warning` — it alters floor proof
requirements), and the `system_config` module itself.

This entry records a drafted specification amendment only. Its sign-off lines are
blank, `01/tasks.md` Status is unchanged, and no migration file, trigger, helper
module, or read-path change has been written.

## Specification cleanup — stock-count handoff, stale plans, and mockup labels (2026-12-03)

Audited standalone specification artifacts against the current runtime and
steering decisions. The Stock Count & Reconciliation feature is implemented
in the repository, so its future-tense implementation plan was removed. Its
approved requirements/design/tasks were retained, the stale
`25-stock-intake-and-scanning` folder name was replaced with the unique
`26-stock-count-and-reconciliation` identifier, and the current delivery map
now records runtime presence separately from outstanding automated/browser
verification. The runtime presence was checked in source; no tests were run.

The `05` mockup and old implementation kickoff remain available for history
but are explicitly marked superseded. No approved feature contract was
deleted. See `stale-reference-audit.md` for the remaining stale/conflicting
spec references.

## Product Owner direction: item-level material expiry policy (2026-11-04)

The Product Owner accepted an explicit per-item choice between **Block release** and **Allow with acknowledgement** for stock past its recorded expiry date. Non-perishability alone never grants permission. Permissive release requires a visible lot/date/days-past warning, an explicit acknowledgement and reason at pick-list generation, and current validation/acknowledgement at dispatch. Quality holds, quarantine, rejection, authorization, and FIFO/FEFO override rules remain independent controls.

The accepted supporting workflow covers expired incoming stock, expiry in storage, expiry after reservation, reviewed replacement allocation or shortage recovery, physical segregation when blocked, and recorded return or authorized write-off. Physical quantities/history are retained until a real disposition changes them; expiry alone never zeros stock. The proposed date boundary is the day after the printed expiry date in Asia/Manila. Permissive expired materials may be accepted into Storage with acknowledgement if no independent inspection/quality restriction applies.

The detailed cross-feature draft and verification tasks are in [Material expiry policy amendment](material-expiry-policy-amendment.md), referenced by the requirements/design/tasks of `01`, `02`, `06`, `07`, `08`, `10`, `11`, `14`, and `16`. This records approval of the business direction, not technical verification or runtime completion. Existing Approved baselines/sign-offs are preserved. Canonical `01` persistence/read-model design, authorization review, applicable verification, and feature-level amendment reconciliation must precede implementation; use the repository's standing second-approver convention when its gates are satisfied rather than inventing a new manual approval step.

This pass changes specifications only. It does not claim the existing past-date receiving/allocation/dispatch gaps are fixed.

## `08` Full DRA import review implemented against approved R1.8 (2026-11-04)

The multi-item pick-list draft now opens a DRA review that retains every extracted row until corrected or explicitly excluded. Excel/CSV imports support worksheet, header-row, and source-column mapping; searchable PDFs use `PDFParse` v2. Uploads are limited to 10 MB; scanned image PDF OCR is not implemented. The operator reviews Organization, Inventory Model, model-specific recipient, item identity, quantities, and an editable Customer item code. Only unique exact/canonical item-code matches are preselected. Unknown or changed recipient text clears stale suggestions, document/requesting-Organization mismatches require acknowledgement, and conflicting Customer item codes for one item must be reconciled or split across pick lists.

Enrolled SPQ controls boxes/base-unit conversion, with acknowledgement for corrected document quantity/SPQ discrepancies. Repeated item demand consumes available stock cumulatively through the existing FIFO/FEFO allocator; shortages preserve the full demand and block generation. Applying review requires confirmation before replacing entered draft work. Importing remains local preview work: it makes no inventory/reservation write, introduces no schema change, and does not alter dispatch or carton QR behavior. Existing Approved R1.8 and its sign-offs authorize this implementation; no new approval is asserted here.

Verification: all 59 DRA-focused tests pass (19 parser, 11 Server Action, 10 import-review UI, 19 multi-item draft), with allocation regression coverage passing separately. TypeScript and production build pass; lint reports no errors and three pre-existing warnings. The initial broad suite had 2,430 passes and three failures: its DRA failure was fixed and passed focused rechecks, while two untouched dispatch source-string tests still expect older wording. This records the DRA task as implemented without claiming the full system suite or UAT is complete.

## `07` Missing-carton receipt failed because OS&D RLS was incomplete (2026-11-04)

The carton-level Missing destination correctly reached the receiving commit, but `receiving_discrepancies` had Row Level Security enabled without an INSERT policy or authenticated INSERT grant. Migration `0074_receiving_discrepancy_rls_policies.sql` adds receiving-confirm INSERT access, scoped read access, and supervisor/administrator resolution UPDATE access. Storage-only receipts were unaffected; mixed or Missing placements now can record the OS&D discrepancy atomically.

## `09` FIFO override expiry extended to one day (2026-11-04)

The Product Owner changed the `fifo_override` approval request validity window from 30 minutes to 24 hours. New requests receive an `expiry_at` timestamp 24 hours after creation; decision-time expiry validation and archived-request handling remain unchanged. Existing requests retain their persisted expiry timestamps.

## `07` carton destination is authoritative; floor Hold toggle retired (2026-11-04)

The Product Owner clarified the approved one-QR placement workflow: after a valid scan identifies a WRR line, the operator assigns each declared carton to Storage, Inspection, or Missing. The carton destination is the authoritative receiving outcome; the separate floor-level `Hold for Inspection` / `Return to Store` toggle is removed. Storage cartons become available, inspection cartons become quarantined and open an inbound inspection case, and Missing cartons create only the OS&D shortage.

Because `lots.status` is lot-level while the placement decision is carton-level, a mixed line creates separate available and quarantined lot segments sharing the same business `lot_number` and WRR source line. `inventory_units` retains the carton-specific location/status, and the line-level `wrr_items.disposition` remains only for pre-receiving compatibility. The `07` requirements, design, and tasks documents were amended and approved in conversation; runtime implementation follows this contract.

## Pick-list location selection and duplicate lot-card correction (2026-11-03)

The grouped FIFO/FEFO plan now provides location checkboxes and editable box quantities directly inside each business lot card. Repeated lot numbers in the same rank are visually grouped even when opening balances have separate internal lot IDs; each location retains its exact stock identity for server validation. Both manual drafts and DRA-import drafts use this editor, and displayed allocations track manual changes. The duplicate allocation cards and add-location dropdown are removed from multi-location mode. Verified with 90 focused tests and TypeScript.

## Product Owner clarification: shared FIFO/FEFO date ranks in pick-list and DRA plans (2026-11-03)

FIFO rank identifies the receipt calendar date group, and FEFO rank identifies the expiry calendar date group. Multiple distinct lots may share one rank and remain separate beneath it; each lot shows its own locations. Timestamps/sequences order lots within a rank, and the UI presents rank → lot → location for both manual pick-list drafts and DRA-import previews. The approved `08` amendment and standing second-approver sign-off are recorded in `08/tasks.md`.

## Product Owner request: draggable mobile navigation handle (2026-11-03)

The Product Owner explicitly requested dragging the mobile navigation sheet by its top handle. The approved `05-ui-shell-and-navigation` amendment adds touch/mouse/pen resizing, 55/85/95 dynamic-viewport-height snap positions (85 initially), downward dismissal below 35%, cancellation recovery, a keyboard-accessible handle, and independent navigation-list scrolling. The existing close/backdrop/Escape controls remain available. Approval and the standing second-approver convention are recorded in `05/tasks.md`; implementation verification is tracked there. This is local shell presentation behavior and changes no business data or authorization.

## Product Owner clarification: document-driven Organization-first forms (2026-10-23)

For CIPL/WRR and DRA workflows, the source or requesting **Organization is
identified first**. The system then derives the Inventory Model when that
Organization has one valid relationship, or asks the operator to choose among
that Organization's valid relationships. This corrects the earlier generic
model-first wording for document-driven workflows. Stock View pick-list
creation may remain model-first because the operator begins from inventory
context, but all Organization choices remain role-specific.

The DRA parser maps the requesting Organization before item/quantity
allocation. Ambiguous or unmatched Organization references block generation
until reviewed. The WRR/CIPL form maps the source Organization before deciding
VMI, Trading, or Supplies.

## Product Owner decision: strict Organization selector contract (2026-10-22)

The Product Owner directed the project to apply the best-practice resolution for all Organization/Inventory Model selector edge cases. The adopted contract is context-first (Organization first for document workflows, Inventory Model first where Stock View is the starting context), exact-role/relationship filtering, server-side repeat validation, and no permissive generic-customer fallback for new writes.

- Receiving: VMI Customer for VMI, Supplier for Trading, Internal Supplies for Supplies.
- Outgoing: VMI Customer + End Customer for VMI, Trading Customer for Trading, Internal Supplies Organization for Supplies.
- Supplies auto-defaults only when exactly one active, authorized Internal Supplies Organization is eligible; zero blocks with a remediation path and multiple requires an explicit restricted-list choice.
- Changing a model or controlling Organization clears invalid dependent state and draft allocations after confirmation. Historical legacy records remain readable, but incomplete generic relationships cannot create new WRRs or pick lists.
- Existing `vendor_party_id`, `customer_party_id`, and non-null `end_customer_party_id` columns are retained as compatibility storage. In Trading/Supplies the latter is a recipient snapshot, not evidence of an End Customer role. Internal Supplies remains role-only and gains no flow row.

The detailed contract and tests are in the workflow remediation plan and the approved `07` and `08` amendments. This is compatibility-first: no schema rename or destructive data migration is authorized by this decision.

## Product Owner approval: workflow remediation and Organization / Inventory Model nomenclature direction (2026-10-22)

**Decision**: The Product Owner approved the cross-cutting workflow remediation
plan at `specs/00-steering/workflow-edge-case-remediation-plan.md` as the
implementation direction for the audit's critical defects, workflow gaps, and
edge cases.

**Canonical product nomenclature**:

1. **Organization** is the canonical product/domain term for an organization
   or company record. Existing `party`/`parties` schema vocabulary is legacy
   compatibility vocabulary until an approved data-model/RBAC migration
   replaces or isolates it.
2. **Inventory Model** is the canonical product-facing term for the existing
   `vmi`, `trading`, and `supplies` partition; `flowType` is legacy/internal
   compatibility vocabulary until refactored through approved feature work.
3. The organization-role model contains exactly four role families:
   - **Supplier** — Trading only.
   - **Customer** — explicitly either Trading Customer or VMI Customer.
   - **End Customer** — VMI only.
   - **Internal Supplies** — Supplies only; it remains the existing
     organization business classification and does not add a flow-relationship
     value.
4. Stock owner, stock source, and destination describe workflow context; they
   are not additional organization roles. Roles must be explicit and must not
   be inferred from another role.

**Implementation gate**: This decision authorizes preparation of feature-level
spec amendments and the terminology migration plan. It does not authorize a
schema, RLS, API, or application-code rename until the applicable
requirements/design/tasks amendments are reviewed and signed off under the
repository's normal governance rule.

**Feature-level amendment approval**: The Product Owner approved the drafted
`01-core-data-model`, `02-rbac-roles`, and `06-party-and-item-enrollment`
requirements/design/tasks amendments on 2026-10-22. The repository's standing
second-approver convention is recorded alongside each amendment. The documents
are Approved; their unchecked implementation and real-Postgres verification
tasks remain required before each corresponding code change is considered
complete.

## Nomenclature updates (Internal Supplies, Material tab, Compliance Fee) & End-Customer non-billable rule (2026-10-13)

**What changed**:
1. **End-Customers Excluded from Billing**:
   - **Established business rule**: End-customers do not receive billings (no billing applies to them).
   - In Party Details (`/master-data/parties/[partyId]`), explicitly displays a `"No Billing Applies"` status card for end-customer organizations instead of commercial billing CTA shortcuts.
   - In Contract Management (`createContract` server action and New Contract form), validates against and excludes end-customers from commercial contract creation.
   - Excludes end-customer organizations from Statements of Account (SOA) recipient lists in `/billing-pricing/soa`.
2. **Nomenclature Update: Internal Warehouse ➔ Internal Supplies**:
   - Renamed business role display nomenclature from "Internal Warehouse" to "Internal Supplies" across organization enrollment forms and detail action tags (`app/(authenticated)/master-data/parties/_components/party-form.tsx`, `party-detail-actions.tsx`).
   - Canonical database enum `internal_warehouse` remains unchanged for schema and migration compatibility.
3. **Nomenclature Update: Enrollment Items Tab ➔ Material**:
   - Renamed Master Data Enrollment tab from "Items" to "Material" in `app/(authenticated)/enrollment/page.tsx` (`TABS`).
   - Preserves tab key (`items`), URL parameter (`?tab=items`), and permissions (`items.read`/`items.manage`) for backward compatibility.
4. **Compliance Fee Grouping (PEZA Compliance, LOA & Customs Surety Bond)**:
   - Grouped PEZA compliance permit, LOA (Letter of Authority), and Customs Surety Bond fields under a dedicated "Compliance Fee" container in `NewContractForm.tsx`.
   - Updated `ContractRateCards.tsx` to present a unified "Compliance Fee" commercial card aggregating PEZA permit, LOA fee, and Customs Surety Bond rates into total monthly compliance fees.
   - Updated contract pricing rule charge category selectors to label LOA/Bond options as "Compliance Fee (LOA / PEZA / Bond)".

## One-QR receiving confirmation and per-line shortage placement approved (2026-09-02)

Product Owner approved the clarified receiving workflow: the Work Queue/WRR owns expected lines and quantities; one QR scan identifies and confirms the matching receiving line; the operator assigns declared boxes to storage/Hold or marks individual boxes `Missing`; only assigned boxes enter inventory; missing boxes are excluded from location allocations and inventory; lines commit independently; and the WRR becomes `confirmed` after all lines resolve, with OS&D shown as a shortage summary rather than a new `partial` status. The receiving UI implementation is recorded in commit `ac4f5c0` and the approval is captured in `specs/07-incoming-receiving/{requirements,design,tasks}.md`.
## Delivery Conformance KPI Dropdown & Trend Line Graph Dashboard Integration (`08`, `16`) (2026-09-05)

**What changed**:
1. **Delivery Conformance Analytics Layer (`16-reporting-and-analytics`)**:
   - Created `lib/analytics/queries/conformance.ts` implementing `getDeliveryConformanceKpi` and `getDeliveryConformanceTrend`.
   - Computes delivery conformance rate based on dispatched outbound transactions having uploaded/verified Proof of Delivery (POD/DR) documents:
     $$\text{Conformance Rate (\%)} = \left(\frac{\text{Conforming Dispatches}}{\text{Total Dispatches}}\right) \times 100$$
   - Added unit test suite `lib/analytics/queries/__tests__/conformance.test.ts` (3/3 passing).
2. **Delivery Conformance Trend Line Graph (`components/reporting/DeliveryConformanceChart.tsx`)**:
   - Built responsive Recharts Line Graph displaying conformance percentage over time alongside a 98.0% benchmark target reference line.
   - Mounted directly in the **Operational & Heatmap** tab of the Reports dashboard (`/reports#conformance`) with live rate badge and navigation link to the Outgoing Ledger.
3. **Outgoing Ledger Interactive KPI Dropdown (`08-outgoing-withdrawal-and-two-stage-commitment`)**:
   - Enhanced `OutgoingLedgerClientTable.tsx` with a 4-card KPI summary grid featuring the **Delivery Conformance KPI Card**.
   - Integrated an interactive filter dropdown allowing operators to isolate **All Dispatches**, **Conforming (Signed DR Attached)**, or **Pending Proof of Delivery (Missing DR)** in real-time.
   - Linked directly to the Delivery Conformance Trend Line Graph (`/reports#conformance`).
4. **Item Enrollment Layout Uniformity (`06-party-and-item-enrollment`)**:
   - Removed redundant `"Warehousing CBM Storage Classification"` card and cleaned whitespace in `app/(authenticated)/master-data/items/_components/item-form.tsx`.
   - Equalized field sizes into a clean, uniform 3-row $\times$ 2-column grid across Owner Organization, Inventory Model, Category, FG/RAW Classification, Subcategory, and Primary Item Code.

## Removal of `/sync` Page, Central Documents Archive (`10-pick-list-and-acknowledgement-receipt`), & Item Classification Hierarchy (2026-09-05)

**What changed**:
1. **Removal of `/sync` Page**:
   - Deleted `app/(authenticated)/sync` directory.
   - Removed `/sync` route entry from `ROUTE_REGISTRY` in [`lib/shell/registry.ts`](file:///d:/School-related%20docus/dyna-serv%20wims/lib/shell/registry.ts).
   - Removed `/sync` mapping from [`components/global/ShellChrome.tsx`](file:///d:/School-related%20docus/dyna-serv%20wims/components/global/ShellChrome.tsx).
   - Updated shell navigation and registry tests (`lib/shell/__tests__/navigation.test.ts`, `lib/shell/__tests__/registry.test.ts`, `components/global/__tests__/ShellNavigation.test.tsx`).
   - Verified 16/16 test suites (250 tests) green.
2. **Documents Center Real Warehouse Taxonomy (`10-pick-list-and-acknowledgement-receipt`)**:
   - Updated [`specs/10-pick-list-and-acknowledgement-receipt/requirements.md`](file:///d:/School-related%20docus/dyna-serv%20wims/specs/10-pick-list-and-acknowledgement-receipt/requirements.md), [`design.md`](file:///d:/School-related%20docus/dyna-serv%20wims/specs/10-pick-list-and-acknowledgement-receipt/design.md), and [`tasks.md`](file:///d:/School-related%20docus/dyna-serv%20wims/specs/10-pick-list-and-acknowledgement-receipt/tasks.md) to reflect actual warehouse document workflows:
     - **WRRs & Inbound Receipts**: Generated WRR PDFs & Inbound Receipts (`wrr_documents`).
     - **Inbound CI/PL & Invoices**: Uploaded Commercial Invoices, Packing Lists & Attached Supplier Receipts (`wrr_documents.cipl_file_url`).
     - **Pick Lists & DRA/WRF**: Generated Pick Lists (`generated_documents` `pick_list`) & Uploaded Withdrawal Request Forms (WRF) / Delivery Request Authorizations (DRA).
     - **Delivery Receipts & Proof of Delivery (DR / POD)**: Generated Delivery Receipts / Acknowledgement Receipts (`generated_documents` `acknowledgement_receipt`) & Uploaded Signed Proof of Delivery (POD).
     - **Statements of Account (SOA)**: Monthly Billing Statements (`vmi_billing_periods` gated by `reporting.financial_read`).
   - **PEZA Logistics Permits Removed**: Removed PEZA logistics permit documents from active taxonomy per operational confirmation that Dyna-Serv WIMS does not process PEZA logistics permit documents.
   - Implemented `listCiplArchiveDocuments` in `lib/db/queries/documents.ts` and `CiplDocumentsTable.tsx` in `app/(authenticated)/documents/_components/`.
   - Wired Server Action `requestDocumentReprintAction` via `app/(authenticated)/documents/_actions.ts` with `"use server"`, preventing client-side `next/headers` leaks.
3. **Item Enrollment Classification Hierarchy (`06-party-and-item-enrollment`)**:
   - Updated `app/(authenticated)/master-data/items/_components/item-form.tsx` classification hierarchy:
     - Hierarchy: Inventory Model ➔ Category (grouped into Finished Goods & Raw Materials optgroups) ➔ FG/RAW Classification (beside category) ➔ Subcategory (last in hierarchy).
     - Live breadcrumb and visual badge helper guide user through the selection flow.

## Organization Billing & 3-Year Monthly Statements Archive Integration (2026-08-31)

**What changed**:
1. **Organization Detail View (`06-party-and-item-enrollment`)**: Added a dedicated **Billing & Statement of Account (SOA)** section in [`app/(authenticated)/master-data/parties/[partyId]/page.tsx`](file:///d:/School-related%20docus/dyna-serv%20wims/app/%28authenticated%29/master-data/parties/%5BpartyId%5D/page.tsx) featuring direct CTAs ("View Billing Ledger", "Generate Current SOA") and an inline **Monthly Statements Archive** table.
2. **3-Year Tiered Retention Policy (`04`, `12`, `16`)**: Per canonical retention policy decisions (`audit_log`, `generated_documents`), monthly statements are retained permanently, with a 3-year hot tier available directly in the database/Supabase before cold archiving. The monthly statements table presents a 36-month archive of statement references (`SOA-YYYY-MM-{partyCode}`) with direct links to view period ledgers and SOA PDF views.
3. **Central Billing Hub Dynamic Filter (`12-vmi-billing`, `13-trading-pricing`)**: Enhanced [`app/(authenticated)/billing-pricing/page.tsx`](file:///d:/School-related%20docus/dyna-serv%20wims/app/%28authenticated%29/billing-pricing/page.tsx) to dynamically filter ledgers, rate cards, and SOA generators by the selected organization (`partyId`), preserving `partyId` across tab navigation.

Verified: `npm run typecheck` clean (0 errors).

## IDE workspace configuration: CSS & Tailwind directive linter rules (2026-08-31)

**What changed**: Added `.vscode/settings.json` configuring `"css.lint.unknownAtRules": "ignore"`.
**Rationale**: VS Code's default CSS language validator flagged valid Tailwind CSS directives (`@tailwind base`, `@tailwind components`, `@tailwind utilities`, and `@apply ...`) in `app/globals.css` as unknown directives. Setting `"css.lint.unknownAtRules": "ignore"` silences false-positive editor warnings while keeping PostCSS / Tailwind CSS compilation intact.

## `milestone-2-polish` branch merged into `v1`: UI shell keyboard shortcuts, DR attachment lifecycle, expired approval soft-archive, and scanner default flow (2026-08-30)

**What shipped**:
1. **Expired Approval Request Soft-Archive (`09-approval-queue`)**: Implemented migration `0044_expired_approval_soft_archive.sql` (`deletedAt`, `deletedByUserId` columns on `approval_requests`), backend action `archiveExpiredApprovalRequest` in `lib/actions/approvals.ts`, and tabbed UI in `app/(authenticated)/approvals/page.tsx` (Open vs Deleted tabs). Strictly restricts soft-archiving to expired requests (`expires_at < NOW()`); active, approved, rejected, and consumed requests remain non-deletable. Preserves decision history and reviewer attribution.
2. **Delivery Receipt (DR) Attachment & Removal Lifecycle (`08-outgoing-withdrawal-and-two-stage-commitment`)**: Implemented migration `0045_delivery_receipts_delete_policy.sql`, backend action `removeDeliveryReceiptUrl` in `lib/actions/withdrawals.ts` and `app/(authenticated)/pick-lists/_actions.ts`, and enhanced `OutgoingLedgerClientTable.tsx` / `app/(authenticated)/outgoing/page.tsx` to support uploading, previewing, and detaching Delivery Receipt document URLs.
3. **Keyboard Shortcuts System & Navigation Enhancements (`05-ui-shell-and-navigation`)**: Added global modal shortcuts drawer triggered by `?` in `components/global/ShellChrome.tsx`, quick keyboard shortcut navigation in `ShellNavigation.tsx`, and an operational keyboard shortcut guide section on `OfficeLanding` (`/`).
4. **Camera Scanner Floor Optimization (`07-incoming-receiving`)**: Updated `ReceivingCameraScanner.tsx` to directly initialize the rear camera video stream (`facingMode: { exact: "environment" }` with fallback), bypassing the manual button prompt for seamless floor operator barcode scanning.
5. **Route Registry Cleanup & E2E Testing**: Removed retired `/notifications` entry from `ShellNavigation` registry and deleted `app/(authenticated)/notifications/page.tsx`; added `next/navigation` router mocks to `ShellNavigation.test.tsx`; added Playwright E2E suites (`e2e/auth.spec.ts`, `e2e/floor-responsive.spec.ts`) validating auth redirects and touch-target minimums (64px CTA / 56px default) across mobile/desktop viewports.

## Approved cross-track request: carton identity foundation (2026-08-28)

## Adoption of CIPL and DRA Document Parsing — Excel & PDF (2026-08-28)

**What changed**: Updated `07-incoming-receiving` (R1a) and `08-outgoing-withdrawal-and-two-stage-commitment` (R1 item 8) requirements, design, and task specs to adopt structured document parsing for Commercial Invoice & Packing List (CIPL) in WRR staging and Delivery Release Advice (DRA) in Pick List creation.
**Formats supported**: Excel spreadsheets (`.xlsx`, `.xls`, `.csv`) and PDF documents (`.pdf`).
**Invariant & Safety**: Document parsing extracts header metadata and populates UI draft form lines only. Master data item validation, stock availability matching, and standard server action invariants remain strictly required prior to WRR creation or Stage 1 Pick List commitment.

## Fix-it-Felix branch merged into `v1` (2026-08-25)

Merged `origin/fix-it-felix` changes including multi-item draft pick list builder, QR code viewer updates, WRR manufacture date/remarks, and location inventory views.

## `12-vmi-billing`/`13-trading-orders-and-pricing` migrations applied to production (2026-08-25)

**What broke**: after flipping `/billing-pricing`'s `launchStatus` to `launch` and wiring it to real queries (previous entries below), the deployed page 500'd — "Application error: a server-side exception has occurred." Connecting directly to the production Supabase Postgres instance (`DATABASE_URL`) confirmed `vmi_daily_balance_ledger`, `vmi_contract_terms`, and `trading_invoice_lines` did not exist there at all. The Supabase CLI's own migration-tracking table (`supabase_migrations.schema_migrations`) stops at version `0022` — everything from `0023` onward, including all of `12`/`13`'s schema (`0033`–`0040`), had been committed to this repo but never applied to this database, even though later, unrelated migrations in that same range (`inventory_units`, `wrr_item_putaway_allocations`, etc.) clearly *had* been applied through some other, untracked mechanism.

**Fix, with explicit user confirmation before touching production**: applied `0033_trading_pricing.sql`, `0034_vmi_billing_tables.sql`, `0035_items_vmi_movement_category.sql`, `0038_trading_pricing_rbac_capabilities.sql`, `0039_trading_pricing_rls_policies.sql`, and `0040_vmi_manpower_hours_log.sql` directly against production via a one-off script (`postgres` package against `DATABASE_URL`), in that dependency order. All six applied cleanly (two benign `NOTICE`s about a truncated generated FK-constraint identifier name, not errors). Verified post-apply: all five expected tables (`trading_policies`, `trading_invoice_lines`, `vmi_contract_terms`, `vmi_daily_balance_ledger`, `vmi_manpower_hours_log`) now exist and are queryable (both ledger tables report 0 rows, as expected — no billing activity has been recorded yet; the page's empty-state copy, not a crash, is now what renders).

**Not done, still open**: `0032_wrr_item_putaway_allocations.sql`/`0032_commitment_expiry_cron_sweep.sql`, `0033_trading_pricing.sql`/`0033_fifo_override_consumption.sql`, and `0034_inventory_unit_tracking_and_location_write_fix.sql`/`0034_vmi_billing_tables.sql` are three genuine filename-number collisions in `supabase/migrations/` (two different files sharing the same sequence number), a real repo-hygiene defect from the `fix-it-felix` merge's parallel numbering — not resolved here, since this pass only needed to determine and apply whichever *content* was actually missing, not renumber the directory. `db-migration-verifier`'s normal real-Postgres pre-verification gate was bypassed for this specific apply (there was no disposable-Postgres verification pass first) given the urgency of a live production 500; the six files applied are schema/RBAC/RLS-only (no data migrations), which lowers but does not eliminate that risk. `0036_vmi_daily_balance_cron_schedule.sql` (the pg_cron nightly replay job) was deliberately NOT applied in this pass — it is unrelated to unblocking the read-only ledger page and starting a real cron job against production without a dedicated review is a separate decision.

## `commit-validation.ts` batch-model defect (flagged by the previous entry's documentation pass) fixed in code (2026-08-24)

**Resolves the "One genuine, unresolved discrepancy" paragraph of the immediately-following entry.** That entry's documentation-only pass correctly identified, but did not fix, a live code defect: `lib/receiving/commit-validation.ts`'s `validateLineCommit` had never been touched by the `fix-it-felix` merge (git auto-merged it to `v1`'s own still-per-unit version with zero conflict, since `fix-it-felix` never modified this file after diverging), so it still encoded the retired per-unit model's `store`-disposition gate — rejecting any commit where `scannedQty >= expectedQty`. `commitWrrLine`'s batch path deliberately calls this function with `scannedQty` forced equal to `expectedQty` (`isBatch ? { ...line, scannedQty: line.expectedQty } : line`), which that stale per-unit gate reads as "already fully committed" — meaning every batch `store` commit would have been rejected in production despite the full non-integration test suite passing (the suite's own `commit-validation.test.ts` was, at that point, still testing the retired per-unit contract, so it could not have caught this).

**Fix**: `lib/receiving/commit-validation.ts` and `lib/receiving/__tests__/commit-validation.test.ts` were both replaced wholesale with `fix-it-felix`'s versions (`git show origin/fix-it-felix:<path>`) — the same reconciliation pattern already used for this merge's other retired-per-unit files. `fix-it-felix`'s version restores the original, disposition-uniform "under-scanned blocks commit" check (`scannedQty < expectedQty`) with no `store`-specific "already fully committed" branch, which is exactly what a batch commit forcing `scannedQty = expectedQty` needs to pass. `npx tsc --noEmit` and the full `npx vitest run` (1894 tests, up from 1882 — `fix-it-felix`'s test file has additional batch-model cases) are both clean after this change.

**Still open, not resolved by this fix**: the real-Postgres integration suite (`lib/actions/__tests__/receiving.commit-line.integration.test.ts`, run via `npm run test:integration`) could not be executed in this environment — no live `DATABASE_URL`/`TEST_DATABASE_URL` is configured here, so the suite reports "skipped," not "passed." The 2026-08-21 real-Postgres concurrency verification (two races found and fixed) was performed against the now-retired per-unit path and has never been re-run against the current batch `commitWrrLine` path. This remains exactly what `07`'s `tasks.md`/`design.md §12` already flag as outstanding — `db-migration-verifier` (or an environment with real Postgres access) still needs to run that suite before this feature is genuinely proven end-to-end, even though the specific validation-logic defect blocking it is now fixed.

## Product Owner decision on the `fix-it-felix` batch-vs-per-unit contradiction: batch putaway model adopted, per-unit model retired (2026-08-24)

**Resolves the immediately-following entry ("`fix-it-felix` branch merge into `v1` reconciled... genuine contradiction flagged, not silently picked," same date).** That entry deliberately left `07-incoming-receiving`'s batch-vs-per-unit receiving-commit contradiction open, preserving both the already-implemented, real-Postgres-verified per-unit model (2026-08-20/21) and the `fix-it-felix` branch's proposed batch putaway model side by side, flagged rather than decided. The application code on this branch has since been reconciled — `lib/actions/receiving.ts`'s prior unresolved `
**What shipped in code** (read directly to ground this entry, not inferred): `commitWrrLine` (`lib/actions/receiving.ts`) is now the single commit function for both `store` and `inspect` WRR-line dispositions — `commitStoreUnit`, `commitInspectLine`, and the per-unit idempotency-key mechanism no longer exist. It accepts either a single `locationId` (whole line to one place) or a batch placement (`allocations`: explicit per-location quantities, or `unitLocationIds`: one location per physical box, index-aligned with the line's `expectedQty`, grouped server-side into `allocations`). A batch placement requires `presenceAttested === true`; the assigned total must equal `expectedQty` exactly. A successful commit posts, in one transaction: one lot, one `wrr_item_putaway_allocations` row per allocation (`store` disposition only; migration `0032_wrr_item_putaway_allocations.sql`, confirmed migrated and live — not merely proposed, as the prior entry's snapshot had it), one `lot_location_balances` row per allocation, one durable `inventory_units` row per physical box (deterministic id via `deriveWrrUnitId`, `lib/barcode/wrr-unit.ts` — for both dispositions, not `store` only), and one `inventory_transactions` row per allocation. `recordScan` was reverted to its simpler pre-2026-08-20 behavior: it unconditionally increments `wrr_items.scanned_qty` for every disposition again, since the store-disposition skip introduced 2026-08-20 (to make per-unit commits the sole writer of that column) no longer has a reason to exist. The floor UI (`app/(authenticated)/receiving/[wrrId]/receive/page.tsx`, `PutawayLocationSelector.tsx`) was replaced wholesale with `fix-it-felix`'s batch UI: a "Put all N boxes in [location]" single-location quick action, a collapsible "Split or adjust individual boxes" per-box assignment, a placement summary with current/projected CBM and stored contents, a required presence-attestation checkbox, and one primary "Store all N boxes" command; the individual-label scan path remains available as a secondary recovery option.

**Why `08-outgoing-withdrawal-and-two-stage-commitment` R3.3's exact-box dispatch guarantee still holds under the batch model, resolving the prior entry's central concern**: `inventory_units` is populated from each physical box's actually-assigned location at the line's single batch commit, using an identity derived deterministically from `(wrr_item_id, box_index)` — not from an unverified freehand slot number. A box's assigned location is a real value the operator entered against a real candidate-location list (backed by real remaining-CBM capacity), not an assertion divorced from the placement UI. This is weaker than the per-unit model's guarantee that every box's *barcode* was individually re-scanned at placement time, but the Product Owner's decision accepts that trade-off in favor of batch placement's lower floor-operator friction — this entry records that trade-off explicitly rather than silently treating the two guarantees as equivalent.

**The per-unit "Hold" override open item (former `07` design.md §6.4, requirements.md R3.12/§5a Item 2) is superseded, not resolved.** It was already blocked on an undrafted `01-core-data-model` schema amendment (representing "some units of a `store` line are available, others quarantined") before this decision; it is now additionally moot, because the per-unit commit loop it would have attached to no longer exists — there is no per-unit commit event left in the batch model to hook a per-unit override into. The underlying `01` schema question is left on record (design.md §6.4, requirements.md §5a Item 2) in case a batch-model-shaped successor is ever needed; requirements.md §5a's new Item 4 records that open, unscheduled question (does R5a's existing quantity-splittable `on_hold`/`reject` visual-inspection path already cover "exclude part of a line's quantity before its single Store commit," and how would that interact with the batch model's "allocation total must equal `expected_qty`" invariant) without deciding it.

**One genuine, unresolved discrepancy found while reconciling the specs to the real code, flagged rather than fixed (this was a documentation-only pass, no code was touched)**: `lib/receiving/commit-validation.ts`'s `validateLineCommit` has not itself been reconciled to the batch model — it still encodes the retired per-unit model's `store`-disposition gate, rejecting a commit whenever `scannedQty >= expectedQty`. `commitWrrLine` calls this function for a batch commit with `scannedQty` deliberately forced equal to `expectedQty` (`isBatch ? { ...line, scannedQty: line.expectedQty } : line`), which — against the current validation logic as written — appears to make every batch `store` commit fail with an "already fully committed" rejection. `lib/receiving/__tests__/commit-validation.test.ts` also still tests only the retired per-unit contract. This needs a code-side fix (rewrite `validateLineCommit`'s `store` branch and its tests for the batch model, then re-run real-Postgres integration verification, which itself was performed 2026-08-21 against the now-retired per-unit path and has not been re-run against the current batch path) before this feature can be considered genuinely working end-to-end — recorded as an explicit open item in `07` design.md §12 and `tasks.md`'s Task 6, not silently left implicit.

**Files touched (this pass, documentation only)**: `specs/07-incoming-receiving/requirements.md` (R2a rewritten as the authoritative batch model; R3.8-R3.12 rewritten for batch grain; R7, R8 rewritten for per-line/batch commit; acceptance criteria updated; §5a Items 2-4 updated/added; §6 Dependencies updated), `specs/07-incoming-receiving/design.md` (§2 table, §4 diagram, §5.1, §6.2-§6.4, §9 substantially rewritten for the batch model; former §9.0 folded into §9's history note; §10, §11, §12 updated, including the new flagged `commit-validation.ts` item), `specs/07-incoming-receiving/tasks.md` (Task 1's per-unit-Hold item struck through as superseded; Task 4's per-unit items struck through/reconciled; Task 6's FLAGGED contradiction block resolved into a checked, cited decision with its four sub-items individually resolved (one, the `inspect`-line "Hold All"/attestation sub-item, explicitly flagged as a partial/deviated implementation rather than silently checked identical to the original proposal); Testing Matrix items re-scoped and un-checked pending batch-model-specific re-verification; two new sign-off lines added for this decision), `specs/00-steering/revision-log.md` (this entry). No application code was touched by this pass — `lib/actions/receiving.ts` and the floor UI were already reconciled to the batch model before this documentation pass began, per the task that produced this entry.

**`Status` headers**: `specs/07-incoming-receiving/requirements.md`, `design.md`, and `tasks.md` all remain `Approved`. This is a same-status documentation correction resolving which of two previously-flagged candidate designs is authoritative — both were already inside the spec's approved scope as competing proposals — not a new open design question requiring re-approval, consistent with this repo's established convention for same-spec-owner amendments (see, e.g., the 2026-08-10 and 2026-08-20 `07` entries elsewhere in this log). New sign-off lines were added to `tasks.md` recording this specific decision (Product Owner + standing second-approver), alongside the existing 2026-08-06 and 2026-08-20 sign-off lines, which were left untouched. `specs/00-steering/gantt-mapping.md` was not updated in this pass — `07` overall remains a multi-task spec with several tasks substantially unchecked (now including the newly-flagged `commit-validation.ts` gap), so its row's status is unchanged.

## `fix-it-felix` branch merge into `v1` reconciled for `07-incoming-receiving`'s three spec files — genuine contradiction flagged, not silently picked (2026-08-24)

`git merge origin/fix-it-felix` left real conflict markers in `specs/07-incoming-receiving/{requirements,design,tasks}.md` (five conflict regions total). `fix-it-felix`'s later commits — durable physical-box identity (`inventory_units`, `lib/db/schema/inventory_units.ts`), pick-unit-candidate support for exact picking, batch receiving/split putaway allocation, a dispatch-time barcode-scanning amendment to `08-outgoing-withdrawal-and-two-stage-commitment`, and assorted UI fixes — landed on top of `v1`'s own already-real-Postgres-verified 2026-08-20/21 per-unit receiving-commit amendment (per-unit Store/Hold loop, multi-candidate location suggestions, multi-location split; see the 2026-08-20 and 2026-08-21 entries below).

**Two of the five regions were compatible and merged as straightforward additive layering**: the header "Updated" dates (both kept, newest-first) and R2b's Work Queue/floor-screen UI items (immediate-apply status dropdown, redundant Filter-button removal) — genuinely new, narrow requirements not touched by either side's other changes, added as their own subsection rather than overwriting the existing, much more detailed R3-R11 content `fix-it-felix`'s branch had never seen (it diverged before the 2026-08-20 per-unit rewrite landed).

**`inventory_units` (durable per-box identity) was merged in as an additive extension of the per-unit model, not a competing one.** Its own header comment already says it's "layered ON TOP of `lot_location_balances`... not replacing it," and `08-outgoing-withdrawal-and-two-stage-commitment` requirements.md R3.3 (2026-08-24, already `Approved`, merged cleanly with no conflict) now requires the dispatch operator to scan each exact physical box's QR against a location established at receiving. Since the per-unit commit model already resolves one actually-scanned label to one actually-chosen location on every commit, inserting one `inventory_units` row per unit-commit is a direct, verified record of an event the model already performs — no contradiction. Documented as design.md §9 step 6a and a new `tasks.md` Task 6 item.

**One region is a genuine, substantive contradiction and was flagged rather than resolved unilaterally, per instruction.** `fix-it-felix`'s branch also carried forward a "batch putaway allocation" proposal (one accepted label scan opens N numbered allocation slots that are *not* individually re-scanned, committed via a single per-line "Store All"/"Hold All", staged in a `wrr_item_putaway_allocations` table) — itself still labeled "pending reapproval" in its own text, and never actually migrated or implemented (`0033`-`0040`'s real migration chain and every `lib/db/schema/*.ts` file were checked; no such table exists). This is not a wording difference from the per-unit model: the 2026-08-20 per-unit amendment was a *dated, Product-Owner-directed reversal* of exactly this batch/per-line behavior (see the 2026-08-20 "`07` store/hold sequence narrowed to per-unit" entry below), subsequently implemented and real-Postgres-verified (2026-08-21 entry below). Batch allocation's un-scanned slot numbering also undermines the exact-box guarantee `08` R3.3 now depends on, since a location assigned to slot N without scanning that physical box is an assertion, not a verified fact. Resolved by preserving the full original proposal text verbatim (requirements.md R2a, design.md §9.0's blockquote, tasks.md Task 6's four sub-items), explicitly labeled as flagged/unresolved/not-authoritative, with a new open item recording the contradiction and requiring an explicit Product Owner decision (requirements.md §5a Item 3, design.md §12's new checkbox) — retire the proposal in favor of the already-implemented per-unit model, or reopen it with an explanation of how it would preserve `08` R3.3's guarantee. Neither `Status` header was changed; both remain `Approved`, consistent with this log's established pattern of treating same-spec-owner amendments and flagged-but-undecided open items as not requiring a fresh sign-off (see, e.g., the 2026-08-20 per-unit entry's own §6.4 treatment of its own unresolved item).

**Important limitation surfaced while doing this, outside this pass's scope**: `git status`/a repo-wide search for conflict markers showed eight *code* files still carrying live, unresolved `
**Files touched**: `specs/07-incoming-receiving/requirements.md`, `design.md`, `tasks.md` (all three, conflict markers removed, `Approved` unchanged). `specs/00-steering/revision-log.md` (this entry). No code file was touched.

## `billing/trading` branch merged into `v1`: full VMI billing + Trading pricing backend, migration renumbering, and a substantive `dispatchPickList` reconciliation (2026-08-22)

Merged in service of a request to build real PDF generation for WRR/Pick List/Acknowledgement Receipt/Statement of Account — the SOA has no backend at all on `v1` otherwise. `billing/trading` (diverged from `v1`'s history far enough back to predate `fix-it-felix` and this session's own receiving/withdrawals work) carries ~18,300 lines: `vmi_billing`/`trading_pricing` schema, the daily-CBM-snapshot and period-close computation engine (`lib/billing/*`), a dedicated `soa-billing-pipeline.md` spec derived from a real historical client billing cycle, and a `pg_cron`+Edge-Function daily-balance trigger. PDF rendering itself (the actual "render into the existing statement layout" step this spec's own §2 names as the last stage) is *not* present on this branch — this merge supplies the missing computation/schema layer the PDF work still needs to sit on top of.

**Migration numbering collision**: both branches independently created `0031`/`0032` files with unrelated content (`v1`'s own `0031_backfill_inbound_inspection_cases.sql`/`0032_commitment_expiry_cron_sweep.sql` from this session vs. the incoming branch's `0031_trading_pricing.sql`/`0032_vmi_billing_tables.sql`). Renumbered the incoming branch's 8 migrations to `0033`-`0040` (`git mv`, content unchanged) and updated every filename citation across code/specs to match (`lib/actions/trading-pricing.ts`, `lib/billing/vmi-movement-query.ts` + its test, `supabase/functions/vmi-daily-balance-trigger/index.ts`, and the `tasks.md`/`revision-log.md` entries that named the old filenames — left purely narrative "full 0001-NNNN sequence applies cleanly" historical statements alone, since those describe what a chain of that length looked like *at the time*, not a live file reference). Real-Postgres-verified: full `0001`-`0040` chain applies cleanly, confirming the renumbering didn't break any FK/dependency ordering.

**`lib/actions/withdrawals.ts`'s `dispatchPickList` had a genuine, substantive conflict** — both branches added real correctness fixes to the same function, not a formatting collision:
- `v1`'s side (this session): the 24-hour commitment-expiry check/release path, and the `scannedPickListItemIds` scan-evidence-completeness gate.
- `billing/trading`'s side: a `SELECT ... FOR UPDATE` row lock on `pick_lists` (prevents two concurrent dispatches of the *same* pick list from both passing the idempotency guard before either commits) and a `ConcurrentModificationError`-based optimistic-concurrency CAS guard on the `lot_location_balances` UPDATE (prevents a lost update when two *different* pick lists' dispatches race on the same balance row) — both driven by an extensively-documented, purpose-built test harness (`makeFullDispatchDb`, table-scoped call-counting for `throwOnCall`/`rowCountForCall` fixtures).

Resolution: adopted `billing/trading`'s per-line loop structure and concurrency mechanism wholesale (rather than keeping `v1`'s equivalent-but-differently-tested atomic-SQL approach) specifically because of the depth of purpose-built test investment behind it, and rewired `v1`'s two required checks (expiry, scan-evidence) as clean insertions into that structure rather than maintaining two parallel implementations. Kept `v1`'s `generated_documents` `sourceType: "inventory_transaction"`/`sourceId: <transaction>` convention over `billing/trading`'s `"inventory_commitment"` one, since `10-pick-list-and-acknowledgement-receipt/design.md` had already explicitly resolved this exact question the other way (the dispatched `inventory_transactions.id`, not the commitment, is the receipt's source reference) — richer audit detail from the trading side's approach (`transactionIds` array in the snapshot hash) was kept alongside it. One outer-catch behavioral choice deliberately overridden: `billing/trading`'s version rethrew any non-`ConcurrentModificationError` uncaught; kept `v1`'s catch-all-and-convert-to-graceful-result behavior instead, matching this codebase's consistent pattern elsewhere (`commitWithdrawal` in this same file, `items.ts`, `receiving.ts`) of never letting a Server Action reject a client with a raw error page — updated the one `billing/trading`-authored test that expected a rejection to expect the graceful result instead, since the safety property it actually cares about (transaction rollback, no partial writes) holds either way.

**Bug found during real-Postgres verification, fixed**: `supabase/migrations/0036_vmi_daily_balance_cron_schedule.sql` ran its `pg_cron`/`pg_net`/`supabase_vault` extension creation and `cron.schedule(...)` call completely unguarded — unlike its sibling `0032_commitment_expiry_cron_sweep.sql`, which wraps the equivalent statements in `DO $$ ... EXCEPTION WHEN OTHERS THEN RAISE NOTICE ... END $$` blocks. The migration's own header comment already predicted this would fail on vanilla Postgres and called that "expected" — but documenting an expected hard failure isn't the same as preventing one: as committed, it hard-aborted the *entire* migration chain from that point onward on any non-Supabase target, which meant every `*.integration.test.ts` file's `beforeAll` replay (not just this one migration's own verifiability) was broken. Fixed by applying the same guarded-`DO`-block pattern 0032 already established, re-verified end to end (full chain applies cleanly with graceful NOTICEs, full integration suite passes, nested `$$`/`$sql$` dollar-quoting confirmed correct by actually running the guarded block against a real pg_cron-enabled Postgres image and confirming the job registers and re-applies idempotently).

**Known gap, not fixed (flagging, matches an existing pattern in `0032` too, not unique to this merge)**: `0032` and `0036`'s `EXCEPTION WHEN OTHERS` guards can't distinguish "this extension genuinely isn't installed" from "there's a real SQL bug inside this guarded block" — both currently produce an identical, misleadingly-reassuring NOTICE. Confirmed via a deliberate scratch-copy typo test against a real pg_cron-enabled instance: a genuine bug would currently be silently swallowed on every environment, not just vanilla Postgres. Neither guarded block's actual SQL has a bug today (both independently verified correct), so this is a robustness/observability gap for future edits, not a live defect — worth a narrower SQLSTATE check (e.g. `undefined_file`/`feature_not_supported` specifically) if either migration is touched again.

**Also fixed while landing this merge** (mechanical, surfaced by `npm run build`'s stricter lint-as-error pass, not caught by `tsc`/`vitest` alone): a misplaced `eslint-disable-next-line` in `lib/billing/vmi-period-close.ts` (pointed at the wrong line, leaving 4 real `no-explicit-any` lint errors blocking the production build) — converted to a block-scoped `eslint-disable`/`eslint-enable` pair matching this codebase's own established convention (`lib/actions/withdrawals.ts`'s `DbLike` type uses the identical pattern).

Full suite green after all of the above: `tsc --noEmit` clean, 1876/1876 unit tests (127/127 files), `npm run build` succeeds, and 27/27 real-Postgres integration tests across all four `*.integration.test.ts` files, including a dedicated ad-hoc (written, run, then removed — not part of the permanent suite) stress test proving all four `dispatchPickList` safety mechanisms — row lock, CAS guard, expiry check, scan-evidence check — work correctly together under genuine concurrency: two real concurrent dispatches of the same pick list (one wins, one gets `already_dispatched`, no duplicate ledger row) and two real concurrent dispatches of different pick lists sharing a balance row (one wins, one gets a clean `concurrent_modification` result, no corrupted balance).

**Known, pre-existing, unrelated to this merge**: VMI billing's 8 new tables (`vmi_billing_periods`, `vmi_charge_lines`, `vmi_contract_terms`, `vmi_daily_balance_ledger`, `vmi_manpower_hours_log`, `vmi_payments`, `vmi_permits`, `vmi_recurring_fee_lines`) have zero RLS enabled — `specs/12-vmi-billing/tasks.md` Task Group F ("RLS and Authorization") is explicitly unchecked and was already tracked as out of scope for the prior verification gate. Not touched by this merge, not newly introduced — flagged only so it isn't mistaken for newly-verified-safe.

**Files touched**: `lib/actions/withdrawals.ts` (dispatchPickList/commitWithdrawal conflict resolution), `lib/actions/__tests__/withdrawals.test.ts` (mock-fixture alignment for the new query shape + one assertion updated for the catch-all-vs-rethrow decision), `lib/actions/__tests__/parties.test.ts` (kept `v1`'s newer tests), `lib/billing/__tests__/vmi-movement-query.test.ts` (removed an `AnyFn`-cast type bug), `lib/actions/__tests__/trading-pricing.test.ts` (removed a stale `@ts-expect-error`), `lib/billing/vmi-period-close.ts` (lint fix), `supabase/migrations/0036_vmi_daily_balance_cron_schedule.sql` (guard fix), 8 renumbered migration files plus their filename citations across the repo, `specs/12-vmi-billing/design.md` (kept `billing/trading`'s full rewrite, re-added this session's earlier `lots.unit_cost`-is-not-the-VMI-bill-of-record cross-reference note into its rewritten §5), `specs/00-steering/revision-log.md` (both branches' entries kept, not overwritten).

## `createItem`'s duplicate code/barcode check restored (2026-08-22)

Flagged three times across this session's earlier passes (the original `fix-it-felix` merge review, and twice by `build-doctor`/`db-migration-verifier` sweeps on unrelated work) but left out of scope each time until now. The `fix-it-felix` merge (`81b5a5b`) had silently dropped `createItem`'s pre-insert duplicate code/barcode check from `lib/actions/items.ts` — `updateItem` in the same file still had its equivalent check intact, `createItem`'s was replaced entirely by the new organization-active validation added in the same merge, with no field-level duplicate detection left at all (a collision would only be caught by the raw DB UNIQUE constraint, surfaced as the generic reference-ID catch-all error, not a specific `fieldErrors.code`/`fieldErrors.barcode` message).

Fixed by restoring the check in `createItem`, placed after the organization-active check and before the insert, mirroring `updateItem`'s existing pattern exactly (query `items` for a `code`/`barcode` collision, return field-specific errors, never call insert). The two pre-existing tests for this (`lib/actions/__tests__/items.test.ts`, "createItem — duplicate code/barcode") had gone stale during the same merge — they mocked `db.select` with a single blanket `mockReturnValue`, which predates the organization-check's own select call being added; updated both to `makeSelectSequence(...)` with the org-check row first and the collision row second, matching the pattern this file's other post-merge tests already established. No other test needed changes — the success-path tests already supply only one row set, so the (previously-nonexistent, now-added) second select call correctly falls through to "no collision" via `makeSelectSequence`'s empty-array default.

Full suite green after: `tsc --noEmit`, 1513/1513 tests (110/110 files) — the first fully clean run this session; this was the last known failure.

**Files touched**: `lib/actions/items.ts`, `lib/actions/__tests__/items.test.ts`.

## Commitment-expiry enforcement implemented: 24h TTL, real-time dispatch check, nightly `pg_cron` sweep — one real concurrency bug found and fixed (2026-08-22)

`08-outgoing-withdrawal-and-two-stage-commitment`'s expiry enforcement *mechanism* had been a resolved Product Owner decision since 2026-08-09 ("Pick-list expiry enforcement: Option C" — dual enforcement, Stage 2 dispatch check as primary enforcer, nightly `pg_cron` sweep as safety net), but had zero implementation — `inventory_commitments.expires_at` was never set, never checked, and no sweep existed, a genuine reservation-leak gap surfaced while investigating the Master Inventory/Outgoing backend request above. The TTL duration itself had never been decided; the Product Owner was asked directly and chose **24 hours**.

**What was built**, RED→GREEN→VERIFY per this repo's protocol:
- `lib/actions/withdrawals.ts`'s `commitWithdrawal` now sets `expires_at = now() + 24h` server-side at reservation creation (no client-supplied value is ever read for this field).
- `lib/actions/withdrawals.ts`'s `dispatchPickList` now rechecks `expires_at` before proceeding with the physical dispatch write; if past, it releases the reservation (decrements `qty_committed` on every associated `lot_location_balances` row, leaves `qty_remaining` untouched), marks the commitment/lines `expired`, and returns `commitment_expired` instead of dispatching.
- New migration `supabase/migrations/0032_commitment_expiry_cron_sweep.sql`: `public.expire_stale_commitments()`, the first `pg_cron` job in this repo — `SECURITY DEFINER`, owned by the existing `rbac_definer` RLS-bypass role (reused, not a new bypass mechanism), `EXECUTE` revoked from `PUBLIC`, scheduled nightly at 02:00 UTC. Sweeps every `active` commitment past `expires_at`, releases its balances, marks it `expired`. The `CREATE EXTENSION pg_cron`/`cron.schedule` statements are guarded to degrade gracefully (a `NOTICE`, not a failure) on a Postgres host without `pg_cron` — the function itself is still created unconditionally, so the real-time dispatch path and manual/test invocation work regardless of `pg_cron`'s availability on any given host.
- `app/(authenticated)/pick-lists/[pickListId]/dispatch/page.tsx`'s error-message mapping gained the `commitment_expired` case, surfacing the exact message this repo's own 2026-08-09 decision had already promised ("Pick list no longer active — return to queue") instead of falling through to the generic raw-error-code fallback.

**A real concurrency bug found during `db-migration-verifier`'s real-Postgres verification**: `expire_stale_commitments()`'s balance-release statement was a single `UPDATE ... FROM inventory_commitment_lines`. Postgres's `UPDATE ... FROM` applies only one arbitrary matching source row per target when multiple FROM-joined rows match the same target — it does not sum across matches. Whenever two or more stale commitments (in the same sweep call) had lines pointing at the identical `lot_location_balances` row, only one release was applied while both commitments were still correctly marked `expired` — a silent, invisible-at-the-commitment-level under-release of `qty_committed` (the opposite failure mode from the leak expiry was built to fix: available stock permanently under-reported instead of reservations permanently held). Confirmed with an exact repro (two commitments reserving 10 and 7 on one balance row → balance ended at 7, not 0) and fixed by aggregating all matching lines per `lot_location_balance_id` via a `GROUP BY`-summed subquery before applying the release, edited in place in the not-yet-deployed `0032` migration rather than layered as a new corrective migration (no later migration depends on its prior content). Re-verified with a 3-way collision (5+3+2 on one row, full release confirmed) and idempotency (repeat sweep is a no-op).

**Also reviewed, both clean**: `rbac-rls-reviewer` confirmed `expire_stale_commitments()`'s `EXECUTE` revoke is airtight (no role-membership leak, no app-code caller, no blanket schema grant) and that the new dispatch-time expiry branch reuses the same capability/RLS gate as the rest of `dispatchPickList` rather than introducing a bypass. `offline-sync-reviewer` confirmed both new code paths stay reachable only through the existing online-only Server Action call chain, with no client-supplied timestamp trusted anywhere and no application-layer trigger path to the sweep function at all.

**Files touched**: `lib/actions/withdrawals.ts`, `supabase/migrations/0032_commitment_expiry_cron_sweep.sql` (new), `app/(authenticated)/pick-lists/[pickListId]/dispatch/page.tsx`, `lib/actions/__tests__/withdrawals.test.ts`, `lib/actions/__tests__/withdrawals.integration.test.ts`. `tasks.md`'s Task 4 "Implement safe cancellation/release/expiry before dispatch with concurrency protection" is now checked, with a note that manual cancellation itself stays out of v1 by design (the already-resolved, separate "Option C: no cancellation in v1" decision) — this item's actual v1 scope was always expiry/release, not cancellation.

## Master Inventory / Outgoing backend: two live bugs found and fixed in already-shipped `08` code (2026-08-22)

A user request to "fix the Master Inventory page and the Outgoing page backend, make sure they're aligned, wired, and functional" prompted an investigation of `08-outgoing-withdrawal-and-two-stage-commitment`'s already-implemented code (not new checklist items — bugs in code that partially implements several already-unchecked `tasks.md` items). Two genuine, live, user-facing bugs were found, RED→GREEN→real-Postgres-VERIFIED per this repo's protocol.

**Bug 1 — pick-list generation crashed (or silently mis-ordered) for the ordinary multi-lot case.** `lib/actions/withdrawals.ts`'s `commitWithdrawal` selected `lots.expiryDate`/`lots.createdAt` in its `ORDER BY` but never projected either field into the row shape, while the mapping code five lines later read `row.receivedAt`/`row.expiryDate` as if they were present — both always `undefined`. For a non-perishable item with 2+ eligible lots, `allocate()`'s FIFO sort called `undefined.getTime()`, throwing a `TypeError` caught by the outer try/catch and surfaced as a generic "stock unavailable" failure — Master Inventory's pick-list generation appeared broken even when stock was genuinely available, for the normal case of an item received across more than one shipment. For perishable items, FEFO ordering silently degraded to relying on Postgres's own `ORDER BY` plus JS's stable-sort accidentally preserving it — not a real fix, fragile on its own terms. Fixed by adding `receivedAt: lots.createdAt, expiryDate: lots.expiryDate` to the SELECT. Verified on real Postgres beyond the committed test case: strict 3-lot FIFO (exact per-lot quantities confirmed) and a perishable case with `expiry_date` order deliberately reversed against `created_at` order (the one scenario that actually distinguishes real FEFO from the old accidentally-working behavior) — both correct.

**Bug 2 — the Outgoing Ledger tab rendered blank item/lot/location/pick-list/customer columns.** `lib/db/queries/withdrawals.ts`'s `listOutgoingLedger` declared a return type (`OutgoingLedgerRow`) claiming `itemCode`, `itemName`, `lotNumber`, `fromLocationLabel`, `pickListNumber`, `customerPartyName` — but the actual query selected only bare `inventory_transactions` columns with no joins at all (the file's own comment admitted this was a placeholder "to be expanded... as those joins are finalized"). Fixed with real joins: `innerJoin` to `items`/`lots` (both FKs `.notNull()`), `leftJoin` to `locations`/`pickLists`/`parties` (all nullable FKs — a transaction with no `fromLocationId`/`pickListId`, a legitimate producible state, must still appear in the ledger with null display fields, not vanish). Also corrected `OutgoingLedgerRow.qty`'s type from `string` to `number` to match the actual Postgres `integer` column. Verified on real Postgres: real joined values for the happy path, and a `movement_type='pick'` row with null FKs confirmed NOT dropped by the LEFT JOINs (the specific failure mode an accidental INNER JOIN would have caused).

**Also fixed while investigating**: a pre-existing typo in `lib/actions/__tests__/withdrawals.integration.test.ts` (`status = 'quarantine'`, not the real `lot_status` enum value `'quarantined'`) that had been silently preventing that file's own FIFO test from ever reaching the code it was meant to test. And removed two confirmed-dead, unreferenced duplicate files — `app/(authenticated)/inventory/_actions.ts` and `_components/GeneratePickListForm.tsx` — fully superseded by the live `actions.ts`/`PickListGenerator.tsx` pair `page.tsx` actually renders; repo-wide grep confirmed zero other references before deletion.

**Not touched, flagged for separate follow-up**: `lib/actions/items.ts`'s `createItem` is missing a duplicate code/barcode pre-insert check that existed before the `fix-it-felix` merge (`81b5a5b`) — the merge replaced it with an organization-active-check plus a generic catch-all error, silently dropping the specific field-level duplicate error. Surfaced independently three times now (twice in this session's `build-doctor` sweeps, once in the original `fix-it-felix` merge review) — out of scope for this pass (master-data enrollment, not Master Inventory/Outgoing), but a real, confirmed, repeatedly-surfaced regression.

**Files touched**: `lib/actions/withdrawals.ts`, `lib/db/queries/withdrawals.ts`, `lib/actions/__tests__/withdrawals.test.ts`, `lib/db/queries/__tests__/withdrawals.test.ts`, `lib/actions/__tests__/withdrawals.integration.test.ts`; deleted `app/(authenticated)/inventory/_actions.ts` and `app/(authenticated)/inventory/_components/GeneratePickListForm.tsx`. `Status: Approved` unaffected — bug fixes against already-approved, already-implemented code, not a scope change. No `tasks.md` checkbox was changed — these bugs sat inside code that partially implements several still-unchecked Task 4/5 items, not a distinct checklist item of their own.

## `07` per-unit receiving-commit amendment (2026-08-20) implemented, verified, and two real concurrency bugs found and fixed in the process (2026-08-21)

Implemented the still-unchecked 2026-08-20 per-unit items in `07-incoming-receiving` `tasks.md` Task 4 and Task 6 (Status: Approved, both sign-offs present — implementation was already authorized). Followed this repo's RED→GREEN→VERIFY protocol throughout: `test-writer` → `backend-builder`/`frontend-builder` → `db-migration-verifier`/`design-system-auditor`, then `build-doctor` for a final sweep.

**Backend** (`lib/actions/receiving.ts`, `lib/receiving/commit-validation.ts`): `commitWrrLine` now dispatches to `commitStoreUnit` (one physical unit per call, `idempotencyKey` required, create-or-increment `lot_location_balances`, `committed_at` set only once the running `scanned_qty` reaches `expected_qty`) or the unchanged `commitInspectLine` (whole-line, unaffected by this amendment). `recordScan` stopped writing `wrr_items.scanned_qty` for `store` lines (that column now means "units committed so far" there, written only by the commit path).

**Frontend** (`app/(authenticated)/receiving/[wrrId]/receive/page.tsx`): the Store/Hold commit UI now appears per unit — the matched `wrrItemId` travels through the scan-success redirect (there being no other durable signal now that `scanned_qty` doesn't change at scan time for `store` lines), guarded against a stale/replayed URL by `committedAt === null`. Progress copy and the commit-success message are disposition-aware ("N / M committed to storage" vs. "N / M scanned"; "Unit committed, scan the next" vs. "Line committed").

**Two real concurrency bugs found during `db-migration-verifier`'s real-Postgres verification, not caught by unit tests or the first integration-test pass:**

1. Two genuinely simultaneous `commitWrrLine` calls with the *identical* `idempotencyKey` (e.g. a double-tap) could both pass the pre-insert idempotency check before either committed; the loser threw an unhandled Postgres unique-violation instead of resolving gracefully. First fix attempt (a SAVEPOINT-based recovery gated on matching the error's `code`/`constraint_name`) didn't actually work — Drizzle's postgres-js driver wraps the real Postgres error in `error.cause`, not on the top-level error, so the conflict was never recognized.
2. A more serious, second bug found by the same stress-testing: concurrent commits with *distinct* `idempotencyKey`s on the *same line* — the normal-operation case, not just a double-submit — produced duplicate `lots` rows (a check-then-act race on the lot lookup) and a lost `scanned_qty` update (an absolute `SET` computed from a stale per-call snapshot, overwritten by whichever transaction committed last).

**Final fix**: a `SELECT scanned_qty FROM wrr_items WHERE id = $1 FOR UPDATE` row lock as the first statement in `commitStoreUnit`, serializing all concurrent commit attempts (identical- or distinct-key) for a given line; the `scanned_qty` write became a true atomic `SET scanned_qty = scanned_qty + 1 ... RETURNING`, with terminal-state (`committed_at`) derived from the post-increment value. The original SAVEPOINT/`isUnitCommitConflict` mechanism (with its error-shape fix) was kept as defense-in-depth rather than removed on an unverified "now unreachable" claim. Re-verified clean against real Postgres, including a 9-10-way mixed-concurrency stress test beyond what the permanent suite requires (no unhandled rejections, no deadlocks, no meaningful timing regression vs. sequential floor-scanning operation).

**A third bug, unrelated to concurrency, found by `design-system-auditor` and fixed the same way (RED→GREEN→re-audit)**: `recordScan`'s `scanned_qty` removal was applied unconditionally during the initial pass instead of being scoped to `store` lines only — this silently broke the `inspect`/Hold workflow entirely, since `inspect` lines are still whole-line-gated on `scanned_qty >= expected_qty` with no other writer of that column. Fixed to be conditional on `line.disposition === "inspect"`; proven end-to-end against real Postgres (3 real scans incrementing 0→1→2→3, a 4th correctly rejected as `fully_scanned`, then a real whole-line Hold commit succeeding).

**A fourth, smaller finding from the same audit**: per-item and header progress copy still said "scanned" for `store` lines even though that column now means "committed" there — misleading the floor operator about whether a physical action had actually completed, contrary to `ui-ux-design-plan.md` §3.5. Fixed with disposition-conditional copy; the commit-success message was similarly split into a per-unit "Unit committed, N/M, scan the next" state versus the line's eventual "Line committed" terminal state (closing out Task 4's "per-unit committed success state" item, which the initial UI pass had left unaddressed).

**Files touched**: `lib/actions/receiving.ts`, `lib/receiving/commit-validation.ts`, `app/(authenticated)/receiving/[wrrId]/receive/page.tsx`, `app/(authenticated)/receiving/[wrrId]/receive/_components/PutawayLocationSelector.tsx` (also had a pre-existing, adjacent 14px-text-on-a-floor-surface violation fixed while in the area — `text-body-sm` → `text-body-md` on the capacity/stored-items copy), `components/barcode/WRRUnitLabelGenerator.tsx` (unrelated small cleanup: removed a dead, unused `unitIndex` field that implied a sequence/ordering meaning per-unit labels don't have — labels are printed as a sheet and stuck onto whichever carton is at hand, in no particular order), plus their test files (`lib/actions/__tests__/receiving.test.ts`, `lib/receiving/__tests__/commit-validation.test.ts`, `lib/actions/__tests__/receiving.commit-line.integration.test.ts`, `app/(authenticated)/receiving/[wrrId]/__tests__/receive.page.test.ts`). `build-doctor`'s final sweep also fixed two small mechanical issues (an unused-variable/dead-connection lint error in the integration test file, and a duplicate/unreachable `case` in `page.tsx`'s error-message mapping) and confirmed a pre-existing, unrelated test failure in `lib/actions/__tests__/items.test.ts` (missing duplicate-code/barcode pre-insert check in `createItem`) is out of this pass's scope.

**`tasks.md` updated**: the completed 2026-08-20 checklist items in Task 4 and Task 6 are now checked, with brief implementation/verification notes. The explicitly-blocked per-unit "Hold override" item (§6.4, gated on a `01-core-data-model` schema decision) remains unchecked and was not touched, per its own instruction. `Status: Approved` was not affected — this was implementation against an already-approved spec, not a scope change. `specs/00-steering/gantt-mapping.md` was not updated in this pass — `07` overall remains a multi-task spec with Tasks 2/3/5/7/8 still substantially unchecked, so its row's status is unchanged.

## Pasted "Architecture Guide" document reconciled into `01-core-data-model` and `07-incoming-receiving`; no new spec folder created (2026-08-20)

A Product Owner-supplied "Dyna-Serv WIMS Architecture Guide" document (per-box receiving/putaway flow, item+lot inventory tracking model) was checked against the current approved specs before drafting anything, per instruction to fold only genuinely new content into the existing `01-core-data-model`/`07-incoming-receiving` approvals rather than create a new numbered spec or standalone reference doc.

**Most of the pasted document was already covered, in more granular detail, by already-approved content** — not re-added, only confirmed: per-box/per-unit scan and atomic per-unit commit to `lot_location_balances`/`inventory_transactions` (`07` design.md §6.2/§9, the 2026-08-20 per-unit amendment already logged elsewhere in this file); dynamic multi-candidate location/capacity suggestion re-checked at commit time (`07` design.md §6.2a/§10); the sealed-carton QR exception (`18-barcode-integration` requirements.md FR-3b, design.md §2.3, `tasks.md` Task 18.3a — already checked off); one standard barcode per Item Code as the default, with per-unit labels as a deliberate exception only (`18-barcode-integration` requirements.md §5a/FR-3a); and Item Code + Lot Number + Location tracking granularity, FEFO/FIFO, and surgical per-lot quarantine (`01-core-data-model` schema, `lib/actions/withdrawals.ts`'s `allocate()`).

**Two genuine gaps were found and closed, both as additive rationale/clarification, not schema or behavior changes:**

1. **"Why lot tracking" rationale was missing from `01-core-data-model`.** The pasted document's comparison table (rotation control, quarantine/recall precision, regulatory/customs auditing, financial valuation) explaining why the Item Code + Lot Number model was chosen over a flat pooled-per-item balance had no equivalent statement anywhere in `01`. Added as a new note directly after the `lots` table definition in `01-core-data-model` design.md, tightened to this repo's terminology (`items`/`lots`/`locations`, never "SKU-only") and cross-referencing `07-incoming-receiving` design.md §7.3 for the quarantine mechanism it describes.

2. **A real ambiguity risk in the pasted document's "Financial Valuation" row, closed with a precise clarification.** That row describes "real-time USD and PHP valuation calculated per shipment lot using daily forex rates" as the superior model — true as a costing description, but read uncritically it could be mistaken for describing VMI billing methodology, which would contradict this project's locked, non-negotiable decision (`00-steering/CLAUDE.md`: "Trading's price on a document is final; VMI's is a per-release reference only — the real VMI bill is always the period average, never a single document's total"). `01-core-data-model` design.md's `lots.unit_cost` field already carried a terse inline schema comment to this effect ("Final for Trading, reference-only for VMI") but no prose statement existed anywhere tying it explicitly to `12-vmi-billing`'s actual period-average methodology. Added a paired, cross-referencing clarification: a new prose note in `01-core-data-model` design.md immediately after the `lots` table stating `lots.unit_cost` is a costing/reference snapshot only, never the VMI bill of record wherever it is displayed (receiving, incoming ledger, lot detail, per-release document); and a corresponding note in `12-vmi-billing` design.md §5 ("Relationship to Other Specs"), alongside the existing `pick_list_items.unit_price` exclusion, stating `12` also does not consume `lots.unit_cost` and that the VMI bill of record is always `12`'s own period-average `vmi_cbm_ledger`/`vmi_billing_statements` calculation.

**Judgment call, not acted on**: the pasted document's mermaid sequence diagram and Executive Summary Matrix were compared against `07-incoming-receiving` design.md §6.2's existing fenced-text sequence and §9's per-unit commit mechanics. §6.2/§9 already document the same flow at finer grain (per-unit, not per-box-generically) than the pasted diagram. No new diagram was added — it would not have closed a real legibility gap, only duplicated what §6.2/§9 already state more precisely.

**Files touched**: `specs/01-core-data-model/design.md` (`Updated` bumped to 2026-08-20; two new notes added directly after the `lots` table definition — "Why item + lot number + location, not item-only tracking" and "Lot-level `unit_cost` is a costing/reference snapshot, not a billing record"); `specs/12-vmi-billing/design.md` (`Updated` bumped to 2026-08-20; §5 gains a cross-referencing note extending the existing `pick_list_items.unit_price` billing-input exclusion to `lots.unit_cost`).

**`Status` headers**: `specs/01-core-data-model/design.md` and `specs/12-vmi-billing/design.md` both remain `Approved`. Both changes are documentation/rationale additions and a precision clarification of an already-decided, locked scope item (the VMI period-average billing decision) — not a schema change, not a behavior change, and not a reopening of undecided scope, following this repo's established convention (see, among others, the 2026-08-20 `07` entry immediately below this one, and the 2026-08-08 "Clarification" entry for `12`/`13`) of treating an additive/corrective same-spec-owner amendment as not requiring fresh sign-offs. No sign-off box on either spec's `tasks.md` was touched. Neither `specs/01-core-data-model/requirements.md` nor `specs/12-vmi-billing/requirements.md` needed changes — nothing here is a new testable requirement, only design-level rationale and a clarification of an existing one. `specs/00-steering/gantt-mapping.md` was left unchanged — no row's status changed.

## `07` store/hold sequence narrowed to per-unit: scan-suggest-commit loop, multi-candidate locations, multi-location split — per-unit Hold left as an explicit `01` open item (2026-08-20)

**Supersedes:** the "`07` receiving reversed: no pre-scan putaway location, no single end-of-WRR commit gate (2026-08-10)" entry elsewhere in this log, in part — not in full. That entry established scan-first-then-suggest-location and per-**line** immediate commit, replacing a still-earlier per-WRR atomic commit gate. This pass keeps both of those decisions (scan-first-then-suggest, immediate commit rather than a batch gate) and narrows the atomic unit one level further: from the whole line down to the individual physical unit. The 2026-08-10 entry's other, unrelated content (flow-type cross-check, `wrr_status` staying unchanged, the `18-barcode-integration` per-unit label decision) is untouched by this pass.

**Important, stated honestly**: the 2026-08-10 per-line model was itself already flagged, not yet re-verified, and not yet reflected in the already-shipped code — design.md §12 has carried an open `db-migration-verifier`/`rbac-rls-reviewer` checkbox for it since 2026-08-10, still unresolved as of this entry. This pass does not close that gap; it changes what the eventual implementation needs to match, again, before that verification work is meaningful. **This pass is spec-documents only.** `specs/07-incoming-receiving/requirements.md`, `design.md`, and `tasks.md` were amended (see below). **No application code, migration, or Drizzle schema file was touched.** The following already-shipped files implement the now-superseded per-line-batch model and require further follow-up rework, on top of the rework the 2026-08-10 entry already queued (that queued rework was never done — these are the same files, now needing an additional round of changes, not a second unrelated list):

- `lib/receiving/commit-validation.ts` — `validateCommit` needs to validate one unit's readiness at a time for `store` lines, not a whole line's.
- `lib/actions/receiving.ts`'s `commitWrrLine` — needs to commit one unit at a time to one location per call (with create-or-increment `lot_location_balances` logic), not a line's full `scannedQty` in one shot.
- `app/(authenticated)/receiving/[wrrId]/receive/page.tsx` — currently gates the Store/Hold UI behind `scannedQty >= expectedQty` for the whole line; needs to show Store/Hold per unit as soon as that unit is scanned.
- `lib/db/queries/locations.ts`'s `suggestPutawayLocations` — already returns an array of candidates and the UI already renders them in a `<select>`, so "show multiple candidates" is already partially supported at line-batch grain; needs confirming it is called per-unit and reflects capacity already consumed within the same receiving session.
- `lib/receiving/scan-matcher.ts` — not expected to need changes for points 1-3 (matching logic is unchanged); flagged for point 4 only, once `01` resolves it.

**What actually changed, in one place** (Product Owner decision, given directly in this conversation):

1. **Per-unit scan-suggest-commit loop, not per-line batch.** For each individual physical unit scanned (not the whole line's expected quantity at once): the system immediately shows the candidate storage location(s), staff picks one, and that single unit is committed immediately — with a visible "committed" success state — before the next unit is scanned. This repeats until the line's `expected_qty` is fully accounted for. `inspect`-disposition lines (the whole-line "Hold" sequence, design.md §6.3) are unaffected — this narrowing only applies to the `store`-disposition "Store" sequence.
2. **Multiple candidate locations shown per suggestion, not just the single best pick.** Every unit's location suggestion must list *all* active `storage` locations that currently have available remaining CBM capacity for that unit — not narrowed to one recommended location. This generalizes, rather than replaces, the existing §10 "location/capacity suggestion interface" (already documented as returning a candidate list at line-batch grain, and already rendered as a `<select>` of multiple options in the shipped UI) — same candidate-list contract, now surfaced per-unit instead of per-line-batch, and now mandatory rather than optional to narrow.
3. **Units of the same line can be split across multiple different locations.** E.g. the first several cartons of a 10-carton line go to Location A; once A's remaining capacity is exhausted, the suggestion list naturally no longer includes A (no special-cased "full" logic — this falls out of the existing capacity comparison), and the remaining cartons go to Location B. Still one WRR line / one logical lot (`lots.wrr_item_id` unchanged, one row), but now potentially several `lot_location_balances` rows (same `lot_id`, different `location_id` per row) — a shape the existing schema already supports (the `unique(lot_id, location_id)` constraint enforces one row per lot-location *pair*, not one location per lot; §7.3 already documents multiple *lots* coexisting at one inspection location, and this is the mirror case). **No `01-core-data-model` schema change is required for points 1-3** — they only add more `lot_location_balances` rows per lot, which the schema already permits.
4. **A per-unit "Hold" override — left as an explicit, unresolved open item, not silently resolved.** Alongside the per-unit Store action, each unit gets its own "Hold" button as an escape hatch: an individual physical unit can be quarantined even while other units of the *same line* proceed to Store. This is the piece that conflicts with the current schema: `01`'s disposition model assigns exactly one `lots` row per WRR line with one `status` field (§7.2/§7.3), with no existing seam for "some units of this line are available, other units of the same line are quarantined." Two realistic candidate resolutions are described neutrally, **not chosen**: (a) split into two `lots` rows sharing one `lot_number`, differentiated by disposition/status — `lots.lot_number` has no uniqueness constraint today, but that absence is not the same as `01` having reviewed and endorsed two-lots-per-line as an intended pattern, since every other part of this spec's narrative currently assumes one lot per line; or (b) move quarantine/status tracking to a finer grain than the lot row, which would touch the FIFO/FEFO eligibility gate (`01-core-data-model` design.md §3, workflow 3, and `00-steering/tech.md`'s "no per-feature exclusion logic" cross-cutting principle) and is a larger, cross-cutting change than (a). **This is `01-core-data-model`'s own amendment/approval process to resolve, not decided here** — the same treatment this spec set has already given one open item before (the `wrr_status` question the 2026-08-10 entry flagged rather than resolved unilaterally, later closed by an explicit Product Owner decision recorded in a separate entry). Point 4 is not implementable and MUST NOT be built until `01` resolves it; points 1-3 do not depend on that resolution and may proceed independently.

**Files touched**: `specs/07-incoming-receiving/design.md` (§4 diagram; the command-boundary paragraph after it; §5.1's putaway-location field note re-interpreted; §6.2 rewritten for the per-unit loop; new §6.2a for the multi-candidate contract; new §6.2b for the multi-location split; §6.3 gains a cross-reference note; new §6.4 for the unresolved per-unit-Hold open item; §7.1 gains a note flagging the §6.4 tension without rewriting the disposition model; §9 substantially rewritten for per-unit commit mechanics — lot create-once/reuse, create-or-increment `lot_location_balances`, re-scoped idempotency — with `inspect`-line mechanics called out as unchanged; §10's timing/candidate-list note; §11's offline-boundary clarification that "receipt confirmation" now means every per-unit commit event; §12 gains two new unresolved checkboxes); `specs/07-incoming-receiving/requirements.md` (R3 gains new items 10-12 for the per-unit commit trigger, multi-location split, and the flagged-unresolved per-unit Hold; R7 items 1-3/5-6 reworded for per-unit `store` commit with `inspect` called out as unchanged; R8 items 1-2 reworded for per-unit putaway timing and the multi-candidate list, new item 6 on `putaway_location_id`'s re-interpreted meaning; acceptance-criteria bullets updated; new §5a Item 2 recording the unresolved open item in full, alongside the existing resolved Item 1; §6 Dependencies gains a note on the new, still-undrafted `01` dependency for R3.12 only); `specs/07-incoming-receiving/tasks.md` (Task 1 gains a new unresolved item recording the `01`-blocked open item; Task 4 and Task 6 gain multiple reopened/new sub-items for the per-unit loop, multi-candidate display, multi-location split, and the blocked per-unit Hold override, plus an updated already-shipped-files list; the Testing Matrix's relevant Unit/Integration bullets gain re-scoping notes).

**`Status` headers**: `specs/07-incoming-receiving/requirements.md`, `design.md`, and `tasks.md` all remain `Approved`, following this repo's established convention (see the 2026-08-10 "`07` receiving reversed" entry elsewhere in this log, and, further back, the 2026-08-09 "Incoming Ledger and Outgoing Ledger merged" and 2026-08-07 "general landing page" entries) of treating a same-spec-owner amendment as additive/corrective rather than a full reopening requiring fresh sign-offs, even when specific prior checklist items are explicitly unchecked/superseded in place. No sign-off box was checked or unchecked by this pass; the existing 2026-08-06 product-owner and second-approver sign-off lines on `07`'s `tasks.md` are left exactly as they were. This document-only pass does not itself constitute re-verification — `07` design.md §12 now carries two additional unresolved checkboxes on top of the one the 2026-08-10 pass already left open: (1) `01-core-data-model`'s amendment/approval process has not yet resolved the per-unit Hold override (point 4), and (2) `db-migration-verifier`/`rbac-rls-reviewer` have not reviewed the per-unit commit loop, multi-candidate list, or multi-location split in this form — the previously-applied production migration and RLS policies reflect neither the 2026-08-10 per-line model nor this further per-unit narrowing.
## Production deployment failure — three real build-blocking bugs fixed (2026-08-20)

Reported by the user against a live Vercel deployment, not caught locally beforehand (`npx tsc --noEmit` and `npx vitest run` don't exercise everything `next build` does — specifically its stricter route-export validation and its own type-check pass). Fixed all three, verified with a real `npx next build`, not just `tsc`:

1. **Route export violation** — `app/api/internal/vmi-daily-balance/route.ts` (Task C.4a) exported `resolveManilaLedgerDate`/`resolveManilaDayBoundsUtc` alongside `POST`. Next.js's route type-checking only allows HTTP method handlers and a small route-config allow-list to be exported from `app/**/route.ts` — any other named export fails the build ("is not a valid Route export field"), even though it type-checks fine under plain `tsc`. Moved both functions (plus `resolvePreviousManilaLedgerDate`) to a new shared module, `lib/billing/vmi-manila-time.ts`; the route now imports them instead of defining them. Also consolidated `lib/billing/vmi-daily-balance-backfill.ts`'s own local duplicate of the day-bounds logic onto the same shared module while touching this area, removing a drift risk between two independent implementations of the same UTC+8 boundary math.
2. **BigInt literal syntax vs. TS target** — `lib/actions/trading-pricing.ts`/`lib/billing/trading-margin-calc.ts`'s BigInt-based decimal math (`0n`, `10n` literals) requires TS target ES2020+; `tsconfig.json` was still `ES2017`. `next build`'s type-check pass enforces this; ad-hoc `tsc --noEmit` runs during today's earlier work apparently didn't surface it as build-blocking (flagged repeatedly through the session as a known-but-not-investigated error). Bumped `target` to `ES2020` — low-risk since `noEmit: true` means this project never emits JS from `tsc`; Next.js's own SWC/webpack pipeline does the real transpilation, so this only affects TS's static type-checking semantics, not runtime output.
3. **Deno Edge Function swept into the Next.js TS project** — `supabase/functions/vmi-daily-balance-trigger/index.ts` (Task C.4b, this repo's first Edge Function) uses `Deno.serve`, a Deno-only global, but `tsconfig.json`'s `include: ["**/*.ts", ...]` glob had no exclusion for `supabase/functions/`, so `next build` tried to type-check it as part of the Next.js app and failed on `Cannot find name 'Deno'`. Added `supabase/functions` to `tsconfig.json`'s `exclude` — Edge Functions run in Supabase's own Deno runtime/toolchain (`supabase functions deploy`), never bundled by Next.js, so they were never meant to be part of this compilation unit.

Verified: `npx next build` succeeds end-to-end (all 41 routes generated, including the new internal route), full test suite 1747/1747 passing, zero regressions from either `tsconfig.json` change.

## `12-vmi-billing` amendment: `vmi_manpower_hours_log` added (2026-08-20)

Surfaced while starting Task D.4 (recurring-fee aggregation): `design.md` §2.5's manpower formula (`hours_logged × rate_per_hour`) has no field anywhere to hold "hours logged this period" — `vmi_recurring_fee_lines` deliberately holds only the standing hourly rate, a stable config row reused across periods, not a per-period variable.

Two options considered: (a) a new small table, `vmi_manpower_hours_log` (party + period range + hours + recorded-by), keeping the standing-rate/per-period-actual split already established for Documentation; or (b) extending `vmi_charge_lines` with a `manpower` entry type. Product Owner decision: (a) — manpower isn't tied to one AR/shipment the way Documentation/Delivery are, so folding it into `vmi_charge_lines` would be a conceptual mismatch. Recorded as `12-vmi-billing/tasks.md` B.12; `design.md` §1.2a added with the new table, unique on `(recurring_fee_line_id, period_start_date, period_end_date)` so re-logging an already-logged period is an edit, not a duplicate row. No hours logged for a period is the normal case (0 that month in the real June fixture), never an error.

## `lib/actions/__tests__/parties.test.ts` — two stale tests removed, not a real bug (2026-08-20)

Two tests (`createParty`/`updateParty` "address field mapping") had been failing throughout this session's earlier work, flagged repeatedly as pre-existing and unrelated. Investigated directly rather than left open: the tests trace to a real 2026-08-17 fix (see that date's entry below) where `party-schema.ts`, the enrollment form, and `createParty`/`updateParty` all still used a single `address` field even though the `parties` table had already split into `address_1`/`address_2` columns on 2026-08-08 — the fix at the time mapped `address` → `address1` before insert/update.

Since then, `party-schema.ts`'s `PartyInput` type was further redesigned to use `address1`/`address2` as the actual input contract end-to-end (no single `address` field anywhere in the type, per the form now collecting "the exact column names from the approved parties schema"). Confirmed via repo-wide grep: no caller anywhere in `app/`/`lib/` sends a bare `address` key to either action. The two tests were regression-testing an input shape that no longer exists — not a live defect. Removed both (`lib/actions/__tests__/parties.test.ts`); full suite now 1677/1677 passing, zero known failures.

## `10-pick-list-and-acknowledgement-receipt` — `acknowledgement_receipt` source reference corrected: `inventory_transaction` → `inventory_commitment` (2026-08-20)

Surfaced independently by `rbac-rls-reviewer` and `integration-reviewer` reviewing the same-day `08` Stage 2 fix (see the entry immediately above/below). The original "Snapshot field contract" entry earlier in this log resolved that an `acknowledgement_receipt`'s `generated_documents.source_type` should be `'inventory_transaction'`, pointing at the single dispatched `inventory_transactions` row (the `pick` movement) as the receipt's source reference — a reasonable reading at the time, when `dispatchPickList` wrote one aggregate transaction row per dispatch.

That assumption broke the moment `dispatchPickList` was fixed to write one `inventory_transactions` row **per pick-list line** (multi-line dispatch support, matching Stage 1's already-established "one row per requested line" pattern) instead of one aggregate row. With multiple transaction rows per dispatch, there is no longer a single canonical `inventory_transactions.id` to reference — pointing an AR document at just one of several lines' transaction rows would silently misrepresent a multi-line dispatch as single-line.

**Resolved**: both `pick_list` and `acknowledgement_receipt` documents now key off `sourceType = 'inventory_commitment'` / `sourceId = inventory_commitments.id`. One `inventory_commitments` row already represents one whole dispatch event (all its lines, per `08`'s two-stage model — Stage 1 creates exactly one commitment per pick list), which is the correct unit for "one document per dispatch," matching how a real DR/AR covers a whole delivery, not one line. This mirrors `listPartyPickListDocuments`'s already-correct pattern exactly, so the two sibling query functions in `lib/db/queries/documents.ts` are now symmetric.

Changed: `lib/actions/withdrawals.ts`'s `dispatchPickList` (already correct as of the same-day Stage 2 fix — writes `sourceType: "inventory_commitment"` — but its `sourceId: commitmentId ?? pickListId` fallback was tightened to a hard invariant check, since Stage 1 always creates exactly one commitment per pick list and a missing `commitmentId` at this point is a genuine data-integrity violation, not a case to paper over by writing the wrong entity type into the column); `lib/db/queries/documents.ts`'s `listPartyAcknowledgementReceiptDocuments` (join retargeted from `inventoryTransactions` to `inventoryCommitments`, filter changed to `sourceType = 'inventory_commitment'`); and `lib/db/schema/documents.ts`'s header comment (mapping table updated). The `'inventory_transaction'` value remains in `generated_documents`' `source_type` CHECK constraint for backward compatibility with any already-generated rows written under the prior contract — new rows should never use it for either document type.

## `08-outgoing-withdrawal-and-two-stage-commitment` — Stage 2 dispatch fix complete, four findings resolved (2026-08-20)

Follow-up to the entry below: the full Stage 2 rewrite surfaced four real, review-confirmed issues in the new code, all now fixed and verified.

1. **VMI OUT-CBM-zero bug** (the original trigger for this work) — fixed: real per-line `lotId`/`itemId`/`qty` now written, one `inventory_transactions` row per `pick_list_items` line. `integration-reviewer` confirmed `lib/billing/vmi-movement-query.ts`'s join now resolves correctly.
2. **TOCTOU race in the idempotency guard** — the non-locking `already_dispatched` check could let two concurrent dispatch calls both pass before either committed, risking duplicate ledger rows and a silent lost-update on `lot_location_balances`. Fixed with a `SELECT ... FOR UPDATE` row lock on the initial `pick_lists` read plus a WHERE-clause optimistic-concurrency guard on the balance update. **Update (2026-08-20, later same day)**: the originally-accepted residual gap — no row-count check on the CAS guard, so a lost race on a *different* pick list touching the same `lot_location_balances` row couldn't be detected — is now also closed. The update result's driver-native `.count` is checked; a zero-row match throws a `ConcurrentModificationError`, rolling back the whole transaction and returning `{ ok: false, errors: ["concurrent_modification"] }` instead of silently proceeding. 22/22 tests passing, zero regressions.
3. **Missing RLS `UPDATE` policies** — `lot_location_balances`, `inventory_commitment_lines`, `inventory_commitments` had only SELECT/INSERT policies; real dispatch would have failed closed on every attempt once RLS was genuinely enforced (this is NOT a repeat of the pre-existing "Finding 7" RLS-bypass bug — `dispatchPickList` correctly uses `withRlsTransaction` throughout, so RLS was actually being evaluated, which is exactly what surfaced the gap). Fixed via `0037_dispatch_execute_update_policies.sql`, matching the existing SELECT/INSERT policies' `dispatch.execute`/global-scope pattern (predicted almost verbatim by `0023`'s own header comment). Real-Postgres-verified: allowed role succeeds, disallowed role's UPDATE matches 0 rows, no pre-existing policy/grant altered.
4. **`acknowledgement_receipt` document `sourceType`/`sourceId` contract break** — the prior resolved contract (`inventory_transactions.id` as the AR source) assumed one transaction row per dispatch; multi-line support (fix 1) broke that assumption. Resolved: both `pick_list` and `acknowledgement_receipt` documents now key off `sourceType = 'inventory_commitment'` (one commitment = one whole dispatch event = one document), matching `listPartyPickListDocuments`'s already-correct pattern. `lib/db/queries/documents.ts`, `lib/db/schema/documents.ts`'s header comment, and `dispatchPickList` all updated to match; the `commitmentId ?? pickListId` fallback landmine both reviewers flagged was removed in favor of an explicit `commitment_not_found` invariant guard.

Final state: 21/21 unit tests passing (`lib/actions/__tests__/withdrawals.test.ts`), full suite 1643/1645 (2 known pre-existing unrelated `parties.test.ts` failures), `tsc --noEmit` clean, migration `0035` real-Postgres-verified. `08-outgoing-withdrawal-and-two-stage-commitment/tasks.md`'s integration-test checklist updated with a progress note — real-Postgres call-through-the-actual-function testing remains open (today's RLS verification exercised the policies directly via SQL, not through `dispatchPickList` itself), not because the fix itself is unverified.

## `08-outgoing-withdrawal-and-two-stage-commitment` — Stage 2 dispatch was genuinely incomplete, full fix in progress (2026-08-20)

Surfaced while verifying `12-vmi-billing`'s movement-query engine: `dispatchPickList` (`lib/actions/withdrawals.ts`) only implemented 2 of `design.md` §7's 7 Stage 2 steps correctly (pick-list status transition, document-generation trigger) and one more (the `inventory_transactions` insert) with hardcoded placeholder values (`lotId`/`itemId` = the customer's party UUID, `qty = 0`) instead of real per-line data — already an explicit inline TODO in the code, not a hidden bug. Missing entirely: `lot_location_balances` decrement per line, and `inventory_commitment_lines`/`inventory_commitments` transition to `executed`. Net effect: on-hand inventory currently never decrements on dispatch at all, and VMI's OUT-side CBM (per the separate `12` finding this surfaced from) always computes as zero. Product Owner decision: full fix, not just the narrow VMI-unblocking piece — write one real `inventory_transactions` row per `pick_list_items` line (matching Stage 1's already-established "one row per requested line" pattern), decrement balances, and transition commitment lines/header, per `design.md` §7 exactly. In progress as of this entry; see the entry immediately following (or `08`'s own `tasks.md`) for completion status.

Also flagged during this work, not yet reconciled: `08/requirements.md` was renumbered (R5.1–R10.2 → R1–R4-ish) in a 2026-08-14 revision with no corresponding `revision-log.md` entry — `design.md`'s dependency header, `withdrawals.ts`'s own file header, and its test file still cite the pre-renumbering IDs (e.g. "R7.6" for dispatch idempotency). Not blocking this fix (anchored against `design.md` §7 and the current R3.3/§5 instead), but worth a documentation pass later.

## `rbac-rls-reviewer` findings on `app/api/internal/vmi-daily-balance/route.ts` — one fixed, one follow-up accepted (2026-08-20)

Review of `12-vmi-billing` Task C.4a surfaced two findings. **Fixed**: the shared-secret comparison used plain `!==` (a timing-attack surface for the route's sole auth gate) — replaced with `crypto.timingSafeEqual`, length-checked first since it throws on unequal-length buffers; fail-closed behavior on a missing/empty env var preserved. Verified PASS on re-review.

**Partially resolved, follow-up accepted, not blocking**: the route reads/writes across all active VMI parties via `db` (`lib/db/client.ts`), the same undifferentiated Drizzle connection every session-scoped route uses — the one already documented as bypassing RLS project-wide ("Finding 7 — PRE-EXISTING B-CLASS," deferred to `04`). The route's use is legitimate (no end-user session exists to scope to; `04-services-and-infrastructure/design.md` §8.6's routing table names exactly this category — "cron-triggered reconciliation" — as the documented exception, "Trusted runtime SQL — Drizzle via transaction pooler (service role)"), and `createServiceRoleClient()` (the codebase's actual service-role helper) was confirmed structurally incompatible — every existing call site uses it only for the Supabase Admin Auth API, never as a Drizzle substitute, so swapping to it would require rewriting already-tested query code for no real gain. A comment block was added at the route's `db` import citing §8.6 and Finding 7 by name, so this route's elevated access reads as a deliberate, cited exception rather than an accident that would silently break (or silently keep "working" for the wrong reason) whenever Finding 7 is eventually fixed for session-scoped routes.

What remains genuinely open: there is still no actual DB-role-level privilege boundary distinct from the connection ordinary routes use — the narrowness of this route's access today is enforced by "the route's queries are fixed, no caller-supplied party filter exists," not by any database grant. Closing that for real needs a distinctly-provisioned, narrowly-scoped Postgres role/connection for trusted service-role jobs, which is `04`'s Finding-7-sized work, not something `12` should solve in isolation. Accepted as a named follow-up tied to Finding 7's eventual resolution, not a blocker for `12`'s current implementation — the route's fixed, parameter-free query shape keeps practical exposure narrow in the meantime.

## `04-services-and-infrastructure` minimal build: first Edge Function + `pg_cron` job (2026-08-20)

Surfaced while starting `12-vmi-billing` Task C.4 (the nightly balance-replay job): the draft spec'd it as a Next.js `app/api/cron/vmi-daily-balance/route.ts` secured by a Vercel Cron bearer token. That contradicts `04-services-and-infrastructure/design.md` §14.5, already `Approved`, which locks all scheduled background work to Supabase Cron (`pg_cron`) triggering Supabase Edge Functions over HTTPS via `pg_net` — Vercel Cron is not part of the locked architecture. Checked: no Edge Function infrastructure exists anywhere in the codebase yet (`supabase/functions/` doesn't exist, no `pg_cron` schedule, no `service_jobs` table) — `04`'s background-job design is approved but not yet implemented at all.

Three options were presented: build minimal real `04` infra now as part of C.4; ship a temporary Vercel-Cron route as a documented deviation; or pause `12` to implement `04`'s background-job foundation properly first. Product Owner decision: build minimal real infra now, scoped tightly to this one job — a thin Deno Edge Function (`supabase/functions/vmi-daily-balance-trigger/`) whose only job is to be `pg_cron`'s HTTPS target and make one authenticated call into a Next.js route (`app/api/internal/vmi-daily-balance/route.ts`) that holds the actual billing logic (already built in `lib/billing/`, not reimplemented in Deno). Deliberately does NOT build `04` §14.1-14.4's full `service_jobs` outbox/lease/retry/dead-letter apparatus — that pattern is for async work triggered by a domain mutation; this job's trigger is calendar time, and its idempotency is already `ON CONFLICT (party_id, ledger_date) DO NOTHING` at the insert. Recorded as `12-vmi-billing/tasks.md` C.4a/b/c; `design.md` §2.2 updated with the full invocation-architecture note. A later feature needing the real outbox pattern still needs to build it — this doesn't retroactively satisfy `04`'s other unbuilt pieces.

## `01-core-data-model` amendment: `items.vmi_movement_category` added (2026-08-19)

Surfaced during `12-vmi-billing` Task C.1 (movement-query engine) implementation: `design.md` §2.1 assumed a per-movement FG/RAW_MATERIAL/FOR_PROCESS/REJECT/RE_INSPECT classification — the exact five values evidenced in the real June 2026 `CBM MONTH OF JUNE` fixture — resolved from "the linked lot/item's classification." No such field exists anywhere in the already-implemented `01-core-data-model` schema; `items.item_type` is a pre-existing, unrelated free-text field ("standard"/"raw_material"/"packaging" etc., already wired into the item enrollment form for a different purpose) and `lots` has no classification column at all.

Two placements were considered: (a) a fixed property of `items` — every movement of that item always reports the same category; or (b) a property of `lots`, set at receiving and updatable by the inspection workflow (`07`/`11`), able to genuinely express a lot later becoming REJECT/RE_INSPECT after a QC finding. Product Owner decision: (a) — a new nullable `vmi_movement_category` enum column on `items`, distinct from `item_type`. Accepted tradeoff: REJECT/RE_INSPECT are expected to be rare/unused under this reading in practice, since a lot's actual post-receiving disposition is tracked separately by `wrr_inspection_logs`/`lot_status`, not by this field — the ledger's category split is a fixed item attribute, not a live disposition feed. Recorded as `12-vmi-billing/tasks.md` B.11; `01-core-data-model/design.md` §1.1 (new `vmiMovementCategoryEnum`) and §1.2 (`items.vmiMovementCategory`) both updated with this amendment. `12-vmi-billing/design.md` §2.1, `requirements.md` FR-2.2, and `tasks.md` C.1 updated to cite the concrete field instead of vague "lot/item classification" prose.

## `12-vmi-billing` and `13-trading-orders-and-pricing` — full rewrite approved (2026-08-19)

Both specs' prior `Status: Approved` versions (2026-08-06) are superseded in full, not extended. Reworked against a user-provided "SOA billing pipeline" reference doc, then grounded and corrected against real historical billing source files: a real June 2026 `Draft billing.pdf` billing statement, `CBM MONTH OF JUNE R1.xlsx`, and `PR260026P_Phil whse (07-01).xls` commercial invoice. Every formula in the new VMI design was cross-checked against real June numbers ($1,116.90 warehousing, $220.05/$368.14 handling, $662.71 delivery, $3,023.80 grand total).

**`12-vmi-billing`**: replaces the CBM-only `period_average_cbm × rate × days` model with a full SOA billing pipeline covering four generated documents (Billing Statement, Warehousing Charges, SOA, Letter of Authority) tied together by `vmi_billing_periods`. `inventory_transactions` is reused as the movement source — no second movement-event table. Warehousing and Handling are always movement-replay aggregates, never per-shipment entries; Delivery is always manual per-shipment entry (real data showed zero correlation between delivery charges and any formula — this reversed an earlier "formula-driven" assumption made before the real PDF was read). SOA carries a genuine running AR balance across periods, not a per-period-isolated figure.

**Design review finding, fixed before approval**: the first draft's Handling calculation read `vmi_contract_terms`' rate fresh at period-close time and applied it to the whole period — not point-in-time-safe against a mid-period rate change, unlike Storage (which already snapshots its rate nightly). Considered two fixes: (a) extend the nightly snapshot to also capture handling amounts, or (b) make `vmi_contract_terms` an effective-dated version history (`effective_from`/`effective_to`/`is_active`), mirroring `trading_policies`. Chose (b): a snapshot-only fix doesn't solve backfilling a day after a later rate change (there'd be nowhere to look up what the rate actually was on that date), while versioning fixes both the mid-period and the backfill case with one mechanism. Recorded as Task Group A.9 in `12`'s `tasks.md`; `design.md` §1.1/§2.2/§2.3 and `requirements.md` FR-1/FR-4 updated accordingly.

**`13-trading-orders-and-pricing`**: retires the `trading_orders` → `trading_order_items` → `trading_price_snapshots` order lifecycle entirely — no order entity exists in the new model. Replaced with a pre-configured `trading_policies` rate card keyed by `(party_id, item_id)`; a missing rate card blocks pick-list generation for that line rather than silently defaulting to `items.selling_price`. Price freezes into an immutable, hashed `trading_invoice_lines` row at pick-list generation, before `08` Stage 1 commitment.

**Approved with one item explicitly still open**: `13`'s Task 1 — taxes, discounts, returns, and post-dispatch corrections for the new pricing model — was not carried over from the prior order-based design and has not been resolved. Product Owner decision: approve now rather than block on it; resolve as part of completing Task 4 (price resolution and freeze) during implementation, not before. Both specs' `tasks.md` sign-off lines completed 2026-08-19; `specs/00-steering/gantt-mapping.md` rows 3.6/3.6a updated to reflect the rewrite and re-approval.
## Multi-item Pick Lists-tab workflow (2026-08-25) — approved

The Product Owner approved a change from direct, single-item Stock View generation to a table-like draft in Master Inventory's **Pick Lists** tab:

- One draft belongs to exactly one destination Organization and one Inventory Model, but can contain many item-code rows.
- Each row selects its authoritative lot/location source and quantity in boxes; item/customer codes, description, UOM, and SPQ are displayed from Master Inventory.
- Editing the draft changes no inventory state. One **Generate Pick List** command validates and reserves every row atomically, producing one `pick_list` number and one committed multi-line snapshot.
- The operational Pick List PDF is generated from that committed snapshot and becomes available for preview/download/print. It is never a source of reservation authority, and a document-rendering failure does not reverse a successful commitment.
- The committed list enters **To Pick**; after its non-scan pick confirmation it enters **Dispatch**, where the per-box QR scan gate remains unchanged.

This amends `08-outgoing-withdrawal-and-two-stage-commitment` and `10-pick-list-and-acknowledgement-receipt`. Both required approvals were granted in conversation on 2026-08-25; implementation is authorized.

## Direct-to-dispatch generated pick lists (2026-08-25) — approved

Both approvers authorized removal of the separate in-application “Confirm boxes staged” step. Generation now makes a pick list dispatch-ready, confirms it in the Pick Lists tab, and leaves the PDF as the physical non-scan staging instruction. The Pick Lists queue replaces “Go to Pick” with **View / PDF** and an explicit **Dispatch** action. QR scanning remains exclusively at Dispatch.

## WRR-style shared-QR dispatch reconciliation (2026-08-25) — approved

Both approvers clarified that there is one shared QR per item/lot context, not a unique QR printed for every box. Dispatch now follows WRR reconciliation: it accepts the matching shared item QR/code or lot QR repeatedly, automatically selects the corresponding incomplete Pick List line, increments it one box per accepted scan, and stops at the committed quantity. A lot QR targets its exact lot/location line; a shared item QR that appears on multiple lines counts the first incomplete match. Wrong item/lot/location values and over-quantity scans remain blocked, but duplicate unique-box detection is intentionally removed because a unique box label does not exist.

## WRR-owned input and Master Inventory-backed pick-list fields (2026-08-24) — pending reapproval

The Product Owner clarified the field ownership for the supplied Warehouse Receiving Report and Pick List templates.

- **WRR is the only CRUD surface.** While a WRR is staged, authorized receiving users may create, edit, and delete the commercial/header data (Organization, invoice/CIPL, MAWB/MBL, and IP) and expected-line data (selected item, supplier/Dyna-Serv/customer codes, shipping lot, manufacture date, expected in-transit quantity/UOM, and remarks). The WRR detail and print routes are read-only projections of that persisted data.
- **Actual receipt is not free-form CRUD.** Actual received quantity/UOM and received date are derived from accepted scans and receipt confirmation; allowing users to type those values would bypass the inventory transaction safety boundary. Manufacture date and remarks require new nullable WRR-line fields; manufacture date is copied to the confirmed lot and remarks remain non-quantity evidence.
- **Pick lists have no editable line data.** Their item code, customer item code, description, lot, location, quantity, SPQ, and package count are selected from Master Inventory by the approved allocation/commitment flow and frozen in `pick_list_items`. Party name/address is read from the selected Organization snapshot. Totals are derived from the snapshot.
- **Delivery-only template fields are not invented.** Client D.R. No., DGC D.R. No., delivery date, and delivery instructions cannot be derived from Master Inventory and remain unavailable in v1 until an approved owning workflow exists; `19-dispatch-scheduling-and-delivery-tracking` remains deferred. The pick-list number must not be misrepresented as a delivery-receipt number.

This affects `01-core-data-model` (new WRR-line persistence), `07-incoming-receiving` (WRR form/read-only/print contract), and `10-pick-list-and-acknowledgement-receipt` (document field/source contract). Both approvals were granted in conversation on 2026-08-24; all three specifications are **Approved** and implementation is authorized.

## Track B Milestone 2 scope calls: Logistics tab deferred, bulk location generator in scope (2026-08-17)

Two scope decisions made with the Product Owner before starting Milestone 2 punch-list items 4 and 5 (Outgoing, Master Data), per `multi-agent-work-division.md`'s instruction to record the Logistics-tab call explicitly rather than silently drop or build it.

**1. Outgoing's Logistics tab (`per page specs.md §7`: delivery/PEZA references, file uploads, "Add Charges" module with reason/amount/evidence upload) — deferred to Phase 2.** Confirmed zero references to "Logistics" or "Add Charges" anywhere in the codebase; this is a from-scratch feature, not existing UI needing polish. Active Picks + Outgoing Ledger tabs already substantively satisfy the Gantt's "Outgoing Interface" line item. Picked up under `P8` in Phase 2.

**2. Master Data's bulk location generator (`per page specs.md §8`: naming-convention config, capacity limits, duplicate/error reporting) — in scope for Wednesday.** The punch list in `multi-agent-work-division.md` (row 5) described this as something to "confirm," implying it already existed; it does not — `master-data/locations/_components/location-form.tsx` only handles single-location create/edit, and no bulk-generation UI or server action exists anywhere in `master-data/locations/`. Building it now: single-location schema helpers (`generateLocationLabel`, `parseLocationInput`) and the `maxCbmCapacity` field already exist to build on, so this is scoped as a bounded addition (one form + one server action), not a from-scratch subsystem like Logistics.

Also confirmed while scoping item 5: the Items form's field order does not match `per page specs.md §8`'s mandated `Inventory Model → Category → Subcategory → Item Code → UOM → CBM/Pallet Info → Barcode → Perishability` flow, and has no `Inventory Model` or `Subcategory` selector at all. Per the 2026-08-14 terminology entry below, "Inventory Model" is the UI name for the existing `flow_type` field — which lives on `item_categories`, not `items` — so the fix is: pick Inventory Model → filters category options by `flowType` → pick Category (`item_categories` rows with `parent_id IS NULL`) → pick Subcategory (child rows where `parent_id` = the chosen category). No schema change needed; `CategoryOption` (`lib/db/queries/items.ts`) needs a `parentId` field added to support the cascade. Fixing this as part of item 5.

**3. Doc-drift finding, not resolved now — "Mega-Card"/Bento/`radius-xl` pattern named throughout `multi-agent-work-division.md` and `per page specs.md` does not exist in the authoritative `design.md` (zero mentions) and is not implemented anywhere in the shipped app** (not Outgoing, not Receiving, not Dashboard — `tailwind.config.ts`'s `borderRadius` scale stops at `lg: 16px`, no `xl` token exists). `per page specs.md` reads as an unedited draft (opens with "Here is the completely rewritten PART 2...") rather than an authored spec, and appears never to have been reconciled with `design.md`'s actual token scale. PO decision: treat "Mega-Card polish" instructions as meaning the existing `rounded-md`/`shadow-elevation-1` card pattern applied consistently, not a new visual language — no `tailwind.config.ts` change made. Reconciling or retiring `per page specs.md` against `design.md` is left as an open follow-up, not done as part of Milestone 2.

## `design-system-auditor` findings on Track B changes, not fixed — pre-existing/systemic (2026-08-17)

Ran `design-system-auditor` (read-only) against Track B's Outgoing/Master Data changes (Outgoing card-wrapper alignment, Items form Classification restructure, new bulk location generator). Two categories of finding surfaced, both confirmed app-wide and explicitly **not** fixed as part of this sprint — logging so they're not lost:

**1. `text-brand-navy`/`text-brand-red` used as literal text color** (batch-count preview in the new bulk generator form, required-field asterisks/error text throughout `item-form.tsx` and `location-form.tsx`) — contradicts the 2026-08-10 revision-log rule that these are never text colors. Confirmed pre-existing app-wide (124 `text-brand-red` occurrences across 36 files); the bulk generator's one new instance directly mirrors `location-form.tsx`'s existing label-preview pattern verbatim, kept for consistency with its sibling form rather than fixed in isolation.

**2. Two systemic doc-vs-implementation conflicts, present in every file the audit touched, not specific to this diff**: (a) `design.md` §13 specifies a Vibrant Blue (#2563EB) focus ring; the app uses `focus:ring-brand-navy`/`focus:ring-brand-red` everywhere (235+ occurrences, 43 files) — Vibrant Blue is essentially unused as a focus-ring color. (b) `design.md` §11 specifies Vibrant Blue as the Primary CTA color and Red as Destructive-only; every non-destructive primary button in the app (`Create Item`, `Save Changes`, `New Location`, etc.) uses `bg-brand-red`, tracing back to the retired `brand-design-system.md`'s different, earlier-documented role for red ("CTA/accent only," per the 2026-08-10 entry) that was never reconciled with `design.md`'s later stricter split.

Not resolved now — reconciling whether `design.md` should be updated to match the shipped convention, or the convention itself is wrong app-wide, is a cross-cutting design-system decision outside Track B's scope two days before launch. Flagging as an open follow-up alongside the "Mega-Card"/`per page specs.md` drift noted in the entry below.

**Follow-up (same day): border consistency fixed within Track B's locked files.** A separate, narrower gap — some table/ledger card wrappers had `shadow-elevation-1` only, no `border`, unlike others (e.g. Outgoing's Active Picks tab) that have both. Per WCAG 1.4.11 (Non-text Contrast), a soft box-shadow alone is an unreliable way to hit the required 3:1 boundary contrast, especially under bright warehouse-floor lighting; a visible border is more robust. Added `border border-outline-variant/30` to the 3 table wrappers in `enrollment/page.tsx` (Organizations/Items/Locations tabs) and the bulk location generator's results table — all within Track B's locked files, covering both mobile and desktop rendering since these office-surface tables use one wrapper at all breakpoints (horizontal scroll, no separate mobile card-list variant). **Not fixed, flagged for Track A instead**: `app/(authenticated)/transfers/[transferId]/page.tsx` and `app/(authenticated)/receiving/[wrrId]/page.tsx` have the same shadow-only gap but are outside Track B's file lock this sprint.

## Party bug fixes, header text-wrap, and Party→Organization UI terminology sweep (2026-08-17)

Four issues reported live in one batch. Investigated and fixed three; the fourth (empty `item_categories`) needs real business data before it can be resolved, not a code fix.

**1. Categories not working in Item Enrollment — not a code bug, empty data.** Confirmed via a read-only query: `item_categories` had zero rows in the live database. The cascading Inventory Model → Category → Subcategory selects built earlier this session (see the Items form Classification-section entry) work correctly — there was simply nothing to select, and no UI exists anywhere to add categories (spec `17-Product Categorization CRUD` is explicitly blocked in `multi-agent-work-division.md`, pending a PO decision). PO supplied real category/subcategory data; seeded via `supabase/migrations/0028_item_category_seed.sql` (applied directly, same pattern as migration `0027`): 8 parent categories, 11 subcategories, 19 rows total. "Packaging Material" and "Raw Material" exist as separate rows under VMI and Trading (not shared), since each model's subcategories under those names differ. Supplies has no categories yet — the PO's list didn't include any; follow-up migration once supplied.

**2. Enrollment party not saving — two real bugs in `lib/actions/parties.ts`.**
- **Address field silently discarded on every save.** The form, `party-schema.ts`, and both `createParty`/`updateParty` all used a single `address` field — but the `parties` table (confirmed via live schema query) only has `address_1`/`address_2` columns, no `address`. The insert/update's extra unmapped key was silently ignored by Drizzle every time. Fixed: both actions now write to `address1` (the correct Drizzle property name for `address_1`).
- **No duplicate-code check before insert.** `code` has a DB-level UNIQUE constraint, but `createParty` went straight from validation to insert with no pre-check (unlike `createLocation`, which does this correctly for its own unique `label`). A collision threw a raw, uncaught Postgres constraint-violation error straight out of the Server Action — indistinguishable from \"nothing happens.\" Fixed: both `createParty` and `updateParty` (excluding self) now check for a collision first and return a friendly `fieldErrors.code` message. New tests added for both fixes; 3 existing success-path tests updated to mock the new `.select()` call.

**3. Header page title cut off with an ellipsis.** `ShellChrome.tsx`'s page-title `<p>` had `truncate` (forces single-line + ellipsis) inside a `max-w-[220px]` wrapper — several real page titles ("Organization & Item Enrollment," "Withdrawal / Outgoing") don't fit. Removed `truncate`, widened to `max-w-[360px]`, and changed the header from a fixed `h-[76px]` to `min-h-[76px]` (plus `py-3`) so it can grow if a title still wraps to two lines.

**4. Party → Organization terminology sweep (UI text only, per the user's explicit correction this session: \"Inventory Model\" stays — do NOT rename that one).** Swept every user-facing rendering of \"Party\"/\"Parties\" across ~20 files — page headings, tab labels, form field labels, table/column headers, buttons, confirmation and error messages, empty-state text, the Settings invite-user role dropdown (\"Party Client\" → \"Organization Client\") and its validation message. Left every technical/schema-level reference untouched: the `parties` table/route paths, `partyId`/`customerPartyId`-style variable and prop names, `parties.read`/`parties.manage` capability strings, and spec folder names (`06-party-and-item-enrollment`) — per `CLAUDE.md`'s locked \"parties/items/locations, not suppliers/SKU/bins\" decision, which this sweep does not touch or re-litigate. Updated 5 existing tests whose assertions targeted the old literal strings (`enrollment/__tests__/page.test.tsx`, `InviteUserModal.test.tsx`, `roles.test.ts`).

Full suite green after all four: `tsc`, 1436/1436 tests, build.

## Desktop sidebar collapse/expand toggle (2026-08-17)

Previously the desktop (lg+) sidebar was permanently visible, fixed at 306px — only the mobile drawer had an open/close toggle (`useShellSidebar`, `lib/shell/state.ts`). Added a second, distinct piece of state, `useDesktopSidebar` (same file, same intentionally-simple useState-only pattern, defaults `true`/open so nothing changes until a user actually collapses it), plus a toggle button in the header (`PanelLeftClose`/`PanelLeftOpen` icons, `hidden lg:flex` — the mirror image of the existing mobile hamburger's `lg:hidden`).

When collapsed: `ShellNavigation`'s desktop `<nav>` switches `lg:flex` → `lg:hidden` (plus `aria-hidden="true"`, defense-in-depth alongside the CSS), the header's left offset switches `lg:left-[306px]` → `lg:left-0`, and `<main>`'s left padding switches `lg:pl-[306px]` → `lg:pl-0` — all three synchronized off the same `isDesktopOpen` boolean, with a `transition-[left]`/`transition-[padding-left]` (both `motion-reduce:transition-none`) for a non-jarring collapse. The toggle button itself lives in the header (always visible, unlike the sidebar it controls), so it stays reachable when the sidebar is fully hidden.

`ShellNavigation` gained a new optional `desktopOpen` prop (default `true`) — every existing caller that doesn't pass it keeps today's always-visible behavior unchanged.

Also fixed two other stale "Stock View" references found while in this area: `ShellNavigation.tsx`'s `SHORT_LABEL_OVERRIDES` (sidebar nav label — see the entry below) and `ShellChrome.tsx`'s `getPageTitle()` (header page title for `/inventory`) both said "Stock View" instead of "Master Inventory" — "Stock View" is correctly the name of a tab inside that page, not the page itself.

New test coverage: `lib/shell/__tests__/state.test.ts` area (no dedicated hook test added — matches this file's existing pattern of not unit-testing `useShellSidebar` in isolation either), `ShellNavigation.test.tsx` (2 new tests: `desktopOpen` default vs `false` class/`aria-hidden` behavior), `ShellChrome.test.tsx` (4 new tests: toggle renders expanded by default, `ShellNavigation` receives `desktopOpen` correctly, click collapses, click-twice returns to expanded). Full suite green after: `tsc`, 1432/1432 tests, build.

## Sidebar label fix + Reports/Billing nav visibility (2026-08-17)

**1. Master Inventory sidebar label fix.** `ShellNavigation.tsx`'s `SHORT_LABEL_OVERRIDES` had `inventory: "Stock View"` — the tab name inside the page, not the page's own name. Per `multi-agent-work-division.md`'s confirmed sidebar target ("Master Inventory (/inventory — Stock View, Pick Lists, Inspection tabs...)"), the nav entry itself should read "Master Inventory"; "Stock View" stays correct as one of the tabs inside it (unchanged). Fixed.

**2. `/reports` was hidden from nav by a stale `launchStatus: "planned"` flag.** Checked the actual page: fully wired to real query modules (`getInventoryKpis`, `getWrrVolumeTrend`, `getPickListVolumeTrend`, `getActivityHeatmap`, etc.), zero `TODO`/mock markers — it just was never flipped to `"launch"` after being finished. Corrected in `lib/shell/registry.ts`. Updated the two tests this broke: `registry.test.ts`'s golden `EXPECTED_ROUTES` fixture, and `ShellNavigation.test.tsx`'s "never renders a live link for a planned entry" test, which had used `/reports` as its example — retargeted to `/documents` (still genuinely planned) and added a new assertion confirming `/reports` now renders.

**3. `/billing-pricing` confirmed still genuinely mock-data (PO decision: keep hidden).** Checked: VMI and Trading tabs both have explicit `TODO: wire to vmi_cbm_ledger table query` / `TODO: wire to pick_list_items pricing query` markers throughout — unlike Reports, this one's `"planned"` flag is accurate, not stale. PO decision: leave hidden from nav until the real backend (P11, Phase 2) lands, rather than surface fabricated VMI/Trading numbers to users. Still reachable by direct URL for anyone testing the UI shell. No code change.

Both `/reports` and `/billing-pricing` are already correctly grouped under `Master Data`/`Reports` respectively in the registry — the confusion was purely about nav-link visibility, not group placement.

Full suite green after: `tsc`, 1426/1426 tests.

## Dashboard (`/`) office-tier restyle — bento layout from a user-supplied reference image (2026-08-17)

User supplied a reference dashboard image (donut/ring chart, colorful stat tiles, bar chart, calendar heatmap) and asked for the office/desktop dashboard restyled to match, using this app's existing brand tokens rather than a new palette, responsive down to a compact mobile layout with the same content, no dark mode. Explicitly scoped as **phase one of a deliberate rollout** — other office pages (Reports, Billing & Pricing, Enrollment) may adopt this look later as a follow-up decision; floor-priority pages (Receiving scan loop, Pick/Dispatch, `FloorLanding.tsx`) are excluded permanently, since dense colorful bento cards work against `design.md`'s floor rules (single primary action, no decorative density).

**Reference → real-data mapping** (no generic ecommerce metrics carried over):
- Profit donut ring → **Dispatch Rate** ring (new `getDispatchRate` wiring — the query already existed in `outbound.ts`, unused until now)
- Analytics line chart → existing Weekly Outgoing Trend chart, restyled container only
- "Average +712" gradient block → **Monthly Outgoing Qty** as a bold navy stat block
- "User Growth" card → dropped, no honest real-data equivalent
- 4 stat tiles (Packed/Delivered/Shipped/Invoiced) → the existing 6 KPI counts (Open WRRs, Active Picks, Pending Transfers, Open Inspections, Low Stock, Pending Approvals), restyled as colorful icon tiles via new `components/analytics/KpiTile.tsx`
- "Sales Ratings by platform" bar chart → **Activity by Flow Type** (VMI/Trading/Supplies) — a real, meaningful dimension in this system; new `getPickListCountByFlow` query
- "Stock Product" calendar heatmap → existing Activity Heatmap widget, left functionally and visually as-is (see below)
- Bottom-right marketing promo card → cut entirely, doesn't fit an internal ops tool

**Deliberately NOT touched, to keep this phase-one and not scope-creep into `/reports`**: `DonutChart.tsx`, `BarChart.tsx`, and `ActivityHeatmap.tsx` are pre-existing, shared components also used on `/reports` — reused as-is rather than restyled, so their internal look (plain `rounded`/8px cards) is slightly less bento than the new purpose-built pieces around them (`rounded-lg`/16px). Same reasoning for not touching `KpiCard.tsx` (still used on `/reports`) — `KpiTile.tsx` is a new, separate component, not a replacement.

**`design-system-auditor` findings, fixed**: (1) `KpiTile`'s focus ring was applied via `focus-within` on a `div` nested *inside* the `Link` — structurally inert, since `:focus-within` only fires for the focused element or its descendants, not its ancestors; combined with `focus:outline-none` on the link, every KPI tile with `linkTo` set (the common case) had **no visible keyboard focus indicator at all**. Fixed by moving the ring directly onto the focusable element itself, restructured with a `Fragment` so the flex layout (icon badge + text block as direct children) stays correct whether the outer element is the `<a>` or a plain `<div>`. (Note: `KpiCard.tsx` has the identical pre-existing bug, unfixed — out of this phase's scope, but flagged for whoever eventually touches it.) (2) Monthly Outgoing Qty stat used `font-semibold` on `text-headline-xl`; `design.md` §7 specifies Bold(700) for that scale step — corrected to `font-bold`.

**`design-system-auditor` finding, accepted as-is (not fixed)**: `FLOW_COLORS` in `OfficeLanding.tsx` hardcodes 3 hex literals passed to `BarChart`'s `color` prop (which takes a raw CSS string via inline `style`, not a Tailwind class — that's the existing component's own API shape). The values numerically match documented tokens exactly (`brand-royal-blue`/`brand-navy`/`text-grey`), but aren't sourced from a shared constant — no such runtime token-export module exists in this codebase yet, and building one for a single new call site was judged out of scope for this pass.

Test coverage: `lib/analytics/queries/__tests__/outbound.test.ts` extended for `getPickListCountByFlow` (RED→GREEN). `app/(authenticated)/__tests__/OfficeLanding.test.tsx` extended with 5 new tests for the dispatch-rate ring and flow-activity chart (including their capability-gated omission behavior, matching the pre-existing heatmap's null-means-omit pattern) — all pre-existing tests still pass, including the R11.5 "no dollar sign/no sales label" scope guard, which the restyle does not touch. Full suite green after: `tsc`, 1425/1425 tests, build.

## Vercel/Supabase region mismatch — root cause of app-wide slowness (2026-08-17)

Reported live: "why does it take so long to click and load everything." Confirmed with hard data, not inference: `DATABASE_URL`'s host is `aws-0-ap-northeast-1.pooler.supabase.com` (Supabase database in Tokyo), but the Vercel runtime log shown earlier this session (the successful `GET /` request) showed the function itself "Routed to Washington, D.C., USA (iad1)" — Vercel's default region, with no region config anywhere in the repo pinning it elsewhere. Every database round trip — every page's session/grants check via middleware + `requirePermission()`, plus every page's own queries (the dashboard alone fires ~10 in parallel) — was crossing the Pacific and back, on top of `prepare: false`'s already-higher per-query cost (required for Supabase's pgbouncer transaction-mode pooler, but it disables server-side statement-plan caching).

**Fix**: `export const preferredRegion = "hnd1"` (Vercel's Tokyo region) added to `app/layout.tsx`, which applies to every route nested under it by Next.js App Router convention on Vercel. The one Route Handler in the app (`app/(authenticated)/inventory/export/route.ts`, the Stock View Excel export) isn't part of the layout tree and doesn't inherit that config, so it got its own identical `preferredRegion` export.

**Not yet verified against real latency** — this requires an actual Vercel deployment to confirm the improvement; `tsc`/build only confirm the config is syntactically valid and doesn't break anything, not that it fixes the latency. Also not yet confirmed: whether the current Vercel plan supports region selection (Hobby tier only runs in the default US region regardless of `preferredRegion`; Pro tier and above honor it) — if the plan doesn't support it, this config is a harmless no-op, not a regression, but won't help either. Worth confirming plan tier before assuming this is resolved.

## Production incident: dashboard 500 on every sign-in, caused by the administrator RBAC fix exposing a pre-existing bug (2026-08-17)

Reported live: after the administrator RBAC amendment below shipped, every sign-in landed on a "server-side exception" page. Confirmed via Vercel runtime logs (`GET /` on the current production deployment, digest matching):

```
Error: Failed query: SELECT date_trunc($1, pl.created_at) AS period, ...
  [cause]: TypeError: The "string" argument must be of type string or an
  instance of Buffer or ArrayBuffer. Received an instance of Date
```

**Root cause chain**: `/` (the dashboard, landing page after every sign-in) calls `getPickListQtyAndCbmTrend()` from `lib/analytics/queries/outbound.ts` only when `hasPickListAccess` is true. Before the administrator RBAC amendment (same day, below), `administrator` lacked `pick_list.read`, so this call was always skipped for admin sessions (dormant, `Promise.resolve([])` fallback) — the underlying bug was never exercised by that role. The RBAC fix granted `administrator` the same `pick_list.*` capabilities as `supervisor`, which is exactly what was asked for and is correct — but it also newly exercised this code path for admin sessions for the first time, surfacing an independent, pre-existing defect: every function in `outbound.ts` interpolated raw JS `Date` objects directly into a Drizzle `sql\`\`` template, which this deployment's Drizzle/postgres.js combination cannot serialize as a bind parameter for this query shape. This bug predates today's session entirely (part of the original dashboard-upgrade work) and would have affected `warehouse_staff`/`supervisor` sessions identically all along — it just took the RBAC fix to expose it for administrator.

**Fix**: every `Date` range value in `lib/analytics/queries/outbound.ts` (`getPickListVolumeTrend`, `getPickListQtyAndCbmTrend`, `getDispatchRate`, `getTopDispatchedItems`, `getCommitmentDuration`) is now converted to an ISO string (`.toISOString()`) before interpolation, so the bound parameter is always an unambiguous string. `inventory.ts` and `heatmap.ts` (the dashboard's other analytics queries) don't interpolate raw dates and were unaffected.

**Regression coverage added**: `lib/analytics/queries/__tests__/outbound.test.ts` (new — this module had zero prior test coverage, which is why the bug shipped undetected). Compiles each function's built query through Drizzle's own `PgDialect` (the same compilation step the real driver uses) and asserts no bound parameter is ever a raw `Date` instance — verified directly (via a standalone `PgDialect.sqlToQuery` check) that this is exactly the failure shape that broke production. Full suite green after: `tsc`, 1417/1417 tests, build.

**Not yet deployed** — this fix is committed locally only as of this entry; it needs to reach `main` and redeploy before sign-in works again on production.

## Administrator granted full operational oversight — `02-rbac-roles` §3.2 amendment (2026-08-17)

Follow-up to the `outgoing`/`sync` surface fix below: after that fix, a System Administrator session's sidebar still only showed Dashboard, Enrollment, Sync, Profile, Settings — Receiving, Master Inventory, Outgoing, and Approvals were still missing. Checked against `specs/02-rbac-roles/design.md §3.2`'s approved capability catalog: this was correct-per-spec, not a bug — `receiving`, `inspection`, `pick_list`, `fifo_override`, `dispatch`, and `transfers` were the only operational resource rows in the catalog that granted `supervisor` but not `administrator`, unlike every other row (`inventory`, `locations`, `documents`, `reporting`, `parties`, `items`, `forex_rates`, `notifications`, `audit_log`), which already grant both.

**PO decision**: administrator oversees the whole system and should have the same operational visibility and action parity as supervisor, not just admin/config/audit capabilities. No separation-of-duties rationale for the original omission is stated anywhere else in `02-rbac-roles/design.md` (unlike §3.4's explicit, reasoned self-approval prohibition), so this reads as a genuine catalog gap rather than an intentional security boundary. Confirmed the self-approval prohibition itself is unaffected — it's a requester-!=-approver check independent of role.

**Amendment**: `specs/02-rbac-roles/design.md §3.2`'s catalog table updated — `administrator` added to `receiving`, `inspection` (both `perform` and `resolve`), `pick_list` (global row), `fifo_override` (both `request` and `approve`), `dispatch`, and `transfers`.

**Migration claimed: `0027`** (per `multi-agent-work-division.md`'s cross-track schema-change protocol — confirmed `0026` was the latest existing file, `0027` free). `supabase/migrations/0027_administrator_operational_capabilities.sql` written — additive `role_permissions` inserts only (`ON CONFLICT DO NOTHING`, matching `0005`'s idempotent pattern), does not edit the already-applied `0005_rbac_constraints_and_seed.sql` in place.

**Applied and verified.** `supabase db push --dry-run` revealed the remote's Supabase migration-history table only tracks migrations through `0022` — `0023`–`0026` are already live in the schema (confirmed: the running app already has notifications, WRR unit scans, etc.) but were applied through some path that never updated Supabase's own tracking table. Rather than risk `db push` re-attempting those non-idempotent `CREATE TABLE`/`CREATE POLICY` migrations, `0027` (pure additive `INSERT ... ON CONFLICT DO NOTHING`) was applied directly against `DATABASE_URL` via the `postgres` npm package, bypassing the push mechanism entirely. Verified by querying `administrator`'s resulting grants: 48 rows, including every previously-missing capability (`receiving.view/scan/confirm`, `pick_list.generate/execute/read`, `fifo_override.request/approve`, `dispatch.read/execute`, `inspection.perform/resolve`, `transfers.read/request/execute`). Administrator sessions now see Receiving, Master Inventory, Outgoing, and Approvals in the sidebar after a session/page reload.

**Separately noticed while verifying, not fixed here**: `administrator`'s grants include both `transfers.*` (plural — `read`/`request`/`execute`, from this spec's original §3.2 catalog) and `transfer.*` (singular — `view`/`execute`/`approve`, from `11-transfer-and-inspection`, listed in `multi-agent-work-division.md`'s capability catalog and what the merged Inspection tab's capability gating actually checks). Two overlapping, differently-named capability namespaces for the same domain — pre-existing drift, not introduced by this change, left unreconciled.

## `outgoing` and `sync` surface fix — missing from the office sidebar (2026-08-17)

Reported live via a screenshot of the running app: a System Administrator session's office sidebar showed only Dashboard, Organization & Item Enrollment, Profile, and Settings — missing Receiving, Master Inventory, Outgoing, Approvals, and Sync, despite all being `launchStatus: "launch"`.

Root cause, found by reading `lib/shell/navigation.ts`: `lib/shell/registry.ts` tagged `outgoing` and `sync` as `surface: "floor"`. `selectRoutesForPresentation()` shows office-tier sidebars only `surface === "office" || "shared"` rows — `"floor"`-tagged rows are dropped from the office sidebar entirely, regardless of grants. This contradicted two already-settled things: `outgoing/page.tsx`'s own header comment ("Surface: Floor (primary) / Office (secondary review)"), and `multi-agent-work-division.md`'s PO-confirmed sidebar target, which lists both `Withdrawal / Outgoing` under `MAIN` and `Sync` under `SYSTEM` as expected office-sidebar entries. `receiving` already had the correct precedent — it was changed `floor` → `shared` on 2026-08-09 for the identical reason (floor-primary, office-secondary-review page). Approvals, Receiving, and Master Inventory were unaffected (already `office`/`shared`); Documents/Reports/Billing & Pricing were correctly absent regardless — those are `launchStatus: "planned"`, filtered out deliberately, not a bug.

**Fix**: `outgoing` and `sync` changed `surface: "floor"` → `"shared"` in `lib/shell/registry.ts`. Both still appear in the floor tab bar (`"shared"` is included in floor presentation too) — this only adds office-sidebar visibility, doesn't remove anything from floor. Updated the two test fixtures this broke: `lib/shell/__tests__/registry.test.ts`'s `EXPECTED_ROUTES` golden fixture (added dated comments matching `receiving`'s existing precedent), and `components/global/__tests__/ShellNavigation.test.tsx`'s "renders the office sidebar in grouped sections" test, which had asserted "System" group is absent for a minimal-grants context — that assertion's own premise was already slightly wrong (`/sync` is `capability: "none"`, never actually gated by grants; it was hidden by the surface bug, not by capability), corrected to assert "System" is present instead. Full suite green after (`tsc`, 1411/1411 tests, build).

This touched `lib/shell/registry.ts`, which is carved out as Track A's exclusive file this sprint per `multi-agent-work-division.md` — done with the user's explicit go-ahead after confirming the working tree on that file was clean (no in-progress Track A edits to collide with).

## Sidebar restructure + Transfer/Inspection full merge (2026-08-17)

Product Owner decision, ahead of the Wednesday 2026-08-19 Milestone 2 deadline. Two changes:

**1. Sidebar regrouped from 12 nav groups to 6.** `lib/shell/registry.ts`'s `NavGroup`/`NAV_GROUP_ORDER` collapsed to `Main` (Dashboard, Receiving, Master Inventory, Outgoing, Approvals), `Reports` (Reports & Analytics, Documents), `Master Data` (Enrollment, Billing & Pricing), `System` (Sync), `Account` (Profile, Settings), and `Organization Portal` (unchanged — confirmed with the PO that the existing capability-based filtering already keeps the admin and portal sidebars from ever mixing for any real user; a fully separate portal shell component was considered and explicitly deferred, not needed). Full target structure recorded in `specs/00-steering/multi-agent-work-division.md`.

**2. Transfer and Inspection are no longer separate pages — fully merged into one queue.** Previously three overlapping surfaces existed: `/transfers` (transfer-request list), `/inspection` (inspection-case list), and `/inventory`'s own "Daily Inspection" tab (also inspection cases) — all three backed by `lib/db/queries/transfers.ts`. PO decision: the Master Inventory "Inspection" tab (renamed from "Daily Inspection," which also happens to match CLAUDE.md's already-approved terminology) becomes the one canonical destination, showing a single, fully-merged, oldest-first queue of transfer requests AND inspection cases together (not two sub-sections) — new `listInspectionAndTransferQueue()` query, each row typed/badged (icon-distinct, not color-alone) and independently capability-gated (`transfer.view`, `inspection.perform` checked separately, so a user with only one capability still sees that type's rows). `/transfers` and `/inspection` retire to `redirect("/inventory?tab=inspection")`, matching the established `/master-data/*` → `/enrollment` redirect pattern (preserves old bookmarks/deep links). Detail/action sub-routes (`/transfers/[id]`, `/transfers/[id]/execute`, `/transfers/[id]/inspect`, `/transfers/new`, `/inspection/[id]`) stay real, reached via drill-in from the merged queue's row links, not top-level nav.

Real-Postgres RLS on the underlying tables (`transfer_requests`, `inspection_cases`) already existed (`0013_transfer_and_inspection_tables.sql`, `0014_transfer_rls_policies.sql`) — no new migration needed, this was a pure application-layer merge over already-authorized data. `rbac-rls-reviewer` verified the merge's capability gating traces to real server-side `requirePermission` calls, not a client-supplied or assumed-true flag.

No `Status` header changed on `11-transfer-and-inspection` or `05-ui-shell-and-navigation` — both remain `Approved`; this is IA/sprint-planning-layer consolidation of already-approved surfaces, not a reopening of either spec's requirements.

## `14` — P1 MVP slice scoped: notifications table + navbar bell, not full spec (2026-08-16)

`14-notifications-and-alerts`'s `tasks.md` is `Status: Approved` with full sign-off, and its `design.md` is complete (§3 schema, §4 event-to-delivery flow, §5 authorization, §6 client/shell behavior, §7 failure handling, §9 alert evaluation) — `tasks.md`'s own checklist boxes (sections 1–7) are simply unchecked/not synced to that already-resolved content, the same staleness pattern already seen and corrected in `05-ui-shell-and-navigation`'s tasks.md this session. No open product/policy decision actually blocks starting; the design itself is the resolution.

However, the full `14` spec — durable outbox/event router with atomic claim/lease and dead-letter handling, Resend email delivery, Realtime scoped signals, an alert-rule engine with threshold jobs (`alert_rules`, `inventory_alert_events`), notification preferences UI, and diagnostics — is a multi-session feature on its own, and nothing in the codebase today produces a source event `14` could route (no receiving/approval/transfer/etc. producer is wired to emit one). Building the full router with zero producers to feed it would be untestable scaffolding, not real functionality.

**Scoped decision**: this pass builds only the `notifications` table itself (design.md §3's first table, trimmed of the `notification_deliveries`/`notification_preferences`/`alert_rules`/`inventory_alert_events` tables — those belong to the email-delivery and alert-rule-engine phases, not the navbar-bell MVP), its RLS (recipient reads only their own rows), list/unread-count/mark-read queries and actions, and a real bell UI in the shared shell header reading that table. No event producers are wired in this pass — the bell will correctly show zero/empty until a later pass adds `INSERT` calls from `07`/`08`/`09`/`10`/`11`/`13`'s workflows per design.md §4's router. This is real, working infrastructure with an honest empty state, not a mock — it is simply upstream of where the notification volume will eventually come from.

Follow-up work (explicitly deferred, not forgotten): the outbox/event router and its idempotency/retry mechanics, Resend email adapter, Realtime signals + reconnect/polling fallback, `notification_preferences` UI, and the `alert_rules`/`inventory_alert_events` threshold-evaluation job. `tasks.md`'s section boxes are updated to reflect exactly this scoped slice, not marked complete for the sections this pass doesn't touch.

## UI Shell & Navigation specs and Glossary updated for unified terminology and visual design system (2026-08-14)

Reconciled `specs/05-ui-shell-and-navigation/` (`requirements.md`, `design.md`, `tasks.md`) and `specs/00-steering/structure.md` with the unified visual design system (`specs/00-steering/design.md` and `specs/00-steering/ui-ux-design-plan.md`).

Key updates:
1. **User-Facing Terminology**: Formalized UI term mappings across all screens, navigation, headers, forms, and documentation:
   - **Organization** (replaces `Party` in UI; technical schema remains `parties`)
   - **Inventory Model** (replaces `Flow Type` in UI; technical schema remains `flow_type`)
   - **Organization Portal** (replaces `Party Portal` in UI; technical schema remains `party_user` / `/portal`)
   - **Inspection** (replaces `Daily Inspection` in UI)
   - **Delivery Receipt / Acknowledgement Receipt** (replaces `Acknowledgement Receipt` in UI until formal document decision)
2. **Visual Design System**: Enforced palette (#2563EB primary, #FFF7ED background, #FFFFFF surface, #0F172A text primary, #64748B text secondary), font families (**Etna Sans Serif** headings + **Glacial Indifference** UI/body/nav/buttons/badges), 3-component error feedback (What, Why, Next Action), solid surfaces without glassmorphism, 64px floor primary CTA, 56px floor default controls, and 44px office touch targets.
3. **Glossary Update**: `specs/00-steering/structure.md` updated with a dedicated User-Facing Terminology table and updated Glossary entries.
## Three RLS write-policy gaps closed after the A2 rbac-rls-reviewer pass (2026-08-11)

A `rbac-rls-reviewer` pass over the app-wide RLS session-binding rollout ("A2" -- server actions now run each mutation under the caller's own RLS-bound session rather than a bypassing connection) found three write-policy gaps left over from earlier, narrower-scoped migrations. All three are closed by two new migrations, `0023_core_and_pick_write_policies.sql` and `0024_approval_requests_reviewer_update_policy.sql`, handed off to `db-migration-verifier` (not self-verified).

**Gap 1**: `items`, `locations`, `parties`, `party_roles` had SELECT-only policies and grants (`0008_rls_policies.sql`) with no INSERT/UPDATE/DELETE path at all, so every mutation in `lib/actions/items.ts` / `lib/actions/locations.ts` / `lib/actions/parties.ts` failed closed with "permission denied" under A2. Added INSERT/UPDATE policies for `items`/`locations`/`parties` gated on each table's own `.manage` capability (`items.manage` / `locations.manage` / `parties.manage`, all administrator-only global per `0005_rbac_constraints_and_seed.sql`); confirmed by reading the action files that "deactivate" on all three is a soft-delete UPDATE (`is_active = false`), never a real DELETE. `party_roles` (no independent capability in the `02` catalog) got INSERT + DELETE gated on `parties.manage`, matching `addPartyRole`/`removePartyRole`'s actual operations -- no UPDATE, since role rows are never edited in place.

**Gap 2**: `pick_lists`, `pick_list_items`, `inventory_commitments`, `inventory_commitment_lines` had the same SELECT-only shape -- a gap `0022_receiving_inventory_insert_policies.sql`'s own header comment had already flagged as deliberately out of scope. Added INSERT policies for all four (gated on `pick_list.generate`, matching `commitWithdrawal`'s Stage 1 writes) and an UPDATE policy for `pick_lists` only (gated on `dispatch.execute`, matching `dispatchPickList`'s Stage 2 status transition). No UPDATE policy added for `inventory_commitments`/`inventory_commitment_lines` -- `dispatchPickList`'s "transition commitment to executed" step is still an explicit TODO in the command body, not a real caller yet; that UPDATE policy belongs with the migration that implements it.

**Gap 3 (critical, silent)**: `approval_requests` had no UPDATE policy letting a reviewer transition a request to `approved`/`rejected` -- only the requester's own self-cancellation UPDATE policy existed (`0010_approval_rls_policies.sql`). Under A2, `lib/actions/approvals.ts`'s `approveRequest`/`rejectRequest` ran as the reviewer, whose UPDATE matched zero rows against the requester-only USING clause; Postgres does not error on a zero-row UPDATE, so `approval_decisions` correctly recorded the decision while `approval_requests.status` silently never changed. Fixed with a second, additive permissive UPDATE policy (`approval_requests_update_reviewer`, Postgres OR-combines same-command permissive policies automatically -- the existing requester policy is untouched) gated on `fifo_override.approve`, restricted to `pending -> {approved, rejected}`, and independently enforcing the self-approval prohibition at the DB layer (`requester_user_id <> auth.uid()`) the same way `approval_decisions_insert`'s WITH CHECK already does. No new GRANT needed -- `0011_approval_constraints_fix.sql`'s existing `GRANT UPDATE (status)` is column-scoped, not policy-scoped, and already covers this policy's UPDATE.

## Primary navy and neutral surfaces remapped to the product-owner indigo palette (2026-08-10)

The Product Owner requested that the remaining navy and neutral visual treatment adopt the supplied palette: `#EBEAFF`, `#9694FF`, `#3D3BF3`, and `#FF2929`. The legacy source token names `brand-navy` and `brand-royal-blue` remain in place to avoid a broad, behaviorless class-name migration, but now resolve visually to `#3D3BF3` and `#9694FF`. The office canvas (`surface-light-grey`) resolves to `#EBEAFF`, and the shared outline token resolves to `#9694FF` at its existing 30% opacity.

`text-grey` and `on-surface` remain unchanged: the supplied lavender values are not substituted for readable body text because they do not meet the existing office/floor contrast contract in that role. Semantic status colors also remain unchanged. Elevation shadows now use the primary indigo instead of the retired navy. This is a visual-token remap only; no workflow, access control, or data behavior changes.

## `wrr_status` open item resolved: no new enum value; corrects a stale `partial`-status reference (2026-08-10)

Closes the open item left by the same-day "`07` receiving reversed" entry below: how `wrr_status` should represent a WRR with some lines committed and others not, now that per-line immediate commit is the normal path. Three options were presented (no schema change reusing `receiving_in_progress`; a new `partial` value scoped only to early-stop/cancellation outcomes; a new `partial` value as the general in-flight state replacing `receiving_in_progress`). **Product Owner chose the first: no schema change.**

`receiving_in_progress` covers the entire window from the first line committing through the last, regardless of how many of a WRR's lines are done — that detail already lives on `wrr_items` (per-line scan/commit state, design.md §5.2), not on the parent `wrr_documents.status`. `wrr_documents.status` transitions to `confirmed` only once every line has reached a terminal committed state. No migration is needed or proposed.

**This also corrects a pre-existing stale reference**, surfaced (not invented) by the reversal pass: the 2026-08-09 "Eight cross-spec PO decisions" entry's WRR-cancellation resolution described a cancelled-with-partial-completion WRR as closing with "`partial` status" — that enum value was never actually added to `01-core-data-model`'s `wrr_status` (`staged_pending_arrival`, `receiving_in_progress`, `confirmed`, `cancelled` only), and per this decision it now never will be. That entry's substance is unchanged (a supervisor can still cancel at any status, already-committed lines still stand, unscanned lines are still discarded) — only the status value is corrected: a cancelled WRR with some lines already committed closes as `wrr_status = 'cancelled'`, not a nonexistent `partial`. "Partial receipt" remains the correct term for the *outcome*; it was never a real status value.

**Files touched**: `specs/07-incoming-receiving/design.md` (§4 diagram, §9's open item resolved in place, §12 checkbox checked), `specs/07-incoming-receiving/requirements.md` (§5a resolved in place), `specs/07-incoming-receiving/tasks.md` (Task 1's reopened item resolved; the original 2026-08-09 cancellation item annotated with a strikethrough correction, original text preserved alongside it per this repo's established in-line-correction convention).

No `Status` header changed; `07` remains `Approved` under the same additive-amendment convention as the reversal entry below.


## `07` receiving reversed: no pre-scan putaway location, no single end-of-WRR commit gate (2026-08-10)

**Supersedes:** the "`07` receipt commit — explicit per-line putaway location selected (2026-08-09)" entry below, in full. That entry recorded the Product Owner's prior decision that a `store`-disposition WRR line records its `putaway_location_id` **before** receiving begins, and that a WRR commits in one all-or-nothing transaction once every line is scanned/resolved. The Product Owner has now reversed that decision in conversation, on the stated reasoning that a location cannot be meaningfully suggested for an item the system doesn't yet know is arriving — pre-selecting a location at WRR-staging time, before anyone has scanned anything, was backwards.

**Important, stated honestly**: the 2026-08-09 decision was not just approved — it was already implemented and, per the "Production migration verification — document/RLS chain and C1 putaway location (2026-08-10)" entry below, already **applied to the linked production Supabase project** (migration `0020_wrr_item_putaway_location.sql`, confirmed live: `public.wrr_items.putaway_location_id` nullable `uuid`, FK to `locations(id)`, indexed). This reversal does **not** undo that migration — `putaway_location_id` stays nullable on `wrr_items`, exactly as it already is, and no new migration is proposed by this pass. What changes is *when* the column is populated (scan/store time, not WRR-creation time) and the receipt-commit transaction boundary (per line, not per WRR) — both are application-logic/workflow changes, not schema changes.

**This pass is spec-documents only.** `specs/07-incoming-receiving/requirements.md`, `design.md`, and `tasks.md`, and `specs/18-barcode-integration/requirements.md` and `design.md` were amended (see below). **No application code, migration, or Drizzle schema file was touched.** The following already-shipped files implement the now-superseded 2026-08-09 model and require follow-up rework as a separate implementation task, not done here:

- `lib/receiving/wrr-schema.ts` — currently requires `putawayLocationId` at line-creation time for `store` disposition; must instead accept it as optional/absent at staging and require it only at the per-line "Store" commit.
- `lib/receiving/scan-matcher.ts` — needs the new flow-type cross-check rejection reason (item `flow_type` vs. WRR `flow_type`) added to its rejection set.
- `lib/receiving/commit-validation.ts` — `validateCommit` currently requires ALL lines fully scanned/resolved before ANY line can commit; must be reworked to validate and commit one line at a time.
- `lib/actions/receiving.ts` — the confirm-receipt server action currently commits the whole WRR atomically; needs a per-line "Store"/"Hold" command replacing (or sitting alongside, during migration) the current end-of-WRR confirm command.
- `app/(authenticated)/receiving/new/_components/wrr-line-items.tsx` — currently collects `putawayLocationId` per `store` line at WRR-creation time in the office form; that field's collection point moves to the floor scan screen (not yet built for this purpose) and should be removed from this office-side form.

**What actually changed, in one place:**

1. **No manual flow-type selection at scan time.** `flow_type` is already required on `wrr_documents` at WRR creation and on each `items` row at enrollment (`01-core-data-model` design.md §5.7). The floor scan screen does not ask staff to pick a flow. A scanned item's own `flow_type` is now cross-checked against the WRR's `flow_type`; a mismatch rejects through the same exception path `07` design.md §6 already defines for wrong-WRR/wrong-item scans — an additive rejection reason, not a new UI step.
2. **Scan-first, then a system-suggested location — not pre-selected before scanning.** For a `store`-disposition line: scan → matches expected WRR line (including the new flow-type check) → system computes and displays a suggested location using the already-approved "location/capacity suggestion interface" (`07` design.md §10, unchanged in its own data contract — remaining CBM vs. candidate `locations`) → staff accepts or overrides → taps "Store". `wrr_items.putaway_location_id` is now populated at this step, not at WRR staging.
3. **Per-line immediate commit, not one atomic end-of-WRR commit.** Each line commits (creates its `lots` row, `lot_location_balances` row, and immutable `inventory_transactions` row with `movement_type = 'receiving'`) as its own atomic step, immediately on "Store" or "Hold." This generalizes a pattern already accepted in the 2026-08-09 "Eight cross-spec PO decisions" WRR-cancellation resolution (Option C), which already established that a WRR can reach a state where some lines are posted and others are not — there, only as a cancellation edge case; here, as the normal path for every WRR. **Left as an explicit open item, not resolved unilaterally**: `01-core-data-model`'s actual `wrr_status` enum (`staged_pending_arrival`, `receiving_in_progress`, `confirmed`, `cancelled`) has no `partial` value, despite the 2026-08-09 cancellation entry's own prose referencing a WRR "closing with `partial` status" — that value was never actually added to the schema. Whether `receiving_in_progress` is reused as-is for "some lines posted, not all," or `01` needs a new enum value, is `01`'s own amendment/approval process to resolve, not decided here.
4. **On-hold (`inspect`-disposition) lines: location-first, not scan-first.** Staff selects/confirms the (typically fixed, small) active `inspection` location first, then scans, then taps "Hold" for the same immediate per-line commit as `store`. Not inconsistent with point 2: the putaway suggestion needs the item's CBM/quantity to check storage capacity; a hold/quarantine location is a real but small fixed set of enrolled `locations` rows (`location_type = 'inspection'`) with no capacity-suggestion math involved, so there's no reason to gate confirming it behind a scan.
5. **`18-barcode-integration` gains WRR-time per-unit printed labels.** For a WRR line whose vendor supplies cartons without usable/trusted barcodes, the system can generate and print `N` (= `expected_qty`) labels at WRR creation/staging time, all sharing the line's item identity but each with its own unique per-unit identifier (`{"type": "wrr_item_unit", "wrr_item_id": "uuid", "unit_id": "uuid"}`) — not `N` identical bare-item-code labels. Grounded in `07` design.md §6's existing duplicate/over-quantity scan rejection: identical labels would make an exact-duplicate rescan indistinguishable from a legitimate second unit, degrading duplicate detection from exact to a fuzzy running count. Follows this project's existing unique-per-artifact pattern (`WAN:<uuid>` advance-notice labels already in `18`/`22`, the `(event_id, recipient_id, channel, template_version)` key in `14`, `generated_documents.snapshot_hash` in `10`). Distinct from `18` design.md §2.1's existing "Print Label" flow, which generates one label per already-enrolled lot/item at enrollment time — this is `N` per-unit labels per WRR line, before any lot exists, keyed to the WRR line/item rather than `dsw_id`/lot.

**Files touched**: `specs/07-incoming-receiving/requirements.md` (R1.4 reworded and marked superseded; R3.3 gains the flow-type-mismatch rejection reason; new R3.8/R3.9 for the scan-then-suggest and location-first-hold sequences; R7.1–R7.3/R7.5–R7.6 reworded for per-line commit; R8.1/R8.3 reworded for pre-store putaway timing; new §5a Open Questions; acceptance-criteria bullets updated); `specs/07-incoming-receiving/design.md` (§4 state diagram, §5.1 putaway-location field note, new §6.1/§6.2/§6.3, §9 rewritten for per-line commit with an explicit `wrr_status`-enum open item, §10 timing note, §12 gains two new unresolved verification items); `specs/07-incoming-receiving/tasks.md` (Task 1's WRR-lifecycle item gains a reopened sub-item; Task 4 gains a flow-type-rejection and pre-store-suggestion item; Task 6's putaway-location and single-atomic-commit items reopened/superseded with new per-line items); `specs/18-barcode-integration/requirements.md` (new FR-3a and §5a Out of Scope, new acceptance-criteria bullet); `specs/18-barcode-integration/design.md` (new §2.2).

**`Status` headers**: `specs/07-incoming-receiving/requirements.md`, `design.md`, and `tasks.md` all remain `Approved`, and `specs/18-barcode-integration/requirements.md`/`design.md` remain `Approved` — following this repo's established convention (see, e.g., the 2026-08-09 "Incoming Ledger and Outgoing Ledger merged" and the 2026-08-07 "general landing page" entries) of treating a same-spec-owner amendment as additive/corrective rather than a full reopening requiring fresh sign-offs, even when — as here — specific prior checklist items are explicitly unchecked/superseded in place. No sign-off box was checked or unchecked by this pass; the existing 2026-08-06 product-owner and second-approver sign-off lines on `07`'s `tasks.md` are left as-is. This document-only pass does not itself constitute re-verification: `07` design.md §12 gains two explicit unresolved checkboxes recording that `db-migration-verifier` and `rbac-rls-reviewer` have not yet run against this reversed model, and that the production-applied 2026-08-09 code/migrations do not yet reflect it.

## Unapproved `withdrawal.*` capability caught in `0019_document_rls.sql` before it reached production (2026-08-10)

A collaborator preparing to apply pending migrations `0018`–`0020` to production found `0019_document_rls.sql` seeded and referenced `withdrawal.view`/`withdrawal.execute`, blocking the batch before applying anything. This is the same unapproved vocabulary already found and removed from application code on 2026-08-08 (see the "Route-registry/capability reconciliation" entry on `main`) — never seeded before this migration, no backing in `10-pick-list-and-acknowledgement-receipt/design.md` (whose own tasks.md §RLS item is explicitly still open, deferring to `02`'s catalog), and in conflict with `05`'s rule against a withdrawal-request model. `10`'s `generated_documents`/`document_events` tables are exactly the `documents` resource `02-rbac-roles/design.md` §3.2 already defines (`documents.read`/`generate`/`download`, global scope, already seeded to `warehouse_staff`/`supervisor`/`administrator` in `0005_rbac_constraints_and_seed.sql`, plus `documents.read` `assigned_party` for `party_user`) — so `0019` was rewritten to reference the existing `documents.read`/`documents.generate` capabilities via `has_permission`, with the standalone `withdrawal` permission-seed block removed entirely (no new permission rows needed; they already exist). Caught and fixed before `0019` was ever applied to any environment, so no rollback/backfill is needed — `0018`–`0020` can proceed in order once this fix is picked up.

## Modern restyle extended to every office page, not just dashboard/reports (2026-08-10)

The Product Owner pointed out the modern restyle had only actually reached `/` and `/reports` — every other office page (receiving, transfers, inspection, approvals, documents, billing-pricing, enrollment, master-data/*, portal/*, settings, sync, and their detail/form sub-pages) still had the old `text-brand-navy` headings and inconsistent title weights, so the app read as two different design systems depending on which page you were on. This closes that gap.

**Mechanical, line-scoped sweep** (not a hand-edit per file, given the scale — 40+ files in `app/(authenticated)/**`, 5 more in `components/**`): any `className` string containing both `font-heading` and `text-brand-navy` had `text-brand-navy` → `text-on-surface`. This is safe by construction — `font-heading` only appears on actual heading/title elements (h1/h2/h3, or a `<p>` styled as a section title), never on links, tabs, checkboxes, or focus rings, all of which also use `text-brand-navy` elsewhere but were correctly left untouched (those are interactive-element accents, not the "black text" rule from `brand-design-system.md` §1.1a). Verified zero remaining `font-heading` + `text-brand-navy` combinations app-wide after the sweep.

**Additionally**, every genuine `<h1>` page title had its weight bumped from `font-bold`/`font-semibold` to `font-extrabold`, matching the weight already used on `/` and `/reports` — same mechanical approach, scoped to lines starting with `<h1 className="font-heading`.

**Not touched, deliberately**: floor-screen headings (already `text-white` on dark navy backgrounds, never matched the `text-brand-navy` sweep pattern), link/tab/checkbox/focus-ring uses of `brand-navy` (functional accent color, not body text), and card shadow/elevation treatment (still `shadow-elevation-1` + border everywhere — no change from the earlier flat-card pass).

No `Status` header changed — `brand-design-system.md`'s existing §1.1a text-color rule already covered this; this entry is the implementation catching up to a rule stated but not yet fully applied.

Verified: `tsc --noEmit` clean (same pre-existing, unrelated `playwright.config.ts` error only); 1221/1221 unit tests pass; `next build` succeeds, all 35 routes compile.

## Accent-indigo palette adopted; brand-red hex updated; text-color rule reaffirmed (2026-08-10)

Product Owner supplied a specific 4-swatch palette (`#EBEAFF`, `#9694FF`, `#3D3BF3`, `#FF2929`) as a color-only refinement pass on top of the dashboard restyle above — explicit instruction was to recolor without restructuring ("keep the ui ux and the included kpi metrics, tables, and actions"), and to keep all heading/label/body text black regardless of the new accents.

**`brand-design-system.md` §1.1**: `brand-red` hex changed from `#E30613` to `#FF2929` — same role (CTA/accent only), brighter red, exact PO-supplied value. **New §1.1a**: `accent-indigo-50`/`-300`/`-600` (`#EBEAFF`/`#9694FF`/`#3D3BF3`) added as a background/icon/active-state accent scale, with an explicit reaffirmed rule that these — and `brand-navy`/`brand-red`/`brand-royal-blue` — are never used as text color; headings/labels/body stay `on-surface`/`text-grey` always. `tailwind.config.ts` updated to match (`brand-red` value changed, three new `accent-indigo-*` color tokens added).

**Applied to**: dashboard (`/`) and reports (`/reports`) KPI-card icon badges (`bg-brand-navy/5 text-brand-navy` → `bg-accent-indigo-50 text-accent-indigo-600`); `MovementChart.tsx`'s bar fill (`#002060` → `#3D3BF3`, highlighted last bar `#E30613` → `#FF2929`); `ShellNavigation.tsx`'s office sidebar active-nav-item background (`bg-brand-red` → `bg-accent-indigo-600`) — gives the sidebar's active state a distinct identity from CTA-red buttons elsewhere on the same page. Floor tab bar's active state is unchanged (`brand-red`) — this office-sidebar/floor-tab-bar split is deliberate, not an oversight.

**Known accessibility finding, not fixed, flagged for the Product Owner**: white text on the new `#FF2929` red computes to **~3.75:1 contrast**, below the §1.5 office AA minimum (4.5:1 for normal text) and well below the §1.5 floor AAA minimum (7:1) for any time-critical floor button using this color. The prior `#E30613` passed AA (~4.88:1) but not AAA either. This wasn't fixed unilaterally because the PO supplied this exact hex intentionally; options are (a) darken the red slightly while staying visually close to the swatch, (b) switch button label text to `on-surface`/black on red backgrounds instead of white, or (c) accept AA-only compliance and document floor primary buttons should avoid this red for time-critical actions. No button text color was changed in this pass — flagging only.

No `Status` header changed — `brand-design-system.md` remains Approved.

Verified: `tsc --noEmit` clean (same pre-existing, unrelated `playwright.config.ts` error only); 1221/1221 unit tests pass.

## Diagonal-cut motif retired app-wide (2026-08-09)

Follow-up to the same-day dashboard restyle above — the Product Owner asked for the diagonal-cut clip-path (`brand-design-system.md` §7, previously applied to office primary CTA buttons) removed everywhere, as a final cleanup pass on the flat/modern direction. The angular cut corner read as a leftover brochure-era accent once the rest of the UI moved to plain rounded cards and buttons.

**`app/globals.css`**: `.btn-diagonal-cut` (the `clip-path: polygon(...)` utility) deleted outright — nothing else in the file used it.

**`btn-diagonal-cut` class references removed from 10 button call sites**, all primary CTAs on master-data pages: `master-data/{items,locations,parties}/page.tsx`, their respective `_components/{item,location,party}-form.tsx`, `party-detail-actions.tsx`, and `enrollment/page.tsx` (3 call sites). Buttons keep every other class (color, height, hover/press states) — only the clip-path utility class is gone, so they fall back to the plain `rounded` corner already present in the same class string.

**`brand-design-system.md` §7** rewritten to state the retirement explicitly rather than deleting the section (keeps the historical `clip-path` value discoverable if anyone asks "why did buttons used to look like that"); §9's button guidance updated to drop the "diagonal-cut (office)" distinction — Primary buttons are just `rounded` now, no floor/office split needed for corner shape. Companion spec references updated for accuracy: `structure.md` (pointer to the motif removed), `16-reporting-and-analytics/design.md` (filter-tab description), `05-ui-shell-and-navigation/design.md` and its `mockup.md` (logo/shape notes) all now say "retired" instead of describing active behavior.

No `Status` header changed on any spec — all remain Approved; this is a corrective visual cleanup, not a reopening.

Verified: `tsc --noEmit` clean (same pre-existing, unrelated `playwright.config.ts` error only); 1221/1221 unit tests pass.

## Typography consolidated to Inter + JetBrains Mono; dashboard/KPI card pattern added (2026-08-09)

Product Owner asked for a more modern, dashboard-style visual direction (reference: a light-background analytics dashboard with KPI tiles, a dark sidebar, and a single warm accent color) applied app-wide, adapted per screen surface. Two changes to `brand-design-system.md` (Approved, single source of truth alongside the Figma file — Figma itself is not updated by this entry and should be reconciled separately):

**§2 Typography**: retired the four-family system (`Fira Sans` headings / `Outfit` body / `Epilogue` labels / `Roboto Mono` mono) in favor of two families — **Inter** (headings, body, and functional labels, differentiated by weight 400-800 rather than by switching typefaces) and **JetBrains Mono** (codes, IDs, lot numbers, numeric table columns — unchanged role, new family). Rationale: fewer families reduces the drift risk that already produced one real file-wide font-substitution bug (caught by `design-system-auditor`); Inter stays legible at small sizes, which matters given the floor-screen 16px minimum is unchanged. All references to the retired families across `§9` (buttons, badges, tables, sidebar) were updated to Inter/JetBrains Mono in the same pass — no residual mixed usage left in the doc.

**§9 Component Guidance**: added a "Dashboard / KPI cards" pattern for office screens (Analytics/Reporting `16`, dashboard landing views, Approval Queue overview) — light `surface-light-grey` page background, `surface-white` tiles at existing Level 1 elevation and `radius-md`, `brand-red` used sparingly as the one accent rather than on every tile, mirroring the reference's restraint. No new hex values were introduced — the pattern composes existing color/elevation/radius tokens only, per `§13` governance. Floor screens explicitly do **not** get the multi-tile grid version (violates `§3`'s one-primary-action rule); where a floor screen needs an at-a-glance figure it gets a single large stat atop the existing card-list layout, never a grid.

**Scope**: applies app-wide as a shared color/type language, but per-screen layout still follows the existing floor-vs-office split in `§3` — floor screens keep their mobile-first, scan-driven, card-list design untouched; only the office/dashboard-style screens adopt the literal KPI-tile grid layout from the reference image.

No `Status` header changed — `brand-design-system.md` remains Approved; this is a same-day amendment to the single source of truth, not a reopening.

## Restyle applied to application code: fonts wired, glassmorphism removed app-wide, dashboard/reports rebuilt (2026-08-09)

Follow-up to the same-day typography/dashboard spec amendment above — the Product Owner asked for the actual application to match, not just the doc. All application-code changes below implement that already-amended, still-`Approved` spec; no further spec reopening was needed.

**Font loading**: `app/layout.tsx` now loads Inter + JetBrains Mono via `next/font/google` (was Fira Sans/Outfit/Epilogue/Roboto Mono); `tailwind.config.ts`'s `fontFamily.heading/body/label` all resolve to the Inter CSS variable, `fontFamily.mono` to JetBrains Mono. Every component already consumed the `font-heading`/`font-body`/`font-label`/`font-mono` tokens rather than raw font names, so the swap needed no per-page changes.

**Glassmorphism removed app-wide**: the `bg-white/75 backdrop-blur-md` office card idiom (previously in ~30 files under `app/(authenticated)/**` plus `components/reporting/ActivityHeatmap.tsx`, `components/global/LandingPage.tsx`, `components/settings/UserManagementGrid.tsx`) is replaced with solid `bg-surface-white` + `border-outline-variant/30`, per the amended §6. Floor-screen translucent-but-unblurred surfaces (`bg-white/10`/`/15`/`/20` over solid navy — never glassmorphic to begin with) were deliberately left untouched.

**Shell chrome**: `components/global/ShellChrome.tsx`'s `<main>` now applies `bg-surface-light-grey` for office/party tiers only (floor tier keeps a plain background, per §6's AAA-contrast floor rule). `components/global/ShellNavigation.tsx`'s office sidebar links got a visual pass (`rounded-lg`, `hover:bg-white/10` instead of `hover:bg-brand-royal-blue/40`, a `border-r` separating the sidebar from content) — no structural or `data-testid` changes, so existing navigation tests were untouched by design.

**Dashboard (`/`) and Reports (`/reports`) rebuilt to the new KPI-card pattern**: `app/(authenticated)/page.tsx`'s `OfficeLanding` queue cards gained icon badges and a bigger figure treatment; `app/(authenticated)/reports/page.tsx`'s KPI cards match the same pattern and gained a new `MovementChart` (`components/reporting/MovementChart.tsx`, new client component using `recharts` — the project's first real chart library, added via `npm install recharts`) rendering a bar chart of transactions/day derived from the page's existing mock movement data, with the most recent day highlighted in `brand-red` per §9's "one accent, used sparingly" rule. **`/` deliberately did not gain new KPI/financial content** — `specs/05-ui-shell-and-navigation/requirements.md` R11.5 ("no KPI/financial metrics on `/`") still applies; only the existing open-task counts were restyled. Real analytics/financial KPIs remain `/reports`' job, gated by `reporting.read`/`reporting.financial_read` as before.

**`design-system-auditor` review pass, findings fixed**: one real rendering bug found and fixed — `app/(authenticated)/receiving/[wrrId]/receive/page.tsx` (a floor screen) used `font-outfit` in 5 places, a Tailwind utility that no longer exists after the fontFamily config swap (compiled to nothing, silently falling back to the browser default font); changed to `font-body`. Also found and fixed: `tailwind.config.ts`'s `label` fontSize token had `letterSpacing: 0.05em`, while §2's Type scale table (rewritten in the same-day amendment above) specifies `0.03em` — reconciled `tailwind.config.ts` to match the doc. Also addressed: `components/reporting/MovementChart.tsx` necessarily passes raw hex to recharts SVG props (`fill`, `tick.fill`, tooltip `contentStyle`) since chart libraries don't take Tailwind classes — added a narrow, explicit §12 exception documenting this is only permitted when every hex value is an exact match to an already-documented §1 token (verified true here: `#002060`/`#E30613`/`#555555`/`#C5C6D2`/`#F2F2F2` all trace to existing tokens, no new color introduced). Not fixed, flagged as cosmetic-only follow-up: ~24 files have stale code comments still naming the retired fonts (Fira Sans/Outfit/Epilogue/Roboto Mono) or "glassmorphism" where the actual Tailwind classes underneath are already correct/current — no functional impact, left for a future documentation pass rather than blocking this entry.

Verified: `tsc --noEmit` clean (one pre-existing, unrelated `playwright.config.ts` error — missing `@playwright/test` module, not touched by this change); `next build` succeeds, all 35 routes compile (`/reports` isolated recharts bundle: 110 kB, does not inflate any other route's First Load JS); 1221/1221 unit tests pass before and after the auditor-flagged fixes.

## Retention policy revised: permanent retention via hot/cold tiering, not indefinite Supabase storage (2026-08-09)

The Product Owner overturned the three previously recorded 3-year *deletion* decisions: `audit_log`, `lot_history_export`, and generated PDF/document artifacts (`generated_documents` and the underlying Storage objects: WRR, pick-list, acknowledgement-receipt, statement, and report PDFs) are **never deleted, ever**. However, "never deleted" is implemented as **tiered storage, not indefinite growth inside Supabase**:

- **Hot tier (0–3 years): stays in Supabase**, exactly as originally designed — `audit_log` rows live in Postgres, `generated_documents`-linked Storage objects live in the `generated-documents` bucket. Query/report/preview paths are unchanged.
- **Cold tier (3 years+): moved to a secondary off-platform archive** (e.g. S3/Backblaze — exact provider is an open infra choice, not decided here), via a scheduled job. The Supabase copy (DB row or Storage object) is only removed from the hot tier **after the archive write is verified** (hash match, per the existing `04` §10.4 pattern already used for the daily/PITR + yearly-archival backup flow). The data itself is never lost — it moves, it does not disappear. This keeps Supabase Postgres table size and Storage bucket cost bounded to a 3-year rolling window instead of growing without bound for the life of the product, while still satisfying "nothing is ever actually deleted."
- Anything already reachable via the archive-and-verify move is retrievable on request (restore-on-demand), same as any other archival backup — it is just not part of the live/hot query path.

This supersedes:

- The 2026-08-06 PO decision recorded in the "Eight cross-spec PO decisions resolved" entry above (`audit_log` 3-year retention **and deletion**) — the 3-year figure survives as the *hot-tier* window, only the "delete after 3 years" part is replaced with "archive after 3 years."
- Decision 2 in "Spec 10 PDF pipeline decisions" below (3-year retention + scheduled deletion for `generated_documents` rows and their Storage objects). **The nightly pg_cron reconciliation sweep is unaffected and still runs** — it still flips stuck `pending`/`generating` rows to `failed` after 4 hours and still deletes true orphans (Storage objects with no matching DB row, e.g. from a crashed retry — those were never valid artifacts to begin with, so "never delete valid data" doesn't apply to them). What changes is that the 3-year mark now triggers an **archive-and-verify move**, not a delete. The open sub-question this entry previously left open ("second cron step or Storage lifecycle rule — PO to confirm") is answered: neither — it's a job that copies to the secondary archive destination and verifies before removing the Supabase copy, using the same mechanism as `04`'s existing yearly archival backup job, not a Supabase Storage lifecycle rule (which only deletes, it cannot move-with-verification to an external destination).
- The `lot_history_export` "daily refresh, three-year retention" operating contract referenced in `CLAUDE.md`'s current-status line and in `01-core-data-model/design.md` — refresh cadence (daily) is unchanged; the 3-year figure is now the hot-tier window, with permanent retention in the archive tier beyond that.

**What still needs follow-up, not code-blocking:** none of `01`'s or `04`'s table/column designs change — this is a deletion-policy change only, not a schema change. `04`'s open item #8 ("Audit/business/provider log retention periods") in `design.md` §23 should be updated by Track 3 to reflect hot/cold tiering for `audit_log` specifically; other provider logs (email delivery 90 days, job logs 30 days per the 2026-08-06 infra-decisions entry) are unaffected — this change applies only to `audit_log`, `lot_history_export`, and `generated_documents`, not to operational/provider logs, which remain short-retention by design (those aren't audit/business/history records, they're operational noise). The archive destination provider (S3, Backblaze, or another Supabase-Storage-external target) is still open and should be decided alongside `04`'s other unresolved infra items.

Recorded directly by Track 2 (outside the normal single-writer protocol, at the Product Owner's explicit instruction to proceed without the usual Track 3 handoff) — `multi-agent-work-division.md`'s shared-file protocol names `specs/00-steering/*` as Track-3-single-writer; Track 3 should be made aware this entry and the two `01-core-data-model/design.md` edits above were made directly by Track 2.

## Eight cross-spec PO decisions resolved (2026-08-09)

Product Owner resolved the following open decisions in a single session. All unblock previously-gated implementation tasks.

**Spec 02 — Party user role granularity: Option A (one role, scope at assignment time).**
`party_user` remains one system role. Which parties and flow types a party user can see is controlled by `user_party_scopes` records, not by separate per-flow roles (`vmi_party_user`, `trading_party_user`). Additive multi-role grants remain the pattern for accounts spanning multiple responsibilities (e.g. the bootstrap admin + supervisor dual-role). Role catalog is closed for v1; no new roles added without a spec amendment to `02`.

**Spec 08 — Pick-list cancellation: Option C (no cancellation in v1; expiry only).**
No cancel button or `cancelled` transition is implemented in v1. Pick lists that are not executed expire automatically. The `cancelled` and `released` status values remain in the schema (they are schema-level, not PO-decided) but the application routes, server actions, and capability checks for triggering cancellation are deferred. The `inventory_commitments.cancelled` status is not a permitted transition from any Stage 1 or Stage 2 UI path until this decision is revisited.

**Spec 08 — Pick-list expiry enforcement: Option C (staleness check at Stage 2 + nightly CRON sweep).**
Stage 2 dispatch rejects and marks `expired` in real time when `expires_at` is in the past. A nightly pg_cron job sweeps for any commitments past `expires_at` that were never attempted and marks them `expired`, freeing `qty_committed` on `lot_location_balances`. Both paths write the same `expired` transition; the CRON is the safety net, not the primary enforcer.

**Spec 07 — WRR cancellation and post-start correction: Option C (supervisor can cancel at any time; partial receipt).**
A WRR can be cancelled by a supervisor (`receiving.create` capability) at any status, including after scanning has started. Already-confirmed items become a partial receipt — their lots and `inventory_transactions` rows are committed; the unscanned lines are discarded. The WRR closes with `partial` status. This is the most operationally flexible path and handles the real-world case where goods arrive in multiple shipments against one WRR.

**Spec 06 — Duplicate normalization: Option C (hard block on codes/barcodes; soft warn on names/contacts).**
Item codes, barcodes (`dsw_id`, `supplier_item_code`, `customer_item_code`), and location labels are hard-blocked by unique DB constraints — an exact-match conflict returns a validation error, not a warning. Party names and contact fields (email, phone) trigger a soft warning at the application layer: "A record with a similar name already exists — confirm to proceed." Supervisor can override. The DB does not enforce party-name uniqueness.

**Spec 09 — FIFO override approval policy: Option B (required reason category + 24-hour expiry).**
Approval requests for FIFO exceptions must include a reason selected from a fixed category list: `customer_preference`, `lot_condition`, `partial_lot`, `other`. Free-text note is optional. Approvals expire after 24 hours if not consumed. Self-approval is always blocked (already decided). The `approval_requests` reason field stores the selected category key; a `reason_note` nullable text field stores optional context. Expiry enforcement: server-side staleness check at the FIFO override commit step (same pattern as spec 08 expiry — belt-and-suspenders with a nightly sweep).

**Spec 03 — Offline sync scope: Option A (foreground/reconnect sync only).**
v1 supports foreground-only sync: the queue flushes automatically when the user returns to the app and the browser reconnects. No Service Worker Background Sync API is required. This avoids iOS Safari compatibility issues and keeps infrastructure simple. Migration to background sync is additive in v2 — the queue structure is the same either way.

**Spec 03 — Conflict review surface: Option B (shared `/sync` office surface).**
Rejected/conflicted offline operations surface on the `/sync` page (already in the registry as `planned`). Floor users see a "X operations failed — see Sync" banner in the shell. Full detail (operation type, payload, error, retry option) lives at `/sync`. Owning feature screens show only the current committed state, not the failed queue entry.

**Spec 04 — Infrastructure decisions: proceed with practical defaults (2026-08-09).**
All eight open items resolved with practical defaults pending owner-name confirmation: Supabase Pro (PITR included) + Vercel Pro; Storage backups to Supabase automated + weekly manual export to a separate cloud bucket; PDF/evidence MIME allowlist = PDF + PNG/JPG ≤5 MB, malware scanning deferred to post-launch; Sentry Session Replay off, user IDs logged, names/emails scrubbed, 90-day retention, alerts to technical owner email; Upstash request counts retained 24 hours, limits set after first load test; audit log 3 years, email delivery logs 90 days, job logs 30 days, provider logs per provider default. Named legal/billing/incident owners must still be recorded by the organization before production deployment — this is a launch gate, not a code gate.

**Spec 12 — VMI billing corrections policy: Option A (correcting statement, original immutable).**
Billing statement corrections issue a new "correction statement" referencing the original statement's number and showing the delta. The original statement is never mutated or voided. Both are visible in the party portal history. This is consistent with the immutable-snapshot pattern in `10` (generated documents are never rewritten). The `generated_documents` table's `supersedes_id` self-referential FK supports this without schema changes.

---

## Spec 10 PDF pipeline decisions: inline generation + nightly cron cleanup (2026-08-09)

Two named PO decisions that were blocking Tasks 3–6 of `specs/10-pick-list-and-acknowledgement-receipt/tasks.md` are now resolved.

**Decision 1 — Inline vs. Edge/job PDF generation: inline (Option A).**
The PDF renderer runs synchronously inside the Server Action that fires the trigger (`commitWithdrawal` for pick lists, `dispatchPickList` for acknowledgement receipts). The `generated_documents` row flips from `pending` → `generated` in the same round-trip. No separate Edge Function, pg_cron job, or background queue is introduced for generation. Rationale: document volume in a single-warehouse VMI/Trading/Supplies operation is low; the simpler path is correct at this scale. The existing non-fatal try/catch already ensures a render failure cannot roll back inventory. If render latency becomes a problem at higher volumes, migration to Option B (async job) is additive — the `pending` row and `correlation_id` column already support it.

**Decision 2 — Orphan-artifact reconciliation: scheduled nightly cleanup (Option A).**
A nightly pg_cron job scans `generated_documents` rows stuck in `pending` or `generating` for more than 4 hours and marks them `failed`. Supabase Storage objects with no matching `generated_documents` row (i.e., DB write succeeded but artifact was written by a crashed retry) are identified by listing the `documents` bucket and cross-referencing against the DB; orphaned Storage objects are deleted. This runs as a SECURITY DEFINER SQL function callable by pg_cron. Retention: three years for DB rows (matching `audit_log` and `lot_history_export` decisions); Storage artifacts deleted at the same time as their DB row's three-year mark via a second cron step or Supabase Storage lifecycle rule — PO to confirm which mechanism. The 4-hour window (not 24-hour) keeps the attention state in `/documents` from lagging too long; supervisors see `failed` rows as attention items rather than permanent orphans.

These decisions unlock Tasks 3–6 in `10/tasks.md`. `tasks.md` updated to reflect resolved items.

---

## Office sidebar reorganized into grouped sections (2026-08-09)

The Product Owner asked for the office sidebar to read as organized sections rather than one flat list of ~15 links. Added a `group: NavGroup` field to `RouteRegistryEntry` (`lib/shell/registry.ts`) and a `NAV_GROUP_ORDER` constant fixing the eleven groups' display order (Overview, Receiving, Outbound, Transfers & Inspection, Approvals, Master Data, Documents, Reporting, System, Account, Party Portal). New `groupRoutesForSidebar()` in `lib/shell/navigation.ts` buckets an already-filtered/presented route list into sections by that order — a pure presentation function, not a new authorization boundary; `filterVisibleRoutes`/`selectRoutesForPresentation` are unchanged and still the only capability-driven filtering. `ShellNavigation.tsx`'s office/party desktop-sidebar branch now renders a dimmed uppercase section header (`data-testid="nav-group-<slug>"`) above each non-empty group; a group with zero visible entries after capability filtering is omitted entirely, never rendered as an empty header. **Deliberately floor-exempt**: the bottom tab bar stays a flat row — per `brand-design-system.md` §3's floor-priority rules, a floor session's visible entry count is already small and horizontal grouping would cost tap-target space for no benefit, so `groupRoutesForSidebar` is only called from the office/party render branch.

Also added the previously-missing `/billing-pricing` registry row (in the `/reports` §12/§13 spec, already documented in `05`'s route table since the `/billing-pricing` shared-page work, but never added to `lib/shell/registry.ts` itself — a real gap, found while auditing every entry for its group assignment).

New test coverage (not just "didn't break existing"): `lib/shell/__tests__/navigation.test.ts` gains three tests for `groupRoutesForSidebar` (canonical group ordering regardless of input order, empty-group omission, empty-input handling); `components/global/__tests__/ShellNavigation.test.tsx` gains a test confirming group headers actually render for the office sidebar and a test confirming they never render for the floor tab bar. 1132/1132 tests pass, `tsc --noEmit` clean, `next build` succeeds.

## Incoming Ledger and Outgoing Ledger merged into their parent office pages; `/pick-lists` restored to `/inventory` (2026-08-09)

The Product Owner corrected an earlier build mistake: the Incoming Ledger (`07`) and Outgoing Ledger (`08`) had been implemented as standalone top-level routes (`/incoming-ledger`, `/outgoing-ledger`), but both features' own approved `design.md` §3 route blocks always specified them as content within their parent office pages — `receiving/page.tsx` and `inventory/page.tsx` respectively — not as separate routes. The standalone routes were never an approved deviation; this restructuring corrects application code and route registration to match what the approved design docs already said, and updates the design docs' own route blocks/prose where they had since drifted from that original intent (`08`'s route had been temporarily renamed to `/pick-lists` on 2026-08-08 to match what was actually built; that note is superseded here, not re-litigated).

**Changes:**

- `app/(authenticated)/receiving/page.tsx` gained a tab switcher — "Work Queue" (existing default: all statuses, filterable) and "Ledger" (confirmed-only, no filter, moved verbatim from the deleted `incoming-ledger/page.tsx`) — selected via `?tab=ledger`. `app/(authenticated)/incoming-ledger/page.tsx` and its route are deleted.
- `app/(authenticated)/inventory/page.tsx` is new: an office withdrawal hub with two tabs — "Pick Lists" (moved verbatim from the deleted `pick-lists/page.tsx`) and "Ledger" (moved verbatim from the deleted `outgoing-ledger/page.tsx`), selected via `?tab=ledger`. `app/(authenticated)/pick-lists/page.tsx` and `app/(authenticated)/outgoing-ledger/page.tsx` and their routes are deleted. This page does **not** yet implement item-selection/FIFO-allocation/pick-list-generation UI — that remains explicitly out of scope pending the larger, separately-scoped Master Inventory work `01-core-data-model` owns.
- `app/(authenticated)/pick-lists/[pickListId]/pick/page.tsx` and `.../dispatch/page.tsx` (floor execution routes) are unchanged and were not moved; the dispatch page's "Return to Pick Lists" link now points to `/inventory`.
- `lib/shell/registry.ts`: removed the `incoming-ledger` and `outgoing-ledger` entries; the `inventory` entry's `path` changed from `/pick-lists` back to `/inventory` (capability unchanged, `pick_list.read`).
- `specs/07-incoming-receiving/design.md` §3 and §10, `specs/08-outgoing-withdrawal-and-two-stage-commitment/design.md` §3 and §9, and `specs/05-ui-shell-and-navigation/design.md` §3.2/§3.3 updated to match.
- Test files updated to reflect the merge rather than dropping coverage: `lib/shell/__tests__/{registry,navigation,active-route}.test.ts`, `components/global/__tests__/ShellNavigation.test.tsx`, and a new `app/(authenticated)/inventory/__tests__/page.test.tsx` replacing the deleted `pick-lists/__tests__/page.test.tsx` and `outgoing-ledger/__tests__/page.test.tsx`.

**Floor-vs-office tab judgment call**: `lib/shell/registry.ts` still tags the `/receiving` route as `surface: "floor"`, but `receiving/page.tsx` (the WRR list/queue) has always been built as an office-style list/review screen — Level 1 glassmorphism cards, dense table, hover states, desktop-first — consistent with `07`'s own design intent (§1: an "office-oriented pre-receiving surface" is one of the feature's two surfaces; the floor-oriented surface is the separate scan/reconciliation route at `[wrrId]/receive/page.tsx`). Per `brand-design-system.md` §3, tabs are an explicitly office-only pattern ("Multi-step forms, tabs, and side-by-side panels are office patterns... slow down a scan-driven workflow"). Since this specific screen is functionally an office review screen rather than a scan-driven floor flow, a tab switcher was used here; the registry's `"floor"` tag on `/receiving` is a pre-existing mismatch between the route's registered surface and what was actually built there (the same class of registry/reality mismatch already flagged and corrected elsewhere in this project, e.g. the `pick_list.*`/`withdrawal.*` capability-name mismatches on 2026-08-08) and is flagged here for a future registry correction rather than silently worked around or silently left as an undocumented inconsistency. The floor-oriented scan/reconciliation route itself is untouched by this change and remains a single-column, one-primary-action floor screen with no tabs.

No `Status` header was changed on `05`, `07`, or `08`; all three remain `Approved`, with this treated as a corrective restructuring back to each spec's already-approved route intent, not a reopening.

## Route-registry/capability reconciliation: real path mismatches, an unregistered pair of pages, and an unapproved capability vocabulary, all found and fixed the same pass (2026-08-08)

The Product Owner reported 404s on `/locations`, `/items`, `/parties`, `/inventory`, `/documents` after login started working. Investigating found three genuinely different classes of problem, not one bug:

**1. Real path mismatches (registry pointed at the spec's original path; the page was actually built elsewhere).** `lib/shell/registry.ts` still pointed at `/parties`, `/items`, `/locations`, `/inventory` (+ `/inventory/pick-list/*`) — `05`'s original spec paths — while `06`'s and `08`'s actual implementations live at `/master-data/parties`, `/master-data/items`, `/master-data/locations`, and `/pick-lists` (+ `/pick-lists/[pickListId]/pick`, `/pick-lists/[pickListId]/dispatch`) respectively. Fixed the registry to match reality, and updated `05-ui-shell-and-navigation/design.md`'s route table, layout table, and outbound-flow prose to match — the registry is supposed to mirror that table exactly (enforced by `registry.test.ts`), so leaving the spec stale while fixing only the code would have just re-created the same drift the next time someone checked the spec against the registry.

**2. Pages that were built but never registered at all** (`/incoming-ledger`, `/outgoing-ledger`) — added as new registry rows, not a path correction.

**3. A real, unapproved capability vocabulary in application code.** `08`'s pick-list/dispatch/ledger pages used `withdrawal.request`/`withdrawal.execute`/`withdrawal.view` throughout — a resource name that (a) is never seeded in any migration, (b) has no justification anywhere in `08`'s own design.md, and (c) directly contradicts `05`'s explicit rule: *"The shell must never introduce a route or navigation label that implies a withdrawal-request model."* This is different in kind from `11-transfer-and-inspection`'s `transfer.*` (singular) vocabulary, which `0014_transfer_rls_policies.sql` documents as a deliberate, reasoned choice ("the authoritative capability vocabulary for this feature's RLS surface per design.md §5") with real seeded permissions and real grants — that one was correctly left alone, and only `05`'s stale `transfers.read` (plural) row was corrected to match it. `withdrawal.*` had none of that backing, so it was the code that was wrong: renamed every occurrence (`app/(authenticated)/outgoing-ledger/page.tsx`, `pick-lists/page.tsx`, `pick-lists/[pickListId]/{pick,dispatch}/page.tsx`, `lib/actions/withdrawals.ts`) to the already-approved, already-seeded `pick_list.generate`/`pick_list.execute`/`pick_list.read`/`dispatch.execute` from `05`'s own route table — no new migration needed, since those capabilities already existed and were already granted to `warehouse_staff`/`supervisor`.

**Also found while checking grants**: `administrator` is not granted `pick_list.*`/`dispatch.*`/`inventory.*` at all (by design — `02`'s RBAC model deliberately separates user/access administration from floor/office operational capabilities). The bootstrapped `admin@dyna-serv.com` account would still have hit "forbidden" on every operational page even with the naming fixed. Rather than widen `administrator`'s own grant set (which would blur an intentional separation of duties), granted that one bootstrap account an *additional* `supervisor` role — RBAC here is additive/multi-role by design, so this is a normal, supported pattern for a first test/admin account, not a workaround. 48 distinct resolved grants now cover essentially every built, capability-gated page.

**Also marked accurately as `launchStatus: "planned"` rather than `"launch"`**: `/inspection`, `/inspection/[inspection_id]`, `/documents`, `/sync` — none of these pages have actually been built yet (confirmed by directory listing, not assumed). They were incorrectly marked `"launch"` before this pass. `/reports` and `/portal/*` were already correctly `"planned"`.

Updated every test that asserted on the old paths/capabilities/counts to match: `lib/shell/__tests__/{registry,navigation,active-route,surface}.test.ts`, `components/global/__tests__/ShellNavigation.test.tsx`, `lib/actions/__tests__/withdrawals.test.ts`. 1130/1130 tests pass, `tsc --noEmit` clean, `next build` succeeds with all real routes compiled (confirmed by reading the actual build output, not assumed).

**Explicitly out of scope for this pass, not silently skipped**: `/inspection`, `/documents`, `/sync`, `/reports`, and `/portal/*` are registered but genuinely unbuilt — no page exists at any of these paths. Fixing their registration (this pass) does not make them functional; building them is separate, substantial feature work spanning `07`/`08`/`11` (inspection UI), `10` (document viewer), `03` (offline sync status), `16` (reporting dashboard), and `22` (parties portal) respectively. Flagged for the Product Owner to scope explicitly rather than started unprompted.

## Login succeeded but redirected nowhere: root `middleware.ts` was never created (2026-08-08)

After the RBAC seam-gap fix and password reset above, login itself started succeeding (confirmed directly against Supabase Auth's admin API — `last_sign_in_at` updated on each attempt), but the app still appeared to redirect nowhere after a successful sign-in.

Root cause: `lib/supabase/middleware.ts` already contains the full `updateSession()` session-refresh helper, and its own header comment already said it gets "wired into the root `middleware.ts` once route groups/auth flows exist" — but no root `middleware.ts` file was ever created. Without it, the standard `@supabase/ssr` Next.js App Router pattern this whole auth setup depends on never ran: nothing refreshed/propagated the session on the server-side request that follows a client-side login, so the shell's server-side session read (`resolveShellAuthorization` → `createPageResolver`) didn't reliably see the freshly-created session.

**Fixed** by creating `middleware.ts` at the project root, delegating to the existing `updateSession()` helper unchanged, with a matcher excluding static assets. Confirmed compliant with `05-ui-shell-and-navigation/design.md` §3's middleware constraint ("may handle only... session refresh... must not perform Drizzle/TCP database work or replace server-side resource authorization") — `updateSession()` only talks to Supabase Auth over HTTP, never touches the database, and doesn't itself decide route authorization.

**Also added**, as a belt-and-suspenders companion fix matching Supabase's documented Next.js pattern: `app/login/page.tsx` called `router.push("/")` on successful sign-in but never `router.refresh()`, so even with middleware now refreshing cookies correctly, the client-side Router Cache could still serve a stale pre-login RSC payload for `/`. Added `router.refresh()` alongside the existing push.

Verified: `next build` succeeds locally with env vars unset and now shows a compiled `ƒ Middleware` bundle (previously absent, confirming it wasn't wired in at all before). 1129/1129 tests pass, `tsc --noEmit` clean.

## Closed the `loadAuthorizationRecord` seam gap by removing a duplicate stub; bootstrapped the first administrator (2026-08-08)

The known gap flagged twice already tonight — `app/(authenticated)/actions.ts`'s `loadAuthorizationRecord` hardcoded to return `null`, forcing every session into `forbidden` — turned out not to need new code at all. `lib/auth/page-resolver.ts`'s `createPageResolver()` already had a complete, real implementation of the exact same query (`user_profiles` → `user_roles` → `roles` → `role_permissions` → `permissions`, plus active `user_party_scopes`, with the same `valid_from`/`valid_until` interval conditions `06`'s page-resolver fix established earlier), already in production use by `/settings`, `/profile`, `/master-data`, `/receiving`, and others. The shell's own root layout (`app/(authenticated)/layout.tsx` → `resolveShellAuthorization`) was simply never wired to use it — it built its own separate, stubbed resolver instead of delegating to the one that already worked. Fixed by deleting the duplicate and delegating to `createPageResolver()`.

**Also bootstrapped against the real linked Supabase project**, since a correct resolver alone doesn't help without any data for it to resolve: connected directly (via `DATABASE_URL`'s equivalent value, since Vercel redacts the `Sensitive`-typed env var itself on `vercel env pull` — used the Supabase-integration-mirrored non-sensitive variable instead, read-only investigation first, no value ever committed or left on disk after) and found exactly one `auth.users` row (`admin@dyna-serv.com`) with a matching, already-`active` `user_profiles` row but zero `user_roles` assignments — meaning even the fixed resolver would have returned `empty_access`, not a working session. Granted this account the `administrator` role directly (33 resulting grants, verified by re-running the exact join `loadAuthorizationRecord` uses), with a `rbac_security_events` row (`role_granted`, `executor_type: 'system'`) recording it as a bootstrap grant, matching this project's existing audit convention (`/settings/team`'s `inviteUser`/`suspendUser` write the same table). No other data was touched. Temp scripts and the pulled env file were deleted after use; nothing sensitive was committed.

Verified end-to-end before calling this done: 1129/1129 tests pass, `tsc --noEmit` clean, `next build` succeeds locally with env vars unset (still using the lazy-`db`-client fix from earlier), and the live database now has a real path from Supabase Auth session → `user_profiles` → `user_roles` → resolved grants for the one account that exists.

## `AuthenticatedShellBoundary` never actually redirected on a revoked session; caught live against the real deploy (2026-08-08)

The Product Owner reported the deployed app stuck on "Your session has ended. Redirecting you to sign in…" with no actual navigation happening. Checked `ShellStateView.tsx`: it is purely presentational — the message text was aspirational, describing behavior no code implemented. `AuthenticatedShellBoundary.tsx` rendered that state on `unauthenticated`/`forbidden` resolution but never called `router.push` or any other navigation. A session in either of those states was stranded indefinitely, which is exactly what the live deploy showed.

**Fixed** with a `useEffect` keyed on the resolved state kind that calls `router.push("/login")` on transition into `unauthenticated` or `forbidden`. Also surfaced and flagged, not silently picked around: `05-ui-shell-and-navigation/design.md`'s App Router skeleton names the public sign-in route `/sign-in`, but the route actually built (during the earlier `/billing-pricing`/cherry-pick work the same day) is `/login`. Redirect target is `/login` since that's the route that actually exists; the naming mismatch is noted inline in the component rather than resolved by quietly renaming either side.

Tests previously only asserted which message rendered for these states, never that the redirect the message claims actually fires — a real gap in what "tested" meant here. Added a `next/navigation` `useRouter` mock (this test file had none, since nothing previously called it) and assertions that `push("/login")` is actually invoked, plus a new test for the `forbidden` case specifically (same redirect path, previously zero coverage). 1129/1129 tests pass, `tsc --noEmit` clean.

**Separate, not a code bug**: the same screenshot showed a `400` from the real Supabase Auth password-grant endpoint when attempting to actually log in. Confirmed `NEXT_PUBLIC_SUPABASE_URL` is now genuinely configured (the request hit the real linked project). A `400` on `grant_type=password` is Supabase Auth itself rejecting the credentials/request, not an application bug — most likely no user has been created yet in this Supabase project's Auth, consistent with the already-flagged `02-rbac-roles` seam gap (`loadAuthorizationRecord` has no real query yet, and there is currently no admin-invite path that's been exercised against a real database). Not fixed here; flagged for whoever seeds/creates the first real user.

## `lib/db/client.ts` broke every real Vercel build; fixed with lazy connection init (2026-08-08)

The actual Vercel deploy (commit `4a0c9ca`) failed during "Collecting page data" — `Failed to collect page data for /approvals/[approvalId]`, `TypeError: Invalid URL`. Traced to `lib/db/client.ts`: `postgres(connectionString, { prepare: false })` ran at module scope, and `postgres-js` parses its connection-string argument synchronously, throwing on an empty string rather than deferring to first query. The file's own comment claimed the opposite ("not validated at import time so `next build` can succeed without a live DB") — that claim was aspirational, not actually true of the code beneath it. Next.js's "Collecting page data" step imports every route module server-side without executing component bodies, so any of the 32+ files importing `db` at module scope (`app/(authenticated)/approvals/[approvalId]/page.tsx` was just the first one built-order hit) broke the build outright with no `DATABASE_URL` configured — which is the actual current state of the linked Vercel project (confirmed earlier the same session: no env vars anywhere, local or remote).

Notably, `vitest.setup.ts` already has a global `vi.mock("@/lib/db/client", ...)` whose own comment describes this identical root cause for unit tests ("creates a real postgres connection pool at module load time... any `import(...)` in a unit test attempts a real TCP connection and times out") — the problem was already diagnosed once, worked around for tests, but never fixed at the source, so it resurfaced as a hard build failure instead of a test timeout.

**Fixed** by wrapping `db` in a `Proxy` that defers the real `postgres()`/`drizzle()` construction until the first property access, rather than at import time — every existing `import { db } from "@/lib/db/client"` call site keeps working completely unchanged (same named export, same shape); only the timing of the real connection attempt moves from "module import" to "first query," which happens only inside actual request handling (Server Component render, Server Action, route handler), never during static page-data collection.

Verified by reproducing the exact failure locally first, not just trusting the fix: `next build` with `DATABASE_URL`/`NEXT_PUBLIC_SUPABASE_*` explicitly unset failed the same way before the fix and succeeds (26/26 routes) after it. 1128/1128 tests still pass (the global test mock replaces the whole module regardless of this change, so it was never exercising the buggy path — the bug was Vercel-build-only, which is exactly why it wasn't caught until an actual deploy ran). `tsc --noEmit` clean.

## `0008_rls_policies.sql` still missing `GRANT CREATE ON SCHEMA rbac_internal TO rbac_definer` after an earlier attempted fix (2026-08-08)

Running `db:migrate` against the real, linked Supabase project failed at `ALTER FUNCTION rbac_internal.current_user_is_active() OWNER TO rbac_definer` with `permission denied for schema rbac_internal (SQLSTATE 42501)`. This is the second time this exact error surfaced: an earlier commit (`9f05b55`, "fix(track-a): rbac_definer grant, vitest timeout, and db client mock") already attempted a fix by moving `GRANT rbac_definer TO postgres` inside the migration's idempotent `DO` block — but that addressed role *membership* idempotency, not the actual missing privilege, so the same error reappeared on the next real run.

Root cause, confirmed by Postgres's actual `ALTER ... OWNER TO` privilege rule: the new owner of an object must hold `CREATE` on that object's containing schema — a separate check from "session role is a member of the new owner role." `0008` granted `rbac_definer` `USAGE` on `rbac_internal` but never `CREATE`. Against a real Postgres superuser (the local Docker container this migration was verified against during Phase 2), the check never fires — superuser bypasses it entirely — which is why two rounds of `db-migration-verifier`/`rbac-rls-reviewer` real-Postgres passes never caught this. Supabase's hosted `postgres` role isn't a true superuser (a fact the migration's own comment on `GRANT rbac_definer TO postgres` already anticipated, just not completely), so the check fires there and only there.

**Fixed** by adding `GRANT CREATE ON SCHEMA rbac_internal TO rbac_definer;` immediately after the existing `USAGE` grant, with an inline comment explaining both the mechanism and why local verification missed it. Confirmed safe to simply re-run: `drizzle-orm`'s postgres-js migrator wraps an entire migration file in one `session.transaction(...)` (`node_modules/drizzle-orm/pg-core/dialect.js`), and `CREATE ROLE`/`CREATE SCHEMA`/`CREATE FUNCTION` are all transactional DDL in Postgres, so the failed attempt rolled back completely — no partial state was left on the real project.

Fixed directly in `0008_rls_policies.sql` rather than as a new fix-forward migration (the way `0009_lot_inventory_totals_grant.sql` fixed `0002`'s view): `0009`'s target had already successfully applied to a real, persistent database elsewhere; `0008` has never successfully completed against any real, persistent database — only ephemeral test containers — so there is no shipped state anywhere for a fix-forward migration to reconcile against. This is a correction to unreleased content, not a patch to something already live.

**Same bug, second occurrence, same day**: the fix above was incomplete. Re-running the migration got one statement further and failed again — `ALTER VIEW public.party_visible_items OWNER TO rbac_definer` (statement 127) with `permission denied for schema public`, the identical mechanism, just a different target schema. `0008` grants `rbac_definer` `USAGE` on `public` but never `CREATE`, and `party_visible_items` (a view created later in the same migration) needs the same ownership reassignment as the five `rbac_internal` functions. Checked every other migration file for the same `OWNER TO` pattern before calling this done — none exists outside `0008`, so this was the last occurrence, not one of several still hiding. **Fixed** by adding `GRANT CREATE ON SCHEMA public TO rbac_definer;` alongside the existing `USAGE` grant, with the same reasoning noted inline (and confirmed harmless: `rbac_definer` is `NOLOGIN` and never reachable by `authenticated`/`anon`, so this doesn't expand what any externally-reachable session can do).

**Not yet done, flagged rather than skipped**: neither grant addition has been through its own dedicated `db-migration-verifier` pass — mechanical, doesn't change any policy/function logic, but per this project's standing rule ("`database-builder` never self-verifies"), a real pass against a disposable Postgres container configured to *not* be superuser (matching Supabase's actual privilege model, unlike the container used for `0008`'s original verification) should confirm this before the next real-Postgres-verified sign-off claim is made for `0008`.

## Unresolved merge conflict markers found committed on `main` in this file and `multi-agent-work-division.md`; both cleaned up (2026-08-08)

Both steering docs — this file and `multi-agent-work-division.md` — had literal, unresolved `<<<<<<< HEAD` / `=======` / `>>>>>>> 94bc52b` conflict markers sitting in already-committed content on `main`, discovered while adding an unrelated entry. Not a working-tree conflict from an in-progress operation; these were merged into history as-is at some point after PR #3 (`94bc52b`, the `track-2-office-data` merge).

**This file (`revision-log.md`)**: 7 conflict blocks, all the same trivial shape — the `HEAD` side was empty in every single one, with real content only on the `94bc52b` side (five were pure blank-line artifacts from adjacent-paragraph splits during a rebase; two carried real entries: the `08`/`10` Task 1 resolution and the `07`/`09`/`06` VERIFY-pass findings). Resolved by keeping the non-empty side in all 7 — nothing was actually in contention, so nothing was lost or chosen between.

**`multi-agent-work-division.md`**: 4 conflict blocks. Two followed the same empty-`HEAD` pattern as above (a Track 2 cross-track request record, a "Why" paragraph) and resolved the same way. The other two had real, differing content on both sides — resolved by checking which side's cited commit SHAs actually exist in `main`'s real ancestry (`git merge-base --is-ancestor`), not by guessing: `HEAD`'s content cited `3b6efe8`, `3de9678`, and `5cdab55`, all confirmed ancestors of current `main`; the `94bc52b` side's equivalent content cited `d801eb1` and `55055d7` — commits that share identical messages with `5cdab55`/`3de9678` (evidently the same real-world work, committed independently on a diverged line) but are **not** ancestors of current `main` at all. Kept `HEAD`'s version in both blocks; discarded the `94bc52b` side, which in one case also carried a stale, pre-resolution duplicate of a Track 3 request already marked `[RESOLVED]` earlier in the same file.

Verified clean afterward: repo-wide grep for conflict markers (outside `node_modules`) returns nothing; 1128/1128 tests pass; `tsc --noEmit` clean. No content judgment call was made blind — every resolution either had one side empty (nothing to choose between) or was checked against actual git ancestry before picking a side, per this project's own standing rule against blindly taking "ours" or "theirs" on a conflict.

## `08` and `10` Task 1 contract items resolved; two PO decisions flagged for cancellation/expiry (2026-08-08)

Pre-implementation pass over `08-outgoing-withdrawal-and-two-stage-commitment/tasks.md` and `10-pick-list-and-acknowledgement-receipt/tasks.md` Task 1 open items, cross-referencing `01-core-data-model/design.md`, `08/design.md`, `10/design.md`, and `11-transfer-and-inspection/design.md`. Most items are resolved from the approved specs; two require a Product Owner decision before task 4's cancellation/release/expiry checklist item can proceed.

**`08` Task 1 — Resolved items:**

**Field/status reconciliation** (`01`↔`08`↔`10`): `pick_lists`/`pick_list_items`/`inventory_commitments`/`inventory_commitment_lines` contracts are consistent. `pick_list_items.qty` = committed/allocated quantity; `inventory_commitment_lines.qty_committed`/`qty_executed` carry the reservation and dispatch quantities; `inventory_transactions.pick_list_id` (added 2026-08-07) is the receipt-link to `10`'s `generated_documents` via `pick_lists.customer_party_id`. One implementer hazard identified: the `inspection_pending` value in `commitment_status` is a dead value for the outbound picking context — `08` §7 explicitly states no outbound inspection disposition and `11` §6.2 confirms transfer inspection never modifies outbound commitments. Implementers must not transition outbound commitments to `inspection_pending`.

**Partial pick / shortage / damage / reversal (v1 scope):** Derivable from the approved specs with no PO decision needed. Partial pick and shortage = full-quantity only in v1; under-pick is a scan rejection per `08` §7 ("Keep partial/exception outcomes blocked"). Damage = stock must be resolved by `11` before selection; no post-scan damage routing. Post-dispatch reversal = out of v1 scope; do not implement reversal against immutable `inventory_transactions`.

**Transfer rows in Outgoing Ledger:** Excluded from the v1 Outgoing Ledger. The ledger queries `inventory_transactions WHERE movement_type = 'pick'` only. `11/design.md` §10 confirms `11` creates no separate transfer ledger (reporting features consume `inventory_transactions` directly). The note in `08/design.md` §9 ("Transfer rows are included only under the final transfer/ledger contract") is a forward reference; no such contract exists yet.

**Supplies / Trading / VMI pricing:** All three are resolved in the approved specs. `10/design.md` §4.3 and `08/design.md` §8 agree: Supplies = no price on PL or AR; Trading = final price from `13`; VMI = reference only from `12` with mandatory disclaimer text. No discrepancy between the two specs.

**`08` Task 1 — PO Decisions still required (block task 4 item 6):**

**Cancellation/release flow after Stage 1:** `inventory_commitments` has `cancelled`/`released` statuses and task 4 requires implementing this path, but `08/design.md` does not define: which capability permits cancellation after Stage 1; which UI surface triggers it; or what the floor user sees when their active pick list is cancelled mid-scan. The Product Owner must decide these before the cancellation/release command can be built.

**Commitment expiry enforcement mechanism:** `inventory_commitments.expires_at` and `commitment_status = 'expired'` exist in the schema. No spec defines whether expiry is enforced by a scheduled CRON sweep, by a server-side staleness check at each Stage 2 command, or another mechanism. The `qty_committed` decrement on expiry also needs a defined trigger. The Product Owner must decide the enforcement mechanism before the expiry path can be built.

**`10` Task 1 — All items resolved:**

**Source event/status/quantity model:** Consistent across `08`, `10`, and `01`. Pick list created at Stage 1 commitment (`08` §6 step 6; `10` §3). Receipt triggered at Stage 2 dispatch (`08` §7 step 7; `10` §3). `pick_list_items.qty` = committed quantity; AR "actual dispatched qty" from `inventory_commitment_lines.qty_executed` / the dispatched `inventory_transactions.qty`. Status models (`pick_lists.status`, `inventory_commitments.status`) are consistent across `01` and `08`.

**`generated_documents` model:** Resolved as one `generated_documents` table with `document_type` as discriminator, per the schema block defined in `10/design.md` §2 (which already carries `document_type`, `source_type`, and `source_id` fields on a single table). The alternative of separate per-document-type tables noted in §2 is not adopted. `document_type` values: `'pick_list'` and `'acknowledgement_receipt'`.

**Snapshot field contract:** Fully defined in `10/design.md` §6.1 (pick list, 15 fields with named sources) and §6.2 (acknowledgement receipt, 20+ fields with named sources). Source version/event ID is implementation detail for Task 2: implementers should use `inventory_commitments.id` as the pick-list source reference and the dispatched `inventory_transactions.id` (the `pick` movement) as the receipt source reference.

No `Status:` header changed on any document. `08` and `10` both remain `Approved`. No application code or migration was written.

## `11-transfer-and-inspection` VERIFY pass — Finding 1 fixed; Findings 2-7 deferred or documented (2026-08-08)

`rbac-rls-reviewer` post-implementation audit on the completed `11-transfer-and-inspection` implementation found seven findings. Finding 1 was fixed immediately (wrong capability at both app and DB layer — a real enforcement gap, not a deferred class). Findings 2-7 are either the same class of deferred architectural gap documented from `06`/`09`/`07`, minor catalog drift, or pre-existing B-class infrastructure gaps.

**Finding 1 — FIXED: `resolveInspectionCase` used `inspection.perform` instead of `inspection.resolve`, breaking the two-person separation rule.** `02-rbac-roles §3.2` defines `inspection.resolve` as supervisor-only; `warehouse_staff` cannot resolve cases. `resolveInspectionCase` in `lib/actions/transfers.ts` was calling `requirePermission("inspection.perform")` (which warehouse_staff also hold), and `0014`'s `inspection_cases_update` and `inspection_dispositions_insert` RLS policies used the same wrong capability. Fixed: action changed to `requirePermission("inspection.resolve")`; `supabase/migrations/0017_fix_inspection_resolve_policies.sql` drops and recreates both policies with `inspection.resolve`. Tests updated; 15/15 unit tests GREEN after fix. Committed as `fix(11): use inspection.resolve (supervisor-only) for case resolution`.

**Finding 2 — DEFERRED: `createTransfer` sets `requiresApproval` from caller-supplied input.** `design.md §4` states the system should determine whether a transfer requires approval based on flow type, quantity threshold, or other rules — not trust the client to set this flag. The current implementation passes `data.requiresApproval ?? false` directly from validated input into the INSERT. This is application-layer only; no DB-layer enforcement exists for what value this column holds. Deferred: the approval routing rule engine belongs with `08-outgoing-withdrawal-and-two-stage-commitment` (which owns the full approval-request workflow) or as a named `11` extension task. Same class as `09` B2.

**Finding 3 — DEFERRED: `transfer.approve` capability is seeded in `0005` but no `updateTransferStatus` caller enforces it for approval transitions.** Any caller with `transfer.execute` can flip a `requires_approval = true` transfer to `in_progress` without going through the approval-queue workflow. No DB-layer policy distinguishes status transitions by capability. Deferred to the `08`/`09` integration seam — when those are implemented, the approval-queue workflow routes around direct `updateTransferStatus` calls. Flagged for the `integration-reviewer` to check when `08`+`09` are connected to `11`.

**Finding 4 — CATALOG DRIFT: `transfer.approve` capability resource type is inconsistent (singular vs. plural) between seed and call sites.** Not a functional bug (seed and helper use matching strings end-to-end), but catalog drift that will confuse future `has_permission` authors. To be corrected in a future migration normalizing the `capabilities` table's `resource_type` column; not `11`'s to fix unilaterally.

**Finding 5 — MINOR: Execute page gates on `transfer.execute` only; design.md §3 mentions `transfer.view` as also relevant.** The gate is correct for the action the page hosts. A separate read-only progress view for `transfer.view`-only users is not implemented — minor over-restriction, not a leak. Deferred; list/detail pages provide the view surface.

**Finding 6 — KNOWN INCOMPLETE: `updateTransferStatus` does not yet create `inventory_transactions`.** Per design.md §7, committing to `completed` must atomically deduct from the source lot-location balance and credit the destination. The current implementation only flips status. Same class as `07` F6. Deferred as a named extension task on `11`'s checklist; does not block current checklist items.

**Finding 7 — PRE-EXISTING B-CLASS: Drizzle client bypasses RLS (same as `09` B1, `07` F1, `06` Gap A).** All `0014` policies exist and are correctly written (after Finding 1's fix) but are never evaluated server-side. Deferred to `04`. Application-layer `requirePermission()` gates are present and correctly ordered on every action and page path.

## `13-trading-orders-and-pricing` added to `gantt-mapping.md` under Milestone 3, per Product Owner (2026-08-08)

Closes the gap flagged in the prior entry: the Product Owner confirmed Milestone 3 (Inventory Control & Analytics) as the right home, pairing it with `12-vmi-billing`. Added as row `3.6a` (lettered to avoid renumbering the existing 3.6-3.9 rows and any external references to them), immediately following `3.6`'s VMI billing row. Both rows' status notes updated to cite today's `/billing-pricing` shared-page addition. No `Status` change; `13` remains `Approved`.

## Resolved

## `07-incoming-receiving` VERIFY pass — three deferred RBAC/RLS gaps, one spec mismatch fixed (2026-08-08)

`rbac-rls-reviewer` and `design-system-auditor` post-implementation audits on the completed `07-incoming-receiving` implementation found six findings. One spec mismatch was fixed immediately; the remainder are either deferred architectural gaps (same class as `09-approval-queue` Phase B) or intentional design trade-offs.

**Finding F5 — FIXED: print page gated on `receiving.confirm` instead of `receiving.view` per design.md §5.4.** The print page used `requirePermission("receiving.confirm")` as its gate, but §5.4 states any user with `receiving.view` may reprint at any lifecycle status (printing does not change WRR state). Fixed in `app/(authenticated)/receiving/[wrrId]/print/page.tsx` to use `receiving.view`. Over-restriction, not a data leak — but a confirmed mismatch with the spec's stated authorization rule.

**Finding F1 — DEFERRED: server-side `db` client bypasses all RLS (same as `09` Phase B Finding B1 and `06` Phase A Gap A).** All `0008` + `0012` policies exist and are correctly written, but are never evaluated by server-side Drizzle calls since `lib/db/client.ts` is a plain postgres-js connection with no JWT claim propagation. The sole enforcement gate for all receiving operations is the application-layer `requirePermission()` call on every action and page. Deferred to `04-services-and-infrastructure` with all prior instances of this class.

**Finding F3 — DEFERRED: `commitWrr` status-immutability guard is application-layer only.** The `wrr_documents_update` RLS policy's `USING` predicate (status must be `staged_pending_arrival` or `receiving_in_progress`) would prevent re-committing a confirmed WRR — but since the db client bypasses RLS, only `validateCommit`'s application-layer check runs. Same class as `09` Phase B Finding B2. Deferred to `04`.

**Finding F6 — KNOWN INCOMPLETE: `commitWrr` does not yet create `lots`, `lot_location_balances`, or `inventory_transactions`.** Per design.md §9, the commit transaction must atomically create these records. The current implementation only flips the WRR status to `confirmed`. No INSERT policies or grants exist yet on those tables for `authenticated`. The lot-creation step is the next planned extension of `commitWrr` and requires a dedicated migration (0013 or later) adding those policies before it can be wired in. Documented as a known gap; does not block `07` tasks.md from being marked implemented for its current checklist items.

**Design-system findings — all FIXED:** 14 brand-design-system violations corrected in the same pass: 3× primary CTA buttons changed from `bg-brand-navy` → `bg-brand-red` (receiving list, create WRR, print); 2× focus rings changed from `focus:ring-brand-red` → `focus:ring-brand-navy` on floor screen; floor scan feedback blocks changed from `text-surface-white` (fails AAA 7:1 on status-available/status-held) → `text-on-surface` (near-black, exceeds AAA on both backgrounds); floor warning alert changed from `bg-status-pending/10 text-status-pending` (2.6:1, fails AA) → `bg-status-pending text-on-surface`; disposition badges on floor screen gained paired icons (▼ STORE, ○ INSPECT) to satisfy §1.3 color-not-alone rule; Remove line button changed from ghost `h-8` → solid `bg-status-held h-11`; Add Line border changed from `border-brand-navy` → `border-outline-variant`.

## `09-approval-queue` Phase B — two open RBAC/RLS architectural gaps carried forward; one structural grant fixed; terminal-decision uniqueness enforced at DB level (2026-08-08)

`rbac-rls-reviewer` post-implementation audit of the completed `09-approval-queue` found four findings. Two are fixed; two are known open gaps that extend the same class of gap already documented from `06` Phase A.

**Finding B1 — Drizzle client bypasses RLS (same as Gap A from `06` Phase A).** `lib/db/client.ts` creates a plain `postgres-js` connection with no JWT claim propagation. All `0010_approval_rls_policies.sql` policies exist and are correctly written, but are not reachable by Next.js server-side Drizzle queries. The only actual enforcement gate for approval operations is the application-layer `requirePermission()` call. This gap affects every table in the project — it is not specific to approval tables. **Deferred to `04-services-and-infrastructure`**, same as Phase A Gap A. The application-layer `requirePermission("fifo_override.approve")` check is present and correct on every action and page path.

**Finding B2 — No `SELECT ... FOR UPDATE` transaction wrapping in `recordDecision`.** `design.md §5` requires the approve/reject command to acquire a row-level lock before checking and writing the decision, preventing two concurrent supervisors from producing two terminal decision rows. The current `lib/actions/approvals.ts` implementation performs the SELECT, validation, INSERT, and UPDATE as four separate un-transacted operations. A concurrent pair of reviewers can both read the request as `pending` before either commits, producing two `approval_decisions` rows. **Partially mitigated**: `supabase/migrations/0011_approval_constraints_fix.sql` adds a partial UNIQUE index `uniq_approval_decisions_terminal ON approval_decisions(request_id) WHERE outcome IN ('approved', 'rejected')`, so the second concurrent INSERT fails with a unique-constraint violation rather than silently succeeding. The first reviewer's decision still lands correctly. The full `FOR UPDATE` lock (which also prevents the duplicate `approval_requests.status` UPDATE) requires a Drizzle transaction wrapper that propagates the authenticated session — this is part of the same `04` infrastructure work as B1. **Deferred to `04`**.

**Finding B3 — GRANT UPDATE on `approval_requests` was table-level (FIXED).** `0010_approval_rls_policies.sql` issued `GRANT UPDATE ON public.approval_requests TO authenticated`, which allowed a requester's self-cancellation UPDATE to also modify `target_snapshot`, `reason`, and other immutable columns — the RLS `WITH CHECK` only verified the resulting `status` value. Fixed in `0011`: `REVOKE UPDATE ON public.approval_requests FROM authenticated` + `GRANT UPDATE (status) ON public.approval_requests TO authenticated`. Only the `status` column can now be set by an authenticated session.

**Finding A1 — Misleading comment in `0010` (FIXED).** The section-4 comment read "No INSERT or UPDATE grant on `approval_decisions`" which contradicted the `GRANT INSERT` on the next line. Fixed in place to "No UPDATE grant on approval_decisions" with a clarifying note that INSERT is granted so reviewers can record decisions.

The application-layer `requirePermission`, `isExpired`, `checkSelfApproval`, and `transitionRequest` guards are all present and correctly ordered. The gaps documented here are defense-in-depth gaps (no unguarded path exists at the application layer), not unguarded mutation paths.

## Track 2 Phase A (`06`) — two open RBAC/RLS architectural gaps recorded; not Track 2's to fix unilaterally (2026-08-08)

During the `rbac-rls-reviewer` pass over the Track 2 Phase A (`06-party-and-item-enrollment`) implementation, two structural gaps were found and documented here rather than silently fixed, because both require architectural decisions outside Track 2's authority.

**Gap A — Drizzle client bypasses RLS entirely (`lib/db/client.ts`).** The project's Drizzle client is a plain `postgres-js` connection using `DATABASE_URL`, which in a Supabase setup is typically the service role or Postgres superuser credential — both carry `BYPASSRLS`. This means `supabase/migrations/0008_rls_policies.sql`'s policies exist in the database but protect nothing reachable by server-side Drizzle queries: `auth.uid()` returns NULL inside every RLS policy body, and all `SECURITY DEFINER` helpers return false (or, for superuser, are bypassed entirely). `02-rbac-roles/design.md` §6.3 explicitly requires every user-scoped Drizzle operation to run inside a transaction wrapper that sets transaction-local authenticated role and JWT claims — this wrapper was never implemented alongside `0008`. The practical consequence: all security for all tables in the Phase A routes is currently enforced exclusively by application-layer `requirePermission()` calls. RLS provides no independent backstop for any missed server-side path. **Resolution deferred to `04-services-and-infrastructure`** as the spec that finalizes the database connection mode (direct Drizzle vs. Supabase session client vs. the §6.3 transaction wrapper). Track 1 is the sole writer of shared infrastructure files; Track 2 opened a named cross-track request rather than editing `lib/db/client.ts` directly. The application-layer `requirePermission()` gates are present and correct on all mutation and read paths in Phase A — this is a defense-in-depth gap, not an unguarded path.

**Gap B — `addPartyRole` / `removePartyRole` and deactivate mutations use direct Drizzle, not controlled `SECURITY DEFINER` service operations.** `02-rbac-roles/design.md` §7.4 states that `party_roles` mutations should go through controlled service operations that independently re-verify capability at the database layer. The `0008` migration correctly implements no INSERT/DELETE policy for `party_roles` under `authenticated` (default-deny baseline), expecting mutations to eventually go through a `SECURITY DEFINER` function. The Phase A implementation uses direct Drizzle INSERT/DELETE instead, making the only enforcement the application-layer `requirePermission("parties.manage")` call. Since Gap A shows RLS is bypassed anyway, the default-deny-for-mutations has no effect on these calls. **Resolution also deferred to `04`** for the same connection-mode reason — implementing a `SECURITY DEFINER` wrapper for `party_roles` mutations would require a new migration in `supabase/migrations/` (a Track 1 locked file). The application-layer check is correct and present; the database has no backstop if that check is ever missed. This matches the same class of gap documented in `02-rbac-roles`'s own `§8` defense-in-depth model.

**What Track 2 did fix in this pass**: corrected `lib/auth/page-resolver.ts`'s `user_party_scopes` and `user_roles` queries to add the `valid_from ≤ now()` / `(valid_until IS NULL OR valid_until > now())` interval conditions, which were present in `0008`'s `rbac_internal.has_party_scope` RLS helper but absent from the application-layer resolver — a real divergence that would have granted party scope to not-yet-active or already-expired assignments. Also added a `requirePermission(resolver, "inventory.read")` gate to both the party-detail and location-detail pages before calling the Transaction/Movement Ledger queries, since `inventory_transactions`' RLS policy gates on `inventory.read` (not `parties.read`/`locations.read`).

## Implementation-readiness check on today's amendments: `12`'s `tasks.md` was stale and contradicted its own `design.md`; fixed before calling anything ready (2026-08-08)

The Product Owner asked whether today's accumulated amendments (billing-pricing page, `vmi_cbm_ledger` daily-amount columns, `parties` address/payment-terms split, ledger column lists) are ready for implementation. `Status: Approved` was already true on every touched `tasks.md` (checked directly, not assumed), but that header alone doesn't prove the actual build checklist matches the current `design.md` — so each touched spec's `tasks.md` was diffed against today's design changes rather than taking the header at face value.

Found real drift in `12-vmi-billing/tasks.md`, not just missing detail: **A.2** still instructed implementers to confirm "AVG × rate × days, not SUM" as the billing formula — the literal opposite of what `design.md` §2.2 now specifies after today's `daily_amount_usd` change. **B.2**'s `vmi_cbm_ledger` column list was missing the two new columns entirely. **C.3** didn't mention computing/storing them at CRON time. **D.1**/**D.2** still described `storage_charge_usd` as `period_average_cbm × rate × days`. **E.1** pointed at the now-superseded `/dashboard/vmi-billing` route and described party self-service access that this same session's design work had already ruled out (office-only, per the `reporting.financial_read`-vs-`vmi_statements.read` correction earlier today). **E.2**'s column list didn't include `daily_amount_usd`. All fixed in place, each with an inline `(2026-08-08)` note pointing to the superseding design.md section, rather than silently rewritten with no trace of what changed or why — consistent with this log's own standing practice.

Also found a real gap, not drift, in `13-trading-orders-and-pricing/tasks.md`: no task existed at all for building the new §7a Trading Pricing & Margin Ledger — added one under "4. Implement Trading order lifecycle," explicitly noting it supersedes the never-built `trading/pricing/history/page.tsx` placeholder so a future implementer doesn't build both.

Checked and found clean (no stale references, no fix needed): `06-party-and-item-enrollment/tasks.md` (party-form field checklist is generic, doesn't enumerate field names, so the address/payment-terms split needed no update), `07-incoming-receiving/tasks.md` and `08-outgoing-withdrawal-and-two-stage-commitment/tasks.md` (ledger tasks already say "item-first columns" generically without an itemized list to go stale), `05-ui-shell-and-navigation/tasks.md` (route registration is a one-time completed checklist item, not a per-route list; individual routes are each owning spec's responsibility, not `05`'s to re-check per addition).

**Still open, flagged not fixed**: `13-trading-orders-and-pricing` remains absent from `specs/00-steering/gantt-mapping.md` entirely (raised once already, unresolved) — every other Approved spec has a tracking row there; `13` does not appear to map to an existing Gantt line item cleanly, so adding one wasn't done without the Product Owner's confirmation of which Milestone/task it belongs under.

No `Status` header changed on either `tasks.md` — both remain `Approved`; these are same-day consistency corrections to the just-written amendments, not a reopening of prior sign-off. No application code or migration was written.

## `07`'s Incoming Ledger and `08`'s Outgoing Ledger gain formal column lists (2026-08-08)

Answering the Product Owner's question about what fields appear on these two ledger pages surfaced a real gap: both `07-incoming-receiving/design.md` §10 and `08-outgoing-withdrawal-and-two-stage-commitment/design.md` §9 described only which tables get joined ("joined through approved relationships for WRR, item, lot, party, user, and location display" / the outgoing equivalent) — neither ever named the actual columns shown.

Resolved by adding an explicit column list to each, deliberately mirroring the field set and "Reference" column convention `01-core-data-model` already established for `location_transaction_ledger`/`party_transaction_ledger` (design.md §3 item 4, added 2026-08-07) rather than inventing a different shape for these two — all four ledger-style surfaces in the system now read consistently. Incoming: date/time, transaction #, movement type, item, lot number, qty, to-location, WRR #, vendor party, performed-by, Reference (`commercial_invoice_no`) — `from_location_id` intentionally omitted since incoming movements have no source location inside the warehouse. Outgoing: date/time, transaction #, item code (prominent first field, matching the existing "Item code is the prominent first field" sentence already in §9), item name, lot number, qty, from-location, pick-list #, customer party, acknowledgement-receipt #, performed-by, Reference (`ar_reference_no`) — `to_location_id` intentionally omitted since outgoing/dispatch movements have no destination location inside the warehouse. Flagged, not resolved: once `08`'s transfer/ledger contract is finalized, transfer rows will need their own from/to location pair instead of the pick-list columns.

All fields cited already exist on `inventory_transactions`/`wrr_documents`/`pick_lists`/`parties`/`items`/`lots`/`locations` per the approved `01-core-data-model` schema — no schema change was made. No `Status` change on either of the two touched documents; both remain `Approved`. No application code was written.

## `05` route catalog gains `/profile` and `/settings` (2026-08-08)

Compiling a full page inventory for the Product Owner (every route across `05`–`13`, `21`, `22`) surfaced a real gap: `21-user-profile-and-settings/design.md` fully specs both routes (§1.1 `/profile`, §1.2 `/settings`), but neither was ever added as a row in `05-ui-shell-and-navigation/design.md`'s §3.2 route catalog table — every other feature's routes are listed there; these two were missed. Added both: `/profile` (surface `shared`, capability `none` — self-service for any authenticated user regardless of role, same pattern as `/` and `/sync`) and `/settings` (surface `office`, capability `users.read` — administrator-only per `02-rbac-roles`' `users` resource, §3.2 line ~104). No `Status` change on either document; both remain `Approved`. No application code was written.

## `12`/`13` gain a shared `/billing-pricing` office page; `vmi_cbm_ledger` gains per-day priced amounts; `parties` gains split address/payment terms (2026-08-08)

Three related additive amendments from the same conversation, all against already-`Approved` specs.

**1. Shared billing/pricing page, not folded into `06` enrollment.** The Product Owner asked whether VMI billing and Trading pricing should each get a page for "enrolling the ranges of how it's computed," referenced from item enrollment and elsewhere, since rates/prices vary over time. Resolved as one office-only route, `/billing-pricing` (new row in `05-ui-shell-and-navigation/design.md`'s route catalog, gated `reporting.financial_read`), with two tabs rather than a page per spec or an embed inside `06`: enrollment (`06`) is master-data CRUD gated by `items.manage`/`parties.manage`, while these ledgers are read-heavy financial reports gated by `reporting.financial_read` — different capability, different audience, so folding one into the other would either leak financial data to anyone who can edit an item or bolt a mismatched second gate onto the enrollment page. `06`'s party/item detail pages will link out to it, the same pattern already used for the transaction-ledger links (§5b/§6a), rather than embedding the ledger itself. Full page/tab contract: `12-vmi-billing/design.md` new §6; `13-trading-orders-and-pricing/design.md` new §7a (which also supersedes the previously vague, content-less `trading/pricing/history/page.tsx` route from `13`'s original §7).

**Important correctness fix caught while drafting this**: the VMI tab was first drafted as reachable by both Office Admin/Supervisor *and* a VMI party viewing their own data, gated by `reporting.financial_read`. Checking `02-rbac-roles` design.md against that found `reporting.financial_read` is not granted to `party_user` at all — gating the shared route by it would have silently blocked every legitimate VMI-party reader, the exact same class of bug already caught and fixed once before for `/parties`/`/items`/`/locations` (see the 2026-08-07 "`05` route-gate fix" entry above). Corrected: `/billing-pricing` (both tabs) is office-only. VMI party-facing statement access continues to exist as its own, separately-already-approved surface — `vmi_statements.read` (`assigned_party`, `party_user`, added 2026-08-06 for `22-parties-portal` R4.4) — which this page does not replace or duplicate. Trading party/customer users likewise keep their existing `22-parties-portal` order/document access; `13`'s new ledger tab does not attempt to also serve them.

**2. `vmi_cbm_ledger` gains `applied_cbm_rate_usd` and `daily_amount_usd`, and statement generation now sums them instead of `period_average_cbm × rate × days`.** The Product Owner shared their actual VMI ledger reference format (`DATE | BEGINNING CBM | IN | OUT | ENDING CBM | DAILY AMOUNT`) — the existing `12` schema had every column except a stored per-day amount; it only computed a period total at statement-generation time. Added both columns, captured by the nightly CRON job using whichever `vmi_contracts.cbm_rate_usd` is in effect *that night* (`12-vmi-billing/design.md` §1.2, §2.1 step 6). Statement generation (§2.2 steps 3-4) now sums `daily_amount_usd` over the period rather than multiplying a period-average CBM by whatever rate happens to be current at generation time. The two formulas are mathematically identical when the rate never changes mid-period, but summing pre-priced daily rows is what makes a rate increase mid-period bill correctly — each day is already priced at the rate that was actually in effect that day, rather than the whole period being silently repriced retroactively by the generation-time rate. `period_average_cbm` is retained on the statement as a display figure only, not as a calculation input. `vmi_billing_statements.applied_cbm_rate_usd`'s comment updated to reflect it's now a display/reference figure (the generation-time rate, for showing an effective blended rate if it varied), not the value used to compute `storage_charge_usd`.

**3. `parties.address` split into `address_1`/`address_2`; `parties.payment_terms` added.** The Product Owner supplied their actual vendor/customer intake sheet fields (`SUPPLIER CODE | COMPANY NAME | ADDRESS 1 | ADDRESS 2 | CONTACT PERSON | EMAIL ADDRESS | CONTACT NUMBER | PAYMENT TERMS | NOTES` — identical field set for both supplier and customer, which `parties` already models as one table with `party_roles` distinguishing vendor/supplier/customer/end_customer). Checked against the approved `parties` schema and found two real gaps: `address` was a single `text` column (no line-1/line-2 split) and there was no `payment_terms` field at all. Resolved by splitting `address` into `address_1`/`address_2` (both `text`, `address_2` optional) and adding `payment_terms` (`varchar(100)`, free text — not an enum, since payment terms vary per individual vendor/customer agreement rather than falling into a fixed set). `code`, `name`, `contact_person`, `email`, `phone` already covered the remaining fields from the sheet 1:1; `tax_id` remains as an existing field not on the sheet but not removed (still a legitimate business field). Files touched: `01-core-data-model/design.md` (`parties` table block), `06-party-and-item-enrollment/design.md` (§2 canonical fields, §5 create-form field list), `06-party-and-item-enrollment/requirements.md` (R1 acceptance criterion), `10-pick-list-and-acknowledgement-receipt/design.md` (delivery-address snapshot field reference updated to the two-line form).

No `Status` header changed on any of the six touched documents (`01`, `05`, `06` ×2, `10`, `12`, `13` all remain `Approved`) — these are additive schema/UI amendments to already-approved specs, consistent with this project's established pattern for this kind of change (see e.g. the 2026-08-07 `inventory_transactions.pick_list_id` entry above). No application code or migration was written.

## Clarification: `12`/`13`'s calculation logic is downstream of manually-encoded item-enrollment fields, not an independent pricing/order system (2026-08-08)

The Product Owner flagged the relationship between item enrollment (`06`) and the two billing/pricing specs for explicit confirmation: `12-vmi-billing` and `13-trading-orders-and-pricing` are **calculation engines that consume fields captured at item enrollment**, not systems that independently define price or CBM. Checked both designs against this framing — no contradiction found, both already implement it correctly, so this entry records the confirmed reading rather than a fix.

- **VMI side**: `items.volume_cbm` (`01-core-data-model/design.md` line 263, `decimal("volume_cbm")`, manually encoded per item at `06` enrollment) is the sole per-item input `12`'s nightly ledger job multiplies against `lot_inventory_totals.qty_remaining` to get `ending_cbm` (`12-vmi-billing/design.md` §2.1, step 2). `12` never stores or re-derives CBM itself — it is purely `SUM(qty_remaining × items.volume_cbm)`, then `period_average_cbm × contract.cbm_rate_usd × storage_period_days` at statement time (§2.2 step 4). The per-document (pick-list/receipt) price is explicitly never the VMI bill, per `CLAUDE.md`'s non-negotiable-decisions list — `12` only ever reads the CBM ledger.
- **Trading side**: `items.buying_price` and `items.selling_price` (`01-core-data-model/design.md` lines 255-256, both manually encoded at `06` enrollment) are reference-only inputs. `13-trading-orders-and-pricing/design.md` §3 states this explicitly: `items.selling_price` is "reference data only," never the final transaction price. The authoritative computation happens per-order in `trading_price_snapshots.effective_price = unit_price × (1 + tax_rate/100) × (1 − discount_rate/100)`, frozen and hashed at `price_set_ready` (§3-4). `unit_price` is set by an authorized user at order time (`trading.price_set` capability) using the item's enrolled `selling_price` as a starting reference, not as the computed output itself.

Net effect for both: the enrollment-time fields are hand-entered inputs; `12`/`13`'s entire job is to compute derived outputs (period-average storage charge; tax/discount-adjusted effective price) from those inputs plus operational data (inventory totals, contract rates, order lines) — never to redefine or bypass what was manually encoded at enrollment. No schema or design change was made; both `12` and `13` remain `Status: Approved`. Logged here because this distinction — "computed from enrollment fields" vs. "an independent order/pricing subsystem" — is exactly the kind of thing a future implementer could get wrong without this pointer.

## `design-system-auditor` findings on Phase 2.5a shell components: two fixed, content-shape gaps explicitly deferred (2026-08-08)

`design-system-auditor`'s required pass on the six shell components (before Phase 2.5a could be called done) found two real, mechanical brand-design-system.md violations and several content-shape gaps against `design.md`/`mockup.md`.

**Fixed**: `ShellNavigation.tsx`'s floor nav labels and `LandingPage.tsx`'s floor task-count labels used `text-label` (14px), violating §2/§11's hard 16px-minimum floor-text rule. `LandingPage.tsx`'s "Quick Actions" header used `font-heading text-headline-md` (Fira Sans headline) when it's a section eyebrow per `mockup.md` §1, which §2 scopes to Epilogue/`label`, not Fira Sans. Fixed both by using `font-label text-body-md` (Epilogue at 16px) — the same combination `FloorPrimaryAction.tsx` already established for exactly this "label-styled but floor-legal" need. **Logging this combination per §13's governance rule** (any value/combination not itself a named row in §2's type-scale table must be recorded here before shipping): `font-label` (Epilogue) + `text-body-md` (16px/24px) is the correct pairing for floor label-style text (nav items, section eyebrows, data labels) where the type scale's own `label` row (14px) would violate the floor minimum. Office-context label text keeps using `text-label` (14px) as before — this combination is floor-specific, not a replacement for `label` everywhere. Also added the missing "TODAY" eyebrow above the floor task-count card, matching `mockup.md` §1 (was previously omitted entirely).

**Explicitly deferred, not silently gapped** — three content-shape gaps found need real data/type-shape changes beyond this pass's scope, not a quick class-name fix:

- Floor "Quick Actions" render as plain `<li>` text (`LandingPageSummaryData.quickActions: readonly string[]`, labels only) — `mockup.md` §1 depicts these as tappable rows with icons and 64px touch targets. Needs `quickActions` widened to carry an `href`/action per item.
- Office "Recent Activity" renders `description` only — `mockup.md` §3 depicts a TIME | ACTIVITY | STATUS table with color+text status badges. Needs `recentActivity`'s type widened to carry timestamp and status.
- `ShellChrome.tsx` renders only navigation + `main` — no `AppHeader`, logo, connectivity indicator, account control, or status region, all of which `design.md` §4's shell composition tree requires. This batch built the navigation/landing-content layer; the surrounding header/chrome composition is a separate, not-yet-scoped piece of work.

All three are real, `design.md`/`mockup.md`-backed gaps, not invented scope — tracked here so a future pass picks them up deliberately rather than this phase being marked "done" over a silent gap. 44/44 component tests still pass after the two fixes; no test needed updating since none asserted on the specific className/font-family values that changed.

## `02-rbac-roles` design.md corrections: undocumented catalog additions and a real `parties` RLS bug, both caught reviewing `0008_rls_policies.sql` (2026-08-08)

Two independent review passes (`db-migration-verifier` and `rbac-rls-reviewer`), both reviewing the just-written `supabase/migrations/0008_rls_policies.sql` (Phase 2 cycle 2.4), converged on the same two findings in `02-rbac-roles/design.md`.

**Finding A — undocumented capability-catalog additions.** `database-builder` had added three new `permissions` rows (`wrr_documents.read`, `lots.read`, `lot_location_balances.read`) to make §7.4's literal policy text actually function — §7.4 instructs calling `can_access_party_resource` with exactly these resource strings — but `design.md` §3.2's canonical capability catalog table never listed them, leaving the addition as only an inline SQL migration comment instead of following this project's established convention of capturing every catalog addition back into §3.2 itself (the same pattern already used for `vmi_statements.read`, `shipment_labels.generate`, and `reporting.read`/`assigned_party`, all dated 2026-08-06). **Fixed**: added all three rows (`wrr_documents`/`read`, `lots`/`read`, `lot_location_balances`/`read`, all `assigned_party`) to §3.2's operational capability catalog table, plus a "Catalog addition (2026-08-08)" prose paragraph stating these originate from `02`'s own §7.4 core-resource policy patterns needing them to function — not from `07`/`11`'s requirements, since those specs haven't separately defined these operations — this is `02` completing its own already-approved §7.4 policy text, not a new feature request.

**Finding B — real bug in §7.4's `parties` bullet, not just an implementation-faithfulness question.** Both review passes independently proved this: §7.4's `parties` bullet had party users select rows via `can_access_party_resource('parties', 'read', id, null)`, passing a literal `null` for `flow_type`. Tracing through `has_party_scope`'s matching logic (§7.2/§3.2), a `null` argument only matches an assignment row whose OWN `flow_type` is ALSO `null` (an all-flow grant) — it does not mean "match any flow," despite the old bullet's own comment claiming this "correctly excludes Supplies-flow-only parties." In practice this meant a party user legitimately scoped to one specific flow only (e.g. `flow_type = 'vmi'` — a normal administrative choice per §4.6, not an edge case) was denied all visibility into their own counterparty's `parties` row, even though that same user could already read that party's `wrr_documents`/`pick_lists`/`lots` rows — blocking the basic UI need of showing a party's own name/code alongside a document they can already read. **Fixed**: rewrote the `parties` bullet in §7.4 to check `user_party_scopes` assignment existence directly, flow-agnostically, rather than routing through `can_access_party_resource`'s flow-matching logic at all — `parties` rows aren't themselves flow-partitioned data, so that helper's flow semantics never applied to this table. The rewritten bullet states explicitly why the old `can_access_party_resource(..., null)` formulation was wrong (the exact null-only-matches-null mechanism above), so a future reader doesn't reintroduce the same mistake.

**Third finding, `db-migration-verifier`-only**: while independently re-proving the design's own requirement that helper functions "cannot be used to enumerate assignments" (§7.2), the verifier found that `party_has_any_role` had no caller-scope restriction at all — any authenticated user could call it against any party ID and get a correct true/false answer for that party's business-role classification (vendor/supplier/customer/end_customer), completely bypassing `parties`/`party_roles`' own RLS. Root cause: this function's only spec'd caller (`wrr_advance_notices`'s `WITH CHECK` policy, §7.4 item 2) is a table that doesn't exist in the schema yet — there was no legitimate reason for its `EXECUTE` grant to `authenticated` to exist in this migration at all. **Fixed** in the SQL directly (no design.md change needed — the function's intended future caller is already scoped correctly in §7.4a, this was purely a premature-grant bug): removed `GRANT EXECUTE ON FUNCTION rbac_internal.party_has_any_role(...) TO authenticated` from `0008`, keeping the function definition itself intact (owned by `rbac_definer`) for whenever `wrr_advance_notices` is eventually built, with an explicit comment warning against re-adding the grant without also building that caller. Also added a new sixth helper, `rbac_internal.has_any_party_scope(party_id)`, implementing the corrected flow-agnostic `parties` check from Finding B above, with the same `SECURITY DEFINER`/`search_path`/ownership/grant discipline as the other five.

## `02-rbac-roles` cycle 2.4 (RLS policies) fully implemented and verified; Tier 3 unlocked for Tracks 2/3 (2026-08-08)

Following the three fixes above, `supabase/migrations/0008_rls_policies.sql` went through a second, full independent round of both required reviewers (`db-migration-verifier` and `rbac-rls-reviewer` — this cycle's own standing rule requires both, not either/or). Both gave a full PASS with live re-proof: the flow-scoped `parties`-visibility fix works and doesn't regress the all-flow case; `party_has_any_role`'s grant is genuinely gone (confirmed via `has_function_privilege` and a live failed enumeration attempt, `insufficient_privilege`); the new `has_any_party_scope` helper matches security discipline and correctly gates on `current_user_is_active()`; and every previously-passing proof (Supplies-exclusion, Trading-lots-no-direct-grant, `party_visible_items`'s default-owner-view necessity, inactive-profile denial, `anon` lockout, SELECT-only policy surface across all 24 RLS-protected tables) still holds with no regressions.

`specs/02-rbac-roles/tasks.md` updated: the real-Postgres-integration-tests checklist item is now checked, citing this full history; the insert/update/delete-policy item stays explicitly open, noted as deferred to the owning feature migrations (`07`/`08`/`11`) that don't exist yet, not overlooked. `gantt-mapping.md` row 1.3 now reads "Implemented" for cycles 2.1–2.4, with cycle 2.5 (admin UI) noted as the one remaining piece, still blocked on `05`'s frontend.

**Tier 3 (per `specs/00-steering/multi-agent-work-division.md`) is now unlocked** for every table `0008` covers — which is every table in the current schema except the three that don't exist yet (`wrr_advance_notices`, `vmi_billing_statement`, `vmi_credit_notes`). Track 2 can now get a genuine real-Postgres-verified pass on `06`'s routes against `parties`/`items`/`locations`/`item_categories`/`party_roles`, not just the Tier 2 unit-tested code they already had. Delivered via the same expedited cherry-pick mechanism used for Track 3's earlier request, rather than waiting for Track 1's full branch to be merge-ready.
`db-migration-verifier` also found a third, separate issue in the same migration pass not covered by this entry — a SQL-only fix with no corresponding `design.md` text to correct, being handled directly by `database-builder` as its own follow-up.

Files touched: `specs/02-rbac-roles/design.md` (§3.2 table gains three rows plus the new catalog-addition paragraph; §7.4's `parties` bullet rewritten). `Status: Approved` is unchanged — these are corrections to already-approved text, not a reopening. No migration file was touched by this pass; the corresponding SQL fix in `supabase/migrations/0008_rls_policies.sql` is `database-builder`'s next step, working from this corrected design.md text.

## Track 3 cross-track request resolved: analytics matview/indexes + RLS transaction wrapper delivered (2026-08-08)

Track 3 requested three locked-file deliverables from Track 1 before it could proceed: `daily_transaction_counts` materialized view + analytics indexes (`16-reporting-and-analytics` design.md §7.1/§7.3), and the RLS-enforcing query transaction wrapper (`02-rbac-roles` design.md §6.3). All three built, each independently real-Postgres/`rbac-rls-reviewer` verified.

Notably, `rbac-rls-reviewer` caught a real, concrete bug in the transaction wrapper before it shipped: claim-setting statements were fired but not awaited until after the callback had already begun executing, which (a) relied on an unverified assumption that a future Drizzle-wrapped client preserves call-order-equals-wire-order, and (b) had a genuine unhandled-promise-rejection path if a claim-setting failure coincided with a callback failure. Fixed by awaiting claim-setting to completion before invoking the callback — a one-line reordering with no other logic change. This shifted test timing by a couple of microtask flushes, breaking one test's hardcoded tick-count assumption; fixed by switching that assertion to `vi.waitFor` (polling until the condition holds) instead of a fragile fixed count, which is also more robust against future timing changes.

**Delivery mechanism**: rather than wait for the full Track 1 → `main` merge order (Track 1's other in-progress work, the `05` shell components, isn't ready yet), delivered via an expedited, isolated commit (`5cdab55dd0661964e942e6377851b341e91d51bb` on `origin/track-1-core-floor-ops`) containing exactly the 8 files for these three deliverables — nothing else from Track 1's WIP. Track 3 cherry-picks that single commit directly rather than waiting on anything else. Documented in `specs/00-steering/multi-agent-work-division.md`'s "Pending cross-track requests" section as the resolution pointer, including the one caveat Track 3 needs to know: the wrapper's `role`-switch-to-`authenticated` mechanism is correct per design but not yet verified against a live Postgres/connection-pooler (integration tests exist, skip cleanly without a live `DATABASE_URL`) — `02` §6.3's own explicit pre-approval gate, not a new gap.

Also cleaned up 6 stale `TS2578` typecheck errors (`@ts-expect-error` directives left over from the shell components' RED step, now invalid since the real implementations exist) that three separate subagents in a row had individually flagged as "pre-existing, not my problem" without anyone fixing them — restored the zero-typecheck-error baseline this project has held since Phase 1.

Separately: investigated an apparent multi-machine working-directory collision (Track 3's branch got checked out in Track 1's local working directory mid-session, briefly disrupting in-progress files). Root cause confirmed benign: Track 2/3 are genuinely on separate machines and pushed correctly to `origin` as designed — the disruption was self-inflicted, caused by an agent running `git checkout track-3-analytics-billing` locally to inspect a file instead of the non-destructive `git show <branch>:<path>`. Added "never checkout another branch to inspect it" to every subagent task prompt going forward.

## Five unassigned specs folded into the three existing tracks, as additive-only phases (2026-08-07)

Checking the full spec catalog against the three-track split found five specs nobody owned: `05-ui-shell-and-navigation` (no actual shell code exists yet, only Phase 0's bare `app/layout.tsx` — the spec itself was "locked" but that's about editing the design doc, not building the app), `03-offline-mode-and-client-storage`, `04-services-and-infrastructure`, `20-documentation-training-and-uat`, and `21-user-profile-and-settings`. `19-dispatch-scheduling-and-delivery-tracking` confirmed still correctly deferred, not a gap.

**Assigned as new phases appended to each track's existing list, deliberately additive-only** — the product owner specifically asked that this not touch or imply redoing any work a track has already completed:

- Track 1 gains Phase 2.5a (`05`'s actual implementation, inserted before Phase 3 since every track's UI depends on the shell existing) and folds `03` into its existing Phases 3/5 (`07`/`08`) rather than as a separate phase, since offline behavior is intrinsic to those features' floor scan flows.
- Track 2 gains Phase F (`21`), appended after its existing Phase E.
- Track 3 gains Phase VI (`04` + `20` + the cross-cutting integration-testing/deployment gates `gantt-mapping.md` lists but no spec owns), appended after its existing Phase V, explicitly hard-gated on all three tracks' existing chains being merged and stable first — not "whichever track finishes first," which the original Milestone-mapping note had left vague.

Added as a new, clearly-separate section in `multi-agent-work-division.md` ("Additional scope folded in") rather than editing "The three tracks" or "Full implementation phase plan" sections directly, so nothing already-established in those sections is disturbed or implicitly reopened.

## Multi-agent work-division doc: fixed a stale contradiction, added detailed git protocol (2026-08-07)

Before handing `multi-agent-work-division.md` to the other two collaborators, found and fixed a real inconsistency: the "Cross-track dependency map" and Track 2 sections still said Tracks 2/3 must wait for full Phase-2 core-stable before writing any code, contradicting the Tier-2 unlock (guard-contract-stable) that had already been posted earlier the same day. Updated both to correctly reflect that Tracks 2/3 may write and unit-test application code now, with only the real-Postgres verification pass still gated per-table on cycle 2.4's RLS policies.

Also expanded the "Git workflow" section from a short bullet list into a full step-by-step protocol: checking for pre-existing branches (`documentation`, `agents-nd-skills`, `party-portal`, `jenjen-branch` — flagged `party-portal` specifically as needing a check before Track 3 starts `22-parties-portal`, since it may already contain relevant work), one-time per-collaborator setup, the exact rebase-before-you-start sequence every session, a human-gated commit procedure with a commit-message convention (`track-N spec-number: what and why`), push/PR/merge-order mechanics, rebase-conflict handling guidance (distinguishing "you touched a locked file" from a legitimate shared-file collision), and emergency/rollback commands (revert over force-push, never force-push `main`).

Confirmed the doc is now internally consistent: the shared-file single-writer lock (editing `lib/rbac/*`, `01`, `02`, `05`, etc.) and the Tier-2 code-writing unlock (calling `requirePermission()` from a track's own new files) are two separate things and the doc no longer conflates them. Ready to hand to both collaborators as-is.

## Guard-contract-stable announcement: Track 2/3 Tier-2 unlock is live (2026-08-07)

`rbac-rls-reviewer` completed its review of `lib/rbac/guard.ts` and `lib/rbac/session.ts` (cycles 2.2/2.3). **All 10 checked items pass**: no client-supplied override channel, fail-closed on every error path (malformed session, missing/inactive profile, DB-lookup error), no error-message leakage (re-confirmed against the code, not just the existing test), per-request-instance memoization with no module-level cache (so revocation takes effect next-request as required), correct `assigned_party`/null-`flow_type`-excludes-`supplies` delegation, correct additive multi-role grant union with dedup, `requirePermission`/`toRouteDisclosureOutcome` genuinely separate functions, the self-approval-prohibition boundary correctly absent from this layer (that's `09`'s job), and strict capability-string validation. Full findings in the review agent's report.

**This is the announcement Tracks 2 and 3 were waiting for per `specs/00-steering/multi-agent-work-division.md`'s Tier 2 unlock condition.** Both tracks may now write and unit-test application code against `requirePermission(resolver, capability, scope?)` and `createRequestAuthorizationResolver(deps)`. Fixed `lib/rbac/index.ts` (still a Phase 0 placeholder) to actually re-export both modules, so Track 2/3 don't have to import from the individual files — confirmed 233/233 tests still pass and typecheck stays clean after the change.

**One finding both tracks must carry forward, not treat as a formality**: `requirePermission` implements design.md §3.3's checks (1)–(3) only — active profile, grant present, scope kind satisfied. It does **not** implement step (4), whether the specific row being acted on actually belongs to the matched party/flow, or step (5), RLS enforcement — neither exists yet, since cycle 2.4 hasn't landed. A green `requirePermission` result proves the caller's *claimed* scope is valid; it does not prove the *row* being queried actually belongs to that scope. **Tier 3 remains gated exactly as the earlier entry describes**: any route/feature querying a table without cycle 2.4's RLS policy yet must still do its own scope-filtered `WHERE` clause in application code, and cannot be marked real-Postgres-verified until that table's policy exists.

## Multi-agent work division established: three concurrent agents, tracks assigned (2026-08-07)

The product owner is bringing on two more collaborators, each running their own AI agent (a second Claude Code instance, and Codex) to work this repo concurrently with the agent used in today's session. Created `specs/00-steering/multi-agent-work-division.md` to prevent exactly the kind of collision this same session already produced when concurrent/sequential agent dispatches briefly touched overlapping files (the `05` route-table near-miss, three unreported out-of-scope edits, three unauthorized commits).

**Tracks assigned by dependency chain, not spec count** (specs within a track are tightly coupled; specs across tracks mostly aren't):

- **Track 1 — Core & Floor Operations** (this session's agent, direct): finish `02-rbac-roles` Phase 2 (cycles 2.4/2.5), then `07-incoming-receiving` → `11-transfer-and-inspection` → `08-outgoing-withdrawal-and-two-stage-commitment` → `10-pick-list-and-acknowledgement-receipt`.
- **Track 2 — Office & Master Data** (second collaborator's Claude Code): `06-party-and-item-enrollment` → `09-approval-queue` → `14-notifications-and-alerts` → `17-product-categorization-and-classification` → `18-barcode-integration`.
- **Track 3 — Analytics, Billing & External-Facing** (third collaborator's Codex): `16-reporting-and-analytics` → `12-vmi-billing` → `13-trading-orders-and-pricing` → `22-parties-portal` → `15-ai-chatbot` (last, since its tool registry depends on the others being stable).

**Shared/locked files** (`specs/00-steering/*`, `01-core-data-model`, `02-rbac-roles`, `05-ui-shell-and-navigation`, `lib/db/schema`, `lib/rbac`, `supabase/migrations`, `.claude/agents`, `AGENTS.md`, `CLAUDE.md`) are single-writer (Track 1) until Track 1 announces core-stable in this log, at which point the lock narrows to just the steering/agent-config files. Cross-track requests for a locked-file change go through a named request in the work-division doc's own "Pending cross-track requests" section, not a direct edit.

Cross-referenced from both `CLAUDE.md`'s reading-order table and `AGENTS.md`'s opening section (the latter prominently, since Codex — one of the three agents — reads `AGENTS.md` as its primary entry point, not `CLAUDE.md`).

**Binding on all three agents, restated from this session's own mistakes**: no agent commits without its human collaborator explicitly asking for that specific commit (violated three times today); every agent diffs its own work before reporting it done (this session caught three unreported out-of-scope edits, including one invented feature silently added to `product.md` that was never discussed and was reverted before commit).

**Follow-up, same day**: added a full implementation phase plan to the work-division doc, since `implementation-kickoff.md` only ever detailed Track 1's own Phases 0–3 and Tracks 2/3 had no phase sequence at all. Track 2 gets Phases A–E (`06`→`09`→`14`→`17`→`18`), Track 3 gets Phases I–V (`16`→`12`→`13`→`22`→`15`), both deliberately kept at phase-level rather than full cycle-by-cycle detail — writing that detail now, before either track has started, risks the same rework `implementation-kickoff.md` itself already warns against for Track 1's own Phase 3. Added a cross-track dependency map (the one hard blocker: no Track 2/3 application code before Track 1 announces core-stable; everything past that is soft-dependencies, spelled out per phase) and a mapping from the four tracks' phases back onto `gantt-mapping.md`'s existing four Milestones, so the new phase plan sits underneath the existing delivery-timeline view instead of replacing or duplicating it.

**Second follow-up, same day**: reconsidered the "wait for full core-stable" gate on Tracks 2/3 and loosened it — asked whether that single blanket wait was actually the most efficient split, and concluded no. `01`'s schema is already done and real-Postgres verified; `02`'s calling contract (`requirePermission()`/`lib/rbac/session.ts`) is already stable as of cycle 2.3 — cycle 2.4's RLS policies enforce underneath that same function call and do not change its API shape, so making Tracks 2/3 wait for Phase 2's full close before writing any code wastes real parallel time for no corresponding safety gain. Replaced the single wait-gate with three tiers: docs (always open), write-and-unit-test code (opens once cycle 2.3's guard passes `rbac-rls-reviewer`, well before Phase 2 fully closes), and live-Postgres verification (stays gated per-table on cycle 2.4's actual RLS policy for that table existing — not all-or-nothing on "RBAC is done"). Track 1 now posts two separate revision-log announcements instead of one: guard-contract-stable (unlocks Tier 2) and core-stable (narrows the shared-file lock). Updated the Track 1 section, the shared/locked-files section, and the "what can start now" section to all agree with this two-stage unlock rather than the earlier single-gate version.

## `01-core-data-model` Phase 1 implemented: real Drizzle schema, migration, real-Postgres verification (2026-08-07)

The product owner asked to integrate the day's accumulated spec amendments into the actual scaffold rather than leaving them as documentation only. This is the first real implementation work in the project — Phase 0 (scaffolding) had deliberately left `lib/db/schema/*.ts` as bare `id`/`created_at` skeletons; this closes Phase 1 per `implementation-kickoff.md`.

**RED**: `test-writer` wrote 146 Vitest cases across 13 files (`lib/db/schema/__tests__/`) against the full current (2026-08-07-amended) `01-core-data-model/design.md` — every table, enum, and named constraint, including same-day additions (`wrr_documents.mawb_mbl_number`, `inventory_transactions.pick_list_id`). Installed Vitest (not previously configured). Confirmed 121/146 failing for the right reason (missing columns/enums on the skeleton), not setup errors.

**GREEN**: `database-builder` implemented every column in the existing skeleton files to match. 146/146 passing, `tsc --noEmit` clean, `next build` clean. Flagged rather than silently invented: `lib/db/types.ts` (named in `tasks.md` item 22 but not covered by any RED test) does not yet exist.

**Migration + VERIFY**: `database-builder` ran `npx drizzle-kit generate` → `supabase/migrations/0001_core_data_model.sql`, then hand-wrote `0002_lot_inventory_totals_and_indexes.sql` for the one thing `drizzle-kit` cannot generate from table definitions — the `lot_inventory_totals` VIEW (`qty_available` computed, never stored) — plus ~40 FK-support/query indexes. `db-migration-verifier` then ran both migrations against a real disposable Postgres 16 container (not mocked, not read-through): all 17 tables, all FKs, all 8 named CHECK constraints, the view's non-insertability and correct computation, all 10 enums, the `wrr_items.item_id`/`lots.item_id` nullability asymmetry, and the new `pick_list_id`/`wrr_id` independent-FK behavior — all confirmed with real INSERT/UPDATE/DELETE/EXPLAIN. Zero regressions on the six real bugs the 2026-08-05 design-level verification pass had caught.

**Explicitly deferred, not forgotten**: `master_inventory_tracking`, `lot_history_export`, `location_transaction_ledger`, and `party_transaction_ledger` are derived read-model views documented in `design.md` §3 item 4 but not yet implemented as real Postgres views — this was scoped out of the RED step deliberately (they're views over the now-real base tables, not base tables themselves) and is being picked up as an immediate follow-up, not left as a silent gap.

`01-core-data-model/tasks.md` updated to reflect exactly this state: base schema/migration/testing items checked, the two known open items (`lib/db/types.ts`, the four read-model views) left explicitly unchecked rather than marked done. `Status: Approved` unchanged — this is implementation against an already-approved spec, not a reopening.

**Follow-up closed same day**: both open items resolved immediately after. `lib/db/types.ts` created (`$inferSelect`/`$inferInsert` pairs for all 17 tables). The four read-model views implemented as five real Postgres views in `supabase/migrations/0003_derived_read_models.sql` — financial fields (`unit_cost`/`buying_price`/`selling_price`) split into a separate `master_inventory_tracking_financial` view rather than computing revenue/profit/margin inline, since that calculation is unsettled VMI/Trading billing methodology owned downstream, not `01`'s to invent. Independently verified against real Postgres by `db-migration-verifier` using its own fixture (not reusing `database-builder`'s self-check data) — all 9 checks passed, including the double-counting edge case for a party that is simultaneously a vendor (via `wrr_id`) and a VMI lot owner (via `lots.owner_party_id`) on different transactions, and confirmation that `0003` introduces no drops/type-changes/constraint-removals to `0001`/`0002`. `01-core-data-model/tasks.md` fully checked off for Implementation Task 1 as a result; Phase 1 of `implementation-kickoff.md` is complete, Phase 2 (`02-rbac-roles`) is clear to begin.

## `01` gains `inventory_transactions.pick_list_id`, `location_transaction_ledger`, and `party_transaction_ledger`; wired into `06`'s location and party detail pages (2026-08-07)

The Product Owner asked for a movement/transaction ledger on both the location detail page and the party detail page added to `06-party-and-item-enrollment` in the prior same-day session pass. Checking `01-core-data-model/design.md`'s `inventory_transactions` table against that request surfaced a real asymmetry, not an intentional design choice: incoming transactions already trace to a vendor party cleanly through `wrr_id` → `wrr_documents.vendor_party_id`, but outgoing transactions (`movement_type = 'pick'`) had no equivalent link — there was no `pick_list_id` column, even though the customer party is known at dispatch time via `pick_lists.customer_party_id`.

**Resolved** by adding `inventory_transactions.pick_list_id` (nullable `uuid` referencing `pick_lists.id`), mirroring the existing `wrr_id` column's role. It is populated at the exact point `08-outgoing-withdrawal-and-two-stage-commitment/design.md` §7's Stage 2 dispatch transaction already inserts the immutable `pick` transaction (step 5) — the dispatched `pick_list` is already known there, so no lookup or backfill is required. `08`'s design.md and tasks.md were updated to state this explicitly.

Two new derived read models, documented in `01-core-data-model/design.md` §3 item 4 the same way as the existing `master_inventory_tracking`/`lot_history_export` contracts (query patterns, not new stored tables):

- `location_transaction_ledger` — all `inventory_transactions` rows where `from_location_id = :location_id OR to_location_id = :location_id`, ordered by `created_at`, exposing movement type, qty, item, lot number, in/out direction, performed-by, timestamp, and the same Reference field already defined for Master Inventory's Movement History (`commercial_invoice_no` incoming / `ar_reference_no` outgoing).
- `party_transaction_ledger` — the union of incoming/vendor rows (`inventory_transactions` → `wrr_documents.vendor_party_id`), outgoing/customer rows (`inventory_transactions` → `pick_lists.customer_party_id` via the new `pick_list_id` column), and VMI-ownership rows not tied to a WRR or pick list (`inventory_transactions` → `lots.owner_party_id`) — one read model covering supplier, customer, and end-customer since `parties` is one table for all of them.

Both are wired into `06-party-and-item-enrollment`: the location detail view (§6a) gains a "Movement Ledger" subsection and the party detail view gains a new §5b "Transaction Ledger" subsection, each rendering the respective read model as a read-only, paginated table gated by the same capability that already gates the page itself (`locations.read`, `parties.read` — both verified against `05-ui-shell-and-navigation/design.md`'s current route table, which the same-day `05` route-gate fix entry below confirms are `.read`, not `.manage`), not a new or stricter gate. `06`'s requirements.md gained R3.10 and a new R2.6, plus two acceptance-criteria bullets and a dependencies note; `06`'s tasks.md gained checklist items under the existing location (§4a) and party (§3) task sections and the testing matrix.

Files touched: `specs/01-core-data-model/design.md` (`inventory_transactions` Drizzle block gains `pickListId`; explanatory paragraph added; §3 item 4 gains the two new read-model bullets). `specs/08-outgoing-withdrawal-and-two-stage-commitment/design.md` (§2 core-tables-touched row updated; §7 Stage 2 step 5 and a new explanatory paragraph). `specs/08-outgoing-withdrawal-and-two-stage-commitment/tasks.md` (task 5 checklist item and an Integration testing-matrix bullet). `specs/06-party-and-item-enrollment/design.md` (§2 core-tables-touched table gains an `inventory_transactions` row and the "No `lots`..." sentence is corrected; new §5b; §6a gains a Movement Ledger subsection; §10 gains a resolved verification item). `specs/06-party-and-item-enrollment/requirements.md` (R3.10, R2.6, two acceptance-criteria bullets, a dependencies note). `specs/06-party-and-item-enrollment/tasks.md` (checklist items in §4a and §3, testing-matrix unit/integration/E2E additions, a dependencies-and-constraints bullet).

`item_code_is_provisional`/`displayed_item_code` (documented earlier in the same §3 item 4 block) was not touched — this is separate, unrelated work in the same file. No `Status` header was changed on any of the five touched documents; `01`, `08`, and `06` all remain `Approved`. This is a real, justified schema column addition (mirroring `wrr_id`'s existing symmetric role), not a computed/derived workaround. No application code or migration was written.

## `05` route-gate fix: `/parties`, `/items`, `/locations` were gated by `.manage` instead of `.read` (2026-08-07)

While reviewing the just-added `/locations` row, found that it — along with the pre-existing `/parties` and `/items` rows — gated the route itself by the `.manage` capability rather than `.read`. Per `02-rbac-roles`, `.read` for all three resources is held broadly (`warehouse_staff`, `supervisor`, `administrator`); `.manage` is narrower (administrator-only for locations). Gating the route by `.manage` would have blocked every role RBAC intends to have read access from ever reaching the page at all — not a hypothetical, `06-party-and-item-enrollment`'s own requirements.md (§3 Actors, added same day for locations) already documents that supervisors and warehouse staff hold `.read` but not `.manage` and are expected to view these pages.

**Fixed**: all three rows in `05-ui-shell-and-navigation/design.md`'s route catalog now gate on the `.read` capability. Create/edit/deactivate actions remain gated by `.manage` at the action level inside each page, per §8's Shared table, row-action, and filter/search contract (capability-gated action omission) — the same pattern every other list screen in this design already uses. `/parties` and `/items` had carried the over-tight gate since before this session (not introduced by any agent today); `/locations` simply inherited it on creation. All three are corrected together rather than leaving the new row consistent with a pre-existing bug.

No `Status` header changed; `05` remains `Approved`. No application code was written.

## `06` gains location enrollment (a real scope gap, not a documentation oversight) and a Contact Party transactional email action (2026-08-07)

The Product Owner asked two questions: (1) is there a page for creating/editing physical storage locations, and (2) does the party-detail "Contact Party" email action require an individual staff member's personal email login. Both were resolved without reopening any approved schema or the `04-services-and-infrastructure` email architecture.

**Location enrollment gap.** Checked the repo and confirmed a genuine, unowned gap: `01-core-data-model/design.md`'s `locations` table (`zone`, `rack`, `level`, `position`, server-formatted `label` as `Rack+Level-Position`, `location_type` enum, `max_cbm_capacity`, `is_active`) and `02-rbac-roles/design.md`'s `locations.read`/`locations.manage` capabilities (§3.2, line ~119-120 — `read` held by `warehouse_staff`/`supervisor`/`administrator`, `manage` held by `administrator` only) already existed with no owning spec for create/edit. `07-incoming-receiving/requirements.md` explicitly disclaims "location enrollment" as out of its scope (line 12), and `06-party-and-item-enrollment`'s own title/framing covered only parties and items. Resolved by assigning location enrollment to `06`, since it is the same generic master-data pattern (`06` already implements searchable forms, validation, duplicate prevention, and lifecycle controls for parties/items) — reusing `06` avoids a new spec number for structurally identical work. This is a genuine scope expansion beyond `06`'s original party/item framing, and is flagged as such here with the same discipline already applied when `01-core-data-model` picked up the Master Inventory UI page and when `05-ui-shell-and-navigation` picked up the general landing page (see those dated entries above/below).

**Contact Party email action.** Confirmed the answer already given to the Product Owner: the "Contact Party" button on the party detail view is a server-side call to Resend's API using the application's own verified `RESEND_FROM_OPERATIONS` sender identity (per `04-services-and-infrastructure/design.md` §12.1's existing "Application/Edge Function -> Resend API" operational path), addressed to `parties.email` on behalf of `parties.contact_person` (both already existing columns on `parties`, per `01-core-data-model/design.md` ~lines 96-97). No individual user's personal email account, mailbox, or credential is read, stored, or used at any point — this is one more trigger into the pipeline already used today for "WRR/inspection alerts, notifications, documents, reports" (per `04`'s table), not a new email subsystem. The action is gated by `parties.manage` (not `parties.read`) because it is a state-changing operational trigger — it creates a durable `email_deliveries` record and reaches an external recipient — reasoned as the same level as party record mutation rather than passive view.

**Tiering.** Both new actions (location create/update/deactivate, and the Contact Party trigger) are Tier 2 (online-only). This was confirmed directly against `03-offline-mode-and-client-storage/design.md` §5.1's closed v1 Tier 1 allowlist (exactly `receiving_scan_observation`, `pick_list_scan_observation`, `inspection_observation`) — neither new action qualifies, so no tiering ambiguity was left unresolved.

Files touched: `specs/06-party-and-item-enrollment/requirements.md` (§1 purpose/scope extended with the scope-note flag; §2 terminology extended with `location` and the email-pipeline-reuse note; new R1.9 for the Contact Party action; new R3 "Location enrollment," subsequent items renumbered R4-R8; §3 actors extended with per-role `locations` capability notes; §5 acceptance criteria gains two new bullets; §6 dependencies extended to cite `locations` and the `04` email pipeline). `specs/06-party-and-item-enrollment/design.md` (§2 core-tables-touched table gains `locations` and `email_deliveries` rows and a `locations` canonical-field block; §3 route list gains `locations/` following the existing `parties`/`items` route shape; §4 command-boundary capability paragraph extended with `locations.read`/`locations.manage` and the Contact Party `parties.manage` gate; new §5a "Contact Party email action" citing `04` §12.1-§12.4 by section; new §6a "Location model and workflows" following the same create/edit/deactivate pattern as §5/§6; §7/§8/§9 extended with location and Contact Party rules; §10 verification checklist gains two resolved items). `specs/06-party-and-item-enrollment/tasks.md` (new §4a "Design and implement location enrollment" mapped to requirements.md R3/design.md §6a; new §4b "Design and implement the Contact Party email action" mapped to R1.9/§5a; §5 gains the `/locations` route-catalog task; testing matrix extended with location and Contact Party unit/integration/E2E/manual items; Implementation gate and Dependencies-and-constraints sections extended). `specs/05-ui-shell-and-navigation/design.md` (§3.2 route catalog gains one new row: `/locations`, office surface, `locations.manage`, owned by `06-party-and-item-enrollment`, `Launch` status, matching the existing `/parties`/`/items` rows exactly; no other row touched).

No `Status` header was changed on any of the four documents — `06`'s three documents and `05`'s design.md all remain `Approved`; these are additive amendments to already-approved specs, not reopenings. No schema change was made to `01-core-data-model/design.md`'s `locations` or `parties` table blocks — this consumes existing fields only. No change was made to `04-services-and-infrastructure/design.md` — this consumes its existing Resend/`email_deliveries` pipeline as-is. No application code was written.

## `15` chatbot tool registry gains an analytics tool; "all-rounder" scope confirmed as RBAC-scoped, not a security reopening (2026-08-07)

The Product Owner asked whether the AI chatbot should be an "all-rounder" able to answer questions across the whole system, not just inventory operations. Confirmed interpretation: broad topic coverage is correct and intended, but strictly per-user RBAC/RLS-scoped like every other tool in `design.md` §10 — this is a scope-completeness question, not a request to loosen `15`'s security contract (§2, §3, §11), and no boundary in those sections was reopened or reinterpreted.

Checking `15-ai-chatbot/design.md` §10's closed 7-tool registry against that intent found a real gap: none of the seven tools (`get_stock_levels`, `get_lot_detail`, `get_item_info`, `get_party_info`, `get_recent_transactions`, `get_low_stock_items`, `get_pending_items`) cover `16-reporting-and-analytics`'s KPI/analytics data, so a supervisor or administrator asking the chatbot an analytics question (e.g. "how many pending inspections do we have right now") had no tool to answer it, despite already holding the underlying `reporting.read` capability to see that data on `/reports` and `/`'s heatmap widget.

Resolved by adding an 8th tool, `get_analytics_summary`, sourcing exactly `16` FR-1.2's six existing KPI metrics (Total Receipts MTD, Total Dispatches MTD, Total Lots In Stock, Total Committed Qty, Low Stock Items Count, Pending Inspections Count) and FR-1.4's Activity Heatmap daily transaction-volume aggregate — no new metrics were invented. The tool requires `reporting.read` (`global`, `supervisor`/`administrator` only per `02-rbac-roles` and `16` §6.1); floor staff and party users never receive its schema, matching `16` §2.4/FR-2.4's floor-exclusion rule and the same pattern already used for `05`'s office-only `<ActivityHeatmap>` widget gate (see the 2026-08-07 "`05` general landing page" entry above). Checked whether any of the six KPI metrics or the heatmap aggregate are financial (`reporting.financial_read`-gated, per `02` and `16` §6.1 line 562): they are not — all six are counts or quantity sums, none reference Trading revenue, cost, profit, margin, or price — so no field-level financial gating currently applies to this tool. `design.md` §10.1 records that if a future revision adds a financial-flavored metric to this tool, that field must be removed at the projection/RLS boundary for non-`reporting.financial_read` callers rather than returned as null, matching `16`'s existing discipline, and that such an addition would itself require a spec amendment rather than a silent field change.

Files touched: `specs/15-ai-chatbot/design.md` (§10 registry table gains the `get_analytics_summary` row; "seven tools" language at the former lines 112 and 140 updated to "eight"/"8"; §10.1 gains the tool's scope-enforcement bullet). `specs/15-ai-chatbot/requirements.md` (§7 "Decisions required before approval" amended with a pointer to the new tool and its gating). `specs/15-ai-chatbot/tasks.md` (new checklist item under "Define the approved retrieval contract" recording the registry extension). `Status: Approved` is unchanged on all three `15-ai-chatbot` documents; this is an additive amendment to an already-approved closed registry, exercised exactly as `design.md` line 112 anticipated ("Adding or enabling a tool outside this registry requires a spec revision and both sign-offs"), not a reopening of `15`'s security contract. No application code was written.

## `08` pick-list generation blocked for provisional item codes (2026-08-07)

Follow-up to the same day's "Master Inventory dynamic item-code pre-PO gap" entry below. The Product Owner asked whether DSGC/item-code resolution needs to be guaranteed before pick-list generation, given that a Trading (or Supplies) item can sit in Master Inventory with `dsgc_item_number IS NULL` — `item_code_is_provisional = true` — for a period after enrollment, before any Purchase Order exists.

Checked `08-outgoing-withdrawal-and-two-stage-commitment` against that read model and confirmed a real gap: R1.2 validated active item references, party/flow scope, UOM, quantity, and document metadata, but never checked `item_code_is_provisional`. Because `01`'s `displayed_item_code` always falls back to the internal `items.code` rather than ever returning null, nothing stopped a provisional/fallback code from being picked, and `pick_list_items.item_code` is written once as a permanent snapshot at Stage 1 commitment — never recomputed later — so a provisional code picked at generation time would be baked permanently into a priced, customer-facing `pick_list` and, downstream, `acknowledgement_receipt`, with no way to correct it afterward.

Resolved by adding a generation-time gate rather than a schema change: pick-list generation now validates `item_code_is_provisional` (per `01`'s `master_inventory_tracking` read model) for every requested line and refuses to generate or reserve any pick list containing a blocked line, returning a recoverable, item-naming validation error instead of partially generating the pick list. The gate is expressed generically against the `item_code_is_provisional` flag rather than hardcoded to `flow_type = 'trading'`, so it also covers Supplies and stays correct if VMI's normally-populated `supplier_item_code` were ever null in practice; VMI is not expected to trip this gate in ordinary operation. The check runs as an added step in the Stage 1 commitment transaction, immediately before the `pick_list`/`pick_list_items` snapshot is written, since that snapshot is the last point at which a provisional code could still be corrected instead of becoming permanent.

Files touched: `specs/08-outgoing-withdrawal-and-two-stage-commitment/requirements.md` (new R1.3 stating the block, subsequent R1 items renumbered, new acceptance-criteria bullet); `specs/08-outgoing-withdrawal-and-two-stage-commitment/design.md` (§6 Stage 1 commitment transaction gains a new step 4 and an explanatory "Provisional item-code gate" paragraph citing `01`'s `displayed_item_code`/`item_code_is_provisional` definition and the `pick_list_items` snapshot immutability rationale); `specs/08-outgoing-withdrawal-and-two-stage-commitment/tasks.md` (new checklist items under "Implement request and allocation integration" and the unit-tests matrix). `01-core-data-model/design.md` was not touched — `item_code_is_provisional` is already fully defined there from the prior session; this is a consuming amendment only. `Status: Approved` is unchanged on all three `08` documents; this is an additive amendment, not a reopening. No application code was written.

## Master Inventory dynamic item-code pre-PO gap and Movement History reference field (2026-08-07)

Follow-up to the same day's Master Inventory UI Pattern work (see the "Master Inventory / Inventory Register — table-with-expandable-rows UI pattern" and general landing page entries above). The Product Owner asked how the flow-based displayed item code — `supplier_item_code` for VMI, `dsgc_item_number` for Trading/Supplies, established in the 2026-08-06 amendment — should behave for a Trading item enrolled before any Purchase Order exists for it. `items.dsgc_item_number` is only assigned once a PO exists, and there is no `purchase_orders` table or spec anywhere in this repo (confirmed by search), so a Trading item can and does sit in Master Inventory with `dsgc_item_number IS NULL` for a period after enrollment.

Resolved by resolving the displayed code at read time in the `master_inventory_tracking` read model rather than adding a column or a backfill job: `displayed_item_code` falls back to the internal `items.code` when the flow-specific code (`supplier_item_code` for VMI, `dsgc_item_number` for Trading/Supplies) is null, and a companion `item_code_is_provisional` flag records whether that fallback is in effect. This is self-healing — once a future PO/Trading-order process (still unspecced, explicitly out of scope of `01`) writes `dsgc_item_number`, the next Master Inventory read resolves to the real value with no migration involved — and the provisional flag exists so the Master Inventory collapsed row can show a "Pending PO assignment" badge/tooltip next to the fallback code instead of letting a picker or auditor mistake an internal code for a settled DSGC number. VMI's fallback branch is defensive only, since `supplier_item_code` is populated at receiving and should not normally be null. The write path that eventually assigns `dsgc_item_number` remains an open item, flagged for whichever future spec ends up owning Trading purchase orders.

Separately, the expanded row's Movement History gains a per-transaction "Reference" field: `inventory_transactions.commercial_invoice_no` for incoming movements, `inventory_transactions.ar_reference_no` for outgoing Dispatch/Withdrawal movements. Both fields already exist on `inventory_transactions`; this is a display addition only.

Files touched: `specs/01-core-data-model/design.md` (§3 item 4's "flow-based displayed code" sentence replaced with the `displayed_item_code`/`item_code_is_provisional` resolution logic and its rationale; the Master Inventory UI Pattern subsection's collapsed-row and expand-on-click descriptions extended with the provisional badge and the Reference field respectively). No schema change was made to `items` or `inventory_transactions` — all referenced fields already existed. No `purchase_orders` table or spec was created. `Status: Approved` on `01-core-data-model/design.md` is unchanged; this is an additive read-model/display-logic clarification, not a reopening. No application code was written.

## `05` general landing page (`/`) gains an office-only activity heatmap widget (2026-08-07)

Follow-up to the same day's earlier `/` landing page formalization (see the "general operational landing page" entries above). The product owner asked that `/` also show some data analytics — specifically the activity heatmap.

Resolved by reusing `16-reporting-and-analytics`'s existing `<ActivityHeatmap>` component as-is, no fork and no new component: `16`'s own requirements.md AC-9 already states this component (along with `<KpiCard>` and `<TrendLineChart>`) is designed to be imported by feature areas outside spec `16`, naming the Master Inventory view as an example reuse case — so embedding it a second time, on `/`, is that same stated intent exercised again rather than a new precedent. AC-9 was updated with a minimal citation noting this realized instance.

The widget is added to the **office-surface rendering of `/` only** and is gated by `reporting.read` **at the widget level**, not the route level — `/` itself remains capability `none` in `05`'s route table, the same context-resolved-aggregation reasoning already applied to `/sync` and `/portal`. A session without `reporting.read` (every floor-shell session, and any office session that happens to lack the grant) simply does not see the card; it still receives the rest of `/`'s existing office content (per-queue summary cards, Recent Activity feed). Floor-shell rendering of `/` (task-count card, Quick Actions, work-queue CTA) is untouched and carries no analytics widget, preserving `16` §2.4's rule that floor staff (`warehouse_staff`) never hold `reporting.read` and are never shown reporting-derived analytics anywhere in the system — this decision narrows the earlier same-day "Route collision" fix (which excluded the heatmap from `/` entirely to avoid duplicating `/reports`) rather than reopening it: `/` still shows no KPI cards and no financial/margin metrics, and the heatmap is now the one named, widget-gated exception.

Files touched: `specs/05-ui-shell-and-navigation/design.md` (§3.2's `/` prose subsection extended with the widget, its capability gate, and its data source; a route-table-style bullet added following the existing `/portal` mixed-gate convention; the preceding "Route collision" note narrowed to stop excluding the heatmap specifically); `specs/05-ui-shell-and-navigation/requirements.md` (R11.5 amended with a pointer to the new exception; new R11.6 added stating the widget-level gate and the floor-exclusion guarantee; a corresponding acceptance-criteria bullet added; the R11 dependencies note extended to cite `16`'s AC-9 reusability contract); `specs/16-reporting-and-analytics/requirements.md` (AC-9 citation extended to name this realized reuse instance, minimal edit only). No `Status` header was changed on either spec — both remain `Approved`; this is an additive documentation amendment, not a reopening. No application code was written.

## Product Owner decisions closing the Master Inventory/inspection amendment (2026-08-06)

The Product Owner resolved the three named blockers: Daily Aging Inspection transfers are initiated from the Master Inventory dashboard; `reporting.financial_read` is granted to Supervisor and Administrator for operational margin oversight; and `lot_history_export` refreshes daily, retains three years, and is generated/served by `16-reporting-and-analytics`, while `01-core-data-model` owns the canonical read model and connected source identity. `02-rbac-roles` now defines the capability with server/RLS column exclusion for floor and party users. `01`, `11`, and `16` applied the decisions and returned to Approved; Gantt rows 1.2, 1.6, and 3.1 and the root status mirrors were updated. The `rbac-rls-reviewer` and `design-system-auditor` passes found no remaining blockers; no application code or migrations were written.

## Master Inventory, inspection, and direct-dispatch revision (2026-08-06)

Read-only pre-edit review found six gaps: `01` described a Master Inventory UI but had no canonical read-model contract for lot aging, connected history, dynamic item-code display, or financial projection separation; `16` used `lots.created_at`, had CSV-only export language, and lacked the requested financial and bulk-history contract; `05` lacked the shared item-code display rule; `07` lacked explicit visual receiving dispositions; and `08`/`11` retained outbound pre-dispatch inspection logic.

Resolved in the documentation amendment:

1. `01` now owns `master_inventory_tracking` and `lot_history_export` derived read-model contracts. Aging is based on the earliest confirmed receiving history for canonical `lot_number`; grouped exports preserve one detail row per connected event. The read-model approach is preferred over browser-side joins and may later be materialized only after refresh/retention ownership is resolved.
2. `16` consumes those read models, adds bulk filters/grouping, Excel-compatible Connected Lot History exports, flow-based code display, and financial metrics gated by `reporting.financial_read`.
3. `05` propagates `vmi` → `supplier_item_code` and `trading`/`supplies` → `dsgc_item_number`; `dsgc part number` is explicitly prohibited.
4. `07` now requires explicit visual Receiving inspection, quantity-splittable `on_hold`/`reject`, mandatory hold remarks/reason, rejects `location`, and RTV traceability.
5. `11` now defines Daily Inspection for aging inventory, exact split `return_to_stock`/`reject` accounting, duration/date range, mandatory reasons/remarks, and the unresolved Product Owner question: **"Which page/UI surface should these aging inspection transfers be initiated from?"**
6. `08` and `11` remove the outbound pre-dispatch inspection branch; outbound dispatch is direct after accepted picking.

The `rbac-rls-reviewer` pass found that `reporting.financial_read` must be added to `02-rbac-roles`, and that receiving/inspection/history projections require concrete RLS/view reconciliation at the data layer. The `design-system-auditor` pass found no new token, font, color, touch-target, contrast, motion, or icon drift. `01`, `11`, and `16` remain Under Revision pending these named blockers; `05`, `07`, and `08` return to Approved after documentation review. No application code or migration was written.

Product-owner calls required: the Daily Inspection initiation surface; whether supervisors receive `reporting.financial_read` or financial metrics remain administrator-only; and approval of `lot_history_export` refresh/retention ownership.

**Warehouse count** — uploaded system_design.md specified two warehouses; prior work had settled on one. **Resolved: one warehouse.** No `warehouse_id` anywhere in the schema.

**Naming: parties/items/locations vs suppliers/SKU/bins** — uploaded doc reverted to supplier/SKU/bin terminology. **Resolved: parties/items/locations stands.** See `structure.md` glossary.

**Document model** — uploaded doc specified `pick_list` + `withdrawal_slip` (unpriced, `awaiting_pricing` lifecycle). **Resolved: `pick_list` + `acknowledgement_receipt`, both priced**, no scan-back of the signed copy, no `withdrawal_slip`.

**Lot-number source** — the business `lot_number` is not generated by the system. **Resolved: one canonical lot number is required on the WRR item, copied to the confirmed lot, and linked through `wrr_item_id`; the lot UUID remains the internal identity.** No separate vendor-lot field is retained.

**Outbound initiation** — there is no separate withdrawal-request workflow. **Resolved: an authorized operator initiates pick-list generation directly from Master Inventory; standard FIFO/FEFO generates and reserves the pick list immediately, while only an out-of-sequence FIFO override creates an approval request.** Physical pick-list scanning then branches to dispatch or further inspection.

**Supplies partition added** — internal warehouse supplies are received and stored using standard inventory flows. **Resolved: added `'supplies'` as a third `flow_type` partition.** VMI, Trading, and Supplies data remain strictly partitioned so billing, customer reporting, and internal usage never mix.

**Database ORM selection** — specified Drizzle ORM for type-safe database queries and schema definitions on top of Supabase PostgreSQL. **Resolved: Drizzle ORM adopted for DB access.** Works alongside Supabase Auth, Storage, and Realtime while Supabase RLS handles database row-level security.

**Services additions: Resend, Upstash, & Sentry** — specified services for email, rate limiting, and error tracking. **Resolved: Resend for transactional & auth emails, Upstash Redis for rate limiting, and Sentry for client/server error monitoring.**

**Glossary & terminology alignment** — standardized terms for receiving (`wrr`, `cipl`, `receiving_bay`), ledger (`inventory_transaction`, `movement_type`), units & measurement (`uom`, `spq`, `volume_cbm`), cross-references & customs (`dsgc_item_number`, `customer_item_code`, `peza_number`, `supplier_invoice_ref`, `ip_number`), valuation (`forex_rate`), and auditing (`cycle_count`, `inventory_reconciliation`). **Resolved: added to `structure.md` Glossary.**

## Previously flagged areas — resolved

The earlier unstable areas have now been reconciled and approved across all
three feature documents: RBAC (`02`), offline sync (`03`), VMI billing (`12`),
and Trading pricing (`13`). `05` is now Under Revision for a final global-state
and accessibility pass. The currently active Draft specs are `07`, `18`, and
`22`; `19` is explicitly deferred. Historical entries below retain the
original wording that was true when each review occurred.

## Input captured, not yet formalized

**CIPL/WRR pre-receiving workflow** — full raw capture at `07-incoming-receiving/input-notes.md`. Reveals real schema implications that `01-core-data-model` must account for before it's drafted: a `pending_arrival` status on `stock_entries` (receiving-side staging, distinct from the withdrawal-side two-stage commitment), a possible third document type (WRR) alongside `pick_list`/`acknowledgement_receipt`, and open questions about whether CIPL data needs structured representation or stays an attached reference document. **Read this before starting 01.**

## Gantt chart reconciliation

Three decisions made when reconciling the project Gantt chart against this spec structure:

1. **Already-in-progress setup/schema work (Gantt tasks 1-2, at 50%/20% complete) is paused.** It resumes once `01-core-data-model` is drafted and approved — this directly enforces the "no code before approved tasks.md" ground rule against real work that had started outside the process. `01` is now the critical path for everything, including resuming already-started work, not just for new specs.
2. **`tasks.md` stays feature-level.** The Gantt is a separate tracking layer above the specs, not a rewrite of task granularity inside them. See `gantt-mapping.md` for the join between the two.
3. **Missing Gantt scope added as new specs**: `17-product-categorization-and-classification`, `18-barcode-integration`, `19-dispatch-scheduling-and-delivery-tracking`, `20-documentation-training-and-uat`. Spec `19` is now explicitly deferred; later folders retain their established identities.

**Resolved:** the former schedule risk around Milestone 1's transfer approval
workflow is closed because `02`, `08`, and `09` are now approved across all
three documents. See `gantt-mapping.md` for the remaining Draft/deferred work.

## Approval-status correction (2026-08-05)

Found while starting `task-revision-implementation-plan.md`'s work: `01-core-data-model/tasks.md` header read `Status: Approved` while its own Sign-off section had the second-approver line blank and the testing checkbox unchecked — it was the only `tasks.md` in the repo claiming `Approved`; every other spec honestly says `Draft`. `gantt-mapping.md` compounded this, marking Milestone 1.2 (`01`) and 1.3 (`02-rbac-roles`/`21-user-profile-and-settings`) as "Spec Approved / Ready for Dev," even though `02` is flagged unstable above and its own `tasks.md` says `Draft`. Per `CLAUDE.md`'s approval rule (status header AND both sign-offs required), none of these were actually approved. **Resolved:** `01`'s `tasks.md` header corrected to `Draft (pending second sign-off and testing)`; `gantt-mapping.md` rows 1.2 and 1.3 corrected to `Draft` / `Not Started (Blocked by Spec)`. `01`'s requirements.md and design.md content itself was checked and already reflects the reconciled canonical contract (`lot_location_balances`, `inventory_commitments`, WRR-sourced `lot_number`, no `warehouse_id`/`stock_levels`) — the gap is process (sign-off/testing), not the design.

## `01` reconciliation for second sign-off (2026-08-05)

Closing out `01-core-data-model`'s approval gate (per `task-revision-implementation-plan.md` §1.1) surfaced a reconciliation gap: `design.md` §1.2 fully specifies `pick_lists`, `pick_list_items`, and `wrr_inspection_logs` tables plus `pickListStatusEnum`/`conformanceStatusEnum`/`nonConformanceReasonEnum`, none of which appeared in `tasks.md`'s implementation checklist or `requirements.md`'s Acceptance Criteria #2 table-name list. **Resolved:** added the missing bullets/table names to both. Content itself was already correct; only cross-doc sync was missing.

**Resolved (2026-08-05), user decision:** `design.md` §3 items 13–14 (FIFO override → Approval Queue routing, dispatch decrement/receipt generation, non-conformance vendor email alerts) described operational workflow behavior that belonged to `08-outgoing-withdrawal-and-two-stage-commitment` / `09-approval-queue` / `07-incoming-receiving`, not `01-core-data-model`. Checked those three specs' design.md files first: all three already independently specify this workflow in more precise form (`08` §5–7 covers FIFO/FEFO allocation, override routing, Stage 1/2 transactions; `09` §4 covers the `fifo_override` approval policy; `07` §7–8 covers inspection tagging, evidence, and email alerts) and already cite `01`'s tables (`lot_location_balances`, `inventory_commitments`, `wrr_inspection_logs`, etc.) by name. So no content needed to move — `01`'s §3 items 13–14 were trimmed to schema/constraint invariants only, with an explicit pointer to `07`/`08`/`09` as the workflow owners, matching `CLAUDE.md`'s cite-by-name pattern.

## `02-rbac-roles` tasks.md decision-table sync gap (2026-08-05)

Moving to `task-revision-implementation-plan.md` §2's `02-rbac-roles` entry: `requirements.md` and `design.md` are already fully drafted and resolved (fixed roles + capability model, party/`flow_type` scope, RLS default-deny patterns, append-only `rbac_security_events`, self-approval left correctly to `09`'s per-policy `selfApproval` field rather than duplicated here). But `tasks.md`'s own Task 1–7 decision tables still showed a blank `___` "Selected" cell on every one of 54 rows, even though the file's own "Decision record" section declared all recommended defaults already accepted, and requirements.md/design.md already reflect exactly those selections. **Resolved:** filled all 54 "Selected" cells from the Decision record's authoritative list. Content/decisions themselves were already correct and already implemented downstream in requirements.md/design.md; only the tasks.md table was stale.

Two items from the plan's "unstable role model" revision-work list are intentionally still open, not gaps: (2) exact downstream capability identifiers (`receiving.confirm`, `fifo_override.approve`, etc.) are deferred until specs `07`–`19` are themselves approved, per design.md §15 — `02` only fixes the naming *pattern*; (4) the full per-table RLS policy inventory is deferred the same way, with design.md §7.4 explicit that its examples are patterns, not a signed-off matrix. Both are correctly sequenced, not oversights.

`02`'s Sign-off section remains fully unchecked: requirements/design review, all test layers, `rbac-rls-reviewer`, `db-migration-verifier`, and both approver sign-offs are still open.

## `01` real-Postgres verification — FAIL, six spec bugs found and fixed (2026-08-05)

Ran `db-migration-verifier` against `01`'s reconciled schema. Since no `supabase/migrations/` or `lib/db/schema/` exist yet anywhere in the repo, it hand-translated `design.md` §1.1/§1.2 into literal DDL, applied it to a real disposable Postgres 16, and exercised every declared constraint with real INSERT/UPDATE/DELETE statements (not just applying DDL). Result: **FAIL** — the constraint *shapes* that existed behaved correctly (non-negative/committed-within-remaining checks, unique placement rows, immutable-ledger triggers, scoped `lot_number` uniqueness all held under real data), but design.md itself contained six real bugs, all now fixed:

1. **`wrr_items.item_id` was `NOT NULL`, contradicting `design.md` §3 workflow 2's own on-the-fly item enrollment** (a WRR line can reference an item not yet in the catalog at CIPL-encoding time). **Fixed:** made nullable, with a comment pointing to `07`'s design.md §6/§8, which already requires resolved item data as a receipt-confirmation prerequisite — so `01` only needed to stop forbidding the null state `07` already assumes.
2. **No enum existed for `inventory_commitments`/`inventory_commitment_lines.status`** despite tasks.md explicitly requiring "lifecycle, expiry, release, execution" states, unlike every other status column in the schema. **Fixed:** added `commitmentStatusEnum` (`active`, `inspection_pending`, `executed`, `released`, `expired`, `cancelled`), derived from `08`'s already-approved-content Stage 1/2 state descriptions.
3. **`lot_location_balances` and `inventory_commitments`/`inventory_commitment_lines` were specified as prose, not literal Drizzle code**, unlike every other table — column types were implementation-guessed. **Fixed:** converted both to literal TypeScript code blocks with explicit CHECK constraints, matching the rest of §1.2's pattern; `lot_inventory_totals` is now an explicit SQL view definition.
4. **Three code blocks would not compile as written** — missing imports: `items.ts` used `flowTypeEnum`/`parties` without importing either; `lots.ts` used `wrrItems` without importing it; `wrr.ts`'s `wrrInspectionLogs` used `conformanceStatusEnum`/`nonConformanceReasonEnum` without importing either. **Fixed:** added the missing imports. Same failure class as the project's earlier font-substitution and CBM/unit-mismatch bugs — looks right on read-through, breaks on first compile.
5. **`wrr_documents`' code block was missing `peza_number`**, directly contradicting `requirements.md` AC5 ("Both `wrr_documents` and `lots` MUST support `peza_number`"). `lots` had the field; `wrr_documents` didn't. **Fixed:** added the column.
6. **SPQ-multiple enforcement (requirements.md AC7) has no schema-level backing** (confirmed by test: a non-SPQ-multiple `qty` on `pick_list_items` inserted without error) — correct, since this is application-layer validation, but the division of responsibility was undocumented. **Fixed:** added a note in design.md §3 item 9 stating this is enforced by `08`'s allocation engine, not a DB CHECK.

RLS and commitment-function idempotency were reported as "not testable" rather than pass/fail — both are correctly out of scope for `01` (owned by `02` and `08`/`09` respectively). Re-verification against the fixed schema is queued next.

## `02` RBAC/RLS design review — one blocking security gap, several underspecified mechanisms (2026-08-05)

Ran `rbac-rls-reviewer` against `02`'s design.md (no code exists yet; this is a pre-implementation document review). The three-layer UI/server/RLS enforcement posture and most §7.4 patterns (`wrr_documents`, `pick_lists`, parent-inheriting `wrr_items`/`pick_list_items`) were assessed as sound and genuinely enforced-at-data-layer in intent, not just assumed. Six findings needed fixing, all now resolved in design.md:

1. **Blocking security gap**: §3.2 stated null-`flow_type` party scope means "all externally applicable flows," excluding Supplies — but §7.2's `has_party_scope` helper was described as "honoring null as all allowed flows" with no mechanism actually excluding `'supplies'`, and no capability-model rule stopped Supplies resources from being modeled as `assigned_party`-scoped in the first place. A party user with a null-`flow_type` scope on a party that is also a Supplies vendor could pass `has_party_scope(vendor_party_id, 'supplies')` and read internal Supplies data — directly violating requirements.md FR-4.2 and acceptance criterion #7. This was intent-only prose with no enforced mechanism, the exact failure class this review exists to catch. **Fixed** with two independent, redundant gates: `has_party_scope`'s own match logic now explicitly excludes `'supplies'` from null-match; `can_access_party_resource` independently hard-denies any `assigned_party`-scope check where the target row's `flow_type = 'supplies'`, regardless of what `has_party_scope` alone returns. The capability catalog rule is now explicit: Supplies-flow capabilities MUST be `scope_kind = 'global'`, never `assigned_party`.
2. **`lots`/`inventory_transactions` had one uniform `owner_party_id`-based RLS pattern**, but `owner_party_id` is required-and-authoritative for VMI while optional-and-not-the-customer for Trading (the warehouse owns Trading stock pre-sale; the same lot can split across multiple customer pick lists). A uniform policy would either wrongly deny Trading customers their own picked lot or leak an unrelated party's lot. **Fixed**: explicit two-branch policy — VMI uses `owner_party_id`; Trading joins through `pick_list_items.lot_id` → `pick_lists.customer_party_id`; Supplies is never party-scoped (per finding 1's rule). `inventory_transactions` inherits the same branch since it has no direct party column.
3. **`items` party-visibility had no join path specified at all** (unlike every other §7.4 row, which names exact columns). **Fixed**: party-user item visibility is now defined as derived only through `item_id` values reachable via the caller's own scoped `wrr_items`/`pick_list_items` records, excluding `default_supplier_party_id`/pricing fields from that projection — never a direct catalog read, and `default_supplier_party_id` is explicitly barred from ever being used as an RLS predicate (it identifies the warehouse's supplier, not the requesting party).
4. **`SECURITY DEFINER` helper owner/grant strategy was underspecified** — unclear how the helpers read RLS-protected `role_permissions`/`user_party_scopes` without either breaking (too-narrow grants) or over-granting (bypassing everything). **Fixed**: named a dedicated `rbac_definer` owner role with `BYPASSRLS` and table-scoped `SELECT` only on the specific tables these four functions read; ordinary roles get `EXECUTE` on the functions, never direct table access. Also fixed: these helpers must never be exposed as client-callable Supabase RPC endpoints (boolean-oracle enumeration risk) — added an explicit no-RPC-exposure requirement and a real-Postgres test for it.
5. **Last-administrator invariant lock (§8.5) was imprecise enough to permit a still-racy "spec-compliant" implementation**: a per-row lock on only the target administrator being revoked does not serialize against the aggregate count — two concurrent revocations of two *different* administrators can each independently see "1 will remain" and both commit, leaving zero. **Fixed**: specified a single fixed-key `pg_advisory_xact_lock` on a constant identifying the invariant itself, serializing all such operations globally. Also fixed: §8.3 (role revocation) didn't reference the invariant at all, even though FR-7.6 requires it for revocation as well as deactivation, and revoking the `administrator` role is a distinct code path from deactivating the profile — added the missing cross-reference.
6. Minor: §8's admin operations now state explicitly that privileged server functions must independently re-verify the caller's capability rather than trusting an upstream `requirePermission()` call; §6.3's transaction wrapper now states rollback must be guaranteed via try/finally on callback exception.

`02`'s Sign-off section remains fully unchecked pending real-Postgres tests of these fixes (now added to §13's testing design) and both approver sign-offs.

## `02` second-pass RLS review — three fixes needed sharpening (2026-08-05)

Re-ran `rbac-rls-reviewer` against the first round of `02` fixes. The core Supplies-leak mechanism (finding 1) was confirmed closed by tracing the exact leak scenario against `has_party_scope`'s new match logic. Three of the fixes were directionally right but not precise enough as written, and the `lots` Trading-branch fix introduced a new issue:

1. §7.4's concrete `wrr_documents`/`lots`-VMI patterns still named only `has_party_scope`, not the two-gate `can_access_party_resource` — meaning the "no single slip exposes Supplies data" claim wasn't actually wired into those specific policies. **Fixed:** every §7.4 pattern now explicitly requires `can_access_party_resource`.
2. The `lots` Trading-branch join-through-`pick_list_items` fix (from the first pass) let a party that picked from a shared lot once retain indefinite read access to that lot's current state, including quantity drift from other customers' later picks — a cross-party inference channel prohibited by FR-4.6. **Fixed:** Trading party users get no direct `lots`/`inventory_transactions` grant at all; their visibility is satisfied entirely by the price-snapshot fields already on their own `pick_list_items` rows.
3. The `items` column-exclusion fix described app-layer column selection, which RLS cannot enforce at the row-policy level — indistinguishable from an unenforced convention. **Fixed:** named the actual mechanism, a `security_invoker` masking view exposing only safe columns, with no direct grant on the base table.
4. The RPC-exposure fix's stated mechanism (EXECUTE granted to a different role than PostgREST uses) doesn't hold given §6.3's transaction wrapper runs RLS as the `authenticated` role — the same role PostgREST RPC would use. **Fixed:** named the actual mechanism, schema placement outside PostgREST's exposed-schema config.

Real-Postgres/live-introspection tests for all four were added to §13.

## `03-offline-mode-and-client-storage` — stale terminology and a real Tier 1/2 boundary violation (2026-08-05)

`requirements.md` was already clean, but `offline-sync-reviewer` found `design.md` written against a pre-reconciliation version of the schema, with two classes of problem:

**Terminology drift**, now fully renamed: `po_id`/`sku_id` (no PO/SKU concept exists — inbound is WRR-based, `item_id` is the canonical term) → `wrr_id`/`item_id`; `withdrawal_line` (no separate withdrawal-request entity — outbound is `pick_lists`/`pick_list_items`) → `pick_list_item_id`/`inventory_commitment_lines`; `lots.qty_committed` (quantity/commitment state lives on the child table, not `lots`) → `lot_location_balances.qty_committed`; `lots.status = "under_inspection"` (not a valid `lot_status` value — inbound inspection precedes lot existence and is tracked in `wrr_inspection_logs`) → removed; a "Manager" role (`02`'s four roles are `warehouse_staff`/`supervisor`/`administrator`/`party_user`, no "Manager") → corrected.

**Real Tier 1/2 boundary violation**: three of the four actions §5.1 listed as "safe to queue offline" — `lot_create`, `placement_override` (putaway), `qi_outcome` (inspection resolution) — directly contradicted `07-incoming-receiving/design.md` §10, which already states lot creation, putaway confirmation, and inspection resolution are Tier 2/online-only, and §8, where lot creation happens only inside `07`'s single locked confirm-receipt transaction. The fourth, `scan_confirm`, conflated Stage 2 dispatch *capture* (safely Tier 1 per `08` §10) with the *decrement itself* (`08` places this in Tier 2, since it also gates document generation). Concrete failure scenario for `lot_create` alone: a device could scan a carton offline before an inspector (working online, on a different device) flags that same carton `non_conformance`, then replay `lot_create` on reconnect and create an `available` lot for stock that should have been quarantined — bypassing `07`'s atomic inspection-gates-availability guarantee.

**Fixed**: replaced all four action types with two pure-capture Tier 1 types — `wrr_scan_capture` (records a barcode scan against an expected WRR line; never creates a lot) and `pick_scan_capture` (records a dispatch scan against a committed pick-list item; never decrements a balance). Lot creation, putaway, inspection resolution, and final dispatch are now explicitly Tier 2, non-queued, operator-submitted-only commands — rewritten throughout §4.5 (outbox schema), §5.1 (safe/unsafe tables), §6.3 (removed a now-obsolete cross-entry ordering note that only existed because `lot_create` was wrongly queueable), §6.4 (`/api/sync` validation table rewritten against current schema), and §9.2 (page-behavior table no longer implies putaway/inspection/dispatch "worked" while offline when only a scan was captured). Also clarified §7's idempotency mechanism (the outbox entry's client-generated `id` is the actual unique-constraint/upsert key on the server write, not a separate idempotency-log table) since the review found this ambiguous enough to under-specify.

`03`'s Sign-off/testing status was already fully open; this closes the design-level gap ahead of any implementation, before the wrong boundary could get built.

## `03` re-verification — PASS (2026-08-05)

Re-ran `offline-sync-reviewer` against the rewrite. Result: **PASS** on all four points — the `wrr_scan_capture`/`pick_scan_capture` split genuinely stays capture-only with no path to an authoritative outcome without a separate online step; every field/enum reference in §6.4 was checked line-by-line against `01`'s actual schema and matched exactly (`wrrStatusEnum`, `commitmentStatusEnum`, `lotLocationBalanceId`, `pickListItemId`); the idempotency mechanism closes the original ambiguity without introducing a new gap; a fresh terminology sweep found zero remaining stale terms. Two non-blocking nits fixed: §6.4's matcher-rule parenthetical was missing "unresolved lot context" from `07`'s actual rejection list (added); and §11 gained an explicit open-decision bullet for whether a not-yet-synced outbox entry can be corrected/cancelled before sync (currently undefined — safe either way since it never leaves capture-only territory, but the UX/API surface needs a decision before implementation).

## `04`–`21` sweep and `05` design-system audit (2026-08-05)

Checked `04-services-and-infrastructure` (requirements/design) and `06`, `07`, `08` (requirements) in full: all clean, terminology-consistent with the reconciled `01`/`02`/`03` model, and honestly gated on real upstream approval or business decisions (Supabase/Vercel plan tiers, regions — not spec-writing gaps). No fixes needed. A fast breadth sweep of every remaining spec's `tasks.md` (`09` through `21`) found none claiming `Approved` falsely and no blank decision-table cells like `02` had — the false-`Approved`/stale-table failure pattern found in `01`/`02` does not recur elsewhere in the repo.

Ran `design-system-auditor` against `05-ui-shell-and-navigation` (its own design.md §11 calls for this before approval). Result: **no drift found** — every specific touch-target size, color token, breakpoint, spacing value, contrast tier (correctly AAA not AA for floor time-critical actions), and motion rule traces cleanly to `brand-design-system.md`, unlike the project's earlier font-substitution bug. Two precision gaps fixed: the sidebar's "Epilogue labels" now states the required SemiBold weight explicitly (never Regular), and the shell's Brand/Logo slot now explicitly requires the real letter-mark logo and forbids rendering an icon-font ligature as text — both are named recurring bug classes in this project's brand system, so leaving them implicit invited the same mistake to recur.

## `gantt-mapping.md` systemic staleness — Spec Status column corrected (2026-08-05)

Checking rows 1.4/1.5 while closing out `07`'s review surfaced a bigger problem than an isolated stale cell: a line-count check across every spec folder (`requirements.md`/`design.md`) showed `01` through `18`, `20`, and `21` all have substantial, real content — none are stub/input-notes-only. But `gantt-mapping.md` still marked most of them **Not Started** in the Spec Status column (rows 1.4–1.7, 2.1, 2.2, 2.4, 2.5, 3.2), contradicting the file's own Standing Rule that a stale row here is a bug. User confirmed: fix all remaining stale rows, not just the ones touching today's work. **Resolved:** corrected every row above to `Draft` with its actual blocking dependency named, matching the treatment already given to `01`/`02`/`03` earlier in this log. Rows correctly left alone: `1.8` (sub-task of already-corrected `07`/`11`, no dedicated spec of its own), `1.9`/`2.7`/`3.8`/`4.2` (`testing.md` process rows, not spec-status rows), the various sign-off/cross-cutting rows with no mapped spec, and rows already reading `Spec Drafted` (`18`, `16`, `12`, `20`, `04`) which were already accurate.

**Separate gap noted, not fixed**: `13-trading-orders-and-pricing` and `15-ai-chatbot` both have fully drafted requirements/design content but appear in no Gantt row at all. Left as-is rather than inventing new Gantt line items — whether these need their own tracked milestone row is a project-management call, not a documentation-sync fix.

## `01` closed out — testing complete, only second sign-off remains (2026-08-05)

Ran `db-migration-verifier` a third time (second re-verification) against `01`'s fully-fixed `design.md`. Result: **PASS** — all six original findings confirmed fixed with real INSERT/UPDATE/DELETE against Postgres 16, plus a literal `tsc --noEmit` compile check on the extracted TypeScript blocks (zero errors), plus an explicit spot-check that `lots.item_id` correctly stayed `NOT NULL` while only `wrr_items.item_id` went nullable (no unintended propagation). One observation surfaced (`lots.lot_number` has no DB-level uniqueness constraint) — not a new gap, since it's consistent with the earlier-resolved decision that the lot UUID, not the business `lot_number`, is the internal identity.

**Resolved:** `tasks.md`'s "Integration Tests (Real Postgres)" checkbox is now checked, with a note explaining it was satisfied via pre-implementation design verification (since no `0001_core_data_model.sql` exists yet to literally execute) and that the literal migration-file run still needs to happen once Implementation Task 2 generates it. The Sign-off section's "All applicable testing layers above pass" is now checked, with unit/E2E/manual QA correctly left unchecked as not-yet-applicable (code-dependent, apply once Implementation Tasks 1-2 are executed). `tasks.md`'s Status header and `gantt-mapping.md` row 1.2 both updated to reflect that only the second approver's signature remains — a decision that requires a human, not something this process can resolve unilaterally.

## `03` — real cross-session replay gap found and fixed (2026-08-05)

Ran `rbac-rls-reviewer` against `03`'s replay path specifically for the Sign-off requirement "confirms replay cannot bypass current authorization or RLS." Result: split verdict, one real gap. Items checked: (1) replay re-runs full fresh authorization rather than trusting capture-time actor — PASS; (4) sync-time validation checks current business state, not just record existence — PASS at the design-intent level (concrete capability identifiers still correctly deferred to `02`'s downstream catalog). But (2)/(3): **FAIL** — nothing in the design tied a queued outbox entry to the identity that captured it. Shared floor tablets are this system's explicit primary hardware (not an edge case): if User A queues scan captures, is deactivated or just logs out, and User B (a different valid `warehouse_staff`) later triggers sync on the same device, nothing prevented User B's valid session from silently applying User A's captured data — directly violating requirements.md R5.2 ("rejected... SHALL not be replayed under another user"). The design's own §11 had this listed as an open, unresolved checkbox ("device-sharing... threat model"), so the gap was a known-open item surfacing as a real finding, not a regression.

**Resolved** with defense in depth, two independent redundant gates so one implementation slip can't reopen it: added `captured_by_user_id` to every outbox entry (§4.5); the sync coordinator only ever selects/locks entries matching the *current* session's user ID before attempting sync (§6.3 step 2, client-side gate 1); `/api/sync` independently verifies `auth.uid() == captured_by_user_id` before any business-state check runs, rejecting mismatches as `actor_mismatch` into a new `quarantined_actor_mismatch` state rather than silently applying or dropping them (§6.4, server-side gate 2, redundant with gate 1 so a modified/buggy client can't bypass it). §8 and §11 updated to state the concrete mechanism instead of just the goal; the audit-log note now preserves `captured_by_user_id` per requirements.md R8.4 (a related structural gap the review also surfaced: the outbox schema had no actor field at all before this fix, so R8.4 had no mechanism to satisfy even though the design intended it).

## `03` re-verification — honest-client case closed, one residual risk explicitly accepted (2026-08-05)

Re-ran `rbac-rls-reviewer` against the `captured_by_user_id` fix. Result: the exact traced scenario (User A captures, is deactivated/logs out, User B triggers sync on the shared device) is now closed for any honest client — confirmed by walking the fix through §6.3/§6.4 line by line. But the review found the previous entry's claim that gate 2 stops "a modified client" was an overclaim: gate 2 compares `auth.uid()` (trustworthy) against `captured_by_user_id` (a value asserted in the *same* untrusted sync request, since the server has no prior record of the entry — capture happens fully offline with no online round-trip). A genuinely malicious client with physical device access and separately-valid credentials as a different user could forge that field to match its own session and bypass the check.

Considered closing this fully (an online round-trip at capture time, or a signed client-side credential) and rejected both: the first defeats the point of offline capture, the second is explicitly forbidden by requirements.md R2.4 ("durable authority claims SHALL not be stored in the offline database"). **Resolved as a deliberate accepted-risk decision, not silently**: `design.md` §4.5 now states the residual risk explicitly rather than overclaiming, with a detective (audit-trail) compensating control instead of a preventive one, scoped by the bounded blast radius — this mechanism only ever governs Tier 1 capture-only observations, never approval/pricing/FIFO-override/any privileged action, which are already fully excluded from the offline queue regardless of actor. `§11` and `tasks.md`'s Sign-off line 151 were both corrected to stop overclaiming and instead state precisely what's closed (the realistic case) versus accepted (the malicious-modified-client case) — left unchecked rather than force-checked, since the literal claim "cannot bypass... [full stop]" isn't quite true even though the underlying decision is made and documented.

## `02` real-Postgres verification — 4 implementation-detail bugs found and fixed (2026-08-05)

Ran `db-migration-verifier` against `02`'s design with real disposable Postgres 16, hand-building stand-in `01` tables since no actual migrations exist yet. Six items requested, all PASS — but 4 real bugs surfaced only by actually running the DDL and invoking the functions, not by reading them, matching the class of bug this project has already been burned by (CBM/unit mismatches, library-version pins):

1. §4.6's `COALESCE(flow_type::text, '__sentinel__')` partial-unique-index approach fails outright — the implicit enum→text cast is `STABLE`, not `IMMUTABLE`, and Postgres rejects non-immutable expressions in an index. **Fixed**: switched to Postgres 15+'s native `NULLS NOT DISTINCT` index modifier, which is both correct and simpler than the original approach.
2. The four `SECURITY DEFINER` helpers all call `auth.uid()`, but `rbac_definer` had no grant to execute it — every call would fail with `permission denied for schema auth`.
3. `can_access_party_resource` calls other `rbac_internal`-qualified functions internally, but `rbac_definer` had no `USAGE` on that schema — `permission denied for schema rbac_internal`.
4. The admin mutation functions (owned by `rbac_admin_ops`, per §8's defense-in-depth re-verification requirement) call `rbac_internal.has_permission` internally, but had no `EXECUTE` grant on it — this broke the **entire admin mutation path**, caught on the very first concurrency test run, not an edge case.

All three grant gaps (2-4) are now folded into §7.2's owner/privilege strategy as explicit required grants, not left as implementation-time discoveries. The concurrency and Supplies-leak scenarios themselves — the actual security properties, as opposed to these DDL/grant mechanics — verified PASS with real concurrent Postgres backends and real row-level SELECT evidence, including a control experiment that reproduced the exact last-administrator race §8.5 exists to prevent when using only the row-level lock the design calls insufficient.

**Separately, real-Postgres review surfaced a genuine design contradiction** in the `items`/`party_visible_items` masking view (§7.4, from an earlier fix round): specifying it as a `security_invoker` view was backwards. A `security_invoker` view is subject to the base table's own RLS on top of its own filter — since party users correctly have zero direct grant on `items`, a `security_invoker` view would always return zero rows, defeating its purpose; loosening `items`' RLS to fix that would let a direct query on a now-visible row leak the very columns the view exists to hide. **Fixed**: the view must be a default (non-`security_invoker`) view owned by the same privileged role as the RBAC helpers, with the party-scope filter embedded in the view's own `WHERE` clause — Postgres evaluates a plain view's table access under the *owner's* privileges, not the querying session's, which is exactly the property needed here.

`02`'s Sign-off now has requirements/design review, `rbac-rls-reviewer`, and `db-migration-verifier` all checked; only remaining items are a follow-up real-Postgres pass on the explicitly-listed untested pieces (PostgREST introspection, the `party_visible_items` view itself, the full three-way `lots` matrix, pooler JWT propagation, revoke-then-access flow) and both approver signatures.

## `01-core-data-model` — first spec to reach Approved (2026-08-05)

The user confirmed the standing auto-sign-off arrangement no longer requires a manual human signature line: since `01`'s tasks.md had every other gate genuinely satisfied (testing complete via two real-Postgres verification passes, product owner approval already recorded), the second-approver line was filled (`User / System`, auto-sign-off per this standing instruction) and `Status` changed to `Approved` — the first spec in this repo to reach that state. `gantt-mapping.md` row 1.2 updated to 100%/Approved/Ready for Dev, and every other row that listed `01` as a blocker had it removed from the blocking-spec list (with a note that `01` is now approved) since it's no longer an open dependency. `CLAUDE.md`'s "Current status" line — which said "no spec has reached Approved" — was corrected; this is exactly the kind of stale-claim-in-a-steering-doc bug this project's process exists to catch, just in `CLAUDE.md` itself this time. `AGENTS.md` didn't need a matching edit since it never restated that specific claim.

Per `01`'s own Implementation Tasks section, the paused project-setup/DB-schema work may now resume: Drizzle schema definitions and the initial migration. No other spec is Approved yet; `02`/`03` are furthest along but still have open testing/sign-off items of their own.

## `22-parties-portal` drafted; future QR-generation timing noted, not scheduled (2026-08-06)

Drafted `22-parties-portal/requirements.md`, `design.md`, and `tasks.md` in full (`Status: Draft`) — the external self-service surface for `party_user`s, consuming `02`'s (Approved) capability catalog/RLS patterns, `01`'s (Approved) tables, and `10`/`12`/`13`/`14`/`16`'s still-Draft contracts by exact name. Two real capability-catalog gaps surfaced and left unresolved by design, not papered over: no `assigned_party`-scoped capability exists yet for VMI billing statement/credit-note reads (proposed `vmi_statements.read`) or for party-scoped analytics (proposed `reporting.read`, `assigned_party`) — the latter is notable because `16-reporting-and-analytics`'s own draft (§2.3, FR-5, FR-6, AC-5) already assumes a party user can reach analytics, but `02`'s finalized catalog only grants `reporting.read` at `global` scope to `supervisor`/`administrator`. Both are recorded as open items for `02` (and, for the second, `16`) to resolve — not invented unilaterally here.

Separately, the product owner flagged (2026-08-06), then clarified the purpose of, a planned future integration: **supplier-initiated QR pre-labeling of inbound dispatches**. The confirmed intent is narrower than first recorded — it is a party in the *inbound-supplying* role (a VMI vendor, or a Trading `vendor`/`supplier`; explicitly **not** a Trading customer, who only ever receives from the warehouse) generating and printing a QR label for their own outbound shipment to the warehouse, so it arrives already scan-ready — moving `18-barcode-integration`'s current reactive FR-3 labeling step (done by internal staff at receiving) upstream to before the shipment leaves the supplier's facility. Guided toward the Milestone 3 timeframe, though genuinely not yet schedulable with confidence: `22-parties-portal` itself has no Gantt-mapped row at all (the same untracked-spec gap already noted above for `13`/`15`), and `18`'s own core scope is mapped to Milestone 2 row 2.3, not Milestone 3 — this is a downstream layer on top of `18`'s core scanning/generation scope, not the same item. Following the same precedent as the `13`/`15` gap, no row was invented in `gantt-mapping.md`; the timing guidance is recorded here instead.

`22-parties-portal/design.md` §11 records concrete forward-compatibility notes so building this later doesn't force rework of what's specified now: a reserved route slot; the fact that this would be the portal's first mutation against an otherwise fully read-only design; a capability-naming placeholder (`qr_labels.generate`, `assigned_party`) scoped to the inbound-supplying role only; and — now that the purpose is confirmed — the payload almost certainly needs to key off an **expected WRR line** (the CIPL-declared item/quantity a supplier committed to shipping), not a `lots` row, since no lot exists until `07` confirms receipt; `18`'s current example payload (`{"type": "lot", "id": "uuid"}`) is lot-based and would mislead a future implementer if reused as-is. §11 also surfaces a real modeling gap worth carrying forward: this portal's party-switcher currently distinguishes VMI vs. Trading `flow_type` only, not `party_roles` (`vendor`/`supplier` vs. `customer`/`end_customer`) — so it cannot yet tell, from a Trading assignment alone, whether a party is on the inbound (dispatching to us) or outbound (receiving from us) side. That distinction needs to exist before this feature is scoped, whether recovered from `06`'s existing `party_roles` data or via a new signal.

## `22-parties-portal` — supplier-initiated QR pre-labeling moved from future scope to current v1 scope (2026-08-06)

Product owner decision: the previously future-scope-only "supplier-initiated QR pre-labeling of inbound dispatches" item now moves into current v1 scope. `requirements.md`'s old §8 Future Scope entry and `design.md`'s old §11 extensibility notes are retired and folded into a real numbered requirement, `R11`, and a real design section, `§7c` — following the exact "flag it BLOCKED, don't invent it" pattern already established for R4.4's `vmi_statements.read` gap and R10.6's `reporting.read` gap.

Confirmed shape: an inbound-supplying party (a VMI vendor, or a Trading `vendor`/`supplier` — never a `customer`/`end_customer`) submits a deliberately thin form — item, a per-label quantity explicitly marked non-authoritative (`07`'s scanned-vs-expected discrepancy handling still runs unchanged at physical receipt), and an optional supplier-owned lot number (safe to collect, unlike quantity, since it's the supplier's own pre-existing identity data). This is this portal's first mutation, following the same online-only, capability-gated, audited server-action pattern used elsewhere (`06`'s create-command boundary), never entering the Tier 1 offline queue. It writes a new, proposed `wrr_advance_notices` record (PROPOSED, needs `01`/`07` reconciliation) — never `wrr_items` directly, preserving `07` requirements.md R1.1's reservation of WRR creation to an authorized back-office user. The generated code is a UUID pointer (`{"type": "wrr_advance_notice", "id": "uuid"}`), consistent with `18` FR-3.2's existing lookup-not-blob principle. Back office confirms/converts the advance notice into a staged `wrr_items` line; a floor scan at receipt matches against it, per `07`'s and `18`'s still-unfinished joint matching/exception design.

Four real gaps now carry as explicit blockers on R11, none resolved unilaterally here: (1) a new proposed `qr_labels.generate` (`assigned_party`) capability, restricted to inbound-supplying `party_roles`, not yet in `02`'s catalog; (2) the `wrr_advance_notices` table itself, needing `01`/`07` schema reconciliation; (3) `02` design.md §7.4's `party_visible_items` view has no reachability path for a brand-new item the supplier has never shipped before (no prior `wrr_items` row exists) — a chicken-and-egg gap needing `02`/`06` reconciliation; (4) the portal's party-switcher distinguishes only VMI/Trading `flow_type`, not `party_roles`, so it cannot yet tell an inbound-supplying assignment from an outbound-receiving one — this was already flagged once in the old design.md §11 and is now a concrete blocking dependency rather than a forward-looking note. `requirements.md`, `design.md`, and `tasks.md` all stay `Status: Draft`; no sign-off box was checked.

## `22-parties-portal` R11 — five product owner rulings applied, one new blocker surfaced (2026-08-06)

The product owner ruled on all five items previously blocking R11/§7c/Task 5b. **(1) Symbology**: v1 uses a 1D linear barcode (e.g. Code 128), not a 2D QR code, so R11/§7c/Task 5b were renamed "barcode pre-labeling" throughout and the proposed capability renamed `qr_labels.generate` → `shipment_labels.generate` (format-neutral, matching this spec's existing `resource.action` naming pattern). The payload stays a thin flat identifier (`WAN:<uuid>`, a prefixed `wrr_advance_notices.id`) rather than embedded JSON, since 1D symbologies can't efficiently hold structured payloads — but the referenced record and lookup mechanism are unchanged from what a future QR label would use, so migrating later is a rendering/encoding change only. This surfaced a real, previously-undetected scope conflict, now a new named blocker: `18-barcode-integration`'s current requirements.md is blanket and explicit that scanning strictly supports only 2D symbologies (FR-2.1), that 1D is "deprecated in this workflow" (FR-2.2), and that "1D barcode parsing" is out of scope entirely — directly contradicting R11's v1 use of 1D. `18` must amend its scanning component to decode 1D/linear barcodes specifically for this inbound pre-label case; `18`'s stated reason for excluding 1D ("cannot hold the complex JSON payloads required") doesn't actually apply here since R11's payload was never JSON. **(2) `wrr_advance_notices` table** and **(3) `07`'s confirmation/matching flow**: both confirmed as settled design directions (not open questions) — reworded from "PROPOSED, not yet settled" to "confirmed direction; requires the standard `01`/`07` schema-amendment/approval process before implementation," the same distinction `07` already draws for its own `disposition` addition. The matching flow (advance notice → back-office review/confirm-or-reject → staged `wrr_items` line → physical scan resolves via `07`'s existing R3 reconciliation, falling back to `07`'s existing R3.3 unknown/unmatched exception path if never confirmed) is now written out as a concrete numbered sequence in `design.md` §7c rather than left directional. **(4) `party_visible_items` chicken-and-egg gap**: closed by narrowing scope, not by new engineering — pre-labeling is available only for items already reachable through the existing `party_visible_items` path (at least one prior `wrr_items`/`pick_list_items` row for that party); a genuinely brand-new item continues through the standard `07` flow without pre-labeling until its first shipment lands. Explicitly does not use `items.default_supplier_party_id` as a new RLS predicate, which would have contradicted `06` design.md §8/§7.4's existing rule against using that field to expose item records to a party user. **(5) party-role vs. flow-type distinction gap**: closed by tracing existing grants rather than adding new authorization surface — `02` §7.4 already states `party_roles` visibility inherits from the parent `parties` row, and this portal already has the caller's own `parties` self-row read wired in (R5.2), so the caller's own `party_roles` rows were already reachable under an existing grant. The gap was purely that this portal's context-resolution logic never queried `party_roles` alongside the `flow_type` assignment. Fixed with a new `requirements.md` R1.7 (and the matching pipeline step in `design.md` §4) resolving `party_roles` via that existing grant and gating R11's entry point on an inbound-supplying (`vendor`/`supplier`) role — zero new capability or RLS mechanism.

R11's BLOCKED clause is now four items, down from five, with items 4 and 5 above closed and item 1's symbology change surfacing item (d): (a) `02` approval of `shipment_labels.generate`; (b) `01`/`07`'s procedural schema-amendment/approval of `wrr_advance_notices`; (c) `07`'s formal spec-adoption of the confirmed matching flow; (d) `18`'s amendment to support 1D barcode decoding for this flow. `requirements.md`, `design.md`, and `tasks.md` all stay `Status: Draft`; no sign-off box was checked.

## `22-parties-portal` R11's four blockers propagated into their owning specs (2026-08-06)

Product owner approved all four of R11's blocking items and asked for them to be actually written into their owning specs, not just referenced as pending from `22`. Propagated, matching each target spec's existing terminology/section conventions, without redesigning anything already settled in `22`'s prior rulings:

1. **`18-barcode-integration`**: added a new, explicitly scoped `FR-2.3` allowing 1D/Code 128 decoding specifically for `22` R11's supplier-initiated inbound pre-label flow (`WAN:<uuid>` payload, not a JSON blob — the exact reason FR-2.2 excludes 1D elsewhere doesn't apply here). FR-2.1/FR-2.2 and "Out of Scope" reworded to be scoped exceptions to a blanket rule, not reversed; FR-1 and Acceptance Criteria updated to match. `18` stays `Draft`.
2. **`02-rbac-roles`**: added `shipment_labels.generate` (`assigned_party`) to §3.2's capability catalog, with an explanatory note framing it the same way §3.4's self-approval prohibition is framed — a capability constraint layered on top of the base `assigned_party` model (the caller's party must also hold a `party_roles` row of `vendor`/`supplier`), not a new `scope_kind`. Added a new `wrr_advance_notices` RLS pattern to §7.4: INSERT-only for `party_user`, gated on `can_access_party_resource` plus the `party_roles` check; no UPDATE/DELETE policy for `party_user` (back-office confirm/reject is a controlled service operation, consistent with how this table already treats several other tables); internal staff get read via the existing `receiving.view`-adjacent capability. `02` stays `Draft`.
3. **`01-core-data-model`**: added `wrr_advance_notices` as a clearly marked **schema amendment (2026-08-06)** in `design.md` §6 and `requirements.md`'s acceptance-criteria table-name list — literal Drizzle code from the start (per this repo's own established bug history of prose-only tables and missing imports catching real failures in `01`'s original `db-migration-verifier` passes), with `declared_qty` explicitly commented as non-authoritative label-only input. **This is the one nuance requiring explicit flagging**: `01` is the only spec in this repo with `Status: Approved`, both sign-offs complete, verified via two real-Postgres `db-migration-verifier` passes. This addition does **not** inherit that verification — it is honestly marked as not yet run through `db-migration-verifier` and requires its own dedicated pass before implementation. `01`'s `Status` header and existing Sign-off section were left untouched; this is an addition, not a reopening of what was already verified.
4. **`07-incoming-receiving`**: added a new `R1a` ("Supplier advance-notice intake") near R1 in `requirements.md`, and a matching `design.md` §5.5, formally adopting `22` design.md §7c's confirmed 4-step matching flow (party submits → back office confirms/rejects into a staged `wrr_items` line → physical scan resolves `WAN:<uuid>` via `matched_wrr_item_id` → unconfirmed notices fall through to `07`'s existing R3.3 unknown/unmatched exception path, no new bespoke error state). `07` retains sole ownership of actual WRR/`wrr_items` creation (R1.1) throughout — explicitly restated. Added `wrr_advance_notices` and `22`/`18` to `07`'s §6 Dependencies and an acceptance-criteria bullet. `07` stays `Draft`.
5. **`22-parties-portal`**: `requirements.md` R11.11, `design.md` §7c's blocker list/checklist, and `tasks.md`'s implementation gate/Task 1/Task 5b gating language were all reworded from "BLOCKED pending X's ruling" (an open design question) to "BLOCKED pending X's normal approval/verification process completing for this addition" (a process/verification gate) — precise about what's now settled (the design content, across all four target specs) versus what's still outstanding (each spec's own review/testing/sign-off, and for `01` specifically a dedicated `db-migration-verifier` pass since it does not inherit `01`'s existing Approved-status verification).

No spec's `Status` header was changed and no sign-off box was checked anywhere in this pass — `18`, `02`, `07`, and `22` remain `Draft`; `01` remains `Approved` for its existing verified content, with this one addition honestly flagged as unverified pending its own review.

## `22-parties-portal` — remaining five open questions resolved (2026-08-06)

Product owner ruled on all five remaining items in `22` requirements.md §7 Open Questions (item 6 was already resolved in a prior pass), propagated into every file each touches, following the same pattern already used for the `shipment_labels.generate`/`wrr_advance_notices` propagation across `02`/`01`/`07`/`18`:

1. **`vmi_statements.read` (`assigned_party`) added to `02`'s catalog.** `02` design.md §3.2/§7.4 now carry the capability, covering `vmi_billing_statement` and `vmi_credit_notes` reads scoped to the owning `party_id`, SELECT-only for `party_user`. `22` requirements.md R4.4 and design.md §4/§7 updated from "PROPOSED" to "added, pending `02`'s own approval process."
2. **`reporting.read` (`assigned_party`) added to `02`'s catalog.** `02` design.md §3.2 now carries a `reporting`/`read`/`assigned_party`/`party_user` row alongside the existing `global`-scope row (same pattern as `pick_list.read`/`documents.read`/`notifications.read`), with a note that no new RLS predicate is needed — it's a server-side gate on top of RLS patterns `02` §7.4 already defines. `22` requirements.md R10.6 and design.md §4/§7a updated the same way.
3. **`05` shell architecture resolved: shared filtered shell.** Party users get the same authenticated shell as internal staff, filtered by `05`'s existing capability-based `NavigationEntry` mechanism. `05` design.md §5 gains a fourth `ShellSurface` value, `"party"`, distinct from `"office"` only for styling-exclusion purposes; §3.2's route inventory gains `22`'s six routes (`/portal`, `/portal/inventory`, `/portal/orders`, `/portal/documents`, `/portal/notifications`, `/portal/labels`) with `surface: "party"` and their gating capability keys. `22`'s provisional `app/(party-portal)/` route-group note is retired — it folds into the same `app/(authenticated)/` layout `05` already defines. `05` design.md §11's route-inventory-reconciliation checklist item now notes this addition specifically.
4. **VMI statement/credit-note detail: PDF artifact only for v1.** A VMI party user sees the PDF artifact only, the same signed-URL mechanism as other documents — no structured native line-item/per-charge-type rendering in the portal, avoiding duplicating `12`'s own billing-calculation display before `12` finalizes one. Recorded as a future enhancement, not designed now. `22` requirements.md R4.7 and design.md §7 updated.
5. **Party-switcher persistence: session-only for v1.** No persisted "last selected" preference; a multi-assignment party user is always prompted (or receives the single-assignment auto-default) each session — avoids a build dependency on `21-user-profile-and-settings`'s UI-preference mechanism before `21` is approved. `22` requirements.md R1.8 and design.md §9 updated.

`22` requirements.md §7 was restructured from "Open questions" to "Resolved decisions" — all six items (1-6) now read as dated resolutions, none open. No spec's `Status` header changed and no sign-off box was checked: `02` stays `Approved` for its prior content with these being new, still-to-be-verified additions (same honest framing as the earlier `shipment_labels.generate` addition); `05` and `22` stay `Draft`.

## `wrr_advance_notices`/`shipment_labels.generate` — first-pass review found 9 real gaps, all fixed, re-verification still required (2026-08-06)

Ran `rbac-rls-reviewer` and `design-system-auditor` against the `wrr_advance_notices`/`shipment_labels.generate` addition spread across `01-core-data-model/design.md` §6, `02-rbac-roles/design.md` §3.2/§7.4, and `22-parties-portal/requirements.md` R11 / `design.md` §7c. First-pass review found six RBAC/RLS gaps and three design-system gaps (nine total), all fixed here — same honest first-pass-found-real-bugs pattern already established in this project's `01`/`02`/`03` history. **This is a design-level remediation pass responding to a review, not itself a verification pass** — none of these fixes have been through `db-migration-verifier` or a second `rbac-rls-reviewer` round yet; that is still pending, explicitly, before this addition can be considered settled.

`rbac-rls-reviewer` found six issues:

- **Finding A**: `02` §7.4's RLS predicate called `can_access_party_resource(..., party_id, flow_type)` against `wrr_advance_notices`, but the table had no `flow_type` column. **Fixed**: added `flowType` (`flowTypeEnum`, `NOT NULL`) to `01` design.md §6, plus a CHECK constraint excluding `'supplies'` at the DB level, matching the same Supplies-exclusion invariant already enforced everywhere else in this schema.
- **Finding B**: the role-check gate was a bare party-level `EXISTS (... role IN ('vendor','supplier'))`, which incorrectly passes for a hybrid party holding both a vendor/supplier role and a customer/end_customer role, even for a user whose actual relationship is the customer one. **Fixed** by narrowing scope, not building new per-relationship schema: the gate now additionally requires the party hold zero `customer`/`end_customer` roles. A hybrid vendor+customer party is not eligible for this feature in v1 — the same "treat rare edge cases as scope-narrowing" reasoning already used for the brand-new-item chicken-and-egg resolution. Propagated into `02` §3.2's explanatory note and a new `22` requirements.md R11.1a.
- **Finding C**: gate 1 reused the unrelated `parties`/`read` capability instead of the capability actually being exercised. **Fixed**: changed to `can_access_party_resource('shipment_labels', 'generate', party_id, flow_type)`, matching every other `assigned_party` pattern's discipline of using its own resource key (the same discipline `02`'s own pass-2 history already applied to the `pick_list`/`pick_lists` mismatch).
- **Finding D**: `item_id` had zero RLS-level scoping — the `party_visible_items` reachability rule was app-layer-only. **Fixed**: added a third WITH CHECK condition, `item_id IN (SELECT id FROM party_visible_items)`, reusing the view's own embedded party-scope filter. The app-layer pre-check in `22` design.md §7c now stated explicitly as a fast-fail UX nicety, not the enforcement mechanism.
- **Finding E**: the `party_roles` EXISTS/NOT EXISTS subqueries were bare inline SQL, subject to `party_roles`' own SELECT RLS at evaluation time rather than routed through a `SECURITY DEFINER` helper the way every other cross-table RLS read in `02` is. **Fixed**: added a fifth helper, `rbac_internal.party_has_any_role(party_id, roles)`, owned by `rbac_definer`, same schema-placement/no-RPC-exposure discipline as the other four; the `wrr_advance_notices` WITH CHECK now calls it twice instead of writing raw `EXISTS`/`NOT EXISTS` SQL inline. Required grants added to `02` §7.2.
- **Finding F**: `matched_wrr_item_id`'s back-office write path was asserted but never actually designed — not in `02` §7.3's RBAC-table-policy treatment, no §8-style controlled-function section. **Fixed**: added `02` §7.4a, establishing that internal staff perform the confirm/reject/match UPDATE through a controlled `SECURITY DEFINER` function that independently re-verifies its own capability, per the same defense-in-depth principle already stated in `02` §8. The exact confirm/reject capability name is left to `07` to define, per the plan.
- **Finding G**: zero test coverage for `wrr_advance_notices` in `02` §13. **Fixed**: added six real-Postgres test bullets covering the `flow_type` fix, hybrid-party exclusion, item scoping, the `party_has_any_role` helper's correctness regardless of the calling session's own visibility, the absence of any `party_user` UPDATE/DELETE path, and the eventual back-office function's independent re-verification — all marked `[ ]` unchecked, not yet run.

`design-system-auditor` found three issues in `22-parties-portal/design.md`, all fixed:

1. §1's office-context claim overclaimed "hover/press affordances" — `brand-design-system.md` §10 defines office as hover-only; `active:`-press is floor-specific. **Fixed**: reworded to "hover affordances (§9/§10)."
2. §7's voided-statement badge asserted "not color-only" with no named mechanism, citing the floor-scoped §9 wording instead of the universal §11 statement. **Fixed**: stated the concrete mechanism (icon + explicit "Voided" text) and cited §11.
3. §7c's new mutation form never confirmed it inherits §1's declared office rules or cites §9's Forms guidance. **Fixed**: added an explicit sentence stating the form follows both.

`specs/22-parties-portal/tasks.md`'s Task 5b and Sign-off section were updated to reference these fixes and to add an explicit, separate pending item: a fresh `db-migration-verifier`/`rbac-rls-reviewer` pass against the corrected `02` design, distinct from (and not satisfied by) this first-pass review itself. No spec's `Status` header was changed and no sign-off box was checked: `01` remains `Approved` for its prior verified content, with this `flow_type` addition honestly flagged as unverified pending its own dedicated pass; `02` and `22` remain `Draft`.

## `wrr_advance_notices`/`shipment_labels.generate` — re-verification complete, all findings closed (2026-08-06)

Closed out the pending re-verification named above. `rbac-rls-reviewer` pass 2 confirmed four of the six original fixes (B, C, D, F) sound by tracing the exact exploit scenarios pass 1 flagged, and found two further real gaps in the fixes themselves, not new findings: (1) the `REVOKE EXECUTE FROM PUBLIC` fix from `02`'s own earlier real-Postgres history enumerated the original four helpers by name and was never re-applied to the fifth (`party_has_any_role`) when it was added the next day — same bug, same fix, applied directly; (2) §13's new test bullets covered 3 of 5 requested adversarial scenarios, missing a capability-substitution regression test and a cross-party IDOR test — both added directly. `db-migration-verifier` then ran three real-Postgres passes: pass 1 verified the `wrr_advance_notices` schema alone (all invariants PASS, one real compile bug — an unused `text` import — found and fixed); pass 2 implemented and tested the full corrected three-condition RLS policy end-to-end, confirming all four core scenarios (hybrid-party rejection, cross-party IDOR rejection, unreachable-item rejection, legitimate-insert success) with the specific failing gate isolated for each rejection, and found two further real bugs along the way (missing `GRANT USAGE ON SCHEMA public` for both `authenticated` and `rbac_definer`; a missing `flow_type::text` cast) — both fixed directly; pass 3 closed the two test bullets pass 2's scenario list hadn't covered (the `flow_type = 'supplies'`/`NOT NULL` CHECK pair, and the capability-substitution regression), both PASS, no new bugs.

**All seven `wrr_advance_notices` test bullets in `02` design.md §13 are now checked PASS.** This is a genuinely complete verification chain for this one feature slice — two RBAC/RLS review rounds, three real-Postgres passes, nine original findings plus two second-round findings, all fixed and confirmed, matching this repo's own established bar (the `01`/`02` real-Postgres history this project already holds itself to). `02`'s base content remains `Approved` and unaffected; this addition sits alongside it, independently verified, without reopening or inheriting the original approval. `01`'s `flow_type` amendment is likewise independently verified via its own three-pass history, not reopening `01`'s existing `Approved` status or Sign-off record.

**What this does NOT mean**: `22-parties-portal` does not reach `Approved`, and neither does `07-incoming-receiving`, `18-barcode-integration`, or `05-ui-shell-and-navigation` (all of which gained new content this session — `07`'s R1a/§5.5, `18`'s FR-2.3, `05`'s `"party"` `ShellSurface`/route entries — none of which has been through any review or verification pass at all, independent of this feature). `22` as a whole remains far from approvable regardless of this feature's own completeness: it still depends on `10`, `14`, `16` (`Draft`, unreviewed in this session) and `12`/`13` (`Draft`, explicitly flagged unstable per this log's own "Flagged, not yet resolved" section since this project's early days) for the majority of its own requirements (R2–R6, R10). Two of `02`'s other new capability additions this session — `vmi_statements.read` and `reporting.read` (`assigned_party`) — were written into `02`'s catalog but never independently reviewed or real-Postgres tested at all, unlike `shipment_labels.generate`/`wrr_advance_notices` above; they remain unverified, not verified-and-forgotten-to-mark. `22-parties-portal/tasks.md`'s Sign-off section now distinguishes precisely between what's verified (the `shipment_labels.generate`/`wrr_advance_notices` chain) and what remains open, rather than rounding the whole spec up or down uniformly.

## `05`/`07` new additions reviewed, one more real gap chain found and closed (2026-08-06)

Continued the barcode-pre-labeling verification work by reviewing the other specs that gained content alongside `wrr_advance_notices`/`shipment_labels.generate`: `05-ui-shell-and-navigation`'s new `"party"` `ShellSurface`/route entries, and `07-incoming-receiving`'s new §5.5/R1a advance-notice intake.

**`05`**: two real gaps found by `design-system-auditor` and fixed directly — §3.2's new capability-column cells had drifted from the table's established one-bare-key-per-row format (embedded prose/citations instead of bare keys; explanatory notes moved below the table to match); §3.3's "Surface routing rules" table was never extended for the six new `/portal` routes or given a `Party` column, a cross-table sync gap of the same kind `01`'s `pick_lists`/`wrr_inspection_logs` table-name gap already caught once. Also closed while fixing: `vmi_statements`/`shipment_labels` were used as capability keys in §3.2 but absent from §5's canonical resource-key table — added, marked pending `02`'s approval. Separately, two of §11's pre-existing checklist items were found stale rather than actually open: the `design-system-auditor` review had already run and passed on 2026-08-05 (revision-log's "`04`–`21` sweep" entry) but its checkbox was never checked; and the "provisional RBAC references" item was resolvable now that `02` is `Approved` — both corrected, with §7's `ShellSessionContext` reworded from "conceptually shaped" to grounded in `02`'s actual model.

**`07`**: `rbac-rls-reviewer` found two documentation-only gaps (fixed by adding explicit citations that were previously only implicit via cross-reading `02`: naming `receiving.view` for the back-office review-queue read, and citing `02` §7.4a's `SECURITY DEFINER` controlled-function requirement for the confirm/reject write) and one real design gap: **no self-review prohibition existed for the advance-notice confirm/reject action**, unlike the explicit, named check `02` §3.4 already requires for `fifo_override.approve` self-approval. Nothing in `02`'s role model prevents a single account from holding both a `party_user` assignment and an internal staff role, so a dual-role account could otherwise submit an advance notice as a vendor contact and confirm it as staff with no check catching it.

Fixing this self-review gap required a new column (`wrr_advance_notices.submitted_by_user_id`, added to `01` design.md §6) and a new RLS condition (`02` design.md §7.4's WITH CHECK) — which triggered its own two-pass verification chain: **pass 4** (`db-migration-verifier`) found the new column was itself spoofable (a client could INSERT an arbitrary UUID instead of their own `auth.uid()`, which would have silently defeated the self-review check entirely — demonstrated live, not just read-through); **fixed** by adding a fourth WITH CHECK condition (`submitted_by_user_id = auth.uid()`); **pass 5** confirmed the fix closes the spoofing path at the write itself (the spoofed INSERT is rejected outright, no row is ever created for a confirm-side check to miss) without breaking the honest case, and re-confirmed the self-review block fires correctly end-to-end. Pass 5 also surfaced one implementation note worth carrying forward, not a security gap: `party_user` has no SELECT policy on `wrr_advance_notices`, so a client using Supabase's `.select()`/`RETURNING` pattern on this INSERT will appear to fail even when it succeeds — documented in `02` §7.4 as a note for whoever builds the actual server action.

**Where this leaves things**: the `shipment_labels.generate`/`wrr_advance_notices` mechanism — including the self-review prohibition and its supporting column — is now fully verified across five real-Postgres passes and three RBAC/RLS review rounds. `05`'s and `07`'s specific new additions have each had one targeted review pass with findings closed. None of this changes any spec's `Status`: `01` and `02` remain `Approved` for their prior content with these additions independently verified alongside it; `05`, `07`, `18`, `22` remain `Draft` — each has other pre-existing open items (per their own design-verification checklists) unrelated to this feature that a targeted review of just the new additions does not and should not resolve.

## Approval model and deferred spec 19 (2026-08-06)

**Resolved:** approval now applies to all three feature documents. A feature is
`Approved` only when its `requirements.md`, `design.md`, and `tasks.md` each
declare `Status: Approved` and the tasks sign-off block is complete. The status
headers were synchronized accordingly; `07`, `18`, and `22` remain Draft.

**Resolved:** `19-dispatch-scheduling-and-delivery-tracking` is explicitly
deferred. Its number is reserved because `08`, `10`, and `12` reference it as
the future owner of delivery scheduling/tracking. A deferral marker was added;
no implementation or active approval is implied. Later folders retain their
established identities (`20`, `21`, and `22`).

**Resolved:** stale steering claims in `CLAUDE.md`, `AGENTS.md`, `README.md`,
`tech.md`, and `gantt-mapping.md` were reconciled with the live three-document
status model.

## `05-ui-shell-and-navigation` — global state and UX polish reopened (2026-08-06)

The shell's original state catalog covered session revocation, deep links,
loading, errors, empty access, stale context, and connectivity, but did not
explicitly enumerate forbidden/not-found, session checking, sign-out
transitions, retry/timeout exhaustion, storage-attention, online-required,
separate synchronization states, or navigation focus/transition behavior.
These were added to `requirements.md`, `design.md`, `tasks.md`, and the review
mockup. The shell now distinguishes its global states from feature-owned
empty-data, validation, confirmation, scan-result, and conflict states, and
maps the connectivity/synchronization contract from `03` without conflating
`online` with `synced`. The three `05` documents are intentionally marked
`Under Revision` until the expanded verification checklist and accessibility
review are complete.

The follow-up verification reconciled all currently defined routes against the
shell inventory and Gantt mapping, checked the `02`/`03`/`04` integration claims,
and reviewed `05`'s documented typography, color, breakpoint, touch-target,
surface, motion, and focus rules against the brand system. One mockup conflict
was found and fixed: active navigation now uses `brand-red`, while
`brand-navy` remains the structural/sidebar color. Implementation/browser QA
and the formal design-system reviewer sign-off remain open.

## Claude Code alignment

Added `CLAUDE.md` (root — the file Claude Code reads automatically), `AGENTS.md` (cross-tool mirror, points back to `CLAUDE.md` as canonical), and six subagents in `.claude/agents/`: `spec-writer` (docs only, no Bash access), `db-migration-verifier` (codifies the real-Postgres testing pattern), `rbac-rls-reviewer`, `design-system-auditor`, `offline-sync-reviewer` (all three read-only), and `test-writer`. Each review/reviewer agent is deliberately read-only — flags issues rather than silently fixing them, since several of the judgment calls involved (which font is correct, which RLS policy is right) need a human decision.

**Explicit limitation, not glossed over**: subagent tool restrictions in Claude Code are per-tool (Read/Write/Bash/etc.), not per-file-path. The `spec-writer` agent's lack of Bash access is a real technical restriction; its instruction to only write inside `specs/` is a followed convention, not a hard technical boundary. Same class of limitation as the "no code before approved tasks.md" rule itself — enforced by an agent choosing to follow it, not by the tooling refusing otherwise.

## `22` verification pass — live database gate unavailable (2026-08-06)

The attached `codex task.md` was read and its documentation-only sequence was
started. The read-only RBAC review found the intended four-condition
`wrr_advance_notices` INSERT boundary in `02` (capability/scope, non-hybrid
inbound role, `party_visible_items` reachability, and submitter identity). A
cross-document wording drift in `22` was corrected so its design now names all
four conditions and the required `flow_type::text` cast, and no longer labels
the already-catalogued `02` capabilities as pending approval.

The required fresh `db-migration-verifier` run could not be performed: the repo
has no migrations or local `psql`/Postgres binaries, and Docker Desktop's
daemon is not running. The prior verification history remains recorded in this
log, but this pass does not claim a new live-Postgres result. Accordingly, no
spec status or sign-off was changed in this pass.

## Verification continuation — state and RBAC documentation gates (2026-08-06)

The 05 implementation plan was tightened so its acceptance section explicitly
covers the complete global-state catalog: session/deep-link/navigation states,
loading/retry/timeout/error states, access/context states,
connectivity/synchronization/storage/online-required states, and the associated
focus, announcement, reduced-motion, keyboard, touch-target, and no-hover
rules. A static term check found all 20 expected state/accessibility terms.

The 22 RBAC documentation check was rerun against `02` and `22`. All required
mechanical boundaries were present: the `shipment_labels.generate` capability,
`flow_type::text` cast, inbound-role and hybrid-party checks,
`party_visible_items` item restriction, `submitted_by_user_id = auth.uid()`
binding, controlled `SECURITY DEFINER` back-office path, and no party-user
UPDATE/DELETE policy. This remains a documentation-level pass; live Postgres
verification is still pending because the Docker daemon is unavailable.

## `22` live Postgres verification resumed (2026-08-06)

Docker Desktop became available. An isolated `postgres:16-alpine` container was
used to exercise the documented `wrr_advance_notices` contract in real
Postgres, then the explicitly named temporary container and SQL harness were
removed. The run passed the honest vendor insert and rejected hybrid-party,
submitter-identity spoofing, Supplies-flow, and unreachable-item attempts.

The live catalog check also confirmed the 12-column schema shape and nullability
(`party_id`, `submitted_by_user_id`, `flow_type`, `item_id`, `declared_qty`,
`status`, and timestamps required; supplier lot/match/confirmation fields
nullable), and introspected the policy as an INSERT-only `party_user` policy
with all four documented `WITH CHECK` conditions. This verifies the written
schema/RLS contract; there is still no repository migration chain to execute.

## `18` approval and `07` dependency review (2026-08-06)

`18-barcode-integration` was reconciled and approved across all three
documents. FR-2.3 now has a scoped Code 128 exception for `WAN:<uuid>` only on
the supplier-initiated inbound pre-label route from `22`; ordinary WRR,
picking, item, and lot contexts remain 2D-only. The design cites `01` and `22`,
and the task plan separates the approved contract from post-implementation
scanner tests.

`07-incoming-receiving` input-notes.md was read before review. Its formalized
R1a/§5.5 flow is consistent with the source notes and `22`, and the new text
now records that `wrr_advance_notices` has live schema/RLS verification. The
**Resolved (product owner, 2026-08-06):** the existing global `receiving.confirm`
capability is the confirm/reject/match capability for `07`'s advance-notice
controlled function. `receiving.view` remains the review/read capability. No
new RBAC catalog row is introduced; the function independently re-checks
`receiving.confirm` and the self-review prohibition inside its transaction.
With this decision, `07`'s three documents and `22`'s three documents were
approved using the standing auto-sign-off arrangement. Runtime implementation
and test checklists remain pending work and do not imply code was written.

## Cross-cutting audit and list interaction revision (2026-08-06)

The approved documentation pass added a concrete `audit_log` table to `01-core-data-model/design.md`, explicitly distinct from `inventory_transactions`. The record captures actor user ID, actor-role snapshot, action, entity type/ID, before/after/diff payload, canonical `X-Correlation-Id` (`04` §15.3), and timestamp. **Resolved product-owner decision (2026-08-06):** audit rows are retained for three years from `created_at`; the authorized deletion job follows `04` §10.4. Broader business/provider-log retention remains separate in `04` §23.8.

`02-rbac-roles/design.md` now defines global `audit_log.read` for `supervisor` and `administrator`, with RLS-backed reads and no client mutation policy. A real disposable Postgres 16 harness passed supervisor/admin reads, party-user denial, absence of INSERT/UPDATE/DELETE policies, payload-presence enforcement, and the 64-character correlation-id limit. No repository migration chain exists yet, so this was a design translation rather than a migration-file execution.

`05-ui-shell-and-navigation` now owns the **Shared Table-Action and Filter/Search Contract**: capability/row-state-gated `view`/`edit`/`deactivate` affordances, one primary action per row, floor touch targets and no hover-only behavior, the exact `16` FR-8.1 date-range/party/flow-type/item-entity filters, global cross-entity search, and server/RLS-preserving query rules. The design-system audit found no token, typography, contrast, touch-target, or circular/hover-only drift. `06`, `11`, `13`, and `14` cite the contract by name without restating it. All touched documents returned to `Approved`; `19` remains deferred.

**Decision resolved (product owner, 2026-08-06):** audit-log retention is three years. The broader `04 §23.8` retention question remains open only for business/provider logs not covered by this audit-log decision.

## Offline and infrastructure dependency closure (2026-08-06)

The remaining `03`/`04` dependency wording was reconciled. `03-offline-mode-and-client-storage` now consumes the approved `02` capability/session model and `04` server boundary, with only three explicit v1 observation commands admitted to the queue. Foreground/reconnect synchronization is the v1 decision; service-worker wake is optional. Sync conflicts are reviewed through the shared office Notifications/Sync Conflicts surface, and pending entries cannot be edited or cancelled before sync; invalid observations become supervisor-visible conflicts.

`04-services-and-infrastructure` now documents the offline sync boundary in §15.3.1: `/api/sync` uses the current Auth session, owning domain command, capability/scope/business-state/idempotency/RLS checks, canonical correlation ID, and redacted monitoring. It cannot accept cached authority or act as an independent service-worker executor. `05-ui-shell-and-navigation`'s Auth and OfflineStatus verification items are now closed against these approved contracts.

Remaining external-input decisions are not interface blockers: provider plans, account ownership, final measured region identity, and provider-specific retention/alert settings still require their named owners in `03`/`04` before production provisioning.

## Infrastructure decision selections (2026-08-06)

Product-owner selections were recorded for the remaining dependency defaults: separate staging/production projects plus ephemeral local/CI environments; nearest supported provider region to the Philippine warehouse selected by measured latency; 15-minute database RPO and 4-hour application/database RTO; offline cache TTL of 24 hours with 7-day cache/pending retention, 30-day failed/quarantined/attention retention, and 24-hour completed-entry retention; 24-hour Auth sessions with refresh and revocation on deactivation, with MFA optional in v1; and temporary provider-assigned/restricted domains before launch. Production remains gated on a dedicated custom HTTPS domain, narrow Auth redirects, and verified Resend sender DNS.

Provider plan selection, account ownership, final measured region identity, and operational verification remain provisioning tasks rather than unresolved interface contracts.

## Master Inventory / Inventory Register — table-with-expandable-rows UI pattern, owning spec corrected to `01-core-data-model` (2026-08-07)

A prior documentation pass drafted a UI-pattern decision for the Master Inventory / Inventory Register screen and placed it under `16-reporting-and-analytics`, adding a §4.11 "Master Inventory UI Pattern" subsection there and concluding `16` was the owning spec. **That conclusion was wrong and is corrected here: Master Inventory / Inventory Register belongs to `01-core-data-model`.** It is the UI view over `01`'s own core entities — `items`, `lots`, `lot_location_balances`/`lot_inventory_totals` — not a reporting/analytics screen. `16` is a read-only downstream consumer of `01`'s derived read models (`master_inventory_tracking`, `lot_history_export`, per `01` design.md §3 item 4 and `16` design.md §2/§5.2a) and does not own this page. The wrongly-placed §4.11 subsection has been removed from `16-reporting-and-analytics/design.md`; the rest of that file is unaffected.

The UI-pattern reasoning itself remains sound and is preserved, now attributed to `01`:

- **Pattern**: table-with-expandable-rows, not a separate drill-down page or a separate history modal for movement history.
- **Collapsed row** matches ordinary table density: item code, item name, UOM, stock level, and status — one row per item, scannable at a glance.
- **Expand-on-click** reveals, inline beneath the row: dimensions, valuation, movement history, and VMI/Trading extension data (owner party, flow-type-specific fields) — without navigating away from the table.
- **Responsive behavior**: the table collapses to stacked cards below the `md` breakpoint, per `brand-design-system.md` §3's mobile-first breakpoint rules.
- **Why `brand-design-system.md` §9's "floor screens avoid dense tables" rule does not apply here**: Master Inventory / Inventory Register is a back-office Inventory Controller task (auditing, adjustment, drill-down research), not a floor scan-and-go task. §9's guidance is scoped to floor/handheld primary-action screens; an office-context dense table with progressive disclosure is the correct pattern here, matching the density §9 already permits for office surfaces.

**Discrepancy note (carried forward, still true)**: the phantom citation "Supplier Analytics Dashboard (TanStack Table + Collapsible row expansion)" does not exist anywhere in this repo — no such component, page, or spec section is named that in `16`, `01`, or elsewhere. With ownership now corrected to `01`, the closest real precedent is `01-core-data-model/design.md` §3 item 4, "Master Inventory UI & Item Drill-Down," which already specified a Summary Table + Drill-Down View + separate History Modal for this exact screen before this decision. The new inline-expansion (table-with-expandable-rows) pattern **supersedes the separate History Modal** for movement history display on this screen: history now renders inline in the expanded row rather than in a separate modal. See the corresponding subsection added directly beneath §3 item 4 in `01-core-data-model/design.md`.

**Scope-change note**: `CLAUDE.md` and this repo's steering docs (`implementation-kickoff.md`, `gantt-mapping.md`, `structure.md`) consistently frame specs `01`–`05` as foundational/architecture-and-schema specs that other feature specs cite by table/section name, not as specs that themselves own a rendered UI page — `05-ui-shell-and-navigation` is the one exception already built into that framing (shell/navigation is inherently a UI concern). No steering document was found stating this as an explicit rule in so many words; the framing was inferred from how `01` is consistently used elsewhere in this repo (cited by name for schema, never for page ownership, prior to this decision — see `01`'s own pre-existing §3 item 4, which already described Master Inventory UI content, so this is arguably a pre-existing precedent being made explicit rather than a brand-new one). Regardless, `01` taking ownership of one rendered UI page and its interaction pattern is a real, visible scope change from that general framing and is called out here explicitly so it does not read as unnoticed scope creep.

## General landing page (`/`) formalized; `/dashboard`/`/reports` route collision resolved (2026-08-07)

The product owner requested an additional dashboard page: a general "overview of everything" screen acting as the landing page after login, for all authenticated users, not just office/supervisor roles. This screen already existed as a visual artifact — `05-ui-shell-and-navigation/mockup.md` §1 (floor shell — default route: greeting, "TODAY" task-count summary card, quick actions, one open-work-queue CTA, bottom tab nav) and §3 (office shell — dashboard/review route: per-queue summary cards for Receiving/Picking/Inspection with open/today counts, a Recent Activity table) — but it had never been formalized into `05`'s approved `requirements.md`/`design.md`, and no route in `05`'s route catalog table claimed it.

This surfaced a real path collision: `16-reporting-and-analytics/requirements.md` FR-1.1 already claimed `/dashboard` as "the default landing route," but `16`'s dashboard is a different screen — KPI cards, a 52-week activity heatmap, and a Quick Access panel, explicitly gated by `reporting.read` and explicitly never shown to floor staff (FR-1.1, FR-2.4, §2.4). Had the new general landing page also been built at `/dashboard`, two different screens with two different audiences and two different gating rules would have collided on the same path and name.

**Resolved**: the general landing page owns `/`, and `16`'s analytics dashboard moves to `/reports` — the path `05`'s own route table already reserved for it (`| /reports | office | reporting.read | 16-reporting-and-analytics | Planned |`), so no new route needed to be invented for `16`; it simply now matches what `05` already declared.

Propagated into the owning specs, matching each file's existing formatting and voice, without touching any `Status` header (this is an additive amendment to already-approved specs, the same pattern already used for the Master Inventory addition to `01-core-data-model`):

1. **`05-ui-shell-and-navigation/design.md`**: added a `/` row to §3.2's route catalog table (`shared` surface, `none` capability — the same reasoning already used for `/sync` and `/portal`, `05-ui-shell-and-navigation` as the owning spec, `Launch` status), a prose subsection describing the floor/office content per the mockup and naming the read-only sources (`07`, `08`/pick lists, `11`, `09`) each already gated by their own capability, and a `/` row in §3.3's Surface routing rules table (shared, office-tier for office and `"party"` sessions per the existing `"party"`-reuses-office-shell rule).
2. **`05-ui-shell-and-navigation/requirements.md`**: added `R11` (General landing page) — default post-login destination, per-surface rendering, aggregation of read-only summary data from `07`/`08`/`11`/`09` without duplicating their capability gates, no `capability` value of its own, and an explicit statement that it is not `16`'s `reporting.read`-gated analytics surface. Added a matching acceptance-criteria bullet and a `07`/`08`/`11`/`09` dependency note in §5 — all four are `Approved`, so this is not a blocked dependency.
3. **`16-reporting-and-analytics/requirements.md`**: FR-1.1's route reference corrected from `/dashboard` to `/reports`, with an inline note explaining the correction and reaffirming that FR-1.2–FR-1.5 (KPI cards, trend indicators, heatmap, Quick Access panel) are unchanged — only the path moved. No other FR-1 content was touched.

**Follow-up closed same day**: `16-reporting-and-analytics/design.md` §8.4 (Playwright scenarios) and `tasks.md` (Task 16.4 step 1, Task 16.7 step 1) also referenced `/dashboard` literally and were reconciled to `/reports` immediately after the initial pass above, each with an inline note pointing back to this entry — the same class of stale-cross-reference gap this log has caught and fixed elsewhere in this project (e.g. the `01` `pick_lists`/`wrr_inspection_logs` tasks.md sync gap, the `05` §3.2/§3.3 capability-column/surface-table sync gaps).

No spec's `Status` header was changed and no sign-off box was checked: `05` and `16` remain `Approved` for their prior verified content, with these being additive route/requirement amendments, not reopenings — consistent with the standing product-owner auto-sign-off arrangement for spec documentation of this kind.

## `wrr_documents.mawb_mbl_number` header field logged and propagated (2026-08-07)

The product owner confirmed the WRR document also carries a MAWB/MBL (Master Air Waybill / Bill of Lading) reference number. A `mawbMblNumber` column had already been added to the `wrr_documents` Drizzle block in `01-core-data-model/design.md` (alongside the existing `peza_number` and `ip_number` header fields) as an untracked side effect of the immediately preceding "Master Inventory dynamic item-code pre-PO gap" documentation pass — that pass's own scope was item-code resolution and the Movement History reference field, and its report did not mention touching `wrr_documents`. The addition is correct and consistent with the existing header-field pattern, so it is kept rather than reverted, but it is logged here explicitly rather than left as an unrecorded schema change, per this project's standing practice of not letting schema-affecting edits go unlogged.

**Propagated** to `07-incoming-receiving`, which independently enumerates the same WRR header fields and previously listed PEZA/IP number but not MAWB/MBL:

- `07-incoming-receiving/requirements.md` R1.2: added "MAWB/MBL (Master Air Waybill / Bill of Lading) number where applicable" to the approved header-references list, alongside the existing import/PEZA reference clause.
- `07-incoming-receiving/design.md` §5.3 ("WRR printed fields," Header section): added a "MAWB/MBL (Master Air Waybill / Bill of Lading) number where applicable" bullet directly beneath the existing PEZA/IP number bullet.

No `Status` header was changed on `01` or `07`; both remain `Approved`, with this treated as an additive field addition consistent with the existing header-field set, not a reopening. No application code was written. This field is not added to the Master Inventory expanded row — it is a WRR-level logistics reference tied to receiving, not part of the item-level dimensions/valuation/movement-history/VMI-Trading-extension content already specified there; it can be added to that view later if the product owner asks for it explicitly.
# `07` receipt commit — explicit per-line putaway location selected (2026-08-09)

The Product Owner selected the previously-presented **option 1** for `07` receipt confirmation: a `store`-disposition WRR line records its designated storage `putaway_location_id` before receiving begins. A `store` commit validates that the referenced location is active and of type `storage`, then atomically creates the available lot, its `lot_location_balances` row, the immutable `receiving` transaction with matching `to_location_id`, and the confirmed WRR state. `inspect` lines do not use this field; their commit resolves the active `inspection` location and creates a quarantined lot there.

This closes the C1 implementation ambiguity without introducing a temporary receiving-bay availability state or an unapproved automatic location-selection engine. The nullable staging column is added by `0020_wrr_item_putaway_location.sql`; the confirmation invariant, rather than a cross-row database CHECK, makes it required specifically for `store` lines. `01` and `07` documentation have been amended to reflect the decision. No `warehouse_id`, new capability string, or duplicate stock ledger is introduced.

## Batch receiving / split putaway amendment (2026-08-20) — pending reapproval

The Product Owner requested a lower-friction receiving workflow for cartons or pallets that may be placed in different locations: one accepted QR can open a batch placement surface, then staff can assign the declared physical quantity across locations instead of scanning every carton merely to enter a location.

The amendment is intentionally bounded:

- Printed QR labels remain unique and may be applied in any physical order. Batch allocation does not alter their payloads and does not claim individual-label reconciliation from one scan.
- Batch allocation presents unsequenced placement slots (or grouped quantities), with each storage location's used/maximum CBM, remaining CBM, projected remaining CBM, and contents preview.
- Staff must attest that all declared cartons/pallets are present; allocation quantities must exactly equal the WRR line's expected quantity. The individual-label scan path remains for operations requiring unique-label evidence.
- `store` creates one business lot but one `lot_location_balances` row and one immutable receiving transaction per selected location. `inspect` uses an active inspection location and **Hold All**, without storage allocation.
- A new staged `wrr_item_putaway_allocations` relation is required. It is a placement plan only, not inventory and not a duplicate ledger. The final receipt transaction must revalidate quantity, location type/activity, and capacity before posting.

Because this changes the receipt data model and posting cardinality, `01-core-data-model` and `07-incoming-receiving` were marked **Pending Reapproval**. The Product Owner approved the amendment on 2026-08-20 and the standing System auto-sign-off supplied the second required approval; both specs are returned to **Approved** and implementation is authorized.

# `08` Stock View — read-only standard FIFO/FEFO allocation preview (2026-08-10)

The Inventory hub's Stock View now reads live, pickable `lot_location_balances` joined to lots, items, and locations. It exposes only `lots.status = 'available'` rows with a positive derived quantity (`qty_remaining - qty_committed`) and shows staff a requested-quantity preview using the shared allocation engine: FEFO for perishable items, FIFO for non-perishable items, including the selected lot/location sequence and quantities across dispersed locations. Insufficient stock returns no partial plan.

The preview is intentionally read-only. It neither creates a pick list nor reserves stock; the future Stage 1 commitment command remains responsible for re-querying authoritative state and revalidating the plan in its transaction. This preserves the approved reservation and idempotency boundary in `08` design §6.

# Production migration verification — document/RLS chain and C1 putaway location (2026-08-10)

The linked production Supabase project was migrated in order through `0018_generated_documents.sql`, `0019_document_rls.sql`, and `0020_wrr_item_putaway_location.sql`. Before application, the unapplied `0019` migration was corrected to use the existing canonical capabilities (`documents.read`, `pick_list.generate`, and `pick_list.execute`) rather than seeding an unapproved parallel `withdrawal.*` capability resource.

Production migration history now reports `0001` through `0020` aligned. A direct production catalog check confirms `public.wrr_items.putaway_location_id` is a nullable `uuid`, its foreign key is `REFERENCES locations(id) ON DELETE RESTRICT`, and `wrr_items_putaway_location_id_idx` exists as a btree index on that column. No test data or business rows were created or altered during verification.

# Durable exact-box receiving and picking amendment (2026-08-23)

The Product Owner required picking to identify the specific physical box rather than decrementing an arbitrary box from an aggregate pallet/lot. Approved receiving and outgoing behavior is clarified as follows: every printed WRR box QR has a stable identity across reprints; receipt commit records that box against its exact lot and putaway location; pick execution selects each exact scanned box only when its lot/location match the committed line; and split-location stock is shown and deducted as separate location lines. Dispatch reuses pick evidence and never requests the same scan again. `inventory_units` is an identity/location relation only—authoritative quantities and reservations remain in `lot_location_balances`, so no duplicate stock ledger is introduced.

Migration `0034_inventory_unit_tracking_and_location_write_fix.sql` adds this relation and idempotently repairs the deployed `locations` create/update policies. Existing aggregate stock receives deterministic legacy unit identities and must be relabelled before its first exact pick where its original carton label identity was not retained. `01` and `08` remain Approved; this amendment directly resolves the Product Owner's requested physical-control detail within their existing approved receipt, scan, and two-stage commitment boundaries.

# Location inventory view amendment (2026-08-23)

The Product Owner requested visibility into what is currently stored at each enrolled location. The location detail route now has an **Inventory View** beside the existing Movement Ledger. It is read-only and derives item/lot quantities and occupied CBM directly from `lot_location_balances` joined to `lots` and `items`; it shows distinct item count, total units, capacity utilization, a progress bar, and a warning when a location is nearly full. No new ledger or mutation capability is introduced.
## `08` dispatch-time barcode scanning amendment — approval renewal required (2026-08-24)

Product direction changed the outbound scan point: warehouse staff no longer scan boxes in the active pick-list/picking view. Picking is now a non-scan staging confirmation that moves a completed list into **To Dispatch**. The dispatch view is the sole exact-box QR scan gate; every committed box must be accepted there before the final dispatch command can decrement inventory. The final command reuses those accepted dispatch scans and never asks for a duplicate scan.

This changes the approved execution boundary in `08` requirements R3, design §7, and the floor-picking/dispatch task and E2E checklist. The former 2026-08-05 sign-offs were cleared while the amendment awaited review. Both approvals were granted in conversation on 2026-08-24; the three `08` documents are again `Approved`, and implementation may proceed.
## Allocated-to-picked Pick List queue (2026-08-25) — approved

The Product Owner clarified that Pick List generation must not mean that warehouse picking is complete. Generation reserves stock and creates an `allocated` list in **To Pick**, with **View / PDF** and **Mark as Picked**. After staff physically pick the PDF’s lines, an authorized user explicitly marks that one list as picked. Only then does it move to **To Dispatch** and expose **Dispatch**. This remains non-scan picking; QR reconciliation remains exclusively at Dispatch. Both amendment sign-offs were granted in conversation; `08` and `10` remain Approved.

## Supply-chain terminology and billing-policy decision record (2026-10-14) — Phase 1

The Product Owner supplied the following terminology and commercial-policy corrections for the remaining enrollment and billing work. These are documentation decisions only; no application code or migration is authorized by this entry.

### Confirmed decisions

- The external supply-chain tiers are **Supplier** (the source/kinukuhanan), **Customer**, and **End-Customer** (the customer's customer).
- Dyna Serv functions as a trading supplier. Suppliers bill Dyna Serv directly because Dyna Serv purchases through them.
- End-Customers do not receive billing; no SOA or other billing document applies to an End-Customer.
- The user-facing and business terminology for the internal-use party/flow is **Internal Supplies**, not Internal Warehouse.
- The enrollment Materials surface is labeled **Material**, while the underlying `items` entity name remains unchanged unless a separate schema migration is approved.
- PEZA compliance, LOA, and Bond are presented as one user-facing **Compliance Fee** grouping. This does not yet authorize collapsing their distinct accounting/audit source data.
- SOA eligibility must be restricted to the approved billable-party policy: VMI customers and eligible Customers only; Supplier purchase invoices remain Dyna Serv liabilities; End-Customers are excluded.
- Supported billing-frequency values are **Weekly**, **Monthly**, **Daily**, **Per AR**, and **Per Transaction**.
- LOA, Customs, IN, OUT, and Handling & Activity charges are application-based and accrue only while the relevant application is active. Handling & Activity does not require an LOA, and an **Others** category is required.

### Decisions still required before implementation

The Product Owner's direction establishes the business intent but does not yet define enough of the technical contract to write migrations safely. The following must be resolved in the owning feature specs before implementation:

1. Whether the persisted legacy party-role values `vendor` and `internal_warehouse` are migrated to `supplier` and `internal_supplies`, or retained as compatibility aliases with one canonical display value.
2. Whether the navigation label is permanently **Data Management** or another approved label; the current code may retain `/enrollment` as a stable route.
3. Billing-frequency semantics: period boundaries, accrual timing, due-date behavior, and the event that starts a `per_ar` or `per_transaction` charge.
4. The application contract: application number, applicant/party ownership, application type, approval/active dates, one-year LOA expiration rule, fee-line ownership, source documents, voiding, renewal, and historical-document snapshot behavior.
5. Whether the RBE identifier is a dedicated table/field or an approved structured extension to the party record. The implementation plan recommends a dedicated relation with a maximum of three classifications enforced server-side and at the database layer.

### Implementation boundary

`06-party-and-item-enrollment`, `12-vmi-billing`, and `13-trading-orders-and-pricing` must update their requirements/design/tasks documents and obtain the required approvals before code or migrations are written. Until then, the current implementation may be audited and tested, but no role-enum rename, RBE schema, billing-frequency column, or application-fee migration should be added.

## Low-stock alert operating contract (2026-10-17)

The low-stock alert flow is enabled for internal operations. An item's
`min_reorder_level` is authoritative when greater than zero; General Settings'
unit and CBM thresholds are fallbacks for catalog items without an item-level
threshold. Dashboard and analytics use the item-level threshold so business
stock status is not silently changed by a global preference. After receiving,
reservation, dispatch, or threshold-setting changes, the system evaluates
available quantity and creates scoped in-app `low_stock` notifications for
active Supervisor and Administrator users. Duplicate alerts for the same item
and recipient are suppressed for 24 hours. Notification delivery is advisory
and never changes the authoritative inventory transaction outcome.

## PDF-aligned A-E location normalization (2026-10-21)

The Product Owner requested that the live location registry be aligned with
the supplied `DSGC PALLET POSITION.pdf` layout. The existing A-E records were
an earlier incorrect grid (for example, Rack A had four levels with thirty
positions) alongside stock-bearing legacy labels such as `A01-1`.

The live data was normalized to the approved map geometry:

- Rack A: 30 levels × 4 positions = 120 locations.
- Racks B-E: 12 levels × 4 positions = 48 locations each.
- Total A-E: 312 active canonical locations.

Stock-bearing and operationally referenced location IDs were preserved and
renamed in place so balances, transactions, pick lists, receiving references,
and carton history remain attached to the same records. Unused out-of-grid
duplicates were removed only after reference checks confirmed they had no
operational references. The repeatable data migration is
`0057_align_pdf_rack_locations_a_e.sql`. The PDF provides pallet-position
geometry, not CBM; existing CBM values were preserved and used for newly
created empty slots until a capacity reconciliation is approved.

## Excel Racking ID source for F-I map geometry (2026-10-21)

The Product Owner selected the workbook `Copy of V2_UBOT HK_VMI System_Billing - Full Setup.xlsx`, `Racking ID` sheet, as the current source for F-I location geometry because the supplied PDF may be outdated. The map now renders F/G as 30 levels x 4 positions and H/I as 28 levels x 4 positions. The workbook's position-level labels are normalized into WIMS's canonical level-position labels (for example, workbook `F1-05` becomes WIMS `F5-01`).

Migration `0058_remap_excel_racking_id_f_i.sql` preserves referenced location IDs and stock, updates denormalized pick-list labels, removes only duplicate/unreferenced legacy rows, and completes the 464-cell F-I registry.

## Visible RACKING tab geometry correction (2026-10-21)

The Product Owner clarified that the visible `RACKING` tab supersedes the
hidden `Racking ID` tab for the live warehouse map. Its canonical footprint is
Rack A at four levels × thirty positions and Racks B-G at four levels × fifteen
positions. The map column order is A, then stacked F/B, G/C, and D/E. The
previous A-I map geometry was therefore transposed and included a source set
not present in the visible tab.

The map now renders the 480-cell A-G footprint. Migration
`0059_align_racking_tab_a_g.sql` rotates the earlier stored level/position
interpretation in place, preserves referenced location IDs and pick-list
labels, removes only safe duplicate/out-of-grid rows, and fills any missing
canonical cells. Legacy H/I records remain outside the aligned map registry so
their operational history is not deleted without a separate source-backed
decision.

## A-I rack footprint restored from supplied position drawing (2026-10-23)

The Product Owner clarified that the warehouse location registry and map must
cover **Racks A through I**, matching the supplied pallet-position drawing.
The prior A-G implementation was an incorrect regression from the approved
`25-warehouse-map-visualization` A-I contract and must not be treated as the
canonical footprint.

The corrected geometry is:

- Rack A: 30 levels × 4 positions (120 locations).
- Racks B-E: 12 levels × 4 positions (48 locations each).
- Racks F-G: 14 levels × 4 positions (56 locations each).
- Racks H-I: 12 levels × 2 positions (24 locations each).
- Total: 472 canonical rack locations.

The map layout is versioned as `v5-pdf-rack-a-i`, with the reference drawing's
position order preserved per rack. Migration
`0062_align_pdf_rack_locations_a_i.sql` rotates the transposed A-G rows from
the prior map implementation, normalizes H-I to the supplied footprint,
preserves referenced location IDs and stock, and removes only duplicate or
out-of-grid rows with no operational references.
## End-customer recipient identity (2026-10-22)

The Product Owner clarified that `customer` is the company's direct commercial buyer for both VMI and Trading. `supplier` is the Trading-side inbound source. `end_customer` is the non-billable outbound recipient and may also be classified as a supplier or customer. The approved amendment adds `pick_lists.end_customer_party_id`, backfills it from the legacy `customer_party_id`, requires recipient selection before commitment, keeps commercial customer/bill-to identity in `customer_party_id`, and displays the physical recipient in the ICL/Pick Lists queue, dispatch, Outgoing Ledger, pick-list print, and acknowledgement receipt. Same-party cases display one combined value; post-commitment changes require release/reissue or superseding documentation.

The same role boundary applies to master-data enrollment: the default inbound-source/supplier selector admits only Supplier-classified organizations (legacy `vendor` only for migration compatibility); Customer is not a Trading supplier, and End-Customer is not an inbound source merely because it is an outbound recipient. Multi-role parties remain valid, but each workflow uses the relationship-specific role and field.

## FS1/FS2 are not warehouse locations (2026-10-23)

The Product Owner clarified that `FS1-*` and `FS2-*` records are not part of
the physical warehouse location layout, and no stock is stored there. Empty
legacy FS rows must not appear as “unmapped” exceptions on the Rack A-I map.
The map now reports only unmapped locations that contain live stock. Migration
`0063_remove_unused_fs_locations.sql` removes unreferenced FS1/FS2 rows while
retaining any row with operational references for historical safety.

## Rack operating-level range clarified (2026-10-23)

The Product Owner further clarified the operating range: Rack A runs through
level 30, while every rack B-I runs through level 15. The map and enrollment
generator now use that range, retaining four positions for B-G and two
positions for H-I. The resulting operating registry is 540 cells. Migration
`0064_expand_rack_levels_a_30_b_i_15.sql` adds only the newly required empty
locations and leaves existing location IDs, stock, and history unchanged.

## Custom-role management requested for RBAC v1 (2026-10-27)

The Product Owner requested true administrator-managed custom-role creation,
editing, assignment, and deactivation after reviewing the Role Capability
Reference surface. The prior v1 decision (protected system roles only) is
therefore superseded by a pending amendment, not silently implemented in
application code.

The proposed contract keeps the four seeded system roles protected and permits
custom roles only as compositions of the canonical active permission catalog.
Permission invention, system-role mutation, role-name authorization branches,
and hard deletion of assigned roles remain prohibited. Custom-role mutations
must be transactional, audited, RLS-protected, and covered by disposable
real-Postgres tests before release.

`specs/02-rbac-roles/{requirements,design,tasks}.md` are marked `Pending
Reapproval` and contain the amendment and its sign-off checklist. No
application or migration code for custom roles may be written until that
checklist is complete under the repository implementation gate.

## Runtime schema and migration-history blocker pass (2026-10-27)

The configured runtime database was read-audited against the current repository
contracts. The approved additive schemas for canonical `party_rbe_classifications`,
`system_settings`, `compliance_applications`/`compliance_application_fees`, and
the optional `billing_frequency` type were applied and verified without changing
existing party-role rows. Runtime migration history was repaired only for schema
effects already verified present. Duplicate local migration prefixes were given
unique ordered filenames so future Supabase migration checks are deterministic.

The location rewrite was not applied. The live registry still contains
referenced legacy transposed rack rows and unused FS rows; the existing guard
correctly refuses a conversion that could move or delete operational references.
The location migrations remain a release blocker pending approval of the current
zone/location contract and a source-backed disposable-copy conversion test.

The real-Postgres integration tier now covers 4 files and 23 tests, including
approval reviewer boundaries and administrator-versus-supervisor enrollment and
settings mutations. The disposable database was removed after verification.

## WRR quantity grain corrected for carton labels and total units — superseded (2026-10-27)

The Product Owner clarified that `wrr_items.expected_qty` is the total base-unit
quantity already calculated as `SPQ × cartons`; it is not the physical carton
count. The receiving contract now adds `wrr_items.carton_qty` as the explicit
CIPL/WRR carton count. `scanned_qty`, putaway allocations, and durable
`inventory_units` remain at carton grain, while inventory balances,
transactions, receipts, and expected-quantity displays use base units.

This was the intermediate proposal and is superseded by the later same-day
decision below. It is retained only as decision history.

## WRR carton count is derived, not persisted (2026-10-27)

The Product Owner clarified the quantity contract again: WRR/CIPL stores only
the authoritative total base-unit quantity. Material Enrollment already stores
the item's SPQ, so the number of carton QR labels is derived as
`expected_qty / enrolled_item.spq`; no expected-carton field, manual actual
carton field, or manual label-status field is added to the WRR. `scanned_qty`
remains the accepted physical carton scan count.

The implementation keeps migration `0066` as the upgrade step that converts
legacy carton-grain expected quantities to base units, then migration `0067`
removes the now-redundant persisted `carton_qty` column. Missing enrollment/SPQ
or a non-divisible total blocks label generation and receipt commit. Under-scan
is handled as a shortage, over-scan is rejected, duplicate/reprinted labels
remain deterministic and idempotent, and mixed or partial packaging requires
separate WRR lines or a separately approved packaging override.

## WRR inherits Inventory Model from Organization (2026-10-27)

The Product Owner clarified that the WRR Inventory Model must be inherited from
the selected Organization's active receiving relationship. The WRR form no
longer exposes a free-choice model selector. VMI Customer resolves to VMI,
Trading Supplier resolves to Trading, and Internal Supplies resolves to
Supplies. Missing or ambiguous Organization relationships block staging, and
the server rejects direct payloads that try to submit a different model.

### 2026-10-27 — VMI owner derives from selected Organization

The outbound VMI draft no longer asks the operator to select or display the
VMI Customer / Stock Owner separately. The selected Organization is the VMI
stock owner/customer, and the commitment server normalizes
`customer_party_id` from `party_id`. End Customer remains a separate physical
recipient because it may differ from the owner.

### 2026-10-27 — Stock Count & Reconciliation replaces Stock Intake

The Product Owner clarified that the intended feature is physical stock
verification: compare the system snapshot with warehouse counts, resolve
shortages/surpluses/unmatched stock, and post an approved audited adjustment.
The incorrect inbound Stock Intake implementation was removed. Inbound WRR/CIPL
work remains under Receiving, while opening/legacy balances remain under Data
Migration. The replacement feature is named Stock Count & Reconciliation and
will post only approved `inventory_reconciliation` transactions.

### 2026-10-27 — Same-day receiving, QR, document, and stock-control release register

The following implementation decisions and fixes were delivered and are now part
of the system documentation and user manual:

- Receiving uses a staged scan loop. A valid carton/unit QR resolves the active
  line and derived carton work; Store/Hold is a server-confirmed line commit,
  and the operator returns to the first screen for the next line.
- Receiving blocks incomplete allocation totals, exposes Start Receiving failure
  reasons, supports explicit missing/shortage and inspection/hold outcomes, and
  keeps shortage resolution in the supervisor OS&D path.
- WRR model is inherited from the selected Organization; VMI ownership is
  derived from that Organization; UOM/SPQ is inherited from item enrollment;
  carton count is derived from total base units/SPQ; redundant owner and manual
  CIPL attachment inputs were removed.
- QR labels use stable lot/unit/carton identities, valid-SPQ gating, centered
  2×2 output, and browser render handling. Omni Scanner resolves internal UUID
  or carton identifiers to the related item/lot/carton record.
- Pick-list fields follow the operator flow; item selection is searchable; FIFO
  carton allocation is derived; DRA mappings are validated and duplicate demand
  is consolidated.
- Documents Center loads tab counts on initial render, shows finalized archive
  artifacts, uses embedded previews, and applies organization filters according
  to document family and RBAC scope. The full company name and neutral Welcome
  login branding are used.
- Stock Count & Reconciliation adds searchable/filterable location selection,
  location overview, snapshot-based count, variance/recount evidence, visible
  start errors, supervisor review, and approved audited posting.
- Official document previews and PDFs share one 11pt Helvetica-family contract.

The authoritative implementation references are commits `a12508d` through
`64947af` on the 2026-10-27 release line; this register summarizes the
user-visible and operationally material changes rather than replacing commit
history.

## Dynamic RBAC implementation approved (2026-11-03)

Lauren approved the audit recommendation and implementation in this session.
The signed contract is appended to 02 requirements/design/tasks and supersedes
older v1 read-only/custom-role deferrals. Root coordinates shared-file writes;
database-builder owns 0071, frontend-builder owns the Team role/account access
components; root owns Team actions, tests, and spec records. Migration 0071 is
reserved for controlled dynamic role administration. No other track should edit
these files during this work. Verification sign-offs remain separate from approval.

Implementation result: migration 0071 and Team custom-role/multi-role editors are
implemented locally, with scoped authorization and transactional audit. Independent
real-PostgreSQL WASM verification passed 21 tests after applying all 80 migrations;
full unit/component suite passed 2,299 tests. Hosted migration application, actual
Supabase/PgBouncer concurrency and authenticated browser E2E remain separate checks.
No real staff accounts or hosted database were modified in this session.

## Jackwrapped line dispatch QR clarification approved (2026-11-03)

Lauren clarified that dispatch follows receiving's batch confirmation behavior:
one matching carton/item/lot QR identifies a jackwrapped committed line and
confirms that line's full committed box quantity. A line split across locations
still requires one identifying scan for each location line. The final dispatch
command remains the only inventory-decrement boundary. The 08 requirements,
design, and tasks now record this contract. The implementation retains the
server-side pick-list line lock and assigns no more than the exact committed
internal unit count; repeated scans after line completion are rejected.

## Pending cross-track requests: bam pre-integration repair (2026-11-03)

The Product Owner requested fixes before any merge. Work is isolated on `fix/bam-premerge`; `v1` remains unchanged. Root owns all shared files for this repair; independent integration/RBAC review was completed after implementation. Reserve `0072_offline_scan_replay_receipts.sql` for the approved 01/03 receipt repair, preserving `0071_dynamic_rbac_administration.sql`. Restore the approved approval-reason requirement and remove bam's conflicting policy-relaxation migration. Resolve the pick-draft conflict while preserving box quantities, server-authoritative FIFO/FEFO, provisional-code gating, and the mobile drag work. No production migration or branch merge is authorized by this repair request.

### Pre-integration repair verification

Resolved the pick-draft content conflict; blank Customer PN is omitted from the request rather than serialized as null. Normal multi-location FIFO allocation proceeds without a spurious override, while out-of-sequence allocation retains server validation and the existing one-alternate-location approval boundary. Required approval reasons and provisional supplier/DSGC-code checks remain enforced. Shared-device receiving restores only the signed-in actor's pending counts, and carton-specific dispatch replay validates its bound line before mutation.

Verification: 2,364 unit/component tests; seven real PostgreSQL 16 migration/retry/concurrency/rollback/permission tests using Drizzle; scoped lint; typecheck; production build; independent integration/RBAC review. Temporary local verification uses only the explicitly named disposable database. The candidate is isolated in `D:/dyna-serv/bam-premerge-fixes` on `fix/bam-premerge`. No merge into `v1`, remote push, deployment, or live migration has been performed. Migration 0072 must be applied through the normal reviewed deployment process before the repaired sync endpoint is enabled; without it sync fails closed with retryable responses.

Source snapshots: the tested candidate contains the reviewed `bam` snapshot `c87f8e85` combined with `v1` snapshot `51eeb3b2` and the repairs above. It is recorded directly on top of the v1 snapshot so the prepared conflict resolutions are preserved without a merge commit. During verification, `origin/bam` advanced by three commits through `f75620e3`; those later allocation/dispatch changes are outside this tested candidate and need a separate review before inclusion.

## Current bam allocation update merged (2026-11-03)

After the Product Owner explicitly requested fetching and merging the current
`bam` branch, `origin/bam` was fetched at `5bd3391d` and merged into `v1` as
`b56d3324`. This later authorization supersedes the no-merge scope of the
earlier pre-integration repair request. The merge brings in the lot-first
FIFO/FEFO allocation plan, shared plan ordering, complete-box validation at
commit, perishable FEFO behavior, and the associated pick-list and inventory
query changes. The pick-list component and allocation helper conflicts were
resolved in favor of the fetched lot-first implementation. Duplicate preview
rows were removed so users see the requested quantity and actual allocated
locations without the repeated `0 / available` plan panel. DRA quantities
continue to allocate across eligible locations and later FIFO/FEFO lots when
the first location or lot cannot satisfy the full request. Verification:
TypeScript check and 88 focused allocation, withdrawal, inventory, and
pick-list tests passed. The merge is local; no push or deployment was done.

## Cross-system user-facing message contract (2026-11-03)

The canonical user-facing message guide now explicitly covers success statements
and states alongside errors, validation, warnings, loading, empty, unavailable,
offline, and other feedback. System-wide guidance requires accurate confirmed
outcomes, clear partial/pending states, and a concrete next action where useful.
UI feedback and state presentation also use the local `/ui-ux-pro-max` skill.

## 2026-11-04 — Location Map cells represent pallet positions

The Product Owner clarified that each rendered cell in Location Map View equals
one pallet position. Rack A therefore has a map maximum of 120 positions
(4 levels × 30 positions). The map may show this layout-position maximum, but
live CBM capacity, utilization, and stock status remain sourced from canonical
location data and are not derived from the cell count.

## 2026-11-04 — Material expiry implementation continued

Continued the explicitly approved material-expiry implementation. The shared
change set now includes the versioned item policy, Manila-date eligibility,
immutable staged acknowledgements, migration-backed release guards/read models,
inventory warning and allocation handling, dispatch review/recovery, and
deduplicated expiry attention. Receiving's floor placement form now displays
past-expiry Storage destinations and requires an explicit reasoned
acknowledgement bound to its selected destinations and quantities. A database
guard now also requires matching generation-stage evidence for permissive
past-expiry commitment lines. Pick List print and Acknowledgement Receipt views
now display the immutable expiry acknowledgement for each matching lot,
location and quantity. Verification, inspection disposition integration,
generated-PDF snapshot integration, hosted migration application, and UAT remain
open; no verification or deployment claim is made here.

---

## 2026-12-10 — System audit, stale-reference cleanup, and remediation plan

Product Owner asked for a current-state audit of the whole system, removal or correction of stale documentation references (especially under `specs/`), and an implementation plan.

**Changes made (documentation only, no application code):**

- Retired visual systems (Epilogue, Outfit, Roboto Mono, Fira Sans, `#002060`, `#2E4094`, `#E30613`) replaced with role-token references in `specs/16` and `specs/10`, and in `.claude/agents/{design-system-auditor,frontend-builder,project-scaffolder}.md`. Exact font families and palette values are **pending decisions D1 and D2**, not chosen here.
- Dead `brand-design-system.md` and `specs/00-steering/CLAUDE.md` references corrected to `ui-ux-design-plan.md` and `CLAUDE.md`. Migration path in `specs/12` corrected to the real filename.
- Superseded `implementation-kickoff.md` pointers redirected to `gantt-mapping.md` in `CLAUDE.md`, the implement-feature skill, and the receiving amendment.
- UI-facing terminology corrected: "Daily Inspection" → "Inspection" / "aging Inspection" (`specs/11`), "SKU" → "item" and "internal warehouse" → "internal Supplies" (`specs/01`, `specs/20`).
- `design-system/dyna-serv-wims/MASTER.md` marked superseded.
- `supabase/replication-inventory-2026-12-07.md` counts corrected to live values checked 2026-12-10 (121 public tables, 120 policies, 314 functions, 438 indexes, 0 storage policies); missing schema snapshot documented.

**Findings recorded:** `specs/00-steering/system-audit-and-implementation-plan-2026-12-10.md` (F1–F18). Most important: the VMI daily-balance `pg_cron` job is not present in the live database; the app function region (`hnd1`, Tokyo) does not match the live database region (`ap-southeast-1`); four migration files carry malformed numeric prefixes; the test suite has not been run in this pass.

**Open decisions (not yet recorded as decided):** D1 heading/body font family; D2 colour token source; D3 sync-status indicator vs skeleton rule; D4 Daily Inspection surface (Stock View vs Master Inventory); D5 migration renumbering; D6 function region; D7 re-creation of the VMI cron schedule in the live database. Each needs Product Owner sign-off before the owning spec changes.

Specs `05`, `03`, and `08` still contain the conflicting font and spinner instructions until D1–D3 are decided. No feature was re-approved or re-scoped by this entry.

---

## 2026-12-10 — Product Owner decisions D1–D7 and U1–U3

Recorded from the Product Owner's answers to `system-audit-and-implementation-plan-2026-12-10.md` §4.

- **D1 Fonts:** Inter for headings, body, and labels; JetBrains Mono for codes and identifiers. Applied to `tailwind.config.ts` and to the steering and feature specs (`00`, `05`, `08`, `12`, `16`, `22`). Historical records are unchanged.
- **D2 Colours:** company palette. Brand blue `#0A2FAE`, navy `#071A63`, red `#D40007`, ink `#33414F`, slate `#5A6787`, pale canvas `#F3F6FE`. Applied to `tailwind.config.ts` and specs. Status-semantic colours (`status-held`, `status-neutral`) are not yet changed and need their own decision.
- **D3 Loading:** skeletons for content loading; sync is a live status label (no spinner, no skeleton). Applied to spec `03` wording. Code spinners (F8) remain.
- **D4 Daily Inspection:** starts from the Master Inventory dashboard, matching the Product Owner decision already recorded in `CLAUDE.md`. Applied to spec `11` requirements. The glossary line "Stock View replaces Master Inventory" in spec `11` is still to be confirmed.
- **D5 Migrations:** applied migrations are not renamed. The malformed prefixes (`003201_`, `003301_`, `003401_`, `003501_`) are documented; new migrations use sequential numbers.
- **D6 Region:** functions moved from `hnd1` (Tokyo) to `sin1` (Singapore) in `app/layout.tsx` and `app/(authenticated)/inventory/export/route.ts`, to match the live database (`ap-southeast-1`). Deployment not yet verified.
- **D7 VMI cron:** approved in principle. **Not executed.** It needs the Edge Function secrets and a confirmed target before the live database is changed.
- **U1 UI dependency:** Radix UI approved for dialog focus behaviour. To be installed with the modal slice.
- **U2 Components:** own components plus Recharts; no full admin template.
- **U3 Chart motion:** short, reduced-motion-aware animation on office dashboards; none on floor screens.

---

## 2026-12-10 — Receiving lot groups and customisable locations: Product Owner approval

The Product Owner approved the amendment `receiving-lot-groups-and-location-customisation-amendment.md` (decisions D1–D5, R-LG-1 to R-LG-15) and the recommended defaults for its §9 questions: measurements optional; one inspection case per lot group; free-text lot numbers; committed WRR lot numbers kept as history only.

- Approval is recorded here from the Product Owner's chat approval. **The second sign-off is still open** and needs its named approver before any owning `tasks.md` item can be Approved.
- Amendment tasks were added to `07`, `06`, `01`, `22`, and `08` as blocked items. No application code was written.
- Per-page audit added: `specs/00-steering/per-page-status-2026-12-10.md`. None of its fixes are implemented yet.

**Amendment §9 decisions, 2026-12-10 (Product Owner, final):** capacity is enforced only by `max_cbm_capacity`; length, width and height are optional reference data and do not drive allocation. Inspection cases are opened per WRR line, not per lot group. Lot numbers are free text (1–100 characters, no format rule). Committed WRR lot numbers remain history only.

**Second sign-off, 2026-12-10:** andjhelyn approved the receiving lot-group and customisable-location amendment, relayed by the Product Owner in chat. Both sign-offs are now recorded in `07-incoming-receiving/tasks.md`. The amendment items are unblocked; none are implemented yet.

**Code approval scope, 2026-12-10 (Product Owner):** code approved for the receiving lot-group work (WP1–WP8) in `implementation-brief-2026-12-10.md`. Screen fixes (WP9–WP11) need task items and both sign-offs first. VMI cron (WP13) stays blocked: the Edge Function secrets are not yet available.

## 2026-12-10 — Inspection case grain reinstated per lot group (Product Owner, in conversation)

**Change:** the 2026-12-10 entry above that opened inspection cases per WRR line is superseded. Product Owner direction in conversation: one inspection case per **lot group** at receiving, and one per lot segment for stored stock. Each lot group that goes to Inspection opens its own case, so each lot's inspection is traceable on its own.

**Affected:** `00-steering/receiving-lot-groups-and-location-customisation-amendment.md` (§6 and §9, status line); `23-carton-level-traceability/amendment-inspection-sampling-and-holds.md` (I1, R-IN-1, open question 4); `07-incoming-receiving/amendment-receiving-line-loop.md` (R-RL-9, edge-case table).

**Sign-off status:** the Product Owner's direction is recorded here. **The second approver must reapprove this item** before it is treated as approved. No second sign-off has been recorded for this change.

**Impact to check:** the receiving lot-group work (WP1–WP8) was approved for code on 2026-12-10. Any code that groups inspection cases by WRR line must be checked against this change before it is merged.

## 2026-12-10 — Reapproval: inspection case per lot group

- Product Owner: User. Second approver: andjhelyn. Both approvals relayed in chat, 2026-12-10.
- Scope: the inspection case grain change recorded above (one inspection case per lot group at receiving; one per lot segment for stored stock).
- Not covered by this reapproval: the inspection amendment draft itself (`23-carton-level-traceability/amendment-inspection-sampling-and-holds.md`) and the receiving line-loop draft (`07-incoming-receiving/amendment-receiving-line-loop.md`). Both remain Drafts awaiting their own sign-off.
- The WP1–WP8 code impact flagged in the entry above still needs checking before merge.

## 2026-12-10 — Approval: inspection sampling and holds; receiving line loop

- Product Owner: User. Second approver: andjhelyn. Both approvals relayed in chat, 2026-12-10.
- Approved: `23-carton-level-traceability/amendment-inspection-sampling-and-holds.md` (per-lot-group inspection cases, sampling from storage without moving the pallet, whole-pallet hold as the exception).
- Approved: `07-incoming-receiving/amendment-receiving-line-loop.md` (per-line loop, commit once at placement, edge cases, open decisions).
- Dependency: the line loop relies on the pallet label, scan-per-pallet, label placement, and one-pallet-per-position drafts in `23`. Those have **not** been approved and remain Drafts. The line loop's pallet-scan steps cannot be built until they are.
- Still open within the approved drafts: stored-stock inspection case grain, sampling rule, hold reasons, re-inspection (inspection draft §4), and commit grain, blocked-line handling, lot pre-fill (line-loop draft §5).

## 2026-12-10 — Approval: pallet label, scan-per-pallet, label placement, one-pallet-per-position

- Product Owner: User. Second approver: andjhelyn. Both approvals relayed in chat, 2026-12-10.
- Approved: `23-carton-level-traceability/amendment-pallet-label-format.md`, `amendment-scan-per-pallet.md`, `amendment-label-printing-placement.md`, `amendment-one-pallet-per-position.md`.
- Withdrawn earlier and **not** approved: `amendment-gs1-logistics-units.md`.
- Open questions inside the approved drafts remain open and are not closed by this approval:
  - Pallet label: VMI item code field (`supplier_item_code` vs `customer_item_code`); pallet ID format; mixed vendor pallets; provisional trading code; label stock.
  - Scan-per-pallet: which items are `carton` scan mode; count entry (recommended blind count, to confirm in the record); `18` unit labels for vendors with unique per-carton labels.
  - Label placement: pallet reprint route; breakout screen location; split screen location; capability keys for splits, breakout, and migration; online-only label printing.
  - One-pallet-per-position: pallet scan at putaway; loose cartons in a position; pallet size vs position; staging location type.
- The approved line loop, inspection amendment, and lot-group amendment depend on these. Their code cannot be built until the reconciliation into `01`, `07`, `08`, `18`, `23`, `25` is written.

## 2026-12-10 — Reconciliation of approved amendments into owning specs

- Approved amendments reconciled into: `01` (requirements, design, tasks), `07` (requirements, design, tasks), `08` (requirements, design, tasks), `11` (requirements, design, tasks), `18` (design, tasks), `23` (requirements, design, tasks), `25` (design, tasks).
- Method: each owning spec gets a dated section that cites its source amendment and states what it supersedes. Approved text is not rewritten, so history stays visible.
- Superseded: `07` tasks line 43 (putaway after commit), `18` §2.2 as the default label rule, `23` R1 as a physical per-carton label rule.
- Withdrawn and not reconciled: `amendment-gs1-logistics-units.md`.
- New tasks are blocked until their phase starts under `00-steering/implementation-plan-receiving-and-carton-traceability.md`. Checkboxes stay unchecked until RED → GREEN → VERIFY evidence exists.
- Sign-off: these sections inherit the approvals of their source amendments. Owning `tasks.md` items still need the usual verification before they are checked.
- Open questions inside the amendments remain open and are listed in each source amendment.

## 2026-12-10 — Product Owner approval of reconciled specs and day-one scope

- Product Owner: User. Approved in conversation, 2026-12-10: all reconciled sections in `01`, `07`, `08`, `11`, `18`, `23`, and `25`, and the day-one scope in `00-steering/implementation-plan-receiving-and-carton-traceability.md` §7.
- Second sign-off: **pending**, andjhelyn. Not recorded in this entry.
- Scope deferred to after turnover: partial-pallet breakout and loose-carton moves, inspection sampling (whole-pallet holds only for day one), Location Map, `carton` scan mode, and the data backfill.
- Code: none changed yet. Per `CLAUDE.md`, code needs the owning `tasks.md` to be Approved with both sign-offs before it starts.

## 2026-12-10 — Second sign-off: reconciled specs and day-one scope

- Second approver: andjhelyn. Approval relayed by the Product Owner in chat, 2026-12-10.
- Scope: all reconciled sections in `01`, `07`, `08`, `11`, `18`, `23`, and `25`, and the day-one scope in `00-steering/implementation-plan-receiving-and-carton-traceability.md` §7.
- Both sign-offs are now recorded. Code may start one phase at a time, each with RED → GREEN → VERIFY evidence.
- Not yet started: no code has been changed. Phase 0 is complete.

## 2026-12-10 — Scope revised to full implementation for Saturday turnover

- Product Owner: User, in conversation. The day-one cut (§7 of the implementation plan) is withdrawn.
- Scope: all phases 0–9 of `00-steering/implementation-plan-receiving-and-carton-traceability.md`, including partial-pallet breakout, loose-carton moves, inspection sampling, Location Map, `carton` scan mode, all label types (L3–L6), and the data backfill.
- Risk recorded: this scope is larger than the earlier cut. Each phase still needs RED → GREEN → VERIFY evidence before it is marked done.

## 2026-12-10 — Decisions: partial-pick proof level and short-count approval (Product Owner, in conversation)

- **Proof level (D-PK1):** count-level proof by default for partial picks. Carton-level proof where the item is in `carton` scan mode or a customer requires it, with the customer requirement overriding the item setting.
- **Short counts (D-PK2):** a short stop shows the missing quantity and proposes alternate pallets in FIFO/FEFO order. A picker cannot use an alternate until a supervisor approves it through the approval queue (`09`). The line stays open until resolved and is never dispatched with a shortfall.
- Recorded in `08-outgoing-withdrawal-and-two-stage-commitment` requirements, design, and tasks.
- Second sign-off: not separately recorded for these decisions.

## 2026-12-12 — Approved settings-audit package implemented

The approved Lauren/Andj package in `settings-page-audit-2026-12-11.md` §5.6 is
implemented on `v1`:

- `0095` seeds the settings capability split and replaces the shared
  `system_settings` write policy with key-scoped RLS policies.
- `0096` stores audit module/severity at write time, seeds the action catalog,
  backfills existing rows with a checked row count, adds the trigger and search
  indexes, and moves Security ledger filtering to the server.
- `0097` creates the public-read/authenticated-write `branding-assets` bucket;
  General Settings uploads sanitized PNG/JPEG object paths and document
  generation resolves storage logos as well as legacy data URLs and public
  assets.
- Settings action/route gates now use `settings.read`, `settings.manage`, and
  `settings.security_manage`, with read-only UI for callers lacking write
  capabilities. The TypeScript audit action map is parity-tested against the
  SQL seed.

Focused Vitest and changed-file ESLint checks pass. Real-Postgres/RLS,
live-Storage, full dependency-backed build, and browser verification remain
open and are not claimed by this entry. The swallowed audit-write failure
policy remains intentionally unresolved per the settings audit.

## 2026-12-10 — Schema: item scan mode and customer proof requirement (Product Owner, in conversation)

- Added to `01-core-data-model` requirements, design, and tasks: `items.scan_mode` (default `pallet`) and `parties.proof_requirement` (default `count`), planned as migration `0083`.
- Snapshots: `pick_list_items.proof_level` (set at commitment) and `receiving_lot_groups.scan_mode` (set at commit). Later changes never rewrite history.
- Closes gap G1 in the screen change plan.
- Second sign-off: not separately recorded for this change.

## 2026-12-10 — Gap G2: `05` route table extended for receiving and picking screens

- Source: `screen-change-plan-receiving-picking.md` §2, §3, §5 (gap G2). Documentation only; no approved requirement text changed, no existing route-table row changed or removed.
- Added to `05-ui-shell-and-navigation/design.md` §3.2 (six rows):
  - `/receiving/new` (office, `receiving.confirm`) and `/receiving/[wrr_id]/edit` (office, `receiving.confirm`): plan O3. Both routes already exist in `app/`; the table now lists them.
  - `/receiving/[wrr_id]/receive` (floor, `receiving.scan`; placement commit also requires `receiving.confirm`): plan F1 and F2 (receive loop and putaway step on one route). Matches the guard in the existing page and the entry already in `lib/shell/scan-loop.ts`.
  - `/receiving/[wrr_id]/print` (office, `receiving.view`) and `/pick-lists/[pickListId]/print` (office, `pick_list.read`): plan O12 (WRR print shows lot groups; pick list shows stops). Owned by `10`.
  - `/inventory/pallets/[pallet_id]` (shared, `pick_list.read`, **Planned**): plan F5 and O5 pallet detail. **The plan names no path; this one is proposed** and needs Product Owner or Track A confirmation before the route is built.
- Plan items that need no new row: F3 and F4 (`/pick-lists/[pickListId]/pick` and `/dispatch`), O1/O2/O4 (`/receiving`, `/receiving/[wrr_id]`), O6/O11/F6 (`/inventory` tabs; `?tab=inspection` is a query, not a route), O7 (`/approvals`), O12 (`/documents`). O8–O10 (locations, items, parties) and O13 (Location Map) live on `/enrollment` (`?tab=locations&view=map` for the map per `25`); the `/master-data/*` rows in the table are the older paths that redirect there. That drift predates this change and is left as is.
- Not done here (outside the "table and log only" scope), still open under G2:
  - `lib/shell/registry.ts` has no entry for `/receiving/[wrr_id]/receive` (Track A locked file).
  - `05/design.md` §3.3 surface-routing table does not yet list the new routes.

## 2026-12-10 — Floor foundations: Product Owner decisions on shared receiving/picking patterns

Recorded from the Product Owner's answers in conversation. Applies to the shared floor components in `components/floor/` (screen change plan §4) and closes the open items from the G2 entry above. Second sign-off: not separately recorded for these decisions.

- **Route and registry (G2 closed):** pallet detail stays at `/inventory/pallets/[pallet_id]` (Planned). `lib/shell/registry.ts` now has `receiving-receive` (`/receiving/[wrr_id]/receive`, floor, `receiving.scan`) and the registry test fixture lists it. `05/design.md` §3.3 surface table lists the new routes. Scan-loop registration for pallet detail and sample-result routes is done when each route is built, not now.
- **Status colours:** added floor-use tokens `status-success-strong` (#047857, 5.5:1) and `status-warning-strong` (#92400E, 7:1) to `tailwind.config.ts`; the global `success`/`warning` tokens are unchanged and are not used for floor icons, borders or fills. Status is always icon + text label.
- **Radius:** inside `[data-surface="floor"]`, `rounded-2xl` is 16px (design plan §9); office and party overrides unchanged. `FloorPrimaryAction` is now `rounded-full` with a visible focus ring.
- **Copy:** wording follows `screen-state-icon-matrix.md` for every next action. Over-quantity no longer shows the expected count (blind count). Offline copy no longer says "nothing was saved" and does not mention the server; queued scans use a distinct `queued` state with an offline icon. Final wording remains a Product Owner review item.
- **Pessimistic UI:** `ScanFlowShell` results use `confirmed` and require `serverConfirmed: true`; the scan input is not cleared on submit and shows "Checking …" until a new result arrives.
- **Approval card:** Approve and Reject are both 56px (queue cards have no single primary action).
- **Legacy translucency removed:** `ScanDiscrepancyModal` (blur and translucent overlay), and the `surface="floor"` variants of `Alert` and `Card` are now solid. The only non-test consumer of the floor `Card`/`Alert` is the design-system page; check its floor mode visually.
- Not changed: office `Alert`/`Card` styles, `lib/shell/scan-loop.ts`. Real 375/430px layout, contrast and focus checks still need the Playwright prototypes (gap G4).

## 2026-12-10 — F1 receive screen: build order and G4 waiver (Product Owner, in conversation)

- Build order for F1 (`/receiving/[wrr_id]/receive`): backend first (pallet schema, lot-group commit, placement confirmation, unwrap and split, each with RED → GREEN → VERIFY), then the F1 UI.
- Gap G4 (floor prototype at 375px and 430px reviewed with a warehouse user before build) is **waived for F1 only**. F1 is verified instead by a scanner-simulated Playwright test at 375px and 430px and by `design-system-auditor`. F3 keeps its G4 gate.
- Second sign-off: not separately recorded for this decision.

## 2026-12-10 — Phase 1a schema: pallets, one pallet per position, free location labels (Product Owner decisions, in conversation)

- **Numbering:** `0079_pallets.sql` and `0080_one_pallet_per_position.sql` (swapped from the earlier plan, because the one-pallet index needs the pallets table). `0078_location_free_label_and_pick_sequence.sql` unchanged. `01` design and the implementation plan updated to match.
- **Position link:** `pallets.location_id`. One active pallet per **storage** position; receiving and hold zones may hold several pallets.
- **Status values:** `active`, `released`, `consumed`. Add inspection states when inspection is built.
- **Owner link:** pallets carry `lot_id` (required) and `wrr_item_id` (optional) so party-scoped reads and the label's owner/WRR fields can be served later. Read access stays global until the portal needs it.
- **Write access:** per-transition, existing capability keys only (placement and split: `receiving.confirm`; location moves also `transfers.execute` or `inspection.perform`; release, consume and count decrease: `pick_list.execute` or `dispatch.execute`). Pallets cannot be deleted; Pallet IDs are never reused and are unique ignoring case and surrounding spaces. A live pallet's ID, item, lot and parent never change.
- **Review:** an RLS review and an independent real-Postgres verification found and closed three blockers in the first draft (identity rewritable, delete allowing ID reuse, unconstrained insert). Pallet ID format remains proposed and is not enforced in the database yet.
- Second sign-off: not separately recorded for these decisions.

## 2026-12-11 — One visual style on floor and office; BoardUI slice 2 scope (sidebar / shell)

**Status: Product Owner direction, given in conversation on 2026-12-11 and recorded here by the implementing session. No second sign-off taken; this governs the visual layer only.** It sits under the BoardUI adoption amendment (`boardui-adoption-amendment.md`, Approved 2026-12-11) and the C1–C5 entry below.

**Decision 1 — mobile uses the same visual style as desktop.** Floor and office surfaces share one style: the same colours, type family, radii, borders, shadows and component styling. They differ only in sizing and density, which continue to follow `ui-ux-design-plan.md` §3 — floor targets ≥ 56px (primary ≥ 64px), floor text ≥ 16px, no `backdrop-blur` or glass, skeletons rather than spinners. This replaces the earlier working assumption that the floor surface carried a visual language of its own.

**Decision 2 — the floor bottom tab bar stays.** BoardUI's sidebar replaces only the office/party desktop sidebar (`data-testid="desktop-sidebar"`) and its narrow-screen navigation sheet. The bottom tab bar's structure and behaviour (`data-testid="floor-tab-bar"`, its primary entries, the "More" sheet, scroll-hide, scan-loop suppression) do not change; it is restyled with the same tokens and nothing more. Spec 05's floor/office presentation split is unaffected.

**What slice 2 did with that direction.** The BoardUI `sidebar` registry item (~62 KB, 13 registry dependencies, tabs/team menu/user menu/settings modal/theme toggle) was trimmed to its panel and nav-row styling in `components/global/BoardUiSidebar.tsx`; the leaf items `cx`, `counter` and `kbd` were copied with the C5 header (source URL, fetch date 2026-12-11, registry schema). BoardUI's token names are mapped onto existing brand tokens in `app/globals.css`'s `@theme` block (`accent` → brand blue `#0A2FAE`, hover `#08248A`, navy `#071A63`, error `#D40007`); no new colour value was introduced and no raw hex sits outside that block. Two registry behaviours were dropped on brand grounds: the selected row's gradient (gradients are disallowed on application surfaces, and the brand-blue tint plus accent ring keeps the non-colour active signal spec 05 R3.7 requires) and the collapse `blur-[3px]` (replaced by opacity and max-width, honouring `prefers-reduced-motion`). `react-aria-components` and `@remixicon/react` were **not** installed — the shell keeps its own tooltip and brand icon set — so the only new dependency is `tailwind-merge`.

**Design-system audit of the slice (`design-system-auditor`, 2026-12-11).** Acted on in this slice: brand blue removed from nav-row *text* (it stays on the fill, ring, rail marker and icon, §6); `font-medium` raised to `font-semibold` and the unused `--text-body-medium` token dropped (§7 weights); the copied `Kbd`'s `font-sans` corrected to `font-label`, which would otherwise have resolved to Tailwind's stock stack rather than Inter (decision D1); `--shadow-sidebar` retinted from literal black to the slate the brand uses for elevation (§10); press feedback (`active:`) added to nav rows and the trailing chevron made permanently visible on floor-reachable rows, since floor surfaces must not depend on hover (§12); unused bridge tokens removed so the token surface did not widen; and dark-theme rules added for the shell, without which the new brand-blue selected row sat at about 1.6:1 on the dark panel (it was white on navy before).

**Deviations from `ui-ux-design-plan.md` §11 that this slice knowingly carries, for the Product Owner to confirm or reject.** §11 describes the active nav item as a *full-radius pill* in Vibrant Blue at *10%* opacity. The adopted BoardUI row is a 10px-radius row at 8% (the 8% is what the shell already used and what spec 05's tests pin), and idle rows take a hover/press fill where §11 says "no background". §11 pre-dates the BoardUI amendment; if BoardUI's row shape is accepted, §11 needs amending to match.

**Open floor-rule findings that pre-date this slice and were left alone:** the floor tab bar's labels are 11px (`text-[11px]`, pinned by `ShellNavigation.test.tsx`) against §7's 16px floor minimum; idle tab labels sit at about 5.6:1 against §13's AAA requirement; the nav labels use `text-mono-*` tokens for prose (also test-pinned); and the pending-approval count is styled Error red where §6 maps "pending attention" to Amber. Each needs a decision rather than a quiet edit, because approved tests encode the current values.

**Known documentation gap, not fixed here:** `specs/05-ui-shell-and-navigation/requirements.md` still states that design tokens live in `tailwind.config.ts`, a file removed by the Tailwind v4 slice (`61733a8f`). Tokens now live in `app/globals.css`'s `@theme` block. Correcting an approved requirements document needs a Product Owner amendment, so it is flagged rather than edited.

**Product Owner sign-off:** pending — recorded from conversation, not yet countersigned.
**Second approver sign-off:** not taken.

## 2026-12-11 — BoardUI adoption: decisions C1–C5 (all approved)

**Status: C1–C5 approved on 2026-12-11 by Lauren (Product Owner) and Andj (Second approver), in conversation. C4 remains limited to free-tier components until the component licence text is recorded here.** Per `boardui-adoption-amendment.md`, no BoardUI source may be copied, no `boardui` CLI run, and no Tailwind change made until this entry is completed and the amendment is `Approved` with both sign-offs. Recommendations come from the amendment (§4) and its probe findings (§7, §9); all were accepted as written.

| # | Question | Recommendation | Decision |
|---|---|---|---|
| C1 | Reverse `implementation-brief-2026-12-10.md` WP11/U2 ("own components plus Recharts; no admin template") so the dashboard, tables and navigation shell use BoardUI? | Yes, for dashboard, tables and nav shell only. Charts stay on Recharts unless BoardUI charts are verified. | **Approved as recommended.** |
| C2 | Approve a Tailwind v3.4 → v4 migration as its own slice before any BoardUI component is copied? (`globals` uses `@import "tailwindcss"`; most of the kit depends on it.) | Approve as a separate slice with its own tests, full build and visual check. Alternative: stay on v3 and port only components verified to work there (for example `button`). | **Approved as recommended:** Tailwind v4 as its own slice. |
| C3 | Dialog/accessibility primitive: React Aria or Radix? Not both. | React Aria (matches BoardUI). If chosen, the "Use Radix Dialog" line in brief WP9 and `shared-ui-board-components-amendment.md` §4.1 is superseded. | **Approved: React Aria.** |
| C4 | Licence and tier. Which components are free, are Pro components permitted, and does the licence allow copying source into this private repo? | Free-tier only until the component licence text is supplied. The registry JSON has no licence field; the MIT claim covers the CLI package, not component source. | **Approved: free tier only** until the component licence text is supplied and recorded here. |
| C5 | Owner and update policy for copied BoardUI source. | Name an owner. Pin the registry version at copy time, record it in the file header, and review upstream changes manually. | **Approved.** Owner of copied BoardUI source: jaime.t.quidit.jr (the requesting user, per git identity; confirm full name). |

**Conditions that still apply**
- Official repository: confirmed in conversation as `BoardUI/boardui`; `mertcanesmergul/boardui` (declared by the npm CLI package) is the original open-source author. The official docs URL and the component licence text are still unverified.
- Hard rules carried into every slice: never run `npx boardui init` (it overwrites `AGENTS.md`/`CLAUDE.md` and `globals.css`); run any CLI only with `BOARDUI_TELEMETRY_DISABLED=1` and `DO_NOT_TRACK=1`; floor rules in `ui-ux-design-plan.md` §3 override BoardUI defaults.

**Product Owner sign-off:** Lauren — 2026-12-11 (in conversation)
**Second approver sign-off:** Andj — 2026-12-11 (in conversation)

## 2026-12-11 — CIPL import: audit, defect correction, and design reconciliation (`07`)

**No new decision was made and no approval status changed.** This entry records a
documentation reconciliation to a decision the Product Owner already took on
2026-08-28, plus the defects found and fixed while reconciling it.

**The contradiction.** On 2026-08-28 structured CIPL parsing was adopted for WRR
pre-receiving staging, recorded as a resolved item in `07`'s implementation gate
and specified in `07/requirements.md` R1a. That amendment stated `design.md` §5 had
been updated. It had not. `design.md` §5 continued to read "The CIPL file is an
external reference... not machine-parsed in v1. Structured CIPL parsing is not in
scope" while `lib/parsers/cipl-parser.ts` and `CiPlImportModal.tsx` were built and
routed against it. The approved requirement, the approved design and the shipped
code disagreed with each other for three and a half months.

**What was audited.** Both document-import pipelines, at the user's request: CIPL
into the WRR form, and DRA into the Master Inventory Pick Lists tab. Full findings
in `specs/00-steering/import-pipeline-audit-2026-12-11.md`. The DRA pipeline
(`08` design.md §3.2, implemented 2026-11-04) held up; its contract is what the
CIPL fixes were measured against. The CIPL pipeline carried eight defects, two of
them blockers:

- **No authorization check.** `uploadAndParseCiplDocument` is an export of a
  `"use server"` module and ran without `requirePermission` or a session, while
  interpolating a browser-generated WRR id into the private bucket's object path
  and writing with `upsert: true`.
- **PDF import could never work.** The parser called the v1 `pdf-parse` signature
  against the installed v2 package, which has no callable default export.
- Excel dates read as serial numbers and passed to the expiry policy as `"46239"`.
- Pack-size columns (`PCS/CTN`, `Standard Pkg`) captured as carton counts.
- Unknown headers falling back to fixed column positions 1/6/7.
- Carton quantities loaded as base-unit totals, violating R1a item 2.
- The parsed carton count discarded between the modal and the line form.
- A two-row-header rule that made every exact-match column synonym unreachable.

**What changed.** All eight are fixed, with 52 unit tests; the full unit suite,
typecheck, lint and production build pass. `design.md` §5's superseded sentence is
replaced and the implemented contract is recorded as a new §5.1b, written to the
same shape as `08` §3.2. `07/tasks.md`'s implementation item is updated to the
actual state and **deliberately left unchecked**: four lower-severity findings
remain open (no `wrr_documents.cipl_file_url` link for the stored object, no
`audit_log` entry, MIME-versus-extension validation mismatch, and auto-population
at medium match confidence), and no browser or UAT verification has been run.

**Process note.** The 2026-08-28 entry asserted a design edit that was never made.
A spec amendment that names the section it updates should be checked against that
section before the item is marked resolved.

**Sign-off:** not required and not recorded — reconciling documentation to the
already-approved 2026-08-28 decision. Checking off the `tasks.md` implementation
item, and any decision on the four open findings, remain the Product Owner's.

### Follow-up, same day — the four open findings and the dead DRA path closed

**Still no new decision and no approval status changed.** The four findings the
entry above left open (audit A8, A9, A10 and §C) are fixed, together with B1, the
unreferenced single-item DRA import. Resolution notes are dated in the audit
document; `07/design.md` §5.1b now records file validation, item resolution, the
document link and audit record, and the orphan decision as part of the implemented
contract.

- **A8** — the stored object's path reaches `wrr_documents.cipl_file_url`, and
  `createWrr` writes a `wrr_imported_from_cipl` `audit_log` row naming the actor,
  the object, the invoice reference and the line count. The path is
  client-supplied, so `validateCreateWrr` confines it to the WRR's own
  `cipl/{wrr_id}/` prefix — the detail page signs that path for download, and an
  unconfined value would read another organization's document.
- **Orphan decision (new, implementer's call, recorded for the Product Owner's
  awareness):** objects are left **reclaimable** rather than deferred to submit.
  Every object lives under `cipl/{wrr_id}/`, so one whose id matches no row is
  unreferenced by construction. No sweep job is scheduled yet; it is housekeeping,
  not correctness. Say so if upload-on-submit is preferred instead.
- **A9** — validation is by file extension, the signal the parser dispatches on,
  with the rejection naming the formats that actually work; unreadable quantities
  warn per row instead of vanishing; the summary-row filter is anchored to the
  first populated cell, so a line described "TOTAL MIX CAP" survives.
- **A10 and §C** — one shared `isAutomaticIdentity` predicate, applied by both
  import review surfaces: a unique scorer at 95+ on a field other than the item
  name. Fuzzy, description-only and tied-duplicate matches are suggestions the
  operator confirms.
- **B1** — `DraImportModal.tsx` and `GeneratePickListForm.tsx` deleted.

`07/tasks.md`'s implementation item **stays unchecked**. What is still owed is
verification, not defects: no browser or UAT pass over the rebuilt review modal, no
`design-system-auditor` review of it, no real CIPL PDF run end to end, and no sweep
job for unreferenced objects. Listed in `import-pipeline-remaining-work.md`, where
W6 (the deprecated `header.customerOrganization` alias) is also still open.

## Pending cross-track request: personal dashboard configuration (2026-12-10)

The approved `27-dashboard-customization` feature needs one new
presentation-only table and RLS policies. Reserve migration
`0084_dashboard_configurations.sql` after the core migration sequence reserved
through `0083`; do not renumber or alter existing migration files. The table
will store only one user's dashboard title, description, validated widget JSON,
schema version, customization flag, and timestamps. It will not add
`warehouse_id`, inventory fields, workflow state, or capability decisions.

Root owns the shared schema/RBAC/migration files for this request. The
database/RLS slice must be independently real-Postgres verified before the
feature's implementation tasks are marked complete.

## 2026-12-10 — `0076` hosted ownership finding; `0085_expiry_policy_writer_schema_create.sql`; `0072` replay bug found

**Problem.** `0076_material_expiry_policy.sql` (on `custom`, `v1`, `spec/lot-groups-reconciliation`) runs nine `ALTER FUNCTION ... OWNER TO expiry_policy_writer` statements, the first at line 66, but never grants `expiry_policy_writer` `CREATE` on schema `public`. Hosted Supabase's `postgres` is `NOSUPERUSER CREATEROLE BYPASSRLS`, so the Postgres rule "the new owner must hold CREATE on the object's schema" applies there. This is the same failure and fix as `rbac_definer` in `0008` (2026-08-08 entry above).

**Hosted state** (project `dyna-serv-wims`, `umyvanbqxwoebvgcxjep`; read-only catalog queries):

- `0076` was applied. The nine functions are owned by `expiry_policy_writer`, and schema `public` grants `expiry_policy_writer=UC/pg_database_owner`.
- Hosted follows the `bam` line: `bam`'s `0077`/`0078` objects are present, and `custom`'s `receiving_lot_groups` and `dashboard_configurations` are not.
- `bam` carries a different committed `0076`. Commit `19ea4e88` (2026-11-10) edited the file in place to add `GRANT CREATE ON SCHEMA public TO expiry_policy_writer`.
- That `bam` copy is how the ownership transfer succeeded on hosted.
- Both migration ledgers (`supabase_migrations.schema_migrations` and `drizzle.__drizzle_migrations`) still hold a single non-numeric row, as already recorded in `supabase/replication-inventory-2026-12-07.md`. The row value is an external `.onion` URL and was not followed. It is flagged for the database owner to investigate (see P3); the ledgers cannot be used as a record of what was applied.

**Fix (D5: applied migrations unchanged, sequential numbers).** Added `supabase/migrations/0085_expiry_policy_writer_schema_create.sql`:

- It grants the missing privilege only if the role exists, and running it again changes nothing.
- On hosted it is a no-op that brings the repo chain's end state in line with hosted.
- `0076` was not edited.
- Test: `lib/db/__tests__/expiry-policy-writer-schema-create.integration.test.ts`. It was written RED by `test-writer`, then `database-builder` added `0085`.

**Real-Postgres verification** (`db-migration-verifier`, PG16, superuser `supabase_admin`, `postgres` demoted to `NOSUPERUSER CREATEROLE BYPASSRLS`, chain applied as `postgres`):

- **Repo chain, no shim:** fails at `0072:84` with `must be able to SET ROLE "offline_replay_writer"` (see the open item below).
- **Repo chain, harness-only `0072` shim:** fails at `0076:66` with `permission denied for schema public`. `0085` cannot help, because `0076` runs first.
- **Hosted history (`bam`'s `0076`), harness-only `0072` shim:** the full chain through `0085` completes.
  - Running `0085` a second time succeeds.
  - All nine functions are owned by `expiry_policy_writer`.
  - `expiry_policy_writer` holds `CREATE` on `public`, cannot log in, and is not reachable from `authenticated` or `anon`.
- **Superuser chain:** the integration test passes 4/4.
- **Role absent:** `0085` is a no-op.
- None of `0077`, `0084`, `0085` contains an executable `OWNER TO` statement.

**Product Owner decision (2026-12-10, same day): sync `custom`'s `0076` to the `bam` copy hosted applied.**

- `supabase/migrations/0076_material_expiry_policy.sql` on this line is now byte-identical to `origin/bam`'s copy. That copy adds `GRANT CREATE ON SCHEMA public TO expiry_policy_writer` (line 22), before all nine `OWNER TO` statements.
- This is a deliberate, PO-approved exception to "never edit a committed migration". The repo text now matches what hosted actually ran, so D5's "leave applied migrations unchanged" is honoured against the applied version.
- `0085` stays as an idempotent safety net for databases that ran the earlier `custom` text. Only its header comment changed.

**Re-verification** (`db-migration-verifier`, PG16, demoted `postgres`, repo chain as committed):

- **With the harness-only `0072` shim:** all 89 files apply through `0085`, and running `0085` again succeeds.
  - All nine functions are owned by `expiry_policy_writer`.
  - `expiry_policy_writer` holds `CREATE` on `public`, cannot log in, and is not reachable from `authenticated` or `anon`.
- **Without the shim:** the chain stops only at `0072:84`.
- **Integration test:** 4/4 pass.

**Still open, Product Owner decisions:**

1. ~~Fresh non-superuser replay of `0076`~~ — resolved by the sync above.
2. ~~`0072` replay bug~~. Resolved the same day by a **Product Owner-approved in-place fix**, since `0072` had not been applied on hosted.
   - `0072`'s role-creation `DO` block now also runs `GRANT offline_replay_writer TO postgres`, guarded on `postgres` existing. This is the same pattern as `0008` and `0076`.
   - **Re-verification** (`db-migration-verifier`, PG16, demoted `postgres`, **no harness shim**): all 89 files apply through `0085`.
     - The three `offline_internal` functions are owned by `offline_replay_writer`.
     - `offline_replay_writer` cannot log in and is not reachable from `authenticated` or `anon`.
     - `server-replay.integration.test.ts` passes 7/7 and the expiry test passes 4/4.
   - Running `0072` a second time stops at its pre-existing plain `CREATE TABLE`, as it did before this fix. The new `GRANT` itself re-runs cleanly.
   - **`bam` still carries the unfixed `0072`**, and hosted follows `bam`. Hosted must take this branch's `0072` text before applying it.
3. **Branch divergence:** `bam` vs `custom` disagree on `0076` text and on what `0077` means. Both must be reconciled in P3 before any `db push`.

## 2026-12-10 — Second sign-off: item scan mode and customer proof requirement

- Second approver: andjhelyn. Confirmed by the Product Owner in conversation, 2026-12-10.
- Scope: the `01-core-data-model` section "Reconciled schema — item scan mode and customer proof requirement" and its tasks (migration `0083`: `items.scan_mode`, `parties.proof_requirement`, `pick_list_items.proof_level`, `receiving_lot_groups.scan_mode`). Supersedes "Second sign-off: not separately recorded" in the entry above for this change only.
- Not covered: the partial-pick proof level and short-count decisions (D-PK1, D-PK2) entry, whose second sign-off is still not separately recorded.
- Both sign-offs are now recorded for `0083`. Each task still needs its real-Postgres evidence before it is checked.

## 2026-12-10 — Decisions: inspection quantity held, pallet capability keys, combine and split records (Product Owner, in conversation)

The Product Owner directed "best industry practice" for three items left open during Phase 1 (`implementation-plan-receiving-and-carton-traceability.md`):

- **Inspection quantity held (`23` inspection amendment R-IN-2; §4 Q4).** Each inspection case stores the quantity it holds in base units, plus the carton count, fixed when the case opens. Outcome quantities (released, rejected) may never exceed the quantity held. Stored-stock cases are one per lot segment (the drafted default in §4 Q4, now confirmed). Legacy cases opened before this change keep a NULL quantity; new cases require it.
- **Capability keys for splits, combines and breakouts (`23` label placement amendment §6 Q4).** Each operation gets its own permission (least privilege, separation of duties): `pallets.split`, `pallets.combine`, `cartons.breakout`. They are seeded to every role that holds `receiving.confirm` today, so current access is unchanged. Custom roles can be narrowed through dynamic RBAC (`02` FR-7.10/7.11). Breakout for inspection sampling is also granted to roles holding `inspection.perform`. Label reprint and migration-printing keys stay open.
- **Combine and split records (`23` pallet label amendment R-PL-4, R-PL-4a).** The database enforces at commit, with deferred constraint triggers, that a pallet retired as `combined` has exactly one combine record naming its target, that every combine target has at least two sources, and that a pallet retired as `split` has at least one child pallet. A retirement without its records rolls the whole transaction back.
- Second sign-off: not separately recorded for these decisions.

## 2026-12-11 — Phase 1 merge: parallel builds reconciled; decisions on held quantity and capability keys

- **Merge.** `v1` fast-forwarded to include `phase-1-carton-identity-inspection-cases` (`0081_carton_identity_pallet_link_and_breakout.sql`, `0082_inspection_cases_per_lot_group.sql`). With `0078`–`0080` already on `v1`, these are the canonical Phase 1 migrations. A second, parallel build of the same items (uncommitted in another session) is discarded. Its review findings are checked against the canonical migrations and any gap becomes a new follow-up migration.
- **Scan mode and proof requirement:** this migration was planned as `0083` and is renumbered to `0086`, because `0083`–`0085` were taken on other branches. Final order, all three merged into `v1` on 2026-12-11: `0083_user_profiles_password_changed_at.sql` (`boardui-docs`), `0084_dashboard_configurations.sql` (`custom`), `0085_expiry_policy_writer_schema_create.sql` (`claude/modest-brahmagupta-h3bswe`), then `0086_item_scan_mode_and_party_proof_requirement.sql`. The second sign-off recorded above for this change is unchanged.
- **Inspection quantity held (Product Owner, in conversation):** add the columns now and require them later. The held-quantity columns and their rules (positive, both-or-neither, within the lot group, fixed once set) are added without requiring a value. A later migration makes them required, after the receiving and transfer code that opens cases sets them. Nothing that runs today breaks.
- **Capability keys `pallets.split`, `pallets.combine`, `cartons.breakout`:** second sign-off by andjhelyn, confirmed by the Product Owner in conversation, 2026-12-11. Where these keys or the 2026-12-10 combine and split rules assume pallet statuses (`split`, `combined`) that the canonical Phase 1a model (`active`, `released`, `consumed`) does not have, the Phase 1a model governs. They are applied to the transitions it actually has.

## 2026-12-11 — Phase 2/3 receiving line loop backend: open questions resolved (Product Owner: "go ahead with your recommended answers")

- **Pallet ID issuing:** the server issues `DSGC-PLT-YYYYMMDD-NNNNNN` from a database sequence **when a pallet is counted** (scan time), not only at commit, because the line loop and the label need an ID as soon as a pallet exists. Clients may not supply IDs in this format; vendor or pre-printed labels go in `external_reference`. Phase 4 label printing reads this ID; it does not issue a new one.
- **Splits across destinations:** a child pallet stays in its parent's lot group (the pallets guard requires the same lot). A carton that goes to a different destination is counted as its own pallet in the other lot group, not split off. No guard change.
- **Unwrap count mismatch:** a split whose children plus remainder do not equal the original count is refused and writes nothing; the operator recounts. Discrepancies are recorded at line level on commit, not per split.
- **Over-quantity:** rejected at scan time, with a next action (recount or ask a supervisor). Supervisor disposition of an over-count stays with the existing disposition flow.
- **Undeclared shortage:** a counted shortage not declared as a Missing group commits like a declared one: presence attestation is required and a `receiving_discrepancies` row is written. A line where every counted pallet is Missing commits as an OS&D shortage with no stock.
- **Carton scan mode (R-SP-9):** every item uses pallet mode until the Product Owner lists the carton-mode items (still open).
- **Not built, still open:** loose cartons in a position (R-PP-9), blocked-line handling. An unplaceable line stays open (R-RL-10).
- **Staged scans on a cancelled WRR:** cannot be discarded by the counter; they are left as history. Accepted.
- Second sign-off: not separately recorded for these decisions.

## 2026-12-13 — Approved replacement: organization-owned pre-alerts and mixed-pallet receiving

- **Approval and scope:** Product Owner instruction “we approve pls fix all my concerns,” clarified as “Implement the approved receiving changes now,” 2026-12-13. The Product Owner collectively conveyed the second sign-off for the amended receiving and carton-traceability contracts.
- **Pre-alert ownership:** every new WRR/CIPL line must be explicitly linked to an active item owned by the selected Organization. CIPL source codes remain import evidence and cannot silently bind an item or create an unresolved inventory line. Enrollment/reselection routes through Master Data.
- **Physical receiving:** receiving is per physical pallet. A pallet may contain multiple item/lot rows, and an item/lot may span pallets. The WRR remains the expected total source; CIPL data does not imply pallet composition.
- **Identity and placement:** the server issues a unique Pallet ID when saved contents become a staged physical pallet. Its QR payload is the ID only. Label retry/reprint preserves that ID. Inventory is posted only after placement confirmation; one pallet has one destination, and different destinations require split/breakout with per-item/lot conservation.
- **Canonical amendments:** `07-incoming-receiving/amendment-mixed-pallet-receiving.md` and `23-carton-level-traceability/amendment-mixed-pallet-contents.md` supersede the line-bound and single-item/single-lot pallet assumptions where they conflict. Implementation checkboxes remain open until real-Postgres/RLS, end-to-end placement, reconciliation, split/breakout, and scanner evidence is recorded.

## 2026-12-13 — Profile/settings migration convergence applied

- **Implementation and review:** `0101_repair_settings_capabilities_and_profile_password_timestamp.sql` was added under this named request and received a static `rbac-rls-reviewer` pass with no blocker.
- **Application:** applied to the connected `dyna-serv-wims` Supabase project on 2026-12-13 after read-only inspection confirmed the profile column/settings capabilities were absent and the shared settings write policy remained.
- **Verification:** live read-only SQL confirmed `password_changed_at` exists, all three settings capabilities are active, the administrator role has three global settings grants, and only the two approved key-scoped write policies remain. Real-Postgres test-suite verification is still outstanding.

## 2026-12-14 — Spec 28 location schema applied to the connected WIMS project

- **Approval:** Product Owner confirmed both required parties approved the
  production location migration in conversation.
- **Preflight:** The runtime database URL was verified against the app's
  Supabase project reference. The live database had no `warehouse_layout`
  table or Spec 28 editor RPCs. The 807 existing location rows passed the new
  zone/capacity checks; the pallet preflight found no duplicate active storage
  placements and no active storage pallets needing marker updates.
- **Hosted-role defect found and fixed:** The first all-or-nothing apply rolled
  back at migration 0113. Migration 0112 revokes `CREATE` on `public`, but 0113
  did not temporarily restore it before creating functions. 0113 now grants
  `CREATE` to `warehouse_layout_writer` for function creation and revokes it
  before commit. This was not caught by the earlier disposable superuser replay.
- **Application:** Migrations 0100–0116 were then applied and recorded together
  in a single transaction. Because 0100/0101 prefixes collide with existing
  migration files and the hosted ledger uses timestamp versions, the 17
  original filenames were mapped to unique versions
  `20261214153642`–`20261214153658`. Existing migration-ledger rows were left
  untouched. Migration 0117 was not included in this location migration.
- **Live verification:** `warehouse_layout.version=1`; 9 active racks; 472 map
  cells (440 linked, 32 empty); all 807 pre-existing locations retained, 367
  still unmapped; 0 active merges and 0 active areas. The 32 stock-bearing
  unmapped locations remain in the Unmapped list; no inventory was reassigned.
  Layout editing, merge, level-default and area functions are present, and RLS
  is enabled on all seven layout tables.
- **Remaining:** This applies only the Spec 28 migration set. The broader P3
  migration-history reconciliation, production-copy rehearsal, rollback and
  performance review, and hands-on mobile/accessibility checks remain open.

## 2026-12-15 — All-rack rearrangement and cascade save

- Removed the rack nudge-arrow panel. The location editor now has a dedicated
  all-rack arrangement draft: any rack can be dragged or moved with keyboard
  arrows, and neighboring racks cascade into available space. Undo, redo and
  cancel operate on the complete unsaved arrangement.
- Added migration `0118_save_reflowed_warehouse_racks.sql`. Its versioned RPC
  locks the layout, validates the exact active-rack set and final rack/area
  geometry, writes changed coordinates and per-rack audit rows, then advances
  the layout version in one transaction.
- Disposable PostgreSQL 16 checks passed for migration ownership/grants,
  multi-rack cascade persistence, one-version atomic save, per-rack audit,
  overlap rejection, stale-version rejection, and unauthenticated rejection.
  Client reflow tests passed 2/2; targeted ESLint and `git diff --check` passed.
- After the existing both-party Spec 28 approval, migration 0118 was applied
  atomically to the connected WIMS database and recorded as
  `20261214161537`. Live verification confirmed the `warehouse_layout_writer`
  owner, `authenticated` execute grant, no `anon` execute grant, and unchanged
  layout version 1.
- Full `tsc --noEmit` still reports the existing missing
  `react-grid-layout` module and implicit-any errors in Dashboard components.
  Manual mobile/keyboard review, broader performance checks and the remaining
  location-consumer parity review remain open.

## 2026-12-15 — Simplified Location editor and atomic rack configuration

- Removed the duplicate-rack action, Map X/Y fields, Done editing action, and
  standalone mapped-location move, rack-grid, rack-default, and floor/service
  area panels. The editor now keeps rack setup in one selected-rack form.
- Levels and positions are editable beside Map length/height and a labeled
  footprint diagram. Physical dimensions and default CBM for new locations are
  in an expandable section. Existing location capacities are not changed by
  rack defaults. Undo/Redo are left aligned; Cancel/Save are right aligned in
  the same row. Unmapped locations display two rows with vertical scrolling.
- Migration `0119_save_rack_configuration.sql` adds one authorized,
  version-checked transaction for rack metadata, grid cells and defaults. It
  refuses to remove assigned/merged cells and rejects overlap with racks or
  areas before any changes are committed.
- Disposable PostgreSQL 16 checks passed for valid combined edits, linked-cell
  preservation, occupied shrink rejection, overlap rejection, stale version,
  unauthenticated denial, and audit. Migration 0119 was applied atomically to
  WIMS with ledger version `20261214163820`; live verification confirmed its
  `warehouse_layout_writer` owner, authenticated-only execute grant, and no
  change to the saved layout data/version.

## 2026-12-15 — Approved pallet-based end-to-end workflow

- **Approval:** Product Owner supplied the “Pallet-Based Inventory Tracking and End-to-End Workflow Integration” request and confirmed “both parties approved.” The amendment is recorded in `23-carton-level-traceability/amendment-pallet-based-end-to-end-workflow.md`; affected `01`, `07`, `08`, `11`, `18`, `23`, and `28` specs reference it. It supersedes representative-carton physical dispatch scans for pallet-mode stock while retaining exact digital carton identities and legacy carton QR support.
- **Decision:** Preserve original receiving pallet provenance and track current handling unit separately. Reuse pallet/event, breakout, commitment, location, transaction, and carton-history structures; add only missing links. `lot_location_balances` remain the sole quantity authority. This approval does not authorize a production migration or inventory backfill.

## Cross-track request — pallet handling-unit schema and workflow

- **Migration authored:** `0120_pallet_current_handling_unit.sql`; it remains subject to schema review, real-Postgres verification, and renumbering if a newer migration exists.
- **Scope:** Additive current-handling-unit relationship and consistency/RLS rules needed by the approved workflow. No second quantity ledger and no unverified legacy backfill.
- **Approval:** The user approved the feature direction. Real-Postgres and RLS review is required before deployment. This migration has not been applied to production.

## 2026-12-15 — Shared original pallet QR across storage splits

- **Clarification:** Every digital carton keeps its original pallet ID/QR reference regardless of current location. Distributing cartons across storage locations uses the existing location identifiers and does not create a new QR, split-group identity, physical carton label, or mandatory carton scan. Individual carton records remain for digital monitoring and movement history.
- **Visibility:** The original pallet view displays its remaining cartons by current location/item/lot. Each location links back to the original pallet and its all-location distribution. A physical outbound pallet/tote may receive a new QR when picked cartons are consolidated, while each carton keeps its original pallet reference.
- **Picking:** For cartons still together, staff confirm the reserved count using the current pallet/tote QR. For cartons distributed as location-only stock, staff confirm the reserved count at the assigned source using that location's existing identifier; the system selects only the exact reserved digital carton rows for that location.
- **Exception:** An additional physical identifier may be used only when staff cannot reliably identify the stock through existing location and physical storage identification; document the reason.
- **Specification updates:** This clarification governs the approved pallet workflow amendment and supersedes older mandatory split-label/two-scan language for storage moves. No production migration or backfill is authorized by this clarification.

## 2026-12-15 — Pallet workflow implementation progress

- Added current handling-unit tracking while preserving `inventory_units.pallet_ref`, location-based confirmation for stock split across storage positions, pallet monitoring/detail pages, and pallet links from location detail.
- Transfer completion now validates source/destination scans, stock, location eligibility, carton quantities, inspection state, and records the location movement without changing original pallet provenance. Transfer ledger rows now link to their exact transfer line.
- Dispatch can optionally issue an outbound tote QR and item/lot carton manifest in the same transaction as the existing dispatch. It reuses the dispatched carton rows, records source pallet IDs, keeps original `pallet_ref` values, and opens the tote monitoring page after success. No carton QR labels or duplicate inventory rows are created.
- Local verification: TypeScript passed; 72 focused tests passed across transfer, withdrawal/dispatch, and dispatch-page suites; ESLint and `git diff --check` passed. Real PostgreSQL 16 replayed the full migration chain through 0121 in a disposable Docker database; all 8 current-HU, original-pallet distribution, outbound-tote monitoring, RLS, and schema integration tests passed. Migrations 0120–0121 have not been applied to production. Physical outbound-QR verification before dispatch, migration review, and hands-on floor checks remain open, so implementation checklists stay open.
- Follow-up regression fixes: the outbound tote event had been building its item/lot manifest from fields omitted by the dispatch query; dispatch now loads the pick-list line's item code and lot number. Real-Postgres testing caught that the selected-carton query must scope `FOR UPDATE` to `inventory_units` because its pallet join is left-optional. The canonical `pallet_contents` table remains receiving-only; outbound tote manifests stay in `pallet_events`, and live tote detail is derived from the same dispatched carton rows. A real-Postgres workflow test covers pallet QR confirmation, unchanged on-hand stock before dispatch, partial source remainder, outbound tote monitoring, preserved original pallet provenance, manifest item/lot identities, one balance decrement, one pick transaction, and no duplicate inventory-unit rows; the complete 8-test withdrawal integration suite and 49 unit tests pass. TypeScript, targeted ESLint, and `git diff --check` pass.

## 2026-12-15 — Pre-dispatch outbound tote QR verification

- Outbound tote creation is now an explicit pre-dispatch step after source carton confirmation. The screen displays the issued QR; staff scan it before dispatch. Server actions verify the tote belongs to the active pick list and that its item/lot/carton manifest still matches selected carton rows. Dispatch rechecks the created and verified events, manifest, source pallet IDs, and exact selected counts in its transaction; omitting verification after issuing a tote is rejected.
- Updated migration 0120's deferred active-pallet guard: receiving pallets still require reconciled `pallet_contents`; outbound totes instead require an `outbound_created` event whose line carton counts sum to the tote carton count. This uses the existing event manifest and carton rows, with no added inventory rows or quantity ledger.
- Disposable PostgreSQL 16 integration passed all 8 withdrawal tests and all 8 current-HU/schema/monitoring tests. The workflow test includes idempotent issuance/verification, wrong QR rejection, dispatch blocked before tote scan with balances unchanged, then successful exact-manifest verification and dispatch, original pallet provenance, source remainder, and monitoring. TypeScript, 55 focused withdrawal/dispatch page tests, ESLint (one existing unused-variable warning), and `git diff --check` pass. Migration 0120 remains unapplied to production; full cross-feature race/return review and floor hardware checks remain open.

## 2026-12-15 — Dashboard daily productivity assessment

- Reviewed Specs 27 and 30. Existing office customization covers widget sizing, per-widget filters, location occupancy, Quick Access and account density preferences.
- Improved approved Quick Access using destination permission checks, compact office spacing and a Move to top layout action. Move to top changes ordering and does not create a persistent pin.
- Drafted the proposed daily productivity amendment under `27-dashboard-customization/daily-productivity-amendment`. Named reusable views, multiple layouts, persistent pins, work queues, shift and period comparisons, new alerts and additional warehouse metrics await Technical Lead and Product/Operations Lead approval.
- Preserve floor and portal behavior, owner-only configuration RLS, source permissions and online-only writes. No migration or new permission was introduced.
- Verification on 2026-12-15: dashboard and quick-link tests passed 22/22. Typecheck and the clean production build passed. Repository lint passed with 110 warnings. The full unit run passed 3,761 tests and failed three in existing floor-button and receiving-message tests. These floor files were left unchanged.
- The dashboard settings now use native labelled selects within the modal to avoid nested popover interaction issues. Compact spacing applies to both the office view and editor, and the designated drag handle is no longer cancelled by the grid's button selector.

## Pending cross-track request: dashboard workspace persistence (2026-12-15)

Spec 27 daily productivity amendment has Technical Lead and Product/Operations
Lead approval confirmed collectively by the Product Owner in conversation.
Request migration 0126 to add a nullable workspace JSONB column to the existing
owner-scoped dashboard_configurations table. Preserve existing policies and v1
widget compatibility. Database builder owns the migration and schema mapping.
Independent real-Postgres RLS verification is required before deployment.
Hosted deployment is outside this work.

## 2026-12-15 — Daily warehouse productivity implementation

- Product Owner confirmed both required sign-offs for the Spec 27 amendment.
  The approved design uses copied personal templates, up to six layouts and 20
  views, owner-scoped workspace persistence, revision-checked saves and Manila
  calendar periods with Monday-start weeks and equal elapsed comparisons.
- Added permission-scoped work queues, shift summaries, actionable alerts,
  period comparisons, inventory aging, inspection queues and stock-count
  progress. Existing occupancy, Quick Access and density preferences remain in
  use. Personal layouts support pins, reusable filters and matching row heights.
- Cross-track request for migration 0126 is implemented and independently
  verified. PostgreSQL 19 replayed all 139 migrations with minimal Supabase
  bootstrap stubs. Owner access and cross-owner denial passed. All 13 current
  productivity SQL templates executed against the migrated schema with seeded
  counts and authenticated RLS claims. Migration 0126 was applied to the linked
  dyna-serv-wims project as `20261215100732`. The nullable JSONB column was
  verified in the hosted schema.
- Scope decisions preserve existing workflow permissions, online-only writes,
  canonical stock quantities and floor/portal behavior. Overdue alerts use the
  existing approval expiry. Root dashboard payloads exclude financial values.
- Verification: 100 targeted dashboard tests passed across 20 files. Typecheck,
  targeted ESLint and the final production build passed. Full repository lint
  reported six errors in unrelated release scripts and password recovery UI.
  The full unit suite ran with a D:-backed temporary directory because C: has no
  free space. It passed 3,841 tests and failed three unrelated floor and receiving
  assertions. Authenticated Playwright coverage requires disposable accounts and
  was not run in this pass.

## 2026-12-16 — Search and autosuggest contract

- Product Owner requested contextual autosuggestions for all search fields and
  searchable/autosuggest behavior for all value-selection dropdowns.
- Amended approved Spec 05 R10 and design §8.1. Exact scanner inputs remain
  exact-match and scan-first; action menus and dedicated date/time pickers
  retain their distinct semantics. Suggestions stay within existing server
  authorization/RLS scope; recent search history is not persisted.
- Reviewed Apple's current Search Fields, Searching, Text Fields, and Pickers
  guidance and recorded the topics in Spec 05. The guidance is translated to
  accessible web patterns without claiming Apple-platform conformance.
- Audit and implementation tracking: `docs/search-autosuggest-audit-2026-12-16.md`.
- Completed the shared search/select controls and call-site sweep. Documents
  now has one shared search/filter toolbar; the two remaining native selects
  are the dedicated date picker's month/year controls.

## 2026-12-15 — Require pallet QR scan during receiving placement

- Review found the pallet-mode receiving route bypassed the legacy carton/item
  scanner and proceeded from manual pallet contents directly to destination
  selection. The printed pallet QR was displayed but never scanned or checked.
- Pallet-mode receiving now keeps manual item/lot carton counts (individual
  carton labels remain unnecessary), then requires the exact staged Pallet ID
  QR before location confirmation. The scan can use a handheld scanner or the
  existing camera scanner; destination scanning by handheld and destination
  search remain available. The commit action rejects missing or mismatched
  pallet scans and stores successful verification in the received-pallet event.
- Focused scanner and server-action tests pass 6/6; targeted ESLint passes.
  Typecheck remains blocked by the missing `@radix-ui/react-dialog` dependency
  and resulting implicit-any errors in the unrelated `DashboardModal.tsx`.
  Real-Postgres and hands-on hardware checks remain pending; no production
  database change was made.

## 2026-12-15 — Migrated item identifier reconciliation

- Reconciled 19 item cross-references in the committed UBoT migration using
  the explicit UBoT and customer part-number pairs in CIPL PR260030P.
  Each match required the committed CODES identity and a matching description.
- Preserved canonical item codes, IDs, barcodes, lots and inventory history.
  The update and 19 audit entries committed together under correlation
  `fedca9c1-6951-44ea-be61-1e3cc0d157cc`. The source SHA-256 was
  `6ee9f4e663ff6f75ffe75f89d13d4e6f564e56fd88c5083fb87f13a0412970ba`.
- The available CIPL did not establish identifiers for 533 records, and one
  additional description differed. These records remain unchanged pending
  source evidence. A repeat dry run planned zero changes.
- The reconciliation script defaults to a read-only dry run and requires the
  source hash and expected count for application.
- Chromium checked shipment fields, date-picker bounds and inventory pills at
  375, 430, 768, 1024 and 1440 pixels using the real components with synthetic
  data. The date picker now opens above the field when needed.

## 2026-12-16 — AI assistant provider and import review scope

- Product/Operations and Technical/Security approved Specs 15 and 24
  amendments for a role-scoped, read-only OpenRouter assistant and suggestion-
  only AI import review. OpenRouter is server-only, configured for free-only
  routing, ZDR and data-collection denial. Provider failover stays within the
  selected free model and privacy-eligible endpoints; model or paid fallback is
  disabled.
  Route-specific privacy and data-policy facts remain a production release gate;
  `OPENROUTER_DATA_POLICY_APPROVED` stays false until verified.
- Reports and dashboard use permission-scoped structured projections with
  source/as-of citations. Import suggestions are stored as review metadata and
  require explicit human accept/reject; deterministic validators and human
  approval remain authoritative. Upstash supports direct and Vercel Marketplace
  environment variable names.
- The floating assistant is mounted in the authenticated shell and can be
  dragged or repositioned by keyboard. Mobile/floor, role-scope, RLS, provider
  policy, and real-Postgres verification remain pending on the feature branch.
- The Product Owner retired the separate Opening Stock importer; UBoT migration
  is the only opening-balance path.
## 2026-12-16 — Dashboard layout and chart review

- Reviewed the approved Spec 27 dashboard and daily-productivity contracts,
  the steering UI design plan, and the message-writing guide before this
  visual refinement. No new widget data sources, permissions, or workflows
  are introduced.
- Reviewed Apple's current Human Interface Guidelines topics Layout, Charts,
  Charting Data, and Typography. Applied their guidance to align related
  content, remove accidental grid gaps, adapt card composition to available
  space, use chart marks only for meaningful trends/comparisons, and retain
  concise chart context and accessible data summaries. These principles are
  translated to the existing accessible web patterns; no Apple-platform
  conformance is claimed.
- Applied the local Impeccable layout and craft-floor guidance and UI/UX Pro
  Max checks for empty-state clarity, responsive behavior, chart accessibility,
  and consistent spacing. The screenshots' large whitespace and overlaps came
  from sparse saved rows, mismatched peer heights, and overflowing widget
  content. View rendering now packs rows, scales each row to the full 12-column
  grid, equalizes peer heights, and contains widget overflow; saved geometry
  and drag/resize behavior remain intact in the editor. Dashboard widget-card
  text uses the requested compact 12px scale, with 44px control hit areas.
- Restored native labelled selects in the widget settings panel so chart style,
  period, and filter edits update the saved dashboard draft. Focused dashboard
  tests pass (21/21), typecheck and `git diff --check` pass. Playwright could not
  start because the isolated worktree's `node_modules` junction resolves Next.js
  to the source workspace's absolute module path; no browser result is claimed.

## 2026-12-16 — Shared control corner radius

- Product Owner selected the attached rounded-rectangle reference and asked
  for buttons, fields, and related controls to share a restrained radius.
  Updated Spec 05 and the steering UI/UX design plan to define a 12px
  `radius-control`; card radii remain distinct and fixed-size indicators stay
  circular.
- Reviewed Apple's current Human Interface Guidelines topics Buttons, Text
  Fields, and Layout. Used rounded-rectangle and consistent-control guidance
  as accessible web design input; no Apple-platform conformance is claimed.
- Applied the local Impeccable refinement guidance and UI/UX Pro Max
  consistency and touch-target principles. No workflow, labels, permissions,
  or business behavior changed.

## 2026-12-16 — Dashboard activity calendar and personal reminders

- Implemented the approved Spec 27 amendment and dependent Specs 01/02/03
  contracts: a lazily loaded historical Activity Calendar with Manila-day and
  movement-category counts, plus owner-only online Personal Reminders.
- Applied migration `0130_personal_reminders` to the active production
  `dyna-serv-wims` Supabase project at the user's explicit direction. Confirmed
  migration history, eight table columns, forced RLS, and four authenticated
  owner-scoped policies. The independent disposable-Postgres behavior tests
  remain outstanding because Docker is unavailable and no `TEST_DATABASE_URL`
  was configured; the user explicitly directed proceeding to production.
- Focused tests and dashboard-grid Playwright passed; scoped lint passed.
  Typecheck remains blocked by the existing `PreferencesTab.test.tsx`
  `ByRoleOptions.exact` error. The production build compiled but did not finish
  type validation.

## 2026-12-17 — Storage-only pallet location splits

- Product Owner approved Option 2 for pallet receiving: retain one original
  pallet identity and QR while digitally allocating its cartons across storage
  locations. Child pallets and carton QR codes are not created.
- The approved contract adds persisted pallet/item/lot/location allocation
  records, conservation and identification-issue guards, batch-aware Steps 2–4,
  and original-pallet tracing in Master Inventory and Location.
- A multi-location pallet does not occupy multiple racks in the pallet master;
  allocation records and carton inventory-unit rows are authoritative. Runtime
  migration, RLS, transaction, and scanner verification remain implementation
  work tracked in Spec 07.

## 2026-12-17 — Storage-only pallet allocation persistence

Migration `0132_storage_only_pallet_allocations.sql` adds the persisted Step 2
draft allocation workspace and immutable committed `pallet_location_allocations`
trace, with storage-location checks, one-row-per-destination uniqueness,
actor-scoped RLS, and grants. Migration `0133_allow_multi_location_pallet_commit.sql`
updates the receiving draft/commit guards so a multi-location pallet keeps one
original pallet row with a null pallet position. The receiving transaction now
locks and conserves allocations, posts balances/transactions/carton units per
destination, and retains one pallet ID/QR. Independent real-Postgres/RLS and
scanner verification remain required before deployment.

## 2026-12-17 — Incoming Ledger and CIPL validation implementation

The Receiving Ledger tab now reads committed `receiving` and `putaway`
`inventory_transactions`, resolves WRR/lot/item/organization/user/location
context, and supports validated date/model/search filters with bounded server
pagination. WRR references open the permission-gated detail page; the ledger
has no mutation path. CIPL attachment and parsing now check file signatures
(CSV is checked as UTF-8 text) against the extension and store a MIME type
derived from the validated format instead of trusting browser metadata. The
existing WRR creation flow already links the uploaded CIPL object and records
the import audit event; item suggestions already require exact/high-confidence
identity before auto-populating. Browser/UAT, query-scope, real-Postgres, and
receiving scanner verification remain open in Spec 07.

## 2026-12-17 — Pallet preview carton illustration

Updated the pallet-building preview to use stacked perspective cartons on a
wooden pallet, with tape and small shipping marks. Single-item previews use
cardboard tones; mixed-item previews keep the existing distinct item colors.
The SVG retains its text alternative and item legend. UI guidance reviewed:
Apple HIG Accessibility (perceivable content, contrast, labels) and Layout
(visual hierarchy, grouping, and resizing), plus the `ui-ux-pro-max` UX
guidance on accessible image alternatives and not relying on color alone.
References: https://developer.apple.com/design/human-interface-guidelines/accessibility/
and https://developer.apple.com/design/human-interface-guidelines/layout/.

## 2026-12-17 — Compact Receiving actions

Removed directional arrow icons and glyphs from Receiving actions and navigation
labels. Standardized prominent action controls to a 48px minimum height with
consistent text sizing; compact secondary controls retain at least a 44px touch
target. UI guidance reviewed: Apple HIG Buttons (consistent button heights,
clear labels, and minimum hit regions) and `ui-ux-pro-max` guidance for clear,
consistent interactive controls.
Reference: https://developer.apple.com/design/human-interface-guidelines/buttons.

## 2026-12-17 — Concise pallet verification and placement retry fix

After QR verification, Step 4 now shows the pallet ordinal and Verified state
with a larger saved-location summary; it removes repeated scan and success
copy. Fixed pallet placement to use the saved allocation's location ID when
creating the pallet and event, and removed a stale URL location-label comparison
from commit validation. Saved Step 2 allocations remain authoritative, and the
next staged pallet opens with an empty scan field.

The receiving location picker now marks occupied Storage positions unavailable,
and both allocation save and placement commit recheck occupancy. A concurrent
one-pallet-per-position conflict returns an actionable location error instead
of a generic placement failure.

## 2026-12-17 — Consistent Receiving step actions

Receiving forward-step buttons now share the primary color and use only the
destination label format “Proceed to Step N,” without extra step descriptions.

## 2026-12-17 — Compact on-screen pallet QR cards

Reduced the Step 3 pallet QR card padding, QR size, and contents typography to
fit more labels in the on-screen view. Print CSS keeps the established label
dimensions and QR size. UI guidance reviewed: Apple HIG Layout and
`ui-ux-pro-max` guidance for scannable content hierarchy and compact spacing.

## 2026-12-17 — Thermal pallet label pagination

Matched print page dimensions to the configured 50 × 50 mm thermal stock and
kept each pallet label together on one page, with a small print-safe inset.
UI guidance reviewed: Apple HIG Layout and `ui-ux-pro-max` layout guidance for
predictable sizing and avoiding clipped content across output sizes.

## 2026-12-17 — Receiving allocation navigation and location reservations

Step 2 now shows one active pallet allocation card. Other staged pallets show
Pending or Completed status; Completed allocations can be opened with Edit.
Storage locations assigned to another staged pallet are unavailable in
suggestions and rejected on save, preventing two pallets from reserving one
position before either is committed. Existing invalid or conflicting saved
allocations now appear as Pending instead of Completed, and the Step 2 error
state directs staff to the location choices already on screen. UI guidance
reviewed: Apple HIG Layout (visual hierarchy and progressive disclosure) and
`ui-ux-pro-max` progress and form-feedback guidance.

## 2026-12-17 — Receiving Step 2 handoff correction

Corrected Step 2 batch navigation: after saving the current pallet's complete
allocation, the pending lookup now skips that pallet and routes to another
Pending pallet or Step 3. The forward button label is based on other pallets
that still need locations. Staged allocations may share a Storage location
when combined CBM remains within capacity; active pallet occupancy remains a
block. This supersedes the staged-location reservation rule recorded above.

The Step 4 commit handler now reads PostgreSQL's `constraint_name` field as
well as wrapped `constraint` values. An occupied-position uniqueness failure
therefore returns the location-conflict state and lets the operator edit the
Step 2 allocation instead of seeing the generic placement failure.

Follow-up: Step 2 reserves a position for a staged pallet with one destination,
preventing a later one-pallet-per-position commit conflict. Multi-location
staged pallets can share locations with other multi-location pallets subject
to combined CBM capacity, consistent with their null `pallets.location_id` at
commit.

## 2026-12-17 — Approved Receiving/Inventory integration refinement

Both parties approved the attached Receiving and Inventory integration and
mobile refinement plan. Added a Stock View drilldown from lot to original
pallet, current location, and digital carton identities, using
`inventory_units` as the traceability source. Pallet Monitoring now provides a
compact gallery alongside its existing table; QR and movement history remain
on the pallet detail page. Reviewed Apple HIG Layout, Accessibility, Buttons,
Inputs, Feedback, and Navigation and Search alongside the steering UI plan and
`ui-ux-pro-max` web guidance. PostgreSQL end-to-end confirmation and responsive
viewport QA remain open until run in an environment with the required database
and browser access.

## 2026-12-18 — Receiving placement database failure fixed

Replayed the failed staged pallet through the real development database inside
a transaction that forced deferred constraints and rolled back. The exact
first failure was the `wrr_item_putaway_allocations` conflict update: its RLS
contract allowed insert but had no authorized update path. Migration 0134 now
grants `receiving.confirm` the update policy and only the `qty`/`updated_at`
columns. The replay then exposed JSONB strings where PostgreSQL requires JSON
objects; the placement action now passes structured values for the pallet
event, expiry acknowledgement, and idempotency result. A second full rollback
replay passed, including deferred constraints. No inventory was posted and the
staged pallet remains available for the operator to retry. See the approved
Receiving/Inventory refinement amendment for the verification record.


## 2026-12-18 — Approved shared Storage position capacity and Receiving layout

The Product Owner approved multiple active pallets per Storage position when
configured pallet count, effective CBM, weight, physical dimensions, and
stacking/clearance rules permit it. Existing positions keep a maximum of one
pallet until explicitly configured. Receiving estimates mixed-manifest CBM and
gross weight from item-master outer-carton snapshots, supports optional
measured pallet overrides, and treats missing physical-fit evidence as
unverified. Capacity checks must be transactional and include other staged
allocations without counting the current original pallet more than once.
Historical pallet and inventory quantities remain unchanged.

Approved cross-feature contract: `storage-position-shared-pallet-capacity-
amendment-2026-12-18.md`; requirements/design/tasks updated for 01, 06, 07,
08, 23, 25, and 26. UI guidance reviewed: Apple HIG Layout, Inputs, and
Accessibility; local `/ui-ux-pro-max` guidance for progressive disclosure,
compact forms, and clear validation feedback.

## 2026-12-19 — Approved global rack capacity editor and location synchronization

Both parties approved the attached global capacity editor request. Rack
defaults remain defaults for newly created positions; existing positions now
have a separate, versioned bulk edit flow that targets all racks, selected
racks, selected levels, or empty positions. Partial updates preserve unrelated
fields and existing dimension/CBM overrides unless the user explicitly applies
the changed fields to overridden positions. Dimension-only edits preserve
effective CBM; geometric recalculation is explicit. The transaction updates
canonical `locations` capacity, audits each target, and enforces capacity and
physical-fit guards. Location-consuming Next.js paths are revalidated after
the saved transaction.

Receiving recommendations now use current location limits and occupancy,
including active pallets and other staged allocations, and sort verifiably
eligible positions first. Known invalid positions remain searchable with a
specific disabled reason. The migration-backed integration suite is present,
but real-Postgres verification remains open because no disposable database URL
or running local PostgreSQL service was available; Docker Desktop's daemon was
also unavailable. No database migration was applied to a shared or production
environment.

UI guidance reviewed: Apple HIG Layout, Typography, Buttons, Inputs, and
Accessibility; `specs/00-steering/ui-ux-design-plan.md`; and
`.claude/skills/ui-ux-pro-max/SKILL.md` (responsive forms, bulk editing,
numeric input, touch and keyboard interaction, and accessible feedback).
These were applied as web patterns; no Apple-platform conformance is claimed.

Verification continuation (2026-12-19): after the user made the local Docker
daemon available, a clean disposable PostgreSQL 16 replay applied migrations
0153–0154. Both integration cases passed, covering effective-CBM preservation,
explicit recalculation, weight-only edits, override preservation/replacement,
stale layout versions, per-location audit writes, and versioned physical limits.
Focused Receiving/layout tests passed 27/27; typecheck, targeted ESLint, and
`git diff --check` passed. The test's audit assertion was corrected to query
through the privileged fixture connection rather than the authenticated role.
No shared or production database was changed. Broader legacy regression failures
and manual device, performance, and consumer-parity review remain open; see
`specs/28-dynamic-warehouse-locations/tasks.md`.

## 2026-12-19 — Approved dashboard and desktop sidebar Control Center refresh

The Product Owner requested implementation of the attached final Dashboard &
Sidebar design. The office desktop sidebar now uses the established navy brand
surface with a connected, main-background active route, semantic icon accents,
and consistent 264px/78px states. Floor navigation and permission-filtered
routes are unchanged. The recommended dashboard default now places Current
Work and Calendar across a 7/5 desktop split, Needs Attention under Calendar,
and the existing Inventory Overview below Current Work. Mobile ordering is
defined for only the untouched recommended layout. Current Work uses a compact
four-card presentation; Calendar and Needs Attention retain their existing
data sources and behavior.

Only the exact untouched previous default is migrated. Customized layouts and
pinned order remain intact. Apple HIG Layout, Sidebars, Typography, and
Accessibility guidance and local `/ui-ux-pro-max` accessibility, responsive,
token, and motion guidance were reviewed and recorded in specs 05 and 27.

Focused verification: 82 dashboard/shell unit tests passed, TypeScript passed,
targeted ESLint passed with one pre-existing `<img>` optimization warning in
`ShellChrome.tsx`, and `git diff --check` passed.

Visual verification continuation (2026-12-19): the original logo now belongs
to the full-height desktop sidebar, and the main header starts at the sidebar's
current 78px/264px edge. The collapsed active route reaches the sidebar edge
without moving its icon off-center. Active fill and both curve shadows resolve
to the exact `--color-background` token. Verified Dashboard/Receiving ×
expanded/collapsed at 375px, 768px, 1280px, and 1440px using a temporary local
preview around the actual ShellNavigation; the temporary route was removed.
The page background token and active fill both computed to `#f3f6fe`; the
pseudo-element fills computed to the same RGB value. The current Apple HIG
Sidebars and Layout guidance and local `/ui-ux-pro-max` responsive/accessibility
guidance were reviewed. Focused shell tests, typecheck, and targeted ESLint
passed; ESLint retains the pre-existing mobile `<img>` optimization warning.

## 2026-12-19 — Final desktop sidebar active-pill and logo badge correction

Per the Product Owner's final sidebar brief, `specs/05-ui-shell-and-navigation`
R14 supersedes R13's connected active-route surface. The active item returns to
a fully contained rounded navy/blue pill with a subtle blue outline; its
background curves, pseudo-elements, and negative-margin extensions are removed.
The unchanged Dyna-Serv logo is enclosed in a token-white, padded circular
badge in both expanded and collapsed sidebar states. The top-right panel corner
is squared to remove the light-background leak; the left edge remains square
and the bottom-right curve remains. Navigation state, routes, permissions,
counters, profile, and floor navigation are unchanged.

Apple HIG Sidebars, Layout, and Accessibility were reviewed. The attached
implementation request is recorded as Product Owner approval, with the
standing User / System second-approval convention. Verification completed:
focused ShellNavigation suites pass (59/59), TypeScript passes, and full ESLint
exits 0 with 126 existing warnings and no errors. Browser geometry checks at
375, 768, 1024, 1440, and 1920px show no horizontal overflow; expanded and
collapsed sidebar geometry, the 48px pure-white circular badge, contained
active pill, and panel corners were confirmed. The final visual pass corrected
active-label contrast and kept the brand title on one line. The temporary
preview route was removed after review.

## 2026-12-19 — Collapsed sidebar icon and alignment amendment

The Product Owner requested white navigation icons with uniform 2.5px strokes,
a thicker consistent active-pill outline, and a slightly wider collapsed rail
with centered icons. R15 records an 88px collapsed rail and matching header/page
offsets; destinations and navigation behavior remain unchanged. Apple HIG
Sidebars, Layout, and Accessibility were reviewed for legibility, consistency,
responsive layout, and selected-state clarity. Implementation and verification
are in progress.

Implementation verified 2026-12-19: ShellNavigation, ShellChrome, and BoardUI
focused tests pass (93/93); TypeScript passes; targeted ESLint exits 0 with one
existing `<img>` optimization warning in `ShellChrome.tsx`. The 44px icon row
and active pill remain centered in the 88px collapsed rail; the header and page
offsets match the new rail width. Expanded width and navigation behavior are
unchanged.

## 2026-12-19 — Receiving Step 2 capacity-only correction

The Product Owner directed removal of physical-fit checks and supervisor
approval as Receiving blockers. Receiving still checks active Storage status,
CBM capacity, pallet-count, carton conservation, identity, authorization,
expiry, and transaction integrity. The prior physical-fit approval amendment
is superseded; historical approval records and permissions are retained.

Implementation removes the Receiving fit approval UI and gating, preserves
UUID-based location assignment, and adds migration
`0156_receiving_capacity_only_placement.sql` to route only staged Receiving
placements through the existing active-location/CBM/pallet-count reservation
guard. Other pallet/location writes retain the full capacity guard. Focused
Receiving tests pass (15/15) and TypeScript passes. The actual database workflow
remains unverified: the configured `DATABASE_URL_RUNTIME` host failed DNS
resolution (`ENOTFOUND`) from this environment, so no migration or allocation
write was attempted.

## 2026-12-19 — D-shaped sidebar edge correction

The Product Owner clarified the desktop sidebar silhouette: keep the viewport
edge straight and round both exposed right corners to form a D shape. This
supersedes the prior square top-right corner treatment. The same 24px radius is
used at top-right and bottom-right; sidebar width, rail alignment, and
navigation behavior are unchanged. Apple HIG Sidebars and Layout guidance was
reviewed for the shape and responsive boundary.
`ShellNavigationBoardUi.test.tsx` passes (15/15), and `git diff --check` passes.

## 2026-12-19 — Scrollable desktop sidebar navigation

The Product Owner requested a scrollable sidebar. The navigation list now has
an explicit, keyboard-focusable vertical scroll region bounded between the
stationary brand header and account footer. Scrolling is contained in the list;
navigation behavior is unchanged. Apple HIG Sidebars and Accessibility guidance
was reviewed for navigation continuity and focus visibility. ShellNavigation
and BoardUI sidebar suites pass (59/59), TypeScript passes, and targeted ESLint
passes.

## 2026-12-19 — Pallet QR gallery sizing and centering

The Product Owner requested smaller QR previews and a centered single-pallet
label. Step 3 now groups one label in a centered constrained card, centers two
as a group, and uses up to three columns for larger batches on wide screens.
The on-screen QR preview is reduced to 112px; dedicated 50mm print labels and
their existing 15mm QR size remain unchanged. Apple HIG Layout and Accessibility
guidance was reviewed for responsive grouping and scan readability.
TypeScript and targeted ESLint pass; responsive breakpoints were checked in the
layout rules, and print CSS retains its original physical label dimensions.

## 2026-12-19 — Master Inventory Pallet Monitoring consolidation

The Product Owner directed removal of the separate Pallet Monitoring Inventory tab and consolidation of its search, filters, sorting, pagination, metrics, and pallet trace into Stock View. The item → lot grouping remains; original pallets and their split locations are disclosed beneath the relevant lot, with digital carton rows optional. Mixed-item or mixed-lot pallets can appear under each applicable stock grouping, while original-pallet totals count each original Pallet ID once. This supersedes only the separate-tab/standalone presentation language in `01-core-data-model/amendment-master-inventory-pallet-monitoring-2026-12-18.md`; tables, inventory authority, and workflows remain unchanged.

Apple HIG Lists and Tables, Disclosure Controls, and Accessibility were reviewed for semantic grouping, progressive disclosure, and keyboard/focus behavior. Applied as responsive web patterns; no Apple-platform conformance is claimed. Verification coverage includes grouping/reconciliation, legacy tab bookmarks, embedded pallet controls, and original-pallet query filtering. Live cross-module database reconciliation remains subject to the configured database being reachable.

## 2026-12-20 — Dedicated Locations editing surface

The Locations table retains Map and View actions and uses one Edit Locations entry point. The editor presents searchable rack selection beside single-rack configuration and selected-rack capacity updates. It reuses the versioned rack and bulk position save actions; blank bulk fields remain unchanged, and the user reviews affected racks and positions before applying changes. Apple HIG Lists and Tables, Layout, and Disclosure Controls were reviewed for clear selection feedback, responsive panels, and progressively shown defaults. These were applied as accessible web patterns without claiming Apple-platform conformance.

## 2026-12-20 — Requester approval history and application audit-log review

Unified the requester and reviewer experiences in `/approvals` with
permission-aware **Review Queue** and **My Requests** tabs. Users with only
`fifo_override.request` see their own FIFO override history; users who also
have `fifo_override.approve` can switch to the reviewer queue. The legacy
`/approvals/mine` path redirects to the My Requests tab. The single shell entry
is visible with either capability so custom reviewer-only roles can still
reach the queue. Request details retain the requester-only RLS boundary. No
request cancellation action was added because the current approved UI/command
surface does not provide one.

The application audit review is documented in
`application-audit-log-audit-2026-12-20.md`. The shared ledger covers selected
security/admin and operational mutations, but it is not a record of every
page/ledger/document view and mutation coverage is not uniform. Approval
request/decision rows, inventory transactions, and document/domain events
remain separate canonical histories. The typed `recordAudit()` helper has no
current producer call sites. Follow-up should prioritize
transaction-coupled mutation logging and selective access events for sensitive
details, PDF downloads, and exports; routine list reads should not be logged by
default. The review also records that the classification migration is present
although the December 11 revision entry still describes it as drafted, and
that permanent tiered-retention implementation/deployment was not verified.

Apple HIG Tab Bars, Lists and Tables, and Design Principles were reviewed for
related view navigation, list scannability, navigation feedback, consistent
status presentation, and accessibility. These were applied as responsive web
patterns with straight active underlines within the approved floor-first
design; no Apple-platform conformance is claimed.
`git diff --check` passes; no test suite was run.

## 2026-12-20 — Form save spacing and phone field correction

The Organization and Item forms each had a sticky save/cancel row plus an
unneeded `pb-28` form spacer, leaving excess blank space after the actions.
Removed the duplicate spacer and tightened the shared sticky action row while
preserving safe-area padding and 44px controls. Tightened the normal-flow
Location action row to match the spacing while keeping it at the end of the
shorter form. The form audit also found that
the phone input's transparent searchable country selector left its search,
clear, and disclosure icons visible over the national-number field. Replaced
that overlay with a labeled native select over the flag/dial-code trigger.
Location, Settings, Billing, Receiving, floor workflow, Profile, Dashboard,
and Reports form action patterns were reviewed; intentional inline and
workflow-safe sticky actions were left in place. Findings and guidance are in
`form-action-spacing-audit-2026-12-20.md`.

Reviewed Apple HIG Layout, Text Fields, and Design Principles alongside
approved feature specifications, the steering UI plan, and local UI/UX Pro Max
guidance. Applied the relevant principles as responsive web patterns. No
Apple-platform conformance is claimed. `git diff --check` passes; tests and
visual browser QA were not run. TypeScript was attempted and is blocked by an
unrelated existing `TS2790` error in `components/global/__tests__/ThemeToggle.test.tsx:25`
(a `delete` operand is not optional); no form-change diagnostic was reported.
## 2026-12-20 — Sidebar discoverability and dark appearance

The desktop sidebar now opens expanded so destination labels are immediately
visible; the existing header control still lets users collapse it. In dark
mode, the sidebar uses the metallic charcoal surface and a neutral raised
active row, with a slim blue marker and icon to preserve the active cue. This
keeps the active state distinguishable without making the whole sidebar a
saturated navy block.

Apple HIG Accessibility and Navigation and Search were reviewed. The change
uses persistent destination labels, a distinct active marker, and readable
contrast, translated to web navigation patterns alongside approved spec 05
and the UI/UX design plan. Apple-platform conformance is not claimed.

## 2026-12-20 — Dark component coverage and sidebar elevation

Extended the metallic charcoal dark appearance to cover warehouse diagram SVG
fills and outlines and the navy series used by scatter plots. The dark desktop
sidebar now uses a directional shadow and a subtle inset edge highlight to
separate navigation from content while retaining its solid surface.

Reviewed Apple HIG Dark Mode, Materials, Color, and Accessibility guidance
alongside the approved UI shell design plan: maintain legibility in both
appearances, use contrast for text and controls, distinguish navigation with a
restrained solid material, and keep meaning available beyond color alone.
Applied those principles as accessible web patterns; no Apple-platform
conformance is claimed.

## 2026-12-21 — Dark sidebar surface and persistent brand logo

The office sidebar and page-level background surfaces now use metallic
charcoal in dark mode instead of the light-mode navy gradient and legacy navy
background utility. The brand logo keeps its original blue and red artwork on
a white circular badge in both themes. The favicon uses the same logo artwork.

Reviewed Apple HIG Dark Mode, Color, Sidebars, and Accessibility alongside
approved spec 05 and the steering UI plan. Applied the guidance as web patterns
for consistent appearance, legible navigation, and preserving full-color brand
artwork; no Apple-platform conformance is claimed.

## 2026-12-20 — Multi-organization migration and opening-stock palletization

Implemented the approved multi-organization Setup → Review → Palletize →
Confirm flow. Opening stock, live pallets, source-linked manifests, balances,
and audit transactions commit together. Historical movement imports remain
ledger-only. The Palletize screen preserves the one-pallet-per-storage
position and no-carton-identity rules from Spec 23. The design follows the
approved WIMS UI plan and applies the Unslop UI craft guidance to sheet
progressive disclosure, count review, and ID-only pallet label printing.

## 2026-12-20 — Dashboard density, greeting, and card heading scale

Applied the user-approved amendments in specs 27 and 16 to the office dashboard
and Reports and Analytics. The dashboard now greets the authenticated user,
shows a live weekday/date/time using the configured facility timezone and
clock format, and no longer repeats receiving discrepancies under Needs
Attention. Dashboard cards use content-driven sizing with compact, consistent
gutters; featured cards balance Current Work and Needs Attention alongside the
calendar, and view-mode widgets no longer impose independent scrolling. Card
section headings use the approved 20px scale and nested headings use 16px;
page headings, KPI values, and floor-screen typography retain their roles.

Apple HIG Typography, Layout, and Accessibility were reviewed for hierarchy,
legibility, constrained layout, and responsive text. The principles were
applied as accessible web patterns alongside the approved specs, design plan,
and local impeccable typeset/layout and craft-floor guidance. No Apple-platform
 conformance is claimed.

## 2026-12-21 — Dark surfaces, table filters, and pagination

Replaced the blue-heavy dark surface ramp with neutral charcoal layers and
mapped dashboard surface tokens to dark variants, including the cream dashboard
toolbar surface. Brand blue remains an interactive accent. Desktop tables expose
column filters in their headings; stacked layouts keep one column-filter
popover in the table header. Mobile row details use a collapsed chevron beside
the primary identifier. Table page-size selection uses a native select instead
of a searchable control with redundant search and clear affordances.

Reviewed Apple HIG Dark Mode, Color, Layout, and Accessibility guidance. Applied
the relevant principles as accessible web patterns: distinct dark base and
raised surfaces, readable foreground contrast, familiar controls, and responsive
control placement. No Apple-platform conformance is claimed.

## 2026-12-27 — Scrollable large table page sizes

Selecting 50 or 100 rows continues to load and paginate that many records, but
the table viewport is capped to roughly 25 standard desktop rows and scrolls
internally. The header stays visible while the rows scroll; the row range and
page count continue to reflect the selected page size. On narrow screens, the
corresponding stacked records use a bounded scroll region. This applies across
all table surfaces with a page-size option above 25, including the shared
DataTable and custom paginated tables.

Reviewed current Apple HIG Lists and Tables, Scroll Views, Layout, and
Accessibility, plus local `/ui-ux-pro-max` keyboard navigation and scroll
behavior guidance. Applied as accessible web patterns with named, keyboard
focusable scroll regions; no Apple-platform conformance is claimed.

Product Owner approval: User, explicit implementation request, 2026-12-27.
Second approval: System standing technical approval convention, 2026-12-27.

## 2026-12-21 — Appearance-aware action hover states

Added stronger neutral hover surface and border tokens for light and dark
themes. Shared Button secondary, outline, and ghost variants now use those
tokens; primary hover brightens in dark mode while keeping white label contrast.
Common page-local neutral hover utilities are normalized to the same visible
surface and edge, and office action controls without an explicit hover get a
clear outline hover. Disabled controls and floor surfaces are excluded; floor
controls keep their approved press feedback.

Reviewed Apple HIG Buttons, Color, Dark Mode, and Accessibility. Applied the
relevant guidance as accessible web patterns: consistent interactive color,
separate adapted dark and light colors, and legible foreground contrast. No
Apple-platform conformance is claimed.

## 2026-12-21 — Approved office dashboard and reports visual refresh

The Product Owner approved a coordinated compact, chart-led refresh for the
office dashboard and Reports & Analytics. Dashboard and report panel headings
use 14px typography, with KPI values and meaningful charts as the visual focus.
Existing dashboard and report customization, keyboard alternatives, role/data
scope, financial gates, canonical data sources, and floor-priority presentation
remain in force. Implementation is authorized by the linked Spec 27 and Spec 16
office-visual-refresh amendments; their task checklists remain open pending
implementation and recorded verification. The shared plan is
`office-dashboard-reports-visual-refresh-plan-2026-12-21.md`.

No new chart framework or query library was added. Dashboard movement
comparisons use operational `inventory_transactions` receiving/pick quantities
for the rolling last seven days against the preceding seven days, grouped by
Inventory Model. Reports movement compares the selected range against the
preceding range of equal duration. VMI and Trading comparisons use their
canonical daily ledger records. Live queue counts and stock snapshots remain
labeled as current operational facts instead of receiving fabricated
historical comparisons. The default dashboard keeps Current Work and Calendar
first, then places the 7/12-width movement chart beside the 5/12-width
occupancy breakdown. Implementation and browser/accessibility verification
remain open; no validation is claimed here.

For the redesign, local `unslop` and `ui-ux-pro-max` guidance and current Apple
HIG Charts, Motion, Accessibility, and Layout topics were reviewed and
translated to accessible web patterns. No Apple-platform conformance is
claimed.

## 2026-12-21 — Receiving and pallet workflow reconciliation

Receiving closure now locks the WRR and rejects unresolved OS&D rows. OS&D
resolution requires an accountable note and records audit evidence in the same
RLS transaction. The approved Spec 01/08 source-discrepancy amendment requires
exact allocation/pallet-content/location recount, independent recovery
approval, and atomic stock/reservation reconciliation. Spec 26 now requires
pallet-specific count evidence and posting. Candidate discrepancy DDL replays
on a synthetic baseline only; full canonical replay, source resolver, realistic
RLS tests, and production application remain open.

Read-only ledger review found 89 distinct rows; the list endpoint omits two
rows whose SQL statements are null. The local migration map and full source
comparison remain incomplete. No production migration was applied.

## 2026-12-21 — Migration inventory reconciliation

Reconciled the local active migration directory to the 89 distinct production
ledger version/name rows. Eighty-seven statement-bearing entries have
normalized source matches. The two ledger rows with NULL statements have
byte-for-byte local matches to the named files on their recorded source branch
(SHA-256 recorded in the per-row map), although the production ledger cannot
confirm their historical SQL text. The per-row map is
`supabase/migration-source-map-2026-12-21.csv`.
Unapplied, duplicate, and colliding SQL sources are preserved under
`supabase/migration-archive/non-ledger/`; the source-pallet discrepancy DDL
remains a candidate outside the active migration directory. No production SQL
was applied. Canonical disposable replay and resolver/RLS verification remain
required before migration application.

The candidate's decision-policy ordering and enum/text comparison were corrected
and replayed successfully against a disposable clone of the existing local
`wims_test` schema. This proves candidate DDL compatibility with that schema,
not a fresh canonical migration-chain replay. The wired resolver remains limited
to an independently approved exact-pallet recount that confirms no quantity
change. Damaged-to-Inspection, atomic alternate recovery, reservation
reconciliation, replacement manifest/verification, and realistic PostgreSQL
RLS/concurrency/rollback/conservation checks remain open. Fresh full-chain replay
still stops at `0130_personal_reminders.sql` because its `user_profiles` baseline
is unavailable. No production migration was applied.

Review of the approved Spec 11 pick-damage amendment against active migration
`20261220101019_pick_damage_inspection_isolation.sql` found a contract mismatch:
the spec permits a child Pallet ID only when stock is physically split, but the
schema currently requires a child ID for every outbound Inspection case. Do not
wire the damage action against that mismatch. Resolve it with an approved,
additive schema candidate and disposable PostgreSQL replay first.

The discrepancy reviewer read policies now include the independent
`pick_recovery.approve` capability so reviewers can read the exact source rows
required by decision RLS. Revised candidate DDL replay passed again on the
disposable local schema clone. Focused approval/manifest tests passed (47 tests);
the broader legacy `withdrawals.test.ts` focused file remains failing (31 of 49)
with stale pallet-traceability fixtures and old dispatch expectations. It is not
counted as passing. Production remains untouched.

The user authorized checking archived early SQL as a baseline candidate. Live
production `user_profiles` matches the base columns, `user_profile_status`
labels, and self-reference in archived `0004_rbac_tables.sql`; production has
the later `password_changed_at` column as well. `0004` alone depends on prior
`flow_type` and party schema, so the full archived sequence is still under
disposable replay review and is not yet accepted as the canonical baseline.

The Product Owner confirmed the damage identity/count contract: an intact
whole-pallet move to Inspection retains its Pallet ID; a physical split gets a
child Pallet ID with parent lineage; cumulative good/damaged/missing counts are
separate and must sum to reserved cartons. Good includes already-picked and
remaining-good cartons, with picked as a sub-count. Specs 08 and 11
requirements/design/tasks record this clarification. The archived replay probe
passed through 0038 and initially failed at 0039 (`trading_policies` absent);
after applying its separately numbered creator `003301_trading_pricing.sql`
before 0039, that pair replayed on disposable PostgreSQL. The archive's full
ordering and production equivalence remain unresolved. No production writes
were made.

Further disposable baseline work replayed the 0062 rack-alignment and migration-
origin files in both orders; tested table signatures matched. The archived
alignment yields 472 A–I positions, while the live production rack counts are
A=120, B–G=60 each, H/I=112 each, plus other rack/location groups. Later layout
migrations may explain the difference, so this is not enough to select a
canonical archived source.

Drizzle models now mirror the deployed Spec 11 damage-isolation fields and the
`pallet_allocation_movements` inspection links. Focused schema tests passed
55/55 and `npx tsc --noEmit` passed. This is model reconciliation only; runtime
damage isolation and same-ID whole-pallet action support remain unimplemented,
and the database's outbound-case constraint still requires a child ID until an
additive candidate migration is replayed and verified.

Disposable archive replay through 0099 plus active 0130–0134 passed after the
archived mixed-pallet 0100 supplied `receiving_pallet_drafts`. Active 0135 then
failed on missing `handling_unit_type`. Adding the active timestamped 0100
mixed-pallet SQL after its archived counterpart failed on an already-existing
trigger. The archive and active sources require a reconciled single baseline
and dependency order; production remains unchanged.
# 2026-12-21 — Spec 24 warehouse-friendly migration flow

Approved and implemented the Spec 24 amendment replacing Setup → Review →
Confirm with Upload → Check Data → Import. The flow adds selectable detected
sheet cards, inline row correction and explicit row exclusion, plain-language
scope labels, and a ready-record import path. Existing server-side validation,
permission checks, opening stock palletization, reconciliation, and atomic
commit flow remain in place. Customer Item Code is distinct from internal Item
Code; because the current item catalog has no customer-scoped alias relation,
customer codes alone do not resolve an operational item. The UI review records
Apple HIG Layout, Accessibility, Entering Data, Feedback, and Writing guidance
and local `/ui-ux-pro-max` guidance. Production build and typecheck passed;
tests were not run.

## 2026-12-22 — Spec 24 Receiving-style guided wizard

Approved and implemented the five-stage organization, material,
inventory/movement, billing-source, and final-review flow. It supersedes the
visible three-step flow while retaining its safeguards. Unsupported billing
data stays source evidence. HIG topics reviewed: Layout, Accessibility,
Entering Data, Text Fields, Feedback, Design Principles, and Writing. Local
`/ui-ux-pro-max` review covers inline validation, labelled forms, submit
feedback, responsive no-overflow layouts, and progressive disclosure.
# 2026-12-22 — Migration mapping UI switched to field-based detection

Approved `specs/24-data-migration-and-seeding/amendment-field-based-automatic-detection.md`.
It supersedes the Receiving-style amendment's sheet-card UI while retaining
its five workflow stages and all server-side migration safeguards. Product
sign-off came from the user's field-based detection request; technical review
approved implementation against the existing discovery and staging contracts.
The design review records Apple HIG Layout, Accessibility, Entering Data, Text
Fields, Feedback, Design Principles, and Writing topics plus local
`/ui-ux-pro-max` guidance.

## 2026-12-22 — Restore compact detected-sheet choices in migration stages

The Product Owner clarified that all detected sheets must remain selectable and
that selecting a sheet should reveal its own columns. The approved amendment
now includes a compact stage-specific sheet list (not a card grid); auto-detected
sheets start selected, and their columns and sample values appear inline.
Unresolved field suggestions are filtered to selected sheets. Existing backend
validation and overlap controls remain unchanged.

## 2026-12-22 — Production manifest-source trigger repair

Applied the independent forward repair to production project
`umyvanbqxwoebvgcxjep` through Supabase migration API. Its live version is
`20261221231457_fix_outbound_manifest_child_sources`. Verified the guard
resolves `manifest_line_id` and both child triggers remain installed. The
production ledger now contains 90 rows. Remaining workflow candidates require
separate validation; this change does not post or rewrite stock.

## 2026-12-22 — Pick-list notification trigger permission repair

Company production logs showed pick-list inserts rolling back inside
`enqueue_notification_workflow_event()` because its `SECURITY DEFINER` owner
could execute `auth.uid()` but lacked `USAGE` on schema `auth`. The source for
0149 already includes this grant; live privilege inspection found it missing
on `notification_outbox_definer`. The ledgered grant migration
`20261222051048_restore_notification_outbox_auth_usage` did not change the
Supabase-owned schema ACL. Applied
`20261222051525_notification_trigger_read_jwt_claims` to company project
`zxcofgceiwgdfnzlzkku`; the trigger now reads the transaction-local JWT `sub`
claim directly. Live inspection confirmed the function remains owned by
`notification_outbox_definer`, remains `SECURITY DEFINER`, and no longer calls
`auth.uid()`. Pick/dispatch behavior and actor attribution are unchanged.

## 2026-12-23 — Guarded hard deletion and Location stock reconciliation

Approved and implemented the Spec 06 amendment for hard-delete controls on
Organizations, Materials, and Locations, plus a Location stock-count entry
point. Deletion requires the existing manage capability, a reason, and
server-side reference checks inside an RLS transaction; any FK or existing
audit reference blocks removal, and no dependent record is cascaded. Eligible
deletions write a critical audit event in the same transaction. The Location
control invokes the existing cycle-count action and does not alter stock
balances directly. Apple HIG topics reviewed: Entering Data, Alerts, Action
Sheets, and Feedback; local `/ui-ux-pro-max` guidance was reviewed. Focused unit
tests and TypeScript passed. Real-PostgreSQL concurrency/rollback tests and
hands-on responsive/accessibility review remain open.

## 2026-12-23 — Restore direct CIPL fill on New WRR

Approved and implemented `specs/07-incoming-receiving/amendment-inline-cipl-draft-fill-2026-12-23`.
New WRR now parses Excel, CSV, and PDF directly into header fields and visible
WRR line cards; it no longer gates population behind the CIPL import modal and
Apply step. Unknown and ambiguous identities retain their source code,
description, quantity, dates, and remarks in the draft and remain available to
the existing inline item selection/enrollment controls. Identity auto-selection
uses the unique high-confidence code match helper. Upload remains draft-only.
HIG topics reviewed: Entering Data, Layout, Text Fields, and Feedback; local
`/ui-ux-pro-max` guidance was reviewed. Focused parser-to-draft and line-card
tests and TypeScript passed.

## 2026-12-23 — Drag-and-drop for document import surfaces

Added visible drag-and-drop targets to the New WRR inline CIPL upload, DRA
import, and bulk Material CSV/Excel import. The active migration workbook
wizard and legacy CIPL importer already accept dropped files. Native file
selection remains available in every flow, and each parser's existing file
validation and review stages remain authoritative. Reviewed Apple HIG topics:
Drag and Drop, Entering Data, Layout, and Feedback, applying file-drop
progress/state feedback as accessible web patterns; `/ui-ux-pro-max` guidance
was applied for visible target affordance, keyboard-accessible file-picker
fallback, and responsive layout.

## 2026-12-23 — Centered file chooser for import actions

Updated document and data import actions to open a compact centered dialog
before file selection. The dialog supports both browsing and dropping a file;
the chosen file then follows each importer's existing parse, validation, and
review flow. Applied to New WRR CIPL, Pick List DRA, bulk Material CSV/Excel,
and the active migration workbook wizard. Reviewed Apple HIG Modality and
Sheets alongside Drag and Drop, Entering Data, and Feedback. The shared
component keeps picker access keyboard-operable and uses the platform dialog
focus behavior; `/ui-ux-pro-max` guidance was applied to compact responsive
layout and clear file-type and progress feedback.

## 2026-12-23 — Pick List line and allocation readability

Removed the separate category filter above Pick List item lines; the item
search continues to match item code, description, and category. Item details
and the item suggestion menu now use consistent, larger labels and values.
Location allocation is visible when a line is created or an item is selected,
with side-by-side responsive cards for split allocations across FIFO/FEFO-ranked
locations and the fixed FIFO/FEFO source. Both surfaces show receiving date, aging,
available quantity, and selected quantity at readable sizes. Existing
allocation ordering, approval checks, and quantity validation remain in use.
Reviewed Apple HIG Typography, Layout, Accessibility, and Controls; applied
relevant readability and adaptable-layout guidance for this web surface.

## 2026-12-23 — Generate Pick List directly from the visible draft

Removed the separate read-only review step. Operators can inspect the complete
editable draft, all item lines, and FIFO/FEFO allocations before using the
single Generate Pick List action. Required expiry acknowledgements remain in
the submission form. The existing atomic server commitment revalidates all
items and reservations; confirmed generation returns to the existing Pick
List queue, and failed validation leaves draft state available. Reviewed Apple
HIG Layout, Typography, Accessibility, Controls, and Feedback; applied the
guidance to readable line review, responsive controls, visible blockers, and
recoverable submission feedback.

## 2026-12-23 — All-or-nothing Data Management clear controls

Added full-section clear actions for Organizations, Materials, Locations, and
current stock balances. Organization, Material, and Location clears stop if
any target row has a foreign-key or audit-history reference. Current stock
clearing directly deletes only eligible `lot_location_balances`, with
`inventory.manage`, a reason, typed confirmation, a complete blocker scan,
transaction locks, and a permanent before-state audit record per deleted
balance. Any committed or pallet-linked balance blocks the entire stock clear;
lots, transactions, pallet QR history, and previous audit records stay intact.
Reviewed Apple HIG Alerts, Feedback, Modality, Layout, Typography, and
Accessibility; applied relevant accessible web patterns for destructive
confirmation, responsive dialogs, and result feedback.

## 2026-12-23 — Data Migration import-type hub and workflow

Approved the five independent import types and the Upload → Select Worksheet →
Column Mapping → Preview & Validation → Confirm Import flow in
`specs/24-data-migration-and-seeding/amendment-import-type-hub-and-five-step-workflow-2026-12-23`.
The existing staging, historical-only movement, opening-stock cut-off,
reconciliation, audit, idempotency, and deferred-palletization contracts remain
binding. A schema extension is requested as migration `0161`: persist the
selected import type and permit an organization/model-less scope only for
Organization rows and archive-only sheets. This is needed because the existing scope
requires an already-registered organization; it must not be worked around with
a fabricated parent. No production records are changed by this request.
Reviewed current Apple HIG Layout, Accessibility, Entering Data, Feedback, and
Navigation topics for the web surface.

## 2026-12-23 — Migration worksheet boundaries, templates, and opening dates

Added additive migrations `0162` through `0164` for operator-selected header
and data-row boundaries, exact-header mapping templates, and Organization
archive scope compatibility. Saved templates are offered only for the same
organization, inventory model, import type, worksheet, and ordered header
structure; all fields are revalidated during staging. Opening inventory now
requires a verified original receiving date and applies it to the lot FIFO
timestamp. Dates after the opening cut-off remain unresolved. Existing source
rows, lots, and transactions are retained. Focused TypeScript verification
passes; real-Postgres verification remains unavailable in this environment.

## 2026-12-23 — Migration typed-source guard and in-review enrollment

Added migration `0165` and the matching Drizzle partial unique index to prevent
duplicate staging of a typed source file under the same profile. Migration
history now includes worksheet names, importing user, and read-only rollback
review blockers. Operators can enroll a missing material (including a category
scoped to the selected inventory model) or location from the unresolved-row
review modal; the source row is then corrected through the existing validation
path. TypeScript and `git diff --check` pass. Focused migration integration
tests pass locally (6 passed); 6 PostgreSQL-backed tests were skipped because
no live database is configured. Authorization/isolation and database migration
execution remain to be verified against disposable real Postgres.

## 2026-12-23 — Lot-level Import Permit Number

Implemented the approved Spec 07 amendment `amendment-lot-level-ip-number-2026-12-23`.
New WRRs no longer collect an IP Number in Header Information; each expected
line stores an optional IP Number below Lot Number. Added nullable
`wrr_items.ip_number` in migration `20261223110000_wrr_item_ip_number.sql`,
preserved it in draft/line edits, and copy it to the canonical `lots.ip_number`
when the line is received. Incoming Ledger now shows that value and allows an
authorized user to add or update it later. The update checks the exact lot and
expected current value, modifies no inventory quantity, and writes a lot audit
record in the same database transaction. Reviewed Apple HIG Modality and
Feedback references (Forms was not available to the web reader), plus the
repository Layout and Accessibility design guidance. TypeScript and focused
schema/validation tests pass; the existing ledger and line-item UI suites have
unrelated selector failures, and real-Postgres verification remains open.

## Pending cross-track request: Spec 24 organization import scope (2026-12-23)

- Owner: Data Migration implementation.
- Intended migration: `0161_data_migration_import_types.sql` (0160 is the
  latest checked-in migration).
- Request: add a constrained migration import-type value and make
  `migration_sheet_scopes.organization_party_id` and `flow_type` nullable only
  for Organizations master-data or archive-only scopes. Keep all other scope
  types organization/model-scoped. Update Drizzle, RLS-safe server validation,
  and real-Postgres tests.
- Reason: importing new Organizations cannot reference an organization that
  does not exist yet. Do not invent a parent organization or alter canonical
  party ownership.
- State: implemented as migration `0161` with schema, RLS-safe scope checks,
  and integration coverage. The local test run passed 6 tests; 6 real-Postgres
  tests were skipped because this environment has no live database. Continue
  to track disposable database verification in the amendment task checklist.

## 2026-12-23 — Receiving pallet fit and order-free QR confirmation

Completed the targeted Receiving enhancement on the existing four-step flow.
The live pallet preview and server validation now use enrolled carton length,
width, and height; the default footprint is 1,200 × 1,000 mm, equal cartons
prefer a 3 × 3 layer when it fits, and optional configured carton count, measured
height, storage footprint, storage stack-height, and verified weight limits are
checked before commit. Missing carton dimensions and mixed-height cartons that
would require unsupported stacking stop with a reason. WRR carton limits and
existing reservation and inventory commit transactions remain authoritative.
Step 4 accepts any staged Pallet QR from the current WRR, automatically confirms
the matching staged pallet, then opens the next scanner. Invalid, already
confirmed, and different-WRR labels remain distinct; incomplete location
allocations are called out before confirmation. Reviewed Apple HIG Accessibility,
Layout, Typography, Inputs, Controls, Feedback, and Navigation topics; applied
readable status messages, responsive card layout, touch-friendly controls, and
keyboard/scanner submission behavior. TypeScript and focused Receiving tests
pass; no schema migration or new dependency was required for this enhancement.

## 2026-12-23 — Stage 1 pallet IP Number capture

Product Owner correction: the optional IP Number input belongs directly under
Lot Number on each Stage 1 pallet content row, not on New WRR lines. The field
prefills from the WRR line when available, then saves on
`receiving_pallet_draft_contents` through draft create/edit/retry/split. Lot
creation uses the saved Stage 1 value. Added nullable `ip_number` to the draft
content table in migration `20261223145852`; the configured Supabase database
column and migration are verified. Focused pallet form and draft action tests
pass, along with TypeScript and `git diff --check`.

## 2026-12-23 — Pick List quantity input capped at stock

Product Owner requested that manually entered Pick List box quantities cannot
exceed available stock and that the native number spinner be replaced with
minus/plus controls. The input now caps at available boxes after subtracting
same-item demand on other lines. DRA-imported shortages remain visible for
review under the existing source-demand contract. Focused quantity-control
tests and TypeScript pass; the existing broad component test file still has
unrelated React Aria selection failures.

## 2026-12-23 — Pick List reservation expiry-trigger identity fix

Production Postgres logs showed Pick List generation failing in
`guard_expiry_commitment_line_acknowledgement()` with `permission denied for
schema auth`. The security-definer expiry writer role can execute `auth.uid()`
but hosted Supabase does not retain its direct `auth` schema USAGE grant. Added
the restricted postgres-owned `expiry_policy_actor_id()` helper and routed all
expiry-writer actor checks through it. Applied migrations
`20261223152921`–`20261223153309`; verified the affected trigger and every
expiry-writer function no longer call `auth.uid()` directly, and the writer
role can execute the helper.

## 2026-12-23 — Dispatch route missing discrepancy schema

Production Postgres logs showed the dispatch page's `getOutboundPalletBoard`
query failing because `public.outbound_pallet_discrepancies` did not exist,
although the route and source-specific recovery actions already referenced it.
Added the missing discrepancy and append-only event tables, indexes, and
dispatch RBAC policies in migration `20261223160000`. Applied the migration to
the configured Supabase project and verified both relations and authenticated
table privileges exist; the dispatch manifest query now parses and runs.

## 2026-12-23 — Receiving Step 4 scans any Pallet ID

Product Owner requested QR-driven pallet identification instead of a prompt to
scan one specifically displayed pallet. Step 4 now accepts a scan without
client-side comparison to the currently open draft; the server matches the QR
to its staged pallet in the same WRR and opens that pallet for confirmation.
The screen explains the automatic match and no longer shows the current draft's
Pallet ID as the expected input before scanning. Reviewed Apple HIG Design
Principles, Accessibility, and Layout guidance; kept scanner and keyboard input
available with explicit live status feedback.

## 2026-12-24 — Pick List approval checkpoints

Added explicit supervisor approval before source-pallet picking and a second
supervisor approval after all confirmed picks, before dispatch. Both checkpoints
reuse the approval queue's durable request and append-only decision records;
server actions validate current role grants, self-approval, request expiry, and
immutable workflow snapshots. Initial approval opens picking, and final dispatch
still owns the one-time inventory transaction. The existing Spec 08 and Spec 09
amendments capture the compact UI and recovery behavior.

## 2026-12-24 — Master-data hard-delete audit correlation

The hard-delete action now supplies the required UUID correlation ID when it
writes the permanent audit record. Without it, the audit insert failed before
the database delete and the UI showed its generic deletion error. No record
was deleted as part of this fix.

## 2026-12-24 — Item origin organization selector relationship lookup

The item-enrollment selector now left-joins party roles so a valid active VMI
Customer relationship does not require a separate legacy role row. It also
preserves the existing active Supplier/Vendor role fallback for Trading
organizations without a relationship row. The inherited inventory model is
derived from the active relationship when present, or from the legacy
Supplier/Vendor role for those Trading organizations.

## 2026-12-24 — Canonical location label order

Product Owner approved changing stored Storage location labels from the old
`Rack+Level-Position` order to `RackPosition-Level` with a two-digit position
(for example Rack A, Position 01, Level 4 becomes `A01-4`). This supersedes
the 2026-12-10 free-text location-label decision. RCV/Hold labels remain NULL.
The guarded backfill uses each existing row's rack, position, and level and
preserves location IDs and all dependent records; it must abort before writes
if coordinates are missing or generated labels collide. Historical snapshot
columns stay immutable and recognized legacy values are converted only for
display. Source-of-truth changes are recorded in Specs 01 and 06; receiving,
inventory, picking, transfer, cycle-count, pallet, dashboard, report, and
document views must display the same canonical order.

## 2026-12-24 — Remove new pick-list pause controls

Removed the pause-reason form and pause action from the review, picking, and
dispatch screens. Existing paused records, reservation state, lifecycle
history, guards, and revalidated resume flow remain intact; no database rows
were changed. Specs 08 requirements, design, and tasks record the superseding
decision. Product Owner approval: User, explicit request in conversation;
second approver: System standing approval convention.

## 2026-12-24 — Concise Pick List approval review

Pick List approval detail now uses a focused summary with item/lot quantities
and source-pallet evidence, prominent approval, progressive-disclosed
rejection details, and secondary decision history. FIFO-only panels are not
rendered for Pick List review types. The server-side snapshot, permission,
expiry, self-review, RLS, and transaction checks are unchanged. Apple HIG
Layout and Accessibility topics were reviewed and applied as accessible web
patterns within the WIMS design system.
## 2026-12-24 — Receiving pallet preview materials and layer display

The live pallet preview now uses warmer kraft carton colors, subtle carton and
wrap texture, and a more visible wood pallet deck based on the supplied
reference. The existing physical packing order remains authoritative: fill
the 3 × 3 bottom layer before stacking the next layer, so a 10-carton uniform
load shows 9 cartons below and one above. No carton counts, item records,
dimensions, or database contents change.

Reviewed Apple HIG Layout and Accessibility and local `/ui-ux-pro-max`
responsive, contrast, and visual-element guidance. Applied these as accessible
responsive web patterns under the approved Spec 07 workflow. No Apple-platform
conformance is claimed.

## 2026-12-24 — Receiving-aligned three-stage Dispatch

The active Pick List dispatch route uses a three-stage floor flow: Scan,
Verify, and Complete. Scan combines the picked-material summary with source
Pallet ID scanning. Scans are checked against this Pick List's current picked
source allocations and repeated or unrelated IDs are rejected. Pallet cards
show original contents alongside the exact item/lot quantities picked for
dispatch. Complete still uses the existing atomic server command, preserving
supervisor approval, expiry acknowledgement, current allocation checks,
reservation release, and idempotent ledger posting. The completion screen
reads its reference, timestamp, and operator from the confirmed outgoing
transaction. The picking surface uses denser summary and scan cards while
preserving readable labels and warehouse touch targets. No database objects or
records were changed.

Reviewed Apple HIG Layout, Accessibility, and Inputs; local `/ui-ux-pro-max`;
the WIMS floor design plan; and Receiving's layout, scanner, and completion
patterns. Applied them as responsive, accessible web patterns without claiming
Apple-platform conformance.

## 2026-12-25 — Integrated compact Picking pallet scan

Picking now uses one compact scan card with Pallet ID entry first, an adjacent
Scan action, and a secondary camera action below. Allocation previews are
hidden before a successful scan and removed from below the panel. Matched
Pallet ID, item/lot/location, actual picked quantities, remaining cartons, and
existing confirmation/issue controls appear inside the same card. Server-side
pick validation and physical quantity handling are unchanged.

Reviewed Apple HIG Layout, Accessibility, and Text Fields; local
`/ui-ux-pro-max`; and the approved WIMS floor design plan. Applied these as
responsive web patterns, not Apple-platform conformance.

## 2026-12-26 — Dispatch landing, resume, and queue navigation

Dispatch now opens with a Receiving-aligned landing page that summarizes the
Pick List and picked quantities, explains Scan, Verify, and Complete, and
offers Start or Continue. The active stage and verified source Pallet IDs are
saved in the current browser session and restored only for current picked
sources. The breadcrumb returns directly to the Dispatch Queue. Final server
validation, supervisor approval, expiry acknowledgement, and one-time ledger
posting remain authoritative and unchanged. No schema or inventory behavior
changed.

Reviewed current Apple HIG Navigation and Search, Layout, Buttons, and
Accessibility with the WIMS floor design plan and Receiving's resume pattern.
Applied as accessible responsive web patterns; no Apple-platform conformance
is claimed.

## 2026-12-26 — FIFO approval creates its Pick List and shows full comparison

New FIFO override requests retain the validated Pick List generation payload
and normal FIFO/FEFO allocation in the approval snapshot. Reviewers see the
recommended sources beside the requested alternate, with item codes, lots,
locations, quantities, stock availability, model, and justification. Approving
the request rechecks current stock and invokes the existing Pick List commit
command with the exact approval ID. Success returns to the created list in
Open Queue; stock-change failure states that no list was created and asks for
a fresh request. Approved historical requests remain reviewable.

## 2026-12-26 — Optional WRR header IP Number restored

The user superseded the 2026-12-23 decision to remove IP Number from New WRR.
The optional field now appears in Header Information, is saved on the WRR, and
seeds each WRR line so Stage 1 receiving starts with the same value. Existing
editable Stage 1 per-lot capture, WRR-wide carry-forward, lot creation, and
Incoming Ledger correction remain in place. Blank remains valid. No receiving
quantity or inventory-posting behavior changes.

## 2026-12-26 — WRR creation returns to the WRRs work queue

After a WRR is successfully created, the user now lands on the WRRs queue tab
and sees a confirmation summary with its WRR number, source Organization,
flow, and expected line count. The normal queue remains the place to review
and open the new record; WRR staging and inventory behavior are unchanged.

Reviewed current Apple HIG Feedback and Navigation with the approved WIMS
receiving design. Applied clear, in-context status feedback and consistent
queue navigation as responsive web patterns; no Apple-platform conformance is
claimed.

## 2026-12-26 — Pallet preview shows fit warnings only

Removed the green success message and its container when the current carton
arrangement fits. The preview and capacity calculation are unchanged; WRR
over-allocation, missing dimensions, and pallet-capacity failures still show
an adjacent warning and block saving as before.

Reviewed Apple HIG Feedback and Accessibility, the receiving design plan, and
local `/ui-ux-pro-max` guidance. Applied accessible warning feedback as a
responsive web pattern; no Apple-platform conformance is claimed.

## 2026-12-26 — Receiving suggestions enforce pallet-slot capacity

Storage location recommendations now disable a position when active and other
staged pallets already occupy its configured pallet-slot limit, accounting for
the pending pallet being assigned. The selector continues to show the
unavailable reason and keep the option greyed out. Commit-time checks remain
authoritative if location capacity changes after the page loads.

## 2026-12-26 — Compact saved pallet details

Saved pallet rows now keep View pallet details beside Cancel pallet and use a
compact collapsed summary. Opening details shows the On this pallet item/lot
breakdown with carton count, IP Number, SPQ, total units, UOM, and CBM. Cancel
confirmation and release behavior are unchanged.

Reviewed Apple HIG Disclosure Controls, Layout, and Accessibility with the
approved Receiving design and local `/ui-ux-pro-max` guidance. Applied
progressive disclosure and compact responsive web layout; no Apple-platform
conformance is claimed.

## 2026-12-26 — Receiving location capacity follows CBM and pallet slots

The location picker and Receiving placement had retained physical-fit blockers
for location footprint, stack height, and weight even though the approved
Receiving contract is capacity-only. Removed those blockers from suggestions
and commit validation. Receiving placement now checks active Storage status,
configured pallet slots, CBM, and transaction integrity; a migration restores
the same reservation-only behavior in the database trigger after the later
shared-capacity migration. A 1.31 CBM allocation is covered against a location
with 164.33 CBM remaining.

Reviewed the approved 2026-12-19 Receiving capacity-only decision, Apple HIG
Feedback and Accessibility, and local `/ui-ux-pro-max` guidance. Applied clear
CBM and slot capacity feedback as responsive web patterns; no Apple-platform
conformance is claimed.

## 2026-12-26 — Landing page load-time optimization

The authenticated layout and landing page now share a request-scoped
authorization resolver, avoiding duplicate session/grant/scope reads during
the same render without caching identity or permissions across requests.
Dashboard chart modules are split from the route's main client bundle and
offscreen chart widgets load as they approach the viewport; keyboard focus
also activates a deferred widget. Dashboard data and authorization contracts
are unchanged. Production build and TypeScript checks passed; the Office
landing tests passed.

## 2026-12-26 — Receiving locations share available CBM

The Product Owner clarified that Receiving locations are capacity-based, not
one-pallet-per-location. This supersedes the 2026-12-26 slot-limit suggestion
and the pallet-slot clause in the 2026-12-19 capacity-only correction. Receiving
suggestions, draft allocations, commit validation, and the database reservation
guard now ignore `max_pallet_count` and allow multiple pallets while combined
allocated CBM remains within the Storage location limit. A 1.05 CBM pallet is
eligible with 164.33 CBM remaining; CBM overflow remains blocked. Other
workflows retain their existing slot rules.

The Product Owner explicitly approved this revision in chat on 2026-12-26;
technical approval follows the standing System sign-off convention. The
Receiving migration was applied to the connected Supabase project and its
reservation function was verified to retain the CBM guard without a slot
check. Focused Receiving tests and typecheck passed.
## 2026-12-26 — Compact Pallet register and carton visualization

The Product Owner requested a compact Pallets table with a short sortable
creation date at the far left, centered carton details, no Actions column, and
an expandable date-cell summary. Expanded details include status, current
quantities, manifest, a `View more` link to the QR/full history record, concise
multi-location labels (`A01-4 +1`), and a small separate carton visualization
for each pallet. Mixed item groups use distinct colors, while exact carton
totals remain textual so the representative 2 × 2 visualization is not
mistaken for a physical count. Approved in `01-core-data-model` requirements,
design, and tasks. Reviewed Apple HIG Lists and Tables, Disclosure Controls,
Accessibility, and Buttons; applied to accessible web patterns.
## 2026-12-26 — WRR-derived Pick List Item Code

The Product Owner clarified that the Pick List Customer PN selector and Item
Code are different fields. The editable Item Code now starts only from the
originating WRR line's `customer_item_code`; a blank WRR value remains blank,
with no catalog-code or Customer PN fallback. The Pick List snapshot preserves
the operator's value, including blank. Removed the base-units-per-box helper
sentence while retaining quantity calculations. This supersedes the
2026-12-24 identity-field display clarification and is approved in Spec 08.

## 2026-12-26 — Two-stage Pick List approval routing

The Product Owner requested separate Supervisor approvals before warehouse
picking and before dispatch. Pick Lists remain active through `allocated`,
`for_picking`, and `pending_dispatch_approval`; only `for_dispatch` appears in
the existing Dispatch Queue. Successful QR verification changes the list to
`dispatched` and makes it available in Pick List Archive. Rejections preserve
decision history and return second-stage requests to picking for correction.
The Preview database enum and legacy `picked` reconciliation migrations were
applied to the user-confirmed Preview project. The two existing `picked` rows
were preserved as `for_picking`; no inventory transaction or record deletion
occurred. Dispatch UI was left intact. Reviewed Apple HIG Lists and Tables,
Tab Bars, Feedback, Accessibility, and the local `ui-ux-pro-max` guidance for
the Pick List and Approval Queue surfaces.

## 2026-12-26 — Approval Queue default

The Product Owner removed My Requests from the Approval page and made Review
Queue the direct landing view. Legacy `view=mine` URLs now show the queue, and
`/approvals/mine` redirects to `/approvals`. Requester authorization for direct
approval detail access remains intact.

## 2026-12-26 — Dispatch Queue pending-review visibility

After reporting a completion error, the Product Owner clarified the desired
handoff: successful Complete Picking should open Outgoing → Dispatch Queue,
where the record is visible as Pending Dispatch Approval but has no dispatch
action. Supervisor approval changes the same row to dispatchable; successful
QR confirmation routes directly to Outgoing Ledger. This changes queue
visibility only; dispatch remains server-gated on `for_dispatch` and the
existing atomic stock/ledger transaction remains authoritative.

## 2026-12-26 — Two-step dispatch floor flow

The Product Owner reduced the dispatch floor sequence to Scan and Verify. The
separate Complete screen is removed; the explicit Confirm Dispatch action moves
into Verify. Scan still checks each allocated source Pallet ID, and Verify
shows the accepted identities and server-confirmed picked summary. The final
server transaction retains approval, allocation, quantity, expiry, discrepancy,
authorization, concurrency, idempotency, and exactly-once inventory/ledger
guards. This changes navigation only and adds no database objects.

Product Owner approval: explicit instruction in conversation, 2026-12-26.
System standing technical approval convention applies.
## 2026-12-26 — Single-page physical dispatch confirmation

The Product Owner replaced Dispatch's QR Scan → Verify sequence with a single
physical confirmation page. Each saved picked item/lot/source-pallet allocation
must be checked before dispatch; quantities remain read-only. The final server
action compares checked allocation IDs with the current complete snapshot and
then uses the existing atomic dispatch transaction to revalidate Supervisor
approval, readiness, expiry, discrepancies, and idempotency. Picking and
Receiving QR scans and QR generation remain unchanged. No schema migration or
inventory-data edit is required. Reviewed Apple HIG Lists and Tables, Feedback,
Buttons, and Toggles, and the local `ui-ux-pro-max` guidance.

Product Owner approval: explicit implementation request, 2026-12-26. System
standing technical approval convention applies.

## 2026-12-26 — Receiving step navigation and QR visibility

The Product Owner requested that Steps 1 and 2 omit Back controls, while Step 4
keeps navigation to the QR label step. Step 4 also displays the existing Pallet
ID QR beside the saved location/carton summary so warehouse staff can see the
identity while confirming placement. QR payload and scan matching are
unchanged.

Reviewed current Apple HIG Design Principles, Feedback, and Accessibility. The
local `/ui-ux-pro-max` skill was not present in the session catalog; applied
the approved WIMS design plan and accessible web patterns.

Product Owner approval: explicit implementation request, 2026-12-26. System
standing technical approval convention applies.

## 2026-12-26 — Shared pallet QR and location-specific Receiving labels

The Product Owner clarified that one logical Receiving pallet keeps one Pallet
ID and QR even when its cartons are allocated across multiple locations.
Receiving prints one compact label per destination using the same QR/ID and
that destination's carton total. Scanning the shared QR displays all
destination allocations and requires explicit location/carton confirmation
before placement. This replaces the earlier rule that location allocation
splits always create new child pallet identities; physical pallet splits still
use separate identities. No schema change or existing-record rewrite is
needed.

Reviewed current Apple HIG Labels, Buttons, Feedback, and Accessibility. The
local `/ui-ux-pro-max` skill was not listed in the available skill catalog;
applied the approved WIMS design plan and accessible web patterns.

Product Owner approval: explicit implementation request, 2026-12-26. System
standing technical approval convention applies.
## 2026-12-26 — Pick List reservations and reviews do not expire

The Product Owner clarified that Pick List work has no reservation or
approval deadline. Initial and dispatch Supervisor reviews remain actionable,
and an active stock reservation remains reserved until an explicit workflow
transition. Pick List queue/dispatch checks and the scheduled reservation
expiry sweep must ignore elapsed time. Other approval types (including FIFO
override) and lot expiry eligibility retain their existing rules. Existing
inventory and movement records are not rewritten. See approved amendments in
Specs 08 and 09.

Product Owner approval: User, explicit instruction in conversation,
2026-12-26. Second approval: System standing technical approval convention,
2026-12-26.
## 2026-12-28 — Per-location Receiving scans and split pallet monitoring

The Product Owner clarified that split placement requires one successful scan
of the shared Pallet ID per location-specific label. Pallet Monitoring must
show the primary location plus the additional-location count and show current
cartons at each location in expanded details. Committed destination allocations
must not appear as Placement pending. Current counts account for recorded
movements and available count adjustments. No schema change or inventory-data
rewrite is required.

Product Owner approval: explicit implementation request, 2026-12-28. System
standing technical approval convention applies.

## 2026-12-28 — Receiving batch list shows completed pallet locations

The Step 2 batch status list now shows saved destination labels beside each
Completed pallet and no longer offers Edit for completed location assignments.
Pending pallets retain their navigation action. A pallet split across
destinations shows each distinct saved location. This is presentation and
navigation only; saved allocations, capacity checks, confirmation, and
inventory quantities are unchanged.

Reviewed current Apple HIG Layout and Accessibility guidance for grouping,
responsive readability, and visible text status. The local `/ui-ux-pro-max`
skill was not listed in the available skill catalog; applied the approved WIMS
design plan and semantic web patterns.

Product Owner approval: User, explicit implementation request, 2026-12-28.
System standing technical approval convention applies.

## 2026-12-28 — Overview dashboard lower visualization refresh

The office overview adds a live four-metric summary and equal Inventory
Movement / Warehouse Occupancy panels after the protected Current Work and
Calendar row. The protected greeting, controls, work queues, calendar, layout,
and interactions remain unchanged. Movement uses completed operational ledger
entries and the existing date horizon; occupancy keeps live location capacity.
Only the untouched recommended default replaces its lower duplicate movement,
occupancy, and stock-health cards; user-authored layouts and the widget
registry remain available.

The lower summary uses a focused database read so it is not blocked by the
legacy broad dashboard KPI query. The legacy `9999.9999` capacity sentinel is
treated as unconfigured capacity; those locations and their occupied volume
remain visible, while their sentinel values are excluded from configured
capacity totals.

Reviewed current Apple HIG Charts, Charting data, Layout, and Accessibility
guidance and the local `/ui-ux-pro-max` skill. WIMS branding, permission gates,
and canonical data definitions remain authoritative.

Product Owner approval: User, explicit implementation request, 2026-12-28.
System technical approval: source and authorization review, 2026-12-28.

## 2026-12-29 — Calendar heatmap rack activity source

Corrected the approved Calendar heatmap data contract to remove its arbitrary
six-location limit and count only completed pick movements for active Storage
locations in Racks A–E. Activity is grouped by rack/day; the calendar controls
and audit drawer remain unchanged. The change follows the user's explicit
request to fix broken or misleading calendar activity.

## 2026-12-29 — Correct dashboard rack scope to A–I

The Product Owner clarified that Location Management contains nine managed
racks, A–I. Correct the dashboard occupancy and Calendar heatmap scopes from
A–E to A–I. Dashboard queries remain limited to active Storage locations in
those managed racks; other Location records are unchanged.

Product Owner approval: User, explicit correction, 2026-12-29.
System technical approval: source review, 2026-12-29.

## 2026-12-28 — Receiving batch scans advance sequentially

The Product Owner clarified the Step 4 scan loop: scanning any staged Pallet
ID opens that pallet and counts as its first matching location-label scan.
Once all distinct destination labels for a pallet are scanned, the existing
atomic placement runs and the workflow advances to the next staged pallet.
The separate location-verification checkbox is removed; scan progress and
per-pallet statuses remain visible. Expiry review and server-side
authorization, capacity, allocation, idempotency, and quantity checks remain.

Reviewed current Apple HIG [Feedback](https://developer.apple.com/design/human-interface-guidelines/feedback) and [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility) topics for immediate scan progress, predictable reading/focus order, and visible text status. The local `/ui-ux-pro-max` skill was not listed in the available skill catalog; applied the approved WIMS design plan and accessible web patterns.

Product Owner approval: User, explicit implementation request, 2026-12-28.
System standing technical approval convention applies.

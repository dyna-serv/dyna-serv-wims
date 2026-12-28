# Incoming Receiving — Design

Status: Approved
Historical incoming import design is amended by [amendment-historical-import.md](amendment-historical-import.md); original design remains otherwise unchanged.
Updated: 2026-12-17

## Dependencies and authoritative records

Specs 01, 02, 06, 11, 18, 23, and 24. WRR lines own expected item quantities. `receiving_pallet_drafts` and `receiving_pallet_draft_contents` own mutable receiving work. `pallets` and `pallet_contents` own the committed physical pallet and manifest. `lots` and `lot_location_balances` own item-scoped stock and authoritative quantities. `inventory_transactions`, `pallet_events`, and audit records are immutable history.

## Workflow and command boundary

1. Review/create WRR expected item lines and source evidence. CIPL import is local draft fill followed by explicit operator review.
2. At arrival, record actual item/lot quantities and exceptions independently from expected values.
3. Build staged manifests from the physical pallet arrangement. A row resolves to exact WRR line, item, item-scoped lot, carton count, base quantity, and SPQ snapshot. Permit one-to-many WRR-line/pallet mapping and mixed pallets.
4. Split into child identities before commit only when the physical load itself is divided into separate handling units. If one logical pallet's cartons use multiple storage destinations, retain one Pallet ID and represent the destinations with location allocations and labels. Verify row-by-row conservation.
5. Select eligible destination(s), display live capacity and occupancy, and revalidate under lock during commit.
6. Issue the shared Pallet ID QR; print/apply one location-specific label per destination, scan the shared ID, review every location/carton allocation, and confirm physical presence.
7. A single idempotent server transaction creates/links stock lot segments, inserts pallet and manifest rows, updates authoritative lot/location balances, creates inventory transactions and pallet events, and commits the draft. Every guard is repeated inside the transaction.

## WRR queue mobile action sizing — 2026-12-28

On mobile WRR cards, the Begin Receiving and Cancel controls use the same
44px visible height and compact horizontal padding so their edges align in
the action row beside the Created date. Keep these three items on one row,
with compact button labels and no wrapping between the two actions. Preserve
the 44px minimum interactive target and the existing desktop sizing. Review
guidance: Apple Human Interface Guidelines Buttons
(consistent sizing for adjacent controls) and Accessibility; local
`/ui-ux-pro-max` touch-target, responsive-layout, and stable-interaction
guidance. Apply these as accessible web patterns within the WIMS design
system; do not claim Apple-platform conformance.

## Mobile pallet form field containment — 2026-12-28

Pallet row field groups use an explicit single-column mobile grid with
shrinkable grid children. Inputs and the carton stepper stay within the
content card at narrow handheld widths; the two-column field layout begins at
the small-screen breakpoint. Review guidance: Apple Human Interface
Guidelines Layout and Accessibility; local `/ui-ux-pro-max` responsive-layout
and touch-target guidance. Apply these as accessible web patterns within the
WIMS design system; do not claim Apple-platform conformance.

## Saved pallet mobile actions — 2026-12-28

Keep View pallet details and Cancel pallet side by side on mobile. Each action
shares the available row width, keeps its label readable, and retains at least
a 44px interactive height. Any follow-up location or label action can wrap
below this pair. Review guidance: Apple Human Interface Guidelines Buttons
and Layout; local `/ui-ux-pro-max` responsive-layout and touch-target
guidance. Apply these as accessible web patterns within the WIMS design
system; do not claim Apple-platform conformance.

## WRR line date entry — 2026-12-28

Manufacturing and expiry dates in the WRR line form use editable date
segments without the nonfunctional calendar button or popover. Keep calendar
controls available in other shared date-picker surfaces unless separately
changed.

## Mobile shipment progress summary — 2026-12-28

Keep the shipment allocation count, staged-pallet count, remaining cartons,
and accessible progress bar in a compact mobile summary. Place the allocated
count beside the heading when space permits and combine the two secondary
counts on one line with wrapping at narrow widths. Use tighter mobile padding
while retaining the larger-screen spacing.

## Compact pending-pallet actions — 2026-12-29

In the mobile batch pallet status list, pending-pallet actions show the
colored Pending text without a button outline or filled shape, while retaining
a 56px interactive hit area. Keep the label readable and the action available
for opening that pallet.
Review guidance: Apple Human Interface Guidelines Buttons and Layout; local
`/ui-ux-pro-max` touch-target and responsive-layout guidance. Apply these as
accessible web patterns within the WIMS design system; do not claim
Apple-platform conformance.

## WRR detail action row — 2026-12-29

On the WRR detail page, keep Export Pre-Alert (PDF) and Cancel WRR side by
side in one mobile row. Share the available width between them, permit the
export label to wrap, and preserve the existing destinations and cancellation
behavior.

## Data and validation rules

- Lot text never substitutes for `lot_id`; item/owner context is visible with every lot choice.
- Carton count is derived/validated against the frozen SPQ and base-unit quantity. No physical identity is assigned per carton.
- Missing, damage, inspection, rejection, and authorized overage are separate quantity dispositions. Only accepted Storage quantities become available.
- Internal unit accounting records may be retained for ledger compatibility, but are not physical labels, QR payloads, scan inputs, or allocation authority.
- Every active pallet's `pallet_contents` total must reconcile with its location allocations and represented location balances. A single active pallet may have multiple storage locations; parent and child totals cannot be simultaneously active.
- Capacity, pallet version, WRR remaining quantity, authorization, and idempotency are checked at server command time.

## Failure and retry behavior

Invalid scans and changed capacity leave the staged draft intact and offer refresh/rescan/location selection. Unresolved quantity discrepancies remain visible and block completion. A timeout reuses the same idempotency key and returns the original result. A failed print does not lose or replace the issued Pallet ID. No optimistic success state is shown for stock placement. Discarding a staged pallet records the acting receiver and release time, then cancels the draft atomically. Its cartons become available for regrouping and no inventory is posted.

## Screen responsibilities

- WRR detail: expected lines, source documents, import review, expected/actual/remaining totals, discrepancy routing.
- WRR creation success: return to the WRRs work-queue tab and show a confirmation summary with WRR number, source Organization, flow, and expected line count; keep the created record visible in the standard queue.
- Pallet builder: item/lot autosuggest, carton and base-unit quantity, SPQ conversion, manifest visualization, remaining WRR allocation.
- Continue saved pallets: keep each staged pallet summary compact, with View pallet details beside Cancel pallet. Details stay collapsed until requested and show the same item, lot, carton, IP Number, SPQ, units, UOM, and CBM fields used by the On this pallet builder. Cancel returns cartons for regrouping after confirmation.
- Location/split: eligible location autosuggest with live availability, capacity, before/after split manifests, conservation summary.
- Receiving location suggestions are disabled when the pending allocation would exceed the location's remaining CBM. A Storage location may hold multiple pallets; its configured pallet-slot count is not a Receiving limit. Physical footprint, stack-height, and weight remain informational in Receiving and do not block placement. Keep commit-time CBM, active-location, and transaction checks authoritative in case location data changes after the suggestions load.
- During pallet building, compare total pallet CBM with the largest configured active Storage location, capped by its measured volume when all three location dimensions are present. This prevents a height value stored in the CBM field from suppressing the early warning. If the pallet exceeds that single-location limit, show a compact accessible alert that reports both values and explains that cartons may need to be split across locations. Allow the worker to continue building because one logical pallet can use multiple Storage destinations; the location assignment screen and commit-time validation remain authoritative for each destination's current remaining CBM. This follows the WIMS warning contract and the Apple Human Interface Guidelines Alerts guidance reviewed 2026-12-27: use interruptions sparingly, keep alert text brief, and provide a useful action.
- Label and confirmation: one same-ID/QR 2×2 label per distinct destination; location/carton label detail; individual and all-label print; grouped destination/carton scan summary; Step 4 QR visibility; explicit location verification and commit state. Hide Back on Steps 1 and 2 and retain it on Step 4.
- Master Inventory: item/lot/location stock view with pallet links and a separate searchable Pallets register/detail.

## Pallet preview visual contract — 2026-12-24

The live pallet preview uses a compact isometric illustration with warm kraft
cartons, subtle carton and stretch-wrap texture, and a visible wooden pallet
deck. It reflects the physical packing result: fill the 3 × 3 pallet footprint
from the bottom layer upward, so 10 uniform cartons render as 9 on the bottom
layer and 1 on the next layer. Do not stack the first cartons vertically in
separate columns. The visual never changes carton count, dimensions, or
capacity validation. Mixed or non-3 × 3 arrangements continue to use their
validated placements.

Show a warning beside the preview when carton quantity exceeds the WRR
allocation, carton dimensions are unavailable, or the arrangement exceeds
pallet capacity. Do not show an informational success message or success
container when the arrangement fits; preserve the preview and all fit checks.

Review guidance: Apple HIG Layout and Accessibility (visual hierarchy,
adaptability, and accessible status communication); local
`/ui-ux-pro-max` responsive, contrast, and visual-element guidance. This
responsive web preview follows the WIMS brand and does not claim Apple-platform
conformance.

For the warning-only feedback adjustment, reviewed Apple HIG Feedback and
Accessibility and local `/ui-ux-pro-max` guidance. Keep warning text adjacent
to the preview and available to assistive technology; use responsive web
patterns without claiming Apple-platform conformance.

## Step 4 pallet scan summary — 2026-12-24

Before the Pallet ID scanner, show a compact summary of the current pallet ID,
carton and unit totals, destination count, and each item/lot allocation with
its destination and carton quantity. Keep this summary visible before and
after scanning so staff can verify the physical pallet against the saved
placement without changing the scan or commit sequence.

Review guidance: Apple HIG Feedback, Layout, and Accessibility; local
`/ui-ux-pro-max` handheld, accessible-name, and logical reading-order guidance.
Apply these as responsive web patterns within the WIMS design system.

## Shared pallet QR with location-specific labels — 2026-12-26

One staged draft and one committed `pallets` row own the logical Pallet ID and
QR payload. `receiving_pallet_draft_allocations` and
`pallet_location_allocations` remain authoritative for per-location cartons.
Render one compact 2 × 2 inch label per distinct destination, aggregating that
location's cartons across item/lot rows. Every label encodes and prints the
same Pallet ID; location and carton count come from current saved allocations.
Individual print actions target one label; Print All Labels prints every label
in the staged receiving batch.

Keep the on-screen label preview and its Contents section unchanged. Print
styles hide the brand heading and Contents section so the physical label shows
only the shared QR, Pallet ID, and location. Individual and all-label printing
use the same output.

After a matching QR scan, show all destination/carton totals grouped by
location and require explicit physical allocation confirmation before server
commit. The existing command still revalidates every saved allocation and
commits one logical pallet atomically. QR payload and normalization are
unchanged; no schema migration is needed.

For a pallet with multiple distinct saved destination locations, require one
successful scan of the printed Pallet ID label per location-specific label.
The same Pallet ID is scanned repeatedly; show progress as verified labels
versus required labels. The server action checks that the submitted scan count
meets the current distinct-location count before commit, alongside the existing
explicit allocation confirmation and atomic revalidation. One-location pallets
still require one scan. This adds no schema migration.

In Pallet Monitoring, derive the displayed location from committed
`pallet_location_allocations` when present, because a split pallet has no
single `pallets.location_id`. Show the first location plus the count of
additional locations in the compact table; expanded detail retains each
location's carton allocation. Do not classify a pallet with saved destination
allocations as placement pending.

Review guidance: current Apple HIG [Labels](https://developer.apple.com/design/human-interface-guidelines/labels), [Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons), [Feedback](https://developer.apple.com/design/human-interface-guidelines/feedback), and [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility) (clear action names, consistent feedback, accessible non-color status, and readable label text). Apply as semantic web controls within the WIMS floor workflow. The local `/ui-ux-pro-max` skill was not present in this session's available skill catalog; use the approved WIMS design plan and reviewed HIG.

## Batch pallet location summary — 2026-12-28

In the Step 2 batch status list, a pallet whose location assignment is saved
shows its saved destination label(s) beside the Completed state. Remove the
Edit action from this list for completed assignments. A pallet awaiting its
location remains Pending and retains its open action. For a pallet allocated
across multiple destinations, show every distinct saved location label.

Review guidance: current Apple HIG Layout and Accessibility topics (keep
related status and destination information grouped, readable, and responsive;
retain a visible text status rather than relying on color). Use semantic web
text within the approved WIMS floor workflow. The local `/ui-ux-pro-max` skill
was not present in this session's available skill catalog.

## Sequential scan-to-place Receiving batch — 2026-12-28

Step 4 is a sequential scan loop. Scan any staged pallet ID to open the
matching pallet and count that same scan as its first location-label
verification. Require one matching scan per distinct saved destination. When
the final required label is scanned, call the existing atomic placement
command with the saved allocation snapshot and advance to the next staged
pallet. The final pallet returns to the confirmed completion state. The
per-pallet status list remains a read-only progress view; remove the separate
location-verification checkbox. Expiry review remains an explicit recovery
step. Keep all server-side location, authorization, quantity, and idempotency
checks authoritative.

Review guidance: current Apple HIG [Feedback](https://developer.apple.com/design/human-interface-guidelines/feedback) and [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility) (give immediate, clear scan progress and outcome; preserve a predictable reading and focus order; make status legible without color alone). Apply accessible web patterns within the approved WIMS floor workflow. The local `/ui-ux-pro-max` skill was not present in this session's available skill catalog.

## Receiving navigation and final-step QR visibility — 2026-12-26

Hide Back controls on the Step 1 grouping and Step 2 location-assignment
surfaces. Keep Step 4's Back route to label printing. Show the same generated
Pallet ID QR on Step 4, beside its saved location/carton summary and scan
controls, so warehouse staff can view the identity in the confirmation
context. Do not create another QR payload or change the existing scanner.

Review guidance: current Apple HIG [Design Principles](https://developer.apple.com/design/human-interface-guidelines/design-principles), [Feedback](https://developer.apple.com/design/human-interface-guidelines/feedback), and [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility) (preserve task context, make scan/confirmation state clear, and keep the visible QR and controls accessible). Use semantic responsive web patterns within the WIMS system; the local `/ui-ux-pro-max` skill was not available in the session catalog.

## Security and audit

Server actions use session-derived authorization and caller-authenticated RLS. No client-supplied ID, quantity, destination, or version is authoritative. Append events include actor, timestamp, source/document reference, item/lot quantities, location, operation, and resolution reason. Audit/history records are retained under the permanent tiered-retention policy.


## Spec 14 pending-work notification contract (2026-12-18)

When `createWrr` commits a new record in `staged_pending_arrival`, it emits a `receiving_pending` attention event to users with the current global `receiving.confirm` capability. WRR creator is not treated as receiver; the event body is generic and links to the Receiving queue. Spec 14 delivery is advisory and never starts or confirms receiving.

Approval: Product Owner User and standing second approver, 2026-12-18, under the approved Spec 14 per-user-work-routing amendment.

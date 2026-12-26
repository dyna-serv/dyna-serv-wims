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
4. Split before commit when contents need separate destinations. Each child is a real physical handling unit with unique server-issued Pallet ID and parent lineage. Verify row-by-row conservation.
5. Select eligible destination(s), display live capacity and occupancy, and revalidate under lock during commit.
6. Issue the ID-only pallet label; staff print/apply, scan Pallet ID and destination, review the live manifest, and confirm physical presence.
7. A single idempotent server transaction creates/links stock lot segments, inserts pallet and manifest rows, updates authoritative lot/location balances, creates inventory transactions and pallet events, and commits the draft. Every guard is repeated inside the transaction.

## Data and validation rules

- Lot text never substitutes for `lot_id`; item/owner context is visible with every lot choice.
- Carton count is derived/validated against the frozen SPQ and base-unit quantity. No physical identity is assigned per carton.
- Missing, damage, inspection, rejection, and authorized overage are separate quantity dispositions. Only accepted Storage quantities become available.
- Internal unit accounting records may be retained for ledger compatibility, but are not physical labels, QR payloads, scan inputs, or allocation authority.
- Every active pallet has one location. `pallet_contents` totals must reconcile with represented location balances; parent and child totals cannot be simultaneously active.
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
- Label and confirmation: 2×2 ID-only Pallet QR; print state; source/destination scan; manifest attestation; explicit commit state.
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

## Security and audit

Server actions use session-derived authorization and caller-authenticated RLS. No client-supplied ID, quantity, destination, or version is authoritative. Append events include actor, timestamp, source/document reference, item/lot quantities, location, operation, and resolution reason. Audit/history records are retained under the permanent tiered-retention policy.


## Spec 14 pending-work notification contract (2026-12-18)

When `createWrr` commits a new record in `staged_pending_arrival`, it emits a `receiving_pending` attention event to users with the current global `receiving.confirm` capability. WRR creator is not treated as receiver; the event body is generic and links to the Receiving queue. Spec 14 delivery is advisory and never starts or confirms receiving.

Approval: Product Owner User and standing second approver, 2026-12-18, under the approved Spec 14 per-user-work-routing amendment.

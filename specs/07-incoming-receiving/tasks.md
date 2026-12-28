# Incoming Receiving — Tasks

Status: Approved
Historical incoming import tasks are amended by [amendment-historical-import.md](amendment-historical-import.md); original task status/sign-offs remain unchanged.
Updated: 2026-12-17

## Sequential scan-to-place Receiving batch — 2026-12-28 (Approved)

- [x] Count the scan that identifies a different staged pallet as that pallet's first location-label scan; do not require a duplicate scan after routing.
- [x] Auto-commit through the existing atomic placement command when all required destination-label scans for a pallet are complete, then advance to the next staged pallet.
- [x] Remove the separate location-verification checkbox while preserving expiry review and all server-side commit checks.
- [x] Product/Operations Lead approval — User, explicit implementation request, 2026-12-28.
- [x] Technical approval — System standing approval convention, 2026-12-28.

## Batch pallet location summary — 2026-12-28 (Approved)

- [x] Show the saved destination label or labels beside Completed pallets in the Step 2 batch list.
- [x] Remove the Edit action for completed location assignments; keep Pending pallet navigation available.
- [x] Product/Operations Lead approval — User, explicit implementation request, 2026-12-28.
- [x] Technical approval — System standing approval convention, 2026-12-28.

## Print-only pallet label contents removal — 2026-12-28 (Approved)

- [x] Preserve the on-screen label preview and Step 3 workflow.
- [x] Hide the brand heading and item/lot/carton Contents only in print output.
- [x] Keep the QR, Pallet ID, and location on both individual and print-all labels.
- [x] Product/Operations Lead approval — User, explicit instruction, 2026-12-28.
- [x] Technical approval — System standing approval convention, 2026-12-28.

## Per-location label scans and split pallet monitoring — 2026-12-28 (Approved)

- [x] Require one matching shared Pallet ID scan per distinct saved destination, with visible progress and a server-side count check before the existing atomic placement.
- [x] Show current split destinations in Pallet Monitoring as the first location plus additional-location count, and list live cartons per location in expanded details.
- [x] Avoid Placement pending when committed destination allocations exist; account for recorded movements and count adjustments when showing current cartons.
- [x] Preserve one logical pallet/QR and all inventory data; add no schema migration.
- [x] Product/Operations Lead approval — User, explicit implementation request, 2026-12-28.
- [x] Technical approval — System standing approval convention, 2026-12-28.

## Shared pallet QR with location-specific labels — 2026-12-26 (Approved)

- [x] Keep one Pallet ID/QR for one logical pallet while printing one label per assigned location, with identical QR/ID and location-specific carton totals.
- [x] Add per-location print and Print All Labels actions; derive label details from saved allocations so edits refresh label details.
- [x] On QR match, display grouped locations/carton totals and require explicit physical allocation confirmation before the existing atomic commit.
- [x] Preserve QR format, receiving inventory records, allocation relations, and commit/idempotency guards; add no schema migration.
- [x] Product/Operations Lead approval — User, explicit implementation request, 2026-12-26.
- [x] Technical approval — System standing approval convention, 2026-12-26.

## Receiving step navigation and QR visibility — 2026-12-26 (Approved)

- [x] Remove Back controls on Steps 1 and 2; retain Step 4 Back navigation to label printing.
- [x] Show the existing Pallet ID QR on Step 4 without changing its payload or scanner matching.
- [x] Product/Operations Lead approval — User, explicit implementation request, 2026-12-26.
- [x] Technical approval — System standing approval convention, 2026-12-26.

## Pallet preview material and layer presentation — 2026-12-24 (Approved)

- [x] Use kraft carton color and subtle wrap/carton texture with a clearly
      visible wood pallet deck.
- [x] Confirm uniform 10-carton packing fills the 3 × 3 bottom layer before
      placing one carton on the second layer; preserve verified placements for
      all other packing cases.
- [x] Product/Operations Lead approval — User, explicit direction in chat,
      2026-12-24.
- [x] Technical approval — System standing approval convention, 2026-12-24.

## Pallet preview fit feedback — 2026-12-26 (Approved)

- [x] Remove the success message and green container when cartons fit; retain fit validation and warnings for WRR over-allocation, missing dimensions, or pallet capacity failures.
- [x] Product/Operations Lead approval — User, explicit direction in chat, 2026-12-26.
- [x] Technical approval — System standing approval convention, 2026-12-26.

## Receiving location fit suggestions — 2026-12-26 (Approved)

- [x] Disable Storage location suggestions that have no configured pallet slot available for the pending pallet; retain commit-time capacity validation.
- [x] Product/Operations Lead approval — User, explicit direction in chat, 2026-12-26.
- [x] Technical approval — System standing approval convention, 2026-12-26.

## Compact saved pallet details — 2026-12-26 (Approved)

- [x] Place View pallet details beside Cancel pallet, keep each saved-pallet summary compact, and expand to the builder's item/lot/carton/IP/SPQ/units/UOM/CBM details.
- [x] Product/Operations Lead approval — User, explicit direction in chat, 2026-12-26.
- [x] Technical approval — System standing approval convention, 2026-12-26.

## Receiving CBM-only location capacity — 2026-12-26 (Approved)

- [x] Align location suggestions, Receiving commit checks, and the database trigger with the approved CBM and pallet-slot contract; physical fit checks do not block Receiving placement.
- [x] Product/Operations Lead approval — User, explicit direction in chat, 2026-12-19 capacity-only correction reaffirmed by 2026-12-26 report.
- [x] Technical approval — System standing approval convention, 2026-12-26.

## Receiving location sharing by CBM — 2026-12-26 (Approved)

This supersedes the 2026-12-26 pallet-slot suggestion amendment and the
pallet-slot clause in the 2026-12-19 capacity-only correction. The Product
Owner clarified that Receiving must maximize usable volume: a location with
164.33 CBM available can accept a 1.05 CBM pallet even when its legacy
`max_pallet_count` is 1. The physical fit, weight, and stack-height blockers
remain out of Receiving.

- [x] Use remaining CBM, active Storage status, and transaction integrity for Receiving location suggestions, draft allocation saves, commit checks, and database reservations; do not block on pallet-slot count.
- [x] Preserve CBM reservations for active pallets and other staged allocations, without double-counting the current draft.
- [x] Add regression coverage for a 1.05 CBM pallet with 164.33 CBM available and for real CBM overflow.
- [x] Product/Operations Lead approval — User, explicit direction in chat, 2026-12-26.
- [x] Technical approval — System standing approval convention, 2026-12-26.

## Receiving pallet-build storage-capacity warning — 2026-12-27 (Approved)

- [x] While building a pallet, show a compact warning when its CBM exceeds the largest configured active Storage location's CBM capacity, capped by measured location volume when available.
- [x] Explain that the pallet may need its cartons split across Storage locations; allow building to continue while preserving destination-specific CBM blocking and commit validation.
- [x] Preserve server-side CBM validation and inventory quantities.
- [x] Product/Operations Lead approval — User, explicit implementation request, 2026-12-27.
- [x] Technical approval — System standing approval convention, 2026-12-27.

## Sign-off

- Product/Operations Lead: User, 2026-12-17.
- Technical Lead: User / System standing approval convention, 2026-12-17.

## Delivery tasks

### WRR and actual receiving

- [x] On successful WRR creation, return to the WRRs queue tab and identify the new WRR with a shipment summary.
- [ ] Preserve WRR expected quantity by item code and CIPL source evidence; validate import mapping, UOM, SPQ, and lot context.
- [ ] Review current receiving implementation against the approved actual-versus-expected and exception contract; keep working receiving changes intact.
- [ ] Build/edit mixed pallet manifests from exact WRR line, item, lot, carton count, and base quantity.
- [ ] Show remaining-by-WRR-line and reconcile accepted, inspection, damaged, missing, rejected, and overage quantities.
- [ ] Implement unknown/ambiguous item/lot holds and authorized discrepancy resolution.

### Location, pallet identity, and atomic placement

- [ ] Search eligible locations with active/type/occupancy/capacity and refresh support.
- [ ] Split physically separate loads to child pallet identities, preserve parent lineage, and enforce row-level quantity conservation; represent location-only splits with shared-ID location allocations per the approved amendment above.
- [ ] Issue unique server-side Pallet IDs; print location-specific 2×2 labels under the same logical identity and audit same-ID reprints.
- [ ] Scan Pallet ID and assigned location, show live manifest, and require explicit physical confirmation.
- [ ] Commit pallet, manifest, lot/location balances, inventory transactions, events, and draft state atomically/idempotently.
- [x] Record an authorized staged-pallet release before cancellation so discarded cartons return to WRR availability without posting stock.
- [x] Show item, lot, carton, unit, and IP details from every staged pallet in the receiving builder.
- [x] Add a confirmed Cancel pallet action on each staged pallet card so operators can rebuild it from returned WRR cartons.
- [ ] Ensure wrong/duplicate/stale scans, changed capacity, concurrency conflicts, and timeouts create no duplicate or partial inventory result.

### Inventory and ledger integration

- [ ] Add pallet links to item → lot → location Stock View and searchable Pallets register/detail.
- [ ] Keep pallet manifests and lot/location balances reconciled for split, movement, pick, dispatch, inspection, and cycle-count commands.
- [ ] Ensure actor, time, source reference, before/after quantity, location, and resolution reason appear in immutable history.

### Verification

- [ ] Verify RLS and atomic placement against real PostgreSQL before hosted deployment.
- [ ] Review camera/manual scan, printer failure/reprint, location stale state, mixed manifest, and all quantity discrepancy paths.
- [ ] Record independent UI, accessibility, RBAC, and receiving-to-inventory reconciliation review.
- [ ] Apply and verify the staged-pallet release migration against disposable real PostgreSQL.

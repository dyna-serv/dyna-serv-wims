# Incoming Receiving — Tasks

Status: Approved
Historical incoming import tasks are amended by [amendment-historical-import.md](amendment-historical-import.md); original task status/sign-offs remain unchanged.
Updated: 2026-12-17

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
- [ ] Split multi-destination contents to child pallets, preserve parent lineage, and enforce row-level quantity conservation.
- [ ] Issue unique server-side Pallet IDs; print 2×2 ID-only labels and audit same-ID reprints.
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

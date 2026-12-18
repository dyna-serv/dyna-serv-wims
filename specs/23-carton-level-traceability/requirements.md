# Pallet and Lot Traceability — Requirements

Status: Approved
Updated: 2026-12-17 — Product Owner pallet-only amendment

## Approved amendment — shared Storage position capacity (2026-12-18)

The 2026-12-10 one-pallet-per-position amendment is superseded for Storage
positions. A position may contain multiple active pallets within its configured
maximum pallet count, effective volume, weight, physical dimensions, and
stacking limits. Pallet-to-position allocation rows remain authoritative for
multi-location and shared-position traceability; each Pallet ID is counted
once per distinct location. Existing positions default to one pallet. See the
approved [shared pallet capacity amendment](../00-steering/storage-position-shared-pallet-capacity-amendment-2026-12-18.md).

## Purpose

This specification defines physical handling-unit identity and traceability for
warehouse stock. A Pallet ID is the physical identity. Each Pallet ID resolves
to its current manifest, item/lot quantities, storage locations, parent
relationship where applicable, and append-only movement history. Aggregate
inventory and lot-location balances remain the quantity authority.

## Requirements

1. The system SHALL issue one unique, never-reused Pallet ID for every physical
   pallet it creates or tracks, including inbound, turnover, split-child, and
   outbound pallets.
2. The QR payload SHALL contain only the Pallet ID. Item, Customer Part Number,
   Item Code, lot, location, quantities, and ownership SHALL be resolved by the
   authorized server query, never trusted from QR payload data.
3. A pallet manifest SHALL contain zero or more item-scoped lot rows with
   carton and base-unit quantities. Each row SHALL preserve item, lot, source,
   location, and SPQ snapshots needed to audit movements.
4. Receiving SHALL print/apply and scan the Pallet ID before assigning item/lot
   quantities to one or more locations from the searchable live-availability
   list. Locations do not have QR labels.
5. Picking SHALL follow the server-created FIFO/FEFO plan and record observed
   quantities against the listed item, lot, source Pallet ID, and location.
   Picking does not require a scan. The location checklist may be completed in
   any order.
6. Dispatch SHALL scan each outbound Pallet ID and attest item/lot quantities
   and condition against that pallet's frozen manifest. An unrecognized or
   wrong-list Pallet ID SHALL block verification.
7. A physical split or combination SHALL conserve item/lot quantities, retain
   source and parent Pallet IDs, record actor/time/reason, and write immutable
   pallet events in the same transaction as the stock movement.
8. A source pallet stored across multiple locations SHALL expose one location
   allocation row per item/lot/location. Picking and dispatch SHALL reconcile
   those rows without collapsing distinct lots or locations.
9. Every physical count discrepancy SHALL remain visible and block dispatch
   until an authorized recount or disposition is recorded with actor, time,
   and reason. A recount SHALL append evidence; it SHALL NOT overwrite history.
10. Pallet history SHALL be searchable from Master Inventory and expose the
    Pallet ID, current manifest, item/lot/location allocations, parent/source
    links, status, and event timeline under existing permissions.
11. Pick lists SHALL keep Customer Part Number and internal Item Code beside
    each other, with item description beneath. DRA demand is expressed by
    Customer Part Number; the server resolves FIFO/FEFO lots and locations.
12. Mobile controls and status feedback SHALL meet the approved floor-priority
    accessibility guidance, including keyboard access, visible focus, labels,
    screen-reader announcements, and actionable inline errors.

## Audit invariants

- For each item and lot, pallet manifest quantities, location allocations,
  reservations, and inventory transactions SHALL conserve base-unit quantity.
- Each outbound manifest SHALL be linked to one outbound Pallet ID and SHALL
  freeze before physical count verification.
- Final dispatch SHALL verify all manifest counts and source allocations, then
  consume stock, release reservations, write pick transactions, transition the
  pick list, and record the receipt exactly once in one transaction.
- Paused pick lists SHALL retain reservations. Resume SHALL revalidate stock,
  source pallets, locations, eligibility, and unresolved exceptions.

## Sign-off

- Technical Lead: User / System, 2026-08-28.
- Product/Operations Lead: User / System, 2026-08-28.
- Product Owner pallet-only amendment: User, 2026-12-17.
- Second sign-off: System standing approval convention, 2026-12-17.

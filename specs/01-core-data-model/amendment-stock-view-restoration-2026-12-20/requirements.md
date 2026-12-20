# Master Inventory Stock View and Pallet Monitoring Restoration

Status: Approved for implementation

## Product Owner direction

User request, 2026-12-20. This proposal supersedes only the 2026-12-19 consolidated Stock View clarification in `../amendment-master-inventory-pallet-monitoring-2026-12-18.md`.

Second approval: System, using the existing second sign-off for the separate-tab Master Inventory implementation plan (2026-12-18), reinstated by the user's 2026-12-20 request.

## Requirements

1. Restore Stock View to the compact item → lot → carton monitoring presentation. Remove pallet grouping added under lot cards. Preserve existing FIFO, balances, locations, reservations, filters, and calculations.
2. Add a separate Pallet Monitoring tab beside Stock View.
3. Pallet Monitoring uses a compact searchable, expandable table. Rows show the original Pallet ID, cartons on hand, locations, availability, and reservations where applicable.
4. Expanded rows show mixed item/lot contents, carton quantities, split location allocations, and recorded movement history. Pallet detail must retain the original Pallet ID and QR identity.
5. Both tabs read the existing receiving and inventory records. `lot_location_balances` stays authoritative; pallet traceability must not duplicate or alter stock quantities.
6. Preserve legacy inventory without pallet provenance through the existing lot/carton monitoring path. Do not invent pallet IDs or history.
7. Keep the change within Master Inventory. Use the existing navy/light-gray system, compact spacing, responsive table behavior, and existing permissions.

## Acceptance

- Existing Stock View controls and stock values remain functional with no nested pallet listing.
- Pallet Monitoring can search and expand pallets, including mixed item/lot and split-location pallets, and shows existing reservations/movements.
- Reconciliation confirms both tabs report the same underlying quantity once, including legacy stock.
- Receiving, Picking, Dispatch, and stock movements appear consistently without changes to their business logic.

# Receiving Pallet Shared Location Allocation

Status: Approved

## Product Owner direction

User request, 2026-12-20. This supersedes the single-destination rule in the approved pallet workflow amendment only for initial Receiving placement.

## Requirements

1. A receiving pallet has one shared location selection for all item/lot contents by default. Item/lot rows must not require repeated location choices.
2. Staff may optionally split a pallet across additional Storage locations. The split is recorded per item/lot carton quantity, and each location receives the explicitly assigned cartons.
3. The original Pallet ID and QR remain the identity for every carton, including cartons assigned to different locations. Splitting location does not create another physical pallet identity.
4. Validate every selected location and its aggregate CBM, physical-fit, weight, and approval constraints against the total carton allocation in the authoritative transaction. Carton volume and verified physical fit replace pallet-count limits for Receiving placement. Never bypass capacity checks.
5. Keep the existing carton quantity, inventory, reservation, transaction, and pallet provenance records authoritative. Do not duplicate stock or count a pallet more than once.
6. Preserve per-item/lot carton allocations and ensure all cartons are assigned exactly once before continuing.
7. Keep the default UI to one shared location picker. Show split-location carton inputs only after staff chooses to split.
8. Occupancy at each Storage location SHALL be calculated from cartons physically assigned there: sum of remaining carton count multiplied by each carton’s frozen CBM. A single carton allocated from a pallet to another location SHALL consume only that carton’s CBM there; it SHALL NOT mark either location as full by itself.
9. Show remaining CBM and the carton quantity that can be allocated at each location. Recalculate both as split quantities change. Existing committed stock, other staged allocations, and the current draft’s other allocation rows SHALL be included exactly once.
10. CBM is a volume limit, not proof of physical fit. Respect configured footprint, height, weight, and stacking limits. For a pallet split across locations, validate the actual physical group and measurements at each destination rather than charging the full original pallet footprint and height to every location. Missing measurements SHALL remain unverified, not be treated as an empty location or a valid fit.
11. An existing pallet at a location does not by itself block another Receiving allocation. The destination remains available while carton volume and verified physical fit permit it.

## Acceptance

- A mixed-item/mixed-lot pallet can be assigned to one location using one shared selection.
- Optional split assignments allocate carton counts by item/lot and destination; per-line totals reconcile exactly to the manifest.
- A single Pallet ID remains associated with all resulting location allocations and carton identities.
- Server-side receiving validations reject stale, inactive, over-capacity, over-count, or unapproved assignments without posting partial stock.
- Assigning 1 of 15 equal-size cartons to location B consumes one carton’s CBM at B and 14 cartons’ CBM at location A. Neither location is marked full unless its own physical limits are reached.
- The Receiving selector and the authoritative commit agree on available space after a split, including concurrent placements and later picks that reduce physical occupancy.

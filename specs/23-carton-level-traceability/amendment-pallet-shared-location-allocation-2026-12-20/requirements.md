# Receiving Pallet Shared Location Allocation

Status: Draft — second approval required

## Product Owner direction

User request, 2026-12-20. This supersedes the single-destination rule in the approved pallet workflow amendment only for initial Receiving placement.

## Requirements

1. A receiving pallet has one shared location selection for all item/lot contents by default. Item/lot rows must not require repeated location choices.
2. Staff may optionally split a pallet across additional Storage locations. The split is recorded per item/lot carton quantity, and each location receives the explicitly assigned cartons.
3. The original Pallet ID and QR remain the identity for every carton, including cartons assigned to different locations. Splitting location does not create another physical pallet identity.
4. Validate every selected location and its aggregate CBM, configured pallet-count, physical-fit, weight, and approval constraints against the total pallet allocation in the authoritative transaction. Never bypass capacity checks.
5. Keep the existing carton quantity, inventory, reservation, transaction, and pallet provenance records authoritative. Do not duplicate stock or count a pallet more than once.
6. Preserve per-item/lot carton allocations and ensure all cartons are assigned exactly once before continuing.
7. Keep the default UI to one shared location picker. Show split-location carton inputs only after staff chooses to split.

## Acceptance

- A mixed-item/mixed-lot pallet can be assigned to one location using one shared selection.
- Optional split assignments allocate carton counts by item/lot and destination; per-line totals reconcile exactly to the manifest.
- A single Pallet ID remains associated with all resulting location allocations and carton identities.
- Server-side receiving validations reject stale, inactive, over-capacity, over-count, or unapproved assignments without posting partial stock.

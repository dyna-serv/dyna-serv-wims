# Receiving Pallet Loop Amendment

Status: Approved; consolidated 2026-12-17.

The current WRR/receiving requirements, design, and tasks are the single active contract. Expected quantities remain item-line based; actual quantities are recorded on mixed item/lot pallet manifests. One Pallet ID and one current destination identify each physical pallet. Destination splits create child pallets with conserved quantities and parent lineage. Placement commits atomically after Pallet ID/location verification. Historical scan-per-carton and loose-label language is superseded by this pallet-only workflow.

# Design — Shared Location Selection for a Receiving Pallet

Status: Approved

## Dependencies and data authority

Depends on approved `01-core-data-model`, `07-incoming-receiving`, and `23-carton-level-traceability` contracts. Existing receiving drafts, draft allocations, pallet manifests, pallet location allocations, `inventory_units`, `lot_location_balances`, inventory transactions, fit approvals, and pallet events remain in use. No parallel inventory ledger is introduced.

## Placement interaction

- Present one pallet-level default Storage location selector.
- Apply that selected location to every item/lot carton row in the pallet manifest.
- Offer an explicit split-location action. When enabled, present additional destinations and carton counts per item/lot. Keep a single-destination choice visible as the default.
- Show a concise allocation summary by location and a per-item/lot assigned carton total. Require exact assignment of every carton.
- Compute each destination’s projected occupancy from its existing physical carton allocations plus the draft’s cartons assigned there. Show remaining CBM after the proposed split and distinguish volume from physical-fit limits.
- Keep the original Pallet ID visible as a single physical identity throughout allocation and confirmation.

## Validation and persistence

Translate the pallet-level selection into the existing per-manifest-row location allocation payload; preserve the current commit transaction and data model. Revalidate aggregate destination capacity and existing approval/fit rules server-side while locking the affected draft and locations. Sum carton volume and count across all item/lot rows for each destination. Persist no changes until the entire pallet placement validates. Preserve same-pallet reuse semantics and do not count location-split cartons as separate pallets.

Use allocation-local carton CBM for both the selector and commit-time occupancy check. Exclude the same committed draft when staging is included. Derive physical dimensions and weight for the carton group actually assigned to each destination; the full source pallet’s measurements cannot be charged independently to every split location. Where exact physical fit cannot be established from saved measurements, surface the existing unverified-fit path and require its authorized review. Do not infer fit solely from unused CBM. The 2026-12-24 Product Owner clarification replaces pallet-count rejection with carton volume and physical fit for Receiving placement.

## Review guidance

Use repository UI design plan and existing floor-friendly patterns. Relevant HIG topics: Forms, Lists and Tables, Accessibility, and Layout. Apply as responsive web controls with keyboard access, clear allocation feedback, and visible focus; no Apple-platform conformance is claimed.

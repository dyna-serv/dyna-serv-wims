# Superseded: Receiving unverified physical-fit approval

This proposal was superseded by the Product Owner's 2026-12-19 Receiving Step 2 correction. Receiving no longer requires physical-fit checks or supervisor approval. The historical decisions below are retained for traceability only and are not the current workflow contract.

Status: Approved

## Requirements

- A Storage position with sufficient remaining CBM and pallet slots remains selectable when dimensions or weight limits are missing. Its state is **Physical fit not verified**.
- The selected original Pallet ID, draft allocations, item/lot rows, and carton quantities remain staged while approval is pending or rejected. No inventory is posted before approval.
- A supervisor with an explicit placement-approval capability may approve or reject after checking the physical pallet and position. Record actor, time, reason, pallet, and every location; prohibit self-approval.
- Approval does not waive CBM, pallet count, known dimension/weight limits, expiry, identity, conservation, or concurrent-capacity checks. The final commit revalidates under location locks. Any changed allocation or physical limit invalidates the prior approval.
- Verified fit proceeds without approval. Missing physical data is never invented. Existing location records and historical inventory are unchanged by rollout.
- Master Data exposes per-position dimensions, maximum weight, maximum pallet count, and CBM, with rack defaults for new positions.

## Design decisions to approve

- Register `receiving_physical_fit` as a new approval workflow type in Spec 09 with Receiving as the owning mutation. Snapshot the pallet draft, location IDs, allocation quantities, and capacity/configuration version or fingerprint.
- Preserve one pending request per exact snapshot. A decision is append-only and has a supervisor reason. Rejecting returns the staged pallet to Step 2 for review; approving enables Step 4 but never posts inventory by itself.
- Stage allocations after CBM and pallet-count validation; report missing dimensions/weight as a pending approval state. At final commit, validate the decision and all limits in the same transaction, then post once using the existing idempotency key.
- The picker shows **Used X / Y CBM** and **Z CBM available**. The bar fills from used/maximum. Per-carton CBM is frozen from the WRR/item master snapshot; `carton_count × unit_cbm` determines capacity. Piece quantity is `carton_count × SPQ` and is not a CBM multiplier.

## Required implementation and verification

1. Amend Specs 07 and 09 requirements, design, and tasks; reconcile reviewer capability, RLS, and notification contracts with Specs 02, 04, 05, and 08.
2. Add approval persistence/adapter and transactional Receiving validation, including invalidation on changed placement or configuration.
3. Add mobile Pending Approval, Approved, and Rejected states in the existing Receiving and supervisor approval surfaces.
4. Test per-carton CBM, empty/partly used/full positions, shared pallet count, split allocations, pending preservation, self-approval denial, rejection, stale approval, concurrent receiving, and exactly-once posting against PostgreSQL.

Product Owner direction: user message on 2026-12-19 selecting supervisor approval with legacy-location fallback.
Second specification sign-off: User confirmed both approvals, 2026-12-19.

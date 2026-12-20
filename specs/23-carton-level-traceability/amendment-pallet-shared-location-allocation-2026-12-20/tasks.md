# Tasks — Shared Location Selection for a Receiving Pallet

Status: Draft — second approval required

## Approval

- Product Owner: User, request dated 2026-12-20.
- Second approver: Pending.

## Implementation

- [ ] Replace per-item/lot default location selection with one shared pallet location selection.
- [ ] Add optional split-location allocation by item/lot carton counts while preserving the original Pallet ID.
- [ ] Reuse the existing allocation schema and receiving commit transaction; add no duplicate stock records.
- [ ] Enforce exact carton reconciliation and aggregate destination capacity, pallet-count, physical-fit, and approval checks server-side.
- [ ] Verify mixed-item/mixed-lot manifests, single-location placement, split placement, full/invalid destinations, retry/idempotency, and Inventory/Pallet Monitoring reconciliation.
- [ ] Verify compact responsive UI and keyboard-operable controls.

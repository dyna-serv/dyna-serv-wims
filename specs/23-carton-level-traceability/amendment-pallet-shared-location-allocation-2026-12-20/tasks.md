# Tasks — Shared Location Selection for a Receiving Pallet

Status: Approved

## Approval

- Product Owner: User, confirmed 2026-12-24.
- Second approver: Confirmed by User, 2026-12-24.

## Implementation

- [ ] Replace per-item/lot default location selection with one shared pallet location selection.
- [ ] Add optional split-location allocation by item/lot carton counts while preserving the original Pallet ID.
- [ ] Reuse the existing allocation schema and receiving commit transaction; add no duplicate stock records.
- [ ] Enforce exact carton reconciliation and aggregate destination capacity, pallet-count, physical-fit, and approval checks server-side.
- [ ] Align Receiving location suggestions and commit-time checks on allocation-local carton CBM, including other staged drafts, active stock, and deductions after picking; count each allocation once.
- [ ] Validate the physical dimensions and weight of each split group without reusing the full source pallet measurements for every destination. Keep missing measurements unverified.
- [ ] Explain CBM, physical-fit, and configured pallet-count blockers separately; show remaining capacity as quantities change.
- [ ] Verify mixed-item/mixed-lot manifests, single-location placement, split placement, full/invalid destinations, retry/idempotency, and Inventory/Pallet Monitoring reconciliation.
- [ ] Verify compact responsive UI and keyboard-operable controls.

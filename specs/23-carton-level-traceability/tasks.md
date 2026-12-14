# Carton-Level Traceability — Tasks

Status: Approved
Updated: 2026-08-28

## Sign-off

- Technical Lead: User / System, 2026-08-28
- Product/Operations Lead: User / System, 2026-08-28

## Implementation tasks

- [x] Add the stable Carton ID and immutable status-history tables with RLS,
      uniqueness, non-negative quantity, and source-transaction constraints.
- [x] Backfill existing physical-unit rows without changing inventory totals.
- [ ] Add receiving carton registration, scan validation, duplicate handling,
      expected/actual variance, and receiving-exception commands.
- [ ] Add atomic Stage 1 reservation of exactly one existing carton row per
      committed box, bound to the pick-list item and exact item/lot/location.
- [ ] Add a `reserved` carton lifecycle state and verified release/expiry
      behavior; preserve `selected` for an accepted physical carton scan.
- [ ] Keep To Pick review/approval non-scanning. In Dispatch require each
      assigned carton QR exactly once; remove shared item/lot QR batch-count
      behavior and never infer unscanned carton identities.
- [ ] At final dispatch transition only the exact assigned and scanned carton
      rows, write immutable carton history, and preserve the aggregate inventory
      transaction boundary.
- [ ] Add shared QR/Code 128 label rendering and carton traceability views.
- [ ] Add unit, integration, and Playwright scanner simulations covering normal,
      short, late, over, wrong-item, duplicate, damaged, unexpected, picking,
      and quantity-variance cases.

## Approved amendment — exact outbound carton assignment and scan evidence (2026-11-04)

- [x] Product Owner approval: Lauren, 2026-11-04 (explicit approval to proceed and selection of verifiable per-carton scans in Dispatch).
- [x] Second approval: System standing approval convention, 2026-11-04.

## Approved 2026-12-13 amendment — Mixed Pallet Contents and Pallet-Level Receipt Commit

See [Mixed Pallet Contents and Pallet-Level Receipt Commit](amendment-mixed-pallet-contents.md). The 2026-12-13 collective approval authorizes this replacement contract. Check implementation tasks only after RED → GREEN → VERIFY evidence is recorded.

- [ ] Design and migrate a pallet-content relation supporting multiple item/lot rows per pallet and the same WRR item/lot across multiple pallets; retain item-scoped `lot_id` identity.
- [ ] Implement pallet-level atomic, idempotent placement, expected/received reconciliation, explicit discrepancy resolution, ID-only QR issuance, and mixed-content label data.
- [ ] Enforce one destination per pallet; require audited split/breakout and quantity conservation before different destinations.
- [ ] Verify RLS, constraints, rollback, duplicate scans, retries, and mixed-content cases against real PostgreSQL; add focused action/UI/scanner tests.

**Sign-offs:** Product Owner — User, 2026-12-13 (“we approve”); second approval — collectively conveyed by User, 2026-12-13.

## Reconciled tasks — pallet-first model (2026-12-10)

Reconciled 2026-12-10 from approved amendments. Approval recorded in `00-steering/revision-log.md` (2026-12-10 approval entries). Open questions inside each amendment remain open.

Each item is blocked until its phase is started under `00-steering/implementation-plan-receiving-and-carton-traceability.md`. Checkboxes stay unchecked until RED → GREEN → VERIFY evidence exists.

- [ ] Phase 1: `pallets` table, RLS, parent link, external reference (`amendment-pallet-label-format.md`).
- [ ] Phase 1: one active pallet per position constraint, with real-Postgres verification (`amendment-one-pallet-per-position.md`).
- [ ] Phase 1: carton identity derived from pallet and position; `reserved` state and breakout history (`23` amendment, `08` R3).
- [ ] Phase 3: position-then-pallet putaway; reject occupied positions; child pallets into empty positions.
- [ ] Phase 4: pallet ID generation at commit; reprint with watermark and audit log; print-at-event rule.
- [ ] Phase 4: loose-carton labels before moves; whole-pallet hold prints nothing.
- [ ] Phase 5: breakout event with carton label; two-scan loose move.
- [ ] Phase 6: inspection case per lot group; sampling and holds (see `11` reconciliation).
- [ ] Phase 9: backfill existing units without changing inventory totals.

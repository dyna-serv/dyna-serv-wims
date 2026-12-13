# Dynamic Warehouse Locations — Tasks

Status: Draft — implementation blocked pending approval of requirements, design, and tasks with both required sign-offs.

- [x] Read full Product Owner request and inspect current map, location query, canonical IDs, and affected module boundaries.
- [x] Run read-only census: 807 location rows; 472 static map cells; 440 matched; 367 unmatched; 32 unmatched with positive stock balances. Record live zone values that differ from existing spec assumptions.
- [ ] Reconcile `01`/`06` zone and capacity semantics and `25` read-only map contract with this package. Confirm current physical geometry and whether 367 unmatched rows should become map areas, remain unmapped, or be manually classified. No automated deletion or reassignment.
- [ ] Approve the requirements, design, and tasks package together. Product Owner sign-off: pending. Second sign-off: pending.
- [ ] RED: real-Postgres tests for additive schema/backfill with stable location IDs and exact inventory/reference parity.
- [ ] GREEN: versioned layout/rack/level/position/merge schema, RLS, audit and safe backfill. VERIFY on disposable Postgres and production copy.
- [ ] RED/GREEN/VERIFY: shared effective capacity/eligibility service, occupied and over-capacity rules, and all transaction-time checks.
- [ ] RED/GREEN/VERIFY: database-backed monitoring map and synchronized Table View, including unmatched/archived locations.
- [ ] RED/GREEN/VERIFY: authorized layout and rack editor, selective merge/split, physical vs visual dimensions, undo/redo drafts, conflict review, and accessible selection.
- [ ] Verify every location consumer: dashboard, receiving, inventory, classification, transfers, pick lists, outgoing, exports, reports, and details panel.
- [ ] Run RLS, race/occupancy, migration rollback, keyboard, mobile, regression, and performance tests. Obtain explicit approval before any production data migration.

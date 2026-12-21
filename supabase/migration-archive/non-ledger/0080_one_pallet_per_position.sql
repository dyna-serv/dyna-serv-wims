-- specs/23-carton-level-traceability/amendment-one-pallet-per-position.md (R-PP-1, R-PP-5, R-PP-6)
-- specs/01-core-data-model/design.md "Reconciled schema changes (2026-12-10)" item 4.
--
-- At most one ACTIVE pallet per STORAGE position, enforced by the database.
-- Receiving (rcv) and hold locations are staging areas and may hold many
-- pallets. location_zone is maintained by the pallets_placement_guard trigger
-- (0079) because an index predicate cannot read the locations table.
-- Released and consumed pallets are history and may share a position; pallets
-- with no position yet (location_id NULL) never conflict. Moves, splits and
-- reactivation attempts are all covered because the index is checked on every
-- write.

CREATE UNIQUE INDEX IF NOT EXISTS pallets_one_active_per_location_unique
  ON public.pallets (location_id)
  WHERE status = 'active' AND location_zone = 'storage';

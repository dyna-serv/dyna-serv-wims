# Tasks amendment — hard delete and location stock clearing

Status: Approved

## Approval

- Product Owner: User, explicit request for hard-delete controls and location
  stock clearing, 2026-12-23.
- Technical/design approver: System, after review of restrictive deletion eligibility and reconciliation-only stock clearing, 2026-12-23.

## Implementation

- [x] Add dependency-aware server deletion commands for Organizations,
  Materials, and Locations, using the existing manage capabilities.
- [x] Revalidate references under transaction and preserve all dependent
  history. Prohibit cascades and report stable blocker categories.
- [x] Grant authenticated DELETE only through RLS policies gated by each
  existing master-data manage capability (`parties`, `items`, and `locations`).
- [x] Add confirmation UI and list/detail actions for eligible records.
- [x] Add a Location “Clear Location Stock” entry point to the existing
  stock-count/reconciliation workflow. Do not write balance or transaction
  changes from the entry point.
- [x] Add focused unit tests for authorization, blocker handling, audit, and
  transaction commit behavior.
- [ ] Add authorization, conflict, concurrency, rollback, and history
  preservation integration tests against real PostgreSQL.
- [ ] Verify 375px/430px layouts, keyboard and screen-reader operation, focus,
  touch targets, confirmation and blocked states, and canonical message copy.

Implementation note (2026-12-23): TypeScript and the focused unit suite passed.
Real-PostgreSQL concurrency/rollback coverage and hands-on viewport and
screen-reader review remain open.

Implementation correction (2026-12-27): `20261227130000_master_data_hard_delete_policies.sql`
adds the missing DELETE grants and manage-capability RLS policies required by
the guarded server action. Without these policies, PostgreSQL rejected the
delete before its dependency checks could complete.

## Sign-off

- Product Owner: User, 2026-12-23.
- Technical/design approver: System, 2026-12-23.

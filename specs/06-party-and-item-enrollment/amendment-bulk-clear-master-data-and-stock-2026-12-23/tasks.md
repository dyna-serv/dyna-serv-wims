# Tasks amendment — bulk clear Data Management records and current stock

Status: Approved

## Implementation

- [x] Add one all-or-nothing server command per master section, with full-table
  scope, capability checks, reference blockers, and permanent audit snapshots.
- [x] Add a current-stock clear command gated by `inventory.manage`; refuse
  linked, committed, counted, or pallet-tracked balances and preserve all
  transaction and pallet history.
- [x] Add section-level responsive confirmation dialogs on Organizations,
  Material, and Locations tabs with required reason and typed confirmation.
- [x] Show blocked-record and blocker details; confirm success only when
  the whole transaction commits.
- [ ] Add focused tests for authorization, all-or-nothing rollback, blockers,
  audit snapshots, and transaction/pallet/history preservation.
- [x] Run TypeScript and inspect integration on all three Data Management tabs
  at source level. Responsive viewport and keyboard review remains open.
- [x] Record Apple HIG Alerts, Feedback, Modality, Layout, Typography, and
  Accessibility review in the revision log.

## Sign-off

Product Owner: User, 2026-12-23.
Technical/design approver: System, 2026-12-23.

Verification note (2026-12-23): TypeScript and `git diff --check` passed.
Focused tests and hands-on viewport/keyboard review were not run in this pass.

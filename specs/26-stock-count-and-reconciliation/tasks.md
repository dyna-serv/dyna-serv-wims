# Stock Count & Reconciliation — Tasks

Status: Approved
Updated: 2026-10-27

Implementation note (2026-12-03): the live repository contains the cycle-count
schema/migration, server actions, queries, and Master Inventory tab. Sections B
and C below are recorded as implemented in the working tree. Verification in
section D remains open: no cycle-count-specific test files were found in the
repository scan, so implementation presence is not being treated as test or
UAT completion.

## A. Correction and contracts

- [x] Replace the incorrect inbound Stock Intake definition with physical Stock Count & Reconciliation.
- [x] Keep Receiving as the inbound WRR/CIPL workflow.
- [x] Keep Data Migration as the opening/legacy-stock workflow.
- [x] Define snapshot, count, variance, recount, approval, and atomic posting rules.
- [x] Record role and edge-case resolutions.

## B. Data, RBAC, and server

- [x] Add cycle-count staging/event tables and RLS policies.
- [x] Add the approved cycle-count capability catalog and default role grants.
- [x] Implement create, count, submit, recount, approve, reject, and post commands.
- [x] Revalidate balance versions, committed quantity, location status, and idempotency during post.
- [x] Write immutable reconciliation transactions and audit events.

## C. UI

- [x] Add Stock Count tab to Master Inventory.
- [x] Build mobile count entry/scanning and desktop review surfaces.
- [x] Display immutable system snapshot, counted quantity, variance, and exception state.
- [x] Add supervisor review and post confirmation; no direct system-quantity editing.

## D. Verification

### Approved amendment — shared Storage position capacity (2026-12-18)

- [ ] Count every Pallet ID and item/lot allocation at a shared location without collapsing pallet identity or duplicating quantity.
- [ ] Verify counts, recounts, and variance posting for positions with multiple active pallets.
- [x] Product Owner approval — User, explicit direction in chat, 2026-12-18.
- [x] Second approval — System standing convention, 2026-12-18.

- [ ] Add unit tests for variance and edge-case rules.
- [ ] Add real-Postgres RLS/concurrency/idempotency tests.
- [ ] Add browser tests for mobile counting and desktop approval.
- [ ] Verify Stock View, FIFO/FEFO, Pick Lists, reports, and history after posting.

## Sign-off

- Technical Lead: User / System, 2026-10-27
- Product/Operations Lead: User / System, 2026-10-27

## Approved task amendment — pallet-specific stock count (2026-12-21)

- [ ] Add exact Pallet ID, pallet content, location, and matching balance/version
  references to every count line; prevent item/lot/location-only evidence from
  posting as a pallet-aware count.
- [ ] Snapshot and lock pallet content, pallet-location allocation, balance,
  and reservation state; atomically post exact-content and aggregate balance
  adjustments with immutable inventory transaction, count event, and audit.
- [ ] Add RLS and real-PostgreSQL tests for exact provenance, stale source,
  concurrency, rollback, idempotency, quantity conservation, and committed
  reservations. Verify unidentified stock remains blocked.
- [ ] Review 375px/430px floor count entry for keyboard/scanner fallback,
  accessible labels, feedback states, and readable touch targets; keep raw
  internal carton IDs hidden.

Approval: Product Owner User; second approver System standing approval
convention, 2026-12-21.

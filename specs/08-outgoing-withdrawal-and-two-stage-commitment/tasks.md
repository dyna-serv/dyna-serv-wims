# Outgoing Withdrawal & Two-Stage Commitment — Tasks

Status: Approved
Updated: 2026-12-17 — pallet-only, DRA/FIFO, route, and CRUD/pause decisions

## Approved operating contract

- [x] Customer Part Number is the primary visible demand identity; Item Code
      appears beside it and description beneath.
- [x] DRA supplies requested carton totals by Customer Part Number. The server
      resolves item/SPQ, FIFO/FEFO lot order, then locations/source Pallet IDs.
- [x] Picking records quantities manually and does not scan. The location route
      is advisory and its checklist accepts any completion order.
- [x] Dispatch scans each outbound Pallet ID and compares item/lot counts with
      that pallet's frozen manifest.
- [x] Pause preserves reservations and stores actor, time, reason, phase, and
      progress; resume revalidates availability.
- [x] Preserve customer price/document, expiry, commitment, and RBAC contracts.

## Implemented in the current worktree

### Approved amendment — shared Storage position capacity (2026-12-18)

- [ ] Show all source Pallet IDs at a shared position and retain distinct pick allocation rows.
- [ ] Verify FIFO/FEFO reservation, pick, pause/resume, and dispatch reconciliation for shared positions.
- [x] Product Owner approval — User, explicit direction in chat, 2026-12-18.
- [x] Second approval — System standing convention, 2026-12-18.

- [x] Persist source pallet, lot, and location quantity allocations for each
      committed pick-list row.
- [x] Record actual source-pick carton counts and condition with actor/time.
- [x] Add the mobile FIFO/FEFO pick checklist and advisory mapped-location
      route, with a fallback list for locations absent from the map.
- [x] Create frozen outbound pallet manifests and audit count/recount events.
- [x] Support splitting one picked source allocation across multiple outbound
      pallets; require exact source quantity conservation before commit.
- [x] Add per-pallet 2 × 2 inch ID-only label, scan, and manifest count form.
- [x] Gate atomic dispatch on verified manifests, exact source allocation,
      current commitment/balance, and expiry acknowledgement.
- [x] Add pause/resume for picking and pre-commit dispatch.
- [x] Remove retired per-carton label/scan runtime components and stale tests.

## Remaining implementation and verification

- [ ] Preserve partial picked quantity and source remainder, then create a
      supervisor approval request for the missing quantity and exact alternate
      FIFO/FEFO lot/location/source Pallet ID.
- [ ] Keep pending/rejected alternate requests open and block outbound pallet
      creation and dispatch until approved replacement quantities are picked.
- [ ] Complete state-aware pick-list CRUD: editable drafts, atomic revisions of
      allocated work before picking, cancellation/release, and immutable posted
      history after dispatch.
- [ ] Add operator selection for unexpected item/lot pairs during manifest
      verification and a supervisor disposition route for unresolved variance.
- [ ] Validate every manifest scan/count loop and 2 × 2 inch print output on
      supported warehouse phones and printers.
- [ ] Validate migration 0134 syntax, constraints, RLS, concurrency,
      idempotency, and conservation against real PostgreSQL before deployment.
- [ ] Complete accessibility review at 375/430 px and tablet widths, including
      keyboard-only use, screen-reader announcements, focus recovery, contrast,
      and camera/manual scan fallback.
- [ ] Run the approved unit, integration, browser, and real-Postgres workflow
      checks before marking the implementation fully verified.

## Sign-off

- Product Owner: User, explicit approval in conversation, 2026-12-17.
- Second sign-off: System standing approval convention, 2026-12-17.

## Approved task amendment — source-specific outbound discrepancy recount (2026-12-21)

- [ ] Persist source-linked discrepancy and append-only recount/decision evidence.
- [ ] Require independent `pick_recovery.approve`; count or approval alone must
  not change stock or close the case.
- [ ] Reconcile exact source content/reservation and approved FIFO/FEFO alternate
  atomically; keep unidentified extras blocked pending provenance.
- [ ] Test retries, concurrency, rollback, RLS, conservation, and pause/cancel
  interactions against disposable PostgreSQL.

Approval: Product Owner User; second approver System standing approval
convention, 2026-12-21.

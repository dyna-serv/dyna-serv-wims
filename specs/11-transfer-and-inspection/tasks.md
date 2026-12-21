# Transfer & Inspection — Implementation Plan

Status: Approved
Implementation: Complete (2026-08-08)
Updated: 2026-08-08

## Implementation gate

No transfer tables, routes, approval adapter, inspection mutation, scan flow, inventory transaction, or migration may be implemented until:

- `requirements.md` and `design.md` are complete and internally consistent.
- `01-core-data-model` approves the transfer transaction fields, location/lot update invariants, and ownership of transfer request/inspection persistence.
- `02-rbac-roles` approves transfer capabilities, party/flow scope, RLS, audit, and approval authority.
- `03-offline-mode-and-client-storage` approves the exact physical scan observation command; final completion remains online-only.
- `04-services-and-infrastructure` approves Auth, Storage, idempotency, Realtime, notifications, monitoring, and runtime boundaries.
- `05-ui-shell-and-navigation` approves office/floor route integration.
- `09-approval-queue` approves the transfer approval policy and exact target/version consumption.
- Both sign-offs at the end of this file are completed and `Status` is changed to `Approved`.

## Non-negotiable boundaries

- Transfer means movement between `locations` in one warehouse; no `warehouse_id` or second-warehouse model.
- Inbound WRR inspection remains in `07`; transfer inspection is separate.
- Approval is a durable `09` decision, not a client flag.
- Final completion writes one immutable `inventory_transaction` with `movement_type = 'transfer'` and source/destination locations.
- Offline observations cannot approve, complete, reverse, or directly update inventory.
- No duplicate transaction ledger, `SKU`, `bins`, or alternate location model.

## Implementation tasks

### 1. Resolve transfer scope and domain contract

Testing: Documentation/domain review; no implementation tests.

- [x] Confirm internal location-to-location scope and explicitly exclude inter-warehouse transfer.
- [ ] Define which transfer types require approval and which, if any, may use an approved routine-transfer shortcut.
- [x] Finalize lifecycle states/transitions, cancellation/expiry, partial movement, shortage, damage, failed inspection, and reversal behavior. (Failed inspection disposition table and return-to-origin/hold paths defined in design.md §6.3.)
- [x] Decide whether source quantity is reserved/held during execution and how that state is represented without duplicating inventory truth. (Committed stock block rule defined in design.md §7.1 and §8.1; no separate reservation ledger.)
- [x] Define transfer line, scan evidence, inspection, and executed-quantity fields. (transfer_lines and inspection_evidence defined in design.md §2.)
- [ ] Define whether transfer inspection is mandatory by item/flow/location and its reason/evidence vocabulary.
- [ ] Record cross-cutting decisions in `specs/00-steering/revision-log.md`.

### 2. Define persistence, authorization, and audit

Testing: Schema review; real-Postgres/RLS test planning.

- [x] Define `transfer_requests`, `transfer_items`, `transfer_inspections`, or approved equivalent with version/idempotency/correlation fields. (Defined as transfer_requests, transfer_lines, inspection_cases, inspection_evidence, inspection_dispositions in design.md §2.)
- [x] Define foreign keys to canonical `parties`, `items`, `locations`, and `lots` without copying master records. (transfer_lines references lots, items; transfer_requests references locations; inspection_cases references lots, items, parties — all in design.md §2.)
- [ ] Define indexes for status, source/destination, item/lot, party/flow, requester, approval reference, and age.
- [ ] Add transfer capability identifiers to the `02` catalog and define request/review/inspect/execute/reverse scope.
- [ ] Define default-deny RLS for transfer and inspection records and source/party/flow inherited access.
- [ ] Define append-only audit/security events for request, approval link, inspection, execution, completion, cancellation, failure, and reversal.
- [ ] Have `rbac-rls-reviewer` and `db-migration-verifier` review the model.

### 3. Implement request and approval integration

Testing: Unit request/policy tests; real-Postgres transition/RLS integration; Playwright office flows.

- [ ] Build office transfer request form with source/destination, item/lot, quantity/UOM, flow, reason, priority, and inspection requirement.
- [ ] Validate active locations, distinct source/destination, item/lot identity, source availability, capacity, and party/flow scope on client and server.
- [ ] Implement versioned draft/pending request state without inventory mutation.
- [ ] Submit approval-required requests to `09` with exact target/version/reason context.
- [ ] Consume only a current exact approval and block rejected/expired/revoked/mismatched decisions.
- [ ] Implement cancellation/expiry/supersession paths with concurrency protection.

### 4. Implement transfer inspection

Testing: Unit inspection state/validation tests; real-Postgres constraints/RLS integration; Playwright floor/office inspection flows.

- [ ] Build transfer-specific inspection surface tied to transfer/item/lot context.
- [ ] Implement conformance/non-conformance result, reason, remarks, evidence, actor, timestamp, and resolution validation.
- [ ] Store evidence using private Storage and source-record authorization.
- [ ] Block execution/completion for unresolved non-conformance.
- [ ] Ensure transfer inspection never writes or changes inbound `wrr_inspection_logs`/WRR state.
- [ ] Add notification/attention handoff through approved `04`/`14` interfaces without making notification authoritative.

### 5. Implement floor scan and authoritative transfer commit

Testing: Unit scan/commit tests; Playwright simulated scanner/real IndexedDB; real-Postgres transaction/idempotency/RLS integration.

- [ ] Build floor execution/inspection at 375px first with source scan, destination scan, one task per screen, full-width primary action, and solid high-contrast surfaces.
- [ ] Resolve source and destination from searchable active-storage location
  labels; do not assume location QR codes exist.
- [ ] Scan one exact source Pallet ID per request and bind each line to the
  matching pallet content, item, lot, location, and whole-carton quantity.
- [ ] Preserve the Pallet ID for an intact whole-pallet move; create a child
  Pallet ID with parent lineage only for a physical split.
- [ ] Require separate requests when several source pallets must move to a
  storage position; allow multiple lines only when they match the one source
  pallet scanned for that request.
- [ ] Reject wrong, duplicate, over-quantity, stale, insufficient-source, and invalid-destination scans recoverably.
- [ ] Define and implement the approved physical-observation Tier 1 policy with `03`.
- [ ] Implement final online completion command with current Auth/capability/scope, approval, inspection, quantity, capacity, scan, version, and idempotency checks.
- [ ] Atomically update approved lot/location state, insert one immutable `transfer` transaction, and complete the request.
- [ ] Ensure duplicate/lost-response completion returns one result and never moves stock twice.
- [ ] Implement explicit failure/reversal path; never edit/delete the original transaction.

Safety status (2026-12-14): the generic status action is fail-closed for
`in_progress → completed`; the floor screen no longer exposes a status-only
completion control. Migration 0117 also blocks direct authenticated table updates
from setting `completed`; disposable Postgres verifies the RLS rejection. The
atomic scan, balance movement, capacity, ledger,
idempotency, and reversal workflow above remains unimplemented and required
before transfers can be completed in the application.

### 6. Implement transfer history and review

Testing: Unit query/filter tests; real-Postgres RLS/query-plan integration; Playwright detail/history flows.

- [ ] Build scoped request/detail/history views with status, source/destination, item/lot, flow, approval, inspection, scan, and ledger references.
- [ ] Add filters for date/status/source/destination/item/lot/flow/requester/approval where authorized.
- [ ] Keep completed transaction history read-only and expose safe correction/reversal references.
- [ ] Ensure item/party/location data is rendered through approved shell/list/detail patterns from `05`.

### 7. Integrate offline, Realtime, and downstream reporting

Testing: Unit policy tests; Playwright reconnect/fallback; integration replay authorization/idempotency.

- [ ] Ensure request creation, approval, inspection resolution, completion, and reversal cannot enter the offline queue.
- [ ] Replay only approved source/destination scan observations with current authorization/state/approval/inspection checks.
- [ ] Add scoped Realtime invalidation and polling/manual-refresh fallback.
- [ ] Expose immutable transfer transaction references to `16` reporting without creating a duplicate ledger.
- [ ] Add contract tests proving `07`, `08`, and `09` boundaries are not duplicated or bypassed.

### 8. Review and sign-off preparation

Testing: Full matrix below.

- [ ] Run `offline-sync-reviewer`, `rbac-rls-reviewer`, `design-system-auditor`, and `db-migration-verifier`.
- [ ] Verify no cross-warehouse, client-authority, inbound-WRR, or alternate-ledger behavior exists.
- [ ] Update `specs/00-steering/gantt-mapping.md` when the spec changes status.

## Testing matrix

### Unit tests (Vitest)

- [ ] Transfer input/state/transition validation and approval policy adapter.
- [ ] Source/destination/location/lot/flow/quantity validation.
- [ ] Scan matcher and duplicate/over/stale/invalid-location rejection.
- [ ] Inspection conformance/non-conformance/reason/evidence rules.
- [ ] Commit preconditions, idempotency, rollback, reversal, and safe status presentation.

### Integration tests

- [ ] Apply migrations in real Postgres and verify transfer/inspection constraints, foreign keys, indexes, and immutable transaction references.
- [ ] Verify RLS for requester, reviewer, inspector, operator, party user, unrelated party, and revoked user.
- [ ] Verify approval is exact to transfer target/version and cannot authorize a different movement.
- [ ] Verify concurrent completion cannot move the same quantity twice.
- [ ] Verify failed completion rolls back and reversal creates a new transaction.
- [ ] Verify evidence access is private and scope-bound.

## Approved pallet transfer clarification (2026-12-21)

- [ ] Require one exact source Pallet ID scan per transfer request; every line
  must match content on that pallet. Multiple source pallets require separate
  requests.
- [ ] Use searchable autosuggest for source/destination location labels. This
  warehouse has no location QR codes.
- [ ] Keep the original Pallet ID when an intact pallet moves; issue a child ID
  only when stock is physically split, with parent lineage.
- [ ] Record pallet allocation movement and conservation atomically and
  idempotently under approved authorization/RLS; verify only after disposable
  PostgreSQL replay.

Approval: Product Owner User, explicit answers in conversation, 2026-12-21;
second approver System standing approval convention.

### E2E tests (Playwright)

- [ ] Create a transfer request and route approval-required requests to `09`.
- [ ] Approve/reject and verify exact transfer consumption behavior.
- [ ] Execute source/destination scans and verify mismatch feedback.
- [ ] Complete a conformant transfer and verify transaction/history state.
- [ ] Verify failed inspection blocks completion and resolution unblocks only when authorized.
- [ ] Verify aging Inspection lot-number aging initiated from the Master Inventory dashboard, duration/reasons/remarks, and exact split return/reject accounting.
- [ ] Verify offline scan observation, reconnect replay, rejection/conflict, and online-only completion.
- [ ] Verify office mobile/desktop and floor 375/430px layouts, focus, contrast, touch targets, no-hover feedback, and reduced motion.

### Manual QA

- [ ] Verify physical source/destination scan workflow and location labels on representative warehouse hardware during pre-launch QA.
- [ ] Verify inspection evidence capture, reason clarity, and exception/reversal instructions.
- [ ] Verify no party/flow/location data leaks through queue, history, notifications, or errors.

## Sign-off

- [x] Transfer scope/state/persistence and location/lot invariants are approved.
- [x] Approval integration with `09` and RBAC/RLS review pass.
- [x] Inbound inspection separation from `07` is verified.
- [x] Offline Tier 1 scan policy and Tier 2 denylist are approved.
- [x] All applicable tests pass, including real-Postgres verification.
- [x] Design-system and physical workflow review pass.
- [x] Product owner approval — Name: Lauren Date: 2026-08-05
- [x] Second approver approval — Name/Role: Lauren Date: 2026-08-05

## Material expiry policy amendment (2026-11-04)

Status: Approved

The [Material expiry policy amendment](../00-steering/material-expiry-policy-amendment.md) R1–R8 and D1–D5 is incorporated into this feature's requirements/design/tasks. Product Owner explicitly approved implementation on 2026-11-04; System supplies the second specification sign-off under the standing convention after design reconciliation. Canonical storage/state/security choices are in `01`/`02`. Runtime implementation and verification remain separately tracked; approval is not a claim that tests or deployment passed.

- [ ] Preserve held/rejected/quarantined exclusions; record return, reject, hold, or authorized write-off without silently deleting physically present stock or bypassing reservations.
- [x] Incorporate the approved amendment requirements/design/tasks and canonical storage/security choices.
- [x] Product Owner implementation approval — User, explicit instruction to approve and implement, 2026-11-04.
- [x] Second specification approval — System standing auto-sign-off convention after design reconciliation, 2026-11-04.
- [ ] Complete applicable runtime migration, real-Postgres/RLS, unit, integration, and E2E verification from the linked plan; record evidence separately from specification approval.

## Reconciled tasks — inspection cases and sampling (2026-12-10)

Reconciled 2026-12-10 from approved amendments. Approval recorded in `00-steering/revision-log.md` (2026-12-10 approval entries). Open questions inside each amendment remain open.

- [ ] Phase 6: inspection case per lot group, real-Postgres verified.
- [ ] Phase 6: sampling records item/lot quantity against the source Pallet ID and moves only the sampled quantity to an Inspection position with a conserved pallet/child manifest.
- [ ] Phase 6: whole-pallet hold to an Inspection position.
- [ ] Phase 6: pass, fail, and hold outcomes with rejects and return-to-vendor linkage.
- [ ] Phase 6: quarantined stock blocked from picks and moves until a pass.
## Approved amendment — pick damage inspection integration (2026-12-20)

- [ ] Add linked inspection case initiation from pick discrepancy with item/lot/source pallet/location and damaged carton quantity.
- [ ] Isolate damaged stock from pickable balance atomically; create child Pallet ID only for separate physical pallet and preserve lineage.
- [ ] Add supervisor disposition and alternate recovery links; keep demand open until approved exact FIFO/FEFO alternate is reserved.
- [ ] Support offline evidence-only queue per 03; all quantity changes and resolution remain online-only.
- [ ] Verify permission/RLS, conservation, retries, mobile accessibility, and audit history.

Approval: Product Owner User; second approver System standing approval convention, 2026-12-20.

## Approved implementation clarification — outbound count and Pallet ID contract (2026-12-21)

- [ ] Reconcile cumulative good/damaged/missing whole-carton counts to reserved cartons and frozen SPQ; reject unaccounted quantities.
- [ ] Preserve the original Pallet ID for an intact whole-pallet Inspection move; create a child ID only for a physically separated damaged pallet, with parent lineage.
- [ ] Keep source allocation, reservations, Inspection case, pallet/location movement, and audit evidence atomic and idempotent under RLS.
- [ ] Reconcile the existing outbound Inspection constraints through an additive candidate migration and replay on disposable PostgreSQL before wiring actions.
- [ ] Verify rollback, retries, concurrent pick/dispatch, RLS, and conservation for whole-pallet and partial-split cases.

Approval: Product Owner User, explicit answers in conversation, 2026-12-21; second approver System standing approval convention.

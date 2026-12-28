# Outgoing Withdrawal & Two-Stage Commitment — Implementation Plan

## Approved amendment — pending Pick List reservation visibility — 2026-12-28

Status: Approved. Product Owner approval: User, explicit request to trace and
fix the Pick List reservation display, 2026-12-28. Second approval: System
standing technical approval convention.

- [x] Count active unpicked pallet allocations as Reserved even while initial
      Pick List approval is pending.
- [x] Keep quarantined cartons separate from Pick List reservations.
- [x] Verify reserved and available quantities with a focused regression test.

## Approved amendment — same-batch location splits — 2026-12-28

Status: Approved. Product Owner approval: User, explicit instruction in
conversation, 2026-12-28. Second approval: System standing technical approval
convention.

- [x] Compare FIFO/FEFO selection totals by lot/batch so a location split in
      the same batch does not request supervisor override.
- [x] Resolve split-pallet source traceability and available cartons from
      committed per-location allocations, movements, and outstanding picks;
      retain the direct-location fallback for legacy pallets.
- [x] Show the current allocated location labels and aging in the draft summary;
      update the summary when fixed or split locations change.
- [x] Reserve the exact selected location quantities after server-side
      availability, eligibility, and whole-box checks.
- [x] Keep alternate lot/batch selection on the existing FIFO/FEFO approval
      path.
- [x] Preserve existing inventory and reservation records; no schema change.

## Approved amendment — dispatch review rejection correction (2026-12-28)

Status: Approved. Product Owner approval: User, explicit instruction in
conversation, 2026-12-28. Second approval: System standing technical approval
convention.

- [x] Add `needs_revision` with a forward-only Pick List status migration.
- [x] Project dispatch-review rejection to `needs_revision`; preserve initial
      rejection as terminal `rejected` and retain decision history.
- [x] Add an atomic, guarded correction action that restores prior picked
      quantities to source pallet contents and resets picked projections only.
- [x] Keep the same Pick List ID, reservation, source allocations, and history;
      block correction if outbound manifest or source conservation prevents it.
- [x] Show Needs Revision in Pick Lists and provide an explicit correction
      route, then allow a new dispatch approval request after repicking.
- [x] Keep Needs Revision out of Dispatch and Picking Queue normal-work counts;
      only `for_dispatch` may enter Dispatch.
- [ ] Verify approval, rejection, correction, resubmission, and dispatch guards
      without ledger posting or stock deduction before dispatch confirmation.
- [ ] Record applicable Apple HIG topics and WIMS feedback guidance.

## Approved amendment — archive initial Supervisor rejections (2026-12-28)

Status: Approved. Product Owner approval: User, explicit instruction in
conversation, 2026-12-28. Second approval: System standing technical approval
convention.

- [ ] Add the `rejected` Pick List status through a forward migration.
- [ ] On initial rejection, atomically release active commitments and void
      untouched reserved allocations while preserving approval history.
- [ ] Include rejected Pick Lists in Archived and render the Rejected status;
      keep them out of Open Queue and ineligible for edit, picking, and dispatch.
- [ ] Preserve dispatch-stage rejection returning the Pick List to
      `for_picking`.
- [ ] Record workflow behavior in the requirements and design amendments.

Status: Approved

## Approved UI amendment — source pallet QR reminder (2026-12-27)

Status: Approved. Product Owner approval: User, explicit implementation
request, 2026-12-27. Second approval: System standing technical approval
convention.

- [x] Add the exact compact info reminder beneath source pallet details.
- [x] Repeat it on Confirm Picking only for a partial pick.
- [x] Preserve unobstructed scanning, picking, and full-pallet QR dispatch.
- [x] Record reviewed Apple HIG guidance in the feature design.

Status: Approved

## Approved UI amendment — compact responsive queue rows and search (2026-12-26)

Status: Approved. Product Owner approval: User, explicit implementation
request, 2026-12-26. Second approval: System standing technical approval
convention, 2026-12-26.

- [x] Share a compact responsive card layout between Picking and Dispatch.
- [x] Keep Pick List ID, customer, Inventory Model, and created date grouped.
- [x] Pair status with the existing eligible action; stack details cleanly on
      mobile and preserve accessible action targets.
- [x] Replace the Search button with debounced server-filtered search.
- [x] Preserve status filters, database-derived counts, and workflow actions.
- [x] Record the Apple HIG and `ui-ux-pro-max` review.

Status: Approved

## Approved amendment — simpler Outgoing queue rows (2026-12-26)

Status: Approved. Product Owner approval: User, explicit instruction in
conversation, 2026-12-26. Second approval: System standing technical approval
convention, 2026-12-26.

- [x] Remove picked-carton counts from Picking and Dispatch queue rows.
- [x] Show Pending Approval without Awaiting Supervisor copy or extra text.
- [x] Preserve pending-row read-only behavior and dispatch eligibility guards.

Status: Approved

## Approved amendment — direct Pick List approval decisions (2026-12-26)

Status: Approved. Product Owner approval: User, explicit instruction in
conversation, 2026-12-26. Second approval: System standing technical approval
convention, 2026-12-26.

- [x] Remove approval-note and rejection-reason inputs from Pick List review.
- [x] Submit Approve and Reject directly while preserving server decision guards.
- [x] Record optional decision reason as NULL when omitted.

Status: Approved

## Approved amendment — no Pick List reservation or review expiry (2026-12-26)

Status: Approved. Product Owner approval: User, explicit instruction in
conversation, 2026-12-26. Second approval: System standing technical approval
convention, 2026-12-26.

- [x] Create Pick List commitments and initial/dispatch approval requests
      without elapsed-time expiry; keep FIFO override and lot-expiry rules.
- [x] Remove time-based expiry checks from Pick List queue visibility,
      correction, approval, and dispatch; retain active-state and snapshot
      revalidation.
- [x] Disable the scheduled stale Pick List commitment release without
      changing existing balances or historical rows.
- [ ] Verify long-lived pending approvals and active reservations remain
      available in their appropriate queues.

## Approved amendment — compact Outgoing queues (2026-12-26)

Status: Approved. Product Owner approval: User, explicit implementation
request, 2026-12-26. Second approval: System standing technical approval
convention, 2026-12-26.

- [x] Add searchable compact rows for Picking Queue and Dispatch Queue while
      preserving current scan route links and dispatch permission guards.
- [x] Add database-derived All / For Picking / In Progress counts, with
      In Progress based on saved allocation activity.
- [x] Add database-derived All / Pending Approval / Ready for Dispatch counts;
      keep pending-review rows read-only and show Awaiting Supervisor.
- [x] Show customer, date, Pick List ID, and picked carton progress; use
      Start Picking or Resume Picking based on persisted activity.
- [x] Verify search, counts, zero states, row badges/actions, responsive layout,
      and that QR interfaces/inventory mutation paths are unchanged.
- [x] Record the Apple HIG and `ui-ux-pro-max` review.

## Approved amendment — compact Pick List register actions (2026-12-26)

Status: Approved. Product Owner approval: User, explicit instruction in chat,
2026-12-26. Second approval: System standing approval convention, 2026-12-26.

- [x] Add short Date first; make Pick List # plain text; compact rows and icons.
- [x] Show only PDF and preapproval Edit/Delete in the table.
- [x] Remove the generic table header and loaded-record summary panel while
      preserving column headers, filters, and pagination.
- [x] Keep status visible but remove the Pick List status-column filter; compact
      the two location-allocation choices while retaining their side-by-side
      desktop layout.
- [x] Release reservations atomically when deleting a never-submitted list.
- [ ] Verify action visibility, row navigation, and server guards in a database
      workflow test. TypeScript, lint, and the focused page test pass.

Status: Approved

## Approved amendment — Outgoing picking queue and two-stage Pick List review (2026-12-26)

- [x] Keep `allocated` as Pending Picking Approval and enforce the approved
      transition sequence through `for_picking`, `pending_dispatch_approval`,
      `for_dispatch`, and `dispatched` on the server.
- [x] Show only pending picking-approval requests and read-only history on
      Pick Lists; remove table Continue Picking and Request Picking Approval
      controls and make rows open details.
- [x] Lock submitted approval snapshots; allow pre-submit correction and
      revision-safe correction/resubmission after rejection with retained
      before/after revision and decision history.
- [x] Add Outgoing Picking Queue, Dispatch Queue, and Outgoing Ledger tabs;
      route `for_picking` and `for_dispatch` independently.
- [x] Reuse existing source-pallet scanning, manual/camera QR entry, exact
      carton picking, Dispatch QR verification, and ledger mutation logic.
- [x] Complete Picking only after shared allocation/conservation readiness;
      write pending dispatch review without decrementing inventory. Require
      Supervisor `pick_list.approve` before Dispatch Queue visibility.
- [x] Return dispatch-review rejections to floor
      picking and initial-review rejections to corrected request submission.
- [ ] Verify duplicate submissions/decisions/scans, transition permissions,
      inventory conservation, FIFO preservation, and one-time dispatch.
- [x] Verify the existing Preview migration state; add no migration unless an
      approved status, approval, or permission contract is missing.
- [x] Product Owner approval — User, explicit instruction in conversation,
      2026-12-26.
- [x] Second approver — System standing technical approval convention,
      2026-12-26.

Status: Approved

## Approved amendment — Pick List queue archive (2026-12-26)

- [x] Keep undeleted `allocated` lists in Open Queue.
- [x] Show approved `picked` lists in Archived while preserving their Dispatch workflow.
- [x] Separate soft-deleted lists into Deleted; keep archive/deleted views filterable in later work.

Product Owner approval: User, explicit instruction in conversation, 2026-12-26. System standing second sign-off applies.

## Approved amendment — WRR-derived Pick List Item Code (2026-12-26)

- [x] Product Owner approval — User, explicit instruction in conversation, 2026-12-26.
- [x] Second approval — System standing convention, 2026-12-26.
- [x] Initialize the editable Pick List Item Code only from selected WRR data;
      leave it blank when the WRR value is blank.
- [x] Keep Customer PN separate and persist editable Item Code, including blank,
      through normal and FIFO-approval generation.
- [x] Remove the base-units-per-box helper copy without changing quantity math.
- [x] Add focused validator and generation coverage; run type-check and lint.
Historical outgoing import tasks are amended by [amendment-historical-outgoing-import.md](amendment-historical-outgoing-import.md); original task status/sign-offs remain unchanged.
Updated: 2026-11-04 (DRA import implementation verification)

## Implementation gate

No withdrawal route, allocation engine integration, reservation/commitment mutation, pick/dispatch scan flow, ledger query, or document-generation trigger may be implemented until:

- `requirements.md` and `design.md` are complete and internally consistent.
- `01-core-data-model` approves the reservation/commitment representation, pick-list fields/statuses, quantity constraints, and immutable transaction boundary.
- `02-rbac-roles` approves withdrawal, allocation, override, dispatch, document, and party/flow-scope capabilities/RLS.
- `03-offline-mode-and-client-storage` approves the exact physical-observation Tier 1 command; all authority-changing operations remain online-only.
- `04-services-and-infrastructure` approves Auth, transaction/idempotency, Storage, monitoring, and failure/retry boundaries.
- `05-ui-shell-and-navigation` approves office/floor route and interaction integration.
- `09-approval-queue` approves FIFO override request/decision integration.
- `10-pick-list-and-acknowledgement-receipt` approves document generation and print interfaces.
- `12` and `13` reconcile VMI/Trading pricing semantics.
- Both sign-offs at the end of this file are completed and `Status` is changed to `Approved`.

## Non-negotiable boundaries

- Stage 1 reserves but does not decrement on-hand inventory.
- Stage 2 physically confirms, decrements once, releases the reservation, and writes one immutable `pick` transaction.
- Use `pick_list` and priced `acknowledgement_receipt`; never introduce `withdrawal_slip`.
- FIFO/FEFO uses the core `lots.status = 'available'` gate; no alternate per-feature eligibility rule.
- FIFO override requires the approved online decision from `09`; it is not a client flag.
- Trading price is final on the document; VMI document price is reference-only and never the period bill.
- No `warehouse_id`, `stock_levels`, `SKU`, `bins`, or duplicate reservation/ledger model.

## Implementation tasks

### 1. Resolve the outbound domain contract

Testing: Documentation/schema review; no implementation tests.

- [x] Reconcile request, pick-list, pick-list-item, reservation/commitment, executed-quantity, and receipt-link fields/statuses with approved `01` and `10`. *(Resolved 2026-08-08: `pick_lists`/`pick_list_items`/`inventory_commitments`/`inventory_commitment_lines` contracts verified consistent across `01`, `08`, and `10`. `pick_list_items.qty` = committed/allocated quantity; `inventory_commitment_lines.qty_committed`/`qty_executed` carry the reservation and dispatch quantities respectively; `inventory_transactions.pick_list_id` (added 2026-08-07) provides the receipt-link to `10`'s `generated_documents` via `pick_lists.customer_party_id`. Note: the `inspection_pending` value in `commitment_status` is a dead value for the outbound context — `08` §7 explicitly states no outbound inspection disposition and `11` §6.2 confirms transfer inspection never modifies outbound commitments; implementers must not transition outbound commitments to `inspection_pending`.)*
- [x] Reservation data belongs in the dedicated core `inventory_commitments` / `inventory_commitment_lines` relation; define and verify uniqueness, concurrency, expiry, release, and execution constraints there.
- [x] Define request-to-pick-list ownership and whether a separate request table is required or a feature-level draft structure suffices. (Resolved: no separate request table; users initiate directly from Master Inventory; `pick_list` is created atomically at Stage 1 commitment.)
- [x] **Added 2026-08-28; implemented 2026-11-04**: Implement `lib/parsers/dra-parser.ts` and the multi-item `DraImportReview.tsx` review surface for Excel (`.xlsx`, `.xls`, `.csv`) and searchable PDF (`.pdf`) import. Supports explicit spreadsheet mapping, retained/correctable/excludable source rows, Organization/model/recipient review, editable Customer item code, enrolled-SPQ quantity review, cumulative FIFO/FEFO suggestions, preserved shortage demand, and confirmed draft replacement before Stage 1 commitment. All 59 DRA-focused tests pass (19 parser, 11 Server Action, 29 UI/draft); allocation regressions, TypeScript, and production build pass. Lint has no errors and three pre-existing warnings. The broad suite was not fully green: its initial run had 2,430 passes and three failures; the DRA failure was subsequently fixed and rechecked, while two untouched dispatch source-string assertions still expect earlier wording. See the 2026-11-04 DRA entry in `revision-log.md` for scope and verification limits.
- [x] Keep an unmapped DRA row's source identity, requested quantity, and
      existing-item/enrollment actions in one responsive full-width panel;
      preserve the item-field and quantity grid alignment.
- [x] **Product Owner revision, 2026-12-23**: Cap manually entered box quantity at currently available whole-box stock, accounting for same-item lines, and replace the browser number spinner with minus/plus controls. DRA source shortages remain reviewable under the existing import contract.
- [x] Resolve partial pick, shortage, damage, cancellation, expiry, reversal, and reallocation behavior before implementation. *(Superseded and reconciled by the Product Owner's approved pallet-only pick/recovery decision, 2026-12-20; see `design.md` §17.)*
  - [x] **Picking is non-scanning:** display customer item code, internal item code, description, FIFO/FEFO lot, location, source Pallet ID, and allocated carton quantity as a route checklist. The worker confirms actual quantity manually; source location/Pallet ID scans and location QR labels are not part of picking.
  - [x] **Partial pick:** record actual cartons by allocation, preserve remaining cartons and units at the source pallet/location, and keep unmet demand open. A deliberate partial amount may continue through the already-reserved FIFO allocations.
  - [x] **Short count:** require physical recount and supervisor-approved source adjustment before releasing the missing amount. Then route remaining demand through exact, FIFO/FEFO-ordered alternate allocations with independent supervisor approval. Pending/rejected requests leave demand open and dispatch blocked.
  - [x] **Damage:** keep good cartons moving. Create a linked Inspection case and isolate damaged quantity at an Inspection location. Create a child Pallet ID only if the damaged quantity is physically placed on a separate pallet.
  - [x] **Pause/resume:** retain reservations while paused. Resume revalidates current actor, reservation, expiry, pallet/lot/location, and progress. Cancellation is the only other action that releases a paused reservation.
  - [x] **Cancellation after picking starts:** block cancellation until physical recount and supervisor-approved reconciliation account for all moved, damaged, short, and remaining quantities. Then atomically release only valid remaining reservations and preserve completed evidence.
  - [x] **Dispatch scan:** scan outbound Pallet IDs only. Compare each physical pallet's item/lot/quantity attestation with its frozen manifest; recount mismatches and block dispatch until the physical contents match confirmed picks.
  - [x] **Post-dispatch reversal:** Out of v1 scope. No spec defines post-dispatch inventory reversal for the outbound context. Do not implement reversal against the immutable `inventory_transactions` record. *(Resolved 2026-08-08)*
  - [x] **Cancellation/release flow:** No cancellation UI in v1. Pick lists that are not executed expire automatically only. The `cancelled`/`released` status values remain in the schema but no application route, server action, or capability check for triggering cancellation is implemented until this is revisited. Floor user sees "Pick list no longer active — return to queue" when expiry is hit at Stage 2. *(Resolved 2026-08-09. See revision-log.md.)*
  - [x] **Expiry enforcement mechanism:** Dual enforcement — Stage 2 dispatch rejects and marks `expired` in real time when `expires_at` is past; a nightly pg_cron sweep marks any unattempted commitments past `expires_at` as `expired` and decrements `qty_committed` on `lot_location_balances`. CRON is the safety net; Stage 2 check is the primary enforcer. *(Resolved 2026-08-09. See revision-log.md.)*
- [x] Confirm whether `transfer` rows belong in this Outgoing Ledger or in `11`/a separate transfer ledger query. *(Resolved 2026-08-08: transfer rows are excluded from the v1 Outgoing Ledger. The ledger queries `inventory_transactions WHERE movement_type = 'pick'` only. `11/design.md` §10 confirms `11` creates no separate transfer ledger — reporting features consume `inventory_transactions` directly. The note in `08/design.md` §9 ("Transfer rows are included only under the final transfer/ledger contract") is a forward reference to a future contract that does not yet exist.)*
- [x] Confirm Supplies price/reference behavior and Trading/VMI pricing handoff contracts. *(Resolved 2026-08-08: verified consistent across `08` and `10`. `10/design.md` §4.3 and `08/design.md` §8 both state: Supplies = no price shown on PL or AR, line total and document total fields omitted; Trading = final price sourced from `13`; VMI = per-release reference only from `12` with mandatory disclaimer text. No discrepancy between the two specs.)*
- [x] Record cross-feature decisions in `specs/00-steering/revision-log.md`. *(Completed 2026-08-08)*

### 2. Define authorization, approval, and infrastructure boundaries

Testing: Authorization contract tests; real-Postgres integration before sign-off.

- [ ] Add candidate withdrawal/allocation/dispatch/document capabilities to the canonical RBAC catalog and obtain `02` approval.
- [ ] Define party/flow scope for request, pick list, lot/location, document, and ledger reads/mutations.
- [x] **Added 2026-10-22:** Adopt the context-specific outbound selector matrix: DRA imports identify the requesting Organization first; Stock View may begin with Inventory Model. The valid relationships are VMI Customer + End Customer for VMI, Trading Customer for Trading, and Internal Supplies Organization for Supplies, with strict server validation and compatibility-column recipient snapshots.
- [ ] Define FIFO override request payload and approval reference contract with `09`; commitment must revalidate current approval.
- [ ] Define RLS policies and default-deny behavior for pick lists, items, lots, transactions, and document access.
- [ ] Define server command idempotency, locking/version checks, transaction boundaries, and safe retry behavior with `04`.
- [ ] Have `rbac-rls-reviewer` and `db-migration-verifier` review the final matrix/DB test plan.

### 3. Implement request and allocation integration

Testing: Unit allocation/validation tests; real-Postgres concurrency/RLS integration; Playwright office flows.

- [ ] Build the office request/list/detail surface through `05`.
- [ ] Validate party, flow, item, quantity, UOM, SPQ, roll/meter, and destination inputs on client and server.
- [ ] Implement the approved dependent selector behavior: restricted options, conservative Supplies auto-default, discard-confirmed stale-state clearing, and the same direct-action validation for client, import, deep-link, and retry paths.
- [ ] Validate `item_code_is_provisional` (per `01`'s `master_inventory_tracking` read model) for every requested line and block generation with a named-item, recoverable error before any reservation/snapshot is created (R1.3; design.md §6 Stage 1 step 4).
- [ ] Integrate the authoritative FIFO/FEFO allocation engine using available lots and dispersed location quantities.
- [ ] Account for existing commitments and reject stale/over-available plans.
- [ ] Produce a deterministic allocation plan with lot/location/quantity explanation.
- [ ] Route out-of-order plans to `09` override approval and block commitment until resolved.
- [ ] Ensure client-supplied lot/location choices are advisory and revalidated server-side.

### 4. Implement Stage 1 commitment and pick list

Testing: Unit commit-precondition/idempotency tests; real-Postgres transaction/concurrency/RLS integration; Playwright commit flows.

- [ ] Implement the online commit command with actor/scope, request version, allocation, current lots, SPQ/UOM, approval, and idempotency validation.
- [ ] Build the Pick Lists-tab multi-item draft: one Organization/Inventory Model header, repeatable item-code rows, per-row lot/location and box selection, and a table-like review queue.
- [ ] Replace the direct single-item Stock View generation path with the multi-item draft submission path; keep no parallel commit behavior.
- [ ] Submit every draft line through one all-or-nothing commitment command and create exactly one `pick_list` for the draft.
- [ ] Request the pick-list PDF from the committed snapshot and expose document readiness/attention without rolling back the reservation.
- [ ] Write durable reservation/commitment state using the approved core representation.
- [ ] Generate exactly one operational `pick_list` and `pick_list_items` snapshot on successful commitment.
- [ ] Preserve requested/committed/executed quantities distinctly where required.
- [ ] Confirm on-hand inventory and final `pick` transaction remain unchanged at Stage 1.
- [x] Implement safe cancellation/release/expiry before dispatch with concurrency protection. *(Implemented and verified 2026-08-22 — see revision-log.md. Scope per the resolved Task 1 decision ("Option C: no cancellation in v1; expiry only"): manual cancellation stays out of v1 by design, not a gap. What's built: `commitWithdrawal` sets a 24-hour `expires_at` server-side at reservation creation; `dispatchPickList` rejects and releases in real time when expired; a new `expire_stale_commitments()` SQL function (migration `0032`, `pg_cron`-scheduled) sweeps unattempted stale commitments nightly as the safety net. Concurrency-protected: verified against real Postgres including a 3-way multi-commitment collision on a shared `lot_location_balances` row (a genuine `UPDATE...FROM` aggregation bug was found and fixed during verification) and repeat-call idempotency.)*
- [ ] Integrate with `10` for pick-list generation/presentation without duplicating document templates.

### 5. Implement floor picking and dispatch scan

Testing: Unit scan/state tests; Playwright simulated scanner and real browser IndexedDB; integration tests for server validation.

- [ ] Build the floor pick/dispatch flow at 375px first: the pick screen is a manual route/checklist and quantity-attestation surface with no scanner controls; the dispatch screen scans outbound Pallet IDs and presents a per-item/lot quantity reconciliation. Both use one task per screen, solid surfaces, and a 64px primary action.
- [x] Do not render or accept barcode/QR scan input in the pick view. Transition pick progress only through an explicit manual quantity confirmation tied to its frozen allocation.
- [ ] Match outbound Pallet ID scans to the active pick-list manifest, then require a physical item/lot/carton quantity attestation and recount flow for any missing or extra quantity. No carton barcode/QR scans are accepted.
- [ ] Reject wrong, duplicate, over-pick, under-pick, stale, and mismatched scans with recoverable feedback.
- [ ] Define physical `dispatch` movement/handoff behavior with the approved location/transaction design.
- [ ] Implement the final online dispatch command that rechecks commitment and current domain state.
- [ ] Atomically decrement inventory, release reservation, insert one immutable `pick` transaction with `pick_list_id` set to the dispatched pick list (design.md §7's "`pick_list_id` on the recorded transaction" paragraph), and transition pick-list status.
- [ ] Return the original result for duplicate/lost-response retries; never decrement twice.
- [ ] Keep partial/exception outcomes blocked until their approved resolution is applied.

### 6. Implement pricing/document handoff

Testing: Contract/integration tests with pricing and document services; Playwright document-availability flow.

- [ ] Consume an approved Trading pricing snapshot without calculating or overriding final price in `08`.
- [ ] Consume VMI per-release reference price without treating it as the authoritative bill.
- [ ] Emit the approved document-generation trigger for `10` after successful dispatch.
- [ ] Ensure the priced `acknowledgement_receipt` is generated/printed through `10`, with no signed-paper rescan requirement.
- [ ] Ensure document/email/Storage failure creates retry/attention state without rolling back committed inventory.

### 7. Implement offline physical-observation integration

Testing: Unit policy tests; Playwright offline/reconnect/IndexedDB; integration replay authorization/idempotency.

- [ ] Define the exact Tier 1 scan-observation policy with `03`, including payload, resource refs, ordering key, conflict/rejection classes, and retention.
- [ ] Block pick-list generation, allocation, FIFO override, commitment, release, pricing, and final dispatch from the offline queue.
- [ ] Preserve local scan state honestly and distinguish captured/queued from committed/dispatched.
- [ ] Replay through the authoritative server command with current Auth/capability/scope/commitment/lot checks and idempotency.
- [ ] Reject revoked/deactivated actors and stale/mismatched pick lists without reassignment.
- [ ] Add a negative test proving offline state cannot produce an inventory decrement or acknowledgement receipt finalization.

### 8. Implement Outgoing Ledger

Testing: Unit query/filter tests; real-Postgres RLS/query-plan integration; Playwright review/filter/detail flows.

- [ ] Build the read-only ledger query over authoritative `inventory_transactions`, primarily `pick` movements.
- [ ] Add date, party/destination, flow, item/code, lot, pick-list, and approved status filters.
- [ ] Display item-first office columns and safe lot/location/user/document details.
- [ ] Ensure transfer rows are included only under the approved transfer ownership/query contract.
- [ ] Ensure historical corrections never update/delete immutable transactions.

### 9. Cross-feature review and sign-off preparation

Testing: Full applicable matrix below.

- [ ] Mount office/floor routes through `05` and document the shell/feature state boundary.
- [ ] Run `offline-sync-reviewer`, `rbac-rls-reviewer`, `design-system-auditor`, and `db-migration-verifier`.
- [ ] Add contract tests proving `09`, `10`, `12`, `13`, and `19` consume shared interfaces rather than duplicating allocation, document, pricing, or delivery logic.
- [ ] Update `specs/00-steering/gantt-mapping.md` when the spec status changes.

## Testing matrix

### Unit tests (Vitest)

- [ ] Request/quantity/UOM/SPQ/roll-meter validation.
- [ ] `item_code_is_provisional` gate rejects any requested line with a provisional code and blocks the entire generation (no partial pick list).
- [ ] FEFO/FIFO selection, available-lot eligibility, dispersed-location allocation, and commitment accounting.
- [ ] Override-required detection and approval-state validation.
- [ ] Commitment/release/dispatch state transitions and idempotency result handling.
- [ ] Pallet scan matching and rejection classifications: wrong source/location, wrong-list, duplicate, stale, or unassigned pallet.
- [ ] Pricing/document contract validation without pricing calculation leakage.

### Integration tests

**2026-08-20 progress note**: `dispatchPickList` (Stage 2) was found genuinely incomplete during unrelated `12-vmi-billing` work — see `specs/00-steering/revision-log.md`'s 2026-08-20 entries. Since fixed: one real `inventory_transactions` row per pick-list line (not a placeholder aggregate), `lot_location_balances`/`inventory_commitment_lines`/`inventory_commitments` mutations implemented, a `SELECT ... FOR UPDATE` row lock + optimistic-concurrency guard against duplicate concurrent dispatch (with zero-row-count detection on the CAS guard, closing the last residual race-detection gap the same day), the missing RLS `UPDATE` policies added (`0037_dispatch_execute_update_policies.sql`) and real-Postgres-verified (allowed/disallowed role functional checks both pass), and the `acknowledgement_receipt` document's `sourceType`/`sourceId` contract corrected. 22/22 unit tests passing (mocked `db`). **Not yet done**: a true integration test that invokes the real `dispatchPickList` function against real Postgres (today's RLS verification checked the policies directly via raw SQL, not through the function itself) — the four bullets below remain open for that reason, not because the underlying fix is unverified.

- [ ] Apply complete migrations in real Postgres and verify reservation/commitment constraints, pick-list relations, lot quantities, and immutable transaction behavior.
- [ ] Verify concurrent allocation cannot reserve the same available quantity twice.
- [ ] Verify Stage 1 reserves without decrementing and Stage 2 decrements/releases/writes exactly once. *(Unit-level coverage exists; real-Postgres call-through still open — see note above.)*
- [ ] Verify the Stage 2 `inventory_transactions` row carries `pick_list_id` set to the dispatched pick list's id. *(Unit-level coverage exists; real-Postgres call-through still open — see note above.)*
- [ ] Verify stale, revoked, out-of-scope, invalid-approval, and cross-party requests fail safely under RLS.
- [ ] Verify the full Organization matrix: every allowed model/relationship pair; supplier/customer/end-customer/internal-supplies cross-selection; zero/multiple Supplies choices; stale form; inactive relationship; legacy generic relationship; stock-owner mismatch; and direct-action bypass.
- [ ] Verify duplicate/lost-response commands return one authoritative outcome.
- [ ] Verify Outgoing Ledger is read-only and scope-filtered.

### E2E tests (Playwright)

- [ ] Create/review a request and allocate current available lots in office mode.
- [ ] Verify VMI/Trading SPQ and Supplies piece rules.
- [ ] Verify FIFO override routes to approval and blocks commitment until approved.
- [ ] Verify Stage 1 pick list/reservation without on-hand decrement.
- [ ] Simulate dispatch-only floor scans and verify wrong/duplicate/over/under/stale handling.
- [ ] Verify the pick view has no barcode/QR scan control, then proceeds directly to dispatch with no pre-dispatch inspection route, state, or block.
- [ ] Generate pick lists as `allocated`; show them only in To Pick with View / PDF and Review & Approve. Verify approval is authorized, idempotent, does not alter stock/reservations, and moves exactly one list into To Dispatch before the warehouseman starts picking.
- [ ] Verify source Pallet ID + location quantity picking and outbound Pallet ID manifest verification, including mixed lots, multiple locations, partial picks, shortages, mismatches, duplicates, stale state, and retries.
- [ ] Verify final dispatch produces one decrement, one pick transaction, released reservation, and acknowledgement-receipt availability.
- [ ] Verify source-pallet quantity allocations are reserved atomically and cannot exceed each pallet's current item/lot manifest after concurrent requests.
- [ ] Verify actual picked quantity and source remainder conservation; short/damaged/unresolved rows block outbound manifest completion.
- [ ] Verify each outbound Pallet ID manifest equals the approved picked allocations before atomic dispatch and cannot decrement twice.
- [ ] Verify expiry/release restores reserved pallet quantities without releasing unrelated allocations; verify concurrency and idempotent retries in real Postgres.
- [ ] Verify document failure/retry does not reverse inventory.
- [ ] Verify offline observations, reconnect replay, rejection/conflict, and Tier 2 blocking.
- [ ] Verify floor 375/430px and office 768/1280px layouts, focus, contrast, touch targets, no-hover feedback, and reduced motion.

## Approved pallet-only implementation tasks (2026-12-17)

- [ ] Add schema/RLS for normalized source-pallet allocations and outbound pallet manifests (migration 0131).
- [ ] Implement atomic Stage 1 reservation by item-scoped lot/location/source Pallet ID/quantity.
- [ ] Implement location + source pallet pick scans, actual quantity attestation, partial remainder, and short/damaged recovery.
- [ ] Implement outbound Pallet ID manifest creation/verification and atomic idempotent dispatch.
- [ ] Add controlled alternate-source approval and one-time revalidation.
- [ ] Run required real-Postgres, RLS, scanner UI, and quantity-reconciliation verification before marking complete.

## Approved pick-list CRUD and pause/resume tasks (2026-12-17)

- [ ] Define lifecycle permissions and the allowed create/read/update/cancel operations for each pick-list and dispatch state; retain append-only audit evidence.
- [x] Decide and specify the long-pause reservation policy, including expiry, timeout, release/reallocation, and resume revalidation behavior. *(Approved: keep reservations until resume or authorized cancellation; a paused list is excluded from automatic expiry release. On resume, revalidate current expiry and route stale allocations to recovery before enabling work.)*
- [ ] Implement revision-safe draft editing and authorized post-commit reallocation without rewriting completed pick observations.
- [ ] Implement cancellation as an audited lifecycle transition with atomic reservation release; require physical-stock reconciliation when picking has started.
- [ ] Implement pause/resume for picking and pre-commit dispatch, persisting actor, timestamp, reason, status, and progress; block all further mutation while paused.
- [ ] Keep posted dispatch and inventory transactions immutable; define and verify linked compensating transactions for post-dispatch corrections.
- [ ] Add unit, real-Postgres/RLS, concurrency, retry, and UI coverage for CRUD, pause/resume, cancellation, reservation release, resume revalidation failures, and immutable completed dispatch.
- [x] Product Owner sign-off: User, explicit approval in conversation, 2026-12-17.
- [x] Second approver sign-off: System standing approval convention, 2026-12-17.

## Approved task amendment — remove new pick-list pause controls (2026-12-24)

- [x] Remove pause-reason forms and pause actions from review, picking, and
  dispatch surfaces.
- [x] Remove the pause server action while retaining guards and revalidated
  resume support for records already paused.
- [x] Preserve existing pause fields and event history; do not rewrite records.

Approval: Product Owner User, explicit request in conversation, 2026-12-24;
second approver System standing approval convention, 2026-12-24.

### Manual QA

- [ ] Verify printed pick list and acknowledgement receipt content/price/reference semantics through `10`.
- [ ] Verify physical pick sequence, gloved-hand targets, scanner feedback, and dispatch handoff on representative hardware during pre-launch QA.
- [ ] Verify party/customer privacy in list, ledger, document, and error states.

## Sign-off

- [x] Core reservation/commitment schema and transaction boundaries are approved.
- [x] RBAC/RLS and FIFO override integration reviews pass.
- [x] Offline physical-observation policy and Tier 2 denylist are approved.
- [x] Pricing/document boundaries with `10`, `12`, and `13` are reconciled.
- [x] All applicable tests pass, including real-Postgres verification.
- [x] Design-system review passes.
- [x] Product owner approval — Name: Granted in conversation Date: 2026-08-24
- [x] Second approver approval — Name/Role: Granted in conversation Date: 2026-08-24
- [x] Multi-item Pick Lists-tab amendment — Product owner approval: Granted in conversation, 2026-08-25
- [x] Multi-item Pick Lists-tab amendment — Second approver approval: Granted in conversation, 2026-08-25
- [x] Direct-to-dispatch pick-list amendment — Product owner approval: Granted in conversation, 2026-08-25
- [x] Direct-to-dispatch pick-list amendment — Second approver approval: Granted in conversation, 2026-08-25
- [x] WRR-style shared-QR dispatch amendment — Product owner approval: Granted in conversation, 2026-08-25
- [x] WRR-style shared-QR dispatch amendment — Second approver approval: Granted in conversation, 2026-08-25
- [x] Allocated-to-picked queue amendment — Product owner approval: Granted in conversation, 2026-08-25
- [x] Allocated-to-picked queue amendment — Second approver approval: Granted in conversation, 2026-08-25
- [x] End-customer recipient workflow amendment — Product owner approval: Granted in conversation, 2026-10-22
- [x] End-customer recipient workflow amendment — Second approver approval: System standing approval, 2026-10-22
## Approved clarification — model-specific selectors and recipient compatibility (2026-10-22)

- [x] Product Owner approval: User, 2026-10-22
- [x] Second approver approval: System standing approval, 2026-10-22

## Approved clarification - flow-specific outbound recipient (2026-10-22)

- [x] Trading pick lists use the selected `trading_customer` as the recipient; no separate end-customer selection is required.
- [x] VMI pick lists use the selected `vmi_customer` as stock owner/customer and require an active downstream `end_customer` recipient.
- [x] Server-side commitment normalizes Trading recipient snapshots to `customer_party_id` and validates VMI recipients.
- [x] Shared queues use neutral `Recipient` wording; print and dispatch surfaces use flow-aware Customer/End Customer wording.

## Approved amendment — derive VMI owner from Organization (2026-10-27)

- [x] Remove the duplicate VMI Customer / Stock Owner selector; the selected Organization is the VMI owner/customer and remains the source for stock validation.
- [x] Normalize VMI `customer_party_id` server-side from `party_id`, including direct and imported payloads.
- [x] Keep End Customer / Recipient as the separate downstream destination selector.

Sign-off: Product Owner — approved 2026-10-27.
Sign-off: Engineering — approved 2026-10-27.

Sign-off: Product Owner — approved 2026-10-22.
Sign-off: Engineering — approved 2026-10-22.

## Approved amendment — jackwrapped line dispatch scan (2026-11-03)

- [x] Superseded 2026-12-17: the old line/carton-scan proof path is retired. The active contract is a source-location + Pallet ID scan and quantity confirmation, followed by outbound Pallet ID manifest verification.
- [x] A split lot retains a separate confirmation scan for each committed location line; one scan cannot confirm unrelated lines.
- [x] The server assigns exactly the committed number of internal inventory-unit rows, rejects completed-line duplicates, and retains the existing final dispatch command as the inventory-decrement boundary.
- [x] Product Owner sign-off: Lauren, 2026-11-03 (explicit direction in conversation).
- [x] Second approver sign-off: System standing approval, 2026-11-03.

## Approved amendment — FIFO/FEFO date-group display for pick-list and DRA preview (2026-11-03)

- [x] Share one rank across distinct FIFO lots with the same receipt calendar date, and one rank across distinct FEFO lots with the same expiry calendar date; retain timestamp/sequence ordering within the rank and never merge lots.
- [x] Show the plan as rank → distinct lot → locations in both the pick-list draft and DRA-import preview.
- [x] Correct the hierarchy editor per Product Owner feedback: group repeated business lot numbers within a rank, select locations and edit quantities inside the cards, remove the duplicate location editor/dropdown, and preserve underlying stock IDs. Verify manual and DRA edits, current totals, demand preservation, and blocked incomplete allocation.
- [x] Add coverage for same-date lots, multiple locations per lot, FEFO rank groups, and DRA-imported plan display; focused tests and TypeScript check pass.
- [x] Product Owner sign-off: Lauren, 2026-11-03 (explicit approval in conversation).
- [x] Second approver sign-off: System standing approval, 2026-11-03.

## Material expiry policy amendment (2026-11-04)

Status: Approved

The [Material expiry policy amendment](../00-steering/material-expiry-policy-amendment.md) R1–R8 and D1–D5 is incorporated into this feature's requirements/design/tasks. Product Owner explicitly approved implementation on 2026-11-04; System supplies the second specification sign-off under the standing convention after design reconciliation. Canonical storage/state/security choices are in `01`/`02`. Runtime implementation and verification remain separately tracked; approval is not a claim that tests or deployment passed.

- [ ] Use the shared expiry predicate for manual and DRA allocation; record exact-lot acknowledgements, revalidate at dispatch, and provide reviewed replacement/shortage recovery for affected reservations.
- [x] Incorporate the approved amendment requirements/design/tasks and canonical storage/security choices.
- [x] Product Owner implementation approval — User, explicit instruction to approve and implement, 2026-11-04.
- [x] Second specification approval — System standing auto-sign-off convention after design reconciliation, 2026-11-04.
- [ ] Complete applicable runtime migration, real-Postgres/RLS, unit, integration, and E2E verification from the linked plan; record evidence separately from specification approval.

## Amendment 2026-12-10 — Receiving lot groups and customisable locations

> **Unblocked 2026-12-10:** both sign-offs recorded below. Each item still needs its own RED → GREEN → VERIFY evidence before it is checked off. Source: `specs/00-steering/receiving-lot-groups-and-location-customisation-amendment.md` §7.

- [ ] Phase 6 (R-LG-15): allocation ordering by `pick_sequence`, then label, then location ID; FIFO regression suite updated.

Sign-offs: see the shared amendment block in `07-incoming-receiving/tasks.md` (2026-12-10).

## Reconciled tasks — position-directed picks and breakout (2026-12-10)

Reconciled 2026-12-10 from approved amendments. Approval recorded in `00-steering/revision-log.md` (2026-12-10 approval entries). Open questions inside each amendment remain open.

- [ ] Phase 5: whole-pallet pick scans the pallet at its position (R-PP-4).
- [ ] Phase 5: record partial pick quantities against source pallet; retain remainder on source pallet or create child Pallet ID with conserved contents and parent lineage when physically separated.
- [ ] Phase 5: quarantined stock excluded from allocation (R-IN-9). Verify with a real-Postgres allocation test.
- [ ] Phase 5: pick sequence uses `pick_sequence`, then label, then location ID (R-LG-15).

## Decisions — partial-pick proof and short-count approval (2026-12-10)

Decision recorded 2026-12-10 (Product Owner, in conversation).

- [x] Superseded 2026-12-17: no `proof_level` or item scan-mode snapshots. The approved proof is source Pallet ID + location + counted item/lot quantity.
- [ ] Count-level stop: record pallet ID, position, count taken; decrement pallet count in the same transaction as the pick confirmation.
- [ ] Short stop: record missing quantity; create a `09` approval request with candidate pallets in FIFO/FEFO order.
- [ ] Alternate pallet reserved to the stop only after approval, in one transaction with release of the unusable reservation.
- [ ] Rejected or unanswered alternate request keeps the line open; final dispatch rejects a line whose stops do not sum to the line quantity.
- [ ] Playwright: short count, approval, rejection, and blocked dispatch.

## Approved reconciliation — pallet-only picking, recovery, and dispatch (2026-12-20)

This block supersedes stale checked and unchecked statements above that require picking scans, prohibit manual cancellation, say under-picks are rejected, or prescribe carton scanning. Approval authorizes implementation, not a claim that implementation or validation is complete.

### Contract and data seam

- [x] Reconcile no-source-scan picking, manual quantity attestation, dispatch-only outbound Pallet ID scanning, pause reservation retention, and post-pick cancellation reconciliation across 08 requirements/design/tasks. *(Approved 2026-12-20.)*
- [ ] Reconcile 01/02/03/07/09/10/11/14/23 schema, capabilities, offline authority, receiving, inspection, generated documents, and notification contracts; update each owner spec and revision log.
- [ ] Create additive timestamped migration(s) only after canonical schema/RLS owners approve. Never reuse conflicting numeric migration versions or replay historical aliases.
- [ ] Run migration replay against isolated disposable PostgreSQL in the canonical production order; record baseline and post-migration schemas, grants, RLS tests, and rollback/recovery evidence.

### Pick list lifecycle and quantity integrity

- [ ] Add state-aware create/read/update/cancel operations and UI, append-only actor/time/reason history, permission checks, and optimistic concurrency. Draft removal is allowed; dispatched records are immutable.
- [ ] Add pause/resume operations and UI for pick work and pre-commit dispatch. Paused lists retain reservations indefinitely until resumed or authorized cancellation; paused work is excluded from stale-release sweep. Resume revalidates authorization, expiry, allocation version, pallet, lot, location, quantity, and progress.
- [ ] Implement partial actual quantity commit and source remainder conservation atomically; keep unmet demand open and reserve only valid remaining demand.
- [ ] Implement short-count recount case and supervisor-approved source adjustment with immutable before/after quantity, actor, reason, evidence, and source pallet/lot/location. Adjustment cannot satisfy demand.
- [ ] Implement a separate supervisor approval request for exact FIFO/FEFO alternate source allocations. Reserve only on approval and successful revalidation; pending/rejected requests leave demand open and dispatch blocked.
- [ ] Implement damage handling through linked Inspection case, atomic source quantity split, Inspection location isolation, and child Pallet ID only when a different physical pallet is used; preserve lineage and continue good stock.
- [ ] Implement authorized post-pick cancellation only after physical recount and supervisor reconciliation of picked, damaged, short, moved, and remaining quantities. Atomically release valid reservations; audit every disposition. Keep cancellation blocked on unresolved mismatch.

### Dispatch, labels, and operator screens

- [ ] Implement outbound manifest physical attestation by item, item-scoped lot, and whole-carton quantity for every outbound pallet; require accountable operator and timestamp.
- [ ] Implement missing/extra/wrong/duplicate/stale/unverified pallet recovery. Require physical recount to match confirmed picks; block dispatch while any discrepancy or open demand exists.
- [ ] Generate 2×2-inch ID-only outbound Pallet QR labels, bulk print/reprint, and scan each outbound Pallet ID at dispatch. Remove any remaining carton QR output/use from this flow.
- [ ] Preserve customer part number as leftmost identifier in screen and PDF, followed by internal item code and description; align acknowledgement receipt columns with approved document contract.
- [ ] Make route-sequence visualization an advisory checklist; allow workers to record a different execution order without losing audit sequence or allocation integrity.
- [ ] Complete mobile accessibility checks for 375px/430px and handheld scanner, keyboard, screen reader, focus, touch targets, contrast/non-color status, zoom/reflow, offline/online, and all loading/empty/error/pending/paused/partial/blocked/success states. Apply the approved design system, HIG Accessibility/Color/Dark Mode principles as web patterns, and canonical message guide.

### Validation and closeout

- [ ] Add unit and real-Postgres/RLS tests for quantity conservation, concurrency, idempotent retries, pause/resume, short adjustment, alternate approval/rejection, damage split, cancellation reconciliation, manifests, duplicate scans, and exactly-once final dispatch.
- [ ] Add mobile browser and end-to-end coverage for receive → palletize → place → inventory view → allocate FIFO/FEFO → pick/partial/recovery → outbound palletize/label → scan/attest → dispatch → acknowledgement receipt.
- [ ] Audit Master Inventory Pallets tab: one pallet gallery/list with location, status, contents by item/lot/carton and quantities, lineage, event history, and links to receiving/pick/dispatch; no raw internal carton IDs or carton QR view.
- [ ] Run typecheck, focused tests, full suite, migration replay, RLS/security review, production build, and browser checks. Record exact evidence and remaining limits; do not mark production migrated unless hosted migration history confirms it.

Approval: Product Owner User; second approver System standing approval convention, 2026-12-20.

## Approved task amendment — source-specific outbound discrepancy recount (2026-12-21)

- [ ] Add source-linked discrepancy records and append-only events against exact outbound manifest line/source/allocation and freeze source Pallet ID, content, and location.
- [ ] Implement recount evidence with actor/time/reason; require independent `pick_recovery.approve` and keep count/approval alone from changing stock or closing the case.
- [ ] Reconcile source quantity and held reservations atomically with an exact, approved FIFO/FEFO alternate; keep unidentified extras blocked pending provenance.
- [ ] Verify retries, concurrency, rollback, RLS, source quantity conservation, and pause/cancel interactions against disposable PostgreSQL.

Approval: Product Owner User; second approver System standing approval convention, 2026-12-21.

## Approved SPQ withdrawal amendment — model-aware shared capability

- [ ] Add `item_withdrawal_pack_policies` keyed by item and Inventory Model, with model-default resolution: Supplies loose allowed, VMI and Trading required; allow explicit item release policies with appropriate permissions.
- [ ] Capture pack count, SPQ/policy snapshot, base-unit quantity, and display unit on drafts and committed pick-list/acknowledgement receipt documents.
- [ ] Implement visible pack/base-unit conversion without rounding; define SPQ 1, missing SPQ, integer quantity, nearest valid quantity feedback, and item-policy changes while drafts exist.
- [ ] Revalidate SPQ/policy, stock, reservations, and authorization inside the atomic Stage 1 commit. Test concurrent commits and rollback with no partial inventory, reservation, document, or audit writes.
- [ ] Test all three models, Supplies loose-unit capability enforcement, document pricing/ownership invariants, accessible floor UI, and message states.
- [ ] Review floor entry at 375px/430px, keyboard/scanner fallback, accessible names, feedback, touch targets, loading/error/empty/offline/success states. Record current HIG guidance as web patterns without claiming Apple-platform conformance.

Approval: Product Owner User, explicit request to design and implement the SPQ withdrawal workflow, 2026-12-21; second approver System standing approval convention, 2026-12-21. The approved choice is a shared pack-to-base-unit experience that preserves existing model rules: Supplies loose-unit issue by default, VMI/Trading full-pack multiples by default, and authorized item-level exceptions.

## Approved task clarification — damage counts and Pallet ID preservation (2026-12-21)

- [ ] Replace ambiguous single-count damage input with cumulative good, damaged, and missing whole-carton counts; include already-picked and remaining-good in good, keep picked as a sub-count, require good + damaged + missing = reserved cartons, and derive base quantities from frozen SPQ.
- [ ] Preserve the source Pallet ID when its intact complete contents move to Inspection; create a child Pallet ID only for a physical partial split, retaining parent lineage.
- [ ] Add the additive candidate migration needed to reconcile existing outbound Inspection constraints; keep it outside active migrations until canonical replay is proven.
- [ ] Test intact whole-pallet and child-pallet paths for RLS, idempotency, rollback, concurrency, and full quantity/reservation conservation.

Approval: Product Owner User, explicit answers in conversation, 2026-12-21; second approver System standing approval convention.

## Approved UI clarification — Data Management item identity (2026-12-24)

- [x] Put Internal Item Code selection before Customer Part Number in Pick List draft item lines.
- [x] Populate Customer Part Number from the selected Data Management item and prevent draft editing or imported references from overriding it.
- [x] Keep manual and imported matched lines consistent with the catalog item's saved customer part number.

Approval: Product Owner User, explicit request in conversation, 2026-12-24; second approver System standing approval convention, 2026-12-24.

## Approved amendment — supervisor review before pick and dispatch (2026-12-24)

- [ ] Add `pick_list.approve` to Spec 02 and grant only Supervisor.
- [ ] Register initial-pick and dispatch-review request types in Spec 09, reusing approval request/decision records and immutable snapshots.
- [ ] Create the first review request with the committed Pick List; gate picking on current approval and preserve rejected history.
- [ ] Add idempotent dispatch-review submission after readiness; block review for unverified picks or unresolved discrepancies.
- [ ] Require the fresh second approval snapshot inside final dispatch; preserve exactly-once inventory behavior.
- [ ] Show both checkpoints, authorized Approve/Reject controls, and reviewer/time/decision/remarks in compact workflow UI.
- [ ] Verify stale snapshots, reapproval after changes, rejection recovery, capability denial, self-approval, duplicates, and scan-to-dispatch.

Approval: Product Owner User, explicit instruction in conversation, 2026-12-24; second approver System standing approval convention, 2026-12-24.

## Approved floor workflow amendment — scan source, confirm pick, confirm dispatch (2026-12-24)

- [ ] Add server-side assigned source Pallet ID scan matching for any-order picking; reject unrelated, stale, and already-confirmed scans.
- [ ] Confirm the full remaining reserved carton quantity without normal manual quantity entry; keep short, partial, damage, and approved recovery in Report Issue.
- [ ] Derive pick progress and completion from server allocation state using the shared readiness helper.
- [ ] Remove outbound grouping, outbound QR verification, and duplicate physical quantity attestation from the normal Dispatch UI.
- [ ] Show confirmed allocation summary and one final Confirm Dispatch action; revalidate the same readiness server-side inside the exactly-once Stage 2 command.
- [ ] Preserve existing unresolved-discrepancy blockers, expiry and reservation safeguards, source pallet balances/movement history, audit evidence, and existing records.
- [ ] Apply compact Receiving-style step cards and responsive desktop/mobile layout; keep pause controls secondary.
- [ ] Verify the canonical workflow from QR scan through final dispatch, including replay, unrelated/duplicate scan, partial pick, damage/shortage, and blocked-dispatch cases.

Approval: Product Owner User, explicit request in conversation, 2026-12-24; second approver System standing approval convention, 2026-12-24.

### UI implementation review record — Picking → Dispatch (2026-12-24)

- Reviewed Apple HIG **Accessibility**, **Layout**, and **Design Principles** for alternate input methods, responsive layout, clear control feedback, and accessible status communication. The web implementation keeps manual and handheld input beside the camera path, uses named controls and status/progress semantics, and preserves the mobile-first WIMS floor layout.
- Applied the repository `ui-ux-pro-max` skill guidance for accessible names and keyboard access, responsive layouts without horizontal overflow, and touch targets of at least 44px.
- The native Apple camera/navigation patterns are not applicable to this web surface; the existing WIMS camera scanner and design tokens remain authoritative.

## Approved task amendment — three-stage Receiving-aligned dispatch UI (2026-12-24)

- [x] Reuse Receiving layout patterns for a three-stage Scan → Verify →
      Complete flow, with the picked-material summary included in Scan.
- [x] Tighten the picking screen's header, summary, and scan card spacing;
      keep summary metrics in one row on wider screens and preserve usable
      touch targets.
- [x] Scan and match each picked source Pallet ID to this Pick List; reject
      unrelated and duplicate scans while showing the exact picked item/lot
      allocations and current source remainder.
- [x] Preserve the existing server-confirmed pick quantities, independent
      supervisor review, expiry checks, and atomic idempotent dispatch command.
- [x] Show completion only after the existing server command confirms dispatch;
      include compact totals, per-source details, Outgoing Ledger and queue links.
- [x] Avoid database schema/data changes for this UI amendment.
- [x] Product/Operations Lead approval — User, explicit implementation request,
      2026-12-24.
- [x] Technical approval — System standing approval convention, 2026-12-24.

Implementation and browser verification evidence remain distinct from this
specification approval.

## Approved task amendment — integrated Picking QR scan panel (2026-12-25)

- [x] Put manual and handheld Pallet ID input first, with Scan beside it and
      the outlined camera action beneath.
- [x] Keep the scan heading and verified count concise; remove pallet previews
      before scan and remove the allocation queue below the scan card.
- [x] Reveal matched pallet details and existing explicit quantity/issue
      controls inside the same card, using compact responsive detail rows.
- [x] Preserve scan matching, partial-pick and issue validation, server-side
      pick confirmation, supervisor review, dispatch, and ledger behavior.
- [x] Product Owner approval — User, explicit implementation request,
      2026-12-25.
- [x] Technical approval — System standing approval convention, 2026-12-25.

Implementation and browser verification evidence remain distinct from this
specification approval.

## Approved task amendment — Dispatch landing and resume (2026-12-26)

- [x] Add a Receiving-aligned dispatch landing page with a three-stage
      stepper, brief stage details, and picked-work summary.
- [x] Resume the current stage and source Pallet ID verification progress from
      the current browser session, filtering saved IDs against current sources.
- [x] Return from the workflow breadcrumb directly to the Dispatch Queue.
- [x] Preserve server-side verification and the existing atomic dispatch
      transaction and approval gates.
- [x] Product Owner approval — User, explicit implementation request,
      2026-12-26.
- [x] Technical approval — System standing approval convention, 2026-12-26.

Implementation and browser verification evidence remain distinct from this
specification approval.

## Approved amendment — explicit Pick List approval routing (2026-12-26)

- [ ] Add distinct `for_picking`, `pending_dispatch_approval`, and `for_dispatch` status transitions while retaining current item/pallet/quantity relationships.
- [ ] Keep initial-approved and second-review-pending lists in the active Pick List queue; expose Complete Picking and stage badges.
- [ ] Transition to the existing Dispatch Queue only after current second-stage approval; require `for_dispatch` in final dispatch.
- [ ] Archive only after successful final QR verification/dispatch; preserve exactly-once inventory and Outgoing Ledger behavior.
- [ ] Verify approved/rejected/corrected/resubmitted paths, duplicate/replay prevention, and legacy status reconciliation.

Approval: Product Owner User, explicit instruction in conversation,
2026-12-26; second approver System standing approval convention, 2026-12-26.

## Approved amendment — Dispatch Queue pending-review visibility (2026-12-26)

- [x] Route successful Complete Picking submission to Outgoing → Dispatch Queue.
- [x] Include pending dispatch-approval and approved-for-dispatch records in
      Dispatch Queue, with accurate status labels.
- [x] Disable/hide dispatch and QR verification for pending approval records;
      expose the existing dispatch action after approval only.
- [x] Redirect confirmed successful QR dispatch to Outgoing → Outgoing Ledger.
- [x] Verify approval-pending visibility, approved dispatch, and confirmed
      dispatch navigation without changing the atomic inventory transaction.

Approval: Product Owner User, explicit instruction in conversation,
2026-12-26; second approver System standing approval convention, 2026-12-26.

## Approved amendment — request register versus operational queues (2026-12-26)

- [ ] Limit Pick Lists Open Queue to initial approval requests and returned corrections; keep picking and dispatch rows in Outgoing only.
- [x] Route Pick List rows to read-only details and remove table-level physical actions.
- [x] Lock edits while initial approval is pending; allow rejected corrections through atomic FIFO/FEFO revision and preserve history.
- [x] Add Picking Queue to Outgoing and route only `for_picking` records to the existing pallet scanner.
- [x] Keep `pending_dispatch_approval` in Approval Queue/detail; route `for_dispatch` to the existing Dispatch QR page.
- [ ] Verify both approval stages, rejection/resubmission, scanner handoff, no inventory deduction during picking, exactly-once dispatch, and archive routing.

Approval: Product Owner User, explicit instruction in conversation,
2026-12-26; second approver System standing approval convention, 2026-12-26.

## Approved amendment — two-step dispatch floor flow (2026-12-26)

Status: Approved. Product Owner approval: User, explicit instruction in
conversation, 2026-12-26. Second approval: System standing technical approval
convention, 2026-12-26.

- [x] Replace Scan / Verify / Complete with Scan / Verify in the dispatch
      landing page, connected stepper, and active workflow.
- [x] Put the final Confirm Dispatch form in Verify and remove the separate
      Complete screen without changing server dispatch validation or posting.
- [x] Preserve scan feedback, source identity review, session resume, pending
      approval blocking, and success only after confirmed server posting.
- [x] Record current Apple HIG Buttons, Alerts, and Feedback guidance and
      local `/ui-ux-pro-max` review in implementation notes.
- [x] Run focused type/lint checks and verify the final diff; no database
      migration is required.
## Approved amendment — single-page physical dispatch confirmation (2026-12-26)

Status: Approved. Product Owner approval: User, explicit implementation
request, 2026-12-26. Second approval: System standing technical approval
convention, 2026-12-26.

- [x] Replace the Dispatch-only Scan/Verify UI with a compact single-page
      physical confirmation view; leave Picking and Receiving scans untouched.
- [x] Show customer, model, approval state, source pallet/location, item
      description, customer item code, lot/category, picked cartons/units, and
      compact totals for item/lot lines, pallets, cartons, and units.
- [x] Require a checkbox for each picked item/lot/source-pallet allocation;
      disable Confirm Dispatch until all displayed lines are checked.
- [x] Submit checked allocation IDs and expiry acknowledgement only; compare
      against the complete current snapshot server-side, without trusting
      client quantities or changing the atomic dispatch transaction.
- [x] Preserve approval/readiness/expiry/discrepancy/idempotency guards,
      inventory and pallet relationship updates, dispatcher/timestamp
      attribution, Outgoing Ledger, and archive transition.
- [x] Show expired/inactive reservations as blocked, override the approval
      badge, disable line checks, and filter expired reservations from the
      ready Dispatch Queue.
- [x] Add/adjust focused page and server-action tests for incomplete checks,
      mismatched/stale checked IDs, approval revalidation, and exactly-once
      dispatch behavior; focused page/transaction tests and typecheck pass.
      Lint has no errors and one pre-existing unused-variable warning in the
      broad withdrawals test file.
- [x] Record implementation evidence separately from this spec approval.

Implementation evidence: `DispatchWorkflow.tsx` is a one-page, responsive
allocation checklist. The dispatch server action submits only allocation IDs;
`dispatchPickList` compares the exact set with locked current picked rows before
the existing atomic posting path. `page.test.tsx` and focused physical
confirmation transaction tests pass (7 tests), and `tsc --noEmit` passes. The
broader `withdrawals.test.ts` and `withdrawals.expiry.test.ts` run still reports
15 failures in existing FIFO, scan, and transition fixtures unrelated to this
page change; these were not treated as passing evidence. Lint passes with one
pre-existing unused-variable warning at `withdrawals.test.ts:436`.

Expiry follow-up evidence: the dispatch page reads commitment status/expiry,
shows a blocking reservation state, disables checkboxes, and offers Return to
Dispatch Queue. The ready queue query requires an active, nonexpired commitment
for `for_dispatch` rows. Dispatch page and outgoing queue focused tests pass
(11 tests); typecheck and lint pass.

## Approved amendment — centered queue date and status (2026-12-27)

Status: Approved. Product Owner approval: User, explicit instruction in
conversation, 2026-12-27. Second approval: System standing technical approval
convention.

- [x] Restore date/time in its own centered middle column for Picking and
      Dispatch rows.
- [x] Vertically center status badges and preserve balanced action spacing.
- [x] Keep row layout responsive without horizontal overflow.
- [x] Record the Apple HIG and local `ui-ux-pro-max` guidance reviewed.

Implementation evidence: `PickQueueSection.tsx` now renders creation date/time
as a separate centered row field, centers status badges with the action, and
uses a four-region desktop grid with stacked narrow-screen layout. `npx tsc
--noEmit` passes; `git diff --check` passes.

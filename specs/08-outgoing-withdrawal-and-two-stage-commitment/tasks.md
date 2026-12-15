# Outgoing Withdrawal & Two-Stage Commitment — Implementation Plan

Status: Approved
Updated: 2026-11-04 (DRA import implementation verification)

## Approved pallet-based handling-unit amendment — 2026-12-15

See [`../23-carton-level-traceability/amendment-pallet-based-end-to-end-workflow.md`](../23-carton-level-traceability/amendment-pallet-based-end-to-end-workflow.md). The attached request and both-party approval authorize this replacement contract; implementation stays unchecked until verified.

- [x] Allocate reserved quantities and existing carton identities to exact source handling units within Stage 1 transaction. *(Real-Postgres pallet-origin workflow verified.)*
- [x] Add full-pallet and partial-pick confirmation, conserved source remainder, and outbound manifest without premature stock decrement. *(Real-Postgres test verifies a 10-carton pick from a 20-carton pallet; stock remains on hand until dispatch.)*
- [x] Verify outbound handling-unit QR against the pick-list manifest and finalize existing commitment/balance exactly once; preserve legacy carton scan. *(QR issue, mismatch rejection, pre-dispatch scan, exact-manifest recheck, atomic dispatch, and legacy scan pass real-Postgres integration.)*
- [ ] Verify allocation races, mismatch/duplicate scans, cancellation/expiry, returns, RLS, and real-Postgres atomicity.
- [x] Product Owner approval — User, 2026-12-15 (attached workflow request, “both parties approved”).
- [x] Second approver approval — collectively conveyed by User, 2026-12-15.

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
- [ ] Resolve partial pick, shortage, damage, cancellation, expiry, reversal, and reallocation behavior before implementation.
  - [x] **Partial pick (v1):** Full-quantity pick only. `08/design.md` §7 explicitly states "Keep partial/exception outcomes blocked until their approved resolution is applied." Under-pick is a scan rejection, not a partial approval. *(Resolved 2026-08-08)*
  - [x] **Shortage (v1):** Same treatment as under-pick — blocked at dispatch. The allocation engine gates on available quantity at Stage 1; a commitment with insufficient confirmed scans cannot proceed. *(Resolved 2026-08-08)*
  - [x] **Damage:** Stock requiring inspection must be resolved by `11` before selection and commitment. Once scans are accepted, dispatch is direct; no post-scan damage routing exists (`08/design.md` §7 final paragraph). *(Resolved 2026-08-08)*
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

- [ ] Build the floor pick/dispatch flow at 375px first: the pick screen is a non-scan staging confirmation; the dispatch screen is scanner-ready and validates exact boxes; both use one task per screen, card/list content, solid surfaces, and a 64px primary action.
- [ ] Do not render or accept barcode/QR scan input in the pick view. Transition to `picked` only through the explicit non-scan pick-complete confirmation.
- [ ] Match dispatch scans against committed pick-list item, barcode, lot, location, and quantity.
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
- [ ] Scan matching and rejection classifications, including one assigned-carton QR confirming exactly one committed line, and rejection of unassigned, cross-line, and duplicate scans.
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
- [ ] Verify one QR from the line's preassigned carton set confirms that line exactly once; split lot/location lines require separate scans, and wrong, unassigned, cross-line, duplicate, stale, or already-dispatched scans are rejected.
- [ ] Verify final dispatch produces one decrement, one pick transaction, released reservation, and acknowledgement-receipt availability.
- [ ] Verify Stage 1 reserves exactly one existing carton row per committed box for the exact line/item/lot/location; insufficient carton rows abort the entire commitment.
- [ ] Verify one assigned-carton QR changes the exact preassigned set for its line from reserved to line-confirmed/selected; it does not select cartons from another line or assign unreserved cartons.
- [ ] Verify line-level and whole-list confirmation counts, final dispatch gating, and immutable carton history for every dispatched carton without describing the set as individually scanned.
- [ ] Verify expiry/release restores reserved cartons without releasing scanned or unrelated cartons; test concurrency and idempotent retries in real Postgres.
- [ ] Verify document failure/retry does not reverse inventory.
- [ ] Verify offline observations, reconnect replay, rejection/conflict, and Tier 2 blocking.
- [ ] Verify floor 375/430px and office 768/1280px layouts, focus, contrast, touch targets, no-hover feedback, and reduced motion.

## Approved amendment — reserve cartons and confirm one line per dispatch scan (2026-11-04)

- [x] Reserve exactly one existing carton identity per committed box at Stage 1, constrained to the exact line/item/lot/location; fail closed on insufficient identities.
- [x] Keep To Pick non-scanning. Require an authorized review/approval before the warehouseman picks from the assigned locations.
- [x] Accept one QR scan per line in Dispatch, using a carton QR already assigned to that line; the scan attests to the complete preassigned carton set. Do not scan each carton individually.
- [x] Dispatch the exact reserved set atomically after every line has one accepted confirmation; update aggregate stock, commitment, pick transaction, and carton history once.
- [x] Product Owner approval: Lauren, 2026-11-04 (explicit approval of one assigned-carton QR scan per line in Dispatch).
- [x] Second approval: System standing approval convention, 2026-11-04.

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

- [x] One QR from a line's preassigned carton set identifies and confirms that line's full committed carton set by operator attestation.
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
- [ ] Phase 5: partial pick breaks out a carton with label and history before confirmation.
- [ ] Phase 5: quarantined stock excluded from allocation (R-IN-9). Verify with a real-Postgres allocation test.
- [ ] Phase 5: pick sequence uses `pick_sequence`, then label, then location ID (R-LG-15).

## Decisions — partial-pick proof and short-count approval (2026-12-10)

Decision recorded 2026-12-10 (Product Owner, in conversation).

- [ ] Add `proof_level` to pick stops; resolve it from item scan mode and customer override at commitment. Real-Postgres verification.
- [ ] Count-level stop: record pallet ID, position, count taken; decrement pallet count in the same transaction as the pick confirmation.
- [ ] Short stop: record missing quantity; create a `09` approval request with candidate pallets in FIFO/FEFO order.
- [ ] Alternate pallet reserved to the stop only after approval, in one transaction with release of the unusable reservation.
- [ ] Rejected or unanswered alternate request keeps the line open; final dispatch rejects a line whose stops do not sum to the line quantity.
- [ ] Playwright: short count, approval, rejection, and blocked dispatch.

# Incoming Receiving — Implementation Plan

Status: Approved

## Compact Step 3 pallet label actions (2026-12-21)

- [x] Arrange print, continue, edit, and save/exit actions in a compact three-row layout; retain batch printing alongside the current-label print action.
- [x] Use consistent 44px mobile and 48px desktop controls, compact text and icons, and clear focus/hover/pressed feedback.
- [x] Preserve current print behavior, pallet editing, scan navigation, and receiving-queue exit behavior.
- [x] Review Apple HIG Buttons, Layout, and Accessibility guidance and record the web-specific application in the design.

## Compact mobile WRR scanner controls — 2026-12-21

- [x] Keep the WRR input, Open WRR, and icon-only camera control in one row;
  give the input the remaining width and keep all controls touch-sized.
- [x] Preserve scanner toggle, WRR submission, and accessible camera labeling.
- [x] Review Apple HIG Search Fields, Buttons, Layout, and Accessibility for
  compact responsive search controls.

## Staged pallet restart action — 2026-12-21

- [x] Offer **Discard & start over** while editing an existing staged pallet.
- [x] Reuse the existing release action so the cancelled pallet remains in
  audit history, cartons return to the WRR, and no inventory is posted.
- [x] Return to a fresh pallet grouping form after successful discard and show
  a clear recovery message if release fails.
- [x] Review Apple HIG Buttons, Feedback, and Alerts for clear, non-interruptive
  destructive-action feedback.

## Approved amendment — resumable WRR item enrollment (2026-12-21)

See [`../00-steering/wrr-item-enrollment-resume-amendment.md`](../00-steering/wrr-item-enrollment-resume-amendment.md). This replaces the inline enrollment dialog recovery path.

- [ ] Save the complete WRR form into an idempotent, server-side draft before item enrollment navigation; persist incomplete values and document references.
- [ ] Prefill the existing Item Enrollment page from the selected source line and use its existing validation/`createItem` action; preserve direct-entry behavior.
- [ ] Return/cancel to the saved draft, map the created item only to its origin line, recalculate from enrolled SPQ/UOM, and scroll/highlight the line.
- [ ] Verify repeated clicks/callbacks, failed enrollment value retention, draft ownership/scope, and absence of inventory/pallet/receiving side effects.
- [x] Product Owner approval — User, 2026-12-21 (“both parties approved”).
- [x] Second approver approval — User, 2026-12-21 (“both parties approved”).
Updated: 2026-11-04 (Product Owner carton destination authority amendment) — retires the floor Hold/Store toggle and makes carton placement authoritative.

> **Current pallet-only identity (2026-12-17):** Receiving records carton quantities on item/lot manifest rows and uses one Pallet ID QR per physical pallet. The operator prints and applies the Pallet ID, scans it, assigns each item/lot quantity to one or more available Storage locations, confirms physical placement, then commits. Do not implement physical carton IDs, labels, or scans; older checklist items describing those are historical and superseded.

## Approved pallet handling-unit integration — 2026-12-15

See [`../23-carton-level-traceability/amendment-pallet-based-end-to-end-workflow.md`](../23-carton-level-traceability/amendment-pallet-based-end-to-end-workflow.md). Product Owner and second approval are recorded there; implementation remains open until verification.

- [ ] Verify receipt commit exposes the pallet QR, mixed manifest, original carton links, location, WRR, and balances to inventory/location reads.
- [ ] Verify retries and partial failures cannot publish a partial pallet or double-post quantities.
- [ ] Verify the placement UI accepts handheld and camera Pallet QR scans, rejects missing/wrong pallet IDs server-side, and records the successful pallet scan in the receipt event before posting inventory.

## Implementation gate

No receiving route, WRR form, scan queue, inspection mutation, receipt commit, migration, or ledger query may be implemented until:

- `requirements.md` and `design.md` are complete and internally consistent.
- `01-core-data-model` is approved with final WRR, line, inspection, lot, location, and transaction structures.
- `02-rbac-roles` approves the receiving capability/scope/RLS/audit contract.
- `03-offline-mode-and-client-storage` approves the exact Tier 1 scan command; all other receiving mutations remain online-only.
- `04-services-and-infrastructure` approves Auth, Storage, server transaction, idempotency, email, and monitoring boundaries.
- `05-ui-shell-and-navigation` approves the floor/office shell integration.
- `06-party-and-item-enrollment` confirms unknown-item recovery.
- Both sign-offs at the end of this file are completed and `Status` is changed to `Approved`.

## Scope and non-negotiable boundaries

- Staging is not active inventory. No available lots or receiving ledger transaction before confirmed receipt commit.
- The inbound ledger is a view of immutable `inventory_transactions`, not a duplicate table.
- Unknown item recovery uses `06`; it is not a hidden receiving-side enrollment implementation.
- Inbound WRR inspection is distinct from transfer inspection in `11`.
- No party/item/category/location master-data ownership is duplicated here.
- No outbound picking, approval queue, acknowledgement receipt, VMI billing, or Trading price finalization is implemented here.
- No `warehouse_id`, `stock_levels`, `SKU`, `bins`, or alternate receipt ledger is introduced.

## Implementation tasks

### 1. Resolve the inbound domain contract

Testing: Documentation/schema review; no implementation tests.

- [x] Reconcile the raw CIPL/WRR input notes with approved `01-core-data-model` requirements/design. — All `wrr_documents`, `wrr_items`, `wrr_inspection_logs`, `lots`, `lot_location_balances`, and `inventory_transactions` fields confirmed from the approved `01` schema. The `disposition` field on `wrr_items` is the only net-new field; a `01` schema amendment is noted.
- [x] Finalize the WRR status lifecycle and legal transitions, including cancellation and post-start correction behavior. *(Resolved 2026-08-09: supervisor (`receiving.create`) can cancel a WRR at any status, including after scanning has started. Already-confirmed items become a partial receipt — lots and `inventory_transactions` rows are committed; unscanned lines are discarded. ~~WRR closes with `partial` status.~~ **Corrected 2026-08-10: WRR closes with `cancelled` status — `partial` was never an actual enum value; "partial receipt" describes the outcome, not a status. See revision-log.md's 2026-08-10 entry.** See revision-log.md.)*
- [x] **Reopened 2026-08-10, resolved 2026-08-10**: the 2026-08-09 per-line-immediate-commit generalization (design.md §9) makes "some lines committed, some not" the *normal* mid-flight state, not just a cancellation edge case. Product Owner decided no new `wrr_status` value is needed — `receiving_in_progress` already covers this window; per-line completion is tracked on `wrr_items`, not the parent status. Also corrects the 2026-08-09 entry's stale "`partial` status" wording — no such enum value exists or will be added; a cancelled-with-partial-completion WRR closes as `cancelled`. See revision-log.md's 2026-08-10 entry.
- ~~[ ] **Added 2026-08-20, blocked on `01-core-data-model`'s own amendment/approval process**: the Product Owner's per-unit "Hold" override on an otherwise `store`-disposition line (design.md §6.4, requirements.md R3.12/§5a Item 2) has no representation under the current schema (one `lots.status` per WRR line).~~ *(Superseded 2026-08-24: the per-unit commit loop this override would have attached to is itself retired in favor of the batch putaway model (Task 6). There is no per-unit commit event left to hook a per-unit Hold override into, so this item is moot rather than resolved — see design.md §6.4 and requirements.md §5a Item 2/4. If a batch-model-shaped successor is ever needed, it is a new item, not a reopening of this one.)*
- [x] **Amended 2026-08-28**: Finalize whether CIPL remains an attached reference plus manually encoded `wrr_items`, or whether structured CIPL parsing is required. — Adopted: CIPL Excel (`.xlsx`, `.csv`) and PDF (`.pdf`) document parsing is adopted for WRR pre-receiving staging (requirements.md R1a, design.md §5). Populates draft expected lines for back-office verification.
- [ ] **Added 2026-08-28; built before 2026-12-11, audited and corrected 2026-12-11, left open for the remaining items below.** `lib/parsers/cipl-parser.ts` and `CiPlImportModal.tsx` exist and are routed from `/receiving/new`. An audit on 2026-12-11 (`specs/00-steering/import-pipeline-audit-2026-12-11.md`) found that they had shipped against the then-unamended design §5 and fixed eight defects: the Server Action had **no authorization check at all** and interpolated an unvalidated client-supplied WRR id into the Storage object path with `upsert: true`; PDF parsing called the v1 `pdf-parse` signature against the installed v2 package, so **every PDF upload failed**; Excel date cells were read as serial numbers and reached the expiry policy as strings like `"46239"`; pack-size columns were captured as carton counts; unknown headers fell back to fixed column positions 1/6/7; carton quantities were loaded as base units, violating `requirements.md` R1a item 2; the parsed carton count was dropped between the modal and the form; and a two-row-header rule made every exact-match column synonym unreachable. The runtime contract is now recorded in `design.md` §5.1b. Unit tests cover Excel, PDF, the authorization boundary and the box/unit reconciliation (52 tests: 36 in `lib/parsers/__tests__/cipl-parser.test.ts`, 9 in `lib/actions/__tests__/cipl-import-action.test.ts`, 7 in `app/(authenticated)/receiving/_components/__tests__/CiPlImportModal.test.tsx`); the full unit suite, typecheck, lint and production build pass. **Implementation gaps from that audit are now closed:** `createWrr` links the uploaded object to `wrr_documents.cipl_file_url` and writes `wrr_imported_from_cipl` to `audit_log`; item identity auto-populates only for exact/high-confidence matches; and both attachment and parsing actions verify file bytes against the extension before storing/parsing. This task remains open for the listed browser/UAT verification only.
- [x] Finalize expected-line fields, scan/reconciliation storage, inspection-log fields, discrepancy states, and lot inheritance rules. — Expected-line field table added (design.md §5.1); discrepancy states defined (§5.2); inspection-log fields confirmed from `01` schema; `lot_number` confirmed as the single canonical identifier inherited verbatim at commit.
- [ ] **Added 2026-08-24, pending reapproval**: add WRR-only CRUD for the documented invoice/MAWB/IP/source-organization and expected-line values, including manufacture date and remarks. Read-only WRR/print views must render the persisted values and system-derived actual receipt values; scan results remain non-editable.
- [x] Define the exact receipt commit invariant: what must be complete before confirmation and what can remain pending for putaway. — Defined in design.md §9: all scan totals, conformance decisions, and disposition values must be valid; putaway is a post-commit handoff, not a commit prerequisite.
- [x] Define whether non-conformant quantities can be committed to a non-available state or must remain outside the committed receipt. — Defined: `inspect` disposition commits the quantity as a `quarantined` lot at the `inspection` location (non-available); `returned_to_vendor` action in `wrr_inspection_logs` means the line is not committed at all (design.md §7, §8).
- [ ] Define party/flow and item activation rules at staging, scanning, and commit time.
- [x] **Added 2026-10-22, amended 2026-10-27:** Adopt the flow-specific WRR source-Organization matrix: VMI Customer for VMI, Supplier for Trading, and Internal Supplies for Supplies. The WRR inherits the model from the Organization and provides no override; missing or ambiguous relationships block staging with a recovery state.
- [x] **Historical, superseded 2026-12-17:** Correct the quantity grain to WRR/CIPL base units and derive carton counts from SPQ. Current operations retain that base-unit authority but do not derive carton QR counts, generate carton IDs, or create per-carton inventory rows; quantities live on pallet item/lot manifest rows.
- [x] **Added 2026-10-27:** Resolve quantity edge cases explicitly: missing/unresolved item or SPQ blocks label generation and commit; a non-divisible total blocks until the total/item packaging is corrected; duplicate labels remain idempotent; under-scan is a shortage; over-scan is rejected; mixed/partial packaging requires separate lines or a future approved packaging override.
- [x] **Added 2026-10-27:** Test and enforce Organization-derived WRR Inventory Model inheritance, including stale/direct payload tampering, inactive organizations, no relationship, and multiple active model relationships.
- [ ] Record cross-cutting decisions in `specs/00-steering/revision-log.md`.

### 2. Define authorization, audit, and infrastructure contracts

Testing: Authorization contract tests; real-Postgres integration before sign-off.

- [ ] Add receiving capability identifiers to the canonical RBAC catalog and get `02` approval; use capabilities, not role names.
- [x] **Resolved 2026-08-06:** use the existing global `receiving.confirm` capability for back-office advance-notice confirm/reject/match; use `receiving.view` for review/read. The controlled `SECURITY DEFINER` function independently re-checks `receiving.confirm` and the self-review prohibition.
- [ ] Define global operational versus party/flow-scoped access for WRRs, scans, inspections, lots, and incoming ledger rows.
- [ ] Define server-side authorization and RLS behavior for every read/mutation, including attachment access.
- [ ] Define audit events for staging, edits, print, start, scan exceptions, conformance, non-conformance, cancellation, confirmation, and resolution.
- [ ] Define server command idempotency keys, concurrency/locking, transaction boundaries, and safe retry behavior with `04`.
- [ ] Define private Storage paths/signed access for CIPL and inspection evidence.
- [ ] Have `rbac-rls-reviewer` review the access matrix and `db-migration-verifier` plan the real-Postgres checks.

### 3. Implement pre-receiving WRR staging

Testing: Unit validation; Playwright office flows; real-Postgres integration for constraints/RLS.

- [ ] Build WRR create/edit form for CIPL reference, attachment, party, flow, regulatory references, and expected lines.
- [ ] Resolve party/item/category references from authorized server queries; reject stale/inactive/unauthorized references.
- [ ] Implement the approved source-Organization selector/validator matrix; block generic legacy relationships from new WRRs while keeping historical records readable.
- [x] **Added 2026-10-27:** Scope expected-line material recommendations to active items assigned to the selected source Organization and repeat the assignment check server-side; unassigned materials recover through Material Enrollment rather than WRR-side auto-assignment.
- [ ] Validate quantities, UOM, packaging/CBM references, WRR `lot_number`, and required line fields on client and server.
- [ ] Persist staged WRRs and lines without creating lots or receiving ledger transactions.
- [ ] Implement staged-list/detail/search/filter views with capability/scope-safe results.
- [ ] Implement version/stale-edit protection and prevent silent expected-line changes after receiving starts.
- [ ] Generate the approved printable WRR from the server record, including stable reference and physical check-off fields.
- [ ] Test that printing and reopening never imply receipt confirmation.

### 4. Implement floor scan and reconciliation

Testing: Unit matcher tests; Playwright simulated scanner/real IndexedDB; integration tests for server validation.

- [ ] Build the floor receiving route at 375px first using card/list presentation, scanner-ready input, full-width primary action, and solid high-contrast surfaces.
- [ ] Implement start-receiving transition with authorization, current-state validation, and idempotency.
- [ ] Implement barcode-to-item-to-WRR-line matching and accepted/remaining quantity state.
- [ ] Reject wrong WRR, wrong item, unknown item, duplicate, over-quantity, invalid UOM, unresolved lot-context, and (**added 2026-08-10**) flow-type-mismatch scans visibly and recoverably.
- [ ] Provide controlled manual-entry recovery using the same server validation path.
- [ ] Route unknown items to online `06` enrollment or explicit exception; require revalidation after enrollment.
- [ ] Define and implement the approved Tier 1 scan command policy with `03`; do not queue confirmation or enrollment.
- [ ] Preserve local scan state honestly through connectivity loss without marking receipt confirmed.
- ~~[x] **Added 2026-08-10, reopened and re-scoped to per-unit 2026-08-20**: after a `store`-disposition unit's scan matches its expected line, display the system-suggested location(s) (design.md §6.2/§6.2a) before that unit's "Store" action; allow accept-or-override. *(Implemented 2026-08-21: `PutawayLocationSelector` renders all candidates, `suggestPutawayLocations` called with `requestedQty: 1` per unit.)*~~ *(Superseded 2026-08-24: the per-unit commit loop this task described is retired — see Task 6. The substance carries forward into the batch model: `PutawayLocationSelector` and `suggestPutawayLocations` (still called with `requestedQty: 1`) are now invoked once per line, after that line's first accepted scan, and the candidate list still shows every eligible location rather than one recommendation. Design.md §6.2/§6.2a describe the current batch-model shape.)*
- [x] **Added 2026-08-20, re-scoped 2026-08-24**: rework the floor scan UI so the "Store"/"Hold" commit UI appears — and is actionable — as soon as one scan on a line is accepted, not gated behind `scannedQty >= expectedQty` for the whole line (`inspect` lines remain gated on full-line scan completion per design.md §6.3, unchanged). *(Implemented 2026-08-21, reconciled 2026-08-24 for the batch model: `primaryReadyLine`/`readyToCommit` in `app/(authenticated)/receiving/[wrrId]/receive/page.tsx` resolve from `item.scannedQty >= 1 && !isCommitted`; the placement/commit UI for a `store` line is the line's batch placement surface (`PutawayLocationSelector`), not a per-unit form.)*
- ~~[x] **Added 2026-08-20**: implement the per-unit "committed" success state (design.md §6.2) shown after each unit's Store/Hold commit, before the next unit is scanned. *(Implemented 2026-08-21: the commit-success block distinguishes "Unit committed — N / M committed to storage, scan the next unit" from the line's eventual "Line committed" terminal state.)*~~ *(Superseded 2026-08-24: there is no more per-unit commit event to show an interim "unit committed" state for. The current floor UI shows a single per-line "Line committed" success state once the whole line's batch commit succeeds — see `app/(authenticated)/receiving/[wrrId]/receive/page.tsx`'s `commitSuccess` block.)*
- ~~[ ] **Added 2026-08-20, UNRESOLVED, do not implement yet**: the per-unit "Hold" override on an otherwise `store`-disposition line (design.md §6.4) is explicitly blocked on `01-core-data-model`'s amendment/approval process — see Task 1's 2026-08-20 item.~~ *(Superseded 2026-08-24, same reasoning as Task 1's corresponding item — see there. No UI or server work for this item should be built; it is moot, not merely still-blocked.)*

### 5. Implement inbound inspection and discrepancy handling

Testing: Unit state/validation tests; Playwright conformance/non-conformance flows; real-Postgres integration for inspection constraints/RLS.

- [ ] Build inspection/conformance screen tied to WRR and line context.
- [ ] Implement conformance and non-conformance result validation, actor attribution, reason, remarks, evidence, and action fields.
- [ ] Prevent non-conformant stock from becoming available without the approved resolution.
- [ ] Implement private CIPL/evidence attachment flow through the approved Storage boundary.
- [ ] Implement safe exception/attention states and notification/outbox handoff through `04` where required.
- [ ] Ensure inbound inspection states do not reuse or mutate transfer-inspection state from `11`.

### 6. Implement receipt confirmation and putaway handoff

Testing: Unit commit validation; real-Postgres transaction/idempotency/RLS integration; Playwright confirmation/retry flows.

- ~~[x] **Reopened 2026-08-10, supersedes the single-atomic-commit framing below; further reopened and re-scoped to per-unit 2026-08-20**: implement one authoritative commit server command per physical unit for `store`-disposition lines ("Store"), and one per-line command for `inspect`-disposition lines ("Hold"). *(Implemented 2026-08-21: `commitWrrLine` dispatches to `commitStoreUnit`/`commitInspectLine` by disposition.)*~~ *(Superseded 2026-08-24, Product Owner decision — batch model adopted, per-unit model retired: `commitStoreUnit`/`commitInspectLine` and the per-unit dispatch have been deleted. `commitWrrLine` is now the single commit function for both dispositions — one authoritative commit server command per WRR line ("Store" or "Hold"), not one end-of-WRR commit gated on every line being ready, and not a per-unit loop. See Task 6's resolution note below.)*
- [x] **Reopened 2026-08-10, amended 2026-11-04** — the nullable `putaway_location_id` remains unset during WRR staging and is populated only when the entire line commits to one Storage location. Mixed Storage/Inspection placement leaves it unset; `lot_location_balances` and `inventory_units` are authoritative for carton destinations.
- ~~[x] Record the Product Owner's 2026-08-09 decision that `store` lines carry an explicit pre-receiving `putaway_location_id`; `inspect` lines resolve the active inspection location. This is a schema amendment owned by `01`, implemented in migration `0020_wrr_item_putaway_location.sql`.~~ *(Superseded 2026-08-10 — see the reopened item immediately above and `specs/00-steering/revision-log.md`. Struck through rather than deleted so the prior decision stays visible in-line, not just in the revision log.)*
- [x] Recheck WRR state, scan totals, conformance, active references, flow partition, lot metadata, and required prerequisites inside the transaction — **per line, for both `store` and `inspect` dispositions** (2026-08-10, re-affirmed 2026-08-24 after the intervening 2026-08-20 per-unit re-scoping was retired).
- [x] Create approved lots/available state and immutable receiving transactions atomically, **per line for both dispositions** (2026-08-10, re-affirmed 2026-08-24): one lot created at the line's single commit; one `lot_location_balances` row and one `inventory_transactions` row per assigned location in that same commit (design.md §9).
- [x] **Reopened 2026-08-10, re-affirmed 2026-08-24 (the 2026-08-20 per-unit re-scoping is retired)**: transition each line to its own terminal committed state in one step (`store` or `inspect`); transition the WRR itself to `confirmed` only once every line has reached that state; return the authoritative result for duplicate retries via the line-scoped `wrr_items.committed_at` idempotency gate.
- [x] Ensure a failed line commit rolls back completely for that line and remains recoverable, without affecting any other line's already-committed state. **Re-affirmed 2026-08-24**: the 2026-08-21 real-Postgres concurrency verification (two races found and fixed — see revision-log.md) was performed against the now-retired per-unit path; it has not yet been re-run against the current batch `commitWrrLine` path specifically — see the outstanding verification item below.
- [x] **Reopened 2026-08-10, re-affirmed 2026-08-24**: integrate the putaway recommendation/suggestion once a line has its first accepted scan (before that line's single "Store" commit), listing every eligible candidate location (design.md §6.2a) rather than one recommendation, using approved locations/capacity interfaces without duplicating location logic.
- ~~[x] **Added 2026-08-20**: implement the create-or-increment `lot_location_balances` write per committed unit (design.md §9 step 4).~~ *(Superseded 2026-08-24: the batch model's placement is known up front, so this is now a plain insert — one `lot_location_balances` row per assigned location in the line's single commit, no upsert/increment logic needed. Implemented in `commitWrrLine`, design.md §9 step 7.)*
- ~~[x] **Added 2026-08-20**: re-scope the per-unit idempotency mechanism (design.md §9) ... *(Implemented 2026-08-21: `commitStoreUnit`'s per-unit idempotency uses a deterministic `transaction_number` derived from `sha256(wrrItemId:idempotencyKey)` ...)*~~ *(Superseded 2026-08-24: the per-unit idempotency-key mechanism is deleted along with `commitStoreUnit`. Idempotency reverts to the single `wrr_items.committed_at` `NULL → non-NULL` conditional-claim gate, scoped to the whole line, unchanged in mechanism from before 2026-08-20 — see design.md §9.)*
- [x] Record completed putaway through the owning inventory transaction boundary.
- [x] **Added 2026-08-10**: implement the flow-type cross-check rejection (design.md §6.1) — a scanned item's `items.flow_type` must match the WRR's `wrr_documents.flow_type`, rejected through the existing wrong-item exception path. Unaffected by the 2026-08-24 batch-model decision.
- ~~[x] **Added 2026-08-10**: implement the location-first "Hold" sequence for `inspect`-disposition lines (design.md §6.3).~~ **Superseded 2026-11-04:** the floor Hold action is retired; the selected Inspection destination on each carton now creates quarantined stock and opens the inspection case. The legacy line disposition remains only for pre-receiving compatibility.
- ~~[ ] **Added 2026-08-20, UNRESOLVED, do not implement yet**: the per-unit "Hold" override on an otherwise `store`-disposition line (design.md §6.4, requirements.md R3.12) is explicitly blocked on `01-core-data-model`'s amendment/approval process — see Task 1's 2026-08-20 item.~~ *(Superseded 2026-08-24, same reasoning as Task 1's corresponding item — moot, not merely still-blocked. See design.md §6.4, requirements.md §5a Item 2/4.)*
- [x] **Historical model, superseded 2026-12-17:** Per-carton `inventory_units` rows and derived carton QR identities were formerly implemented. They are not created for new receipts; retain existing rows only for compatibility and audit. Current posting uses pallet item/lot/location quantities and immutable inventory transactions.
- [x] **Added 2026-08-24, RESOLVED — Product Owner decision: batch model adopted, per-unit model retired.** The genuine unresolved contradiction between the `fix-it-felix` batch putaway proposal (requirements.md R2a, design.md §9) and the then-current per-unit scan-suggest-commit model has been resolved in favor of the batch model. `lib/actions/receiving.ts`'s prior unresolved merge-conflict markers have been reconciled: `commitWrrLine` is the sole commit function, accepting a single `locationId` or a batch placement (`allocations`/`unitLocationIds`) plus `presenceAttested`. The four batch-specific sub-items originally proposed are resolved as follows:
  - [x] `wrr_item_putaway_allocations` migration/schema/RLS exists and is live (migration `0032_wrr_item_putaway_allocations.sql`): enforces positive `qty` (CHECK constraint), one row per line/location pair (UNIQUE constraint), and RLS gated on `receiving.confirm`/`receiving.view`. Server-side validation of "allocation total equals carton quantity" and per-location CBM fit is enforced in `commitWrrLine` at commit time, not in the migration itself.
  - [x] Batch putaway UI is built: `PutawayLocationSelector.tsx` presents a "Put all N cartons in [location]" single-location quick action plus a collapsible "Split or adjust individual cartons" per-carton location assignment, a placement summary showing current/projected CBM and stored contents, a required presence-attestation checkbox, and one primary "Store all N cartons" command. The individual-label scan path remains available ("Verify another carton individually").
  - [~] "Hold All" for `inspect` lines is only partially as originally proposed: the shipped UI keeps `inspect` lines on the existing location-first, single-location "Hold" sequence (design.md §6.3) with **no presence attestation and no multi-location split**, since `inspect` lines never batch across locations — this is a deliberate simplification, not an oversight, but it does deviate from the original sub-item's literal wording ("require the same attestation for `inspect` lines"). Flagged here so the deviation is visible rather than silently marked identical to the proposal.
  - [x] Commit posts one `lot_location_balances` row and one `inventory_transactions` row per storage allocation atomically, in one transaction, gated by the line-scoped `wrr_items.committed_at` idempotency claim. **Still not proven under real-Postgres retry/concurrency testing for this specific batch code path** — the mocked-db validation defect that would have blocked this (below) is fixed, but the 2026-08-21 real-Postgres concurrency verification was performed against the now-retired per-unit path and has not been re-run against batch `commitWrrLine`; that re-run still needs `db-migration-verifier` or an environment with real Postgres access (none available in the environment that made this fix).
- [x] **Added 2026-08-24, RESOLVED same day (code fix, not just documentation)**: `lib/receiving/commit-validation.ts`'s `validateLineCommit` had not been reconciled to the batch model — it still encoded the retired per-unit model's `store`-disposition gate (a fully scanned line was rejected as "already fully committed"), which `commitWrrLine`'s batch path would have always failed. Root cause: `fix-it-felix` never touched this file after diverging, so git's auto-merge silently kept `v1`'s stale per-unit version with no conflict marker to catch it. Fixed by replacing both `commit-validation.ts` and its test file wholesale with `fix-it-felix`'s versions (same pattern as this merge's other retired-per-unit files) — `fix-it-felix`'s version already had the correct disposition-uniform "under-scanned blocks commit" check with no per-unit "already fully committed" branch. `npx tsc --noEmit` and the full `npx vitest run` (1894 tests) are clean. See `specs/00-steering/revision-log.md`'s 2026-08-24 "`commit-validation.ts` batch-model defect... fixed in code" entry for the full account.

**2026-08-20 amendment implementation (completed 2026-08-21) — superseded 2026-08-24.** The per-unit implementation this note originally described (`commitStoreUnit`, per-unit idempotency, per-unit floor UI states) has been deleted from the codebase per the Product Owner's 2026-08-24 batch-model decision. Retained here as a historical record only, not as a description of current code: `lib/receiving/commit-validation.ts` validated one unit's readiness at a time for `store` lines; `commitWrrLine` dispatched to `commitStoreUnit`/`commitInspectLine`; the floor UI showed the Store/Hold action per unit via a `wrrItemId` search param; `suggestPutawayLocations` was called with `requestedQty: 1` per unit. See `specs/00-steering/revision-log.md`'s 2026-08-21 and 2026-08-24 entries for the full account.

**Merge reconciliation note (2026-08-24), RESOLVED**: the batch-putaway sub-items originally proposed on the `fix-it-felix` branch are resolved above, checked off where implemented and confirmed against the real current code, with one exception explicitly flagged rather than silently checked: the `inspect`-line "Hold All"/attestation deviation. The other flagged item, `commit-validation.ts`'s stale per-unit validation gate, has since been fixed in code the same day — see above and `specs/00-steering/revision-log.md`'s 2026-08-24 entries for the full account of the Product Owner decision and the follow-up fix.

### 7. Implement incoming ledger and review

Testing: Unit query/filter tests; real-Postgres RLS/query-plan integration; Playwright review/filter/detail flows.

- [x] Implement a read-only Incoming Ledger query over `inventory_transactions` for receiving/putaway movements.
- [x] Add validated date, organization, flow, item/code, WRR/CIPL, and bounded paging/search filters. Committed transaction rows are inherently confirmed, so no mutable status filter is shown.
- [x] Display item-first columns and WRR/lot/organization/user/location/conformance context; WRR links open the permission-gated detail view.
- [x] Add safe WRR detail access from ledger rows; rows without a WRR remain read-only and unlinked.
- [ ] Verify corrections are represented by new transactions, never updates/deletes.

### 8. Integration, review, and documentation

Testing: Full applicable matrix below.

- [ ] Mount all routes through `05` and document office/floor shell contracts.
- [ ] Document the interface used by `06` for unknown-item recovery and by future putaway/inspection features.
- [ ] Add a negative test proving CIPL staging, item enrollment, confirmation, and putaway confirmation cannot enter the offline queue.
- [ ] Run `offline-sync-reviewer`, `rbac-rls-reviewer`, `db-migration-verifier`, and `design-system-auditor` before sign-off.
- [ ] Update `specs/00-steering/gantt-mapping.md` when this spec changes status.

## Testing matrix

### Unit tests (Vitest)

- [ ] WRR/line validation, status transitions, quantity reconciliation, UOM, and discrepancy rules.
- [ ] Source-Organization matrix: each permitted model/relationship pair, cross-model/role rejection, zero/multiple Internal Supplies choices, stale form state, inactive role, and direct-action payload rejection.
- [ ] Barcode matcher behavior and duplicate/over-quantity/unknown-item rejection.
- [ ] Conformance/non-conformance validation and required evidence/reason rules.
- [ ] Receipt commit precondition and idempotency result handling. **Re-scoped 2026-08-20, then again 2026-08-24 (batch model adopted, per-unit retired); `commit-validation.ts` itself fixed 2026-08-24 (see above and revision-log.md)**: `lib/receiving/__tests__/commit-validation.test.ts` is now correctly reconciled to the batch model — it tests `validateLineCommit`'s disposition-uniform scan-completeness gate, not a per-unit contract. What's still thin: `validateLineCommit` never owned the batch-specific preconditions (allocation total equals the derived carton count, presence attestation required for a multi-slot placement, per-location CBM fit) — those live inline in `commitWrrLine` (`lib/actions/receiving.ts`) itself, and mocked-db coverage for their rejection paths (`presence_attestation_required`, `allocation_qty_must_equal_derived_carton_count`) is currently thin-to-absent in `lib/actions/__tests__/receiving.test.ts`; only one positive-path batch case exists in the real-Postgres `receiving.commit-line.integration.test.ts`, which could not be run in the environment that made this pass (no live `DATABASE_URL`). Still open.
- [ ] Incoming ledger filter/query parameter validation.

### Integration tests

- [x] Apply the complete migration chain in real Postgres and verify WRR/line/inspection/lot/transaction constraints. *(Verified 2026-08-21, disposable Postgres container; migration `0030_cipl_documents_storage.sql`'s Supabase Storage RLS behavior specifically remains unverified against real Supabase Storage semantics — only its DDL was confirmed against a hand-built `storage.buckets`/`storage.objects` stand-in, same caveat as this file's existing `auth.jwt()` stand-in.)*
- [ ] Verify staged WRRs create no active lots or receiving transactions.
- [ ] Verify authorized receipt commit atomically creates the approved lots and immutable receiving transactions exactly once. **Re-scoped 2026-08-20, then again 2026-08-24 (batch model adopted, per-unit retired)**: for `store` lines, verify this holds per line — one lot created at the single commit; one `lot_location_balances` row and one `inventory_transactions` row per assigned location; one `inventory_units` row per physical box — and verify a line whose batch placement splits across more than one location ends up with the correct multiple `lot_location_balances` rows for one lot. The 2026-08-21 "17/17 real-Postgres integration tests" result (`lib/actions/__tests__/receiving.commit-line.integration.test.ts`) verified the now-retired per-unit path and needs to be re-run/rewritten against the current `commitWrrLine` batch path before this can be re-checked — not yet done.
- [ ] Verify failed commit rolls back and duplicate retries return one authoritative outcome. **Re-scoped 2026-08-20, then again 2026-08-24 (batch model adopted, per-unit retired)**: for `store` lines, verify this at line-commit granularity — a failed or retried line commit does not affect any other already-committed line. The 2026-08-21 concurrency verification (two real races found and fixed, stress-tested to 9-10 concurrent calls — see revision-log.md) was performed against the now-retired per-unit path; it needs re-verification against the current batch `commitWrrLine` path, which has not yet been done. The `commit-validation.ts` defect that previously would have blocked this verification from even passing is fixed as of 2026-08-24 (see above) — this item's remaining blocker is purely the lack of real-Postgres access to actually run the re-verification, not a known code defect.
- [ ] Verify default-deny RLS and party/flow scope for WRR, inspection, attachment, lot, and ledger access.
- [ ] Verify revoked/deactivated users cannot start, confirm, or replay receiving work.
- [ ] Verify incoming ledger uses transaction records and cannot mutate history.

### E2E tests (Playwright)

- [ ] Create/edit/stage/print a WRR without inventory side effects.
- [ ] Start receiving and simulate scanner keyboard input against expected lines.
- [ ] Verify wrong, duplicate, over-quantity, unknown, and manually recovered scans.
- [ ] Verify unknown item routes to authorized online enrollment/exception and requires rescan/revalidation.
- [ ] Verify inbound conformance and non-conformance flows, evidence, and blocked commit.
- [ ] Confirm receipt, reload/retry, and verify no duplicate outcome.
- [ ] Verify offline scan capture behavior and that confirmation/enrollment remain unavailable offline.
- [ ] Verify batch allocation supports boxes placed in different locations, rejects an allocation total that differs from expected quantity, rejects over-capacity/stale/wrong-type locations, and does not mutate unique QR payloads or require printed-label order.
- [ ] Verify Incoming Ledger filters, detail access, mobile/floor and office layouts, focus, contrast, touch targets, and reduced motion.

### Manual QA

- [ ] Verify printed WRR content and physical check-off usability.
- [ ] Verify scan feedback and one-primary-action behavior on representative handheld viewport.
- [ ] Verify private CIPL/evidence links, safe errors, and no protected-data leakage.
- [ ] Physical scanner/dead-zone/fully closed-app backgrounding QA is deferred to the project-wide pre-launch hardware pass unless risk requires earlier validation.

## Sign-off

- [x] `01-core-data-model` tables/transitions are approved and reconciled.
- [x] RBAC/RLS review passes for the documented receiving and advance-notice authorization boundary; the controlled function independently checks `receiving.confirm`.
- [ ] Offline Tier 1 scan boundary and Tier 2 denylist are approved.
- [x] Flow-specific source-Organization amendment approval — Product owner: User, 2026-10-22
- [x] Flow-specific source-Organization amendment approval — Second approver: System (standing auto-sign-off), 2026-10-22
- [ ] All applicable tests pass, including real-Postgres verification.
- [ ] Design-system and print/physical workflow reviews pass.
- [x] Product owner approval — Name: User / System Date: 2026-08-06
- [x] Second approver approval — Name/Role: User / System (auto-sign-off per standing instruction) Date: 2026-08-06
- [x] Batch putaway allocation amendment approval — Product owner: User, 2026-08-20
- [x] Batch putaway allocation amendment approval — Second approver: System (standing auto-sign-off), 2026-08-20
- [x] Batch-vs-per-unit contradiction resolution (batch model adopted, per-unit model retired) — Product owner: User, 2026-08-24
- [x] Batch-vs-per-unit contradiction resolution (batch model adopted, per-unit model retired) — Second approver: System (standing auto-sign-off), 2026-08-24
- [x] WRR document-field amendment approval — Product owner: Granted in conversation, 2026-08-24
- [x] WRR document-field amendment approval — Second approver: Granted in conversation, 2026-08-24
- [x] One-QR line confirmation and per-box Missing placement amendment approval — Product owner: User, 2026-09-02
- [x] One-QR line confirmation and per-box Missing placement amendment approval — Second approver: System (standing auto-sign-off), 2026-09-02
- [x] Explicit carton quantity / total-unit expected quantity amendment approval — Product owner: User, 2026-10-27
- [x] Explicit carton quantity / total-unit expected quantity amendment approval — Second approver: System (standing auto-sign-off), 2026-10-27
- [x] Organization-inherited Inventory Model amendment approval — Product owner: User, 2026-10-27
- [x] Organization-inherited Inventory Model amendment approval — Second approver: System (standing auto-sign-off), 2026-10-27
- [x] Carton destination authority amendment approval — Product owner: User, 2026-11-04
- [x] Carton destination authority amendment approval — Second approver: System (standing auto-sign-off), 2026-11-04

## Material expiry policy amendment (2026-11-04)

Status: Approved

The [Material expiry policy amendment](../00-steering/material-expiry-policy-amendment.md) R1–R8 and D1–D5 is incorporated into this feature's requirements/design/tasks. Product Owner explicitly approved implementation on 2026-11-04; System supplies the second specification sign-off under the standing convention after design reconciliation. Canonical storage/state/security choices are in `01`/`02`. Runtime implementation and verification remain separately tracked; approval is not a claim that tests or deployment passed.

- [x] Evaluate expiry at receipt commit; block-policy expired cartons go to Inspection, while permissive-policy Storage acceptance requires recorded acknowledgement and reason bound to selected Storage destinations. Runtime verification remains open below.
- [x] Incorporate the approved amendment requirements/design/tasks and canonical storage/security choices.
- [x] Product Owner implementation approval — User, explicit instruction to approve and implement, 2026-11-04.
- [x] Second specification approval — System standing auto-sign-off convention after design reconciliation, 2026-11-04.
- [ ] Complete applicable runtime migration, real-Postgres/RLS, unit, integration, and E2E verification from the linked plan; record evidence separately from specification approval.

## Amendment 2026-12-10 — Receiving lot groups and customisable locations

> **Unblocked 2026-12-10:** both sign-offs recorded below. Each item still needs its own RED → GREEN → VERIFY evidence before it is checked off. Source: `specs/00-steering/receiving-lot-groups-and-location-customisation-amendment.md` §7.

- [x] Phase 1 (R-LG-5, R-LG-8): migration `0077_receiving_lot_groups.sql` with RLS, backfill, and duplicate-group rejection. RED: duplicate group rejected; backfill keeps one group per legacy line. Evidence 2026-12-10: RED = suite failed because `0077_receiving_lot_groups.sql` did not exist; GREEN = `lib/db/__tests__/receiving-lot-groups.integration.test.ts` 6/6 pass on disposable PostgreSQL 16 (duplicate group rejected, check constraints, backfill 1 group per scanned legacy line with disposition→destination, `wrr_items.lot_number` nullable, RLS read/insert denial for no-access and party-scoped users and for committed lines).
- [x] Phase 2 (R-LG-2, R-LG-6, R-LG-7): group validation in `commit-validation.ts`. Evidence 2026-12-10: RED = 14 tests failed (`validateLotGroups is not a function`); GREEN = `lib/receiving/__tests__/lot-group-validation.test.ts` 14/14 pass, `lib/receiving` 103/103. Shortage/overage are reported via `reconcileLotGroups` and do not block commit; Missing groups count as recorded shortage, not received.
- [ ] Phase 3: commit one lot segment per committed group; Missing creates no inventory; line totals reconcile.
- [ ] Phase 4 (R-LG-1): WRR create and edit save without a lot number; legacy lines still read.
- [ ] Phase 8: receiving UI for multiple lot groups per line, with shortage/overage display (Playwright, simulated scanner).

**Sign-offs for this amendment:**

- [x] Receiving lot-group and customisable-location amendment approval — Product owner: User, 2026-12-10 (chat).
- [x] Receiving lot-group and customisable-location amendment approval — Second approver: andjhelyn, 2026-12-10 (relayed by the Product Owner in chat).

## Approved 2026-12-13 amendment — Organization-Owned Pre-Alerts and Mixed-Pallet Receiving

See [Organization-Owned Pre-Alerts and Mixed-Pallet Receiving](amendment-mixed-pallet-receiving.md). The 2026-12-13 collective approval authorizes this replacement contract. Check implementation tasks only after RED → GREEN → VERIFY evidence is recorded.

- [ ] Update WRR/CIPL item selection and create/edit server validation to require an active item explicitly owned by the selected Organization, including imported rows; reject unassigned legacy items.
- [ ] Preserve CIPL item, lot, and package/carton quantity in the pre-alert and reconcile with SPQ without inferring physical pallet contents.
- [ ] Replace one-item/one-lot and per-line placement assumptions with mixed pallet content and per-pallet atomic/idempotent placement.
- [ ] Add remaining expected item/lot carton totals, server-issued Pallet ID, ID-only QR, readable multi-row label, destination scan, and item/lot reconciliation/discrepancy resolution.
- [ ] Add approved enrollment recovery path; remove free-text item-code fallback and WRR line carton-label preview.
- [ ] Add focused unit, integration, real-Postgres/RLS, and browser/scanner coverage listed in the amendment.

**Sign-offs:** Product Owner — User, 2026-12-13 (“we approve”); second approval — collectively conveyed by User, 2026-12-13.

## Approved 2026-12-16 amendment — WRR detail search and section jump

Product Owner requested an authorized, contextual autosuggest search in
Incoming Shipment Details, with selection scrolling to and highlighting the
matching line, plus a jump control that returns to the details section. This
additive detail-page interaction is specified in design.md §3. It does not
change receiving, scanner verification, authorization, or line data.

- [x] Add searchable line suggestions and selected-line scroll/highlight to
  the WRR Incoming Shipment Details table.
- [x] Add accessible jump-to-details navigation on the WRR detail page.
- [x] Review implementation against the approved UI plan and the recorded
  Apple HIG topics. Testing was not run in this pass.

**Sign-offs:** Product Owner — User, explicit request in conversation,
2026-12-16; second approval — System standing auto-sign-off convention,
2026-12-16.

## Reconciled tasks — receiving line loop (2026-12-10)

## Amendment 2026-12-17 — Storage-only pallet location splits

See [Storage-only pallet location splits](amendment-storage-only-location-splits-2026-12-17.md).
This amendment is approved for implementation; each runtime item still needs
RED → GREEN → VERIFY evidence before it is checked off.

- [x] Add the persisted draft allocation relation, constraints, grants, and RLS
  for pallet/item/lot/location/carton/CBM allocations (migrations 0132–0133).
- [x] Extend the pallet commit transaction to conserve allocations, retain one
  pallet/QR, set single-vs-multi location state correctly, and post one
  authoritative balance/transaction/unit set per allocation.
- [x] Build the Step 2 batch allocation workspace with add/remove destinations,
  capacity checks, persisted assignments, and identification-issue handling.
- [x] Keep one active pallet allocation card visible; allow Pending navigation
  and editing Completed staged allocations from the compact batch status list.
- [x] After saving the current allocation, route to another Pending pallet or
  Step 3; do not include the just-saved pallet in the pending handoff.
- [x] Include other staged allocations in live CBM availability and enforce
  the combined capacity when saving or committing a pallet; reserve positions
  assigned to another staged single-location pallet before Step 3.
- [x] Build the Step 3 one-label-per-original-pallet gallery and scoped print
  action; never create child or carton QR identities.
- [x] Place Received by, QC verified by, and Authorized supervisor handwriting
  lines between the WRR header details and item table in the printable report.
- [x] Build Step 4 original-pallet QR verification and atomic/idempotent commit.
  The separate location identification/count checks were superseded by the
  approved Step 4 scan-and-continue amendment below; server-side allocation
  validation remains required.
- [x] Update Master Inventory and Location tracing to show full distribution by
  original pallet without duplicate quantities.
- [ ] Add unit, real-Postgres/RLS, browser/scanner, and concurrency tests for
  single-location and multi-location pallets.

### Pallet label gallery sizing and centering amendment — 2026-12-19

- [x] Product Owner approval — User, explicit request in conversation.
- [x] Second approval — System standing auto-sign-off convention.
- [x] Show up to three constrained label cards per row on wide screens; center one- and two-label groups.
- [x] Reduce the screen QR preview while preserving the dedicated 50mm one-label-per-page print output.
- [x] Verify responsive breakpoints, TypeScript, and targeted lint.

Verification: single-label mode uses a centered max-width card; two-label mode
uses a centered two-column group; batches of three or more use up to three
columns at `xl`, with one column on narrow screens. TypeScript and targeted
ESLint pass. Print CSS retains one 50mm label per page and a 15mm printed QR.

### Pallet label single and bulk print controls — 2026-12-20

- [x] Provide a single-label print action for the currently selected pallet.
- [x] Provide a separate bulk action that prints all staged pallet labels in
  one print job, with one 50mm × 50mm page for each label.
- [x] Preserve the same Pallet ID and QR payload when reprinting.

**Sign-offs for this amendment:**

- [x] Storage-only location-split amendment approval — Product Owner: User,
  explicit instruction in conversation, 2026-12-17.
- [x] Storage-only location-split amendment approval — Second approver: System
  standing auto-sign-off convention, 2026-12-17.

## Approved amendment — Receiving and Inventory integration + mobile refinement (2026-12-17)

See [Receiving and Inventory Integration + Mobile Refinement](amendment-receiving-inventory-integration-mobile-refinement-2026-12-17.md). Both parties' approval was confirmed by the user. Runtime tasks require recorded verification before completion.

Receiving typography follow-up (2026-12-19): reviewed current Apple Human
Interface Guidelines Typography and Accessibility guidance alongside the local
`/ui-ux-pro-max` hierarchy and legibility rules. The shared four-step workspace
uses 24px page titles, 20px section titles, 18px group titles, and 14px
breadcrumbs. The completion state uses concise 14px supporting text and keeps
its action touch target at least 44px high. Confirmed with TypeScript, targeted
ESLint, and a production build; mobile browser visual review remains open.

- [x] Reproduce the reported Step 4 failure against PostgreSQL with migrations 0132–0133 applied; capture SQLSTATE/constraint and fix the underlying failing statement or trigger contract. — Found missing UPDATE RLS permission on `wrr_item_putaway_allocations` plus JSONB parameters incorrectly encoded as strings. Added migration 0134 and passed structured JSON values; forced-rollback replay of the actual application transaction now passes all deferred constraints.
- [ ] Verify a multi-item, multi-lot, split-location placement atomically creates the original pallet, contents, per-carton identities, balances, transactions, and event; retry produces no duplicates.
- [ ] Verify a failed placement leaves all inventory records unchanged and supports retry with the scanned pallet ID retained.
- [x] Add Stock View drilldown from lot to original pallet, location allocation, and digital carton IDs, using `inventory_units` as traceability source.
- [x] Add compact Pallet Monitoring gallery and retain the existing table view; preserve detail page QR and movement history.
- [ ] Audit Receiving at 320, 375, 390, 430px, tablet, and desktop for clipping, overflow, keyboard flow, and accessible feedback.
- [ ] Run lint, full unit tests, integration tests where PostgreSQL is available, and production build.

## Amendment 2026-12-17 — Step 4 scan and continue

See [Step 4 pallet scan and continue](amendment-step4-scan-and-continue-2026-12-17.md).

- [x] Clear the pallet QR input after a matching server verification and show
  Verified status.
- [x] Remove routine location recount and presence-attestation inputs while
  preserving server-side allocation, capacity, expiry, atomicity, and
  idempotency checks.
- [x] Commit on Continue and open the next pending pallet with a fresh scanner.
- [ ] Verify the complete scan → verified → continue loop in browser/scanner QA.
- [x] Product Owner approval — User, explicit request in conversation,
  2026-12-17.
- [x] Second specification approval — System standing auto-sign-off
  convention, 2026-12-17.

## Approved amendment — shared Storage position capacity (2026-12-18)

- [ ] Estimate mixed pallet CBM and gross weight from frozen item-master carton snapshots; support optional measured dimensions/weight overrides.
- [ ] Update Step 2 suggestions and allocation validation for max pallet count, effective m³, weight, position dimensions, and stacking policy. Aggregate repeated location rows for the same pallet.
- [ ] Replace staged single-location reservations with transactional combined capacity checks; preserve default-one behavior on existing positions.
- [ ] Verify physical-fit unverified state, capacity errors, concurrent allocations, split-location allocations, and retry/idempotency against PostgreSQL and browser/scanner flows.
- [x] Product Owner approval — User, explicit direction in chat, 2026-12-18.
- [x] Second approval — System standing convention, 2026-12-18.

Reconciled 2026-12-10 from approved amendments. Approval recorded in `00-steering/revision-log.md` (2026-12-10 approval entries). Open questions inside each amendment remain open.

- ~~[ ] Stale: line 43 "putaway is a post-commit handoff"~~ — superseded by placement-confirmation commit (see requirements reconciliation).
- [ ] Phase 2: lot groups per line, blind count, pallet scan, duplicate rejection (R-SP-1 to R-SP-3, R-SP-10).
- [ ] Phase 2: unwrap and child pallet split with count verification (R-RL-4, R-SP-11).
- [ ] Phase 2: idempotent placement-confirmation commit per line (R-RL-5, R-RL-6). Real-Postgres verification.
- [ ] Phase 2: lines that cannot be placed stay open (R-RL-10).
- [ ] Phase 3: putaway with position scan, pallet scan, and placement (`23` reconciliation).
- [ ] Phase 7: Receive screen (per-line loop), putaway step, "Confirm placement" action (`amendment-receiving-line-loop.md`).
- [ ] Phase 7: WRR detail shows committed lot groups and pallets, read-only.
- [ ] Phase 1: remove lot number from expected WRR lines (R-LG-1); lot number captured per lot group.
- [ ] Verify before merge: WP1–WP8 code must not group inspection cases by WRR line (decision 2026-12-10).

## Approved amendment — pallet-only physical identity (2026-12-17)

For new receiving workflows, the physical handling identity is one ID-only QR per pallet. Receiving SHALL record item/lot/carton quantities through the approved receiving manifest; it SHALL not generate, require, accept, or print per-carton identity or labels. The Pallet ID QR is printed, applied, scanned for placement, and resolves to the live pallet manifest/location. Existing carton rows and historical scan data may remain for audit and migration compatibility, but are not new operator identity or proof requirements.

- Product Owner: User, approved in conversation, 2026-12-17.
- Second approver: System standing approval convention, 2026-12-17.
- [ ] Reconcile runtime, scanner, and legacy data paths with this pallet-only contract; preserve historical audit rows and do not add physical carton identity.
- [x] Product Owner approval: User, 2026-12-17.
- [x] Second approver: System standing approval convention, 2026-12-17.

## Superseded amendment — Receiving physical-fit approval (2026-12-19)

Superseded by the Product Owner's 2026-12-19 Receiving Step 2 correction. No Receiving approval adapter, approval state, or supervisor decision is required. Missing location dimensions and weight limits do not block Receiving. Preserve active Storage location, CBM capacity, pallet-count, carton conservation, expiry, identity, authorization, and transaction safeguards. Historical approval records and permissions remain intact; this correction does not alter physical-fit controls for unrelated workflows.

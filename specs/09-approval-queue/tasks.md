# Approval Queue — Implementation Plan

## Approved amendment — Pick List approvals do not expire (2026-12-26)

Status: Approved. Product Owner approval: User, explicit instruction in
conversation, 2026-12-26. Second approval: System standing technical approval
convention, 2026-12-26.

- [x] Permit NULL `approval_requests.expiry_at` while preserving expiry for
      other request types.
- [x] Keep pending Pick List initial and dispatch reviews visible/actionable
      regardless of age; keep unrelated approval expiry behavior unchanged.
- [x] Remove reservation TTL enforcement and scheduled cleanup for Pick List
      commitments without changing existing inventory or movement history.
- [ ] Verify active, long-lived Pick List reservations remain dispatchable
      after Supervisor approval.

## Approved amendment — pending counts on approval categories (2026-12-26)

Status: Approved. Product Owner approval: User, explicit request,
2026-12-26. Second approval: System standing technical approval convention,
2026-12-26.

- [x] Count unexpired, undeleted pending requests by Picking, Dispatch, and
      Other categories under the current reviewer access scope.
- [x] Show compact badges beside nonzero category counts and preserve tab
      navigation and active-category styling.
- [x] Verify category mapping, zero-count omission, responsive layout, and
      refreshed counts after queue decisions.
- [x] Record the Apple HIG Tab bars and Notifications review.

Status: Approved

## Approved amendment — direct Pick List approval decisions (2026-12-26)

Status: Approved. Product Owner approval: User, explicit instruction in
conversation, 2026-12-26. Second approval: System standing technical approval
convention, 2026-12-26.

- [x] Remove Pick List reviewer note fields and confirmation steps.
- [x] Store no decision reason when the reviewer does not supply one.
- [x] Keep append-only decision history, authorization, freshness, expiry, and
      self-review protections.

Status: Approved

## Approved amendment — Supervisor Pick List checkpoints (2026-12-26)

- [ ] Verify first-stage snapshot includes requested items/cartons/units,
      availability, and exact FIFO/FEFO source allocations.
- [ ] Verify second-stage snapshot includes confirmed cartons/units, source
      Pallet IDs, and discrepancy state.
- [ ] Enforce current Supervisor `pick_list.approve`, pending/unexpired request,
      target freshness, self-review protection, and exactly one decision.
- [ ] Keep decision history append-only; initial rejection
      enables safe correction/new request, dispatch rejection returns to
      physical picking and resubmission.
- [ ] Verify approval alone performs no inventory deduction; only the owning
      approved transition exposes the list to the next Outgoing queue.
- [ ] Preserve Picking Approval and Dispatch Approval categories, detail links,
      direct approve/reject actions, other approval types, and decision history.
- [ ] Test both stages, rejected/resubmitted paths, stale/duplicate decisions,
      unauthorized actors, snapshot discrepancies, and inventory consistency.
- [x] Product Owner approval — User, explicit instruction in conversation,
      2026-12-26.
- [x] Second approver — System standing technical approval convention,
      2026-12-26.

Status: Approved

## Approved UI amendment — compact supervisor review queue (2026-12-26)

- [x] Open directly to Review Queue; add horizontally scrollable Picking,
      Dispatch, and Other categories followed
      by Pending and History.
- [x] Use the six-column Pick List approval table and retain specialized Other
      Approval columns, functional controls, and 10-row pagination.
- [x] Show Pick List item, quantity, availability, FIFO/pallet, and discrepancy
      evidence in the review panel with approval confirmation and required
      rejection reason.
- [x] Record the HIG and `ui-ux-pro-max` review in the design amendment.

Product Owner approval: User, explicit instruction in conversation,
2026-12-26. System standing second sign-off applies.

## Approved amendment — resolved request archive view (2026-12-26)

- [x] Show approved/rejected/expired terminal requests in Archived immediately after decision.
- [x] Keep soft-deleted requests in a separate Deleted view and preserve durable decisions.
- [x] Keep approved Pick List decisions readable by the Pick List workflow after they leave the Active Queue.

Product Owner approval: User, explicit instruction in conversation, 2026-12-26. System standing second sign-off applies.
Updated: 2026-11-04 (Product Owner decision: fifo_override expiry extended to 24 hours)

## Approved amendment — outbound source discrepancy review (2026-12-21)

- [ ] Register `outbound_source_discrepancy` with exact discrepancy/version snapshot validation and 24-hour expiry.
- [ ] Add `pick_recovery.approve` reviewer capability and narrowly scoped requester/reviewer RLS.
- [ ] Add request-type-aware review actions while preserving FIFO override authorization and behavior.
- [ ] Show exact source Pallet ID, pallet content, location, manifest source, condition, and expected/recounted quantities in review UI.
- [ ] Verify self-review prevention, stale target/version rejection, retry/idempotency, RLS, concurrency, and that approval alone does not mutate stock.

Product Owner approval: explicit request to complete the approved Spec 08
workflow in conversation, 2026-12-21. System standing second sign-off applies.

## Approved amendment — Pick List approval checkpoints (2026-12-24)

- [ ] Register initial-pick and dispatch-review types with immutable Pick List snapshots and append-only decisions.
- [ ] Grant `pick_list.approve` only to Supervisor; enforce capability, RLS, target freshness, expiry, and self-approval checks server-side.
- [ ] Record initial approval before enabling picking; record dispatch approval only after all picks and discrepancies pass shared readiness.
- [ ] Keep rejected requests and decision remarks in history; require corrected snapshots for resubmission.
- [ ] Verify both approval transitions, duplicate decisions, stale requests, RLS, and final dispatch exactly-once behavior.

Approval: Product Owner User, explicit instruction in conversation, 2026-12-24; second approver System standing approval convention, 2026-12-24.

## Implementation gate

No approval tables, queue routes, reviewer actions, notifications, Realtime subscription, or workflow adapter may be implemented until:

- `requirements.md` and `design.md` are complete and internally consistent.
- `02-rbac-roles` approves approval capabilities, party/flow scope, RLS, audit, and separation-of-duties behavior.
- `04-services-and-infrastructure` approves persistence, idempotency, Realtime, notification, monitoring, and service-role boundaries.
- `05-ui-shell-and-navigation` approves the office shell integration.
- `08` approves the FIFO override request/decision/consumption adapter.
- Future workflow types have their owning requirements before being registered.
- Both sign-offs at the end of this file are completed and `Status` is changed to `Approved`.

## Non-negotiable boundaries

- Approval is an append-only recorded decision, not a boolean or client flag.
- Reviewer capability is workflow/resource-specific; supervisor role alone is not sufficient.
- The owning workflow revalidates and performs the final mutation.
- Realtime/notifications are signals only; durable queue state is authoritative.
- All approval operations are online-only and excluded from the offline queue.
- No `warehouse_id`, client-supplied authority, service-role blanket bypass, or hidden cross-party visibility.

## Implementation tasks

### 1. Resolve approval policy and governance

Testing: Documentation review; no implementation tests.

- [x] Define the initial `fifo_override` approval policy with `08`, including target resource/version, requester/reviewer capabilities, reason, expiry, self-approval, and consumption rules. *(Resolved 2026-08-09: reason must be selected from fixed categories — `customer_preference`, `lot_condition`, `partial_lot`, `other`; optional free-text `reason_note`. Approvals expire after 24 hours if not consumed. Self-approval always blocked. Expiry enforced by Stage 2 staleness check + nightly sweep (same pattern as spec 08 expiry). See revision-log.md.)*
- [x] Define the generic approval policy contract for future transfer/dispatch/reconciliation approvals without registering unsupported types. *(requirements.md §3 now states the five-item gate; no type is pre-authorized)*
- [x] Decide separation-of-duties behavior and whether requester self-approval is always blocked in v1. *(Resolved: always blocked by server-side check per `02` §3.4; design.md §5 documents the enforcement rule)*
- [x] Define expiry, cancellation, supersession, stale-target, and revocation behavior. *(Resolved: `fifo_override` expiry is 24 hours, stale-target via `allocation_version` re-check, concurrent reviewer `FOR UPDATE` lock, one-time `consumed_at` — all in design.md §5)*
- [ ] Define decision reason requirements and evidence/reference retention.
- [x] Define whether approval consumption is one-time and where its durable consumption marker lives. *(Resolved: one-time; `consumed_at` lives on the `approval_decisions` row; set atomically by pick-list generation inside the Stage 1 commitment transaction — design.md §3)*
- [ ] Record cross-cutting decisions in `specs/00-steering/revision-log.md`.

### 2. Define persistence, idempotency, and audit model

Testing: Schema review; real-Postgres integration plan.

- [ ] Define `approval_requests` and `approval_decisions` (or approved equivalent) with keys, statuses, target version, scope, actor, reason, expiry, correlation, and idempotency fields.
- [ ] Define append-only decision constraints and prohibit ordinary update/delete paths.
- [ ] Define unique/idempotency constraints preventing duplicate pending requests and duplicate terminal decisions where policy requires.
- [ ] Define request snapshot size/redaction and target-reference retention.
- [ ] Define indexes for pending reviewer queues, type/status/expiry, scope, target, requester, and correlation ID.
- [ ] Define migration order, retention, archival, and restore behavior with `04`.
- [ ] Define durable security/business audit events and original actor/system executor attribution.
- [ ] Have `db-migration-verifier` review and plan real-Postgres tests.

### 3. Define authorization and RLS

Testing: Unit policy tests; real-Postgres RLS integration; `rbac-rls-reviewer` review.

- [x] Add approval capability identifiers to the canonical RBAC catalog, including a distinct FIFO override reviewer capability. *(Resolved: `fifo_override.request` (`global`, `warehouse_staff` + `supervisor`) and `fifo_override.approve` (`global`, `supervisor` only) are in the `02` §3.2 finalized catalog; design.md §4 now cites them by name)*
- [ ] Define requester, reviewer, audit-reader, and system-job access by approval type and party/flow scope.
- [ ] Implement default-deny RLS policies for requests and decisions with separate select/insert/update behavior.
- [ ] Ensure reviewers cannot approve requests outside current scope or with stale/revoked target/requester state.
- [ ] Ensure party users cannot infer unrelated requests through counts, filters, identifiers, realtime, or error responses.
- [ ] Ensure service-role jobs cannot impersonate an interactive reviewer or bypass audit attribution.
- [ ] Define safe forbidden/not-found responses for request detail and direct URLs.

### 4. Implement request lifecycle commands

Testing: Unit state/idempotency tests; real-Postgres transition/concurrency integration.

- [ ] Implement policy registry with fail-closed unknown-type/version behavior.
- [ ] Implement server request creation with current actor/scope, target/version snapshot, reason, idempotency, and correlation validation.
- [ ] Implement valid state transitions for pending, approved, rejected, cancelled, expired, and superseded.
- [ ] Implement expiry/supersession jobs or request-time evaluation with clear ownership and retry behavior.
- [ ] Implement cancellation rules for requester/owner/admin according to policy.
- [ ] Ensure request creation never mutates the target business record.
- [ ] Ensure duplicate requests return the authoritative existing result.

### 5. Implement reviewer decisions

Testing: Unit decision policy tests; real-Postgres concurrent decision integration; Playwright reviewer flows.

- [ ] Build the online approve/reject server commands with current reviewer capability/scope checks.
- [ ] Revalidate pending state, target version, request expiry, reviewer eligibility, self-approval, and policy reason requirements.
- [ ] Record append-only decision rows with actor, timestamp, reason, correlation ID, and target/version context.
- [ ] Guarantee one terminal decision under concurrent reviewers and return stale/already-decided feedback safely.
- [ ] Implement decision consumption marker/reference without mutating historical decision details.
- [ ] Preserve original requester and reviewer attribution in audit events.

### 6. Implement queue UI and office shell integration

Testing: Unit filtering/presentation tests; Playwright list/detail/decision/accessibility flows.

- [ ] Mount `/approvals` through the authenticated office shell from `05`.
- [ ] Build scoped pending list with filters for type/status/workflow/age/requester/party/flow where authorized.
- [ ] Build detail view showing reason, target snapshot, requester, current/stale indicator, scope, history, and owning-workflow link.
- [ ] Build approve/reject controls with policy-required reason fields and confirmation.
- [ ] Show stale/expired/revoked/consumed states and prevent invalid decision attempts.
- [ ] Provide safe loading, empty, forbidden, not-found, error, and retry states.
- [ ] Verify mobile/narrow-screen usability, keyboard focus, accessible status semantics, and no color-only meaning.
- [x] Add the approved expired-request soft archive flow: Open/Deleted tabs, expired-only Delete action, read-only Deleted detail, and View action. *(Approved 2026-08-30; archive preserves request/decision history.)*

### 7. Integrate FIFO override and future workflows

Testing: Contract tests; integration/E2E with `08`.

- [ ] Implement the `08` adapter to submit a FIFO override request containing exact plan/target/version/reason data.
- [ ] Return a typed decision reference to `08` without granting allocation authority in the queue.
- [ ] Implement `08` consumption revalidation and one-time consumption tests.
- [ ] Add extension documentation for future workflow-specific approval policies.
- [ ] Prove approval of a FIFO override cannot authorize a different item, lot, quantity, location, flow, or version.
- [ ] Do not register transfer/dispatch/reconciliation approvals until their owning specs define them.

### 8. Implement Realtime/notification integration

Testing: Integration/Realtime contract tests; Playwright fallback behavior.

- [ ] Publish only minimal scoped request/decision events through approved Realtime channels.
- [ ] Refetch authoritative queue state after events; handle duplicate/out-of-order/missing events.
- [ ] Add polling/manual refresh fallback when Realtime is unavailable.
- [ ] Integrate notifications through `04`/`14` only if approved, without making delivery the source of truth.
- [ ] Verify notification failure does not roll back or hide durable approval state.

### 9. Security, review, and sign-off preparation

Testing: Full matrix below.

- [ ] Prove approval actions cannot be queued, completed, or consumed offline.
- [ ] Run `rbac-rls-reviewer`, `db-migration-verifier`, and `design-system-auditor`.
- [ ] Add contract tests proving owning workflows perform final mutations and do not trust queue visibility/client flags.
- [ ] Update `specs/00-steering/gantt-mapping.md` when this spec changes status.

## Testing matrix

### Unit tests (Vitest)

- [ ] Policy registration, unknown-type rejection, request validation, and snapshot redaction.
- [ ] State transitions, expiry/supersession/cancellation, self-approval, and reason rules.
- [ ] Decision idempotency, one-terminal-decision behavior, and consumption validation.
- [ ] Queue filtering/sorting and safe status presentation.

### Integration tests

- [ ] Apply migrations in real Postgres and verify request/decision constraints, indexes, append-only behavior, and retention assumptions.
- [ ] Verify RLS for requester, reviewer, audit reader, unrelated party, revoked user, and service-role paths.
- [ ] Verify concurrent reviewers produce exactly one valid terminal decision.
- [ ] Verify stale/changed/revoked/expired targets cannot be approved or consumed.
- [ ] Verify duplicate request/decision/consumption commands are idempotent.
- [ ] Verify owning workflow mutation is separate and approval state alone does not change business data.

### E2E tests (Playwright)

- [ ] Submit a FIFO override request from `08` and see it in the authorized queue.
- [ ] Approve/reject with required reason and verify current status/history.
- [ ] Verify self-approval behavior according to the approved policy.
- [ ] Verify stale target/revoked access/expired request cannot be approved or consumed.
- [ ] Verify only the owning workflow can consume the decision and only for the exact target/version.
- [ ] Verify Realtime update, manual refresh fallback, duplicate/out-of-order events, and notification failure behavior.
- [ ] Verify approval actions are blocked offline and absent from the offline queue.
- [ ] Verify office desktop/mobile layouts, focus, keyboard operation, contrast, touch targets, and reduced motion.

### Manual QA

- [ ] Verify reviewer can understand request reason, target snapshot, stale warnings, and impact before deciding.
- [ ] Verify approval history is append-only from the UI and audit details are attributable.
- [ ] Verify no notification, URL, count, or error leaks out-of-scope request information.

## Sign-off

- [x] Approval policy and separation-of-duties decisions are approved.
- [x] Persistence/idempotency/audit model is approved.
- [x] RBAC/RLS review passes.
- [x] FIFO override integration with `08` passes.
- [x] Offline Tier 2 prohibition is verified.
- [x] All applicable tests pass, including real-Postgres verification.
- [x] Design-system review passes.
- [x] Product owner approval — Name: Lauren Date: 2026-08-05
- [x] Second approver approval — Name/Role: Lauren Date: 2026-08-05

## Superseded amendment — Receiving physical-fit approval (2026-12-19)

Superseded by the Product Owner's 2026-12-19 Receiving Step 2 correction. No approval-queue implementation or tests are required for Receiving physical-fit checks. This does not remove unrelated approval workflows or historical `receiving_physical_fit` records/permissions.

## Approved UI task amendment — concise Pick List review (2026-12-24)

- [x] Render only decision-relevant Pick List summary and source-pallet evidence.
- [x] Keep Approve visible and Reject reason progressive-disclosed.
- [x] Move decision history to a secondary disclosure and omit FIFO-only panels.
- [x] Preserve expiry, snapshot, self-review, permission, RLS, and transaction checks.

Approval: Product Owner User, explicit request in conversation, 2026-12-24;
second approver System standing approval convention, 2026-12-24.

## Approved FIFO continuation task amendment (2026-12-26)

- [x] Store the exact validated generation payload and recommended allocations
      in each new FIFO override snapshot.
- [x] Show recommended FIFO/FEFO and alternate source details in review,
      with item codes, lots, locations, quantities, available stock, model,
      and reason.
- [x] After approval, invoke the authoritative Pick List generation command
      with the saved payload and exact one-time approval ID.
- [x] Return successful generation to the created Pick List in Open Queue and
      explain a stock-change failure without claiming a Pick List exists.
- [x] Product Owner approval — User, explicit instruction, 2026-12-26.
- [x] Technical approval — System standing approval convention, 2026-12-26.

## Approved amendment — stage-specific Pick List approval queue (2026-12-26)

- [x] Add Picking Approval and Dispatch Approval tabs, retaining Other approvals and Archive/Deleted views.
- [x] Default to 10 rows and preserve searchable, filtered, paginated request details.
- [ ] Verify Supervisor-only approval/rejection, required reject reason, immutable history, and stage routing after each decision.

Approval: Product Owner User, explicit instruction in conversation,
2026-12-26; second approver System standing approval convention, 2026-12-26.

## Approved amendment — remove My Requests view (2026-12-26)

- [x] Remove the My Requests tab and list view from the approval landing page.
- [x] Make Review Queue the direct default and ignore legacy `view=mine`.
- [x] Redirect `/approvals/mine` to the Review Queue.
- [x] Keep requester authorization for direct approval detail access.
- [x] Product Owner approval — User, explicit instruction, 2026-12-26.
- [x] Second approval — System standing convention, 2026-12-26.

## Superseded amendment — free-text rejection reason (2026-12-26)

- [x] Remove rejection reason category controls from queue and detail review.
- [x] Use one required free-text reason field, retaining server-side decision
      authorization and rejection history behavior.
- [x] Expand the reason field beside the Reject action in the queue modal.
- [x] Product Owner approval — User, explicit instruction, 2026-12-26.
- [x] Second approval — System standing convention, 2026-12-26.

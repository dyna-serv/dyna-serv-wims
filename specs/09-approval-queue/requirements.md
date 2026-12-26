# Approval Queue — Requirements

## Approved amendment — Pick List approvals do not expire (2026-12-26)

Initial-picking and dispatch-approval requests for Pick Lists SHALL remain
actionable until a Supervisor approves or rejects them, or an authorized
workflow correction supersedes them. Elapsed time SHALL NOT expire or hide
these requests. Their `approval_requests.expiry_at` value SHALL be NULL.
Other approval types retain their own expiry contract, including FIFO
override approvals.

Product Owner approval: User, explicit instruction in conversation,
2026-12-26. Second approval: System standing technical approval convention,
2026-12-26.

## Approved amendment — pending counts on approval categories (2026-12-26)

The reviewer category tabs SHALL show a compact count for each category with
unexpired, undeleted pending requests. Picking Approval and Dispatch Approval
counts SHALL include only their respective Pick List review type. Other
Approvals SHALL include the remaining approval types. Counts SHALL use the
same server-side access scope as the queue and refresh after a decision or
other queue change. A zero count SHALL not display a notification badge.

Product Owner approval: User, explicit request, 2026-12-26. Second approval:
System standing technical approval convention, 2026-12-26.

Status: Approved

## Approved amendment — Supervisor Pick List checkpoints (2026-12-26)

Picking Approval SHALL review the committed request snapshot, item identities,
requested carton/unit quantities, current availability, and FIFO/FEFO source
allocations before allowing `for_picking`. Dispatch Approval SHALL review the
server-confirmed actual carton and unit picks, source Pallet IDs, and
discrepancies before allowing `for_dispatch`. Approval SHALL not itself mutate
inventory or pallet content. The owning Spec 08 transition revalidates the
target snapshot under transaction locks before applying the transition.

Only users with current `pick_list.approve` permission may approve or reject
either type. Rejections require a reason and preserve the complete request and
decision history. Initial-review rejection returns the request to its
correction surface; corrected FIFO/FEFO revisions require a fresh request.
Dispatch-review rejection returns the Pick List to physical picking for
correction and a new actual-pick snapshot. Approval Queue keeps its existing
Picking Approval and Dispatch Approval categories and `View Details` actions.

Product Owner approval: User, explicit instruction in conversation,
2026-12-26. Second approval: System standing technical approval convention,
2026-12-26.

## Approved UI amendment — compact supervisor review queue (2026-12-26)

1. The reviewer surface SHALL open directly to Review Queue, then provide
   horizontally scrollable Picking Approval,
   Dispatch Approval, and Other Approvals categories. Pending and History views
   SHALL appear directly below the selected category.
2. Pick List approval tables SHALL show Request ID, Pick List, Requester, Date,
   Status, and Review. Item, allocation, pallet, and discrepancy details SHALL
   appear in the Review Details panel. Other approval types SHALL retain their
   relevant target, deviation, and expiry information.
3. Review Details SHALL expose the request snapshot, approval history access,
   and a confirmation step before approval. Rejection SHALL continue to require
   a reason, and decisions SHALL continue to use the existing append-only
   approval records and authorization checks.
4. Search, filters, sorting, pagination, responsive behavior, and existing
   workflow permissions SHALL remain available. This amendment changes no
   Pick List or Dispatch UI and no approval business rules.

Product Owner approval: User, explicit instruction in conversation,
2026-12-26. System standing second sign-off applies.

## Approved amendment — resolved request archive view (2026-12-26)

1. Undeleted requests with a terminal decision SHALL leave the Active Queue and appear in Archived immediately after approval or rejection. Approval decisions and request records remain durable and reviewable.
2. Soft-deleted approval requests SHALL appear in a separate Deleted view. Archive and Deleted views SHALL support later status and record filtering.

Product Owner approval: User, explicit instruction in conversation, 2026-12-26. System standing second sign-off applies.
Updated: 2026-11-04 (Product Owner decision: fifo_override expiry extended to 24 hours)

## 1. Purpose and scope

The Approval Queue provides a durable, auditable workflow for decisions that must be made by an authorized reviewer before a requesting operation can proceed. It is generic infrastructure for workflow-specific approvals, beginning with FIFO/FEFO override requests from `08-outgoing-withdrawal-and-two-stage-commitment`.

The queue stores request and decision history; it does not own the business mutation that is being approved.

### Terminology Alignment
Across all user-facing approval screens, tables, headers, and UI feedback:
- **Organization** replaces Party.
- **Inventory Model** replaces Flow Type.
- **Organization Portal** replaces Party Portal.

*(Note: `parties` and `flow_type` remain canonical database identifiers.)*

## 2. Principles and boundaries

- An approval is a recorded decision, not a boolean field or client flag.
- Approval capability is separate per workflow/resource; a supervisor role does not automatically approve every workflow.
- Self-approval is strictly prohibited (`fifo_override.approve`).
- Approval is online-only and is never authorized from cached/offline state.
- One warehouse only; no `warehouse_id` or tenant simulation.

## 3. Approval type scope — v1

**v1 supports exactly one approval type: `fifo_override`.**
- `fifo_override` — permits `08` to revalidate and commit an out-of-order FIFO/FEFO allocation when an authorized reviewer approves the specific request. 24-hour expiry. Self-approval blocked.

## 4. Actors and surfaces

- **Requester** — submits a workflow-specific approval request with reason and evidence.
- **Reviewer/approver** — views requests within current capability (`fifo_override.approve`) and scope, recording approve/reject decisions.
- **Administrator/auditor** — reviews approval history.
- The queue is an office/supervisor surface (`/approvals`).

## 5. Functional requirements

### R1. Approval request creation & state transitions

1. Authorized workflows submit versioned approval requests (`pending` → `approved` / `rejected` / `expired` / `superseded`).
2. Snapshot includes item, lot, location, requested quantity, reason, requester, and Inventory Model.
3. Requests fail closed offline; no offline queue submission.

### R2. Queue review, filtering & 3-component error feedback

1. Reviewers see requests within their capability and Organization/Inventory Model scope.
2. Filters support category selection, approval type, status, and age.
3. All error states, rejection prompts, and failure boundaries display 3-component error feedback (**What happened**, **Why it failed**, **Next Action / Solution**).
4. Visual design uses Level 0 Cream White (`#F3F6FE`) background, Level 1 Solid White (`#FFFFFF`) cards with `#0A2FAE` Vibrant Blue accents, and Inter + Inter typography.

### R3. Expired request monitoring

1. An authorized reviewer may move a request to the Deleted tab only after its expiry time has passed (or after the request has already entered the `expired` state).
2. Moving a request to Deleted is a soft archive: the approval request, decisions, audit history, and original requester/reviewer attribution remain durable and monitorable.
3. Deleted requests are read-only and are excluded from the Open queue. They remain available through the Deleted tab and detail view for audit monitoring.
4. The server revalidates capability, expiry, current state, and non-deleted status atomically; clients cannot archive active, approved, rejected, consumed, or already archived requests by changing URL or form values.

## 6. Acceptance criteria

- [ ] Requesters can submit FIFO override requests; reviewers can approve or reject.
- [ ] Self-approval is blocked; requesters cannot approve their own requests.
- [ ] User-facing labels use Organization, Inventory Model, and Organization Portal exclusively.
- [ ] 3-component error feedback is present on all error/rejection prompts.
- [ ] Visual design system rules (#0A2FAE, #33414F, #64748B, #F3F6FE, #FFFFFF) are fully applied.
- [ ] Expired requests can be soft-archived into a read-only Deleted tab without deleting approval history.

## Superseded amendment — Receiving physical-fit approval (2026-12-19)

Superseded by the Product Owner's 2026-12-19 Receiving Step 2 correction. Receiving physical-fit checks and supervisor approvals are not part of the approval queue contract. This does not remove unrelated approval workflows or historical `receiving_physical_fit` records/permissions.

## Approved amendment — outbound source discrepancy review (2026-12-21)

The approved Spec 08 source-specific outbound discrepancy amendment adds the
`outbound_source_discrepancy` approval type. The request is created by an
authorized dispatch executor and binds one discrepancy ID/version to its exact
frozen manifest line, manifest source, allocation, source Pallet ID, pallet
content, location, and expected/recounted cartons and base quantity. It expires
after 24 hours and requires a review reason. Only a distinct actor with
`pick_recovery.approve` may approve or reject it. Approval records a decision
only; it never changes inventory, reservations, pallet contents, or dispatch
state. The owning Spec 08 resolver must revalidate the exact snapshot and
consume the decision atomically with any supported quantity reconciliation.
Stale or mismatched requests fail closed. Self-review and duplicate consumption
are prohibited.

## Approved amendment — Pick List review types (2026-12-24)

The approval queue SHALL support `pick_list_initial_review` and `pick_list_dispatch_review`, authorized with `pick_list.approve`. Each request retains an immutable target snapshot and append-only decision history. Rejections remain visible and do not delete the target workflow or previous requests. The owning Spec 08 command validates snapshot freshness before creating a downstream state transition or dispatch.

Approval: Product Owner User, explicit instruction in conversation, 2026-12-24; second approver System standing approval convention, 2026-12-24.

## Approved amendment — FIFO request details and Pick List continuation (2026-12-26)

1. A FIFO override request SHALL retain its exact Pick List generation payload
   and the normal FIFO/FEFO source allocation used for comparison in the
   immutable request snapshot.
2. Approval detail SHALL show the recommended source lots, locations, and
   quantities beside the requested alternate source, with customer item code,
   WIMS item code, requested quantity, available quantity, inventory model,
   and justification.
3. Approving a valid FIFO override SHALL immediately revalidate and commit the
   saved Pick List request through the existing server-side generation command.
   On success, route to the created Pick List in Open Queue. If stock changed
   and creation fails, explain that the approval was recorded but no Pick List
   was created, and direct the operator to review stock and submit a new
   request. No client-supplied approval state or stock reservation is trusted.

Approval: Product Owner User, explicit instruction in conversation,
2026-12-26; second approver System standing approval convention, 2026-12-26.

## Superseded amendment — free-text rejection reason (2026-12-26)

The requirement for a free-text rejection explanation is superseded by the
approved direct Pick List decision amendment in Spec 08. Pick List rejection
does not require or store a reviewer explanation.

Approval: Product Owner User, explicit instruction in conversation,
2026-12-26; second approver System standing approval convention, 2026-12-26.

## Approved UI amendment — concise Pick List review (2026-12-24)

Pick List approval detail SHALL present a concise decision view: request status,
requester, reason, affected item/lot quantities, and source-pallet allocation
evidence appropriate to the initial or dispatch checkpoint. Approve and Reject
controls SHALL be easy to find; rejection still records a reason. FIFO-only
allocation analysis and redundant request metadata SHALL not appear on Pick
List reviews. Decision history remains accessible without dominating the
pending review surface. Existing snapshot freshness, expiry, authorization,
self-review, and server-side decision checks remain unchanged.

Approval: Product Owner User, explicit request in conversation, 2026-12-24;
second approver System standing approval convention, 2026-12-24.

Product Owner approval: explicit request to complete the approved Spec 08
workflow in conversation, 2026-12-21. System standing second sign-off applies.

## Approved amendment — stage-specific Pick List review tabs (2026-12-26)

The review queue SHALL offer separate **Picking Approval** and **Dispatch
Approval** views, preserving existing FIFO and recovery approvals under an
Other approvals view and existing Archive/Deleted filters. Pick List approval
detail SHALL expose requested/actual item quantities, source pallets, decision
history, reviewer, time, outcome, and remarks. Only `pick_list.approve`
Supervisors may approve or reject either checkpoint. Rejection requires a
reason. Review pagination defaults to 10 rows and keeps search/filter state
within its stage view.

Approval: Product Owner User, explicit instruction in conversation,
2026-12-26; second approver System standing approval convention, 2026-12-26.

## Approved amendment — Review Queue default (2026-12-26)

Remove the separate My Requests view and its top-level tab. The Approval page
opens directly to Review Queue, including when a legacy `view=mine` URL is
used. Requester authorization for opening an individual approval detail remains
unchanged.

Approval: Product Owner User, explicit instruction in conversation,
2026-12-26; second approver System standing approval convention, 2026-12-26.

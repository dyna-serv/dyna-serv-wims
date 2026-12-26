# Approval Queue — Design

## Approved amendment — Pick List approvals do not expire (2026-12-26)

Treat NULL `expiry_at` as no time limit only for `pick_list_initial_review`
and `pick_list_dispatch_review`. Include pending Pick List requests in queue
rows and category counts regardless of age, and do not run expiry rejection or
archive behavior for those types. Continue to require a concrete future
`expiry_at` for other approval types such as `fifo_override`; their current
expiry checks and archive behavior remain unchanged.

Product Owner approval: User, explicit instruction in conversation,
2026-12-26. Second approval: System standing technical approval convention,
2026-12-26.

## Approved amendment — pending counts on approval categories (2026-12-26)

Read unexpired, undeleted pending counts grouped by approval type under the
current reviewer session/RLS scope. Map `pick_list_initial_review` to Picking,
`pick_list_dispatch_review` to Dispatch, and all other types to Other. Display
a small labeled count beside each category name only when its value is above
zero. Keep the count server-rendered and refresh it with the existing queue
page revalidation after approval decisions. Counts are indicators, not a new
notification delivery system.

Reviewed current Apple HIG Tab bars and Notifications guidance: use a badge
only for actionable pending work, keep it current, and make the queue itself
available in the page. Apply these as accessible web patterns with existing
WIMS styling; no Apple-platform conformance is claimed.

Product Owner approval: User, explicit request, 2026-12-26. Second approval:
System standing technical approval convention, 2026-12-26.

Status: Approved
Updated: 2026-11-04 (Product Owner decision: fifo_override expiry extended to 24 hours)

## Approved amendment — Supervisor Pick List checkpoints (2026-12-26)

Retain the existing generic approval request/decision model, `pick_list.approve`
capability, and two Pick List approval types. `pick_list_initial_review`
freezes the committed demand and FIFO/FEFO allocation snapshot. An approved,
fresh decision transitions `allocated` to `for_picking`. A rejected request
retains its decision and returns to correction; a replacement allocation must
be created through the Spec 08 revision-safe command and submitted with a new
snapshot. A still-pending request is immutable.

`pick_list_dispatch_review` freezes actual scan-confirmed picks, item/lot,
cartons/units, source Pallet IDs, and resolved or blocking discrepancy state.
Approval requires current `pick_list.approve`, a pending unexpired request,
fresh snapshot match, complete allocation readiness, and no unresolved
discrepancies. A valid approval transitions `pending_dispatch_approval` to
`for_dispatch`. Rejection requires a reason, preserves the request and
decision, and returns the owning Pick List to `for_picking`. Neither decision
mutates inventory; final stock/ledger mutation remains in the existing
idempotent Dispatch command. Self-approval and duplicate decisions remain
blocked by current server permission and transaction guards.

Pick List detail requests expose requested quantities/FIFO for the first
checkpoint and actual picked quantities/source pallets for the second. Both
show requester, reviewer decision history, reason, and a link back to the
owning workflow. Keep existing category tabs, other approval types, and
decision confirmation/reason UI.

## Approved UI amendment — compact supervisor review queue (2026-12-26)

Open directly to Review Queue. Reviewer navigation uses a horizontally
scrollable category row for Picking Approval,
Dispatch Approval, and Other Approvals, followed immediately by Pending and
History tabs. Keep the request count in this navigation, with search, filters,
and actions in the same compact request-table surface.

Picking and Dispatch Approval tables show only Request ID, Pick List, Requester,
Date, Status, and Review. Review opens a details panel with line demand, current
uncommitted stock, FIFO source allocation, or confirmed picked cartons and
source pallet/discrepancy evidence. Approval requires an explicit confirmation;
rejection keeps its required reason. Other Approvals retain type-specific target
and expiry columns. Pagination stays at 10 rows by default. Existing query,
permission, append-only decision, and server transition contracts remain the
source of truth. Pick List and Dispatch screens are outside this UI change.

Reviewed current Apple HIG Accessibility, Layout, Lists and Tables, Sheets,
Alerts, and Modality topics on 2026-12-26. Applied readable row summaries,
predictable responsive navigation, visible keyboard focus, and clear
confirmation/decision feedback as accessible web patterns. Platform-specific
sheet and alert controls are not copied into the web UI; no Apple-platform
conformance is claimed.

## Approved amendment — Review Queue default (2026-12-26)

The approval landing page contains the Review Queue only. Remove the My
Requests tab and redirect legacy `/approvals/mine` and `?view=mine` navigation
to `/approvals`. Keep requester permission checks on individual approval
detail routes.

Approval: Product Owner User, explicit instruction in conversation,
2026-12-26; second approver System standing approval convention, 2026-12-26.

## Superseded amendment — free-text rejection reason (2026-12-26)

The required rejection field described here is superseded for Pick List review
by Spec 08's approved direct-decision amendment. Show direct Approve and Reject
actions without reviewer note fields or an extra confirmation step.

Reviewed current Apple HIG Buttons and Accessibility guidance and local
`ui-ux-pro-max` accessibility, touch-target, and feedback guidance. Applied
semantic web buttons, visible keyboard focus, and touch-sized actions. No
Apple-platform conformance is claimed.

Approval: Product Owner User, explicit instruction in conversation,
2026-12-26; second approver System standing approval convention, 2026-12-26.

## 1. Design intent

The Approval Queue is a durable decision subsystem with a shared office UI and workflow adapters. It stores requests and append-only decisions, exposes scoped review, and returns a typed decision reference to the owning workflow.

It is deliberately not a generic “approved” boolean attached to every business row. A decision is valid only for an approval type, exact target/version, authorized actors, current scope, and approved expiry/consumption rules.

## 2. Foundational dependencies

Depends on:

- `00-steering/product.md`, `tech.md`, `structure.md`, `testing.md`, and `ui-ux-design-plan.md`.
- `02-rbac-roles` for resource/action/scope capabilities, current authorization, default-deny RLS, security events, and actor attribution.
- `03-offline-mode-and-client-storage` for the Tier 2 online-only boundary.
- `04-services-and-infrastructure` for Supabase Auth, Realtime, durable jobs/notifications, idempotency, monitoring, and service-role restrictions.
- `05-ui-shell-and-navigation` for the authenticated office shell and safe error/loading/empty states.
- `08-outgoing-withdrawal-and-two-stage-commitment` for the first FIFO override adapter.

The queue does not touch core inventory tables directly. It may reference target resource IDs and workflow snapshots, but `08` performs lot/reservation/transaction mutations. No `warehouse_id` is introduced.

## 3. Persistence model

The final table names and migration ownership must be reconciled with the approved core/infrastructure plan. The intended queue-owned tables are:

### `approval_requests`

Stores one durable request:

| Field group | Purpose |
|---|---|
| identity | Request UUID, public/reference number, idempotency key |
| classification | Approval type, owning workflow, requested action |
| target | Resource type, resource ID, and a typed snapshot specific to the registered approval type — see `FifoOverrideSnapshot` below for the v1 shape |
| scope | Party/flow scope reference evaluated by RBAC/RLS |
| requester | Auth user ID, created timestamp, reason |
| lifecycle | Pending/approved/rejected/cancelled/expired/superseded, expiry, consumed state |
| monitoring | Nullable soft-archive timestamp and archiving reviewer; never a physical delete |
| tracing | Correlation ID, source command/reference |

The target snapshot must be bounded and redacted. It is review evidence, not a duplicate authoritative target record.

#### `FifoOverrideSnapshot` — v1 target payload

The snapshot stored for `fifo_override` requests uses the following shape. Field names align with canonical `01-core-data-model` column names.

```ts
// FifoOverrideSnapshot — stored as JSONB in approval_requests.target_snapshot
type FifoOverrideSnapshot = {
  item_id:                   string;         // uuid — items.id
  item_code:                 string;         // items.code
  lot_id:                    string;         // uuid — lots.id
  lot_number:                string;         // lots.lot_number
  location_id:               string;         // uuid — locations.id
  location_code:             string;         // locations.label
  requested_qty:             string;         // decimal as string to preserve precision
  available_qty_at_request:  string;         // qty_available from lot_inventory_totals at submission time
  flow_type:                 'vmi' | 'trading' | 'supplies';
  actor_user_id:             string;         // uuid — the warehouse_staff or supervisor submitting the override
  reason:                    string;         // min 10 chars
  allocation_version:        number;         // lot_location_balances.version at submission time
  requested_at:              string;         // timestamptz ISO string
};
```

`allocation_version` is the optimistic-lock value copied from `lot_location_balances.version` at the moment the override request is created. It is what makes an approval stale: if the lot was committed by another request between the override submission and the approval decision, `lot_location_balances.version` will have advanced past the stored value and the approved decision cannot be safely consumed.

### `approval_decisions`

Stores append-only decisions:

| Field group | Purpose |
|---|---|
| request | Approval request reference and target/version |
| actor | Reviewer Auth user ID and effective capability context reference |
| decision | Approved/rejected, timestamp, reason/comment |
| validity | Decision expiry/version where applicable |
| consumption | Consumer workflow, consumed timestamp, resulting transaction/reference |
| tracing | Correlation ID and source request |

No update/delete path is available to ordinary users or administrators for historical decisions. If a correction is required, a new compensating/audit event is recorded.

Undeleted requests with a terminal decision (approved, rejected, or expired) are excluded from the Active Queue and appear in a read-only Archived view. Soft-deleted approval requests are shown in a separate Deleted view. Expired approval requests may be soft-archived by an authorized reviewer; that operation records `deleted_at` and `deleted_by_user_id` on `approval_requests` and does not remove the request, its decisions, or its audit history. The archive command atomically requires an expired `pending`/`expired` request and a null `deleted_at`; active and other terminal requests cannot be soft-deleted through that command.

**UI guidance reviewed (2026-12-26).** Apple HIG Navigation and search, Accessibility, and Layout; local `/ui-ux-pro-max` accessibility, keyboard navigation, touch target, and responsive layout rules. Archived and Deleted are separate labeled links; archive rows remain read-only and expose status in text. Apple-specific controls are not applicable to this web surface.

`consumed_at` belongs on the `approval_decisions` row. The pick-list generation command sets it atomically in the same transaction that begins the Stage 1 commitment — a second generation attempt against the same decision row checks `consumed_at IS NOT NULL` before proceeding and fails with a consumption-conflict error without touching the decision record. The invariant that a decision cannot be consumed twice is enforced at the database level, not only by application logic.

## 4. Approval policy registry

Each workflow registers a server-side policy conceptually shaped as:

```ts
type ApprovalPolicy = {
  type: string;
  requestedAction: string;
  requesterCapability: string;
  reviewerCapability: string;
  targetVersion: string;
  requiresReason: boolean;
  selfApproval: "blocked" | "allowed";
  expiry: "required" | "optional";
  validateRequest(input: unknown): Result;
  canReview(context: AuthorizationContext, request: ApprovalRequest): Result;
  canConsume(decision: ApprovalDecision, currentTarget: unknown): Result;
};
```

The final capability/context types come from `02`. Unknown policies fail closed. The registry contains no role-name conditionals and cannot make a business mutation itself.

The initial `fifo_override` policy:

- is submitted by an actor holding `fifo_override.request` (`global`, granted to `warehouse_staff` and `supervisor` per `02` §3.2);
- identifies the pick/request, item, lot/location plan, quantity, reason, and target version — see `FifoOverrideSnapshot` in §3;
- is reviewed and decided by an actor holding `fifo_override.approve` (`global`, granted to `supervisor` only per `02` §3.2); the actor who submitted the request cannot be the reviewer regardless of their capabilities (`02` §3.4);
- is consumed only by the `08` commitment command after rechecking current availability, `allocation_version`, and the actor's current authorization state.

## 5. State machine and concurrency

```text
pending
  ├── approve → approved → consume → consumed
  ├── reject  → rejected
  ├── cancel  → cancelled
  ├── expire  → expired
  └── supersede → superseded
```

The queue command uses a server transaction with a `SELECT ... FOR UPDATE` lock on the `approval_requests` row. The behaviors below are mandatory for any command that transitions request or decision state.

**Expiry.** Requests expire 24 hours after `created_at` (configurable per policy; the `fifo_override` policy uses 24 hours). An expired request cannot be approved, rejected, or consumed — the reviewer's action is rejected with an expiry error. The requester must submit a fresh request. Expiry evaluation happens at decision time; a background job may also sweep and mark requests `expired` for queue display purposes, but the decision command re-checks expiry independently and does not trust the `expired` status column alone.

**One-time consumption.** An approved decision has a `consumed_at` timestamp on the `approval_decisions` row (see §3). The pick-list generation command sets `consumed_at` atomically in the same transaction that creates the Stage 1 commitment. A second generation attempt against the same decision row reads `consumed_at IS NOT NULL` before doing any work and fails with a consumption-conflict error. The `consumed_at` check must run inside the `FOR UPDATE` lock on the decision row to prevent two concurrent consumers from both reading `NULL` before either has written.

**Stale-target check.** Before the pick-list generation command uses an approved decision, it re-reads `lot_location_balances.version` for the affected row and compares it against `FifoOverrideSnapshot.allocation_version`. If the version has advanced — meaning another commitment or release modified the lot between the override submission and the current moment — the decision is stale. The command fails with a stale-approval error; it does not attempt to re-allocate or re-approve automatically. The requester must submit a new override request against the current lot state.

**Concurrent reviewers.** If two supervisors simultaneously attempt to approve or reject the same pending request, the command acquires a `SELECT ... FOR UPDATE` lock on the `approval_requests` row. The first reviewer's transaction commits the terminal decision and releases the lock. The second reviewer's transaction re-reads the row after acquiring the lock, sees the request is no longer `pending`, and returns an "already decided" error without writing a new decision row. Only one valid terminal decision can exist per request.

**Self-approval.** The server command that records a decision checks that the invoking user's `auth.uid()` does not match the `requester_user_id` on the approval request before allowing the operation. This is a server-side authorization requirement, not a UI constraint. The rule is owned by `02` §3.4 and is enforced here as the `fifo_override.approve` capability constraint for v1. A user may hold `fifo_override.approve` and still be blocked from approving their own request.

Approval and consumption are separate operations because approval delivery and realtime signals may be delayed and the target state may change in the interim. The consumer rechecks the decision, `allocation_version`, expiry, and actor authorization in the same transaction that performs the owning business mutation.

## 6. Authorization and RLS design

The request path is:

```text
Auth session
  → current capabilities + party/flow scope
  → policy validation
  → target authorization/current-state check
  → request/decision command
  → RLS-backed persistence
```

Review visibility is derived from current reviewer capability and request scope. A client-supplied `party_id`, reviewer role, or target reference can identify a requested row but cannot authorize it.

RLS requirements:

- default deny on request and decision tables;
- requester can view their own requests only where the policy permits;
- reviewers can view pending requests matching their current approval capability/scope;
- audit readers can view history through a separate capability;
- ordinary users cannot update/delete decisions;
- service-role jobs cannot substitute for interactive reviewer authorization;
- party users cannot infer unrelated requests through counts, filters, realtime, or errors.

The final policy matrix is reviewed by `rbac-rls-reviewer` and tested against separate authenticated identities in real Postgres.

## 7. Queue UI and shell integration

Provisional routes:

```text
app/(authenticated)/
  approvals/
    page.tsx                    # pending/review queue
    [approvalId]/page.tsx       # request detail and history
```

The queue is an office surface under `05`:

- desktop may use a list/table plus detail panel;
- mobile remains a stacked list/detail flow with no required horizontal scrolling;

## Approved adapter amendment — outbound source discrepancy

Register `outbound_source_discrepancy` as a distinct workflow policy. Request
creation requires `dispatch.execute`; review requires `pick_recovery.approve`.
The request snapshot is a bounded immutable copy of the discrepancy ID/version,
manifest line/source, allocation, source pallet/content/location IDs, expected
and recounted cartons/base quantity, condition, and reason. The request target
is the discrepancy row. The reviewer decision handler locks the request, checks
type, target, expiry, current capability, and requester identity, then appends a
decision. The owning discrepancy resolver separately locks the discrepancy
and exact source rows, compares the full snapshot/version, and consumes the
approved decision within its transaction. Approval alone never changes stock.

RLS grants request creation only to the authenticated dispatch executor who
owns the request. Reviewers with `pick_recovery.approve` can read and decide
only this approval type; existing FIFO policies and capabilities remain
unchanged. The floor UI shows Pallet ID, item/lot, location, source allocation,
expected/recounted quantities, and condition in a stacked mobile layout.
Unknown approval types and stale snapshots fail closed.

## Approved adapter amendment — Pick List review types (2026-12-24)

Register `pick_list_initial_review` and `pick_list_dispatch_review`. Both are reviewed with `pick_list.approve`; request creation uses the authorized pick-list workflow command. Decision rows remain append-only and preserve actor, time, outcome, and remarks. The owning Spec 08 action locks the request and Pick List, verifies the type and immutable snapshot, applies the first-approval projection or lets the final dispatch transaction consume the current second approval. Unknown types and stale snapshots fail closed.

Approval: Product Owner User, explicit instruction in conversation, 2026-12-24; second approver System standing approval convention, 2026-12-24.
- one primary decision action is emphasized at a time, with rejection/secondary actions clearly separated;
- pending/stale/approved/rejected/expired states use text/icon/status semantics, not color alone;
- loading, empty, stale, forbidden, and error states are recoverable;
- decision forms require accessible reason/comment fields when policy requires them.

The UI may optimistically refresh presentation after a decision, but the server response is authoritative. A stale request shows that it must be refreshed; it does not present an approval button that can succeed against an old target.

The queue has Open and Deleted tabs. Open shows non-archived requests, including expired requests awaiting cleanup. An expired row exposes a Delete action; the action moves it to Deleted and redirects to that tab. Deleted shows the same durable request and history through a View action only.

## 8. Realtime, notifications, and fallback

New pending requests and decision changes may publish minimal scoped events. The event contains a request/reference and status signal, not a full protected target snapshot. The client refetches the authoritative request after an event.

If Realtime or email fails:

- the request remains durable and reviewable by polling/manual refresh;
- approval state does not roll back;
- the infrastructure retry/dead-letter path records delivery failure;
- a reviewer is not told an action is complete based only on notification delivery.

## 9. Offline and downstream integration

Approval requests, review, approval/rejection, cancellation, and consumption are Tier 2. They do not enter the offline queue and cannot use cached capabilities.

`08` integrates by submitting a `fifo_override` request and consuming a decision reference. Future features integrate by registering an approval policy and defining the target-version/current-state contract. No feature may accept “approved” merely because a request ID appears in a client form.

## 10. Design verification before approval

- [ ] Confirm table ownership/names, retention, idempotency, and append-only decision representation.
- [ ] Confirm capability identifiers, scope, self-approval, expiry, and separation-of-duties rules with `02`.
- [ ] Confirm FIFO override payload/current-state/consumption checks with `08`.
- [ ] Confirm notification/RealtIme scope and fallback with `04`/`14` if notifications are split out.
- [ ] Confirm queue routes and office responsive/error patterns with `05`.
- [ ] Run `rbac-rls-reviewer` and `design-system-auditor` before approval.

## Superseded amendment — Receiving physical-fit approval (2026-12-19)

Superseded by the Product Owner's 2026-12-19 Receiving Step 2 correction. Receiving physical-fit checks and supervisor approvals are not part of the approval queue design. This does not remove unrelated approval workflows or historical `receiving_physical_fit` records/permissions.

## Approved UI amendment — concise Pick List review (2026-12-24)

Pick List review types use a compact summary card for requester, request
reason, status/expiry, item and lot quantities, and assigned source-pallet
evidence. Keep Approve prominent and Reject available with its required reason
inside a progressive-disclosure section. Place prior decisions in a secondary
disclosure. Do not compute or render FIFO override recommendations for Pick
List reviews. Preserve the existing immutable snapshot and all authoritative
decision checks. Apple HIG topics reviewed: Layout (visual hierarchy and
progressive disclosure) and Accessibility (clear, keyboard-operable controls
and feedback), applied as accessible web patterns within the approved WIMS
design system.

Approval: Product Owner User, explicit request in conversation, 2026-12-24;
second approver System standing approval convention, 2026-12-24.

## FIFO approval detail and commit continuation — 2026-12-26

The immutable FIFO request snapshot contains the validated Pick List request
payload and recommended FIFO/FEFO allocation alongside the requested alternate
source. The review panel presents both paths with lot, location, item codes,
quantity, and available stock, then explains that approval triggers a fresh
server recheck. A successful approval invokes the existing `commitWithdrawal`
command with the saved payload and exact approval ID, then returns to the new
Pick List in Open Queue. The command owns current stock validation, one-time
approval consumption, and reservation creation. If current stock no longer
matches, retain the decision and show that the Pick List was not created so a
new request can be submitted. Legacy FIFO snapshots without the saved payload
remain reviewable but cannot create a Pick List automatically.

Reviewed current Apple HIG Layout, Lists and Tables, Disclosure Controls, and
Accessibility with the WIMS design plan and local `/ui-ux-pro-max` review
patterns. Applied as accessible responsive web patterns; no Apple-platform
conformance is claimed.

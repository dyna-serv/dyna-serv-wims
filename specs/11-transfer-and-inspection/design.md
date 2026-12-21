# Transfer & Inspection — Design

Status: Approved
Updated: 2026-08-06

## 1. Design intent

All list/table views in this feature consume the **Shared Table-Action and Filter/Search Contract** in `05-ui-shell-and-navigation` §8; this design adds only transfer/inspection-specific fields and capabilities and never replaces RLS with client filtering.

This feature is a single-warehouse internal movement workflow. It turns an authorized transfer request into a validated physical movement between `locations`, optionally requiring transfer-specific inspection, and records one immutable `inventory_transaction` with `movement_type = 'transfer'`.

The design intentionally separates three concerns:

- inbound WRR/conformance in `07`;
- transfer approval decisions in `09`;
- transfer business mutation and inspection in this feature.

`11` additionally owns the shared inspection capability used across inbound and transfer contexts:

- **Inbound inspection** — context linkage owned by `07`; `11` provides `inspection_cases`, `inspection_evidence`, and `inspection_dispositions` as the shared record structure that `07` populates with a `wrr_item` source reference.
- **Routine and aging transfer inspection** — owned entirely by `11`; the shared record structure is populated with a `transfer_line` source reference.

No context reuses another's status enums or creates incompatible inventory transitions.

## 2. Foundational dependencies and tables

Depends on:

- `00-steering/product.md`, `tech.md`, `structure.md`, `testing.md`, `ui-ux-design-plan.md`, `revision-log.md`.
- `01-core-data-model` for canonical locations/lots/transactions and the single-warehouse rule.
- `02-rbac-roles` for capability/scope/RLS/audit.
- `03-offline-mode-and-client-storage` for Tier 1 physical-observation replay.
- `04-services-and-infrastructure` for Auth, Storage, server transactions/idempotency, Realtime, jobs, notifications, and monitoring.
- `05-ui-shell-and-navigation` for office/floor shell contracts.
- `09-approval-queue` for exact transfer approval decisions.

### Core tables read or mutated

| Table | Use | Boundary |
| --- | --- | --- |
| `parties` | Resolve party/flow context where the lot or request is party-scoped. | Master data owned by `06`; scope enforced by RBAC/RLS. |
| `items` | Resolve item/barcode/UOM/packaging identity. | Master data owned by `06`. |
| `locations` | Validate source/destination, type, active state, and capacity. | Location master owns definitions; transfer owns use. |
| `lots` | Validate item/flow/status and lot identity through commit. | Inventory core owns lifecycle invariants. |
| `lot_location_balances` | Validate source/destination quantities and update the authoritative placement rows. | Inventory core owns quantity/concurrency invariants. |
| `inventory_transactions` | Insert immutable `transfer` movement with from/to location references. | No updates/deletes. |

### Transfer-owned persistence

These tables replace the earlier placeholder schema. `transfer_requests` and `transfer_lines` are the operational transfer records. `inspection_cases`, `inspection_evidence`, and `inspection_dispositions` are the shared inspection records used by `07`, `08`, and `11`.

#### Transfer records

```text
transfer_requests
  id, from_location_id, to_location_id, flow_type,
  status (staged | in_progress | completed | cancelled),
  reference, reason, requires_approval, approval_request_id,
  version, requested_by, created_at, updated_at, correlation_id

transfer_lines
  id, transfer_request_id, lot_id, item_id,
  qty_requested, qty_transferred,
  status (pending | in_transit | completed | cancelled),
  inspection_case_id   -- nullable; set when this line enters transfer inspection
```

`transfer_lines.inspection_case_id` references `inspection_cases.id`. It is null until transfer inspection is triggered for this line.

#### Shared inspection records

```text
inspection_cases
  id,
  context_type      (inbound | transfer),
  source_ref_type   (wrr_item | transfer_line),
  source_ref_id     UUID -- points to wrr_items.id or transfer_lines.id
                         -- validated at application layer; no cross-table DB FK
  lot_id, item_id, party_id, flow_type,
  status            (open | passed | failed | cancelled),
  opened_by, opened_at, resolved_by, resolved_at

inspection_evidence
  id, inspection_case_id,
  evidence_type     (photo | note | measurement),
  payload,          -- Storage object URL for photo; free text for note; structured JSON for measurement
  captured_by, captured_at

inspection_dispositions
  id, inspection_case_id,
  disposition_type  (store | quarantine | return_to_party | hold | write_off
                     | return_to_stock | reject | return_to_origin),
  quantity_affected, lot_location_balance_id, notes, applied_by, applied_at
```

`source_ref_id` uses a polymorphic reference pattern validated at the application layer. Each context is responsible for populating the correct `source_ref_type`/`source_ref_id` pair; the database does not enforce a cross-table FK across the three possible targets.

`inspection_dispositions.lot_location_balance_id` is a direct FK to `lot_location_balances.id` and is populated for dispositions that affect a specific balance row. It may be null for dispositions with no immediate balance effect (e.g. `hold`).

Table names and column names in this section are provisional and must be reconciled with `01-core-data-model` and migration ownership before final approval.

## 3. Route and shell integration

Provisional App Router shape:

```text
app/(authenticated)/
  transfers/
    page.tsx                      # request/review list
    new/page.tsx                  # office request form
    [transferId]/page.tsx         # detail/history
    [transferId]/inspect/page.tsx # transfer inspection
    [transferId]/execute/page.tsx # floor source/destination scan
```

Office routes use the shared shell/page-header/list/detail patterns from `05`. Execution and inspection opt into floor mode at 375–430px: solid surfaces, 16px padding, scanner-first input, card/list content, one current task, 64px primary action, and no persistent desktop sidebar during active scanning.

The queue/approval UI itself belongs to `09`; this feature links to its request/status and never duplicates reviewer decisions.

## 4. Transfer state and command boundaries

```text
draft
  → pending_approval → approved → ready_for_execution
                              → executing → inspection_pending
                                             → passed → completed
                                             → failed → exception
  → rejected/cancelled/expired
```

The exact transitions are policy-driven, but each command follows:

```text
Auth session
  → capability + party/flow scope
  → request/schema validation
  → current source/destination/lot state
  → approval/inspection policy
  → idempotency + version check
  → authoritative transaction
```

No client status update or notification marks a transfer completed. The final command owns the database transaction and returns the authoritative result.

## 5. Request and approval design

The request records the intended movement and a versioned target snapshot. It does not reserve/decrement inventory merely by existing. If approval is required, the feature submits a `transfer` approval policy request to `09` containing exact source/destination/item/lot/quantity/reason/version context.

At execution, the feature consumes the approval only after rechecking that the current transfer target is identical and still valid. A decision for one location, lot, quantity, flow, or version cannot authorize another.

The final approval capability names are owned by `02`; this design uses resource/action vocabulary only and does not check role names.

## 6. Inspection design

### 6.1 Three inspection contexts

All three contexts use the same `inspection_cases`, `inspection_evidence`, and `inspection_dispositions` tables. They differ only in their `context_type`, `source_ref_type`, and the inventory transitions that a disposition triggers.

**Inbound inspection (context owned by `07`)**

- Created when a `wrr_item` fails conformance or is routed to the inspection location.
- `context_type = 'inbound'`, `source_ref_type = 'wrr_item'`.
- `07` owns the WRR status linkage and the decision to route quantity to the inspection location.
- Available dispositions: `store` (pass — creates lot and balance), `quarantine`, `return_to_party`, `hold`, `write_off`.
- Balance effect on pass (`store`): `lots` row created with `status = 'available'`; `lot_location_balances` row created/incremented; `inventory_transaction` with `movement_type = 'receiving'` inserted.
- Balance effect on fail: see §6.3 disposition table.
- `11` provides the shared record model. `07` owns the WRR/CIPL linkage and does not route through transfer inspection. The shared `inspection_cases` table supplements but does not replace `wrr_inspection_logs`.

**Routine and aging transfer inspection (context owned by `11`)**

- Created when a `transfer_line` is flagged for inspection during an internal location movement.
- `context_type = 'transfer'`, `source_ref_type = 'transfer_line'`.
- Daily Aging Inspection is initiated from the Master Inventory dashboard: the user selects an aging candidate from `master_inventory_tracking`, then starts the inspection transfer from that selected lot/location row. No dedicated Quality Control/Aging page is introduced by this spec.
- Aging Inspection captures start/end/date range, mandatory reason/remarks, and exact split dispositions. `return_to_stock` uses a system-suggested destination `location`; `reject` requires the designated rejects `location`.
- Returned quantity plus rejected quantity must equal inspected quantity before the transfer can complete.

### 6.2 Context isolation invariants

- An inbound inspection case never writes or modifies `wrr_inspection_logs` except through the `07`-owned conformance path; the shared `inspection_cases` table is additive and does not replace `wrr_inspection_logs`.
- A transfer inspection case never modifies outbound commitments; `08` dispatches directly after picking.
- `inspection_cases.status` uses a single four-value enum (`open | passed | failed | cancelled`) for inbound and transfer contexts. Transfer `inspection_pending` belongs to the transfer lifecycle, not to outbound commitments.

### 6.3 Failed inspection disposition table

| Context | Failure disposition | `disposition_type` | Balance effect |
| --- | --- | --- | --- |
| Inbound | Return to party: lot held at inspection location, party notified, WRR line flagged | `return_to_party` | `qty_remaining` decremented when physically returned; lot transitions to `quarantined` or `depleted` |
| Inbound | Hold: lot remains at inspection location in quarantined state | `hold` | No balance change until explicit resolution |
| Inbound | Write off: lot written off | `write_off` | `qty_remaining` → 0; `inventory_transaction` with `movement_type = 'inventory_reconciliation'` inserted |
| Transfer/aging | Return to stock: quantity returned to the suggested/confirmed storage `location` | `return_to_stock` | Destination balance updated and the transfer is recorded |
| Transfer/aging | Reject: quantity routed to the designated rejects `location` | `reject` | Rejected quantity is excluded from available stock and the disposition retains reason/destination |
| Transfer | Return to origin: qty returned to source location balance | `return_to_origin` | Source `lot_location_balances.qty_remaining` restored by the reversed qty; destination balance not created; `inventory_transaction` with `movement_type = 'transfer'` inserted for the reversal movement |
| Transfer | Hold: lot remains at current location in quarantined state | `hold` | No balance change until explicit resolution; lot may be quarantined |

`write_off` for inbound inspection uses `movement_type = 'inventory_reconciliation'` rather than introducing a new enum value. This must be confirmed with `01-core-data-model` before migration.

### 6.4 Reconciliation

An `inspection_cases` record open beyond a supervisor-approved time window without a disposition surfaces in the supervisor attention queue via `14-notifications-and-alerts`. `11` emits the attention event; `14` owns delivery and deduplication.

A supervisor may:

- Force a disposition directly (for example: `hold` → `quarantine`, `return_to_origin`, or `return_to_shelf`).
- Escalate to admin for `write_off` authorization, which requires a separate approval command before it may be applied.

A forced disposition follows the same balance-effect rules as a normal disposition. No inspection case may be silently closed by a client status change or notification delivery.

### 6.5 Evidence

Evidence files use private Supabase Storage and inherit the transfer/party/flow authorization of the source `inspection_cases` row. Evidence records are append-only; existing records are not deleted or replaced. A photo URL in `inspection_evidence.payload` follows the same private-bucket access pattern as `wrr_inspection_logs.evidence_photo_url`.

## 7. Physical execution and commit

The floor screen verifies locations and pallet contents separately:

1. The operator chooses the source and destination from searchable autosuggest
   controls containing active storage location labels. Location labels are
   entered or selected on screen; this warehouse has no location QR codes.
2. The operator scans one exact source Pallet ID per transfer request.
3. Every transfer line must match item/lot contents and whole-carton quantity
   on that pallet at the requested source location. A request may contain
   multiple item/lot lines from the same pallet. Moving multiple source
   pallets requires separate transfer requests because one active pallet may
   occupy a storage position.

The original Pallet ID stays with an intact whole-pallet move. A partial
physical split creates a child Pallet ID linked to the source pallet. Count or
location selection alone cannot establish a pallet movement.

UI review (2026-12-21): reviewed Apple HIG topics Search Fields, Entering
Data, Text Fields, and Writing. Applied as accessible web patterns: labeled
keyboard-searchable location choices, preselected expected locations, clear
entry hints, and adjacent corrective feedback. This is not a claim of native
Apple-platform conformance.

The authoritative completion transaction:

1. locks/version-checks the transfer and relevant lot/location state;
2. revalidates current authorization/scope, approval, inspection, quantity, capacity, and scan evidence;
3. moves or updates the approved `lot_location_balances` rows (see §7.1);
4. inserts one immutable `inventory_transaction` with `movement_type = 'transfer'`, `from_location_id`, and `to_location_id`;
5. marks the transfer completed and records audit/correlation data.

If any step fails, the transaction rolls back. A lost response is retried by idempotency key and returns the original result; it does not move stock twice.

### 7.1 Source/destination balance movement

All balance changes happen in one atomic database transaction together with the `inventory_transaction` insert.

**Pre-execution check (hard constraint):**
A transfer line may only proceed if `qty_remaining - qty_committed >= qty_requested` at the source `lot_location_balances` row. Committed stock cannot be transferred. If this check fails, the transfer must wait for the commitment to be released, executed, cancelled, or expired by the owning outbound process in `08`, or reduce the requested quantity to the uncoupled portion only. This check must be re-evaluated at execution time under an appropriate row-level lock, not only at request creation time.

**Source (`from_location_id`):**
The `lot_location_balances` row for `(lot_id, from_location_id)` has `qty_remaining` decremented by `qty_transferred`.

**Destination (`to_location_id`):**

- If a `lot_location_balances` row for `(lot_id, to_location_id)` already exists, its `qty_remaining` is incremented by `qty_transferred`.
- If no such row exists, a new `lot_location_balances` row is created with `qty_received = qty_transferred`, `qty_remaining = qty_transferred`, and `qty_committed = 0`.

**Post-transaction invariants (enforced by existing DB CHECK constraints in `01`):**

- `qty_remaining >= 0` at source after decrement.
- `qty_committed <= qty_remaining` at source after decrement.
- Destination balance row always has `qty_committed = 0` at the moment of creation.

**`inventory_transaction` record for a completed transfer:**

- `movement_type = 'transfer'`
- `from_location_id` = transfer source location
- `to_location_id` = transfer destination location
- `lot_id`, `item_id`, `flow_type`, `qty`, `performed_by_user_id`, `created_at`
- Source `transfer_lines.id` referenced via the correlation/reference field

## 8. Committed quantities and outbound boundary

### 8.1 Committed stock cannot be transferred

A transfer line for a lot-location pair where `lot_location_balances.qty_committed > 0` for the affected row must use only uncoupled quantity. The pre-execution check (`qty_remaining - qty_committed >= qty_requested`) enforces this as a hard constraint. If the full requested quantity is committed, the transfer cannot proceed until the commitment is released, executed, cancelled, or expired by the owning outbound process in `08`.

The server command must re-evaluate this constraint at execution time with an appropriate lock, not only at request creation time.

### 8.2 Transfer inspection boundary

Transfer inspection involves physical location movement. The lot's authoritative location changes on a passed transfer. A failed transfer inspection with `return_to_origin` disposition reverses the source balance decrement and does not create a destination balance row. It does not modify outbound commitments; `08` dispatches directly after picking.

## 9. Offline and infrastructure integration

The only candidate Tier 1 operation is a physical source/destination scan observation. It is stored and replayed through the shared `03` command envelope, but the server rechecks current transfer state, approval, inspection, authorization, and idempotency.

Request, approval, inspection resolution, final completion, and reversal are online-only. Service-worker/background sync may request replay but cannot perform privileged direct writes. Realtime is an invalidation signal; polling/manual refresh remains available.

## 10. Ledger and reporting integration

The transfer history reads transfer-owned request/inspection state plus the authoritative `inventory_transactions` row. Reporting features such as `16` consume the immutable transaction; they do not create a transfer-specific ledger copy.

## 11. Design verification before approval

- [x] Internal location-to-location scope defined; inter-warehouse transfer explicitly excluded.
- [x] Shared inspection data model (`inspection_cases`, `inspection_evidence`, `inspection_dispositions`) defined with inbound and transfer context isolation invariants.
- [x] Transfer request/line persistence defined (`transfer_requests`, `transfer_lines`).
- [x] Source/destination balance movement using `lot_location_balances` defined with atomic transaction invariants.
- [x] Committed stock transfer block rule defined.
- [x] Outbound pre-dispatch inspection is excluded; `08` dispatches directly after picking.
- [x] Failed inspection disposition table with balance effects defined for inbound and transfer contexts.
- [x] Reconciliation and supervisor escalation path defined.
- [ ] Confirm which transfer types require approval and which may use an approved routine-transfer shortcut.
- [ ] Reconcile `inspection_cases` table names and polymorphic `source_ref` pattern with `01-core-data-model` migration ownership.
- [ ] Confirm `write_off` movement type with `01-core-data-model` (currently mapped to `inventory_reconciliation`).
- [ ] Confirm lot/location quantity and failed-physical-movement behavior with core inventory design.
- [ ] Confirm transfer approval policy/consumption with `09` and capabilities/RLS with `02`.
- [ ] Confirm Tier 1 scan-observation payload and rejected-sync behavior with `03`.
- [ ] Confirm evidence Storage, notifications, Realtime, idempotency, and runbooks with `04`.
- [ ] Confirm floor/office routes and feedback with `05`.
- [ ] Run `offline-sync-reviewer`, `rbac-rls-reviewer`, `design-system-auditor`, and `db-migration-verifier` before approval.

## Material expiry policy amendment (2026-11-04)

Status: Approved

The [Material expiry policy amendment](../00-steering/material-expiry-policy-amendment.md) R1–R8 and D1–D5 is incorporated into this feature's requirements/design/tasks. Product Owner explicitly approved implementation on 2026-11-04; System supplies the second specification sign-off under the standing convention after design reconciliation. Canonical storage/state/security choices are in `01`/`02`. Runtime implementation and verification remain separately tracked; approval is not a claim that tests or deployment passed.

Preserve held/rejected/quarantined exclusions; record return, reject, hold, or authorized write-off without silently deleting physically present stock or bypassing reservations.

The linked approved amendment governs this feature's expiry behavior. Its specification sign-offs authorize implementation; applicable unit, real-Postgres, security, integration and E2E checks remain mandatory before implementation completion is claimed.

## Reconciled design — inspection cases and sampling (2026-12-10)

Reconciled 2026-12-10 from approved amendments. Approval recorded in `00-steering/revision-log.md` (2026-12-10 approval entries). Open questions inside each amendment remain open.

- Case per lot group, linked to the quarantined lot segment and the WRR line.
- Sampling records a quantity by item-scoped lot and source Pallet ID. It writes a pallet event before the sampled quantity moves to an Inspection position; no individual box identity is created.
- Outcome transitions update `lot_location_balances` and `lots` status; they do not reopen the receiving line.
- Open: stored-stock case grain, sampling rule, hold reasons, re-inspection (`amendment-inspection-sampling-and-holds.md` §4).

## Approved outbound pick-damage design clarification (2026-12-21)

Outbound pick damage uses the source allocation as its reconciliation boundary. The worker records cumulative good, damaged, and missing carton counts; good includes already-picked and remaining-good cartons, with picked recorded as a separate sub-count. Their sum must equal the frozen reserved carton count and each quantity is derived from SPQ. No unaccounted remainder is implicitly accepted.

When every affected content and allocation on a physical pallet is moved intact to Inspection, preserve its existing Pallet ID. When only damaged stock is separated onto another physical pallet, create one child Pallet ID and preserve parent lineage. The child is a real physical pallet identity, never a database-only identity. The atomic transaction locks the source pallet/content/allocation/reservation, destination, pick list, and case; updates only conserved source and reservation deltas; and appends movement/audit evidence under one idempotency key. Any stale or incomplete state rolls back and keeps demand open.

Approval: Product Owner User, explicit answers in conversation, 2026-12-21; second approver System standing approval convention.

## Spec 14 quarantine-notice lifecycle contract (2026-12-18)

Opening a quarantine-linked inbound inspection case emits a `quarantine` attention notice to current global `inspection.resolve` capability holders through Spec 14. When the case is resolved, its notice is expired by the linked `wrr_item` source ID. The notice is generic, links to Master Inventory, and never changes the inspection case or disposition.

Approval: Product Owner User and standing second approver, 2026-12-18, under the approved Spec 14 per-user-work-routing amendment.

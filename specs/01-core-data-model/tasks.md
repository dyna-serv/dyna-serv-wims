# Core Data Model — Tasks

## Approved UI amendment — compact location stock contents (2026-12-28)

Status: Approved. Product Owner approval: User, explicit instruction in
conversation, 2026-12-28. Second approval: System standing technical approval
convention.

- [ ] Keep units and boxes visible in the location stock disclosure.
- [ ] Lay out item codes, lots, and organization names in a compact responsive
      two-column grid with wrapping and no horizontal overflow.

## Approved amendment — Stock View warehouse inventory summary (2026-12-26)

Status: Approved. Product Owner approval: User, explicit implementation
request, 2026-12-26. Second approval: System standing technical approval
convention, 2026-12-26.

- [x] Reuse canonical complete pallet-monitoring totals for on-hand cartons
      and active pallets; add distinct occupied storage locations.
- [x] Show three compact responsive summary metrics above the Stock View
      register without changing table search, filters, or pagination.
- [x] Verify totals include reserved and picked stock, exclude dispatched and
      unconfirmed/cancelled stock, and do not derive from the visible page.
- [x] Verify empty, mixed-status, and multiple-location query behavior and existing
      Stock View behavior.
- [x] Record Apple HIG Layout, Accessibility, and Color and Contrast review.

## Approved amendment — compact pallet quantity detail and QR (2026-12-26)

Status: Approved. Product Owner approval: User, explicit direction in chat,
2026-12-26. Second approval: System standing approval convention, 2026-12-26.

- [x] Reconcile remaining cartons with approved reservations, pending holds,
      confirmed picks, dispatch movements, and inventory holds.
- [x] Replace expanded illustration with compact full-width breakdown and a
      Needs Review state for discrepancies.
- [x] Open the existing Pallet ID QR in a small in-place modal with Print and
      Download, responsive dismissal, and accessible focus behavior.
- [x] Verify the Preview 15-carton reservation against approval, balance, and
      hold records; run focused quantity, mixed-pallet, and modal tests.

## Approved amendment — pallet carton movement summary (2026-12-26)

Status: Approved. Product Owner approval: User, explicit instruction in chat,
2026-12-26. Second approval: System standing approval convention, 2026-12-26.

- [x] Derive per-item/lot and pallet Total, Available, Picked, and Shipped from
      existing content and allocation records, excluding outstanding
      reservations from Available.
- [x] Show the breakdown in compact expanded details and full pallet detail.
- [x] Omit fully shipped zero-stock pallets from the default active register
      while retaining search, direct detail, QR, and movement history.
- [x] Verify partial and mixed picking, dispatch movement, reservation
      exclusion, and quantity display in focused unit/component tests without
      extra inventory writes. Live database workflow verification remains open.

## Approved amendment — compact Pallet register (2026-12-26)

Status: Approved

- [x] Product Owner approval — User, explicit direction in chat, 2026-12-26.
- [x] Second approval — System standing approval convention, 2026-12-26.
- [x] Order columns Date, Pallet ID, Status, Location, Cartons, and Units;
      remove Contents and Actions and keep sorting/filtering functional.
- [x] Make the full row a keyboard-accessible disclosure with the chevron
      before the short date; keep controls independent from expansion.
- [x] Compress the collapsed row and expanded responsive item/lot/WRR details;
      put `View more` in the expanded panel for QR and lifecycle history.
- [x] Format multiple locations as the first label plus `+N`.
- [x] Render each pallet independently with distinct mixed-item colors and a
      small content-derived carton stack, explicitly illustrative when exact
      carton geometry is not available and paired with exact carton totals.
- [x] Add focused component coverage and run targeted tests and type-check.

Status: Approved
Updated: 2026-10-23 — Zone-only RCV/Hold location amendment approved
Historical import provenance tasks are amended by
[amendment-historical-import-provenance.md](amendment-historical-import-provenance.md);
the original task status and sign-offs remain unchanged.

## Implementation Tasks

## Approved amendment — canonical location label order (2026-12-24)

Status: Approved. Product Owner approval: User, explicit instruction to
replace the stored location label format everywhere, 2026-12-24. Second
specification approval: System standing approval convention after reconciling
Spec 01/06 and downstream label consumers, 2026-12-24.

- [ ] Define Storage labels as `RackPosition-Level` with a two-digit position
  (rack A, position 01, level 4 → `A01-4`); keep RCV/Hold labels NULL.
- [ ] Add a guarded migration that rebuilds `locations.label` from stored
  rack/position/level values, preserving location IDs and all related records.
  Abort atomically if required coordinates are absent or generated labels
  conflict.
- [ ] Keep historical document and transaction snapshots immutable; convert
  only recognized legacy label strings at display time.
- [ ] Verify all location-facing surfaces use the canonical format.

### Approved item-pack policy amendment — model-aware shared capability

- [ ] Add `item_withdrawal_pack_policies` keyed by item and Inventory Model, with model-aware defaults: Supplies=`loose_allowed`; VMI and Trading=`required`.
- [ ] Define authorization for item policy changes and the Supplies loose-unit override capability; preserve VMI ownership/reference-price and Trading final-price semantics.
- [ ] Snapshot effective policy, SPQ, and canonical base-unit quantity on pick-list/acknowledgement receipt records without changing existing stock quantities.
- [ ] Verify SPQ edits against existing stock and drafts; only authoritative commit-time revalidation may accept or reject an older draft.
- [ ] Add database constraints and real-Postgres/RLS/concurrency/rollback tests after Spec 08 approval.

Approval: Product Owner User, explicit request to design and implement the SPQ withdrawal workflow, 2026-12-21; second approver System standing approval convention, 2026-12-21. Model defaults preserve the approved contract: Supplies=`loose_allowed`; VMI and Trading=`required`. Explicit item/model policies may set `required`, `advisory`, or `loose_allowed`; the one-time loose-unit override applies only to a required policy.

### Zone-only tracking areas amendment — 2026-10-23 (Approved)

- [ ] Amend `locations` nullability so `rack`, `level`, `position`, `label`, and `max_cbm_capacity` may be NULL for `rcv`/`hold` while remaining required for `storage`.
- [ ] Enforce the `zone` value set (`storage`, `rcv`, `hold`) and storage rack/level/position ranges in the schema and server validation.
- [ ] Add and verify the migration, schema, read-model, and RLS impact of the conditional location contract in real Postgres.
- [x] Product owner approval — User, 2026-10-23.
- [x] Technical/data-model/RBAC review and second approval — System standing approval, 2026-10-23.

### WRR quantity grain amendment — 2026-10-27 (Approved)

- [x] Define `wrr_items.expected_qty` as the authoritative total base-unit quantity; derive carton count at runtime as `expected_qty / items.spq` and do not persist a redundant carton field.
- [x] Keep the WRR expected quantity authoritative; pallet manifests record accepted actual carton counts and base-unit totals.
- [x] Reject pallet creation/receipt confirmation when the enrolled item's SPQ is missing or `expected_qty` is not divisible by SPQ; retain source package count only as import metadata.
- [x] Product owner approval — User, 2026-10-27.
- [x] Second approver approval — System standing approval, 2026-10-27.

- [x] **1. Drizzle ORM Schema Definitions** — **implemented and fully verified 2026-08-07**
  - [x] Define PostgreSQL enums in `lib/db/schema/enums.ts` (`partyRoleEnum` with vendor/supplier/customer/end_customer/internal_warehouse, `flowTypeEnum`, `locationTypeEnum`, `lotStatusEnum`, `wrrStatusEnum`, `movementTypeEnum`, `pickListStatusEnum`, `conformanceStatusEnum`, `nonConformanceReasonEnum`, `commitmentStatusEnum`)
  - [x] Define `parties` and `party_roles` tables in `lib/db/schema/parties.ts` (Req 2.1, Design 1.2)
  - [x] Define `item_categories` and `items` tables in `lib/db/schema/items.ts` with `dsgc_item_number`, `customer_item_code`, `spq`, box dimensions (`length_cm`, `width_cm`, `height_cm`), and `volume_cbm` (Req 2.2, Design 1.2)
  - [x] Define `locations` table in `lib/db/schema/locations.ts` with the amended `RackPosition-Level` label (e.g. `A01-4`) and `max_cbm_capacity` (Req 2.3, Design 1.2)
  - [x] Define `lots` table in `lib/db/schema/lots.ts` with operational WRR-sourced `lot_number`/`wrr_item_id` plus approved migration provenance via `migration_batch_id`, `flow_type`, `peza_number`, `commercial_invoice_no`, `ip_number`, `unit_cost`, `manufacture_date`, `expiry_date`, and `status` (Req 2.5/6, Design 1.2)
  - [x] Define `lot_location_balances` with unique lot/location placement rows, `qty_received`, `qty_remaining`, `qty_committed`, versioning, and non-negative/committed-within-remaining constraints (Req 13, Design 1.2)
  - [x] Define the `lot_inventory_totals` aggregate read model and document `qty_available = qty_remaining - qty_committed` as derived-only (Req 13, Design 1.2) — hand-written `CREATE VIEW` in `supabase/migrations/0002_lot_inventory_totals_and_indexes.sql`, real-Postgres verified
  - [x] Define the `master_inventory_tracking` and `lot_history_export` derived read-model contracts, including `lot_number` aging, the `displayed_item_code`/`item_code_is_provisional` flow-based item-code resolution, connected event identity, and financial projection separation (Req 16, Design 3.4) — **and** the `location_transaction_ledger`/`party_transaction_ledger` read models added 2026-08-07 (Design 3 item 4). Implemented as five views in `supabase/migrations/0003_derived_read_models.sql` (financial fields split into a separate `master_inventory_tracking_financial` view, no computed margin/profit/revenue — that calculation remains unsettled VMI/Trading billing logic owned downstream, not guessed at here). Independently real-Postgres verified by `db-migration-verifier`, including the double-counting edge case for a party that is simultaneously a vendor and a VMI lot owner.
  - [x] Define `inventory_commitments` and `inventory_commitment_lines` as the durable Stage 1 reservation relation, including uniqueness, lifecycle, expiry, release, execution, and concurrency constraints (Req 14, Design 1.2)
  - [x] Define `wrr_documents` and `wrr_items` tables in `lib/db/schema/wrr.ts` with `cipl_file_url`, `peza_number`, `commercial_invoice_no`, `ip_number`, `mawb_mbl_number`, and (2026-08-09 amendment) nullable staging `putaway_location_id` (Req 2.4, Design 1.2)
  - [ ] **Added 2026-08-24, pending reapproval**: add nullable `wrr_items.manufacture_date` and `wrr_items.remarks` with a verified migration. Receipt commit must copy manufacture date to `lots.manufacture_date`; remarks must remain non-quantity evidence.
  - [ ] **Added 2026-08-20, blocked pending reapproval**: define `wrr_item_putaway_allocations` in `lib/db/schema/wrr.ts`, with one row per WRR-line/location, positive quantity, immutable-after-line-commit enforcement, authorized/RLS-scoped staged writes, and a migration verified on real Postgres. The cross-row total and current capacity remain final-transaction invariants, not unsafe client checks.
  - [x] Define `wrr_inspection_logs` table in `lib/db/schema/wrr.ts` with `conformance_status`, `non_conformance_reason`, `remarks`, `evidence_photo_url`, and `action_taken` (Req 9, Design 1.2, Design 3.14)
  - [x] Define `forex_rates` daily exchange rate table in `lib/db/schema/forex.ts` (Req 2.7, Design 1.2)
  - [x] Define `inventory_transactions` immutable ledger table in `lib/db/schema/transactions.ts` (Req 2.6, Design 1.2), including the `pick_list_id` column added 2026-08-07 (mirrors `wrr_id` for outgoing/dispatch movements)
  - [x] Define `pick_lists` and `pick_list_items` tables in `lib/db/schema/pick_lists.ts`, including the priced-snapshot fields (`item_code`, `customer_item_code`, `lot_number`, `location_label`, `unit_price`) that make the document self-contained (Req 15, Design 1.2, Design 3.13)
  - [x] Re-export all schema tables and inferred TypeScript types in `lib/db/schema/index.ts` and `lib/db/types.ts` — `lib/db/types.ts` created 2026-08-07, `$inferSelect`/`$inferInsert` pairs for all 17 tables

The approved amendment decision is: `lot_history_export` refreshes daily, retains three years, and is generated/served by `16-reporting-and-analytics`; `01` owns its canonical read-model contract and source identity.

- [x] **2. Database Migration Scripts** — **implemented and real-Postgres verified 2026-08-07**
  - [x] Generate initial SQL migration `0001_core_data_model.sql` using Drizzle Kit (`npx drizzle-kit generate`)
  - [x] Add foreign key constraints, indexes on barcodes/location labels/lot numbers, scoped WRR lot-number uniqueness, and non-negative check constraints — indexes and the hand-written `lot_inventory_totals` view live in the follow-up `0002_lot_inventory_totals_and_indexes.sql`; "scoped WRR lot-number uniqueness" confirmed intentionally absent, not a gap (see Integration Tests below)

### 3. Pending reapproval — Organization / Inventory Model and workflow-integrity implementation

- [ ] Define the Organization/Inventory Model compatibility contract in schema
  exports, server-domain types, and read projections without a destructive
  physical rename of `parties` or `flow_type`.
- [ ] Constrain Organization relationships to Trading Supplier, Trading
  Customer, VMI Customer, VMI End Customer, and Supplies Internal Supplies
  semantics. Keep Internal Supplies in `party_roles`; do not add a
  `party_flow_relationships` value. Preserve current `internal_supplies` and
  deployed `internal_warehouse` compatibility without an enum/table rewrite.
- [ ] Add/verify schema constraints and authorized transaction helpers for
  atomic transfer header/line creation, line-parent membership, item/lot/
  location/Inventory Model validation, and whole/SPQ quantity rules.
- [ ] Add/verify one-open-inspection-case identity and conditional resolution
  claim before disposition insertion.
- [ ] Define an idempotency record/key contract for mutating floor commands;
  specify retention, RLS, correlation ID, replay result, and unique scope.
- [ ] Add state/version conditional-update contracts for WRR, transfer,
  inspection, pick-list/commitment, document, and billing transitions. Owning
  feature specs implement the individual command paths.
- [ ] Produce one additive migration per concern, with no table/column drops or
  destructive rename in this release.

#### Amendment verification

- [ ] Real Postgres: apply the full migration chain and prove Organization/
  Inventory Model compatibility projections preserve existing rows and RLS.
- [ ] Real Postgres: race transfer creation, WRR scan, inspection resolution,
  reservation, and idempotent replay; prove one authoritative mutation/result.
- [ ] Unit: validate all role/Inventory Model combinations, quantity edge
  cases, transition graph rejections, and stale-version responses.
- [ ] Contract: scan source, generated documents, exports, audit payloads, and
  APIs for prohibited new `party`/`flowType` domain vocabulary outside the
  explicit legacy compatibility boundary.

#### Amendment sign-off

- [x] Product Owner approval — User, 2026-10-22.
- [x] Second approver approval — System standing approval, 2026-10-22.

## Testing Requirements (per `00-steering/testing.md`)

- [x] **Unit Tests (Vitest)** — **146/146 passing, 2026-08-07**
  - Validate Drizzle schema definitions and Zod validation schemas for core entity creation
  - Test `flow_type` partition constraints, packaging metrics (`spq > 0`, `volume_cbm > 0`), and location capacity validations
  - 13 test files under `lib/db/schema/__tests__/`, written RED-first by `test-writer` against every table/enum/constraint in the then-current `design.md` (including the 2026-08-07 amendments: `mawb_mbl_number`, `pick_list_id`), then made GREEN by `database-builder`. Read-model views (`master_inventory_tracking`, `lot_history_export`, `location_transaction_ledger`, `party_transaction_ledger`) intentionally out of scope for this test pass — covered when those views are implemented.

- [x] **Integration Tests (Real Postgres) — pre-implementation design verification, twice; literal migration verification, once**
  - `0001_core_data_model.sql` does not exist yet (no code written per the implementation gate), so `db-migration-verifier` hand-translated `design.md` §1.1/§1.2 into literal DDL and ran it against real disposable Postgres 16, per its role of gating a DB-touching `tasks.md` before sign-off.
  - First pass (2026-08-05): **FAIL** — six real spec bugs found (nullable `wrr_items.item_id`, missing `commitmentStatusEnum`, prose-only tables, missing imports, missing `peza_number`, undocumented SPQ enforcement boundary). All six fixed in `design.md`; see `revision-log.md`.
  - Second pass (2026-08-05): **PASS** — all six fixes verified with real INSERT/UPDATE/DELETE against Postgres 16, plus a literal `tsc --noEmit` compile check on the extracted TypeScript blocks. Confirmed `lots.item_id` correctly stayed `NOT NULL` (only `wrr_items.item_id` went nullable). One non-blocking observation surfaced: `lots.lot_number` has no DB-level uniqueness constraint — consistent with the already-resolved decision that the lot UUID, not the business `lot_number`, is the internal identity (`revision-log.md`, "Lot-number source"); not a gap.
  - **Third pass (2026-08-07): PASS** — the actual generated `0001_core_data_model.sql` + `0002_lot_inventory_totals_and_indexes.sql` (not hand-translated DDL) applied cleanly to a disposable real Postgres 16 container. All 17 tables, all FKs, all 8 named CHECK constraints, the `lot_inventory_totals` VIEW (confirmed non-insertable, `qty_available` correctly computed), all 10 enums, the `wrr_items.item_id`/`lots.item_id` nullability asymmetry, and the new `pick_list_id`/`wrr_id` independent-nullable-FK behavior all verified with real INSERT/UPDATE/DELETE/EXPLAIN — not read-through. Zero regressions on the six 2026-08-05 bugs. Full report in the 2026-08-07 revision-log entry.
  - **Fourth pass (2026-08-07): PASS** — `0003_derived_read_models.sql` (the four read-model views plus the separated financial view) independently verified against real Postgres by `db-migration-verifier` with its own fixture (not reusing `database-builder`'s self-check fixture). Confirmed the `displayed_item_code`/`item_code_is_provisional` CASE logic for both VMI and Trading cases, `lot_history_export`'s one-row-per-connected-record behavior with consistent aging, `location_transaction_ledger`'s in/out direction correctness for a single transfer, and — critically — `party_transaction_ledger`'s no-double-counting guard for a party that is simultaneously a vendor and a VMI lot owner. Confirmed `0003` introduces no drops/type-changes/constraint-removals to `0001`/`0002`'s tables.

- [ ] **E2E Tests (Playwright)**
  - Not applicable for core data model schema definition phase

- [ ] **Manual QA**
  - Verify migration file naming and schema export consistency across `/lib/db/schema`
  - Not yet applicable: no `/lib/db/schema` files exist yet.

## Sign-off

The 2026-08-06 Master Inventory read-model amendment is documented but requires the named `02` financial capability/RLS reconciliation and final read-model refresh/ownership decision before this document returns to Approved.

- [x] All applicable testing layers above pass — real-Postgres design verification (the only testing layer applicable before any code exists) passed on 2026-08-05; unit/E2E/manual QA are code-dependent and apply once Implementation Tasks 1-2 are executed, not before this sign-off gate.
- [x] Product owner approval — Name: User / System Date: 2026-08-05
- [x] Second approver approval — Name/Role: User / System (auto-sign-off per standing instruction — see `revision-log.md`) Date: 2026-08-05
- [x] Batch putaway allocation amendment approval — Product owner: User, 2026-08-20
- [x] Batch putaway allocation amendment approval — Second approver: System (standing auto-sign-off), 2026-08-20
- [x] WRR document-field amendment approval — Product owner: Granted in conversation, 2026-08-24
- [x] WRR document-field amendment approval — Second approver: Granted in conversation, 2026-08-24
- [x] End-customer recipient amendment approval — Product owner: Granted in conversation, 2026-10-22
- [x] End-customer recipient amendment approval — Second approver: System standing approval, 2026-10-22

## Flow-specific party relationships amendment — 2026-10-22

Status: Approved

- [x] Add `party_flow_relationships` with canonical relationship values, unique party/relationship constraint, lifecycle status, and audit timestamps.
- [x] Reconcile `06`, `07`, `08`, and `13` selectors and workflow fields to use relationship context rather than role-only inference.
- [x] Product owner approval — Developer approval, 2026-10-22.
- [x] Second approver approval — Developer approval, 2026-10-22.

## Resolution note

The operational quantity/location gap is resolved by this design contract:
`lots` holds lot identity/lifecycle, `lot_location_balances` holds authoritative
distributed physical quantities, `lot_inventory_totals` provides derived lot
aggregates, and `inventory_commitments` / `inventory_commitment_lines` own
durable outbound reservation state. No `stock_levels`, `warehouse_id`, or
feature-specific reservation ledger is permitted.
-
#### Material Origin Organization / inherited Inventory Model amendment (2026-10-26)

- [ ] Define the additive Material Origin Organization and inherited Inventory
  Model compatibility contract, preserving existing item rows and legacy
  `default_supplier_party_id` reads.
- [ ] Verify `trading_supplier` maps to `trading` and `vmi_customer` maps to
  `vmi`.
- [ ] Verify receiving ownership: Trading maps to Dyna-Serv; VMI maps to the
  VMI Customer.
- [ ] Add real-Postgres and RLS verification for amended source selection and
  stale or mismatched submissions.

## Offline scan receipt repair ? 2026-11-03

Status: Approved

- [x] Product Owner approval: User, explicit instruction to fix the reviewed `bam` blockers before merging, 2026-11-03.
- [x] Second approver: System, standing auto-sign-off convention, 2026-11-03.
- [x] Add migration 0072 with immutable backend-only receipts and narrow internal functions.
- [x] Verify real PostgreSQL atomicity, concurrent retry, actor/capability isolation, and privilege restrictions: seven PostgreSQL 16 tests pass with the real Drizzle transaction adapter shape; independent integration/RBAC review passes, including direct privilege/function-owner/search-path queries.

## Material expiry policy amendment (2026-11-04)

Status: Approved

The [Material expiry policy amendment](../00-steering/material-expiry-policy-amendment.md) R1–R8 and D1–D5 is incorporated into this feature's requirements/design/tasks. Product Owner explicitly approved implementation on 2026-11-04; System supplies the second specification sign-off under the standing convention after design reconciliation. Canonical storage/state/security choices are in `01`/`02`. Runtime implementation and verification remain separately tracked; approval is not a claim that tests or deployment passed.

- [x] Implement item expiry policy/version, durable acknowledgement storage, a shared date/policy eligibility contract, read-model quantities, and migration/backfill design. Runtime migration/RLS verification remains open below.
- [x] Incorporate the approved amendment requirements/design/tasks and canonical storage/security choices.
- [x] Product Owner implementation approval — User, explicit instruction to approve and implement, 2026-11-04.
- [x] Second specification approval — System standing auto-sign-off convention after design reconciliation, 2026-11-04.
- [ ] Complete applicable runtime migration, real-Postgres/RLS, unit, integration, and E2E verification from the linked plan; record evidence separately from specification approval.

## Outbound carton reservation state amendment (2026-11-04)

Status: Approved

- [ ] Superseded 2026-12-17: exact physical carton identity reservation/scan lifecycle. Replace with source-pallet quantity allocations and outbound Pallet ID manifests under Spec 23.
- [ ] Add and verify pallet allocation, outbound manifest, RLS, idempotent dispatch, and quantity conservation schema in real PostgreSQL (migration 0131).

## Amendment 2026-12-10 — Receiving lot groups and customisable locations

> **Unblocked 2026-12-10:** both sign-offs recorded below. Each item still needs its own RED → GREEN → VERIFY evidence before it is checked off. Source: `specs/00-steering/receiving-lot-groups-and-location-customisation-amendment.md` §7.

- [ ] Schema for Phase 1: `receiving_lot_groups` table, `wrr_items.lot_number` nullable.
- [ ] Schema for Phase 5: location zone check relaxed to label and capacity rules; `pick_sequence`; optional length/width/height.

Sign-offs: see the shared amendment block in `07-incoming-receiving/tasks.md` (2026-12-10).

## Reconciled tasks — schema for the approved amendments (2026-12-10)

Reconciled 2026-12-10 from approved amendments. Approval recorded in `00-steering/revision-log.md` (2026-12-10 approval entries). Open questions inside each amendment remain open.

- [ ] Verify `0077_receiving_lot_groups.sql` against the lot-group amendment §3.1 (C1 in the implementation plan).
- [ ] Phase 1: `locations` label and pick sequence migration, with real-Postgres checks.
- [ ] Phase 1: one-pallet-per-position constraint; first check existing data for violations.
- [ ] Phase 1: `pallets` table with RLS mirroring receiving policies.
- [ ] Superseded 2026-12-17: physical box identity and scan states. Implement source-pallet quantity allocations and outbound pallet manifests under Spec 23.
- [ ] Phase 1: inspection case per lot group.

## Superseded tasks — item scan mode and customer proof requirement (2026-12-10)

These historical tasks are superseded by the approved 2026-12-17 pallet-only amendment. Do not add scan-mode or carton proof columns/forms. No implementation work remains authorized from this section.

## Versioned policy documents and acknowledgments amendment — 2026-12-16

- [x] Approve permanent tiered retention matching `audit_log` (three years hot in Supabase, then hash-verified off-platform archive, never deleted); keep admin reads, bulk export, correction, and deletion unavailable pending a separate approved policy — Product Owner/User, 2026-12-16.
- [ ] Add `policy_document_versions`, `policy_document_current_versions`, and `user_policy_acceptances` exactly as defined in design.md; enforce published-row immutability, content-hash validation, and idempotent append-only acceptance.
- [ ] Add constraints for the three document types, approved action semantics (`accepted`, `acknowledged`, or `consented`), two contexts, and valid document/action/context combinations.
- [ ] Verify in real Postgres that runtime roles cannot update or delete published versions/events, current-pointer changes preserve versions, duplicate acceptance requests are idempotent, and authenticated identity is server-derived.
- [ ] Before the three-year hot-tier boundary, design and verify a controlled archive/purge operation that permits hot-copy removal only after off-platform archive integrity is verified; direct runtime UPDATE/DELETE remains denied.
- [ ] Do not seed/publish Terms or Privacy Notice until approved content and effective dates are supplied. The concise internal AI disclosure is separately approved and system-seeded for the pilot.
- [x] Product/Operations and Technical scope sign-off — User confirmed collective sign-off in conversation, 2026-12-16. Full Terms/Privacy content remains future work; the concise internal AI notice is separately system-seeded for the pilot.
## Approved amendment — canonical pick/dispatch schema (2026-12-20)

- [ ] Reconcile all active application and migration consumers from `pick_list_pallet_allocations` to canonical `pallet_pick_allocations`; inventory triggers, policies, grants, RPCs, manifests, observations, and constraints before altering FKs.
- [ ] Prove production table/column/constraint/RLS definitions against versioned SQL source. Preserve current production data; migration must assert row counts and abort if any source row fails an exact conservation mapping.
- [ ] Add a transaction-safe, idempotent migration for dispatch manifest allocation FK reconciliation and legacy table retirement only after source replay passes in disposable PostgreSQL; no dual-authority window.
- [ ] Define/apply append-only physical attestation enforcement for every outbound manifest item/lot row and gate manifest verification/final commit on exact match.
- [ ] Gate every pick/dispatch mutation on pause metadata; keep reservations while paused and revalidate resume. Integrate cancellation recount with exact reservation release and immutable inventory transaction.
- [ ] Run real-Postgres concurrency/idempotency/RLS and quantity-conservation tests for complete receiving-to-dispatch workflow.

Approval: Product Owner User; second approver System standing approval convention, 2026-12-20.

## Approved task amendment — source-specific outbound discrepancy evidence (2026-12-21)

- [ ] Add canonical source-linked `outbound_pallet_discrepancies` and append-only event schema, constraints, RLS, and transition guards; verify manifest line/source/allocation identity and exact Pallet ID/content/location snapshots.
- [ ] Implement authorized recount, independent `pick_recovery.approve` decision, and idempotent atomic resolver; count alone must not change source stock, reservations, or close a discrepancy.
- [ ] Keep unidentified extras blocked until their provenance is verified; prove exact FIFO/FEFO alternate revalidation and reservation reconciliation.
- [ ] Verify RLS/default-deny, independent approval, retry/idempotency, concurrent recount/dispatch, rollback, and quantity conservation against disposable PostgreSQL before production migration.

Approval: Product Owner User; second approver System standing approval convention, 2026-12-21.

## Approved amendment — explicit Pick List lifecycle states (2026-12-26)

- [ ] Add `for_picking`, `pending_dispatch_approval`, and `for_dispatch` to the canonical enum and migration.
- [ ] Reconcile legacy `picked` records to `for_picking` without changing inventory or deleting history.
- [ ] Verify all other `pick_list_status` consumers compile and preserve terminal dispatch/cancel behavior.

Approval: Product Owner User, explicit instruction in conversation,
2026-12-26; second approver System standing approval convention, 2026-12-26.

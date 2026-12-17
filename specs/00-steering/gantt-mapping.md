# Gantt-to-Spec Mapping — Delivery Tracking Layer
Status: Active
Last Updated: 2026-11-04

## Material expiry policy amendment — 2026-11-04

Product Owner business direction approved: item-level **Block release** / **Allow with acknowledgement**, warning/reason/audit, receiving and stored-stock handling, dispatch revalidation and reservation recovery, and controlled disposition. Detailed requirements/design/task work is tracked in [Material expiry policy amendment](material-expiry-policy-amendment.md) across `01`, `02`, `06`, `07`, `08`, `10`, `11`, `14`, and `16`.

Delivery status: **Specification amendment drafted; runtime implementation not started for this amendment.** Existing feature approvals and milestone completion figures do not imply delivery of expiry handling. Canonical persistence/eligibility design, authorization review, feature reconciliation, and applicable verification remain amendment gates; no delivery date or new implementation-completion percentage is asserted.

---

This sits above the spec folders, not inside them. It maps delivery work to feature specs and records both specification approval and implementation status. Older schedule estimates and status rows may lag the feature `tasks.md`; use those task files and `revision-log.md` for the latest verification evidence, and reconcile this table when they change.

The delivery flow remains **Requirements → Design → Tasks → Approval → Implementation → Verification → UAT**. Schedule estimates and percentages in this file are historical unless the implementation status cites a current evidence record.

---

## Milestone 1 — Receiving & Core Inventory Transfers

| # | Gantt task | Schedule | Overall % | Mapped spec(s) | Spec Status (Drafting / Approved) | Implementation Status |
|---|---|---|---|---|---|---|
| 1.1 | Repository and development environment setup | 7/31 – 8/5 | 100% | Pre-spec scaffolding | **Approved** (Next.js 15 + Drizzle + Supabase + Tailwind skeleton scaffolded 2026-08-07; `build-doctor`-confirmed green build) | Done |
| 1.2 | Core inventory data model and database schema | 7/31 – 8/5 | 100% | `01-core-data-model` | **Approved** (2026-08-24 WRR document-field amendment approved in conversation) | Implemented baseline; amendment authorized |
| 1.3 | Warehouse user authentication and RBAC | 7/31 – 8/5 | 100% | `02-rbac-roles`, `21-user-profile-and-settings` | **Approved** (dynamic RBAC amendment approved 2026-11-03) | Dynamic custom-role and account-access editors implemented; 80-migration isolated PostgreSQL WASM verification and local checks passed 2026-11-03. Hosted migration application and authenticated browser lifecycle E2E remain unchecked; see `02/tasks.md`. |
| 1.4 | Receiving and inspection interface | 7/31 – 8/5 | 0% | `07-incoming-receiving`, `05-ui-shell` | **Approved** (2026-08-24 WRR form/read-only/print field ownership amendment) | WRR staging/edit/print, floor receiving, pallet location/QR/confirmation, and ledger surfaces implemented; visual inspection, offline policy, browser/scanner QA and linked pallet allocation verification remain open in `07/tasks.md`. Percentage is not re-estimated. |
| 1.5 | Receiving transaction and lot creation logic | 7/31 – 8/5 | 0% | `07-incoming-receiving` | **Approved** (2026-08-24 WRR-line manufacture date/remarks amendment) | Batch receipt and storage-only pallet allocation code is implemented, including migrations 0132–0133 and location/pallet tracing; real-Postgres retry/RLS, E2E, and concurrency evidence remain open in `07/tasks.md`. Percentage is not re-estimated. |
| 1.6 | Internal inventory transfer requests | 8/6 – 8/11 | 100% | `11-transfer-and-inspection` | **Approved** (2026-08-06 Daily Inspection/split-disposition amendment; Master Inventory initiation decision resolved) | Ready for Dev |
| 1.7 | Transfer approval and authorization workflow | 8/6 – 8/11 | 100% | `09-approval-queue` | **Approved** (all three documents and both sign-offs complete 2026-08-06) | Ready for Dev |
| 1.8 | Receiving, transfer, quantity, and location validation | 8/6 – 8/11 | 0% | Part of `07` & `11` | **Not Started** | Not Started (Blocked by Spec) |
| 1.9 | Receiving and transfer unit/integration testing | 8/6 – 8/11 | 0% | `testing.md` | **Process Approved** | Not Started (Awaiting code) |
| 1.10 | Milestone 1 inventory review and launch | — | 0% | Sign-off gate | **Not Started** | Not Started |

---

## Milestone 2 — Classification & Inventory Processing

| # | Gantt task | Mapped spec(s) | Spec Status | Implementation Status |
|---|---|---|---|---|
| 2.1 | Item category and subcategory management | `17-product-categorization-and-classification` | **Approved** (all three documents and both sign-offs complete 2026-08-06) | Ready for Dev |
| 2.2 | Item classification and flow validation | `17-product-categorization-and-classification` | **Approved** (all three documents and both sign-offs complete 2026-08-06) | Ready for Dev |
| 2.3 | Barcode and QR item identification | `18-barcode-integration` | **Approved** (all three documents and both sign-offs complete 2026-08-06; FR-2.3 scoped 1D exception reconciled) | Ready for Dev |
| 2.4 | FIFO/FEFO pick-list generation | `08-outgoing-withdrawal-and-two-stage-commitment`, `10-pick-list-and-acknowledgement-receipt` | **Approved** (2026-08-24 Master Inventory-backed pick-list field contract; existing `08` R1.8 DRA import contract) | Implemented — Multi-item draft and full DRA review/mapping with cumulative FIFO/FEFO preview, 2026-11-04. 59 DRA-focused tests, allocation regressions, TypeScript, and production build pass; broader-suite limits recorded in `revision-log.md`. |
| 2.5 | Inventory picking and quantity verification | `08-outgoing-withdrawal-and-two-stage-commitment` | **Approved** (2026-08-06 direct post-picking dispatch amendment; 2026-08-24 dispatch-time barcode-scanning amendment, both approvals granted) | In Progress — Stage 2 dispatch completed, multi-item pick list drafting implemented, dispatch-time barcode scanning verified |
| 2.6 | Receiving-to-picking inventory process integration | Cross-cutting | **Not Started** | Not Started |
| 2.7 | Classification and picking testing/fixes | `testing.md` | **Process Approved** | Not Started |
| 2.8 | Milestone 2 inventory processing review and launch | Sign-off gate | **Not Started** | Not Started |

---

## Milestone 3 — Inventory Control & Analytics

| # | Gantt task | Mapped spec(s) | Spec Status | Implementation Status |
|---|---|---|---|---|
| 3.1 | Master inventory monitoring dashboard | `16-reporting-and-analytics` | **Approved** (2026-08-06 lot-aging, financial-gate, bulk grouping, and connected-history export amendment; PO decisions resolved) | Ready for Dev |
| 3.2 | Reorder-level and low-stock alerts | `14-notifications-and-alerts` | **Approved** (all three documents and both sign-offs complete 2026-08-06) | Ready for Dev |
| 3.3 | Immutable inventory movement history | `16-reporting-and-analytics` | **Approved** (all three documents and both sign-offs complete 2026-08-06) | Ready for Dev |
| 3.4 | Inventory valuation and stock reports | `16-reporting-and-analytics` | **Approved** (all three documents and both sign-offs complete 2026-08-06) | Ready for Dev |
| 3.5 | Inventory analytics and trend dashboard | `16-reporting-and-analytics` | **Approved** (all three documents and both sign-offs complete 2026-08-06) | Ready for Dev |
| 3.6 | VMI CBM storage billing calculations | `12-vmi-billing` | **Approved** (2026-08-19 full rewrite — SOA billing pipeline model replaces the 2026-08-06 CBM-only period-average design; grounded in real June 2026 billing data; `vmi_contract_terms` is an effective-dated rate-version history, not a single mutable row, per the 2026-08-19 A.9 decision; all three documents and both sign-offs complete) | In Progress — Task Groups B and C both fully done (schema incl. B.11 amendment; movement-query engine, daily balance replay/storage charge, the full nightly `pg_cron`+Edge-Function pipeline, and the backfill utility — all implemented, tested, real-Postgres-verified where applicable). `08`'s Stage 2 placeholder-transaction gap (previously blocking VMI's OUT-side CBM) fixed and verified 2026-08-20 — see `08`'s own `tasks.md`. Task Group D (period close, four-document generation) not started, blocked in part on `04`'s PDF pipeline; E–H not started |
| 3.6a | Trading order pricing and margin calculations | `13-trading-orders-and-pricing` | **Approved** (2026-08-19 full rewrite — rate-card pricing model replaces the 2026-08-06 `trading_orders` lifecycle design entirely, no order entity; all three documents and both sign-offs complete; taxes/discounts/returns/post-dispatch-corrections policy explicitly still open per Task 1, to be resolved during Task 4 implementation) | In Progress — Task 2 (schema) and Task 3 (RBAC capabilities + default-deny RLS, `0036`/`0037`, both real-Postgres-verified) done; Task 4 mostly done (margin-calc math, price resolution, freeze command, override flow, margin/cost redaction — all implemented, tested, `rbac-rls-reviewer`/`offline-sync-reviewer`-passed; CRUD routes and `08` pick-list-generation wiring still open). Tasks 5–8 not started |
| 3.7 | Inventory dashboard performance optimization | Cross-cutting perf, `04/05` | **Not Started** | Not Started |
| 3.8 | Cross-module inventory integration testing | `testing.md` | **Process Approved** | Not Started |
| 3.9 | Milestone 3 inventory control review and launch | Sign-off gate | **Not Started** | Not Started |
| 3.10 | Warehouse map visualization | `25-warehouse-map-visualization` | **Approved** (2026-10-21) | Ready for Dev |
| 3.11 | Physical stock count and reconciliation | `26-stock-count-and-reconciliation` | **Approved** (2026-10-27) | Runtime present (migration `0068`, cycle-count server actions, queries, and Master Inventory tab); feature-specific automated/browser verification remains open in `tasks.md` |

---

## Milestone 4 — Final Handover & Deployment

| # | Gantt task | Mapped spec(s) | Spec Status | Implementation Status |
|---|---|---|---|---|
| 4.1 | Final inventory system integration | Cross-cutting | **Not Started** | Not Started |
| 4.2 | End-to-end inventory workflow testing | `testing.md` | **Process Approved** | Not Started |
| 4.3 | Inventory system bug fixing and optimization | Cross-cutting | **Not Started** | Not Started |
| 4.4 | Inventory workflow user acceptance testing | `20-documentation-training-and-uat` | **Approved** (all three documents and both sign-offs complete 2026-08-06) | Ready for Dev |
| 4.5 | Technical inventory system documentation | `20-documentation-training-and-uat` | **Approved** (all three documents and both sign-offs complete 2026-08-06) | Ready for Dev |
| 4.6 | Inventory user manual completion | `20-documentation-training-and-uat` | **Approved** (all three documents and both sign-offs complete 2026-08-06) | Ready for Dev |
| 4.7 | Administrator inventory system training | `20-documentation-training-and-uat` | **Approved** (all three documents and both sign-offs complete 2026-08-06) | Ready for Dev |
| 4.8 | Production deployment of the inventory system | `04-services-and-infrastructure` | **Approved** (all three documents and both sign-offs complete 2026-08-06) | Ready for Dev |
| 4.9 | Dispatch scheduling and delivery tracking | `19-dispatch-scheduling-and-delivery-tracking` | **Deferred** (number reserved for future dispatch scheduling/tracking; not part of current delivery scope) | Deferred |
| 4.10 | Final client inventory validation | Project closure | **Not Started** | Not Started |
| 4.11 | Final inventory system handover and acceptance | Sign-off gate | **Not Started** | Not Started |

---

## Standing Rule
Every time a new spec is drafted or changes status, check this table for rows that reference it and update the status column. This table is only useful if it stays current — treat a stale row here as a bug the same way an undocumented design token is a bug (per `ui-ux-design-plan.md` §13's governance principle).

## Billing & Pricing Completion Plan — 2026-09-12 Rebaseline

The original milestone percentages mixed specification progress, backend
implementation, UI completion, and end-to-end readiness. The billing rows are
now tracked by shippable exit gates. The detailed plan is in
`specs/00-steering/billing-implementation-plan.md`.

| Billing Gantt row | Current baseline | Next delivery gate | Complete when |
|---|---:|---|---|
| VMI daily CBM tracking and monthly billing engine | 65% | Regression and RLS verification | Daily replay, effective-dated rates, UI, close path, and fixture checks pass |
| VMI period close and financial documents | 45% | Shared PDF artifact pipeline | Four documents, Resend, payments, corrections, and E2E pass |
| Billing Overview / VMI workspace | 55% | Overview plus organization review | Existing ledger/contracts/SOA surfaces are reorganized into the office workflow and E.1-E.8 are usable |
| Trading cost, price freezing, and margin | 55% | Purchase import and `08`/`10` integration | Existing policy/rate-card/margin surfaces plus purchase evidence, frozen documents, and margin ledger pass |
| Shared PDF/artifact generation | 25% | Pick-list PDF vertical slice | Existing Documents Center/SOA generator are unified with private artifacts, hashes, signed access, retry, and events |
| Billing release verification | 20% | Fixture and reviewer sign-off | Unit, real-Postgres, Playwright, document, security, and manual QA pass |

The completion order is:

```text
Shared PDF pipeline
  → VMI four-document period close
  → Billing Overview and VMI workspace
  → Trading purchase/pricing integration
  → Full verification and Gantt release update
```

These percentages are planning baselines and must be replaced with the next
verified percentage after each exit gate. They are not claims that the
corresponding feature is already production-ready.

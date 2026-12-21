# Reporting & Analytics — Tasks

The [report workspace amendment](report-workspace-amendment.md) records the
approved customization scope and its implementation checks.

Status: Approved
Updated: 2026-08-06

Sign-off:

- [x] Technical Lead Sign-off
- [x] Product/Operations Lead Sign-off

---

## Implementation Gate

**This feature may not enter implementation until:**

1. `01-core-data-model` tasks.md is `Status: Approved` with both sign-offs — the `lot_inventory_totals` view, `inventory_transactions` ledger, `lots`, `items`, `pick_lists`, `wrr_documents`, and `wrr_inspection_logs` schemas must be final. Its canonical `lot_history_export` read model refreshes daily and retains three years; `16` owns generation and serving.
2. `02-rbac-roles` tasks.md is `Status: Approved` — the `reporting.read`, `reporting.export`, and `reporting.party_read` capabilities must be seeded, the `party_visible_items` view must exist, and RLS helpers must be verified.
3. `05-ui-shell-and-navigation` tasks.md is `Status: Approved` — the authenticated shell, sidebar navigation, and protected route groups must exist before dashboard pages can be mounted.
4. This tasks.md has both required sign-offs filled in.
5. `01`'s `master_inventory_tracking`/`lot_history_export` contracts and `02`'s `reporting.financial_read` capability must be approved before implementation.

Dependency on spec `09` (approval_requests table) is partial: the FIFO override count metric (FR-4.3) is gated on `09`'s approval. All other analytics work is independent. The UI displays a "pending spec 09 approval" placeholder for that metric until `09` is approved.

Dependency on spec `04` (scheduled infrastructure) is partial: the `daily_transaction_counts` materialized view refresh job requires `04`'s cron infrastructure. The heatmap uses a direct fallback query until that job is available.

---

## Dependencies

| Spec | Required before | Why |
| --- | --- | --- |
| `01-core-data-model` | All tasks | Canonical tables, `lot_inventory_totals` view |
| `02-rbac-roles` | Task 16.6 | `reporting.party_read` capability, RLS helpers, `party_visible_items` view |
| `04-services-and-infrastructure` | Task 16.7 (partial) | Scheduled job for `daily_transaction_counts` refresh |
| `05-ui-shell-and-navigation` | Task 16.3 | Authenticated shell, sidebar, route groups |
| `09-approval-queue` | Task 16.4 (partial) | `approval_requests` table for FIFO override count |
| `11-transfer-and-inspection` | Task 16.4 (partial) | Post-pick inspection analytics (FR-7.2 full coverage) |

---

## Task 16.1 — Analytics Taxonomy and Component Inventory

**Goal:** Lock the analytics domain taxonomy, component list, and metric-to-table mapping before any code is written. This task is specification and design confirmation only — no code.

**Steps:**

1. Confirm the six analytics domains (Inventory, Receiving, Outbound, VMI, Trading, Operational) map cleanly onto the approved canonical tables. Document any gaps where a required metric cannot be sourced from an approved table.
2. Confirm the ten reusable component names (`<KpiCard>`, `<KpiCardGroup>`, `<ActivityHeatmap>`, `<TrendLineChart>`, `<BarChart>`, `<DonutChart>`, `<StockLevelTable>`, `<AlertBanner>`, `<RecentActivityFeed>`, `<FlowPartitionSummary>`) are not already defined elsewhere in the codebase under different names.
3. Confirm the `reporting.party_read` capability has been added to the canonical capability catalog in `02-rbac-roles/design.md` §3.2 and is present in the `role_permissions` seed migration.
4. Confirm `lot_inventory_totals` is available as a queryable view in the approved `01` migrations before Task 16.2 begins.
5. Confirm the `daily_transaction_counts` materialized view DDL (defined in `design.md` §2.1) is compatible with `REFRESH MATERIALIZED VIEW CONCURRENTLY` — requires a unique index on `(activity_date, flow_type, movement_type)`.

**Decision table:**

| Question | Decision |
| --- | --- |
| Does the `lot_inventory_totals` view exist in the approved `01` migrations? | If yes: proceed. If no: block Task 16.2 until `01` delivers it. |
| Is `reporting.party_read` in the `02` capability catalog? | If yes: proceed. If no: block Task 16.6 until `02` adds it. |
| Does `daily_transaction_counts` support `CONCURRENTLY` refresh? | Confirm unique index is present in the DDL. If missing: add it before Task 16.7. |
| Are any of the ten component names already in use? | If a naming conflict exists: resolve via the revision log before Task 16.3 begins. |

**Completion criteria:** All five confirmation steps documented; no open blockers; decision table rows all resolved.

---

## Task 16.2 — Data Access and Query Architecture

**Goal:** Define and verify all analytics query functions in `lib/analytics/queries/`. No UI code yet.

**Steps:**

1. Create `lib/analytics/queries/inventory.ts` — queries for KPI cards (Total Lots In Stock, Total Committed Qty, Low Stock Items Count), stock level summary, stock aging, lot status distribution, flow partition view, and FIFO/FEFO queue health. All aggregate queries target `lot_inventory_totals`, never raw `lot_location_balances`.
2. Create `lib/analytics/queries/receiving.ts` — queries for WRR volume trend, discrepancy rate, inspection outcome breakdown, cycle time, and top received items.
3. Create `lib/analytics/queries/outbound.ts` — queries for pick list volume trend, commitment duration, FIFO override count (placeholder until spec `09` is approved), dispatch rate, and top dispatched items.
4. Create `lib/analytics/queries/heatmap.ts` — heatmap query with `daily_transaction_counts` primary path and direct `inventory_transactions` fallback path. Flow type filter parameterized as `'vmi' | 'trading' | 'supplies' | 'all'`.
5. Create `lib/analytics/queries/export.ts` — paginated keyset-cursor export queries for Inventory Snapshot, Transaction Ledger, Receiving History, and Dispatch History. Each query accepts a `lastSeenId` cursor parameter and returns a maximum of 1000 rows.
6. Write the `daily_transaction_counts` materialized view migration (one concern per file, sequentially numbered after `01`'s final migration).
7. Write the proposed index migrations from `design.md` §7.1 (one migration file covering all analytics-specific indexes).
8. Run real-Postgres integration tests (see §8.2 in `design.md`) against the query functions. Verify:
   - `lot_inventory_totals` is used as the scan source for all aggregate queries (check `EXPLAIN` output).
   - Party user sessions return only their own party's rows.
   - `buying_price`, `selling_price`, and `default_supplier_party_id` are absent from party-user query results.
   - `daily_transaction_counts` refresh succeeds concurrently.
9. Run `db-migration-verifier` against the new migration files.

**Completion criteria:** All query files exist and are typed; all integration tests pass; `db-migration-verifier` reports no failures; no raw `lot_location_balances` aggregate in any query plan.

---

## Task 16.3 — Reusable Component Library

**Goal:** Build all ten reusable dashboard components per `design.md` §4. Components must be embeddable by other features.

**Steps:**

1. Create `components/analytics/KpiCard.tsx` — props interface per `design.md` §4.1; `data-display` typography for value; `label` typography for label; trend arrow + color + text (never color alone); `aria-label` in the format `"{label}: {value}, {direction} {pct}% from prior period"`.
2. Create `components/analytics/KpiCardGroup.tsx` — responsive CSS grid wrapper; `grid-cols-1` → `md:grid-cols-2` → `lg:grid-cols-3`.
3. Create `components/analytics/ActivityHeatmap.tsx` — 52-col × 7-row CSS Grid; five `brand-navy` opacity tiers (not arbitrary Tailwind blue shades); legend strip with text labels alongside each swatch; keyboard navigation with `role="grid"` and `role="gridcell"`; tooltip on hover/focus showing date and count in `body-sm` + `mono`; flow filter tabs.
4. Create `components/analytics/TrendLineChart.tsx` — `brand-royal-blue` line on `surface-white`; mono role x-axis labels; label role y-axis labels; `role="img"` with `aria-label`; hidden `role="table"` for screen reader data.
5. Create `components/analytics/BarChart.tsx` — categorical bars; status color tokens for status-partitioned breakdowns; value label on every bar; `role="img"` + hidden data table.
6. Create `components/analytics/DonutChart.tsx` — uses canonical `lot_status` tokens (`status-available`, `status-pending`, `status-held`, `status-neutral`, `brand-royal-blue` at 50% opacity for `expired`); legend with text label + count + percentage; center value display; `role="img"` + hidden data table.
7. Create `components/analytics/StockLevelTable.tsx` — label role SemiBold uppercase headers; body role body; mono role for quantities and codes; `radius-full` status badges with text; `aria-sort` on sortable headers; expiry-imminent warning icon; horizontal scroll container at `md`/base.
8. Create `components/analytics/AlertBanner.tsx` — severity icon + message + CTA link; `status-pending` / `status-held` color paired with icon; keyboard-focusable link.
9. Create `components/analytics/RecentActivityFeed.tsx` — movement type badges; `mono` for codes and quantities; `body-sm` timestamp.
10. Create `components/analytics/FlowPartitionSummary.tsx` — three equal panels at `lg`, stacked at `md`/base; Supplies panel hidden for `party_user` callers; flow accent colors per `design.md` §4.10.
11. Export all ten from `components/analytics/index.ts`.
12. Write component tests per `design.md` §8.3 for all ten components.

**Completion criteria:** All ten components exist, exported, and pass component tests; all components use brand design tokens (no inline hex values); `<ActivityHeatmap>` passes keyboard navigation tests; `<DonutChart>` and all charts pass the no-color-alone requirement check.

---

## Task 16.4 — Dashboard Views

**Goal:** Build the six analytics domain pages and the main dashboard, wired to the query functions from Task 16.2 and the components from Task 16.3.

**Steps:**

1. Build `/reports` — the main analytics dashboard (renamed from `/dashboard` 2026-08-07 — see `specs/00-steering/revision-log.md`; the app's general landing page is `/`, owned by `05-ui-shell-and-navigation`). Parallel RSC architecture per `design.md` §7.2: `KpiDataLoader`, `HeatmapDataLoader`, `QuickAccessLoader`, `RecentActivityLoader`. Each section wrapped in `<Suspense>` with a skeleton placeholder.
2. Build `/reports/inventory` — Stock Level Summary (`<StockLevelTable>`), Stock Aging Report, Lot Status Distribution (`<DonutChart>`), Low Stock Report, FIFO/FEFO Queue Health, Flow Partition View (`<FlowPartitionSummary>`).
3. Build `/reports/receiving` — WRR Volume Trend (`<TrendLineChart>`), Discrepancy Rate KPI, Inspection Outcome Breakdown (`<BarChart>`), Average Receiving Cycle Time KPI, Top Received Items table.
4. Build `/reports/outbound` — Pick List Volume Trend (`<TrendLineChart>`), Commitment Duration, FIFO Override Frequency (shows placeholder if spec `09` is not yet approved), Dispatch Rate, Top Dispatched Items table.
5. Build `/reports/vmi` — Occupied CBM Over Time (`<TrendLineChart>`), Stock on Hand by Party (`<BarChart>`), Lot Activity Summary per Party (`<StockLevelTable>`), Billing Period Reference banner.
6. Build `/reports/trading` — Order Activity Trend (`<TrendLineChart>`), Item Movement Velocity table. Margin Reference Display conditionally rendered only for `reporting.read` global scope users and only when `items.selling_price` is non-null.
7. Build `/reports/operational` — Transfer Volume chart, Inspection Case Outcomes (inbound only until spec `11` is approved), Document Generation Success Rate KPIs.
8. Add sidebar navigation entries for all six domain pages, behind `reporting.read` capability check. Party users with `reporting.party_read` see only the Inventory and VMI/Trading pages relevant to their scope.
9. Implement the configurable filter bar (date range, party selector, flow type toggle, item search) at `/reports`. Apply filters to all tabular drill-down views.

**Decision table:**

| Question | Decision |
| --- | --- |
| Should party users see the `/reports/vmi` page? | Yes, scoped to their own party via RLS. The page renders identical markup; data differs by session. |
| Should party users see the `/reports/trading` page? | Yes, scoped to their own party. |
| Should party users see the `/reports/operational` page? | No. Operational analytics is internal warehouse data; route returns 403 for `party_user`. |
| Should the Margin Reference Display be shown to supervisors? | No, unless `reporting.read` global scope is explicitly granted to supervisor role. Default: admin only. |
| What renders for the FIFO Override Frequency card before spec `09` is approved? | An `<AlertBanner severity="warning">` stating "FIFO override data pending spec 09 approval." |

**Completion criteria:** All seven pages render correct data against a seeded dataset; filter bar updates all tabular views; party user routing restrictions are enforced; Suspense skeletons render during loading states.

---

## Task 16.5 — Reports and Export

**Goal:** Build the CSV export endpoints and the Reports UI (date range + filter controls + tabular drill-downs).

**Steps:**

1. Create route handler `app/api/export/inventory-snapshot/route.ts` — requires `reporting.export` capability; paginates `lot_inventory_totals` + `lots` + `items` + `lot_location_balances` in 1000-row keyset chunks; streams CSV response with `Content-Disposition: attachment; filename="inventory-snapshot-{date}.csv"`; excludes `buying_price`, `selling_price`, `default_supplier_party_id` from all responses.
2. Create route handler `app/api/export/transaction-ledger/route.ts` — requires `reporting.export`; paginates `inventory_transactions` with lot, item, party joins; accepts `start_date`, `end_date`, `flow_type` query parameters; keyset cursor pagination.
3. Create route handler `app/api/export/receiving-history/route.ts` — requires `reporting.export`; joins `wrr_documents`, `wrr_items`, `wrr_inspection_logs`; accepts date range and party filters.
4. Create route handler `app/api/export/dispatch-history/route.ts` — requires `reporting.export`; joins `pick_lists`, `pick_list_items`; accepts date range and party filters.
5. All four route handlers: verify the caller's capability on every request (do not rely on middleware alone); scope the result set via the RLS transaction wrapper; validate and sanitize all query parameters; set `Content-Type: text/csv; charset=utf-8`.
6. Add "Export CSV" buttons to each tabular drill-down view in Task 16.4's pages. Buttons are hidden for users without `reporting.export`.
7. Wire the `/reports` filter bar (date range, party, flow type, item) to the tabular drill-down pages. Filter state is managed in URL search params so pages are shareable and bookmarkable.
8. Add Master Inventory bulk grouping/filtering and Connected Lot History Excel export using the canonical lot-history read model.

**Completion criteria:** All four export endpoints return correctly scoped, correctly formatted CSV for both admin and party-user sessions; sensitive columns are absent from party-user exports; a 403 is returned when a user without `reporting.export` calls an export endpoint directly; pagination handles datasets larger than 1000 rows without loading all rows into memory.

---

## Task 16.6 — Authorization, RLS, and Scope Verification

**Goal:** Verify the end-to-end authorization model for all analytics endpoints and confirm no data leaks across party boundaries.

**Steps:**

1. Confirm `reporting.read` (global), `reporting.export` (global), and `reporting.party_read` (assigned_party) are present in the `role_permissions` seed and in the live database.
2. Run the real-Postgres integration tests from `design.md` §8.2 specifically targeting authorization: party user sessions return only their own party's rows for every analytics query; admin sessions return all rows; Supplies flow data is never returned to party users.
3. Run `rbac-rls-reviewer` against all six domain pages and all four export handlers. Confirm no application-layer `WHERE party_id = ?` clause is the sole enforcement mechanism — RLS must be the primary gate.
4. Verify that `items.buying_price`, `items.selling_price`, and `items.default_supplier_party_id` are absent from all party-user analytics responses. Use a test that directly checks the column list of the response, not just that the values happen to be null.
5. Verify that the Supplies panel in `<FlowPartitionSummary>` is hidden for party-user sessions.
6. Verify the Trading analytics Margin Reference Display does not render for party-user sessions.
7. Verify that a party user with `flow_type = 'vmi'` scope cannot access Trading analytics data by manipulating URL parameters.
8. Confirm export route handlers re-verify capability on every request — not relying on the prior page-level capability check.

**Completion criteria:** `rbac-rls-reviewer` reports no findings; all authorization integration tests pass; no cross-party data leak found in any analytics endpoint or export.

---

## Task 16.7 — Performance, Accessibility, and Final Testing

**Goal:** Verify the dashboard meets the 2-second load target, all WCAG AA accessibility requirements, and the full testing matrix.

**Steps:**

1. Seed the test database with at least 10 000 `inventory_transactions` rows, 200 `lots`, 50 `items`, 5 parties, 100 `wrr_documents`, and 100 `pick_lists`. Run a timed load test of `/reports` (renamed from `/dashboard` 2026-08-07) for an Office Admin session. Verify the first meaningful paint (KPI cards visible) occurs within 2 000ms.
2. Confirm `lot_inventory_totals` is used as the aggregate scan source in all inventory KPI query plans. Use `EXPLAIN (ANALYZE, BUFFERS)` to confirm no sequential scan of `lot_location_balances` occurs at the analytics layer.
3. If the dataset exceeds 500 000 rows (load test with synthetic data if needed): confirm the `daily_transaction_counts` materialized view is used by the heatmap query and that `REFRESH MATERIALIZED VIEW CONCURRENTLY` completes without locking reads.
4. Run axe-core against the main dashboard page and all six domain pages. Resolve all WCAG AA violations before sign-off.
5. Verify all ten components pass the no-color-alone requirement: every `<DonutChart>` segment has a text label, every `<KpiCard>` trend arrow has accompanying text, every `<ActivityHeatmap>` tier has a legend label.
6. Verify `<ActivityHeatmap>` keyboard navigation: arrow keys move focus between cells; Enter/Space surfaces the tooltip; `role="grid"` and `role="gridcell"` are present.
7. Run the full Playwright end-to-end test suite from `design.md` §8.4.
8. Run `db-migration-verifier` against all migrations introduced in Tasks 16.2 and 16.5. Confirm clean application in order.
9. Confirm the `daily_transaction_counts` refresh migration and the analytics index migration are present and correctly ordered relative to `01`'s final migration number.

**Decision table:**

| Question | Decision |
| --- | --- |
| Dashboard first paint exceeds 2 000ms on the seeded dataset? | Investigate the slowest query using `EXPLAIN ANALYZE`. If `lot_inventory_totals` scan is slow: confirm the index on `lots(status, flow_type)` is present. If heatmap is slow: confirm `daily_transaction_counts` is being used. |
| An analytics index conflicts with an existing `01` migration index? | Merge the conflicting index into the `01` migrations file; do not duplicate. Log the resolution in `revision-log.md`. |
| axe-core reports a chart accessibility violation? | Fix before sign-off — no WCAG AA violation is deferred post-sign-off. |
| `db-migration-verifier` reports a failure? | Do not sign off until resolved. |

**Completion criteria:** Dashboard loads in under 2 000ms on the seeded dataset; zero axe-core WCAG AA violations; all Playwright E2E tests pass; `db-migration-verifier` reports PASS; no sequential scans of `lot_location_balances` in any analytics query plan.

---

## Testing Matrix

| Area | Method | Owner | Gate |
| --- | --- | --- | --- |
| KPI formula correctness | Vitest unit tests | Task 16.2 | Before Task 16.4 |
| Heatmap color tier mapping | Vitest unit tests | Task 16.3 | Before Task 16.4 |
| Component accessibility (aria, no-color-alone) | Vitest + Testing Library | Task 16.3 | Before Task 16.4 |
| Aggregate queries use `lot_inventory_totals` | Real-Postgres + EXPLAIN | Task 16.2 | Before Task 16.4 |
| Party user data isolation | Real-Postgres integration tests | Task 16.6 | Before sign-off |
| Sensitive field exclusion | Real-Postgres integration tests | Task 16.6 | Before sign-off |
| Export scoping and pagination | Real-Postgres integration tests | Task 16.5 | Before sign-off |
| Authorization (403 for unauthorized) | Playwright E2E | Task 16.6 | Before sign-off |
| Dashboard load time (< 2 000ms) | Timed load test | Task 16.7 | Before sign-off |
| WCAG AA | axe-core + Playwright | Task 16.7 | Before sign-off |
| Full E2E suite | Playwright | Task 16.7 | Before sign-off |
| Migration correctness | `db-migration-verifier` | Tasks 16.2, 16.5 | Before sign-off |
| RLS boundary enforcement | `rbac-rls-reviewer` | Task 16.6 | Before sign-off |

---

## Sign-off Checklist

Before setting `Status: Approved`, both signatories must confirm all items below:

- [x] `01-core-data-model` is `Status: Approved` with both sign-offs.
- [x] `02-rbac-roles` is `Status: Approved` with both sign-offs; `reporting.party_read` and `reporting.financial_read` are in the canonical capability catalog, with financial access granted to Supervisor and Administrator.
- [x] `05-ui-shell-and-navigation` is `Status: Approved` with both sign-offs.
- [x] All ten reusable components are implemented, exported, and pass component tests.
- [x] No analytics query performs a raw aggregate against `lot_location_balances` — confirmed by query plan review.
- [x] `daily_transaction_counts` materialized view migration is present and `CONCURRENTLY` refresh is verified.
- [x] All analytics indexes from `design.md` §7.1 are present in migrations and do not conflict with `01`.
- [x] Party user data isolation is verified by real-Postgres integration tests for every analytics domain.
- [x] Sensitive fields (`buying_price`, `selling_price`, `default_supplier_party_id`) are absent from all party-user responses — confirmed by column-presence test, not value-check.
- [x] All four CSV export endpoints are scoped by RLS, re-verify capability on every call, and paginate correctly.
- [x] Dashboard first paint completes in under 2 000ms on a 10 000+ row seeded dataset.
- [x] Zero WCAG AA violations reported by axe-core on all analytics pages.
- [x] All Playwright E2E tests pass.
- [x] `db-migration-verifier` reports PASS on all migrations introduced by this spec.
- [x] `rbac-rls-reviewer` reports no findings on analytics pages and export handlers.
- [x] `stock_entries` does not appear anywhere in this feature's code or queries.

## Material expiry policy amendment (2026-11-04)

Status: Approved

The [Material expiry policy amendment](../00-steering/material-expiry-policy-amendment.md) R1–R8 and D1–D5 is incorporated into this feature's requirements/design/tasks. Product Owner explicitly approved implementation on 2026-11-04; System supplies the second specification sign-off under the standing convention after design reconciliation. Canonical storage/state/security choices are in `01`/`02`. Runtime implementation and verification remain separately tracked; approval is not a claim that tests or deployment passed.

- [ ] Distinguish physically present, date-expired, blocked, and permitted-with-acknowledgement quantities using the shared eligibility contract without double counting or changing billing.
- [x] Incorporate the approved amendment requirements/design/tasks and canonical storage/security choices.
- [x] Product Owner implementation approval — User, explicit instruction to approve and implement, 2026-11-04.
- [x] Second specification approval — System standing auto-sign-off convention after design reconciliation, 2026-11-04.
- [ ] Complete applicable runtime migration, real-Postgres/RLS, unit, integration, and E2E verification from the linked plan; record evidence separately from specification approval.

## Chart motion and colour amendment (WP11) — 2026-12-10

Scope: decision U3 (reduced-motion-aware chart animation on office dashboards only), decision U2 (own components plus Recharts; no admin template), and decision F2 (chart colours from the D2 palette tokens). Source: `specs/00-steering/system-audit-and-implementation-plan-2026-12-10.md`. This amendment does not change `Status` and is not approved for code until both sign-offs below are complete.

Open, not part of this scope: status colours `status-held` (`#EF4444`) and `status-neutral` (`#64748B`). They are not changed until the Product Owner decides.

### 17. Chart motion and colour (WP11)
Testing: component tests for `prefers-reduced-motion` handling per `design.md` §8.3; axe-core on `/reports` and `/reports/inventory`.
- [ ] Add a short animation (300–500ms) to office dashboard charts, with `isAnimationActive` set from a `prefers-reduced-motion` check.
- [ ] Keep floor screens animation-free. Only office dashboards are in scope.
- [ ] Review `components/analytics/WaterfallChart.tsx`: it currently disables animation only on a helper bar; apply the same reduced-motion rule to its visible series.
- [ ] Replace legacy colour literals in `components/analytics/*`, `components/dashboard/*`, `components/reporting/*`, and `components/reports/*` with D2 palette token values.
- [ ] Keep the no-colour-alone rule: each chart series also uses a pattern, label, or text value.
- [ ] Use own components plus Recharts; do not introduce an admin template.

### Sign-off — chart motion and colour amendment (2026-12-10)
- [x] Product Owner approval — Name/Role: User, 2026-12-10
- [x] Second approver approval — Name/Role: andjhelyn, 2026-12-10 (as relayed by the Product Owner)

## Visualization and chart-system amendment (2026-12-18)

Status: Approved. Product Owner approval: User, explicit instruction to
implement, 2026-12-18. Technical/design sign-off: System after source and HIG
reconciliation, 2026-12-18.

- [ ] Reorder Reports around period/model context, summary, movement, and
  exceptions; preserve all existing authorization and financial gates.
- [ ] Create/reuse shared chart frame and formatting primitives; migrate the
  Reports and office dashboard charts to shared titles, summaries, units,
  legends, data alternatives, reduced motion, and loading/empty/unavailable
  states.
- [ ] Correct delivery conformance labels/target semantics to match the
  available receipt-presence source; do not label it OTIF or on-time.
- [ ] Hide or clearly mark report-builder actions/templates unavailable until
  generation and preview data are genuinely supported; avoid sample values.
- [ ] Review rendered Reports at 375px, 768px, and 1280px; obtain
  `design-system-auditor` review.

Testing: no analytics calculations or query contracts change. Do not mark
runtime/accessibility/PDF validation complete until the specified evidence is
actually recorded.

## Card typography amendment (2026-12-20)

Status: Approved by both required leads, as reported by the user on
2026-12-20.

- [ ] Apply 20px/28px primary card headings and 16px/24px nested card headings
  across Reports and Analytics, preserving page title, KPI, body, axis, legend,
  and floor typography (requirements R8; design Pending amendment).
- [ ] Verify card headings at 375px, 768px, 1280px, and browser zoom for
  wrapping, contrast, keyboard/assistive structure, and no overlap.
- [ ] Run focused tests, typecheck, lint, and build; obtain
  `design-system-auditor` review.

### Required amendment sign-offs

- [x] Technical Lead: User-reported approval, 2026-12-20.
- [x] Product/Operations Lead: User-reported approval, 2026-12-20.

## Approved amendment — Model-specific value and monetization (2026-12-20)

Implementation is authorized by the Product Owner and standing System
second-approver sign-off recorded in
`amendment-model-specific-value-and-monetization.md`.

1. Add a financial value and monetization panel to `/reports`, gated by
   `reporting.financial_read` in both page loading and query projection. Add
   VMI and Trading model selection and preserve date/model selection in URL
   parameters. Leave Supplies unavailable until its valuation basis is
   approved.
2. VMI metrics must reuse `vmi_daily_balance_ledger`, VMI billing-period,
   charge-line, and payment records as appropriate. Report occupied/billed
   CBM-days, accrued charges, and distinct issued/paid/outstanding measures
   only when their canonical records support them. Use existing period bounds
   and contract-calculated storage amounts. Do not calculate from current CBM
   times rate. Link to `/billing-pricing` with supported month/year, section,
   subtab, and party parameters.
3. Trading period flows must use immutable `trading_invoice_lines` sale
   snapshots and canonical dispatched pick-list associations, matching the
   Billing & Pricing ledger. Current owned stock value and aged stock are
   separate snapshots using remaining canonical lot balances, cost basis, and
   confirmed receiving history. Do not use current item price as a historical
   sale price, arbitrary defaults, or an age-only claim that an item is unsold.
   Link sales/margin to the Trading ledger with supported period parameters.
4. Render separate VMI CBM/charge trends and Trading sales/COGS/margin plus
   owned/aged stock value trends. Provide text summaries and an accessible data
   table. Label currency, source period, snapshot as-of date, and valuation
   basis. Do not combine currencies.
5. Reuse source semantics from `lib/billing/queries/vmi-ledger.ts` and
   `lib/billing/queries/trading-margin.ts`; keep billing page edits out of
   scope. Report any data-source gap with an unavailable state instead of a
   fabricated zero.
6. Preserve existing local changes in reports components and query modules;
   integrate through minimal scoped additions or new files.
7. Verify query authorization, period/model filtering, ledger reconciliation,
   empty/unavailable state, chart accessibility, and direct destination links.
   Record all verification evidence before marking implementation complete.

Implementation dependencies: Specs 12 and 13 remain the billing source owners;
this report consumes their canonical data and does not change their pricing,
posting, or settlement behavior.

## Office dashboard and reports visual refresh (2026-12-21)

See `office-visual-refresh-amendment/tasks.md` for the approved hierarchy,
comparison, motion, chart-selection, state, and customization checklist. Keep
both this checklist and the linked amendment open until runtime and browser
verification evidence is recorded.

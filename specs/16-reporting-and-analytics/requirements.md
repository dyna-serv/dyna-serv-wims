# Reporting & Analytics — Requirements

The approved [report workspace amendment](report-workspace-amendment.md) adds
personal layout and chart choices to the office reporting surface.
The [model-specific value and monetization amendment](amendment-model-specific-value-and-monetization.md)
defines distinct VMI warehousing revenue and Trading owned-capital/sales
reporting. Its requirements, design, tasks, and sign-offs are recorded in the
linked approved amendment.

Status: Approved
Updated: 2026-08-14 (Aligned with Unified UI/UX & Visual Design System)

## 1. Purpose and scope

Spec 16 defines the analytics and reporting surface (`/reports`) for the Dyna-Serv WIMS. It provides high-level warehouse visibility, operational analytics across all three Inventory Models (VMI, Trading, Supplies), and a reusable component library (`<KpiCard>`, `<ActivityHeatmap>`, `<TrendLineChart>`, etc.).

### Terminology Alignment
Across all user-facing reporting dashboards, charts, tables, and headers:
- **Organization** replaces Party.
- **Inventory Model** replaces Flow Type.
- **Organization Portal** replaces Party Portal.

*(Note: `parties` and `flow_type` remain canonical database identifiers.)*

## 2. Retention & Operating Contract

- **`lot_history_export`**: Operating contract is a daily refresh with **permanent tiered retention** (3 years hot in Supabase, then archived off-platform with SHA-256 hash verification before deleting from Supabase). `01-core-data-model` owns canonical read models; `16` owns generation, serving, and Excel delivery.

## 3. Financial Access & Roles

- **Supervisor & Administrator**: Access financial reports and revenue/margin metrics via `reporting.financial_read`.
- **Organization User**: Sees only their own Organization's stock position in **Organization Portal**; NEVER sees cost, margin, or financial columns.

## 4. Sub-Tab & Dashboard Architecture

The Reporting dashboard (`/reports`) features:
1. **Overview KPI Cards**: Receipts MTD, Dispatches MTD, Total Lots in Stock, Total Committed Qty, Low Stock Items Count, Pending Inspections Count.
2. **`<ActivityHeatmap>` Widget**: Trailing 52-week grid of transaction volume filterable by Inventory Model.
3. **Movement & Conformance Trend Graphs**:
   - **Movement Trend**: 30-day transactional velocity curve.
   - **`<DeliveryConformanceChart>`**: Outbound delivery conformance & OTIF trend tracking percentage of dispatches with uploaded/approved signed POD/DR against a 98.0% benchmark target, with cross-navigation to Outgoing Ledger (`/outgoing?tab=ledger`).
4. **Domain Tabs**: Operational & Heatmap, Trading & Capital BI, VMI & Consignment BI, Warehouse & Spatial Analytics, Exports.
5. **Excel Exports**: Inventory Snapshot, Transaction Ledger, Receiving History, Dispatch History, Connected Lot History.

## 5. Visual Design System & Error Feedback

1. Surfaces use Level 0 Cream White (`#F3F6FE`) background, Level 1 Solid White (`#FFFFFF`) cards with `#0A2FAE` Vibrant Blue accents, and Inter + Inter typography.
2. All report loading/export errors display 3-component error feedback (**What happened**, **Why it failed**, **Next Action / Solution**).

## 6. Acceptance criteria

- [ ] Reporting dashboard renders at `/reports` with KPI cards, `<ActivityHeatmap>`, and domain tabs.
- [ ] Operational tab displays `<DeliveryConformanceChart>` with live conformance percentage and link to Outgoing Ledger.
- [ ] User-facing UI labels use Organization, Inventory Model, and Organization Portal exclusively.
- [ ] Permanent tiered retention policy is enforced for `lot_history_export`.
- [ ] Financial columns are gated by `reporting.financial_read` for Supervisor and Administrator.
- [ ] 3-component error feedback is present on all report loading/export errors.

## Material expiry policy amendment (2026-11-04)

Status: Approved

The [Material expiry policy amendment](../00-steering/material-expiry-policy-amendment.md) R1–R8 and D1–D5 is incorporated into this feature's requirements/design/tasks. Product Owner explicitly approved implementation on 2026-11-04; System supplies the second specification sign-off under the standing convention after design reconciliation. Canonical storage/state/security choices are in `01`/`02`. Runtime implementation and verification remain separately tracked; approval is not a claim that tests or deployment passed.

Distinguish physically present, date-expired, blocked, and permitted-with-acknowledgement quantities using the shared eligibility contract without double counting or changing billing.

The linked approved amendment governs this feature's expiry behavior. Its specification sign-offs authorize implementation; applicable unit, real-Postgres, security, integration and E2E checks remain mandatory before implementation completion is claimed.

## Visualization amendment (2026-12-18)

The approved `specs/00-steering/ui-unification-amendment-2026-12-18.md` is part
of this feature's requirements, design, and tasks.

### R7 — Truthful and accessible report visualization

1. Reports SHALL present period and Inventory Model context before analytical
   summaries, then movement and exception analysis.
2. Chart form SHALL match the comparison: lines for multi-period trends and
   paired bars for discrete period comparisons; chart forms SHALL not imply a
   source or measure absent from the authorized data.
3. Every chart SHALL identify purpose, units, contextual summary, series,
   accessible underlying values, and distinct loading/empty/unavailable states.
4. A reference target SHALL be labeled as a reference, never as measured data.
   Receipt presence SHALL NOT be described as on-time/OTIF performance.
5. Financial reporting remains capability-gated, and unavailable custom-report
   generation or preview SHALL not be represented as functional.

Approval: Product Owner User and System, 2026-12-18, per linked amendment.

## Pending card typography amendment (2026-12-20)

Status: Approved. Product/Operations Lead and Technical Lead approval reported
by the user on 2026-12-20. Report data, calculations, financial authorization,
and chart interactions are unchanged.

### R8 — Reports and Analytics card heading scale

1. Card-level section headings in Reports and Analytics SHALL use 20px type
   where the approved design currently uses 24px.
2. Nested/secondary card headings SHALL use 16px type where they currently use
   20px.
3. Page titles, KPI values, chart axes, body copy, labels, and floor-screen
   typography SHALL retain their existing roles and sizes.
4. Headings SHALL wrap without overlap or clipping at supported viewport widths
   and browser zoom.

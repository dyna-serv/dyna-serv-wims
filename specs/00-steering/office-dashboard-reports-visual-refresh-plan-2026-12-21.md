# Office Dashboard and Reports Visual Refresh — Approved Plan

Status: Approved — implementation is authorized under the linked Spec 16 and Spec 27 amendments.
Date: 2026-12-21

Approval: Product Owner — User; Technical Lead — System under the standing second-approver convention, 2026-12-21.

## Purpose

Give the office dashboard and the Reports & Analytics workspace a compact,
chart-led visual treatment inspired by the supplied dashboard references. Keep
each page's existing workflow, data owner, authorization, and customization
contract. The dashboard remains operational; Reports remains the analytical
and export workspace.

This plan coordinates two feature owners:

- Spec 27 owns `/` and `/dashboard`, office dashboard widgets, and saved
  dashboard customization.
- Spec 16 owns `/reports`, report panels, analytics queries, exports, and
  saved report workspace customization.

Before implementation, record the approved changes as linked amendments to
both specs. Keep the approvals and sign-offs in the owning specs; this shared
plan does not replace them.

## Unslop design direction

- **Product:** WIMS helps warehouse supervisors understand current work and
  inventory movement, and helps office users inspect historical operational
  and model-specific results.
- **Character:** measured, legible, warehouse-aware.
- **World:** a working warehouse viewed through calm office instruments; neutral
  surfaces with meaningful color reserved for data and state.
- **Moments:** one prominent operational movement chart on the dashboard; one
  selected, wide analytical chart plus compact KPI figures in Reports. Each
  surface names one lead KPI and places it top-left; supporting metrics are
  smaller and subordinate.
- **Signature:** chart series and drill-downs use WIMS terms and source-period
  context (Organization, Inventory Model, lot, and movement), not generic
  business-dashboard labels.

Keep Inter and the existing WIMS tokens. Use solid, quiet card surfaces,
consistent 4px spacing, fine borders, sentence-case labels, and a single
primary brand accent in the chrome. Use one restrained accent on neutral
surfaces. Green and red are reserved for positive and negative comparison
status; chart series use labeled, distinguishable tones or patterns. Do not use
rainbow palettes, pie charts, or 3D effects. Choose line charts for trends,
bars for category comparisons, a large number for one KPI, and a donut only for
part-to-whole composition. Do not add a template, decorative mini-charts with
no data meaning, gradients/glows, or mock production values.

## Shared visual and interaction contract

### Type and card hierarchy

- Use **14px / 20px, weight 500 or 600** for report panel headings and chart
  titles. Use the same compact heading scale for dashboard widget titles.
- Page titles remain distinct from panel headings but use restrained sizing;
  no oversized marketing-style hero heading.
- KPI values are the largest content inside metric cards, use tabular figures,
  and remain readable without animation. The named hero KPI is visibly larger
  than its supporting KPI cards. Every KPI includes a comparison against an
  equal prior period or target, with direction and status text. When no
  baseline exists, state that; do not fabricate a percentage. Live queue counts
  and inventory snapshots are labeled as current status with an as-of context
  and are not styled as comparative KPI cards. Keep units, currency,
  comparison period, and snapshot date next to the relevant value.
- Metadata and chart axes may use 12–14px where contrast and scaling remain
  usable. Floor text-size rules do not change.
- Compact cards use consistent 16–20px padding and 12–16px radii. Use a
  responsive content-driven grid; avoid forcing all widgets to the same height.
  A prominent chart may span more columns/height than a supporting KPI card.

### Motion

- Office chart series can animate on first data display and when a user changes
  a supported filter, using the approved 300–500ms range (target 400ms).
- Reuse the reduced-motion hooks already present in dashboard and report code.
  When reduced motion is requested, series and interface transitions are
  immediate or omitted.
- Never animate loading delays as though data has arrived. Avoid loops,
  parallax, motion-only meaning, card hover scaling, and blocking actions on an
  animation. Do not replay a chart animation for unrelated local interactions.
- Active floor workflows remain animation-free. The office dashboard must not
  leak motion changes into floor presentation tiers.

### Customization remains first-class

- Keep existing add/remove/reorder/resize/configure, save, cancel, reset, and
  unsaved-change behavior for authorized dashboard users.
- Keep report panel selection, reorder/resize/configure, save/reset, and
  browser/account-scoped presentation preferences as specified by Spec 16.
- Preserve each page's existing allowlisted panel/widget registry. New charts
  are registered as configurable panels/widgets with bounded settings and
  default layouts; users cannot submit arbitrary queries or chart code.
- Saved layouts and filters remain presentation preferences only. Never store
  report data or credentials in browser storage. Recheck server capabilities
  and data scope on every read; omit inaccessible financial panels.
- Keep keyboard alternatives to pointer drag/resize. At narrow widths, provide
  a readable single-column layout. Custom order and size must not break card
  content or force page-level horizontal scrolling.

## Proposed chart and panel catalogue

Add only panels whose canonical query and authorization contracts already
exist. Where a source is incomplete, show the canonical unavailable state and
record the gap; do not render a fabricated zero.

| Visualization | Primary location | Form and useful interaction | Source/guardrail |
| --- | --- | --- | --- |
| Operational movement trend | Dashboard and Reports | Wide line or grouped bar for receiving and outbound movement across a selected period; filter by Inventory Model where supported; tooltip gives date, movement, quantity, and unit | Existing approved movement/receiving/outbound queries; keep totals and units explicit |
| Stock health by status | Dashboard and Reports | Stacked horizontal bars or compact stacked columns for available, committed, held, and other supported states; labels and values remain visible | Canonical `lot_inventory_totals` and status/eligibility contracts; never aggregate raw location balances |
| Stock aging | Reports, optional dashboard widget | Horizontal age-band bars or stacked bars by age band and supported stock state; click through to the matching inventory detail | Requires confirmed receiving/history dates and approved expiry/eligibility semantics; distinguish expired, blocked, and permitted quantities without double counting |
| Receipt conformance | Reports | Expected vs. received grouped bars with discrepancy count/rate; select a period and drill into receiving records | Approved WRR and inspection/conformance queries; keep rate denominator and period visible |
| Activity heatmap | Dashboard and Reports | Daily transaction grid with a visible text legend; focus/keyboard tooltip and filter by Inventory Model | Existing activity/heatmap query. Use the same semantic thresholds on both surfaces |
| VMI CBM and charges | Reports only | Separate CBM-days and accrued-charge trend panels; billing period selector and link to the matching Billing & Pricing ledger | Spec 16 approved model-specific amendment; consume canonical VMI billing ledgers and amounts, no recomputation from current CBM × rate |
| Trading sales, COGS, and margin | Reports only | Separate series or aligned panels; period filter; link to matching Trading ledger | Immutable invoice-line snapshots and canonical dispatch associations; preserve currency and period |
| Trading stock exposure | Reports only | Two distinct snapshot metrics/trends for current owned-stock value and aged-stock value, with as-of date and cost basis | Remaining canonical lot balances, cost basis, confirmed receiving history; do not imply age alone means unsold |

Suggested default emphasis:

- **Dashboard:** one lead KPI at top-left with smaller supporting KPI cards;
  below, a two-thirds operational movement trend beside a one-third stock
  health breakdown; activity heatmap and records/activity table below. Keep
  open work and quick actions discoverable without pushing operational content
  below the fold.
- **Reports & Analytics:** one top-left lead KPI and smaller supporting KPI
  cards; a two-thirds chart selected by active report/model beside a one-third
  breakdown; supporting conformance, stock-aging, or movement panels and a
  records table below. Existing drill-down and export actions remain reachable.

Each surface keeps user customization. These are starting defaults, not fixed
layouts. Users may add, remove, reorder, resize, and configure only allowed
panels/widgets.

## React component plan

Use the installed stack: React 19, BoardUI/Tailwind tokens, Recharts, and the
existing `react-grid-layout` editor. Do not add a new chart framework or admin
template.

### Reuse and refine

- `components/analytics/KpiCard.tsx` and `KpiCardGroup.tsx`: make the value the
  card's visual anchor; use compact sentence-case labels, tabular numerals,
  comparison text, and stable responsive spacing.
- `TrendLineChart.tsx`, `WeeklyTrendChart.tsx`, and `BarChart.tsx`: share
  accessible series/axis/tooltip conventions and reduced-motion behavior.
- `ActivityHeatmap.tsx` and `MonthlyHeatmap.tsx`: converge visual thresholds,
  legend labels, and keyboard/focus behavior where data contracts align.
- `StockLevelTable.tsx`, `FlowPartitionSummary.tsx`, and existing receiving,
  trading, VMI and throughput panels: retain source semantics and drill-downs;
  tighten spacing and typography instead of duplicating query logic.
- Existing dashboard and report grid editors: keep editing controls and
  persistence contracts. Make new layout defaults registry entries rather than
  one-off page markup.

### Add shared primitives only where useful

- `AnalyticsPanel`: panel frame with a 14px title, optional short description,
  filter/action slot, and consistent body padding. It must preserve heading
  semantics and not own data fetching or permissions.
- `ChartSummary`: concise accessible text summary derived from the same chart
  data, plus an optional accessible table/details view for complex series.
- `ChartTooltip`: shared keyboard/hover tooltip with date/category, labeled
  series, value, units, and supported source-period/as-of context.
- `ChartLegend`: text and marker/pattern labels; color is never the sole series
  identifier.
- `ChartState`: shared loading, empty, unavailable, and error presentation
  that follows the canonical message guide and distinguishes no results from
  source failure.
- Specialized chart components (`StockAgingChart`, `ReceiptConformanceChart`,
  `MovementTrendChart`, `StockStatusChart`) should wrap Recharts and receive
  already-authorized, typed data. They must not execute client-side business
  calculations or queries.

Prefer existing components if their contracts already cover these needs; add
only the smallest shared primitive or specialized chart necessary. Keep chart
configuration typed and serializable in each server-owned registry.

## Proposed implementation sequence

1. **Approve scope in owning specs.** Create linked Spec 27 and Spec 16
   amendments for typography, card layout, chart additions, motion, responsive
   behavior, customization, data-source mapping, and verification. Obtain the
   required approvals before implementation.
2. **Audit current components and data.** Map each proposed chart to existing
   server query functions and exact fields. Reuse canonical queries; record
   source gaps or duplicated calculations for resolution before UI work.
3. **Define shared presentation contract.** Confirm 14px panel-title token,
   KPI number hierarchy, panel spacing, chart palette/series patterns,
   responsive sizing, tooltip/table summaries, and reduced-motion behavior.
   Apply to analytics components without changing floor surfaces.
4. **Refine reusable React components.** Implement panel, KPI, tooltip, legend,
   summary/state primitives as needed, then update existing Recharts wrappers.
   Verify keyboard and screen-reader interaction as components are built.
5. **Add approved chart components and registry entries.** Implement movement,
   status, aging, and conformance visuals against typed server-provided data.
   Add VMI/Trading panels only with existing financial capability guards and
   their exact canonical source semantics.
6. **Update default layouts.** Give each page a compact chart-led default,
   preserving dashboard operational priority and report drill-down/export
   discoverability. Keep user-saved layouts valid and migrate or safely
   normalize preference schemas only if the owning specs require it.
7. **Verify customization and access.** Check add/remove/reorder/resize,
   keyboard alternatives, save/cancel/reset, narrow-screen stacking, saved
   layouts, invalid preference handling, and revoked capability behavior.
8. **Verify motion and accessibility.** Check normal/reduced-motion modes,
   no-animation floor routes, focus order, contrast, text scaling, chart
   summaries/tables, no-color-alone cues, loading/empty/unavailable/error
   states, and axe findings on both surfaces.
9. **Verify data and performance.** Test every chart's period/model filters,
   unit/currency labels, snapshot dates, authoritative drill-down links, query
   scope, and dashboard/report load targets from their owning specs. Record
   results in the owning task amendments.

## Acceptance criteria

- Dashboard and Reports panel titles are 14px; KPI figures and charts hold the
  strongest visual emphasis without oversized page headings.
- Both workspaces retain their complete existing customization capabilities
  and keyboard alternatives.
- Users can create a layout that foregrounds a chart, or choose a compact KPI
  layout, without page overflow at supported viewport sizes.
- New chart panels map to canonical server queries and retain capability/RLS
  protections. Financial data appears only where explicitly authorized.
- Chart motion is short, filter-driven, and disabled/omitted for reduced-motion
  preference; floor workflows remain animation-free.
- Every visualization has readable labels and values without relying on color,
  motion, hover, or tooltip alone. Complex data has a text summary/table path.
- Empty data and unavailable sources are distinguishable. No unsupported
  metric is represented as zero.
- Browser checks cover dashboard and reports at office and narrow widths,
  customization, representative filters, and accessibility states.

## Guidance and constraints reviewed

- Spec 16 reporting design and approved motion, model-specific value, and
  report-workspace amendments.
- Spec 27 dashboard customization requirements/design/tasks and its daily
  productivity amendment.
- `specs/00-steering/ui-ux-design-plan.md`, including responsive office/floor
  split, typography, contrast, motion, and accessibility constraints.
- Current Apple HIG topics consulted: Charts, Motion, Accessibility, and
  Layout. Translate relevant principles into accessible web patterns; do not
  claim Apple-platform conformance.
- Local `unslop` skill: product-specific direction, quiet chrome, consistent
  spacing, deliberate chart color, restrained motion, and meaningful data.

HIG references: [Charts](https://developer.apple.com/design/human-interface-guidelines/charts),
[Motion](https://developer.apple.com/design/human-interface-guidelines/motion),
[Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility),
and [Layout](https://developer.apple.com/design/human-interface-guidelines/layout).

# Office dashboard and reports visual refresh — Spec 16 design

Status: Approved

## Ownership and dependencies

Spec 16 owns `/reports`, analytics panel presentation, report data loading, and
financial panel gates. It reuses existing analytics query functions and Recharts
components. It does not duplicate business calculations or change Spec 12/13
ledger ownership. Foundational dependencies remain Specs 01, 02, 05, 12, and 13;
the source tables and views remain those named in the approved Spec 16 design
and model-specific amendment.

## Presentation

- Use a 14px/20px, 500–600 weight panel heading. Keep the page title modest.
- Use tabular KPI figures as the strongest compact-card element. A selected
  primary chart may span more columns than supporting metrics.
- Name one hero KPI and place it top-left, with supporting KPIs smaller. Use a
  two-thirds chart beside a one-third breakdown and a records table below
  where records exist. Put an equal-period or target comparison on each KPI;
  explain missing baselines and label snapshot facts as current/as-of values.
- Use solid WIMS surfaces, quiet borders, consistent 16–20px card padding, and
  one restrained accent. Use green/red for comparison direction and labeled
  series tones or patterns elsewhere. Use lines for trends, bars for
  comparisons, numbers for single KPIs, and donuts only for part-to-whole.
  No pie/3D charts, rainbow decoration, generic dashboard template, or
  decorative sparklines.
- Keep the current report workspace editor, registry, browser/account preference
  key, filter URL behavior, saved layout restoration, and capability filtering.
- Apply the existing reduced-motion hook to 400ms Recharts series animation;
  disable animation for reduced-motion users. Keep floor routes unchanged.

## React components

Reuse and refine `ReportKpis`, `ThroughputSection`, `TradingMarginSection`,
`DeliveryPerformanceReport`, `MonthlyHeatmap`, and `ReportWorkspace`. Add a
shared analytics panel/title or chart-summary primitive only if existing
components cannot express the contract. All chart components accept typed
server-provided data; they do not fetch data or calculate business measures.

Candidate chart treatments, contingent on current canonical query output:

- Throughput: inbound/outbound line or grouped-bar trend.
- Receipt conformance: expected/received comparison with discrepancy context.
- Inventory: supported lot-status and aging breakdowns with explicit stock
  state labels.
- Activity: daily heatmap with legend, keyboard focus, and text summary.
- VMI: separate CBM-days and accrued-charge trends from canonical VMI ledgers.
- Trading: distinct sales/COGS/margin and owned/aged stock exposure views,
  labeled with currency, period, and snapshot date.

When a query does not provide required facts, retain its existing unavailable
state; do not fill gaps with client-side guesses.

## Guidance reviewed

The project UI design plan; approved Spec 16 design, motion, report workspace,
and model-specific value amendments; local `unslop` and `ui-ux-pro-max` skills;
Apple HIG Charts, Motion, Accessibility, Layout, and Lists and tables topics
translated to accessible web patterns. The archive table keeps rows easy to
scan and its actions in one visible row. No Apple-platform conformance is
claimed.

# Office dashboard and reports visual refresh — Spec 27 design

Status: Approved

## Ownership and dependencies

Spec 27 owns the office dashboard widget registry, saved layouts, editor, and
presentation at `/`; Spec 05 continues to own the root route and floor/office
surface boundary. Reuse Spec 16's read-only analytics components and query
contracts. No schema or new persistence is introduced.

## Presentation

- Dashboard widget and chart headings use 14px/20px at weight 500–600. Keep the
  dashboard page heading restrained and make numeric figures and charts lead.
- Make the operational movement chart the default visual anchor, balanced with
  compact stock health and activity panels. Preserve quick actions and active
  queue visibility.
- Name one movement KPI as the hero at top-left and keep supporting metrics
  smaller. Use a two-thirds trend chart beside a one-third stock breakdown,
  with activity and records below. Compare KPIs with the preceding equal
  period or target; label live status/snapshot values and avoid unsupported
  comparison claims.
- Keep varied widget sizing available through the existing editor. New defaults
  may vary widget widths/heights but must not overwrite a user's saved layout.
- Keep WIMS tokens, neutral solid surfaces, modest borders, and 4px spacing
  rhythm. Use lines for trends, bars for comparisons, a large number for one
  KPI, and a donut only for part-to-whole. Reserve green/red for comparison
  direction, and use labeled tones/patterns for chart series. No pie, 3D, or
  rainbow decoration; every chart maps to sourced measures.
- Reuse `useDashboardReducedMotion` and chart motion settings for office chart
  series. Do not animate floor surfaces or active floor work.

## React components

Refine `KpiGrid`, `FlowMovementChart`, `WeeklyTrendChart`,
`CustomizableDashboard`, and registry-backed widget frames. Use Recharts
components already present for data visualizations. Add shared chart primitives
only when the existing analytics components cannot provide labeled series,
accessible tooltip/summary behavior, and responsive chart sizing.

Candidate default and configurable widgets are operational movement trend,
stock health by supported status, and activity heatmap. Keep receiving/outbound
queues and quick access visible according to the existing layout contract.

## Guidance reviewed

The project UI design plan; approved Spec 27 requirements/design/tasks and
productivity amendment; local `unslop` and `ui-ux-pro-max` skills; Apple HIG
Charts, Motion, Accessibility, and Layout topics translated to accessible web
patterns. No Apple-platform conformance is claimed.

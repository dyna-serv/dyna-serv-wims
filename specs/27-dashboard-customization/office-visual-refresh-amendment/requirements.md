# Office dashboard and reports visual refresh — Spec 27 requirements

Status: Approved
Date: 2026-12-21

## Scope

Apply the coordinated office visual refresh in
`specs/00-steering/office-dashboard-reports-visual-refresh-plan-2026-12-21.md`
to `/` and its office dashboard widgets. Floor presentation and active scan
loops are outside scope. Dashboard values continue to use existing approved
server queries and widget capabilities.

## Requirements

- **R1 — Chart-led hierarchy:** Dashboard widget headings use 14px type. One
  named hero KPI leads at the top-left with smaller supporting metrics. The
  principal operational chart and KPI figures are the main visual emphasis.
  Use compact, content-driven cards and restrained page-title sizing.
- **R1a — KPI comparison context:** A lead movement KPI compares the rolling
  last seven days with the preceding seven days. Show a percentage only when
  the prior period has a nonzero baseline; otherwise state that no prior-period
  baseline exists. Current stock and queue counts remain labeled as live
  operational status, not comparative KPI cards.
- **R2 — Customization:** Preserve authorized add/remove, duplicate, reorder,
  resize, configure, retitle, save/cancel/reset behavior, keyboard alternatives,
  and persisted personal layouts. New chart options use the existing
  server-owned widget allowlist and bounded settings.
- **R3 — Operational priority:** Keep quick actions and open work accessible;
  customization must not hide or replace floor-priority behavior, active work,
  or capability-filtered operational information.
- **R4 — Charts and motion:** Support meaningful movement, stock status, and
  activity visualizations only where the existing canonical query contract
  supplies the required facts. Use lines for trends, bars for comparisons,
  prominent numbers for single KPIs, and donuts only for part-to-whole views.
  No pie or 3D charts, and no decorative rainbow color. Reserve green and red
  for positive and negative comparison status. Office chart motion is brief
  and reduced-motion aware; floor views remain animation-free.
- **R5 — Accessibility and data:** Keep labels, units, values, summaries, and
  chart detail available without color or motion alone. Preserve authorization,
  source semantics, and empty/unavailable states; never show placeholder data.

## Approval

- [x] Product Owner — User, approved 2026-12-21.
- [x] Technical Lead — System, standing second-approver convention, 2026-12-21.

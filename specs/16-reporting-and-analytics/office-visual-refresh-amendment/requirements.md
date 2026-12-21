# Office dashboard and reports visual refresh — Spec 16 requirements

Status: Approved
Date: 2026-12-21

## Scope

Apply the coordinated office visual refresh in
`specs/00-steering/office-dashboard-reports-visual-refresh-plan-2026-12-21.md`
to `/reports` and its report analytics panels. This amendment changes report
presentation and adds only charts supported by existing approved report query
contracts. It does not change report formulas, source ledgers, exports, model
scope, or financial authorization.

## Requirements

- **R1 — Chart-led hierarchy:** Report panel headings use 14px type. A named
  hero KPI leads at the top-left; smaller supporting KPIs sit below or beside
  it. The selected primary chart and KPI values receive the strongest visual
  emphasis. Use a two-thirds chart beside a one-third breakdown, with a records
  table below where the selected report has records. Cards use compact,
  content-driven sizing and avoid oversized page headings.
- **R2 — Customizable workspace:** Preserve the existing allowlisted panel
  registry and the user's ability to add/remove, reorder, resize, configure,
  save, cancel, and reset panels. Preserve keyboard alternatives and narrow
  single-column presentation.
- **R2a — KPI comparison context:** Every KPI card SHALL show a period or
  target comparison. The lead movement KPI compares the selected range with
  the immediately preceding range of equal duration. If the prior period has
  no baseline, say so plainly. Snapshot-only inventory facts remain labeled
  as current status and are not presented as comparative KPI cards.
- **R3 — Motion:** Keep existing 300–500ms chart transitions for supported
  initial data and report-filter changes. Respect reduced motion. Do not animate
  loading waits or use looping or motion-only state.
- **R4 — Supported charts:** Present movement throughput, receipt conformance,
  activity, inventory status/aging, VMI CBM/charges, and Trading sales/COGS/
  margin/stock exposure only when their existing approved query contracts
  return the required facts. Use lines for trends, bars for comparisons,
  prominent numbers for single KPIs, and donuts only for part-to-whole views.
  No pie or 3D charts, and no decorative rainbow color. Reserve green and red
  for positive and negative comparison status. Do not fabricate zero values or
  infer unsold stock from age alone.
- **R5 — Traceability and accessibility:** Every chart has labeled series,
  readable values, a text summary and, for complex data, an accessible table or
  detail path. Preserve currency, units, source period, snapshot date, and
  valuation basis where applicable. Color and motion are not sole signals.
- **R6 — Authorization and state:** Existing server authorization, RLS,
  financial gates, empty/unavailable distinction, canonical user-facing state
  wording, drill-down destinations, and export access remain unchanged.

## Approval

- [x] Product Owner — User, approved 2026-12-21.
- [x] Technical Lead — System, standing second-approver convention, 2026-12-21.

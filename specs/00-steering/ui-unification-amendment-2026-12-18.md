# Dashboard, Reporting, and Shared UI Unification Amendment

Status: Approved for implementation
Date: 2026-12-18

This amendment is governed by approved specs `05-ui-shell-and-navigation`,
`16-reporting-and-analytics`, and `27-dashboard-customization`. It is a
presentation and component-contract change only. It does not add data sources,
change calculations, change authorization, or alter floor workflow contracts.

## Decisions

1. `/` remains an operational landing surface: open work and actionable
   exceptions first, then a single movement trend, capacity context, recent
   confirmed activity, and personal reminders. Remove duplicate default
   widgets that repeat the same outbound or movement measure. Keep the
   customizable widget registry and existing user-saved layouts intact.
2. `/reports` remains the analytical surface: selected period and Inventory
   Model first, a concise operational summary, then movement and exception
   analysis, with financial measures only under `reporting.financial_read`.
   Use paired bars for discrete period comparisons and lines for multi-period
   trends. Keep a data-table alternative for every chart. Show benchmarks as
   labeled reference targets, not measured series.
3. Keep Recharts and existing approved query contracts. Provide one shared
   chart frame contract for title, contextual summary, unit-aware axes/legend,
   responsive sizing, loading/empty/unavailable states, reduced motion, and
   accessible values. Do not add a charting dependency or invent metrics.
4. Use React Aria as the shared interaction foundation already selected by
   the approved BoardUI decision. Consolidate duplicate dialog implementations
   and standardize overlapping date and date-range controls in the dashboard
   and report surfaces. Preserve task-specific calendars, heatmaps, and
   activity calendars as distinct visualizations while aligning their date
   semantics, labels, focus behavior, and state presentation.
5. Keep the established toast API. Use transient toasts only for brief,
   confirmed outcomes; use inline feedback for field errors and persistent
   workflow states for important failures or unfinished work. Do not report a
   generated/downloaded PDF as successful until the corresponding operation
   confirms it.
6. Preserve purpose-specific PDF renderers (server `pdf-lib`, browser print,
   and stored artifact delivery) and physical label dimensions. Unify their
   source document metadata, typography, header/footer, date/number formatting,
   pagination rules, filenames, and output verification where the document
   contracts match. Do not claim cross-renderer parity until rendered output
   has been compared. Do not replace financial, legal, or workflow content.
7. Preserve TanStack Table and the shared `DataTable` as the standard for
   office data lists. Align their action placement and loading/empty/error
   states; retain documented task-specific exceptions such as scan queues,
   print layouts, editable grids, and spatial views.
8. Translate relevant Apple HIG guidance to accessible web patterns without
   claiming Apple-platform conformance. Reviewed topics: Charts, Charting
   Data, Layout, Accessibility, Feedback, Pickers, Buttons, Text Fields,
   and Design Principles. Respect keyboard and assistive technology access,
   clear visual hierarchy, adaptive layouts, adequate target sizes, reduced
   motion, and non-color-only meaning, while retaining WIMS brand and workflow
   contracts.

## Scope and exclusions

Implement the operational office dashboard, Reports, and shared primitives
used by these surfaces, plus the immediately related PDF output contract and
toast semantics. Keep floor screens, underlying analytics/query math,
permissions, route ownership, schema, and physical workflow logic unchanged.
Do not expose forecasts, OTIF/on-time delivery claims, estimated VMI liability,
sample values, or other measures without an approved source and calculation.
Keep the custom report builder visibly unavailable until its generation action
and preview data are real and capability-aligned; do not imply it can produce
arbitrary reports.

## Approval

- Product Owner: User, explicit instruction to decide and implement, 2026-12-18.
- Technical/design reconciliation: System, after review of approved specs,
  current implementation, agent audits, HIG guidance, and scope above,
  2026-12-18.

Specification approval authorizes implementation; it does not claim runtime,
accessibility, PDF parity, or release verification has passed.

## Extension: Documents and Master Data shared surfaces (2026-12-18)

The approved delivery includes the Documents archive and Master Data CRUD
screens as consumers of the shared office component contracts. Use one
consistent page/list/form state hierarchy across add, view, edit, deactivate,
search, filter, empty, unavailable, validation, save, and conflict states.
Keep each feature's own validation rules, authorization, mutation semantics,
retention, and document generation behavior. For Material enrollment, apply
the separately recorded Product Owner field-order resolution in `06`: Material
Origin Organization → inherited read-only Inventory Model → Category →
Subcategory → identity/code. Replace blocking
browser alerts used for ordinary document feedback with the established toast
or inline message service according to whether the outcome is confirmed and
whether the user must act. Keep data tables and mobile list views task-specific
but visually and behaviorally coherent.

Approval: Product Owner User and System, 2026-12-18, per this amendment.

Master Data presentation decisions: Product Owner User, 2026-12-18, approved
Organization-first Material form order, a safe-area-aware sticky Save/Cancel
bar for long forms, and inclusion of existing Material import and Location
generation flows. HIG topics reviewed: Layout, Text Fields, Accessibility,
Feedback, Buttons, and Design Principles. Technical/design approval: System,
2026-12-18, after spec reconciliation.

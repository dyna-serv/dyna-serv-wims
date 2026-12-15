# Report workspace customization

Status: Approved

## Scope

Extend `/reports` with a personal office workspace that lets users select,
reorder, resize and configure approved report panels. Keep the existing report
sections and exports reachable. The root dashboard and floor surfaces retain
their own behavior.

## Requirements

- Offer operational throughput, receipt conformance, activity heatmap, inventory
  summaries, and financial panels where their approved data sources exist.
- Show only panels the current session may read. Financial panels require
  `reporting.financial_read`. Exports require `reporting.export`.
- Provide keyboard alternatives to dragging and resizing, a default view,
  explicit save and reset, and a readable single column on narrow screens.
- Save presentation preferences for this browser and signed-in account.
  Do not store report data or credentials in browser storage. A browser without
  saved preferences starts with the default view.
- Validate panel keys, settings and dimensions when restoring preferences.
  Recheck permissions for every server read and omit inaccessible panels.
- Apply date and Inventory Model filters to server queries where supported.
  Distinguish an empty result from an unavailable query.

## Design

Use the existing BoardUI controls, Recharts charts and React Grid Layout editor.
Keep a separate report panel registry and preference key. Store only layout and
filter choices locally, scoped to the signed-in account. Existing report queries
remain authoritative and enforce their permissions on the server.

## Tasks

- [x] Implement the report panel registry and permission checks.
- [x] Add the editor, browser preference validation, save and reset.
- [x] Connect supported filters to server queries.
- [x] Verify keyboard controls, responsive layout, access revocation and empty states through component tests and sample-data browser checks.

## Sign-offs

- [x] Technical Lead — approval confirmed by Product Owner in conversation, 2026-12-15
- [x] Product/Operations Lead — approved in conversation, 2026-12-15

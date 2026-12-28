# Dashboard Customization — Tasks

The [daily productivity tasks](daily-productivity-amendment/tasks.md) record the separately approved amendment.
The approved [office visual refresh tasks](office-visual-refresh-amendment/tasks.md)
add compact chart-led office presentation. Keep those tasks unchecked until
implementation and verification evidence is recorded.

Status: Approved
Updated: 2026-12-10

Sign-off:

- [x] Technical Lead Sign-off — User / System, 2026-12-10
- [x] Product/Operations Lead Sign-off — User / System, 2026-12-10

## Implementation gate

The approved contract is limited to personal office-dashboard customization at
`/`. Do not add Organization Portal or floor-editor behavior in this feature.
Preserve `/reports` as the separate analytics surface.

## Pending amendment — greeting, queue deduplication, card typography

Status: Approved by both required leads, as reported by the user on
2026-12-20.

- [x] Implement authenticated display-name greeting and live facility
  date/time subtitle (requirements R12; design Pending amendment).
- [x] Keep receiving discrepancies only in Current Work and remove the
  repeated Needs Attention block without changing queue data or links
  (requirements R13).
- [x] Apply 20px/28px card section headings and 16px/24px nested card headings
  on the dashboard, preserving page title, metric, body, and floor text roles
  (requirements R14).
- [x] Remove large empty grid row areas with content-sized layout and consistent
  gutters; ensure widgets have no independent view-mode scroll containers.
- [x] Add/update focused component tests for greeting fallback, localized
  date/time formatting and update behavior, and non-duplicated queue content.
- [ ] Verify dashboard at 375px, 768px, 1280px and browser zoom, then run
  applicable tests, typecheck, lint, and build; obtain design-system-auditor
  review.

### Required amendment sign-offs

- [x] Technical Lead: User-reported approval, 2026-12-20.
- [x] Product/Operations Lead: User-reported approval, 2026-12-20.

## A. Schema and authorization

- [x] Add migration `0084_dashboard_configurations.sql` after confirming the
  reserved migration sequence.
- [x] Add the Drizzle `dashboardConfigurations` schema and barrel export.
- [x] Add `dashboard.customize` to the approved RBAC capability catalog and
  initial role grants, using the existing session resolver.
- [x] Add forced RLS, owner-only CRUD policies, and authenticated grants.
- [ ] Add database tests for cross-user denial.
- [x] Add `dashboard-config-schema.ts` with discriminated widget settings,
  bounds, text limits, and layout collision normalization.

Testing: unit tests for validation; real-Postgres tests for migration,
RLS, owner isolation, capability denial, and malformed JSON.

## B. Widget registry and server data

- [x] Add the typed widget registry with defaults, dimensions, formats, and
  required capabilities.
- [x] Adapt existing dashboard and analytics queries without duplicating
  business calculations or aggregating raw `lot_location_balances`.
- [ ] Add bounded date/location/Organization/Inventory Model filters and
  enumerated sorting/record limits.
- [x] Add the dashboard configuration read/action contract, including
  `saveDashboardConfiguration` and `resetDashboardConfiguration`, with
  optimistic concurrency.
- [x] Ensure revoked widget permissions produce an unavailable/removal path,
  never protected data.

Testing: loader/registry unit tests; query authorization tests; action tests
for create, update, reset, conflict, retry, and no partial write.

## C. View mode

- [x] Refactor `OfficeLanding`/`OperationsDashboard` to render the effective
  registry-backed configuration while preserving the current default layout.
- [x] Reuse existing KPI, chart, activity, occupancy, and quick-access
  components where their contracts match.
- [x] Add per-widget empty and unavailable states following
  the canonical message guide.
- [ ] Keep floor presentation, active scan-loop navigation, `/dashboard`
  aliasing, and `/reports` behavior unchanged.

Testing: component tests for default/effective configurations and state
rendering; Playwright view-mode role and route-regression coverage.

## D. Edit mode

- [x] Add `Edit Dashboard` for authorized office users only.
- [x] Add the initial dashboard edit shell, responsive grid, widget frames,
  capability-filtered widget library, and widget settings controls.
- [x] Implement add, remove, duplicate, retitle, format/announcement settings, move,
  resize, save, cancel, reset confirmation, and unsaved-leave warning.
- [x] Product Owner authorizes `react-grid-layout` 2.4.0 on 2026-12-14; retain
  Recharts for charts and retain explicit keyboard move/resize controls.
- [x] Integrate the grid only in the authorized office Edit Mode, with saved
  12-column placement, bounded drag/resize, and a single-column small-screen
  fallback; keep View Mode and floor/portal routes out of the editor bundle.
- [x] Add the `react-grid-layout` v2 editor as a separate dynamically loaded
  client component; preserve the existing static View Mode and widget allowlist.
- [ ] Verify React 19 rendering, touch scrolling/dragging, keyboard controls,
  and saved-layout conversion before release.
- [ ] Keep all drafts local until the server confirms save/reset.

Testing: component tests for dirty state, focus, keyboard movement, modal
selection, settings visibility, and collision prevention; Playwright tests for
the complete edit flow at 375px, 430px, 768px, and 1280px.

## Dashboard view-mode responsive implementation review

Reviewed Apple Human Interface Guidelines for Layout, Accessibility, and
Typography on 2026-12-19. The compact view reflows by available dashboard and
widget width, preserves readable text wrapping and accessible control targets,
and keeps unavailable data distinct from empty values. Browser checks covered
320px, 375px, 430px, 768px, 1024px, 1280px, 1440px, and 1920px viewports, plus
Current Work container widths of 300px, 400px, 550px, 700px, and 900px.

## E. Persistence and release verification

- [ ] Verify refresh, logout/login, second-browser/device persistence, reset,
  concurrent-tab conflict, and revoked-capability behavior.
- [ ] Verify configuration writes remain outside the offline mutation queue.
- [ ] Run `npm run typecheck`, `npm run lint`, applicable Vitest suites,
  real-Postgres integration tests, Playwright, axe-core, and `npm run build`.
- [ ] Run `git diff --check` and document the migration, dependency decision,
  widget source/access matrix, known limitations, and rollback/reset behavior.

Completion requires all applicable unit, real-Postgres/RLS, E2E, accessibility,
responsive, and build checks to pass. Passing specification sign-off does not
replace runtime verification.

## Grid library decision amendment (2026-12-14)

The Product Owner changed the original no-dependency decision and authorized
`react-grid-layout` 2.4.0 for a true draggable/resizable office dashboard. This
does not change widget data sources, role/capability gates, the financial-data
exclusion on `/`, or the separate `/reports` surface. RGL is presentation-only;
server authorization remains authoritative. Runtime compatibility and
accessibility validation remain release work.

## Control Center presentation amendment — 2026-12-19

- [x] Set the new recommended default widget positions and featured-widget
  reading order while preserving all existing widget sources and permissions.
- [x] Migrate only the exact untouched previous recommended default; preserve
  customized and pinned layouts.
- [x] Restyle Current Work, Calendar, Needs Attention, dashboard cards, and the
  desktop shell sidebar using the existing design tokens and Inter typography.
- [x] Keep floor navigation, saved-view behavior, dashboard controls, original
  logo asset, and user-authored layouts intact.
- [x] Add regression coverage for the default grid, unavailable KPI values,
  old-default migration, and customized-layout preservation.
- [x] Review Apple HIG Layout, Sidebars, Typography, and Accessibility and the
  local `/ui-ux-pro-max` responsive/accessibility/motion guidance.
- [ ] Complete screenshot/manual viewport verification at the listed widths
  before release.

Approval: Product Owner requested implementation of the attached final
Dashboard & Sidebar UI design on 2026-12-19; second approval follows the
standing User / System auto-sign-off convention recorded above.

## Dashboard setup and search placement amendment (2026-12-21)

Historical task list. Its setup/search items were implemented; the separate
Current Work and Needs Attention default-card requirement is superseded by
R16 below.

Status: Approved. Product Owner approval: User, explicit implementation request
in conversation, 2026-12-21. Technical/design sign-off: System after dashboard
and shell review, 2026-12-21.

- [x] Remove the warehouse search card from dashboard view and connect the
  existing authorized lookup and mobile scanner to the office shell search
  dialog.
- [x] Add a sidebar/mobile navigation search trigger and Ctrl+K / Command+K.
- [x] Show the workspace layout and saved-view panel only in Edit Dashboard
  mode, retaining its cream card surface and saved behavior.
- [x] Keep Refresh and report export grouped in secondary dashboard actions;
  show data-unavailable feedback only when the affected source is unavailable.
- [x] Preserve role/data boundaries and underlying Current Work and alert
  sources. (R16 supersedes the separate Needs Attention default card.)
- [x] Verify production build and TypeScript; tests and manual viewport review
  remain outstanding until performed.

## Approved amendment — focused operational overview (2026-12-21)

Approved by the Product Owner in conversation; technical/design sign-off
recorded after review of the implementation contract and current Apple HIG.
This supersedes the default-view Needs Attention placement while preserving
the widget registry and saved user-authored layouts.

- [x] Replace the 13-card recommended default with Current Work, Calendar,
  Inventory Health & Operations, Warehouse Occupancy, and Recent Activity.
- [x] Keep the Actions menu for Refresh, report export, and Edit Dashboard;
  keep layout and saved-view setup in Edit Dashboard mode.
- [x] Replace the prominent data-unavailable disclosure with a conditional,
  concise status that identifies the Refresh next action.
- [x] Keep active Receiving and Pick Lists totals in Current Work only; remove
  repeated queue totals from Inventory Health & Operations.
- [x] Align dashboard header title and controls at common desktop widths and
  load the Inter semibold weight used by the 18px heading.
- [x] Keep the widget library and user-authored saved configurations intact;
  preserve customized or pinned layouts, migrate the exact untouched,
  unpinned prior Daily Operations default, and suppress recent-activity rows
  that repeat an active Current Work record.
- [ ] Verify responsive layout and data-unavailable states at supported sizes.

### Required amendment sign-offs

- [x] Technical Lead: System after design/HIG review, 2026-12-21.
- [x] Product/Operations Lead: User approval in conversation, 2026-12-21.

## Approved amendment — lower overview visualization refresh (2026-12-28)

Status: Approved. This amendment applies only below the protected Current Work
and Calendar row in the untouched recommended office overview.

- [x] Add four compact live KPIs for available cartons, active pallets with
  remaining stock, incomplete WRRs, and `for_dispatch` Pick Lists. Preserve
  capability gates and unavailable versus zero states.
- [x] Add equally sized Inventory Movement and Warehouse Occupancy panels.
  Group completed receiving/dispatch movement daily, weekly, or monthly from
  the existing date horizon. Retain the existing occupancy capacity source,
  show used/total m³, and provide zone-capacity progress and expandable detail.
- [x] Keep the greeting, dashboard controls, Current Work/Calendar row, all
  queue and calendar behavior, and their parent layout/styles unchanged.
- [x] Keep editor registry and saved user layouts intact; replace only the
  lower duplicate default movement, occupancy, and stock-health presentations.
- [x] Source recommended-overview KPIs from a focused summary query and
  exclude the documented `9999.9999` unconfigured-capacity sentinel from
  occupancy totals while retaining those zones and their occupied volume.
- [x] Display configured location-capacity averages and location counts by
  rack using the CBM unit from Location master data.
- [x] Limit the overview occupancy details to managed Racks A–I, leaving all other
  Location records unchanged.
- [ ] Verify protected-region DOM/style equivalence, data-source semantics,
  unavailable and empty states, chart accessibility, and viewport behavior.

### Required amendment sign-offs

- [x] Product/Operations Lead — User, explicit implementation request,
  2026-12-28.
- [x] Technical Lead — System, after source/authorization review,
  2026-12-28.

## Calendar heatmap location activity amendment (2026-12-29)

- [x] Use active Storage locations in managed Racks A–I, with one activity row per
  represented rack; remove the arbitrary six-location selection.
- [x] Count only completed `pick` ledger transactions in Picks Velocity.
- [x] Preserve the Calendar layout, month navigation, date selection, and
  existing audit drawer presentation.
- [ ] Verify rack/day counts against seeded or live ledger records and confirm
  all active supported racks are returned without unrelated racks.

Approval: Product Owner User, explicit implementation request, 2026-12-29.
Technical sign-off: System after source review, 2026-12-29.

Correction from the Product Owner on 2026-12-29: Location Management has nine
managed racks, A–I. The implemented and approved rack scope is A–I; the earlier
A–E scope was mistaken and is superseded.

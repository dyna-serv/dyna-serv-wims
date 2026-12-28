# Dashboard Customization — Design

The approved [daily productivity design](daily-productivity-amendment/design.md) extends the design below.
The approved [office visual refresh design](office-visual-refresh-amendment/design.md)
updates office widget/chart hierarchy while preserving customization and the
floor/office boundary.

Status: Approved
Updated: 2026-12-10

## 1. Ownership and dependencies

This feature owns personal dashboard configuration, the allowlisted widget
registry, and the edit-mode experience. It composes the operational root
surface owned by `05-ui-shell-and-navigation` and reuses read-only analytics
components and query contracts owned by `16-reporting-and-analytics`.

Foundational dependencies:

- `01-core-data-model` — canonical inventory, movement, receiving, picking,
  location, and user-profile records.
- `02-rbac-roles` — session-derived capabilities and scope enforcement.
- `03-offline-mode-and-client-storage` — online-only configuration writes and
  offline/unavailable presentation.
- `04-services-and-infrastructure` — Next.js/Supabase runtime, migrations,
  deployment, and monitoring.
- `05-ui-shell-and-navigation` — `/` route, presentation tiers, shell, and
  floor/office responsive rules.
- `16-reporting-and-analytics` — reusable KPI/chart components and approved
  server-side analytics queries.

Tables/read models used by this feature include `user_profiles`,
`inventory_transactions`, `lot_inventory_totals`, `lots`, `items`,
`lot_location_balances` for detail-only access, `locations`, `wrr_documents`,
`wrr_items`, `pick_lists`, `pick_list_items`, `inventory_commitments`,
`wrr_inspection_logs`, and the existing notification/read models. The feature
adds `dashboard_configurations`; it does not modify inventory tables and does
not add `warehouse_id`.

## 2. Persistence model

Migration `0084_dashboard_configurations.sql` is reserved for this feature
after the already planned core migrations `0078`–`0083`; confirm the final
sequence in the migration register before creating the file.

```text
dashboard_configurations
  id              uuid primary key
  user_id         uuid not null unique references user_profiles(id)
  title           varchar(120) not null
  description     varchar(500)
  widgets         jsonb not null
  schema_version  integer not null
  is_customized   boolean not null default true
  created_at      timestamptz not null default now()
  updated_at      timestamptz not null default now()
```

The `widgets` JSON is a validated array of:

```text
{
  instanceId: string,
  widgetKey: registered key,
  displayTitle: string,
  layout: { x: integer, y: integer, w: integer, h: integer },
  settings: widget-specific validated object
}
```

One row makes a save/reset atomic. Defaults are defined in code and returned
without a write for new users. First save creates the row. Reset writes the
canonical default with `is_customized = false`, preserving `updated_at`.

RLS is forced on the table. Authenticated users may read and mutate only the
row whose `user_id = auth.uid()`. The application repeats authorization with
the request-local RBAC resolver; RLS remains authoritative if application code
is bypassed.

## 3. Server contract

The feature query/action layer exposes:

- `getDashboardConfiguration()` — returns saved or default configuration;
- `saveDashboardConfiguration(input, expectedUpdatedAt)` — validates, checks
  `dashboard.customize`, normalizes, writes atomically, and revalidates `/`;
- `resetDashboardConfiguration(expectedUpdatedAt)` — confirms capability,
  writes the default, and revalidates `/`.

The save payload never contains a component name, SQL, arbitrary URL, or role
decision. The server resolves `widgetKey` through the registry and runs only
the matching loader. `expectedUpdatedAt` prevents silent last-write-wins
between tabs or devices; conflicts preserve the local draft and require a
reload/review.

## 4. Widget registry and data loading

Each registry entry contains `key`, label, format list, default layout,
dimension limits, Zod settings schema, required capability/scope, and a
server-side loader. The first implementation maps existing sources as follows:

| Key | Existing source | Required access |
|---|---|---|
| `stock-health` | `getInventoryKpis()` / canonical inventory views | `reporting.read` |
| `receiving-volume` | receiving and movement queries | `receiving.view` / reporting scope |
| `outgoing-volume` | outbound analytics and dispatched ledger | `pick_list.read` |
| `low-stock` | item reorder-level inventory query | `reporting.read` |
| `recent-receiving` | `listRecentWrrDocuments()` | `receiving.view` |
| `recent-outgoing` | dispatched outbound query | `pick_list.read` |
| `location-occupancy` | `getDashboardLocationOccupancy()` | authorized warehouse analytics |
| `inventory-model-summary` | flow-partition analytics | `reporting.read` |
| `movement-trend` | `getDashboardMonthlyFlow()` / approved movement queries | `reporting.read` |
| `pick-list-summary` | `listPickLists()` and commitment state | `pick_list.read` |
| `recent-activity` | existing merged activity assembly | union of source permissions |
| `quick-access` | capability-filtered route registry | route capability |
| `announcement` | saved plain-text configuration | `dashboard.customize` to edit |

Loaders run on the server in bounded batches. A loader that is unauthorized,
unavailable, or empty returns a typed state; it does not fabricate a value.
The existing `OperationsDashboard`, analytics charts, cards, and activity
components remain the rendering primitives where their props fit.

## 5. UI composition

The root server page loads the effective configuration and passes it to an
office dashboard composition. Proposed client boundaries are:

- `DashboardView` — view-mode rendering;
- `DashboardEditShell` — draft, dirty state, leave guard, save/cancel/reset;
- `DashboardGrid` — responsive placement and collision normalization;
- `WidgetLibraryDialog` — capability-filtered allowlist;
- `WidgetFrame` — title, menu, state region, and responsive shell;
- `WidgetSettingsPanel` — widget-key-specific controls;
- `widget-registry` and `dashboard-config-schema` — shared contracts.

Edit mode uses `react-grid-layout` v2 and is mounted only for authorized office
users while they are editing. The dependency supplies pointer/touch drag,
resize bounds, and serializable 12-column layouts; it receives only the
server-authorized widget list and presentation data. Keep the existing
keyboard move/resize controls because the grid library does not replace those
accessible alternatives. View mode remains server-rendered and uses the same
saved positions without mounting the editor. Floor and Organization Portal
surfaces do not mount this grid.

The application owns each widget's responsive presentation: desktop uses the
persisted 12-column layout; tablet and narrow screens use a collision-free
single-column stack. Persist only the validated desktop geometry. The editor
must preserve widget identity and per-widget minimum/maximum dimensions when
converting RGL callbacks to the existing dashboard configuration contract.
At tablet widths the layout stacks into one wide card column and keeps touch
dragging available; narrow mobile stays a one-column view with the existing
keyboard move/resize controls.

The Product Owner authorized adding this dependency on 2026-12-14 after the
initial no-dependency decision. The v2 documentation declares React 18+
compatibility and provides a container-width hook for responsive sizing. The
implementation pins `react-grid-layout` 2.4.0 and still must verify React 19 rendering, touch interaction,
keyboard alternatives, and client-only loading before release.

The current approved UI tokens, Inter/JetBrains Mono typography, office card
patterns, reduced-motion behavior, and `ui-ux-design-plan.md` responsive rules
apply. Floor screens do not receive the office editor, backdrop blur, or dense
multi-tile dashboard behavior.

## 6. State and accessibility behavior

Every widget has loading, loaded, true-empty, unavailable, and error states.
Unavailable data is visually and programmatically distinct from zero. Save,
reset, and conflict states use the shared three-part message contract and
announce status changes. Focus is returned to the invoking control after modal
close. Drag/resize has keyboard move/resize controls and visible focus rings.

The dashboard configuration is not an offline mutation. Offline view follows
the existing dashboard state contract; save/reset is blocked with a truthful
offline message and no claim of persistence.

## 7. Verification design

Unit tests cover schemas, defaults, registry access, settings, layout
normalization, collisions, dirty state, and state rendering. Real-Postgres
tests cover migration constraints, RLS, cross-user denial, capability denial,
optimistic conflicts, and reset. Playwright covers role-specific editing,
responsive layouts, persistence, leave warning, and all edit actions. axe-core
checks the view and editor at office breakpoints; narrow-width checks confirm
that floor users retain the existing presentation.

## 8. Approved Control Center presentation amendment (2026-12-19)

Historical default arrangement; superseded by the focused overview amendment
below, approved 2026-12-21. Widget sources and chart integrity requirements
remain in force.

The recommended untouched default uses a 12-column office grid: Current Work
at x0/y0/w7, Calendar at x7/y0/w5, Needs Attention at x7/y8/w5,
Inventory Overview at x0/y8/w7, with the remaining existing widgets below.
View mode reflows the untouched default into one column at narrow widths and
orders its featured widgets Current Work → Calendar → Needs Attention →
Inventory Overview. Tablet widths use available columns without overlap.
Customized layouts and pinned widgets retain their user-authored ordering and
geometry. Calendar, Needs Attention, and Current Work remain independent
registry widgets; their data loaders and capabilities are unchanged.

Current Work keeps the existing four productivity queues and renders them in
an equal 2×2 card grid at widths where both columns fit. It shows an em dash
when a count is unavailable and retains the existing empty/unavailable copy.
The Calendar keeps its current source and selection behavior with a more
compact responsive day grid. Needs Attention keeps its existing alert sources
and links in compact rows. Cards use existing surface, border, brand, and
status tokens, the current Inter family, and reduced-motion-aware transitions.

Apple HIG topics reviewed: Layout, Sidebars, Typography, and Accessibility.
The review applies hierarchy, reading order, adaptation, contrast, and clear
navigation as accessible web patterns. Local `/ui-ux-pro-max` priorities
reviewed: accessibility, responsive layout, typography/color tokens,
reduced-motion behavior, and data-visualization clarity. Neither review changes
the approved data sources or claims Apple-platform conformance.

## Sign-off

- Technical Lead: User / System, 2026-12-10
- Product/Operations Lead: User / System, 2026-12-10

## Visualization amendment (2026-12-18)

Apply the linked `specs/00-steering/ui-unification-amendment-2026-12-18.md`.
The office default is an operational workspace ordered as current work and
exceptions → one movement view → capacity → recent confirmed activity →
personal reminders. Remove duplicated default movement widgets while leaving
saved user configurations and the widget allowlist intact. Do not claim
delivery is on-time/OTIF without scheduled-delivery data.

Charts continue to use Recharts and existing query data. Use the shared chart
frame and formatters for title, useful data context, axis/series labels,
reduced-motion handling, and an accessible values/table alternative. A chart
does not replace operational queues or their actionable links.

HIG topics reviewed: Charts, Charting Data, Layout, Accessibility, Feedback,
and Design Principles. These inform accessible web implementation; WIMS
branding, mobile-first floor contracts, authorization, and data source
contracts remain authoritative.

Approval: Product Owner User and System, 2026-12-18, per linked amendment.

## Greeting, queue, card typography, and density amendment (2026-12-20)

Approved by the Technical Lead and Product/Operations Lead as reported by the
user on 2026-12-20.

- Render an office-only greeting in the dashboard's existing heading area.
  Resolve the display name from the authenticated server session/profile
  already supplied to the page; do not add a new identity query or accept a
  client-provided name. Fall back to a neutral greeting if no display name is
  present. Format date/time with the established format settings and
  Asia/Manila warehouse business timezone; show the timezone abbreviation.
- Use a small client clock for live time updates, initialized from a
  server-provided timestamp to avoid hydration mismatch. Update at minute
  boundaries and pause/clean up timers on unmount. Date/time is presentation
  context only and does not filter dashboard data.
- Keep the four existing queue sources in Current Work. In Needs Attention,
  render only low stock and overdue approvals. Do not load or re-render the
  discrepancy source there; the Current Work row remains canonical for that
  queue and retains its existing link and access checks.
- Set card section headings to 20px/28px and nested/secondary card headings to
  16px/24px using existing semantic type tokens/utilities where available.
  Do not change page-level headings, KPI/value roles, body copy, labels, or
  floor-screen scales. Keep long headings wrapping and verify at narrow
  containers and browser zoom.
- Use content-sized rows and a consistent 12px–16px dashboard gutter. Prevent
  independent widgets from setting shared row height: where the CSS grid would
  otherwise leave a large blank region beside a taller widget, use a
  content-flow layout (for example, separate row groups or balanced columns)
  while preserving the approved reading order and the user’s saved ordering.
  View-mode widgets grow with content and do not create nested scroll areas.

Apple HIG Typography, Layout, and Accessibility guidance reviewed on
2026-12-20: use size and weight to communicate hierarchy, preserve legibility
and text scaling, and adapt constrained inline content without truncation.
Applied as accessible responsive web guidance; approved WIMS tokens and floor
contracts remain authoritative. Local impeccable typeset/layout and craft-floor
guidance reviewed.

## Dashboard setup and search placement amendment (2026-12-21)

The dashboard view mode keeps its content focused on operations. Layout and
saved-view controls are grouped in one cream surface inside Edit Dashboard
mode; they are not rendered in view mode. Refresh and PDF export stay in the
existing secondary actions menu, and the authorized Edit Dashboard entry
remains available from that menu. The warehouse search card is removed from
the dashboard and provided by the office shell's sidebar/mobile navigation
search entry point, with Ctrl+K and Command+K support. This change preserves
workspace persistence, date range behavior, and the Current Work and alert
data contracts. The separate Needs Attention default card is superseded by
R16; its widget and alert sources remain available in the editor.

Apple HIG Search Fields, Searching, Keyboards, Layout, and Accessibility
guidance reviewed on 2026-12-21. Search is available through a familiar,
keyboard-discoverable dialog; the dashboard keeps one clear operational focus.
The design uses the established WIMS brand and cream card surface and does not
claim Apple-platform conformance.

Approval: Product Owner User, explicit implementation request in conversation,
2026-12-21. Technical/design sign-off: System after dashboard review,
2026-12-21.

## Focused overview amendment (2026-12-21)

This amendment supersedes the 2026-12-19 recommended overview's separate
Needs Attention card and the extra default summary widgets. It does not alter
widget data sources, permissions, or the registry.

The recommended default contains five cards:

1. **Current Work** — the four existing actionable queues: approvals,
   inspections, receiving discrepancies, and pick lists.
2. **Calendar** — daily movement counts and a selected-day summary.
3. **Inventory Health & Operations** — the existing stock health summary.
4. **Warehouse Occupancy** — the existing capacity view.
5. **Recent Activity** — one feed of active and confirmed operational records.

Current Work and Calendar share a balanced first row. Inventory Health and
Warehouse Occupancy share the next row. Recent Activity spans the available
width below them. The recommended view omits the separate Needs Attention,
Shift Summary, Period Comparison, Monthly Outgoing, Weekly Outgoing Trend,
Delivery Conformance, Quick Access, and Personal Reminders cards. Those
widgets remain available in the editor; user-authored saved configurations
remain unchanged. The exact untouched, unpinned prior Daily Operations
template is recognized and migrated to this default. Recent Activity suppresses
entries whose record identifiers are already visible in Current Work.
Inventory Health & Operations contains stock-health measures only; active
receiving and pick-list queue totals remain in Current Work.

The data-unavailable summary is an inline status, rendered only when a data
source used by the active overview is unavailable. Its copy is “Some dashboard
data is unavailable. Choose Refresh from Actions to try again.” Individual
widgets continue to show their own unavailable state beside the affected
content.
Refresh, report export, and dashboard editing stay in the Actions menu.

### Lower overview visualization refresh (2026-12-28)

The existing Current Work and Calendar featured row is rendered unchanged.
The lower recommended-default content replaces the duplicate movement,
occupancy, and stock-health widgets with a compact four-card summary followed
by equal-width Inventory Movement and Warehouse Occupancy panels. Recent
Activity remains after those panels. This presentation applies only to the
untouched recommended default; user-authored dashboard layouts and the widget
registry continue to render through their existing path.

Data sources remain server-owned and permission-gated. Available cartons and
incomplete WRRs use a focused summary read so lower overview cards do not
depend on the full legacy KPI query. Available cartons reuse the canonical
pickable-stock summary. Active pallets count distinct active `pallets` having
`pallet_contents.remaining_carton_count > 0`. Pending dispatch counts
undeleted Pick Lists at `for_dispatch` only, meaning approved work awaiting
physical dispatch. Movement reads only operational
`inventory_transactions` rows for receiving/pick movements; these records
represent completed movement, so queued or staged work does not appear as
completed. It returns bounded daily facts for the current quarter and the UI
groups them by the existing selected date horizon. Zone capacity and used CBM
remain sourced from `locations.max_cbm_capacity` and the existing stock-volume
calculation for active Storage locations in managed Racks A–I; progress is `used / rack
capacity`. Rack totals sum the configured CBM from each location, and rack
details show average configured CBM per location and the number of configured
locations. Racks outside A–I and legacy/custom location groups are omitted from this
dashboard panel without changing their Location records. Display CBM to match
Location master data; this is the same physical volume as m³. The legacy
`9999.9999` capacity sentinel is excluded from capacity totals and identified
as unconfigured within Racks A–I.

Accessibility and layout retain compact content-driven cards, named icon
labels, text values alongside colored indicators, chart legend/tooltips,
screen-reader data, and responsive single-column fallback. No new parent
styles are applied to the protected row.

HIG topics reviewed: Buttons, Layout, Design Principles, Accessibility, and
Feedback. Applied as accessible web guidance for consistent action hierarchy,
adaptive grouping, clear status feedback, and direct next actions. WIMS brand,
approved permissions, and operational data contracts remain authoritative.
The dashboard uses the existing Inter family with its loaded 600 weight for
the compact page heading; the subtitle stays at the existing 16px regular role.

Approval: Product Owner User, explicit approval in conversation, 2026-12-21.
Technical/design sign-off: System after dashboard and HIG review, 2026-12-21.

For R17, Apple HIG Charts, Charting data, Layout, and Accessibility guidance
was reviewed on 2026-12-28. The implementation applies suitable web patterns
for clear series meaning, restrained chart density, readable data context,
adaptive layout, and accessible alternatives. Local `/ui-ux-pro-max`
accessibility, responsive layout, typography/token, and data-visualization
guidance was also reviewed. WIMS contracts and brand remain authoritative;
this does not claim Apple-platform conformance.

### Calendar heatmap activity source (2026-12-29)

Keep the existing Calendar component and interactions. Its monthly grid is
backed by completed `inventory_transactions` with `movement_type = 'pick'`,
joined to active Storage locations whose rack is A–I. Resolve each matching
location to its rack and aggregate pick transaction counts by rack and day.
This keeps all supported racks represented without selecting an arbitrary
location limit. The drawer continues to receive the matching actual pick
records for its existing activity details.

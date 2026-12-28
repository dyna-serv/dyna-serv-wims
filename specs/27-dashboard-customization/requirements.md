# Dashboard Customization — Requirements

The separately approved [daily productivity amendment](daily-productivity-amendment/requirements.md) extends the requirements below.

Status: Approved
Updated: 2026-12-10

## 1. Purpose and scope

This feature adds personal, persistent customization to the authenticated
office dashboard at `/`. It does not replace the operational landing-page
contract owned by `05-ui-shell-and-navigation`, the analytics/reporting
surface at `/reports` owned by `16-reporting-and-analytics`, or the scoped
Organization Portal at `/portal`.

The feature changes presentation only. It never changes inventory, workflow,
pricing, approval, audit, or document records.

Floor users retain the existing floor-priority presentation. The editor is
office-only in this release because dense drag/resize editing conflicts with
the floor and active scan-loop contracts.

## 2. Requirements

### R1 — View mode

1. The dashboard SHALL open in View Mode by default.
2. View Mode SHALL render the user's saved configuration, or the versioned
   default configuration when no saved configuration exists.
3. View Mode SHALL not expose layout mutation controls.
4. `/dashboard` SHALL continue resolving to the same dashboard and SHALL not
   have a separate configuration.

### R2 — Edit mode

1. A user with `dashboard.customize` SHALL be able to enter Edit Mode through
   `Edit Dashboard`.
2. Edit Mode SHALL support adding, removing, duplicating, moving, resizing,
   retitling, and configuring widgets.
3. Edit Mode SHALL provide `Add Widget`, `Save Changes`, `Cancel`, and
   `Reset to Default` actions.
4. All edits SHALL remain local until a confirmed save.
5. The system SHALL warn before leaving with unsaved changes.

### R3 — Widget library

1. Widgets SHALL be selected from a server-owned allowlist.
2. Every widget SHALL declare its required capability, supported formats,
   permitted settings, default layout, and authoritative data source.
3. The first release MAY ship only widgets whose sources pass the data audit
   in `27-dashboard-customization/design.md`.
4. The system SHALL reject unknown widget keys, unsupported settings, and
   client-supplied executable or query content.

Initial approved widget families are Stock Health Summary, Receiving Volume,
Outgoing Volume, Low Stock Items, Recent Receiving, Recent Outgoing, Location
Occupancy, Inventory Model Summary, Stock Movement Trend, Pick List Summary,
Recent Activity, Quick Access, and Announcement/Notes. Financial valuation and
classification widgets require a separately verified source and capability
contract before they can be enabled.

### R4 — Widget settings

Each widget SHALL expose only settings relevant to its definition. Supported
settings MAY include display title, visualization type, date range, location,
Organization, Inventory Model, record limit, and enumerated sort order.

The server SHALL validate identifiers, dates, limits, sort choices, and scope
before querying data. User-entered titles and notes SHALL be bounded plain
text; arbitrary HTML SHALL be rejected.

### R5 — Responsive layout

1. The layout SHALL use a responsive office grid on desktop and tablet.
2. Mobile rendering SHALL collapse to a readable single-column stack.
3. The system SHALL prevent overlap, negative coordinates, off-grid placement,
   and dimensions outside each widget's permitted range.
4. Every pointer-based move or resize operation SHALL have a keyboard-accessible
   alternative.

### R6 — Persistence

1. A saved configuration SHALL persist the user ID, title, description, widget
   keys, widget titles, positions, dimensions, settings, schema version, and
   last-updated timestamp.
2. A user's configuration SHALL persist across refresh, logout/login, and
   another authorized device or browser.
3. One user's configuration SHALL never change another user's dashboard.
4. Reset SHALL restore the canonical versioned default after confirmation and
   server confirmation.

### R7 — Authorization and RLS

1. The root dashboard SHALL remain readable without `dashboard.customize`.
2. The editor SHALL require the server-resolved `dashboard.customize`
   capability; the client SHALL not supply the role or capability decision.
3. Widget availability and data loading SHALL enforce the widget's existing
   module permissions and Organization/Inventory Model scope.
4. Financial data SHALL remain gated by `reporting.financial_read` and SHALL
   not be introduced into the operational root dashboard by customization.
5. Backend authorization and database Row Level Security SHALL prevent access
   to another user's configuration.

### R8 — Data integrity and performance

1. Widget data SHALL come from live approved query layers and existing business
   logic. Production widgets SHALL never use mock or placeholder values.
2. Aggregate inventory values SHALL continue using canonical read models,
   including `lot_inventory_totals` where applicable.
3. Compatible widget queries SHALL be batched and bounded; the browser SHALL
   not issue one independent request per widget.
4. A failed read SHALL remain unavailable and SHALL never be rendered as zero
   or as a successful empty result.

### R9 — State and terminology contract

Loading, empty, unavailable, validation, conflict, forbidden, offline, and
success states SHALL follow `error-message-writing-guide.md` and
`ui-ux-edge-case-state-matrix.md`. User-facing copy SHALL use Organization,
Inventory Model, item, and location terminology.

### R10 — Non-regression

The feature SHALL preserve existing root landing-page behavior, floor
presentation, active scan-loop navigation, `/reports`, role boundaries, and
all inventory/workflow calculations. Dashboard save/reset SHALL be online-only
and SHALL not enter the Tier 1 offline mutation queue.

### R11 — Recommended Control Center presentation (2026-12-19)

Historical default arrangement; superseded by approved R16 on 2026-12-21.
The widget behaviors below remain in force where R16 does not change the
recommended default grouping.

1. The recommended default SHALL present Current Work in the upper-left 7/12
   desktop area and Calendar in the upper-right 5/12 area.
2. Needs Attention SHALL appear below Calendar; the existing Inventory Overview
   chart SHALL appear below Current Work when enabled and authorized.
3. The recommended default SHALL retain every previously enabled widget and
   SHALL NOT overwrite a user's customized layout or saved view.
4. For the untouched recommended default, mobile reading order SHALL be
   Current Work, Calendar, Needs Attention, Inventory Overview, then remaining
   widgets. Tablet layouts SHALL reflow without overlap.
5. Current Work SHALL present the existing Approvals, Inspections, Receiving
   Discrepancies, and Pick Lists metrics in a compact 2×2 card grid where space
   permits. Missing data SHALL remain distinct from zero.
6. Calendar and Needs Attention SHALL remain separate customizable widgets and
   SHALL preserve their existing sources, actions, filters, and availability
   states.

## 3. Acceptance criteria

- A new user sees the approved default layout without a configuration row.
- An authorized office user can complete View Mode → Edit Mode → add/configure/
  move/resize/duplicate/remove → Save and see the result after reload.
- Cancel, reset confirmation, unsaved-leave warning, and optimistic conflict
  behavior are covered.
- Unauthorized users cannot edit or read another user's configuration.
- Revoked widget permissions do not expose that widget's data.
- Desktop, tablet, and mobile layouts are collision-free and accessible.
- Live, empty, unavailable, and error states are distinguishable.
- Existing lint, typecheck, unit, integration, E2E, accessibility, and build
  gates pass.

## Sign-off

- Technical Lead: User / System, 2026-12-10
- Product/Operations Lead: User / System, 2026-12-10

## Visualization amendment (2026-12-18)

The approved [UI unification amendment](../00-steering/ui-unification-amendment-2026-12-18.md)
adds these requirements without changing dashboard data, permissions, or
customization persistence:

### R11 — Operational dashboard hierarchy and chart integrity

Historical default grouping; superseded by approved R16 on 2026-12-21.
Chart integrity and data-source requirements remain in force.

1. The default office dashboard SHALL prioritize current work and exceptions,
   followed by movement, capacity, confirmed activity, and personal reminders.
2. The default configuration SHALL NOT repeat the same movement measure in
   multiple widgets when one clear visualization serves the need.
3. Dashboard charts SHALL include a purpose-oriented title, unit/context,
   accessible values, and a non-color-only series distinction.
4. Dashboard visualizations SHALL honor reduced-motion preferences and
   distinguish unavailable data from a successful empty result.
5. Dashboard metrics SHALL use approved live sources and SHALL NOT imply
   unsupported forecasts, OTIF/on-time delivery, or estimated liability.

Approval: Product Owner User and System, 2026-12-18, per linked amendment.

## Greeting, queue deduplication, and card typography amendment (2026-12-20)

Status: Approved. Product/Operations Lead and Technical Lead approval reported
by the user on 2026-12-20. This amendment does not change data, permissions,
workflow actions, or widget persistence.

### R12 — Dashboard greeting and date/time context

1. The office dashboard SHALL show a time-of-day greeting using the
   authenticated user's available display name, with a safe generic fallback
   when no display name is available.
2. The greeting subtitle SHALL show the current local date and time in the
   warehouse business timezone (Asia/Manila), including the timezone label.
3. The displayed time SHALL update while the dashboard remains open and SHALL
   respect the user's configured date/time presentation where supported.

### R13 — Non-duplicated work and attention content

The alert data contract remains valid for the widget library. R16 removes the
separate Needs Attention card from the recommended default.

1. Current Work SHALL remain the source for approvals, inspections, receiving
   discrepancies, and pick lists.
2. Needs Attention SHALL show actionable low-stock and overdue-approval alerts
   only. It SHALL NOT repeat receiving discrepancies already present in Current
   Work.
3. Removing this repeated presentation SHALL NOT remove or change the
   discrepancy data source, route, count, permission, or direct links in
   Current Work.

### R14 — Office card heading scale

1. Dashboard card section headings SHALL use 20px type where the existing role
   is 24px; second-level/card headings SHALL use 16px where the existing role
   is 20px.
2. This scale applies to dashboard card headings and does not change page
   titles, KPI values, body text, labels, or floor-screen typography.
3. Dashboard cards SHALL use content-driven height and a consistent compact
   gutter. Grid rows SHALL NOT stretch short cards to match unrelated tall
   cards; widgets SHALL NOT use independent scroll containers in view mode.

### R15 — Dashboard setup is editor-only (2026-12-21)

1. Layout switching, layout creation/management, and saved-view controls SHALL
   appear together in one dashboard setup panel after the user enters Edit
   Dashboard mode.
2. The dashboard view mode SHALL not show layout selectors, saved-view
   controls, or a separate warehouse-search card.
3. The dashboard header SHALL keep refresh and report export in its secondary
   actions menu. Dashboard customization SHALL remain available to authorized
   users through Edit Dashboard.
4. This presentation change SHALL preserve saved workspace behavior,
   authorization, date-range behavior, and the underlying Current Work and
   alert data contracts. The separate Needs Attention default card is
   superseded by R16.

Approval: Product Owner User, explicit implementation request in conversation,
2026-12-21. Technical/design sign-off: System after dashboard and HIG review,
2026-12-21.

### R16 — Focused operational overview and truthful availability feedback

1. The recommended default SHALL focus on four complementary signals:
   actionable work in Current Work; movement by day in Calendar; stock and
   capacity in Inventory Health & Operations and Warehouse Occupancy; and
   active or recent operational records in Recent Activity.
2. The recommended default SHALL omit separate summary/chart widgets that
   repeat the same current work, receiving/outgoing totals, or movement period
   already represented by those signals. The widget library and user-authored
   layouts SHALL remain available.
3. A single `Some dashboard data is unavailable. Choose Refresh from Actions
   to try again.` status SHALL appear only when a data source used by the
   active overview is actually unavailable. It SHALL not be presented as a
   persistent or prominent action button. The Refresh action SHALL remain in
   the secondary Actions menu.
4. The default layout SHALL keep Current Work and Calendar adjacent as a
   balanced pair, then show stock/capacity and recent activity in a compact,
   content-fitting sequence. Data growth SHALL not clip card content or cause
   overlapping cards.
5. Existing user-authored dashboard configurations SHALL not be overwritten by
   this default change. The new grouping applies to new defaults and explicit
   reset-to-default operations.
6. Current Work SHALL be the only default location for active receiving and
   pick-list queue totals. Inventory Health & Operations SHALL not repeat
   those totals.

Approval: Product Owner User, explicit approval in conversation, 2026-12-21.
Technical/design sign-off: System after dashboard and HIG review, 2026-12-21.

### R17 — Lower overview visualization refresh (2026-12-28)

The existing greeting, date/time, Warehouse Overview heading and Chart Date
Range controls, Actions menu, Current Work and Calendar row, all queue cards,
calendar interactions, and parent layout/styles are protected. They SHALL
remain visually and behaviorally unchanged. All additions and replacements
begin after the existing Current Work and Calendar row.

The recommended office overview SHALL show four compact data-backed summary
cards after that row: available cartons from the canonical pickable-stock
summary; active Pallet IDs with remaining cartons from active pallets and
their canonical pallet contents; incomplete WRRs in the existing receiving
queue source; and Pick Lists in the approved `for_dispatch` state awaiting
physical dispatch. Each value SHALL preserve unavailable versus zero state.

Below the summary, the overview SHALL show equally sized Inventory Movement
and Warehouse Occupancy panels. Movement SHALL compare completed receiving
and dispatch transactions from the operational inventory ledger. It SHALL
bucket the selected existing range as daily for Today/7D, weekly for 30D MTD,
and monthly for 90D QTD. It SHALL include a legend, usable tooltips, labeled
units, and an accessible text/table alternative. It SHALL not count staged
work as a completed movement.

Occupancy SHALL retain the existing live `locations.max_cbm_capacity` and
canonical stock-volume source, show used and total capacity in CBM, and provide
Rack A–I progress against each rack's own summed location capacity with
expandable rack details. Locations outside the managed A–I racks or in
legacy/custom location groups SHALL not appear in this dashboard panel. Each rack SHALL also show its average configured
location capacity and configured location count. CBM and m³ represent the same
volume unit; use CBM in this dashboard so the display matches Location master
data. Within Racks A–I, the legacy `9999.9999` value SHALL be treated as
unconfigured capacity, not a physical CBM limit; its location and occupied
volume remain visible.
Neither chart nor KPI may use sample or guessed values.

The new content SHALL be added after the protected row without changing that
row's position, spacing, dimensions, styling, responsive behavior, data
loading, actions, or navigation. The untouched recommended layout may replace
its lower duplicate movement, occupancy, and stock-health presentations with
the new summary and panels; the widget registry and user-authored saved
layouts remain intact. This amendment supersedes R16's lower-card composition
and its rule that receiving and pick-list totals appear only in Current Work;
the protected Current Work data and presentation remain unchanged.

### Approval

- [x] Product/Operations Lead — User, explicit implementation request,
  2026-12-28.
- [x] Technical Lead — System, after source/authorization review,
  2026-12-28.

### R18 — Calendar heatmap location activity (2026-12-29)

The existing Calendar heatmap layout, navigation, date selection, and audit
drawer presentation SHALL remain unchanged. Its Picks Velocity data SHALL
include completed `pick` ledger transactions for active Storage locations in
managed Racks A–I, grouped by rack and calendar day. It SHALL not choose an arbitrary
subset of locations or count receiving, transfer, adjustment, or other
non-pick movements as picks. The grid SHALL show one row per represented rack
and use only actual ledger data; a zero means no matching completed picks in
that rack for that day. Racks outside A–I and other location groups SHALL not
be displayed.

Approval: Product Owner User, explicit implementation request,
2026-12-29. Technical/design sign-off: System after source review,
2026-12-29.

## Acceptance criteria for pending amendment

- The greeting uses authenticated display-name data or the defined fallback,
  and date/time is in Asia/Manila with a visible timezone label.
- Needs Attention contains no receiving-discrepancy block, while Current Work
  keeps its discrepancy queue and links.
- Dashboard card headings use the specified 20px/16px hierarchy without
  reducing KPI values or body copy.
- Cards fit their content, use consistent gutters, and leave no large empty
  row areas or per-card scrolling at supported desktop and tablet widths.
- Mobile stacking, keyboard access, reduced motion, and existing role/data
  boundaries remain intact.

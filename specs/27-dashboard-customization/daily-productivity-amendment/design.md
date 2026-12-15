# Daily warehouse productivity — design

Status: Approved

## 1. Dependencies and ownership

Spec 27 owns the office registry, configuration, editor and layout validation.
Spec 30 owns account density preferences. Specs 01 and 02 own canonical tables,
authorization and RLS. Spec 03 owns offline restrictions. Spec 05 owns floor
presentation. Spec 16 owns read-only analytics. Specs 07, 09, 11 and 26 own receiving,
approvals, inspections and stock-count workflow states respectively. Confirm
their approved contracts before extending any query. No new capability is assumed.

## 2. Data and access

Add a nullable `workspace jsonb` column to `dashboard_configurations` through the
approved cross-track migration process. Preserve `user_id` owner-only RLS and
the existing `widgets` and `schema_version` fields for v1 compatibility. A null
workspace loads the existing widgets as the first personal layout. Workspace v1
contains a version, active layout ID, bounded layouts (ID, name, validated widgets,
ordered pinned instance IDs), and named views (ID, name, validated filter fields).
Validate all IDs, names, dimensions, references, filters and limits server-side.
Store at most six layouts, 20 views and 24 widgets per layout. A save atomically
updates workspace and the active layout's v1 `widgets` mirror with an
`updated_at` revision check. Reject stale writes without losing the local draft.
No grants or query text may be stored. Schema migration requires a named
cross-track request and independent database/RLS verification before deployment.

Use the owning queries and their current access checks for `approval_requests`
(`status`, `approval_type`, `party_id`, `expiry_at`), `inspection_cases`
(`status`, `party_id`, `flow_type`), `receiving_discrepancies` (`wrr_id`,
`status`) joined to `wrr_documents`, and `pick_lists` (`status`,
`customer_party_id`, `flow_type`) with `pick_list_items` where location scope is
needed. Check the authorized workflow's reviewer/assignee rules, not merely the
presence of a role. Scope rows before counting or limiting. Use
`lot_inventory_totals` for canonical stock quantities, `lots` for approved age
dates and `locations` for occupancy. Use `cycle_count_sessions` and
`cycle_count_lines` for approved count progress, respecting Spec 26 permissions.
Do not aggregate raw location balances for warehouse stock totals.

The server resolves allowed sources and filters each request. Return bounded
links generated from known route patterns, with only fields needed for display.
Batch compatible reads; distinguish forbidden, unavailable, empty and loaded
states. Do not return financial columns to the root dashboard.

## 3. Interaction and persistence

Use existing BoardUI controls, the widget registry, Recharts and the office grid.
Keep source-specific controls relevant and keyboard accessible. Preserve focus,
visible labels, reduced motion, minimum touch targets and single-column narrow
layouts. Pinned widgets must still pass layout collision validation. Save and
reset require server confirmation and current permissions. Reauthorize stored
filters before loading. Resolve compact density through Spec 30.

Template layouts are copied on first use. Keep pins in the normal validated
grid and render a pinned summary ahead of the desktop grid without duplicating
data loaders. On narrow screens render pinned cards first, then the remaining
cards in saved order. Views apply only fields supported by the target widget;
reject an inaccessible selection rather than broadening its scope. Use
Asia/Manila calendar boundaries and Monday-start weeks for comparisons. Compare
equal elapsed durations, cap at the previous period's end, and show the exact
boundaries and incomplete-period state. Shift Summary defaults to the current
business day and permits explicit ranges. Aging follows `master_inventory_tracking`
as specified in Spec 16 §5.2a. Use existing approval expiry or approved deadlines
for overdue alerts; do not infer deadlines for other workflows.

## 4. Offline behavior

Reading cached presentation, where already supported, follows Spec 03. Live
queue, alert and comparison reads show unavailable when offline. Layout, view,
pin and preference writes are Tier 2 online-only. Links navigate to their owning
workflow, which independently applies its existing offline rules. No dashboard
action queues approval, pricing, inventory or allocation mutations.

## 5. Verification

Test role revocation, cross-account isolation, stale writes, scope restrictions,
bounded queries, unavailable sources, time boundaries and zero baselines.
Verify real-Postgres RLS if storage changes, keyboard and screen-reader behavior,
responsive layouts, floor/portal regressions and offline restrictions. Use the
shared message guide for all states.

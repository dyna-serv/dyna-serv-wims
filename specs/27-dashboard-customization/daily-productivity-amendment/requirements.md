# Daily warehouse productivity — proposed amendment

Status: Approved

## 1. Scope and approval

Extend the office dashboard owned by Spec 27. Spec 30 R2 and R3 already cover
office density and reuse of permitted widget layouts and filters. The existing
Spec 27 contract covers Quick Access, location occupancy, widget sizing and
per-widget filters. Verify these existing capabilities before adding anything.
The Product Owner confirmed collective approval of this amendment on
2026-12-15. The approved base specification remains in force.

## 2. Proposed requirements

- R1. When an office user opens My Work Queue, the system shall show only pending
  approvals, open inspections, open receiving discrepancies and active pick lists
  that the user can access. Each entry shall link to its authorized workflow.
  A failed source shall be distinguished from an empty source.
- R2. When a user saves a named view, the system shall retain only supported
  Organization, Inventory Model, location and date filters for the selected
  widget or view. On reuse, the system shall validate current access and explain
  any unavailable filter. Filters shall never broaden authorization.
- R3. When a user selects a personal layout, the system shall restore its
  validated widgets and settings across authorized devices. Provide Daily
  Operations, Inventory and Review as editable starting layouts. Switching shall
  preserve unsaved edits only after an explicit save, discard or cancel choice.
- R4. When a user opens Quick Actions, the system shall show links to existing
  authorized workflows. A link shall never execute a workflow or bypass its
  permissions, confirmation, or offline restrictions.
- R5. When a user selects a shift period, the system shall show confirmed
  receiving and outgoing counts and unresolved work for that period. Each metric
  shall identify its unit and time basis. Unresolved work shall use current
  workflow state and identify its as-of time.
- R6. When actionable alerts exist, the system shall link low stock, receiving
  discrepancies and overdue work to the relevant authorized workflow. Overdue
  shall require an approved deadline or explicit policy; records without one
  shall not be labelled overdue.
- R7. When a user pins a widget, the system shall keep it prominent in the
  personal office layout and provide keyboard controls to unpin and reorder it.
  Hidden or unauthorized widgets shall never appear because they were pinned.
- R8. When a user selects compact spacing, the office dashboard shall respect
  Spec 30 density preferences while retaining readable text and accessible
  targets. Floor screens shall retain their existing presentation.
- R9. When a user selects a comparison, the system shall compare today with
  yesterday or this week with last week using the warehouse business timezone.
  Show period boundaries and distinguish incomplete periods and missing data.
- R10. When a user selects warehouse widgets, the system shall show authorized
  location occupancy, inventory aging, open inspections and stock-count progress
  using the owning feature's definitions and canonical data. State units and
  denominators. Do not infer an aging date or stock-count completion.

## 3. Acceptance

1. Changing roles removes inaccessible rows, widgets, links and filters on the
   next read, including after a saved layout is restored.
2. A failed source remains unavailable, and no matching records produce an
   explicitly scoped empty state. No fabricated zeros or sample data appear.
3. Two accounts cannot read or overwrite each other's layouts or views. Stale
   saves preserve the local draft and require review.
4. Keyboard and pointer users can switch layouts, pin and resize. Narrow screens
   stack cards without horizontal overflow. Floor and portal behavior is unchanged.
5. Period boundaries cover midnight and week rollover. Zero comparison baselines
   do not produce infinite percentages. Financial data is excluded from root.

## 4. Out of scope

New workflow mutations, new approval policy, automated escalations, financial
widgets on the operational dashboard, changes to inventory balances, new floor
editors and arbitrary user-authored queries are excluded.

## 5. Behavior decisions

- Named views are reusable filter presets applied to compatible widgets only.
  Retain existing per-widget settings. Limit each account to 20 views and six
  layouts. Start with copies of the three named templates on first use.
- Shift Summary uses a user-selected period, with the current business day as
  default. Use Asia/Manila business dates and Monday-start weeks. Compare the
  same elapsed time in the preceding day or week, capped at that period's end.
  Display both boundaries. No new shift schedule is implied.
- Inventory age follows Spec 16 §5.2a and Spec 01's earliest confirmed receiving
  timestamp for the lot number. Show unknown when no confirmed receipt exists.
  Use existing workflow deadlines for overdue alerts only.
- Pinned widgets appear first in the responsive stack on narrow screens. On
  desktop, keep their saved geometry and identify pinned widgets in a leading
  pinned section. Pin order is editable and never overrides authorization.

# Dashboard and BoardUI implementation plan

**Created:** 2026-12-14  
**Scope:** Complete the BoardUI visual adoption slices and finish the dashboard experience requested by the Product Owner. This plan consolidates the existing `boardui-slice-plan.md`, the BoardUI mapping, the approved adoption amendment, and spec 27. It is a planning document; implementation still follows the repository's feature-spec approval gate.

## Current baseline

- BoardUI foundation slices 1–4, 6 and 7 are recorded as merged: Tailwind v4, shell, dropdown/select, tables/pagination, headings, and buttons/inputs.
- Slices 9 (office toast/tooltip), 10 (office breadcrumbs), and 11 (feedback/loading/error states) are recorded as in progress. Audit the current branch and commit history before assigning remaining work inside each.
- Slices 5 (settings), 8 (retire replaced components), and 12–15 (form controls, surfaces, pickers/search, auth/profile) remain on the outstanding list.
- Dashboard grid behavior is now committed and pushed as `75c5f4cf`: `react-grid-layout` 2.4.0 is loaded only in office Edit Mode, Recharts remains the chart library, and role/capability filtering remains server-authoritative. The root landing page no longer runs the unused full stock-view query.
- The dashboard's **BoardUI visual treatment** (stat cards and chart presentation) is a separate remaining slice. The 2026-12-11 BoardUI decision reverses U2 for dashboard/tables/navigation, while chart rendering remains Recharts unless a BoardUI chart is verified. The old slice plan's statement that U2 still blocks dashboard cards is stale and must be reconciled.

## Hard rules and dependencies

1. No application code until the affected `specs/NN-*/tasks.md` has `Status: Approved` with both required sign-offs. This plan may be refined while specs are prepared.
2. Preserve server-side role/capability checks, RLS, route audience, and data scope. A client-side widget catalog is only a presentation filter and is never an authorization boundary. Warehouse floor users must not receive finance widgets or finance data.
3. BoardUI changes are visual only unless an approved feature spec explicitly authorizes behavior changes. Keep Recharts and existing chart data semantics. Keep the current 12-column saved desktop dashboard layout, validated widget registry, keyboard move/resize alternatives, and responsive mobile stack.
4. Apply `ui-ux-design-plan.md`: mobile-first/floor-priority, minimum floor text and touch targets, no glass effects on floor surfaces, reduced-motion behavior, and useful accessible loading/error/empty/offline states. All user-facing messages follow `error-message-writing-guide.md`.
5. Free-tier components only until the exact component license text is recorded. Do not run `npx boardui init`. Confirm the official documentation/source URL and record source/version/dependencies before copying registry code.
6. Keep print templates, scan loops, workflow state machines, offline queue logic, and permission/calculation logic custom and unchanged by visual slices.

## Delivery sequence

| Order | Slice | Work and acceptance criteria | Depends on |
|---|---|---|---|
| 0 | Reconcile BoardUI source and plan | Verify official docs/repository and license text; inventory actual copied components and versions; reconcile `boardui-component-mapping.md` status, stale U2/dashboard statements, slice status, and Gantt references. Keep Pro usage out until license is verified. | None; documentation only |
| 1 | Dashboard visual kit | Restyle the dashboard KPI/stat cards and Recharts chart containers/legends/filters to the approved free BoardUI visual language. Use the existing design tokens; keep analytics definitions, filter behavior, data access, and role gates unchanged. Include loading, empty, error, and unavailable states. Acceptance: finance widgets/data are absent for unauthorized roles at server and rendered levels; warehouse/floor surfaces remain finance-free; cards remain legible and usable at 375, 430, 768, and 1280 px; charts respect reduced motion and accessible labels. | Order 0; spec 27 tasks approval |
| 2 | Slice 9: office toast and tooltip | Finish the shared office toast region and tooltip coverage. Confirm success toasts only follow confirmed outcomes; errors and floor workflow results remain inline. Pin the absence of toast/tooltip-only critical feedback on floor screens in tests. | Existing in-progress work audit; approved owning tasks |
| 3 | Slice 10: breadcrumbs | Finish the shared office breadcrumb and migrate meaningful office route trails. Preserve route labels, navigation semantics, and mobile layout. Floor routes have no breadcrumb UI. | Slice 9 audit; approved owning tasks |
| 4 | Slice 11: UI states | Complete loading/skeleton, empty, error, unavailable, offline, and status presentation, auditing floor surfaces first. Replace spinners where the design plan calls for skeletons. Each state has guide-compliant copy and an actionable next step where appropriate. | Slices 9–10 audit; error-message guide |
| 5 | Slice 12: form controls | Adopt BoardUI/React Aria Checkbox, Radio, Switch, Textarea, Number Field, and Time Field where mapped. Preserve field validation and floor sizing. Acceptance: keyboard/screen-reader operation, 44/56px control sizing by surface, floor text >=16px, and form error associations. | Registry/license verification; approved owning tasks |
| 6 | Slice 13: surfaces | Migrate mapped Card, Badge/StatusBadge, Modal, Tabs, and Segmented Control surfaces. Keep status meaning and workflow state unchanged; use React Aria dialogs per C3. | Slice 12 where shared field/modal controls are needed; approved tasks |
| 7 | Slice 14: pickers and search | Migrate mapped date fields, filter selects, search fields, and long-list comboboxes. Preserve URL filter state, query behavior, date semantics, and touch/keyboard use. | Slice 12; approved tasks |
| 8 | Slice 15: auth and profile | Apply the free Auth Card and Avatar treatments to login, invite acceptance, and profile surfaces without changing authentication/session behavior. | Slices 12–13; approved tasks |
| 9 | Slice 5: settings | Apply the shared approved controls/surfaces to settings after slices 12–13. Keep current settings access gates and save semantics. | Slices 12–13; settings task approval |
| 10 | Floor typography and token cleanup | Resolve the undeclared `--text-label-xs` usage, floor text below 16px, headline token mismatches, menu z-index mismatch, and other confirmed token deviations. Update stale spec 05 Tailwind config wording through its spec approval process. | Audit from order 0; owning spec approvals |
| 11 | Slice 8: retire replaced components | Search every import/caller, migrate remaining consumers, fold duplicate pagination components together, then remove obsolete `components/ui` implementations. No removal until usage search is clean and tests prove parity. | All adoption slices above |
| 12 | Cross-surface verification and closeout | Browser-check seeded floor and office roles at 375px and 1280px (plus the dashboard widths in slice 1); run role/capability checks including no finance for floor role; run accessibility review and design-system-auditor for each slice; update Gantt, mapping, slice statuses, and revision log. | All implementation slices |

## Per-slice delivery protocol

For each implementation slice: update the owning requirements/design/tasks and obtain both approvals; review the mapped BoardUI source, license, dependencies, and floor rules; add focused regression tests; implement only that slice; run typecheck, lint, relevant tests, full non-integration Vitest suite, and production build as required by the owning spec; review at seeded roles and target widths; obtain design-system-auditor review; then commit the slice separately. Do not bundle unrelated working-tree edits.

## Release gates

- **Authorization:** server-side widget catalog, queries, saved configuration validation, and RLS all agree on the user's roles/capabilities. Include explicit floor-role checks for finance exclusions.
- **Performance:** dashboard page does not fetch unbounded data for hidden/unrendered widgets; measure first useful content and widget completion in browser/network traces. For future slow widgets, load independently behind server-authorized Suspense boundaries and avoid blocking the whole dashboard on an unrelated query.
- **Interaction:** desktop drag/resize bounds and persistence work; keyboard alternatives work; touch drag does not break taps or scrolling; view mode remains static and mobile stacks correctly.
- **Quality:** floor/office browser review, reduced motion, accessible names/keyboard/focus, message-guide states, focused tests, full suite, typecheck, lint, and build are green. Record any environment-blocked checks plainly rather than marking them complete.
- **Source/licensing:** no Pro component or template until license terms are documented and approved for use.

## Known decisions and open work

- `react-grid-layout` 2.4.0 is approved and already integrated for dashboard layout behavior. It does not itself make the dashboard look like BoardUI; the KPI/chart visual slice above remains.
- Recharts remains the chart renderer. BoardUI chart blocks are candidates only after their source, license, React compatibility, accessibility, and role-safe data boundary are verified.
- The prior plan and mapping contain stale status and U2 statements. Order 0 must correct the documentation before those documents are used to assign implementation work.
- Browser checks need credentials and seeded role accounts; coordinate availability before calling those gates passed.

# UI Shell & Navigation — Implementation Plan

Status: Approved
Updated: 2026-08-14 (Aligned with Unified UI/UX & Visual Design System)

## Implementation gate

This document is an implementation plan only. No application code, route structure, shared UI component, authentication integration, or navigation configuration may be written until:

- `requirements.md` defines the approved shell, navigation, responsive, accessibility, and failure-state requirements.
- `design.md` cites foundational dependencies and records the route/layout architecture, session boundary, navigation model, visual design tokens, and data contracts.
- `02-rbac-roles` has an approved capability interface for visibility and authorization decisions.
- `04-services-and-infrastructure` has approved Auth/session and environment boundaries consumed by the shell.
- The tasks below are reconciled against the approved requirements and design.
- Both sign-offs at the end of this file are completed and `Status` is changed to `Approved`.

Writing or revising this plan and its requirements/design documents is fine before approval. Creating `/app`, `/components`, or other implementation files is not permitted until sign-offs are complete.

## Scope

The shell is the shared application frame around feature screens: authenticated route protection, responsive layout, brand design system treatment, global navigation, page header, session/account controls, the complete global state catalog, and contracts downstream feature specs use to mount their screens.

It enforces approved user-facing UI labels across all screens: **Organization** (replaces Party), **Inventory Model** (replaces Flow Type), **Organization Portal** (replaces Party Portal), **Inspection** (replaces Daily Inspection), and **Delivery Receipt / Acknowledgement Receipt** (replaces Acknowledgement Receipt). Technical backend identifiers (`parties`, `flow_type`) remain unchanged until database schema amendments occur.

## Dependencies and constraints

- `specs/00-steering/design.md` and `specs/00-steering/ui-ux-design-plan.md` are the visual and interaction sources of truth and are Approved. Do not define duplicate colors, typography, spacing, motion, or breakpoint tokens.
- Depends on `01-core-data-model` only for identity/display references explicitly required by the approved design; do not duplicate schema definitions.
- Depends on `02-rbac-roles` capability-checking interface and effective session context.
- Depends on `03-offline-mode-and-client-storage` for read-only online/offline indicator contract.
- Depends on `04-services-and-infrastructure` for Supabase Auth SSR/session handling, environment configuration, error monitoring, security headers, and runtime boundaries.
- Downstream specs `06`–`22` consume shell contracts rather than reimplementing them.

## Open decisions required before approval

| ID | Decision | Recommended default | Selected |
| --- | --- | --- | --- |
| 0A | Route organization | App Router route groups by authenticated area/role, with shared authenticated layout. | **Confirmed: App Router route groups (`(authenticated)`).** Session resolution handled once at layout level. |
| 0B | Unauthenticated entry | Single sign-in/recovery boundary supplied by `04-services-and-infrastructure`. | **Confirmed: Single sign-in boundary from `04`.** Deep links validated and preserved across auth redirect. |
| 0C | Navigation source | Typed central navigation registry containing route, label, icon, surface (`floor`/`office`/`party`), order, and required capability. | **Confirmed: Typed central registry.** Single source of truth using approved terminology (Organization, Inventory Model, Organization Portal, Inspection). |
| 0D | Unauthorized route behavior | Server-side authorization remains authoritative; hide unauthorized nav entries. | **Confirmed: Server-authoritative with hidden-not-disabled nav.** Unauthorized links omitted from presentation entirely. |
| 0E | Floor navigation | Hide navigation during active scan flows; use bottom tab bar between steps. | **Confirmed: Hidden nav during active scan loops, bottom tabs between steps.** Full-width 64px Vibrant Blue CTA in thumb zone. |
| 0F | Session presentation | Display server-resolved current account, email, and Organization scope. | **Confirmed: Server-resolved display only.** No client-supplied identity claims trusted. |
| 0G | Offline indicator | Display connectivity state read-only through `03` contract; hide when contract absent. | **Confirmed: Consume `03` contract read-only.** |
| 0H | Error reporting | Display safe 3-component user-facing error states (What, Why, Next Action) and send Sentry correlation ID. | **Confirmed: Mandatory 3-component error feedback.** |

## Implementation tasks

### 1. Finalize the shell contract

Testing: Documentation review; no implementation tests.

- [x] Convert shell scope into requirements with acceptance criteria for protected entry, navigation, responsive behavior, session controls, loading/error/not-found states, accessibility, and deep links.
- [x] Inventory all initial routes from the feature map and mark each as floor, office, shared, or party (Organization Portal).
- [x] Enforce approved user-facing UI labels across all contract definitions: Organization, Inventory Model, Organization Portal, Inspection, Delivery Receipt / Acknowledgement Receipt.
- [x] Define route-group/layout tree in `design.md`, specifying layout session boundaries and feature route mounting points.
- [x] Define typed contracts for navigation entries, page headers, breadcrumbs/back behavior, global feedback, account controls, and connectivity status.
- [x] Define capability interface consumed by the shell without embedding role names or duplicating the RBAC matrix.
- [x] Record unresolved choices and update `specs/00-steering/revision-log.md`.

### 2. Establish the visual and responsive foundation

Testing: Unit tests for token/config contracts; Playwright visual assertions at 375px, 430px, 768px, 1280px; manual design-system review.

- [ ] Map approved design-system tokens into `tailwind.config.ts`: Primary (`#0A2FAE`), Primary Hover (`#1E3A8A`), Secondary (`#7C3AED`), Neutral (`#94A3B8`), Background (`#F3F6FE`), Surface (`#FFFFFF`), Text Primary (`#33414F`), Text Secondary (`#64748B`), Border (`#E2E8F0`), Success (`#10B981`), Warning (`#F59E0B`), Error (`#EF4444`).
- [x] Load Inter (400, 700) and JetBrains Mono (600) via `@fontsource`, as imported in `app/layout.tsx`. Decision D1, 2026-12-10.
- [ ] Define solid Level 0 Cream White (`#F3F6FE`) base background and Level 1 Solid White (`#FFFFFF`) surface utilities with subtle shadow `0 1px 2px rgba(15, 23, 42, 0.08)`. Strictly eliminate backdrop blur and glassmorphism across all components.
- [ ] Define shape and corner radius tokens: `radius-sm` (4px), `radius-default` (8px), `radius-md` (12px), `radius-lg` (16px), and `radius-full` (9999px). Primary buttons use standard rounded corners (diagonal cuts strictly prohibited).
- [ ] Define mobile-first responsive rules: floor defaults at 375–430px portrait base breakpoint, `md`/`lg` enhancements for desktop/office layouts.
- [ ] Define touch-target minimums: 64px height full-width floor primary CTA (positioned in bottom-third thumb zone), 56×56px floor default controls, 44×44px office controls.
- [x] Ensure no text below 16px (`body-md` minimum) is rendered on floor screens.
- [ ] Verify 2px visible Vibrant Blue (`#0A2FAE`) focus ring on all interactive elements, keyboard/scanner-as-keyboard navigation, screen-reader landmarks, and AAA contrast for time-critical floor content.

### 3. Implement authenticated route and layout boundaries

Testing: Unit tests for route classification and redirect helpers; E2E tests for authenticated/unauthenticated/deactivated-session paths.

- [ ] Implement server-side session resolution boundary using `04-services-and-infrastructure` Supabase SSR contract.
- [ ] Protect authenticated route groups before rendering protected content; reject client-only guards as authorization.
- [ ] Define safe behavior for expired sessions, revoked access, inactive accounts, and users with zero active capabilities.
- [ ] Preserve and validate safe post-login return paths for deep links; reject external/open-redirect targets.
- [ ] Ensure middleware is limited to approved lightweight concerns and does not perform TCP/Drizzle database queries.
- [ ] Attach Sentry diagnostic context with correlation ID to shell errors without logging credentials, tokens, or record contents.

### 4. Implement the navigation system

Testing: Unit tests for registry filtering, ordering, active-route matching, and capability handling; E2E tests for navigation and deep links.

- [ ] Implement typed central navigation registry using approved terminology (Organization, Inventory Model, Organization Portal, Inspection).
- [ ] Implement desktop sidebar using White or Cream White background, Deep Navy (`#33414F`) active text, Slate (`#64748B`) inactive text, Vibrant Blue (`#0A2FAE`) active indicator line, Inter Bold 14px labels, and real letter-mark logo asset (no diagonal cut). (Logo piece done 2026-08-16 — `public/logo.svg` wired into both `ShellChrome.tsx` mobile header and `ShellNavigation.tsx` sidebar, confirmed no diagonal-cut motif. Known follow-up, not blocking: the file is a 1.8MB base64-raster-in-SVG, not true vector — a real vector export is pending from the user. Box stays unchecked: "active indicator line" was flagged earlier this session as a full pill background rather than a distinct line, still unverified/unresolved.)
- [ ] Implement Organization Portal (`"party"`) surface navigation with dedicated Organization Portal entries and explicit "your organization" framing.
- [x] Implement mobile/floor navigation: bottom tab bar between steps, completely hidden navigation during active scan loops.
- [ ] Resolve visible entries from server-provided capability context; hide unauthorized entries rather than greying them out.
- [ ] Implement active-route matching for nested routes, query strings, trailing slashes, and dynamic segments.

### 5. Implement shared shell controls and feedback states

Testing: Unit tests for state/formatting helpers; E2E tests for keyboard and touch interactions; manual accessibility review.

- [ ] Implement page header contract for title, context, optional breadcrumb/back action, and optional feature-owned primary action.
- [x] Implement account controls with safe display (displayName, email, Organization scope) and Sign Out action.
- [ ] Implement shell loading skeletons preserving layout geometry without delaying scanner input.
- [x] Implement mandatory 3-component error feedback structure (**What happened**, **Why it failed**, **Next Action / Solution**) for all shell error, not-found, forbidden, and timeout boundaries.
- [ ] Implement distinct forbidden, timeout, retrying, session-checking, sign-out transition, storage attention, and online-required states.
- [x] Implement read-only connectivity indicator (`online`, `offline`, `checking`) and synchronization status (`idle`, `syncing`, `attention`) via `03` contract. (Connectivity half implemented now — `lib/shell/use-connectivity.ts` + desktop/mobile indicators. Synchronization half deliberately deferred: `lib/offline/index.ts` is still a placeholder with no real Tier 1 queue, and R8.2 forbids claiming sync state without authoritative evidence — will complete once `03-offline-mode-and-client-storage`'s queue exists.)
- [ ] Ensure all controls satisfy 64px floor primary CTA, 56px floor default, and 44px office touch-target requirements.

### 6. Publish downstream integration guidance

Testing: Type-check/build contract; E2E smoke coverage for representative floor and office routes.

- [x] Document how feature specs register routes, select surfaces (`floor`, `office`, `shared`, `party`), supply metadata, and declare required capabilities.
- [x] Document floor navigation suppression during active scan flows.
- [x] Document boundary between shell-owned states and feature-owned states.
- [ ] Add representative integration examples for one floor route (`/receiving`) and one office route (`/inventory`).
- [ ] Publish and exercise **Shared Table-Action and Filter/Search Contract**: capability/row-state action omission, Organization and Inventory Model filters, cross-entity search, and flow-based item code display (`supplier_item_code` for VMI, `dsgc_item_number` for Trading/Supplies).

### 7. Implement the general operational landing page (`/`)

Testing: Unit and E2E tests for `/` rendering under floor, office, and Organization Portal sessions.

- [x] Register `/` as default post-login destination, capability `none`, surface `shared`. (Confirmed already satisfied: `lib/shell/registry.ts`'s `root` entry.)
- [x] Implement floor summary presentation: greeting, "TODAY" task-count summary card (Receiving, Picking, Inspection counts), Quick Actions list, one full-width open-work-queue CTA. (Implemented as a richer 4-card Shift Overview — Open WRRs/Active Picks/Pending Transfers/Open Inspections — superseding the simpler 3-count shape; confirmed decision, see revision-log.)
- [x] Implement office & Organization Portal presentation: per-queue summary cards (Receiving, Picking, Inspection, open/today counts), Recent Activity feed, Approval monitoring badge with Pending Approval count, Weekly transaction line graph (outgoing qty, sales, CBM), and Monthly outgoing KPI summary. (Weekly graph ships with quantity + CBM series only — "sales" deliberately deferred until `12`/`13` billing/pricing backend exists; confirmed decision.)
- [x] Implement office-surface-only `<ActivityHeatmap>` widget imported from `16-reporting-and-analytics`, gated by `reporting.read` at widget level; omit entirely for floor sessions and sessions lacking `reporting.read`. (Confirmed already satisfied: `HomeDashboardHeatmapSection`, gated by `hasReportingAccess`.)
- [x] Verify `/` never displays financial/margin KPI cards (reserved for `/reports`). (Fixed this session: Low Stock Items card was gated on the wrong capability, `reporting.financial_read` instead of `reporting.read` — corrected and design-system-auditor verified PASS.)

### Landing page load-time optimization — 2026-12-26

Status: Approved. Product Owner approval: User, explicit request to address
slow website loading, 2026-12-26. Technical/design sign-off: System; changes
preserve route authorization and dashboard behavior.

- [x] Share one page authorization resolver across the authenticated layout
  and child page for the current React server request only.
- [x] Split dashboard chart code and defer offscreen chart widgets until they
  approach the viewport; focus loads a deferred widget for keyboard and screen
  reader navigation.
- [x] Verify production build/type checking and the Office landing tests.

## Testing matrix

### Unit tests (Vitest)
- [ ] Route classification and safe return-path validation.
- [ ] Navigation registry filtering, active matching, and capability-based visibility.
- [ ] Page-header, account control, and 3-component error state formatting.
- [ ] Responsive/surface metadata driving floor vs office vs party treatment.

### Integration tests
- [ ] Verify shell consumes Supabase session boundary and fails closed for missing/expired/revoked sessions.
- [ ] Verify server capability context drives presentation while server authorization remains independent.

### E2E tests (Playwright)
- [ ] Unauthenticated user redirected to sign-in and returned safely to allowed deep link.
- [ ] Authenticated users see only navigation entries permitted by effective capabilities.
- [ ] Desktop sidebar, narrow office drawer, and floor navigation render correctly at 375px, 430px, 768px, and 1280px.
- [ ] Sidebar uses White/Cream White background, Deep Navy text, Slate inactive text, Vibrant Blue active indicator line, and real letter-mark logo asset.
- [ ] Floor navigation meets touch-target (64px CTA, 56px default), contrast (AAA time-critical), font-size (16px minimum), focus (2px Vibrant Blue ring), portrait, and no-hover requirements.
- [ ] Error states explicitly display 3-component structure (What happened, Why it failed, Next Action / Solution).
- [ ] `/` renders correct per-surface summary for floor, office, and Organization Portal sessions, embedding `<ActivityHeatmap>` only for office sessions holding `reporting.read`.

### Manual QA
- [ ] Run design-system audit against `specs/00-steering/design.md` and `ui-ux-design-plan.md`.
- [ ] Verify real logo asset, Inter and Inter font rendering, focus rings, touch targets, and contrast on desktop and mobile browsers.

## Sign-off

### Search and autosuggest amendment — 2026-12-16

Scope: R10 shared list interaction contract and design §8.1. All user-facing search fields gain contextual autosuggestions; all value-selection dropdowns become searchable and show matching options as suggestions. Preserve server authorization, RLS, multi-select/dependent-select semantics, exact scanner workflows, date/time pickers, and action menus. Apple HIG topics reviewed: Search Fields, Searching, Text Fields, and Pickers. Sources are recorded in design §8.1.

- [x] Product Owner approval — User, 2026-12-16, explicit request: “all with auto suggest” and “all dropdowns components should serve as a search and an autosuggest.”
- [x] Second approver — User / System, 2026-12-16, per the standing auto-sign-off convention after design reconciliation.
- [x] Inventory search and value-selection control patterns, classify exact scan inputs and non-dropdown controls, and record the 58 dropdown-bearing files and search-control families in `docs/search-autosuggest-audit-2026-12-16.md`.
- [x] Implement shared accessible autosuggest behavior for search fields and value-selection dropdowns.
  - [x] Migrate in-scope search and dropdown call sites without changing data scope, submitted IDs, or established selection contracts.
  - [x] Review desktop/mobile, keyboard/touch, loading/empty/unavailable/offline, and reduced-motion behavior with the design-system-auditor. Review findings addressed: required searchable-select validity, duplicate suggestion dispatch in Documents, and floor option/helper text size.
  - [x] Reconcile implementation and remaining exceptions against this amendment and the approved feature specifications. Final scan retains only dedicated DatePickerField month/year selects, exact scan verification, and command/action menus.
  - Verification: 31 focused tests passed across five suites. The MultiItemPickListDraft suite was blocked at import resolution because `server-only` is unavailable to Vitest; typecheck was not run.

### Scroll-aware floating bar amendment — 2026-11-04

Scope: responsive navigation requirements and design §3.4 retain the rounded floating floor bar, hiding on downward page scroll and revealing on upward scroll. This supersedes the earlier same-day rectangular-bar request; feature Status remains Approved.

- [x] Product Owner approval — User, 2026-11-04, explicit selection in conversation.
- [x] Second approver — User / System, 2026-11-04, per the standing auto-sign-off convention below.

### Mobile handle amendment — 2026-11-03

Scope: requirements R4.6 and design §3.4 mobile navigation sheet handle, requested and authorized by the Product Owner in conversation ("yes that i want the drag"). This amendment retains the feature's Approved status and existing second-approver standing convention.

- [x] Product Owner approval — User, 2026-11-03, explicit request in conversation.
- [x] Second approver — User / System, 2026-11-03, per the standing auto-sign-off convention recorded below.
- [x] Implement primary-pointer dragging, bounded snap heights, downward dismissal, cancellation recovery, and independent list scrolling.
- [x] Verify pointer and keyboard behavior with focused component tests; typecheck, scoped lint, and design-system review. Verification: 43/43 ShellNavigation component tests pass (including eight new gesture/accessibility cases), `npm.cmd run typecheck`, scoped ESLint, and read-only design-system review pass. Physical-device gesture QA remains a pre-launch check under the shared testing strategy.

- [x] Requirements, design, and tasks complete and internally consistent after visual design system alignment.
- [x] Documentation-level verification passes.
- [x] `rbac-rls-reviewer` confirms shell does not substitute client visibility for authorization.
- [x] `design-system-auditor` confirms floor/office rules, typography (Inter + Inter), tokens (`#0A2FAE`, `#F3F6FE`, `#FFFFFF`, `#33414F`, `#64748B`), touch targets, solid surfaces, 3-component error feedback, and motion compliance.
- [x] Product owner approval — Name: User / System Date: 2026-08-14
- [x] Second approver approval — Name/Role: User / System (auto-sign-off per standing instruction) Date: 2026-08-14

## Design remediation amendment (WP9 shared UI foundations, WP10 floor screens) — 2026-12-10

Scope: design remediation plan §3 step 1 (shared foundations) and §1.1 (floor screens). Source: `specs/00-steering/system-audit-and-implementation-plan-2026-12-10.md` and `specs/00-steering/per-page-status-2026-12-10.md`. Decisions D1 (Inter / JetBrains Mono), D2 (company palette), D3 (skeletons for content loading; sync is a status label) are already approved. This amendment does not change `Status` and is not approved for code until both sign-offs below are complete.

### 8. Shared UI foundations (WP9)
Testing: Vitest for skeleton `aria-busy` and status text; Playwright for modal focus entry, containment and restoration.
- [ ] `components/ui/Skeleton.tsx`: replace the `bg-white/10` floor variant with a visible token colour; use a `motion-safe` pulse only.
- [ ] Migrate `isLoading` in `components/ui/LoadingSpinner.tsx` and `components/ui/Button.tsx` to a skeleton or pending text; remove the spinner once its 4 importing callers are migrated.
- [ ] `app/(authenticated)/loading.tsx`: replace the spinner with an authenticated-shell skeleton and a long-wait recovery state (wording per `error-message-writing-guide.md`).
- [ ] `components/ui/Modal.tsx`: focus entry, focus containment, focus restoration, accessible name, close target ≥ 44px (office) / 56px (floor). Use Radix Dialog (decision U1) for focus behaviour; keep the existing styling.
- [ ] `components/ui/TablePagination.tsx`: controls ≥ 44px office, ≥ 56px floor.
- [ ] Confirm `text-secondary` (`#5A6787`) contrast on tinted surfaces, not only on white (WCAG AA 4.5:1 for normal text).

### 9. Floor screens (WP10)
Testing: Playwright at 375px and 430px for each listed surface; design-system-auditor review.
- [ ] `components/global/ShellNavigation.tsx`: mobile labels from 11px to ≥ 16px; keep 56px targets.
- [ ] Remove `backdrop-blur` from the receiving sticky action and `app/(authenticated)/receiving/_components/CiPlImportModal.tsx` (blur lines at ~192 and ~301).
- [ ] `components/floor/ScanDiscrepancyModal.tsx`: remove blur; action targets from 44px to 56px.
- [ ] Dispatch: primary action from 56px to 64px; checklist text ≥ 16px; quantity controls ≥ 56px (`app/(authenticated)/pick-lists/[pickListId]/dispatch/`).
- [ ] Warehouse-staff routes (`/inventory`, `/receiving`, `/outgoing`, `/profile`): floor text sizes, touch targets and layout per `ui-ux-design-plan.md` §3.
- [ ] Order the work using `specs/00-steering/per-page-status-2026-12-10.md`.

## Office desktop Control Center visual amendment — 2026-12-19

- [x] Apply the approved navy desktop sidebar, connected active-route surface,
  semantic icon colors, and consistent expanded/collapsed sizing.
- [x] Keep the floor navigation, routes, capability filtering, counters, and
  persisted sidebar preference behavior unchanged.
- [x] Review Apple HIG Layout, Sidebars, Typography, and Accessibility plus
  local `/ui-ux-pro-max` responsive, contrast, and reduced-motion guidance.
- [x] Verify focused shell tests, TypeScript, and targeted ESLint; record the
  remaining existing lint warning if it is outside the changed visual code.
- [x] Place the logo inside the full-height sidebar; synchronize the desktop
  header with the expanded/collapsed rail; keep the shared page surface
  continuous through the active-row curves without shifting the collapsed icon.
- [x] Capture Dashboard and Receiving in expanded/collapsed states at 375,
  768, 1280, and 1440px; inspect the exact background token and row geometry.

Approval: The Product Owner requested implementation of the attached approved
Control Center design on 2026-12-19. The second approval follows the standing
User / System auto-sign-off convention already recorded in this feature.

Visual verification continuation (2026-12-19): corrected the brand header to
live inside the full-height navy rail and synchronized the desktop header's
left edge with the rail width. The collapsed active route now reaches the rail
edge while retaining the icon's center point; both concave transitions use
`--color-background`. Checked the actual ShellNavigation in a temporary local
preview at all four requested widths and both route/state combinations; the
preview route was removed after screenshots were captured. The dashboard
content and behavior were not changed.

### Final sidebar highlight and logo badge amendment — 2026-12-19

- [x] Product Owner approval — User, explicit attached implementation request.
- [x] Second approver — User / System, per the standing auto-sign-off convention.
- [x] Replace the connected active-route effect with a contained outlined navy/blue pill in expanded and collapsed desktop modes; remove its pseudo-element and negative-margin extensions.
- [x] Add the unchanged logo inside a padded 1:1 pure-white circular badge; keep the surrounding brand header navy and center the badge when collapsed.
- [x] Preserve the active route, chevron behavior, icons, labels, badges, permissions, profile behavior, sidebar widths, and page geometry.
- [x] Verify the logo badge and active pill in both states; check viewport widths 375px, 768px, 1024px, 1440px, and 1920px for overflow and corner artifacts.
- [x] Run focused shell tests, TypeScript, and targeted ESLint; record the results.

Verification (2026-12-19): focused ShellNavigation suites pass (59/59); TypeScript
passes after clearing stale generated `.next/types`; full ESLint exits 0 with 126
pre-existing warnings and no errors. Browser geometry checks at 375, 768, 1024,
1440, and 1920px show no horizontal overflow; expanded/collapsed sidebar widths,
48px white circular badge, contained active pill, and square top-right panel corner
were confirmed. The active label contrast and one-line branding were corrected in
the final visual pass. Temporary preview route removed.

### Collapsed sidebar icon and alignment amendment — 2026-12-19

- [x] Product Owner approval — User, explicit request in conversation.
- [x] Second approver — User / System, per the standing auto-sign-off convention.
- [x] Use consistent white 2.5px navigation icon strokes and a 2px active-pill outline.
- [x] Widen the collapsed rail to 88px and keep icons centered; synchronize header and content offsets.
- [x] Preserve navigation behavior and verify the collapsed and expanded rail geometry.

Verification (2026-12-19): ShellNavigation, ShellChrome, and BoardUI-focused tests
pass (93/93); TypeScript passes; targeted ESLint exits 0 with one existing
`<img>` optimization warning in `ShellChrome.tsx`. The 44px collapsed icon row
uses flex centering and automatic horizontal margins inside the 88px rail; the
active pill uses the same centered 44px box. Header and page offsets both use
88px while expanded width remains 264px.

### D-shaped desktop sidebar edge amendment — 2026-12-19

- [x] Product Owner approval — User, explicit reference and direction in conversation.
- [x] Second approver — User / System, per the standing auto-sign-off convention.
- [x] Round both exposed right corners equally while keeping the viewport-attached left edge straight and the navy surface continuous.
- [x] Preserve rail width, icon alignment, header/content offsets, navigation behavior, and floor navigation.

Verification: `ShellNavigationBoardUi.test.tsx` passes (15/15); `git diff --check`
passes. The panel uses a straight left edge with matching 24px top-right and
bottom-right radii.

### Desktop sidebar navigation scrolling amendment — 2026-12-19

- [x] Product Owner approval — User, explicit request in conversation.
- [x] Second approver — User / System, per the standing auto-sign-off convention.
- [x] Make the navigation list explicitly vertically scrollable and keyboard-focusable; keep the logo and account footer fixed.
- [x] Contain overscroll and preserve existing links, ordering, active state, and responsive widths.
- [x] Verify focused shell tests, TypeScript, and lint.

Verification (2026-12-19): ShellNavigation and BoardUI sidebar suites pass
(59/59), TypeScript passes, and targeted ESLint passes. The scroll region is
bounded between the fixed header and footer, uses contained vertical overscroll,
and exposes a keyboard focus indicator.

### Mobile WIMS Assistant entry point — 2026-12-21

- [x] Add a WIMS Assistant action to the mobile navigation sheet and floor
  More sheet; open the existing assistant modal without route navigation.
- [x] Hide the floating assistant launcher below the desktop breakpoint while
  retaining the desktop launcher and existing scanner-loop navigation rules.
- [x] Review Apple HIG Sheets, Modality, Layout, and Accessibility guidance;
  preserve page context and accessible keyboard/touch activation.

### Icon-only mobile floor navigation — 2026-12-21

- [x] Remove visible text from the mobile floor bottom bar while preserving
  accessible names and titles for all destinations.
- [x] Use 30px icons (36px for the wide Receiving icon, 28px for More) in 56px
  targets; keep
  five destinations evenly spaced with a rounded elevated container and a
  clearer selected state.
- [x] Reserve enough page bottom padding for the taller bar and safe area.
- [x] Review Apple HIG Tab Bars, Layout, and Accessibility guidance; preserve
  readable focus and accessible names.

### WRR search toolbar spacing — 2026-12-21

- [x] Move WRR search and Filters below the table heading to prevent mobile
  overlap and keep the two controls aligned.
- [x] Preserve the table’s search, filtering, record count, and data behavior.
- [x] Review Apple HIG Search Fields, Searching, Layout, and Accessibility
  guidance for contextual, responsive search controls.

### Receiving pallet editor navigation — 2026-12-21

- [x] Hide the global floor tab bar on the receiving pallet create/edit route
  to keep it from overlapping active form content.
- [x] Preserve the receiving flow's own step navigation and office desktop
  navigation.
- [x] Review Apple HIG Layout and Accessibility guidance for non-overlapping
  content and reachable flow controls.

Sidebar corner and motion follow-up (2026-12-19): reviewed the current Apple
Human Interface Guidelines topics for Sidebars, Motion, and Reduced Motion,
alongside the local `/ui-ux-pro-max` animation guidance. The exposed upper-right
corner uses the header surface while the lower-right corner keeps the page
surface. Sidebar width, header position, and content offset share a 300 ms
transition; navigation content changes with a short fade. Reduced-motion
preferences disable the navigation fade and the existing shell transitions.
Focused shell tests pass (94/94), and TypeScript passes.

### Sign-off — screen fixes amendment (2026-12-10)
- [x] Product Owner approval — Name/Role: User, 2026-12-10
- [x] Second approver approval — Name/Role: andjhelyn, 2026-12-10 (as relayed by the Product Owner)

### Shared control shape amendment — 2026-12-16

Scope: requirements §6.3, design §6.3, and the steering UI/UX design plan's
shape guidance. The Product Owner selected the attached rounded-rectangle
reference and requested one moderate radius across buttons, fields, search and
filter controls, navigation actions, and text badges. The shared radius is
12px; cards keep their separate radii, and fixed-size indicators and avatars
remain circular.

- [x] Review the rounded-rectangle reference and record the 12px control-radius
  token in the steering plan and this feature's requirements/design.
- [x] Review Apple HIG Buttons, Text Fields, and Layout; translate relevant
  guidance to accessible web patterns without claiming Apple conformance.
- [x] Product Owner approval — User, 2026-12-16 (explicit request in
  conversation).
- [x] Second approver — User / System, 2026-12-16, per the standing auto-sign-off
  convention recorded in this file.
- [x] Apply the shared radius to interactive controls and text badges; preserve
  independent card and circular-indicator shapes.
- [ ] Review representative floor and office screens at mobile and desktop
  widths.

## Shared UI consistency amendment (2026-12-18)

Status: Approved. Product Owner approval: User, explicit instruction to
implement, 2026-12-18. Technical/design sign-off: System after component audit
and HIG reconciliation, 2026-12-18.

- [ ] Consolidate duplicate dashboard/report dialogs on shared React Aria
  primitives; verify focus entry, containment/restoration, accessible name,
  escape/cancel, and 44px office targets.
- [ ] Standardize dashboard/report single-date and date-range filters on shared
  React Aria controls with visible labels, formatting, keyboard operation,
  field-level validation, and consistent focus behavior.
- [ ] Normalize chart/table state and tooltip/legend framing on migrated
  dashboard and report components; preserve shared toast semantics.
- [ ] Align compatible PDF metadata and presentation contracts across
  dashboard/report downloads and stored-document paths while retaining their
  render adapters and physical label sizes.
- [ ] Read-only `design-system-auditor` review of modified shared components.

No server, schema, capability, analytics-math, or physical-operation changes.
Tests and PDF output comparison remain release verification and must not be
reported as passed until performed.

## Office warehouse search entry point (2026-12-21)

Status: Approved. Product Owner approval: User, explicit implementation request
in conversation, 2026-12-21. Technical/design sign-off: System after shell and
accessibility review, 2026-12-21.

- [ ] Move warehouse search out of the dashboard and add the office sidebar and
  mobile navigation-sheet entry point.
- [ ] Add the Ctrl+K / Command+K shortcut and accessible search dialog with
  existing autosuggest, authorized verification, item detail, and mobile QR
  scanner behavior.
- [ ] Keep floor and Organization Portal navigation unchanged.
- [ ] Verify the search UI at expanded/collapsed desktop sidebar and mobile
  navigation widths, including keyboard focus, dismissal, and reduced motion.

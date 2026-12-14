# Page Help & Guidance — Requirements

Status: Approved

## 1. Purpose and scope

Provide brief explanations at the point of use and an on-demand guide for each supported page or workflow. The same canonical guide content is available from a Help Guide section in Profile. This feature improves comprehension without changing workflow rules, access control, or business outcomes.

The content catalog is route-pattern based and is not limited to the 22 primary routes currently represented in the shell registry. Coverage must account for all 77 authenticated `page.tsx` routes found during planning, including nested and dynamic routes, and explicitly document routes that are aliases, planned, print-only, or shell-less.

## 2. Users and surfaces

Warehouse staff use help on handheld devices while scanning; supervisors and administrators use it in floor and office workflows; organization users see only guides for pages they can access. Help is supplemental: safety-critical and action-critical instructions remain visible in the workflow itself.

## 3. Requirements

### R1. Contextual explanations

1. When a visible business term, field, status, control, or component needs explanation to complete the current task, the interface SHALL provide a concise, accessible explanation adjacent to that element.
2. Explanations SHALL use the existing term-help/Tooltip design-system primitives where suitable and SHALL be available through tap, keyboard, and assistive technology; hover SHALL never be the only trigger.
3. Contextual explanations SHALL define a term or control briefly. They SHALL not duplicate the page's full process guide.
4. Required steps, warnings, eligibility rules, and consequences needed to safely perform an operation SHALL remain inline even if a contextual explanation or guide also exists.

### R2. On-demand Page Guide

1. Each supported authenticated workflow page SHALL expose a persistent, discoverable Page Guide control that opens the guide for the current resolved route.
2. The guide SHALL open only on explicit user action; it SHALL NOT auto-open or block page entry.
3. A guide SHALL explain the page's purpose, applicable process steps, key decisions or cautions, and the next safe action where relevant.
4. The control and guide SHALL preserve the page's primary action, scanner readiness, and active work context. Floor controls SHALL provide at least a 56px touch target, keyboard access, visible focus, and a layout that does not obscure the scanner input or primary action.
5. Dismissal SHALL be possible by an explicit close control and Escape where supported, with focus returned to the opening control.

### R3. Canonical guide library in Profile

1. The Profile page SHALL provide a Help Guide section and a direct section-jump entry consistent with its existing floor-first stacked sections.
2. The feature SHALL NOT change Profile into tabs or a tablist.
3. The Page Guide and Profile library SHALL render from one canonical content source so that instructions are not duplicated or allowed to drift.
4. The library SHALL allow users to find available guides by page/workflow, and SHALL show only guides permitted by the user's current effective grants and route access.

### R4. Authorization and visibility

1. Guide visibility SHALL be derived from the authenticated session's effective permissions, including the additive union of active assigned roles, and any required organization scope.
2. The catalog and client filtering SHALL be presentation only. It SHALL NOT grant, imply, or substitute for server-side authorization or RLS checks.
3. The catalog SHALL NOT accept client-supplied role or permission values as authoritative. The UI SHALL hide guides for workflows the current resolved route authorization denies or whose required organization scope is not active. Static guide copy is non-confidential and client-side filtering is for discovery only, not secrecy or authorization.
4. Guide availability SHALL follow the existing resolved route authorization decision and its established any-of/all-of permission and scope semantics; the feature SHALL NOT create a parallel interpretation of capability identifiers. Where no resolved route decision is available, the owning feature's approved authorization contract SHALL define the exact matching rule before implementation.
5. Profile's general help entry SHALL be available to all users who can access Profile; its guide list SHALL be filtered by the same resolved route authorization and scope decisions.

### R5. Route and surface coverage

1. The feature SHALL maintain a route-pattern catalog independent of the shell's primary navigation registry and map every authenticated page present in the repository at implementation start to a guide record or a documented exception. Planned routes SHALL be tracked separately and SHALL NOT be counted as existing pages.
2. Coverage SHALL include nested and parameterized routes. Dynamic record identifiers SHALL resolve to the owning workflow's guide without displaying record-specific sensitive data in guide content.
3. Route aliases/redirects, planned portal routes, print/receipt pages, and iframe/shell-less surfaces SHALL each have an explicit coverage disposition.
4. Redirects such as `/transfers` and `/inspection` SHALL resolve to the destination Inventory guide. Planned `/portal/notifications` and `/portal/labels` routes SHALL not present active workflow instructions before their owning routes/contracts exist.
5. Print and receipt surfaces SHALL keep guide controls out of printed output. Shell-less print pages may omit the on-screen guide control when the route matrix documents that exception. An iframe/embed mode may omit the shell control and SHALL not claim page-guide coverage unless it has an independently accessible entry point.

### R6. Accessibility and interaction

1. Help controls SHALL have a clear accessible name, keyboard operation, visible focus, and semantic relationships between trigger and content.
2. Floor controls SHALL meet the 56px target specified in R2; office and portal controls SHALL follow the approved design-system target and spacing rules.
3. Help content SHALL remain readable at narrow widths and zoom, SHALL not rely on color or hover, and SHALL respect reduced-motion preferences.
4. Opening or closing help SHALL not steal scanner focus during an active scan loop unless the user explicitly opens it.

### R7. Content quality and state

1. Content SHALL use canonical user-facing terminology and follow `specs/00-steering/error-message-writing-guide.md` for any state or feedback it presents.
2. Guidance SHALL state confirmed system behavior and SHALL not invent a workflow rule; content owners SHALL be the relevant approved feature specs.
3. Missing guide content SHALL have a defined safe fallback, with no broken or empty control.

## 4. Acceptance criteria

- A route-pattern coverage matrix enumerates all authenticated page files present at implementation start (77 observed during planning), maps nested/dynamic pages to the correct guide, and records aliases, planned routes in a separate section, print/receipt and iframe exceptions.
- Every supported route family has a complete guide and a reviewed context inventory. Context inventory may record zero tooltip-worthy terms for a route family when justified; add definitions only for concepts needing extra context. No record-specific data is embedded in catalog copy.
- A maintained context inventory identifies each tooltip-worthy term, field, status, control, or component by route family, stable UI concept, short definition, and owning workflow contract; it prioritizes billing, data migration, and inventory while covering every authenticated route family.
- One catalog entry supplies both the page-level guide and Profile library; changing that entry updates both presentations.
- Users assigned multiple active roles see the union of guides allowed by their effective grants; removing a grant removes the corresponding guide on the next resolved session without altering server authorization.
- Guide control opens only after activation, works with keyboard and touch, meets the floor target size, preserves scanner/primary-action usability, and does not appear in print output.
- Profile retains its stacked-section pattern and offers a Help Guide jump target.
- Automated UI tests cover route resolution, permission filtering, keyboard/dismissal behavior, floor layout and print/exception handling. Real-Postgres integration testing is not applicable unless implementation changes database authorization or schema; no such change is planned.

## 5. Out of scope

- Changing route access, role grants, RLS, authorization policies, or capability identifiers.
- Replacing feature-level inline instructions, safety warnings, validation, or workflow state feedback with help content.
- User-authored, remotely managed, translated, or analytics-driven help content in this phase.
- Database persistence, help acknowledgements, read tracking, or guide completion tracking.
- Reworking Profile into tabs or changing unrelated breadcrumb/toast behavior.

## 6. Open decisions

- Confirm the final content owner/review workflow for each guide family when the owning feature team is assigned.
- Confirm whether future support needs localization or remote content management; neither is required for this static first release.
- Reconcile the final route matrix against the live repository at implementation start because route inventory may change.

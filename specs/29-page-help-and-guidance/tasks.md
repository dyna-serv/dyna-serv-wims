# Page Help & Guidance — Tasks

Status: Approved

## Implementation gate

Application implementation is authorized because `requirements.md`, `design.md`, and this `tasks.md` are approved together and both sign-offs below are recorded. Keep implementation completion separate from spec approval; the acceptance checklist tracks delivery and verification.

## Scope and dependencies

Implements `specs/29-page-help-and-guidance/requirements.md` R1–R7 and `design.md` §§1–8. Depends on approved `02-rbac-roles`, `05-ui-shell-and-navigation`, and `21-user-profile-and-settings`; consumes approved workflow copy/contracts from relevant feature specs. No database tables, migrations, capabilities, authorization changes, or offline queue changes are planned.

## Tasks

### T1. Route inventory and coverage matrix

**Maps to:** Requirements R5, R7; Design §§3, 7.

- Re-scan authenticated `page.tsx` files at implementation start and reconcile the planning baseline of 77 pages and 22 shell registry rows.
- Create the route-pattern guide catalog and explicit matrix for every route family, nested/dynamic page, alias/redirect, planned route, print/receipt page, and iframe/shell-less surface.
- Map `/transfers` and `/inspection` to their destination Inventory guide; mark `/portal/notifications` and `/portal/labels` as planned without active workflow instructions until contracts exist.
- Record per-route guide ID, surface, required permission/scope, resolution pattern, and exception rationale. Keep identifiers and record-specific data out of copy.
- Separate the observed repository route inventory from planned future routes; planned routes do not count toward the existing-page coverage total.
- **Testing:** Unit tests for catalog schema/uniqueness, route matching specificity, aliases, unknown route, and route-matrix completeness; no database test.

### T2. Canonical content model and initial content

**Maps to:** Requirements R1, R2, R5, R7; Design §§1, 3, 7.

- Define one static typed catalog for guide records and contextual definitions. Use stable concept keys and avoid duplicated copy.
- Create a context inventory alongside the route matrix: record the route family, exact UI term/component, why extra context is needed, concise proposed definition, and source/owner contract. Audit billing, data migration, and inventory first, then cover every authenticated route family. Include only genuinely unfamiliar or decision-critical items; ordinary labels do not need redundant tooltips.
- Populate validated content for every route family before claiming route coverage, with content reviewed against its owning approved feature spec.
- Cover high-context processes first: billing, data migration, inventory, receiving/picking, inspection/transfers, approvals, master data, reporting, settings, portal and document workflows; finish remaining authenticated page families using the route matrix.
- Ensure critical steps remain inline in owning workflows and guide content does not invent rules or contain record-specific/sensitive information.
- **Testing:** Unit validation for required fields, duplicate IDs/concepts, unsupported route references, and content-to-guide relationships.

### T3. Contextual help primitive integration

**Maps to:** Requirements R1, R6; Design §§4.1, 4.4.

- Integrate existing term-help/Tooltip primitives at labels, statuses, controls, and components identified by the content inventory as needing context.
- Make each explanation keyboard and touch accessible; retain hover only as an optional office enhancement.
- Apply approved token, focus, contrast, reduced-motion, and target-size rules without crowding floor screens.
- **Testing:** Component accessibility/interaction tests for trigger semantics, keyboard, touch, focus, and narrow layouts.

### T4. Shared Page Guide presentation and shell integration

**Maps to:** Requirements R2, R5, R6; Design §§3–5.

- Add the persistent on-demand Page Guide control to authenticated shell routes; provide the documented safe placement for floor workflows and page-owned placement only where needed.
- Render the resolved route's canonical guide in an accessible panel/sheet. Never auto-open; preserve current work/scanner readiness and primary action; hide control and panel in print.
- Ensure redirects resolve to destination guide and planned/unavailable/unknown routes do not show invented instructions.
- **Testing:** Playwright E2E for office/floor/portal opening and dismissal, no auto-open, scanner focus and CTA layout, print hiding, redirect and documented shell-less exceptions.

### T5. Profile Help Guide section and permission filtering

**Maps to:** Requirements R3, R4; Design §§4.3, 5.

- Add Help Guide as a section in Profile's existing stacked layout with a section-jump entry; do not change Profile to tabs.
- Reuse the same catalog and renderer as Page Guide; support finding the currently visible set of guides.
- Filter using authenticated resolved effective grants (union of active roles) and existing scope; do not introduce capabilities or authorization changes.
- Reuse resolved route authorization semantics (including any-of/all-of rules) rather than implementing an independent permission interpretation. Treat static help text as non-confidential presentation content.
- **Testing:** Unit tests for multi-role grant union, scope filtering, and revoked-grant behavior after session refresh; Playwright verifies section navigation and same-copy parity with page guide.

### T6. Surface, offline, and accessibility review

**Maps to:** Requirements R2, R5, R6, R7; Design §§4, 6, 8.

- Review all route matrix exceptions including print/receipt, iframe/embed, nested/dynamic, redirects, and planned portal routes.
- Verify static guidance remains usable offline after bundle availability, is not an authorization source, and causes no queued operation.
- Review floor 56px targets, keyboard access, focus return, reduced motion, zoom/narrow layouts, and non-obstruction of scanner and primary action.
- **Testing:** Automated Playwright coverage for representative floor/office/portal/Profile/print cases; manual QA only for any issue not reliably automatable and documented before sign-off.

## Acceptance and sign-off checklist

- [ ] Requirements R1–R7 are implemented and acceptance criteria pass.
- [ ] Route matrix is current and accounts for all authenticated page files; exceptions are explicit.
- [ ] Page Guide and Profile use one canonical content source; Profile remains stacked sections.
- [ ] Effective-grant filtering affects guide visibility only; server authorization is unchanged.
- [ ] Unit and Playwright tests specified above pass. Database integration tests are not applicable unless scope changes to touch schema/RLS.
- [ ] Any remaining limitations or deferred route families are recorded in the matrix and approved.

## Sign-offs

Approval authorizes implementation only; task completion still requires the verification and acceptance checklist below.

- Product Owner: User / System, 2026-12-13
- Technical Lead: User / System, 2026-12-13

# Page Help & Guidance — Design

Status: Approved

## 1. Design summary

Use one typed, static route-pattern catalog as the source of truth for contextual term definitions, page process guides, Profile library entries, and route coverage metadata. A short definition is shown beside a term/control; a Page Guide control opens a larger on-demand summary of the process. The Profile Help Guide section browses those same guide records. Catalog filtering improves discovery only; the server remains authoritative for every protected operation.

## 2. Dependencies and constraints

### Foundational dependencies

- `specs/00-steering/design.md` and `specs/00-steering/ui-ux-design-plan.md` define visual tokens, floor-first interaction, accessibility, and shared component rules.
- `specs/00-steering/structure.md` defines repository boundaries and canonical naming.
- `specs/00-steering/testing.md` defines Vitest and Playwright expectations.
- `specs/00-steering/error-message-writing-guide.md` governs any visible loading, unavailable, or empty state.
- `specs/02-rbac-roles` defines additive effective grants and authoritative authorization. This feature consumes its resolved permission context and does not redefine it.
- `specs/05-ui-shell-and-navigation` owns authenticated shell placement, resolved route/session context, and presentation surfaces.
- `specs/21-user-profile-and-settings` owns Profile's existing floor-first stacked sections; this feature adds a Help Guide section/jump without changing the section pattern.
- Feature content owners: `07`, `08`, `09`, `10`, `11`, `12`, `13`, `14`, `16`, `17`, `18`, `20`, `22`, `23`, `24`, `25`, `26`, `27`, and `28` as applicable. Copy must follow their approved process contracts.

### Tables from `01-core-data-model`

No tables from `specs/01-core-data-model/design.md` are read, written, or changed by this feature. There is no database migration, new entity, or new authorization capability. Static content ships with the application. If later requirements introduce persistence, that requires a separate approved amendment with explicit table ownership and retention rules.

## 3. Catalog and route resolution

Each guide record has a stable guide ID, route patterns, page title, surface, required canonical permission(s) and scope behavior, short page purpose, ordered process steps, cautions, next action, and contextual definitions keyed to stable UI concepts. Keep copy concise and generic; never include a record's names, identifiers, private data, or inferred state.

Use route patterns rather than copying the 22 shell registry entries. Resolution should be deterministic: exact static route, then most-specific dynamic/nested pattern, then documented redirect alias. Do not infer access from the route string. Match the route to its owning guide, then filter it using the current server-resolved session context and approved permission/scope contract. Unknown authenticated routes show no misleading guide and should fail visibly through the established safe fallback.

The route coverage matrix is a maintained deliverable beside the catalog. It enumerates all authenticated `page.tsx` routes present in the repository at implementation start (77 were observed during planning). A separate section records planned routes, which are not counted as existing pages. Record route pattern, route family/guide ID, resolved route authorization reference, applicable scope, surface, dynamic parameters, alias/redirect destination, planned/implemented status, and exception rationale. Audit nested routes against the filesystem at implementation start and update the matrix for new authenticated pages.

Special dispositions:

- `/transfers` and `/inspection` aliases resolve to the destination Inventory page guide.
- Planned `/portal/notifications` and `/portal/labels` receive catalog placeholders only if useful for coverage; no active process steps are shown until route behavior is implemented and approved.
- Print/receipt routes may use the owning workflow's guide record if opened in an interactive shell, but controls are `print:hidden`; standalone print pages document the omission.
- Iframe/embed mode does not receive a shell control by assumption. Its matrix row records the exception; feature content remains available through the owning workflow's normal route.

## 4. Presentation and interaction

### 4.1 Contextual definitions

Use the existing term-help/Tooltip primitive for a concise definition attached to a term, field label, status, or control. Trigger by keyboard focus/click and touch; hover may supplement office use. Avoid adding icons to every label: catalog only terms/components needing extra context. Use `aria-describedby` or the primitive's equivalent, an explicit accessible trigger name, and a dismiss path. Essential instructions remain inline.

### 4.2 Page Guide

Expose an on-demand “Page guide” action in the shared authenticated shell where available. For floor workflows, place it in a safe, stable header/location outside the scanner focus zone and primary action; provide at least 56px target size. When a page uses an active scan loop or a shell-less layout, the owning page may mount the same shared control at its documented safe location. Opening a guide is user initiated and must not interrupt or reset work.

Present the guide as a dismissible, bounded panel or dialog appropriate to the surface. Preserve focus on open/close, support Escape, trap focus only when the chosen semantic dialog requires it, and avoid covering scanner input or the primary CTA. On mobile, use an accessible full-width sheet/panel with scrollable content. Provide purpose, steps, decision/caution notes, and next action only when relevant. Do not auto-open.

### 4.3 Profile library

Add a “Help Guide” section to Profile's current stacked layout and a section-jump entry alongside its other section navigation. Do not introduce tabs or a tablist. The library lists only route guides visible under the resolved effective grants and scope; users may search/filter the visible set. Opening a guide uses the same renderer and exact catalog record as the page-level control.

### 4.4 Responsive/accessibility rules

Use existing design tokens and components, no local color/spacing system. Meet approved contrast and focus styles; support keyboard and touch; no hover-only content. Floor trigger target is at least 56px. Use reduced-motion-safe transitions. Help must not shift the primary action or steal focus from scanner input unless opened intentionally. Ensure print CSS hides controls and panel chrome.

## 5. Permission and data behavior

Guide discovery reuses the authenticated shell's resolved route authorization decision wherever available, including its existing any-of/all-of rules, additive active-role grants, and applicable scope. It does not create a second capability matcher or accept a role from URL, local storage, or arbitrary client props as authority. Profile navigation can be universal while catalog results are filtered to routes the current session may access. Static guide copy is non-confidential and can be inspected in client assets; filtering controls the UI's discovery list only. A guide does not cause protected data to load and does not authorize any action; feature server actions and RLS continue to enforce access.

## 6. Offline behavior

Help content is static application content and is available offline after the relevant application bundle/page is available. No help interaction queues work, mutates domain state, or changes sync behavior. Cached guide visibility is a presentation convenience only: it is not authorization, and cached permissions must not be used to authorize data access or operations. On reconnect/session refresh, re-resolve the effective grants and update the visible library. If a guide cannot load, show the approved unavailable state and leave the underlying workflow usable.

## 7. Content ownership and maintenance

Use one catalog entry per guide and stable concept keys for contextual definitions. Keep canonical definitions brief; process steps live in the same guide record, with inline critical instructions remaining in owning feature UI. The relevant feature owner reviews guide accuracy when its workflow contract changes. Additions or route changes update the coverage matrix and tests. Use terminology from the approved user-facing vocabulary.

## 8. Testing design

- Unit tests: route-pattern ranking, redirects/aliases, unknown-route fallback, static catalog validation, and additive-permission filtering.
- Component/accessibility tests: contextual trigger semantics, keyboard/touch opening and dismissal, focus return, no auto-open, minimum floor target, scanner/primary-action non-obstruction.
- Playwright E2E: representative floor, office, portal, Profile, nested/dynamic, redirect, print, and iframe/standalone exceptions; verify one canonical guide renders in both entry points.
- No database integration tests or migration tests are required because the design adds no schema, RLS, or server authorization changes.

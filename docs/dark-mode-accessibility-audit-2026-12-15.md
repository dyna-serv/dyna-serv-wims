# Dark mode accessibility audit

## Scope

Reviewed the shared theme, workflow alerts and badges, focus indicators, and dashboard and report charts. Used the [Apple Dark Mode guidance](https://developer.apple.com/design/human-interface-guidelines/dark-mode), [Apple Color guidance](https://developer.apple.com/design/human-interface-guidelines/color), the local UI/UX Pro Max skill, and the design-system auditor checklist. The project design plan §13 calls for AA office contrast and AAA time-critical floor contrast.

## Changes

| Area | Finding and response |
| --- | --- |
| Shared surfaces | Heading, link, and secondary text could retain light-theme colors. Dark foreground tokens now provide readable text while solid brand fills remain unchanged. |
| Alerts and badges | Status colors could become dark on dark surfaces. Shared components now use distinct dark tints and light foregrounds, with existing labels and icons retained. Common pale status utility fills also receive dark variants. |
| Keyboard and controls | Focus rings could blend into the background. Dark mode now has a visible outline, stronger control borders, and a forced-colors focus treatment. |
| Charts | Some report labels were 9–11px and series used dark blue on dark panels. Report labels were enlarged and series colors adapted. Axis labels, grid lines, tooltip text, and legends have dark treatments. |
| Contrast preferences | Dark mode responds to increased system contrast. Existing account contrast and reduced-motion preferences remain available. |
| Documents | The design-system review found dark-theme rules could make paper previews and printouts unreadable. Document sheets now retain a light paper palette. |
| Colored controls | White labels on amber, green, and rose fills received darker backgrounds, including hover states. |
| Chart alternatives | The trading chart provides a monthly data table. Report and trading line series use dashed strokes for additional differentiation. |

## Verification

`node scripts/audit-dark-appearance.mjs` compiles the application CSS and checks representative Chromium fixtures. With the metallic charcoal palette, measured body text 10.98:1, secondary text 9.14:1, links 7.08:1, solid action text 10.34:1, inputs 14.09:1, and shared status headings 8.89–11.07:1. The brightest simulated metallic card highlight keeps secondary text at 7.48:1 and links at 5.79:1. Keyboard focus, forced-colors outlines, increased contrast, and representative print contrast passed. These measurements apply to the tested fixtures and surfaces. See the [metallic charcoal design system](dark-mode-design-system.md) for tokens and motion behavior.

Focused Alert, Badge, CardAlertFloor, and report modal tests passed, 38 tests total.

## Authenticated verification

The authenticated audit script checks representative routes for Administrator, Supervisor, Warehouse Staff, and Organization User at 375px, 430px, and 1280px. It also checks light and increased-contrast appearances on each role's landing page. It uses Chromium and axe-core for WCAG 2.0 and 2.1 A/AA rules and checks page headings and horizontal overflow.

The final production-build run passed 131 checks across 41 role and route combinations, with zero automated violations, missing headings, or horizontal overflow.

| Role | Routes | Checks |
| --- | ---: | ---: |
| Administrator | 16 | 50 |
| Supervisor | 11 | 35 |
| Warehouse Staff | 8 | 26 |
| Organization User | 6 | 20 |

The audit includes available receiving and dispatch record links. Results depend on the records present in the configured project. Temporary accounts and the test organization were removed after verification.

Findings included dark text on dark tables and controls, paper preview contrast, unnamed controls, missing page headings, and mobile overflow. Shared styles, semantic labels, headings, preview sizing, and mobile layouts were corrected.

Run `node scripts/audit-authenticated-dark-mode.mjs` against a local production server on port 3107. Set `A11Y_E2E_ALLOW_TEMP_ACCOUNTS=1` only after authorizing temporary accounts in the configured Supabase project. The script creates and removes test accounts and a test organization, and audit records may remain. Use `A11Y_E2E_ROLE` and `A11Y_E2E_OUTPUT` to run individual roles in separate server sessions when database load affects rendering. Results are written under `test-results`.

Migration `0127_repair_rbac_identity_helpers.sql` repairs the private identity helper for hosted projects where the RBAC definer lacks access to the managed auth schema. It was applied to the configured project with approval. An unauthenticated permission check continued to deny access after application.

Manual testing with screen readers, physical devices, browser zoom, and all interactive, offline, and error states remains necessary. Automated checks do not establish full WCAG conformance.

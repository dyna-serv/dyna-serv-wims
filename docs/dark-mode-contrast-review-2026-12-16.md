# Dark-mode contrast and hierarchy review — 2026-12-16

## Scope and method

Focused review of the dark appearance system, emphasizing legibility, visual
grouping, and whether people can tell headings, links, controls, and nested
content apart. Compared the current CSS and the existing dark-mode audit with
Apple's current Dark Mode, Color, and Layout guidance, the local Impeccable
audit rubric, and the project UI/UX plan. Two read-only agent reviews checked
the implementation independently.

Ran `node scripts/audit-dark-appearance.mjs`. Its isolated Chromium fixture
passed: primary text 15.21:1, muted text 10.72:1, link 9.30:1, action text
10.34:1, and alert headings 8.89–11.07:1. These are fixture measurements,
not results from every authenticated route. The authenticated browser view
reported “Loading your workspace,” so a reliable rendered route comparison
was not available in this review.

Ran Impeccable's `detect` against the shared CSS and shell components. It
reported two overused-font warnings on print font fallbacks in
`app/globals.css` (lines 388 and 395); those warnings do not explain the dark
mode hierarchy problem. The installed Impeccable CLI exposes `detect`, but
does not expose the documented `audit` subcommand.

## Focused score

| Dimension | Score | Evidence |
| --- | ---: | --- |
| Accessibility | 3/4 | Sampled text and focus fixture pass; route-level rendered contrast was not verified here. |
| Performance | 2/4 | Not measured in this dark-mode review. |
| Theming | 1/4 | Adjacent surface roles are barely distinguishable and some text roles share one accent color. |
| Responsive design | 3/4 | The 2026-12-15 audit reports viewport checks; no new rendered viewport run was possible here. |
| Implementation integrity | 3/4 | Shared semantic tokens and status treatment exist, but the dark cascade has repeated override layers. |
| **Total** | **12/20** | **Acceptable; the main weakness is visual hierarchy, rather than sampled body-text contrast.** |

Issue counts: **P0 0 · P1 1 · P2 2 · P3 0**.

## Findings

### [P1] Dark surfaces blend into one another

**Location:** `app/globals.css:1185–1188`, dark tokens `--dark-page`,
`--dark-shell`, `--dark-surface`, and `--dark-surface-raised`.

**Impact:** The page (`#0b1220`) and common card surface (`#162238`) differ by
about 1.18:1; shell (`#111a2d`) to surface is about 1.09:1; surface to raised
surface (`#1d2b43`) is about 1.12:1. Text may be bright enough while the
content groups themselves disappear into a single dark field. This matches
the reported difficulty seeing how screen sections and nested content relate.

**Recommendation:** Give page, shell, card, and nested-card roles more
deliberate luminance separation. Preserve a restrained dark palette, and use
clear grouping or a visible separator where adjacent surfaces remain close.
Check actual dashboard, inventory, receiving, and settings screens at phone
and desktop sizes before settling the values.

### [P2] Several semantic text roles share the same link-like blue

**Location:** `app/globals.css:1629`, mapping `.text-primary`, `.text-brand-navy`,
and `.text-secondary` to `--dark-link` (`#a8c7ff`).

**Impact:** On screens that use these classes together, headings, secondary
labels, and actionable links can look equally emphasized. That weakens reading
order and can make static text look interactive.

**Recommendation:** Reserve the light blue for links and interactive emphasis.
Keep headings and supporting text on separate neutral foreground tokens, with
weight and size carrying their established hierarchy.

### [P2] Generic borders are weak when they are the only boundary cue

**Location:** `app/globals.css:1190–1191`, `--dark-border` and
`--dark-border-strong`; `app/globals.css:1621`, `--color-border`.

**Impact:** `#455671` against `#162238` is about 2.14:1. Where a card, input,
or selection boundary depends on that border alone, it may be difficult to
perceive. WCAG 1.4.11 calls for 3:1 for visual information required to
identify a component or state; this does not apply to purely decorative
separators.

**Recommendation:** Strengthen boundaries for controls and selected states,
or pair a quieter border with a more distinct fill, outline, or shape cue.
Keep decorative dividers subtler where hierarchy is otherwise clear.

## Positive findings

- The sampled primary, muted, link, action, and alert text colors exceed the
  fixture's configured contrast thresholds.
- Dark mode has explicit focus outlines, differentiated alert tones, adapted
  chart series, and a light document-preview palette.
- The existing audit explicitly limits the meaning of its sampled contrast
  numbers and identifies manual screen-reader and physical-device review as
  remaining work.
- The current uncommitted logo adjustment adds a light circular backing to the
  unchanged logo mark in dark mode, which follows Apple's guidance to keep
  full-color images clear against dark surroundings.

## Recommended next steps

1. **[P1] `$impeccable colorize`** — establish clearer page/shell/card/nested
   surface roles and retain a distinct accent for actions and links.
2. **[P2] `$impeccable colorize`** — separate heading, secondary, link, and
   status foreground roles in dark mode.
3. **[P2] `$impeccable audit`** — compare rendered routes and control boundaries
   after the palette pass; the installed CLI currently supports `detect` but
   not `audit`.
4. **`$impeccable polish`** — final review after the fixes.

Apple guidance consulted: [Dark Mode](https://developer.apple.com/design/human-interface-guidelines/dark-mode),
[Color](https://developer.apple.com/design/human-interface-guidelines/color),
and [Layout](https://developer.apple.com/design/human-interface-guidelines/layout).

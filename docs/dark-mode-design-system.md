# Metallic charcoal appearance system

## Design direction

The dark appearance is a layered metallic charcoal system anchored on
`#2C2C2B`. Office and organization pages use restrained neutral gradients to
give the page and cards depth. The gradients use white and black at low opacity
and do not encode statuses or replace labels. Floor workflows use the same
charcoal palette with solid surfaces for fast scanning and strong focus.

## Color tokens

| Role | Token | Value | Use |
| --- | --- | --- | --- |
| Base | `--dark-page` | `#2C2C2B` | Main page and dark appearance anchor |
| Shell | `--dark-shell` | `#252524` | Navigation, table headers and focus underlay |
| Card | `--dark-surface` | `#363634` | Standard cards and panels |
| Raised card | `--dark-surface-raised` | `#41413F` | Nested panels, hover states and selected surfaces |
| Input | `--dark-input` | `#242423` | Text fields, selects and textareas |
| Primary text | `--dark-text` | `#F4F4F0` | Headings, body text and key values |
| Secondary text | `--dark-text-secondary` | `#E0E0DB` | Descriptions and table content |
| Muted text | `--dark-text-muted` | `#BFC1C2` | Helper text and placeholders |
| Link | `--dark-link` | `#A8C7FF` | Links and brand-text accents |
| Focus | `--dark-focus` | `#B8D0FF` | Keyboard focus outline |
| Control border | `--dark-border-strong` | `#797974` | Inputs and controls |
| Subtle border | `--dark-border` | `#62625F` | Card edges and separators |

## Contrast

Contrast ratios below use WCAG relative luminance. The metallic gradients are
decorative and low-opacity, so their foreground and surface colors remain the
same tokens used for the calculation.

| Foreground | Surface | Ratio |
| --- | --- | ---: |
| `#F4F4F0` | `#2C2C2B` | 12.68:1 |
| `#E0E0DB` | `#2C2C2B` | 10.55:1 |
| `#BFC1C2` | `#2C2C2B` | 7.74:1 |
| `#F4F4F0` | `#363634` | 10.98:1 |
| `#E0E0DB` | `#363634` | 9.14:1 |
| `#BFC1C2` | `#363634` | 6.70:1 |
| `#F4F4F0` | `#41413F` | 9.28:1 |
| `#E0E0DB` | `#41413F` | 7.72:1 |
| `#BFC1C2` | `#41413F` | 5.66:1 |
| `#A8C7FF` | `#41413F` | 5.98:1 |
| `#E0E0DB` | `#434342` | 7.48:1 |
| `#BFC1C2` | `#434342` | 5.48:1 |
| `#A8C7FF` | `#434342` | 5.79:1 |

Status uses a tinted surface and a readable foreground. Every status retains
its text label and icon. Charts keep distinct series colors, labels, grid
contrast and tooltip surfaces. Document previews and printed documents retain
their light paper treatment.

## Components and motion

- Theme control sits immediately before Notifications in the mobile and desktop
  headers. Its accessible name describes the next action. The moon leads to dark
  mode and the sun leads to light mode. Theme selection uses the existing
  account preference and remains synchronized with system appearance when
  `system` is selected.
- Office cards use a soft metallic highlight with a shaded lower edge. Floor
  cards stay solid. Inputs use a darker inset surface, and selected controls
  retain the approved brand blue.
- A supported browser uses the View Transitions API for a 460 ms circular
  reveal centered on the theme control. The icon rotates gently on hover.
  The account's Reduced Motion setting disables the transition and the icon
  motion. It defaults off, so theme animations are on by default. The browser's
  system reduced-motion setting does not override the account choice for this
  theme control.
- Keyboard focus uses a two-pixel light-blue outline with a charcoal separation
  ring. Contrast and interaction state never depend on gradient or color alone.

## Guidance reviewed

Reviewed Apple HIG [Dark Mode](https://developer.apple.com/design/human-interface-guidelines/dark-mode),
[Color](https://developer.apple.com/design/human-interface-guidelines/color),
[Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility),
and [Motion](https://developer.apple.com/design/human-interface-guidelines/motion),
the approved shell spec and WIMS visual plan, and the local UI/UX Pro Max
contrast, reduced-motion and subtle-motion guidance. Apple-platform conformance
is not claimed.

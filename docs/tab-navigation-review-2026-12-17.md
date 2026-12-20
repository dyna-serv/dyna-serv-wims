# Tab navigation visual review — 2026-12-17

Scope: shared active-state styling for page and filter tabs.

## Guidance reviewed

- [Apple HIG: Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars/) — keep navigation recognizable and the selected section persistently apparent.
- [Apple HIG: Layout](https://developer.apple.com/design/human-interface-guidelines/layout/) — preserve adaptability as the available width changes.
- Dyna-Serv `specs/00-steering/ui-ux-design-plan.md` and approved `specs/05-ui-shell-and-navigation` — retain accessible web semantics, brand tokens, and existing navigation behavior.
- Impeccable `quieter` and `craft-floor` guidance — remove pill emphasis while keeping a clear selection cue, visible focus, and restrained depth.

## Applied

`app/globals.css` now gives ARIA tab controls, section navigation links, and the item detail modal tabs a flat, dark-theme-aware underline with a subtle shadow. Existing active-state logic, `aria-selected`, and `aria-current` remain the selection signals; keyboard focus styling and navigation behavior are preserved.

Apple's native tab bar controls are platform-specific and were not copied into this web interface.

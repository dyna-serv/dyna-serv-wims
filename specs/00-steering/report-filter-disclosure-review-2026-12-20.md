# Reports filter disclosure review — 2026-12-20

## Decision

Keep the common quick date presets visible in the Reports workspace. Put the
custom date range, grouping, and inventory-model controls behind one Filters
button. Use the shared nonmodal popover on wide layouts and an accessible
bottom sheet on compact layouts. Keep Cancel and Apply filters available in
both presentations, and show a count when applied filters differ from defaults.

## Guidance reviewed

Apple HIG **Popovers**, **Sheets**, **Modality**, **Layout**, and
**Accessibility**: use popovers for a small set of related temporary controls,
avoid popovers in compact layouts, reserve modality for a focused task, and
keep controls readable and keyboard-accessible. Applied to the existing web
filter workflow and approved WIMS visual system; no Apple-platform conformance
is claimed.

Sources: [Popovers](https://developer.apple.com/design/human-interface-guidelines/popovers),
[Sheets](https://developer.apple.com/design/human-interface-guidelines/sheets),
[Modality](https://developer.apple.com/design/human-interface-guidelines/modality).

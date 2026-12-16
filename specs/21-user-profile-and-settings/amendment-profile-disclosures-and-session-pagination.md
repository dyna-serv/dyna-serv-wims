# Approved Amendment — Profile Disclosures and Session Pagination

Date: 2026-12-16
Status: Approved

The amendment applies to the attached Settings/Profile review. The PDF is
product input; this file and the updated Spec 21 requirements, design, and
tasks carry the approved behavior.

## Approved behavior

- Keep Profile Account, Security, and Preferences on one continuous page. Make
  each a keyboard- and touch-accessible disclosure. Account is expanded by
  default; Security and Preferences start collapsed. Keep titles and concise
  descriptions visible while collapsed, with 56px minimum touch targets.
- Make Settings sections and logical subgroups collapsible. Show their titles
  and short descriptions in the collapsed state. Start sections collapsed, and
  automatically expand the section and subgroup containing an invalid field so
  field-level corrections remain visible.
- Paginate Device sessions on phone and desktop, starting at five records per
  page and offering 5/10/20 page sizes. Keep operator, device, status, and
  per-record disconnect action on each mobile card; put verbose browser and
  network metadata behind an inline disclosure.
- Replace the permanently visible print-template preview with a labeled button
  that opens a dialog on desktop and mobile. Preserve document proportions and
  allow scrolling within the preview region on narrow screens.

## Apple HIG topics reviewed

- [Disclosure controls](https://developer.apple.com/design/human-interface-guidelines/disclosure-controls):
  hide details until relevant and keep frequently used controls highest in the
  disclosure hierarchy.
- [Lists and tables](https://developer.apple.com/design/human-interface-guidelines/lists-and-tables):
  keep long collections manageable, use concise content, and provide a way to
  view more.
- [Layout](https://developer.apple.com/design/human-interface-guidelines/layout):
  adapt to available dimensions while preserving readability.
- Accessibility and [Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons):
  provide keyboard/touch access, clear names, visible focus, and sufficient
  target size and spacing.

Apply these principles as accessible web patterns within the approved WIMS
brand and workflow contracts. This amendment does not claim Apple-platform
conformance.

## Approval

- [x] Product/Operations approval — User: “implement, we approve all,” 2026-12-16.
- [x] Technical Lead sign-off — User's explicit approval of the complete amendment, 2026-12-16.

The corresponding Spec 21 requirements, design, and tasks are updated in the
same revision.

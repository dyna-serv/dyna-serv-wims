# Form action spacing audit — 2026-12-20

## Finding

The large blank tail in the Organization and Item create/edit forms came from
duplicated bottom spacing. Both forms already place a sticky action row in
normal document flow, but each also applied `pb-28` to its form. That extra
seven-rem spacer remained after the Save/Cancel controls and enlarged the
white form card. The shared action row also used generous top/bottom padding,
an eight-unit top margin, and a blur layer.

The screenshot also shows the phone number field's country selector search,
clear, and disclosure icons intruding over the phone input. `PhoneInputField`
placed `SearchableSelect` over the country-code control with `opacity-0` passed
as an input class, while the select's search and action icons live outside
that input. The icons therefore remained visible and overlapped the national
number field.

## Changes

- Removed `pb-28` from Organization and Item forms. Their sticky action row
  remains in normal flow and visible while scrolling; no bottom spacer is
  needed to reserve space for it.
- Tightened the shared master-data sticky row from `mt-8`/`pt-4`/large safe
  padding to `mt-5`/`pt-3`/compact safe-area padding. It keeps the 44px action
  targets, mobile stacking, desktop right alignment, and opaque surface.
- Tightened the shorter Location form's normal-flow action row to the same
  spacing and safe-area rhythm; it remains inline after its fields instead of
  being sticky.
- Replaced the hidden searchable country combobox in `PhoneInputField` with a
  labeled native select. The list has 18 country choices; the select is
  visually transparent over its visible flag/dial-code trigger, with no
  extraneous search or clear controls. The phone number remains an ordinary
  labeled telephone input, and the combined value remains in the existing
  hidden form field.

## Cross-application form inventory

- **Organization and Item create/edit:** sticky save/cancel row; duplicate
  bottom spacer removed.
- **Location create/edit:** normal-flow action row with shared compact spacing;
  no extra large bottom spacer found. It remains in flow because this form is
  shorter and the action stays directly after its fields.
- **General and Security settings:** shared sticky `SettingsSaveBar`, with
  status feedback and Reset/Discard/Save actions; no duplicate bottom reserve
  spacer found. Its feedback remains conditional on dirty/save state.
- **Billing contract creation, receiving/pallet, outgoing logistics, profile,
  dashboard customization, and report-builder forms:** action controls are
  inline with the relevant form/workflow or modal. No duplicate long-form
  bottom spacer or oversized sticky save region was found in this scan; these
  workflow-specific layouts were left intact.
- **Floor scan/pick/dispatch flows:** sticky actions preserve explicit safe-area
  padding and floor-sized touch targets. Their bottom padding is intentional
  and was left unchanged.

## Guidance reviewed

Reviewed the approved `06-party-and-item-enrollment`, `21-user-profile-and-
settings`, `07-incoming-receiving`, and `13-trading-orders-and-pricing`
contracts plus `ui-ux-design-plan.md`. Apple HIG **Layout**, **Text Fields**,
and **Design Principles** informed the compact grouping, form label/control
spacing, safe-area behavior, and visible feedback. The local UI/UX Pro Max
guidance informed touch target, responsive form, and field-level feedback
checks. Applied as accessible responsive web patterns within the product's
brand and workflows; no Apple-platform conformance is claimed.

`git diff --check` passed after the changes. Tests and visual browser QA were
not run as part of this audit. A TypeScript check was attempted and stopped on
an unrelated existing error in `components/global/__tests__/ThemeToggle.test.tsx:25`
(`TS2790`: deleting a non-optional property); it reported no diagnostic in the
form changes before exiting.

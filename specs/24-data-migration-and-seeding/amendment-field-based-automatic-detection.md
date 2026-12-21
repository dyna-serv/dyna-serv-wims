# Amendment — Field-Based Automatic Detection

Status: Approved — 2026-12-22.

This amendment supersedes the sheet-card presentation in
`amendment-receiving-style-guided-wizard.md`. It keeps its five-step data and
integrity contract but replaces the operator's primary interaction with
required-field mapping summaries. Discovery scans all sheets once; sheet
selection remains available as a compact detected-sheet list, and selecting a
sheet reveals that sheet's columns and samples inline.
The existing staging, validation, authorization, audit, reconciliation,
approval, and commit contracts remain binding.

## Requirements

1. Upload the workbook once and scan all supported sheets and columns.
2. Present concise required-field lists for organization, material,
   inventory/movements, and review. Billing is optional and collapsed unless
   billing references are detected.
3. For every field show required field, suggested source (sheet and column),
   detection confidence/result, and representative values. Preselect a unique
   high-confidence match; highlight only missing, ambiguous, or conflicting
   required fields for action.
4. Manual source choices are limited to relevant candidates by default, with
   an explicit option to view all source columns. Changing one field must not
   implicitly change another field or another sheet's mapping.
5. Support multiple organizations with per-sheet organization assignments.
   Surface a compact organization/source summary and request a mapping only
   where identity is unresolved.
6. Keep Customer Item Code distinct from internal Item Code. Preserve existing
   item matching, duplicate prevention, and server validation.
7. Keep inventory summaries and derived balances out of movement imports when
   source IN/OUT transactions are selected. Existing overlap and reconciliation
   blockers remain authoritative.
8. Billing references may be summarized and retained as evidence; billing
   summaries and rates never become inventory movements. Do not show every
   workbook sheet as a selectable card.
9. Preserve progress when navigating, inline review corrections, ready-only
   import where allowed, explicit import confirmation, and all existing
   permissions, database validation, provenance, audit, idempotency, and atomic
   rollback controls.
10. Keep technical profile, adapter, stock type, dates, and AI options in
    collapsed **Advanced Mapping**.
11. Show every detected workbook sheet in a compact, stage-specific list with
    detected purpose and row/column counts. Users may select or clear sheets;
    selecting a sheet reveals that sheet's columns, field matches, and sample
    values inline. Never render the sheets as a large card grid.

## Design

Use compact field rows with the WIMS palette, a clear field label, suggested
sheet/column, detection state, and one-line sample values. High-confidence
rows remain compact and editable. Missing/ambiguous/conflicting rows receive
the only expanded controls. Use native labelled selects, visible focus, and
non-color status text/icons. Default manual candidates to columns whose
headers, detected purpose, or value shape are relevant; include “View all
columns.” Show organizations as a concise grouped list by source sheet and
allow each sheet assignment to be changed independently. Billing is an
optional summary/reference section. Do not display a sheet-card grid.

The detected-sheet list remains available in each relevant stage. Selecting a
sheet expands its columns in place and limits that stage's field suggestions
to the selected sheet set. Auto-detected sheets begin selected and may be
cleared; choosing a field source selects its sheet automatically.

Reuse workbook discovery mapping suggestions, distinct sample values,
detected roles, and the existing server staging path. Client-side suggestions
remain advisory; staging and commit continue to validate on the server.

Reviewed current Apple HIG Layout, Accessibility, Entering Data, Text Fields,
Feedback, Design Principles, and Writing guidance; applied the relevant
progressive disclosure, clear labels, adaptive compact hierarchy, and accurate
feedback as accessible web patterns. The prior local `/ui-ux-pro-max` review
for inline validation, keyboard focus, concise forms, and responsive layouts
continues to apply. No Apple-platform conformance is claimed.

## Tasks

- [x] Replace sheet-card selection with field-based automatic mapping rows.
- [x] Preselect unique high-confidence suggestions and focus unresolved fields.
- [x] Add relevant-candidate filtering, samples, manual override, and view-all.
- [x] Keep organization mappings sheet-specific and support multiple parties.
- [x] Preserve Customer Item Code separation and inventory overlap safeguards.
- [x] Summarize optional billing references without displaying all sheets.
- [x] Show all detected sheets in compact lists and reveal selected sheet columns.
- [x] Preserve server staging, review, correction, confirmation, and integrity.
- [ ] Update mapping, overlap, authorization, and wizard coverage.

## Sign-off

- Technical Lead: System — approved 2026-12-22.
- Product/Operations Lead: User — approved by field-based detection request,
  2026-12-22.

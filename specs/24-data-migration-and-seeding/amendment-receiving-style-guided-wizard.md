# Amendment — Receiving-Style Guided Migration Wizard

Status: Approved — 2026-12-22.

This amendment supersedes the three-step operator flow in
`amendment-warehouse-friendly-three-step-flow.md`. The previous amendment's
validation, provenance, exclusion, overlap, permission, reconciliation, and
opening-pallet safeguards remain binding. This amendment changes the visible
workflow to five guided stages and progressively reveals only the choices for
the current stage. It does not replace the canonical migration backend or
introduce a second inventory ledger.

## Requirements

### R1. One workbook and guided progress

1. Upload the complete supported workbook once. Discovery, previews, and
   subsequent steps use the same uploaded source file.
2. Show five top-level stages following Receiving's progress pattern:
   **Organization Detection → Material Identification → Inventory &
   Movements → Billing Data → Review & Import**.
3. Show only the active stage's choices. Keep a concise progress indicator,
   Back and Continue controls, and compact completion summaries for prior
   stages. Preserve all confirmed sheet/column mappings, choices, edits, and
   previews when moving between stages.
4. Put profile, adapter, stock type, date boundaries, AI mapping, and other
   technical controls inside a collapsed **Advanced settings** section. Keep
   backend values and audit records unchanged.
5. Detection is a suggestion. Low-confidence or conflicting results require
   explicit operator review before staging or import.

### R2. Organization Detection

1. Detect organization/customer identity columns across workbook sheets and
   show each proposed organization, source sheet, source column, confidence,
   and a small sample of distinct values.
2. Resolve detected values against existing organizations without silently
   merging similarly named organizations. Show ambiguous and unmatched values
   as review items.
3. When detection is missing or ambiguous, let the operator choose a sheet and
   column, inspect sample/distinct values, and assign each value to the correct
   existing organization or explicitly enroll it where the current party
   permission and migration contract allow.
4. Support multiple organizations and different mappings per sheet. A mapping
   confirmed on one sheet SHALL NOT implicitly apply to another sheet.
5. Preserve original values and record mapping decisions with the staged
   source provenance.

### R3. Material Identification

1. Detect internal Item Code, Customer Item Code, Item Name, Category, SPQ,
   dimensions, and CBM, with sheet, column, confidence, and sample values.
2. Let the operator choose a sheet and column for any missing or ambiguous
   field. Show the selected column's sample values beside the WIMS field.
3. Keep Customer Item Code separate from the internal item identifier. A
   customer code alone SHALL NOT create a material or resolve an item unless
   an approved customer-scoped relation yields one exact match.
4. Prevent duplicate material enrollment using the existing item identity and
   server validation. Existing items may be matched explicitly; a new item
   requires the internal identity and all existing required fields. Ambiguous
   matches remain unresolved and block affected inventory rows.
5. Category, SPQ, dimensions, and CBM remain subject to existing data-model
   validation and unit rules.

### R4. Inventory & Movements

1. Detect opening inventory, receiving, outgoing, quantity, lot, date, and
   warehouse-location columns, and show source sheets and examples.
2. Let operators choose the appropriate source for each data type and
   organization. Reference and comparison sheets remain attached to the source
   batch without creating canonical inventory records.
3. Identify likely related/derived sheets, including Inventory versus IN/OUT,
   multiple opening sources, repeated movement history, and summary ledgers.
   Explain the likely duplicate effect in plain language.
4. Opening balances, receiving, and outgoing activity retain the approved date
   boundary, item/lot/location/owner matching, and reconciliation rules. Known
   overlaps remain blocked until a safe source and period are selected.
5. Calculated inventory summaries SHALL NOT be imported as independent
   movements. Selecting both a summary and its source movements is allowed
   only where the existing reconciliation contract proves non-overlap and
   distinct purpose.

### R5. Billing Data

1. Optionally detect customer rates, billing transactions, and related sheets;
   show their detected type and source columns with sample values.
2. Let the operator choose **Keep for reference** for unsupported or
   calculated billing sources. Such sheets remain linked to the source batch.
3. Rate sheets and billing calculations SHALL NOT be treated as inventory
   movements. Calculated billing summaries do not create receiving, outgoing,
   or opening-stock records.
4. This stage SHALL use only an existing approved billing import contract. It
   SHALL NOT create or alter rate, contract, accrual, or invoice records
   through the generic migration path when no approved contract exists.

### R6. Review & Import

1. Show server-validated totals for valid records, missing fields, duplicates,
   unmatched materials, invalid locations, reference-only rows, and other
   conflicts. Group issues by organization, sheet, and type.
2. Provide inline corrections, explicit existing-record matches, and
   enrollment actions only where current authorization and canonical contracts
   permit. Keep source values and row coordinates visible on demand.
3. Re-run server validation after each correction or match. Do not allow
   client-only choices to satisfy a blocking identity, location, date,
   ownership, duplicate-stock, or reconciliation check.
4. Require an explicit final confirmation listing the records to import and
   records to keep out. Keep the ready-record option only for non-blocking
   rows and retain excluded source evidence with reason and actor/time.
5. Opening inventory retains physical count, Pallet ID, location verification,
   manifest reconciliation, and atomic commit requirements.
6. Preserve authorization, idempotency, audit history, database validation,
   source provenance, and atomic rollback. No success state appears before the
   server confirms the import.

## Design

Use the Receiving stepper's numbered progress, completed/current state, clear
Back path, compact explanatory labels, and WIMS navy/blue/neutral palette.
Adapt the step count responsively without horizontal overflow: retain all five
stages on wide layouts and use a compact current/total indicator with labels
that wrap on narrow screens. Use accessible native selects, checkboxes, and
buttons with visible labels/focus and touch targets. Keep each stage to one
main decision card and disclose mapping detail only for missing, ambiguous, or
conflicting values. Show a short mapping summary for confirmed automatic
matches. Provide source sheet, column, and samples inline with each decision.

Keep the existing file drop zone and keyboard file picker. Stage the workbook
before Review & Import so corrections and exclusions remain server-persisted;
earlier step choices remain in wizard state when navigating back and forth.
After staging, saved batch identity is authoritative. Do not add a new table or
write path for wizard progress.

The Billing Data stage may be skipped without adding records. Existing generic
migration does not have a canonical billing commit contract; detected billing
sources therefore stay attached as evidence unless an already-approved adapter
owns the specific billing records. Advanced settings holds internal adapter,
stock type, opening date, movement intervals, and AI suggestions.

Reviewed current Apple HIG Layout, Accessibility, Entering Data, Text Fields,
Feedback, Design Principles, and Writing topics. Applied automatic
pre-gathering, clear feedback, familiar controls, progressive disclosure,
responsive hierarchy, input labels, keyboard/touch access, and non-color status
cues as accessible web patterns. Reviewed local `/ui-ux-pro-max` guidance for
inline validation, submit feedback, labelled inputs, multi-select/bulk review,
responsive no-overflow layouts, and concise forms. No Apple-platform
conformance is claimed.

## Tasks

- [ ] Replace the three-step flow with the five Receiving-style stages and
      preserve navigation state and batch-backed review state.
- [ ] Extend workbook discovery previews with organization/material/movement/
      billing candidates, confidence, source columns, and distinct samples.
- [ ] Add per-organization, per-sheet source-column selection and explicit
      organization/material matching.
- [ ] Detect related and derived inventory/movement sheets and preserve
      existing double-count and date-boundary blockers.
- [ ] Add optional billing-source detection while keeping unsupported billing
      data as evidence and excluding all billing summaries from movements.
- [ ] Reorganize mapping, stock type, date boundaries, and AI suggestions under
      collapsed Advanced settings.
- [ ] Preserve inline correction, valid-only import, opening palletization,
      authorization, audit, idempotency, and atomic rollback safeguards.
- [ ] Update migration, mapping, duplicate, boundary, authorization, rollback,
      and wizard navigation coverage.
- [ ] Review implementation against Specs 01, 02, 04, 07, 08, 10, and 24.

## Acceptance criteria

- One workbook upload feeds all five guided stages; the interface never shows
  all sheet configurations at once.
- Each stage tries automatic detection first and exposes confidence, source,
  and distinct samples; ambiguous mappings can be manually changed.
- Organization mappings may differ by sheet and preserve multi-organization
  scope without silently merging names.
- Customer Item Code never substitutes for internal item identity or causes
  duplicate material enrollment.
- Inventory summaries and movement sources cannot double-count stock; billing
  data cannot create inventory movements.
- Back/Continue navigation preserves decisions and edits; Review & Import
  persists the staged work and requires explicit final confirmation.
- Existing server/database safeguards remain authoritative.

## Approval

- Technical Lead: System — approved 2026-12-22 after contract and UI review.
- Product/Operations Lead: User — approved by the requested five-step
  redesign, 2026-12-22.

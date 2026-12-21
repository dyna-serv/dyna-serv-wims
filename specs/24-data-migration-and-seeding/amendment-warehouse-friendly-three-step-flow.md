# Draft Amendment — Warehouse-Friendly Data Migration Flow

Status: Approved — 2026-12-21.

The visible three-step workflow in this amendment is superseded by the
approved [Receiving-style guided wizard amendment](amendment-receiving-style-guided-wizard.md).
The data-integrity, review, exclusion, and palletization requirements below
remain binding unless the newer amendment specifies a stricter rule.

This amendment proposes a focused redesign of the approved Spec 24 migration
experience. It replaces the visible Setup → Review → Confirm steps with
**Upload → Check Data → Import**. It keeps the approved multi-organization
scope, source provenance, server validation, reconciliation, authorization,
idempotency, atomic commits, and palletization safeguards. It changes the
operator-facing flow and adds a resumable valid-row import choice. It does not
change canonical table ownership or create a second inventory ledger.

## Requirements

### R1. Three-step flow and saved progress

1. The operator-facing migration flow SHALL contain exactly three top-level
   steps: **Upload**, **Check Data**, and **Import**.
2. The current step SHALL be clear. Back navigation and leaving/reopening an
   existing staged batch SHALL preserve the selected sheets, confirmed column
   matches, scope choices, row corrections, exclusions, and validation state.
3. The interface SHALL use concise warehouse language. Replace “Workbook
   Profile” with no operator-facing profile selector when discovery can choose
   a supported format; “Sheet Mapping” with “Column checks”; “Snapshot Cutoff”
   with “Opening stock date”; “Movement Interval” with “Dates covered”; “Model”
   with “Stock type”; and “Treatment” with “Data purpose”. Internal schema,
   adapter, and profile names may remain in code and audit records.

### R2. Upload and sheet detection

1. Upload SHALL accept supported workbook files through drag/drop and a
   keyboard-operable file picker. Existing file-size, format, authorization,
   storage, and server-side validation limits remain authoritative.
2. Discovery SHALL list each sheet with a suggested warehouse purpose: Items,
   Organizations, Locations, Opening inventory, Receiving, Outgoing,
   Reconciliation, or Keep for reference. Detection is a suggestion until the
   operator confirms or changes the purpose.
3. Show sheets as compact responsive selectable cards. Each card SHALL show
   the sheet name, suggested/confirmed purpose, data-row count (excluding
   header and empty rows), and whether the sheet is selected for operational
   import, comparison, or reference only.
4. The operator SHALL choose which detected data groups enter the operational
   import. Unselected sheets remain linked as source evidence and SHALL not
   create canonical records.
5. If party or stock-type scope is not unambiguous from an approved profile,
   the operator SHALL explicitly choose the organization and stock type before
   the affected rows can be staged for operational import. Detection SHALL
   never silently assign a party or stock type.

### R3. Automatic columns and customer item codes

1. The system SHALL automatically apply deterministic, unique, high-confidence
   source-column matches to WIMS fields.
2. The default view SHALL show only missing required fields, ambiguous matches,
   duplicate target matches, or conflicts. Confirmed matches SHALL be available
   to inspect without filling the main screen.
3. Low-confidence suggestions SHALL remain unconfirmed until an operator
   chooses the intended WIMS field. AI suggestions, when available, remain
   suggestions and SHALL NOT override deterministic validation or human review.
4. `Item Code` identifies the internal WIMS item code. `Customer Item Code`
   SHALL be represented separately and SHALL never be mapped to `item_code`
   solely because it contains “item” or “code”.
5. A customer item code may resolve an existing item only when the
   organization/customer context yields one exact, unambiguous match. It SHALL
   not create a new material record by itself. Missing or conflicting internal
   item identity remains an issue for review.
6. Column corrections SHALL preserve original source headers, values, row
   coordinates, and mapping-decision provenance.

### R4. Related sheets and double-count protection

1. Discovery and validation SHALL flag likely related, duplicate, or
   overlapping sheets, including Inventory versus IN/OUT, multiple opening
   inventory sources, and repeated movement history.
2. The operator SHALL be shown the likely relationship and the potential
   duplicate effect in plain language before selecting both sheets for
   operational import.
3. Opening inventory and movement history SHALL use the approved opening-date
   and movement-date boundary rules. The same movement interval SHALL never be
   counted in both opening stock and imported movements.
4. Selecting overlapping sheets SHALL either resolve through an explicit
   opening date/period and reconciliation rule or remain blocked. A warning
   acknowledgement alone SHALL not permit known double-counting.
5. Reconciliation SHALL continue to compare scoped organization, stock type,
   item, lot, location, direction, and dates using the approved contracts.

### R5. Check Data and inline corrections

1. Check Data SHALL show concise counts for **Ready**, **Missing information**,
   **Duplicates**, **Errors**, and **Kept for reference**. Counts SHALL derive
   from the server's current validated stage, not client-only calculations.
2. Issues SHALL be grouped by sheet and type. Each issue SHALL identify the
   source row and field, explain the correction needed, and provide an inline
   correction or explicit match/exclusion choice where the owning contract
   permits one.
3. Edits SHALL preserve the raw source row, record the corrected normalized
   value and actor/time, re-run the existing server validation, and refresh
   affected duplicate and reconciliation results.
4. Operators SHALL be able to choose **Import ready records** or resolve issues
   first. Choosing the ready-record path SHALL require explicit acknowledgement
   of the number and categories of rows left out. Excluded rows remain attached
   to the batch with source evidence and a recorded reason; they are not
   silently discarded.
5. Any unresolved issue that could create duplicate stock, ambiguous identity,
   invalid ownership, overlapping periods, unsafe physical location, or
   unreconciled opening stock SHALL remain a commit blocker. The valid-record
   option SHALL NOT bypass those safeguards.
6. Leaving Check Data, changing steps, refreshing, or reopening the staged
   batch SHALL not lose confirmed mappings, permitted corrections, or the
   recorded exclusion choice.

### R6. Import and retained safeguards

1. Import SHALL present a final concise scope and count summary: selected data
   groups, ready records, reference-only rows, excluded rows, and unresolved
   blockers. No success message appears until the server confirms the atomic
   import.
2. Opening inventory SHALL retain the approved physical count, Pallet ID,
   location verification, manifest reconciliation, source-row provenance, and
   opening transaction safeguards. These checks appear inside Import as a
   required task when opening inventory is selected; they are not a fourth
   top-level step.
3. Commit SHALL continue to enforce authorization, server revalidation,
   idempotency, source identity, audit history, and atomic rollback. A failed
   commit SHALL not partially post canonical data.
4. Imported history, evidence-only rows, and opening balances SHALL retain the
   approved eligibility and provenance rules. Normal receiving, inventory,
   pick-list, and dispatch workflows remain unchanged.
5. Duplicate/overlap warnings, unresolved rows, explicit exclusions, and
   reconciled totals SHALL remain visible in the saved batch after import.

## Design

### Upload

Keep the existing WIMS navy/blue, white, and neutral surfaces. Use one compact
responsive card per detected sheet, with a checkbox or equivalent labelled
selection control, purpose, and row count. Use distinct text/icon status for
suggested, confirmed, reference-only, and overlap-warning states; do not rely
on color alone. The workbook drop zone remains available with Browse as an
equivalent keyboard path.

Show only the filename, detected sheet cards, and decisions that need operator
input. Hide adapter/profile labels. The purpose picker uses warehouse terms;
“Keep for reference” clearly means the sheet is retained with the batch and
will not create live WIMS records. Automatically matched sheets show a concise
confirmed state. Advanced source details remain available on demand.

When sheets overlap, show a short inline notice next to the affected cards,
such as “Inventory appears to summarize these IN/OUT sheets. Choose one stock
source, or confirm the opening date and movement dates before importing both.”
The interface must not suggest that a warning dismissal makes an unsafe source
combination safe.

### Check Data

Use a compact summary row/card group for Ready, Missing information,
Duplicates, Errors, and Kept for reference. On mobile, stack these counts and
show row issues as cards; on wider screens, use a compact table with a stable
row action. Start with unresolved issues and collapse resolved rows by default.

Use plain labels and field-specific inline editors. Examples: “Internal item
code”, “Customer item code”, “Stock type”, “Opening stock date”, and “Dates
covered”. Show the source value beside the proposed WIMS value when resolving a
match. Keep technical field names and raw payloads out of the default view.

Keep two clear actions available when appropriate: **Import ready records**
and **Resolve issues first**. The first shows a confirmation summary of the
rows that will remain out and records explicit exclusions before proceeding.
Blocking integrity or reconciliation issues remain blocking. Edits are saved
against the staged batch and validated on the server before counts change.

### Import

Show selected groups and final counts, including records that will be kept out.
For opening inventory, place the approved Palletize/count/location/reconcile
task inside this step before the final import action. The physical review must
be completed for each imported opening balance; a compact step-local panel or
inline task can disclose details without changing the three-step stepper.

Use one primary **Import selected records** action after all required checks
pass. The server continues to own commit permission, row validation, stock
reconciliation, idempotency, atomicity, and success state. Completion names the
confirmed result and the next useful workflow.

### Responsive and accessible behavior

Use a one-column layout at narrow widths and compact card grids where space
allows. Keep labels, selection controls, issue actions, and primary controls
keyboard-operable with visible focus and touch-sized targets. Announce sheet
detection, validation count changes, and confirmed import status to assistive
technology. Keep error text next to the affected row/field and provide a
specific recovery action. Preserve source-row identity when edits reorder or
filter the issue list.

Reviewed Apple HIG Layout (progressive disclosure and adaptability),
Accessibility (labels, focus, and non-color status), Entering Data (pre-fill,
choice controls, and immediate validation), Feedback (accurate status), and
Writing (plain language and field-adjacent errors). Applied the local
`/ui-ux-pro-max` guidance for inline validation, readable responsive cards,
keyboard access, touch targets, and issue-specific feedback. These are web
translations; no Apple-platform conformance is claimed.

## Tasks

- [ ] Replace the visible Setup → Review → Confirm stepper with Upload → Check
      Data → Import while preserving saved-batch resume and back navigation.
- [ ] Add detected-purpose sheet cards, data-row counts, import selection, and
      plain-language overlap warnings with blocking reconciliation rules.
- [ ] Refine automatic column matching so only missing, ambiguous, or
      conflicting matches need attention; preserve user-confirmed choices.
- [ ] Keep Customer Item Code separate from internal Item Code in inference,
      matching, validation, and item enrollment.
- [ ] Add server-persisted inline correction and explicit exclusion paths that
      retain raw source evidence and re-run all relevant validation.
- [ ] Support committing ready rows while preserving excluded/unresolved
      evidence, with explicit counts and server-side blockers for integrity,
      duplicate stock, unsafe location, and reconciliation issues.
- [ ] Embed the existing opening inventory Palletize/count/reconciliation
      requirement inside Import without removing any gate.
- [ ] Update migration UI and action tests, overlap/customer-code fixtures,
      authorization/rollback coverage, and Playwright workflow coverage.
- [ ] Review the updated flow against approved Spec 24 and owning Specs 01,
      04, 07, 08, and 10 contracts before implementation completion.

## Acceptance criteria

- An operator can upload, select data groups, correct issues, and import through
  only the three visible steps without losing staged progress.
- Expected sheets are detected and shown with their purpose and data-row count;
  uncertain purposes remain visibly unconfirmed.
- Automatic column matches are not presented as an overwhelming full mapping
  form; only unresolved or conflicting matches require attention.
- A Customer Item Code never silently becomes an internal Item Code or creates
  a duplicate material record.
- Known Inventory/IN/OUT or opening/history overlap cannot be imported twice.
- Inline edits and explicit exclusions retain source evidence, actor/time, and
  correct source-row references.
- Ready-only import excludes only explicitly acknowledged, non-blocking rows;
  all hard integrity and reconciliation guards still prevent unsafe commits.
- Opening inventory cannot commit until required counts, pallets, locations,
  and reconciliation are complete.
- Existing authorization, database validation, idempotency, audit, and atomic
  rollback behavior remains effective.

## Approval

- Technical Lead: System — approved 2026-12-21 after review of data integrity,
  authorization, provenance, reconciliation, and rollback gates.
- Product/Operations Lead: User — approved by “implement the draft,”
  2026-12-21.

# Amendment — Import-Type Hub and Five-Step Migration Workflow

Status: Approved — Product Owner and Technical Lead, 2026-12-23.

This amendment supersedes the visible Receiving-style stage sequence in
`amendment-receiving-style-guided-wizard.md`. Its existing authorization,
staging, validation, source provenance, historical-import, reconciliation,
opening-stock, palletization, audit, idempotency, and transaction safeguards
remain binding. Canonical data ownership stays with Specs 01, 04, 06, 07, 08,
12, and 13.

## Requirements

1. Data Management SHALL expose a Data Migration hub with independent entry
   cards for Organizations, Items, Incoming history, Outgoing history, and
   Opening Inventory, plus searchable, paginated Migration History.
2. Selecting a card SHALL open one focused import flow for that type. The
   operator SHALL select an organization for every non-organization type;
   source content may suggest but SHALL NOT silently assign organization,
   inventory model, treatment, dates, or item identity.
3. The flow SHALL use five steps: Upload File, Select Worksheet, Column
   Mapping, Preview & Validation, and Confirm Import. CSV omits worksheet
   selection. Excel discovery SHALL support `.xls` and `.xlsx`; all uploads
   retain file validation, limits, and drag/drop plus file-picker access.
4. Preview, mapping, row correction, exclusions, and mapping-template
   suggestions SHALL reuse the current staged migration and canonical
   validation path. Templates are scoped by organization, import type, and
   worksheet/header structure, and are revalidated against each workbook.
5. Mapping SHALL expose required/optional system fields, source samples,
   automatic suggestions, unmapped required counts, and direct navigation to
   unresolved fields. The operator may leave irrelevant columns unmapped.
   Missing identity, date, quantity, owner/counterparty, lot, location, or
   conversion data SHALL never be invented.
6. Before commit, the server SHALL report valid, duplicate, excluded, and
   unresolved rows and quantity totals. Operators may correct or exclude
   rows, inspect duplicates, resolve existing master references, and download
   an exception report. Enrollment shortcuts SHALL use existing permissions
   and canonical enrollment actions.
7. Confirm SHALL display organization, type, worksheet, final row counts,
   quantity totals, and the effect on canonical records. Require explicit
   confirmation and a stable unique batch identity. Retries SHALL be
   idempotent; a failed canonical commit SHALL not partially write data.
8. Organizations and Items SHALL use existing uniqueness and enrollment
   rules. Existing records SHALL never be overwritten implicitly; explicit
   updates require a preview, field-level diff, and confirmation.
9. Incoming and Outgoing imports SHALL use only approved historical contracts.
   They SHALL remain historical and excluded from active WRR, pick, dispatch,
   and approval queues. Opening Inventory SHALL require a cut-off date and
   original receiving date. A row without a receiving date SHALL remain
   unresolved until the operator provides the verified source date or excludes
   the row; the migration date SHALL NOT be substituted. Opening stock remains
   palletization-pending until real physical pallet grouping is confirmed.
10. Migration History SHALL identify batch, organization, type, file, sheet,
    row totals, importer, time, status, and available details/reports. It may
    expose rollback eligibility and blockers; it SHALL NOT offer unrestricted
    deletion or rollback.
11. Existing transactions, pallet/QR records, inventory, and source evidence
    SHALL not be overwritten or deleted by development or migration retries.

## Product Owner approval

The user explicitly approved the import-type hub and five-step workflow on
2026-12-23, superseding the previously approved visible workflow.

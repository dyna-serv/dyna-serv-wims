# Design — Import-Type Hub and Five-Step Migration Workflow

Status: Approved — Product Owner and Technical Lead, 2026-12-23.

## Dependencies and schema ownership

Depends on Specs 01, 02, 04, 06, 07, 08, 12, and 13. Existing migration-owned
tables remain `migration_batches`, `migration_sheet_scopes`,
`migration_source_rows`, `migration_exceptions`, and `migration_matches`.
Add a constrained import type to each batch/scope and allow a null
`organization_party_id` and `flow_type` may be null only for an Organizations
master-data or archive-only scope. All other scope types retain a required,
validated organization and model reference. Existing
batch history defaults safely to its current multi-scope behavior. The forward
schema migration is additive and does not rewrite canonical records.
Canonical tables remain owned by their feature specs. Do not create parallel
party, item, receiving, outgoing, inventory, or dispatch ledgers.

## Flow

The `/migration` landing surface lives inside the Data Management navigation
and shows five compact import cards followed by the batch history table. Each
card enters `/migration/new?type=…`; a route validates the type and provides a
focused wizard. Upload and server-side discovery retain the immutable source
file. Spreadsheet-only worksheet choice is omitted for CSV. Header suggestions
remain advisory; operators may choose a different header row and explicit
first/last data rows, retained on the staged scope. Mapping and corrections persist through existing staged rows
and scopes. Preview totals come from server validation. Confirm submits only
reviewed ready rows to the owning canonical transaction contract. Historical
incoming/outgoing data remains historical; opening balances remain pending
physical pallet verification.

Mapping templates reuse reviewed `migration_sheet_scopes.column_mappings`
only when organization, import type, sheet/header signature, and target fields
match. Suggestions are rechecked before applying and are never authorization
to stage or commit. Where a durable signature cannot be proven, do not reuse a
template.

Migration history reads committed and staged batch records from the existing
database. Search and pagination operate server-side. Exception downloads are
generated from persisted validation results, not client-calculated values.
Rollback remains a read-only eligibility review until every affected owning
spec approves a safe rollback command.

## UI

Use the established Data Management office surface, Dyna-Serv tokens, compact
tables, visible focus, readable status text, and responsive wrapping. Keep
workflows in-page rather than modal. Use five clear steps, one primary action,
and preserved Back navigation. Upload accepts drop and picker input. Status
must describe confirmed outcomes only. Reviewed Apple HIG Layout, Accessibility,
Entering Data, Feedback, and Navigation, applying the relevant guidance as
accessible web patterns. `impeccable` Operate guidance applied: progressive
disclosure, compact task focus, inline recovery, and preserved progress.

## Approval

Product Owner: User, explicit approval in conversation, 2026-12-23.
Technical Lead: System, contract review against Specs 01/04/06/07/08 and
existing staging, audit, RLS, historical, reconciliation, and palletization
boundaries, 2026-12-23.

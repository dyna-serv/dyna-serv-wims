# One-Time Data Migration and Simulation Seeding - Design

Status: Approved

## Approved palletization timing amendment

The approved [deferred opening-stock palletization amendment](amendment-deferred-opening-palletization.md)
supersedes pre-commit pallet building. Migration commits reviewed item/lot
quantities and exact locations first. Pending stock is visible in inventory,
but not available to pallet-based operations. A separate post-commit builder
confirms physical contents, creates pallets and allocations, and activates
only the built quantities. Grouping by location is a suggestion only.

## Approved amendment status

The approved
[amendment-multi-organization-history-and-ux.md](amendment-multi-organization-history-and-ux.md)
supersedes conflicting UBoT-only and reference-only historical clauses in
this design. Required Specs 01, 04, 07, and 08 historical-import contract
amendments are approved and linked from their parent specs. Spec 10 documents
are not synthesized by the approved ledger-only history contract.

The approved [Receiving-style guided wizard amendment](amendment-receiving-style-guided-wizard.md)
owns the current operator UX. It supersedes the visible three-step flow with
Receiving-style progress, automatic organization/material/movement/billing
detection, sheet-specific mapping, and progressive disclosure. Opening pallet
counts, location checks, and manifest reconciliation remain required in Review
& Import. Unsupported billing data remains linked source evidence.

The approved [field-based automatic detection amendment](amendment-field-based-automatic-detection.md)
supersedes only that amendment's sheet-card presentation. The current UI shows
compact required-field mapping rows, expands unresolved fields, and exposes
sheet/column selection only for manual changes. Existing detection and backend
integrity contracts remain in effect.

## Confirmed Initial Profile Decisions

The first simulation seed is for UBoT Incorporated Limited under the VMI
inventory model. The opening-balance date is `2026-10-09`, the latest date in
the supplied workbook. `Location Matrix` is the authoritative opening-stock
source. `Inventory` is a reconciliation report only and does not enroll items;
item enrollment comes from `CODES`. `RCV` is modeled as a temporary
receiving/holding location. Unmatched records remain in review until resolved.
`Rates` is included for billing simulation. Historical movement and billing
ledgers remain reference evidence for the initial seed.

The initial seed is intentionally a current-state migration, not a historical
replay. The full workbook remains attached to the batch for traceability, while
only the canonical master data, opening balances, and approved rates become
live simulation data.

## Dependencies

Depends on `01-core-data-model` for `parties`, `party_roles`, `items`,
`locations`, `lots`, `lot_location_balances`, and `inventory_transactions`;
`02-rbac-roles` for administrator authorization and capability vocabulary;
`04-services-and-infrastructure` for upload storage, server actions, audit, and
transaction boundaries; `06-party-and-item-enrollment` for master-data rules;
`07-incoming-receiving` and `08-outgoing-withdrawal-and-two-stage-commitment`
for the meaning of receiving and withdrawal records; and `12-vmi-billing` and
`13-trading-orders-and-pricing` only when optional rates/contracts are seeded.

The migration does not redefine any dependent table. It writes through the
approved canonical ownership and inventory boundaries after review and commit.

## Architecture

```text
source workbook
    -> migration batch + immutable source file
    -> adapter discovery and raw staging
    -> normalized staging rows
    -> validation and match/review queue
    -> reconciliation report
    -> administrator approval
    -> one database transaction per committed import phase
    -> canonical WIMS records + migration audit events
```

The source file and staging records are evidence. Canonical WIMS tables remain
the operational source of truth after commit.

Opening stock is committed with a non-pickable pending state until a physical
Pallet Builder action is confirmed. The builder keeps exact source-row and
balance provenance, allows multiple physical pallets at distinct positions,
and conserves each item's lot quantity across built and still-pending amounts.
Its position grouping only narrows the search set; it does not establish
physical pallet contents.

## Adapter contract

An adapter profile contains:

- profile key and version;
- supported file type and workbook signature;
- sheet selectors;
- header-row selectors;
- source-to-canonical column mappings;
- normalization functions;
- reference matching rules;
- required-field rules; and
- reconciliation formulas and designated comparison sheets.

`ubot-vmi-v1` is the first profile. Its opening inventory authority is
`Location Matrix`; `Inventory` is a check source and `CODES` is the item
enrollment source. If a later workbook uses
different names, a new profile or profile version is added without changing the
canonical import commands.

## Staging model

The design requires migration-owned staging records for:

- `migration_batches` - organization, inventory model, profile, source-file
  metadata, status, opening date, and approval/commit references;
- `migration_source_files` - immutable stored source files and hashes;
- `migration_source_rows` - sheet, row, raw values, normalized values, and
  validation results;
- `migration_matches` - source values matched to canonical party, item,
  location, lot, or rate records; and
- `migration_exceptions` - blocking and non-blocking issues with resolution,
  actor, and timestamp.

Exact columns, foreign keys, RLS, retention, and migration numbering require
verification against `01`, `02`, and `04` during the approval pass. Staging is
not an alternate inventory ledger and must never be queried as available stock.

## Processing phases

### 1. Discover

Read workbook metadata, identify the adapter profile, list sheets, locate header
rows, and report unsupported or missing sheets. Discovery is read-only.

### 2. Stage

Store source rows with their raw values and source coordinates. Normalize dates,
numeric values, whitespace, and item codes while preserving raw values for audit.

### 3. Match and validate

Resolve references in dependency order: parties, items, locations, lots, then
opening balances. Matching by display name alone is insufficient when an
authorized canonical code or explicit mapping is available. Ambiguous matches
remain unresolved.

### 4. Reconcile

Compare the designated opening source to the workbook's check sheets. For the
UBoT workbook, `Location Matrix` is the stock input and `Inventory` is the
comparison. Derived ledgers are evidence only and do not override source
balances.

### 5. Approve and commit

An administrator approves the complete report and exceptions. The commit writes
master data first, then lots and opening balances, with idempotency keyed by
batch and source identity. A failure rolls back the canonical phase; the source
batch remains available for diagnosis.

## Canonical import order

1. Parties and party roles
2. Items and item classifications
3. Locations and capacity metadata
4. Lots and opening lot/location balances
5. Optional contracts and rates
6. Reference-only historical evidence

Historical `IN` and `OUT` data must not be used to create duplicate opening
stock. If historical movement import is later approved, it requires a separate
mode, source authority, and reconciliation plan.

The initial implementation SHALL not create live receiving, withdrawal, or
billing transaction rows from historical sheets. Those sheets are retained as
reference evidence and may be viewed or exported with the migration batch.

## Opening balance rules

Opening balances represent the state at one explicit date; they are not
pretended receiving documents. The implementation must use the core model's
approved transaction/event convention so that stock totals, location balances,
and audit history agree. Opening counts do not create fabricated physical
identities from aggregate quantities. The initial UBoT date is `2026-10-09`.
The post-commit Pallet Builder records only pallets that physically exist and
links each manifest to source rows. `RCV` balances are held as
temporary receiving/holding stock according to the approved location semantics,
not silently treated as ordinary storage.

## Security and operations

Only the approved administrator capability may upload, approve, commit, or
override a migration. Read access to source files and financial/rate data follows
existing party and reporting rules. Import commands must re-check authorization
server-side and must not rely on a client-only review screen.

## Testing strategy

- Unit tests for workbook discovery, header mapping, normalization, date and
  item-code preservation, duplicate detection, and reconciliation formulas.
- Fixture tests using the supplied workbook and a deliberately malformed copy.
- Real-Postgres tests for staging constraints, idempotency, rollback, canonical
  inserts, and inventory-total reconciliation.
- Authorization tests for upload, review, approval, commit, and override.
- Playwright coverage for dry-run preview, error review, approval, commit, and
  post-seed inventory verification.

## Superseded three-step UX review record

The former approved three-step Setup → Review → Confirm flow applied progressive
disclosure, a compact readiness/reconciliation summary, issue-first drilldown,
and one primary action per step. Relevant Apple Human Interface Guidelines
topics reviewed: Layout (visual hierarchy, progressive disclosure, adaptability),
Accessibility (clear labels and status, information not conveyed by color alone),
and Feedback (accurate progress and confirmed completion). Local impeccable
guidance reviewed: distill and operate; reduce simultaneous controls and
surface only the next useful decision while preserving access to detail. The
repository `/ui-ux-pro-max` skill was applied: UX search covered visible
keyboard focus, progress indicators, and inline error placement; Next.js search
covered server-side validation and authorization. These notes are retained as
history; the current layout and HIG review are recorded in
[amendment-receiving-style-guided-wizard.md](amendment-receiving-style-guided-wizard.md).
Apply all guidance as accessible web patterns; do not claim Apple-platform
conformance.

## AI mapping implementation review — 2026-12-21

The generic multi-organization mapper may request OpenRouter suggestions only
for columns left unclear by deterministic inference. The server sends bounded
neutral sheet labels, headers, detected roles, and value-shape summaries;
workbook rows, cell values, organization assignments, and source sheet names are
not included. Suggestions are stored
with provider/schema provenance and require an explicit accept/reject decision
before an accepted target is added to staging input. The deterministic parser,
role constraints, validators, reconciliation, and administrator commit remain
authoritative. The action fails closed unless `OPENROUTER_DATA_POLICY_APPROVED`
is explicitly true and the configured free-model provider is available.

The review controls consulted Apple HIG Buttons, Accessibility, and Feedback on
2026-12-20. Web translations use clear text labels, keyboard focus, touch-sized
targets, inline live status, and no modal interruption for per-column review.
Platform-only button treatments are not applied. Local impeccable Operate,
Harden, and craft-floor guidance was reviewed; the controls sit within each
sheet's progressive-disclosure section and provider failure leaves deterministic
mapping available.

## UI guidance reviewed for deferred Pallet Builder

Apple HIG Feedback, Search Fields, Searching, Accessibility, and Layout were
reviewed. The builder keeps pending status next to the stock it describes,
uses search to find contents within the selected position, and reserves
interruptive confirmation for the physical build action. These principles are
translated to accessible web patterns and do not claim Apple-platform
conformance. The local unslop skill was applied for quiet chrome, consistent
spacing, concise labels, and a single prominent build action.

## Operator-selected scope and item-code meaning

The approved [operator-selected sheet scope and item identifiers amendment](amendment-operator-selected-sheet-scope-and-item-identifiers.md)
requires a per-sheet setup stage before mapping. Organization, inventory model,
and treatment begin unset and are selected by the operator. Detection and AI
may suggest source-column mappings only; neither can override scope. Once
setup is complete, show a compact read-only scope summary while the operator
reviews field mappings. Keep date boundary controls beside only the treatments
that need them.

In field mapping, `Item Code` remains reviewable when its meaning depends on
model. VMI may map the customer's item code to WIMS `item_code`. Trading maps
the company DSGC identifier to WIMS `item_code`; a supplier source may also be
mapped to `supplier_item_code`, and only an explicit second mapping adopts it
as `dsgc_item_number`. `customer_item_code` is reserved for the end-customer's
identifier. The copy near these fields explains the distinctions without
adding a separate dialog or stage.

Apple HIG Layout, Accessibility, Entering Data, Labels, Feedback, and Design
Principles were reviewed for this change. Use labelled native controls,
progressive disclosure, visible focus, and inline missing-field feedback as
web patterns. No Apple-platform conformance is claimed.

## Sign-off

- Technical Lead: User / System, 2026-10-17
- Product/Operations Lead: User / System, 2026-10-17

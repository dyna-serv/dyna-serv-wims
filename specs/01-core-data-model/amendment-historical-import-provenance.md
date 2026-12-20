# Approved Amendment — Historical Import Provenance

Status: Approved — both sign-offs recorded in conversation 2026-12-20

## Purpose

Allow a migration batch to add supported legacy movements to canonical WIMS
history without representing the importer as the person who performed the
historical movement or implying workflow evidence that does not exist.

## Approved contract

- Every imported historical movement links to its migration batch and stable
  source identity (source file hash, sheet, row/key, and profile version).
- Keep the importing user and historical source performer as separate facts.
  The importing user is the actor for the import command/audit event. The
  source performer is recorded only when evidenced by the workbook or linked
  source document. Unknown legacy performer remains unassigned.
- Add an imported-history discriminator, migration batch/source-row references,
  `recorded_by_user_id`, source-performer status, counterparty reference, and
  `affects_current_stock` to canonical transaction history. Preserve any raw
  source-performer value only in admin-only `migration_source_rows.raw_data`,
  not in the generally readable transaction row.
  `performed_by_user_id` is nullable only for imported historical rows,
  enforced by a database check: ordinary operational transactions still
  require a performer. The importer is recorded separately and is never the
  historical performer by fallback. Unknown source performers remain
  unassigned; raw source performer values are admin-only evidence.
- Imported historical rows are immutable after commit. Corrections use a
  documented superseding/reversal record with source provenance; no in-place
  mutation or duplicate replay is permitted.
- Historical imports do not create physical pallet, carton, inspection,
  approval, price, or workflow identities unless independently evidenced.
- Scope is resolved at sheet/group and source-row level. A confirmed scope
  mapping identifies canonical organization party ID, inventory model, profile
  version and role, and date boundary; the batch may contain multiple scopes.
  Stable source identity also includes the source file hash, sheet, row/key,
  and the confirmed scope mapping. Idempotency keys include that source-row
  identity and scope; retry returns the original canonical result. Batch-level
  totals are derived from scoped records and never replace row-level scope.
- Snapshot-covered movements are ledger-only with `affects_current_stock =
  false`. A post-cutoff movement may affect current stock only when exact item,
  lot, location, quantity, model/owner, and counterparty facts are present and
  scoped reconciliation proves it is not included in the opening snapshot.
  Aggregate rows or rows missing item-scoped lot/location details remain
  evidence-only and have no canonical transaction or stock effect. Imported
  history is visible in ledgers with a `Historical` marker and excluded from
  active work queues.

## Implementation details

Use the status vocabulary `identified`, `unknown`, and `not_supplied`. Existing
operational rows retain their performer and current semantics when backfilled
as operational. Corrections are append-only linked reversals/supersessions with
actor, reason, timestamp, and source provenance.

## Approval

- Technical Lead: User/System — approved in conversation, 2026-12-20
- Product/Operations Lead: User/System — approved in conversation, 2026-12-20

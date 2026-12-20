# Approved Amendment — Historical Incoming Import

Status: Approved — both sign-offs recorded in conversation 2026-12-20

## Purpose

Define when source workbook evidence can become canonical historical incoming
records without claiming that current physical receiving actions occurred.

## Approved contract

- A historical incoming row may create a canonical historical receiving record
  only when the source proves scope, date, item, positive quantity/UOM, supplier
  or commercial party, inventory model, and item-scoped lot. Exact location is
  required only if the row changes current stock after the opening cutoff.
- A historical record must carry an explicit historical/imported marker and
  migration/source provenance. The importing administrator is the import
  actor; source performer is separate and remains unassigned when unknown.
  Historical records appear in incoming ledgers with a visible `Historical`
  marker and are excluded from active receiving queues and pending work.
- Historical import must not invent a WRR, inspection result, accepted
  disposition, physical pallet/manifest, location, carton identity, or actor.
  Current receiving and pallet workflows remain authoritative for new physical
  receipts.
- Aggregate historical quantities or rows missing required item, quantity,
  date, scope, counterparty, or item-scoped lot remain linked evidence-only and
  have zero canonical stock/transaction effect. Unknown location is allowed
  for ledger-only history; it blocks current-stock effects. Historical rows
  report only source-declared disposition; they do not establish current
  accepted/quarantined status.
- Any row missing facts required for canonical incoming history remains linked
  evidence-only and has zero canonical stock/transaction effect. Corrections
  after commit use append-only, linked superseding/reversal audit records; they
  never edit committed history in place.
- Opening balances and historical receipts must follow one explicit non-
  overlapping date-boundary strategy and reconcile by organization/model,
  counterparty, item, lot where known, and interval.
- Imported rows are immutable and idempotent by batch/source identity. Failed
  writes leave no partial canonical records.

## Implementation details

Historical records appear in the incoming ledger with a `Historical` marker
and never enter active receiving or inspection queues. Opening balances and
receipts use Spec 24's non-overlapping per-scope date boundary; only evidenced,
reconciled post-cutoff movements may change current stock.

## Approval

- Technical Lead: User/System — approved in conversation, 2026-12-20
- Product/Operations Lead: User/System — approved in conversation, 2026-12-20

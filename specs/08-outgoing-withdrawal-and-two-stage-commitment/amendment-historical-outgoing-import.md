# Approved Amendment — Historical Outgoing Import

Status: Approved — both sign-offs recorded in conversation 2026-12-20

## Purpose

Define when source workbook evidence can become canonical historical outgoing
records without asserting that WIMS commitment, picking, dispatch, approval,
or receipt steps occurred.

## Approved contract

- A historical outgoing row may create canonical historical outbound history
  only when evidence identifies scope, date, item, positive quantity/UOM,
  inventory model, commercial/customer party, physical recipient where
  applicable, and item-scoped lot. Exact location is required only if the row
  changes current stock after the opening cutoff.
- Any imported historical record must be marked historical/imported and retain
  migration batch/source identity. Importer attribution and source performer
  attribution remain separate; unknown source performers remain unassigned and
  are never replaced by the importer. Historical records appear in outgoing
  ledgers with a visible `Historical` marker and are excluded from active pick,
  commitment, dispatch, and approval queues.
- A row must not fabricate a `pick_list`, commitment, FIFO override approval,
  pick/dispatch event, acknowledgement receipt, price snapshot, recipient
  signature, location, lot allocation, or inventory decrement absent source
  evidence. The normal pick/dispatch workflow remains authoritative for new
  outbound work.
- Historical prices remain source evidence only and never generate current
  acknowledgement receipts or billing. Aggregate movements and rows missing
  required item, quantity, date, scope, counterparty, or lot remain linked
  evidence-only with no stock effect. Unknown location blocks current-stock
  effects but may remain visible as ledger-only history.
- Any row missing facts required for canonical outgoing history remains linked
  evidence-only with zero canonical stock/transaction effect. Corrections after
  commit use append-only, linked superseding/reversal audit records; they never
  edit committed history in place.
- Historical outbound rows and opening snapshots must have non-overlapping
  date boundaries and reconcile by organization/model, commercial party,
  recipient where applicable, item, lot/location where known, and interval.
- Imported rows are immutable and idempotent by batch/source identity; retries
  cannot create duplicate decrements or pick records.

## Implementation details

Historical source states such as partial, cancelled, or corrected remain
source-reported and do not synthesize workflow transitions. Historical rows
appear in outgoing ledgers with a `Historical` marker and stay out of active
pick, commitment, dispatch, and approval queues. Corrections after commit use
append-only linked superseding/reversal records with actor, reason, timestamp,
and source provenance. Only evidenced, reconciled post-cutoff movement may
change current stock.

## Approval

- Technical Lead: User/System — approved in conversation, 2026-12-20
- Product/Operations Lead: User/System — approved in conversation, 2026-12-20

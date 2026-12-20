# Approved Amendment — Historical Import Attribution

Status: Approved — both sign-offs recorded in conversation 2026-12-20

## Purpose

Separate accountability for importing legacy records from attribution of the
people and events described by legacy source data.

## Approved contract

- The authenticated user who stages, reviews, approves, or commits a batch is
  recorded as the actor for that migration command and its audit event.
- A source performer is historical source data, not the migration actor. Store
  it only when evidenced, retain the raw source value, and distinguish
  `identified`, `unknown`, and `not supplied` states. Unknown source performer
  stays unassigned. Never copy the importer into a historical performer field
  as a fallback.
- Each imported record retains immutable batch/source-file/sheet/row identity,
  profile version, normalization/mapping decisions, and canonical record IDs.
  Human mapping, exclusion, approval, and commit decisions retain actor and
  timestamp.
- Commit and retry remain atomic/idempotent by the migration contract. Audit
  events describe the import operation; they must not claim the historical
  movement was performed at import time.
- Imported history appears in ledgers with a visible `Historical` marker and
  is excluded from active operational queues. Incomplete rows lacking required
  facts remain evidence-only with zero canonical stock or transaction effect.
- Corrections are append-only: create a linked superseding/reversal record with
  actor, timestamp, reason, and source provenance; never edit committed history
  in place. Importer attribution remains on the batch and import audit events.
- Raw source-performer text is restricted to authorized migration
  administrators and follows the existing source-evidence retention policy.
  Default ledgers show performer status only, unless an authorized reviewer
  opens source evidence for resolution.

## Implementation details

Normalize historical dates according to the selected profile's declared
timezone/date semantics and preserve original raw values. The authenticated
session is authoritative for importer identity; clients cannot provide actor
IDs or widen organization/model scope. Import, review, exclusion, approval,
commit, and retry decisions remain auditable and idempotent.

## Approval

- Technical Lead: User/System — approved in conversation, 2026-12-20
- Product/Operations Lead: User/System — approved in conversation, 2026-12-20

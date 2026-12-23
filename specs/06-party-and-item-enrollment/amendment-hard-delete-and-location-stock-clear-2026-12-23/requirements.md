# Requirements amendment — hard delete and location stock clearing

Status: Approved

## Scope

This amendment defines hard deletion for unused Organization, Material, and
Location master records with the matching existing manage capability. It also
defines a Data Management action to begin stock reconciliation for inventory
assigned to a Location.

## Requirements

1. Hard deletion SHALL require the matching existing manage capability:
   `parties.manage`, `items.manage`, or `locations.manage`.
2. The server SHALL reject deletion if the target record has any dependent
   operational, financial, security, inventory, or audit reference. The UI
   SHALL show the blocking reference categories and retain the record.
3. Deletion SHALL never cascade to dependent records or remove inventory,
   generated documents, audit events, transaction rows, or history.
4. A Material with any lot, WRR line, pick-list line, inventory transaction,
   reservation, pallet content, or other operational reference SHALL not be
   hard-deleted.
5. An Organization with any role/relationship, Material assignment, WRR,
   pick-list, billing, user-scope, transaction, audit, or other dependent
   reference SHALL not be hard-deleted.
6. A Location with any balance, pallet allocation, movement, reservation,
   transfer, count, transaction, or other dependent reference SHALL not be
   hard-deleted.
7. “Clear Location Stock” SHALL begin the existing stock-count and
   reconciliation workflow for an authorized Location. It SHALL NOT directly
   delete balances or transaction history. Any approved quantity correction
   SHALL use the existing audited posting command.
8. The system SHALL require a reason and explicit confirmation before any
   eligible hard deletion. It SHALL record actor, time, entity type, stable
   entity identifier, and reason in the approved audit mechanism.
9. Existing deactivate and inventory adjustment paths SHALL remain available
   and SHALL continue preserving history.

## Acceptance criteria

- Eligible unreferenced records can be removed only by an authorized manager.
- Records with live or historical references remain intact and display why
  deletion is blocked.
- Clearing a Location opens reconciliation and creates no stock mutation until
  the existing count approval and posting rules are satisfied.
- Retried or concurrent delete requests cannot delete a newly referenced record.
- Tests prove foreign-key/reference checks, authorization, audit evidence,
  concurrency behavior, rollback, and no cascade deletion.

## Approval

Product Owner: User, explicit request to implement this amendment, 2026-12-23.
Technical/design approver: System after review of restrictive deletion eligibility and reconciliation-only stock clearing, 2026-12-23.

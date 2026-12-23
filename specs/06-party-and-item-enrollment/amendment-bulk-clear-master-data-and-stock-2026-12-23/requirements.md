# Requirements amendment — bulk clear Data Management records and current stock

Status: Approved

## Scope

Add section-level bulk clear actions to Data Management for Organizations,
Materials, Locations, and current location stock. Bulk actions operate on the
full entity set, not the current page or search results.

## Requirements

1. An authorized manager SHALL be able to start a section-level Clear All for
   Organizations, Materials, or Locations. It SHALL require a reason and
   explicit confirmation before submission.
2. Each master-data clear SHALL be atomic and all-or-nothing. If any target
   record has any operational, inventory, security, transaction, document,
   count, or audit reference, no record in that entity set SHALL be deleted.
   The response SHALL identify blocked records and reference categories.
3. Eligible bulk deletion SHALL use the existing manage capability, recheck
   references under one RLS transaction, preserve permanent audit/history, and
   never cascade or delete dependent records.
4. An authorized inventory manager SHALL be able to clear current stock
   balance records across all Locations. This action SHALL require a reason
   and explicit confirmation and SHALL be all-or-nothing.
5. Current-stock clearing SHALL be refused if any balance is committed,
   referenced by a cycle count or commitment, represented by live pallet
   content/allocation, or otherwise referenced by a child record. It SHALL
   not delete lots, pallet QR records, audit history, or inventory transaction
   rows. Deleted balance quantities and identities SHALL be captured in the
   approved permanent audit mechanism in the same transaction.
6. The server SHALL revalidate permissions, complete target scope, references,
   and current quantity under transaction locks. A stale or conflicting clear
   SHALL leave every target record unchanged.
7. On success, the page SHALL report the confirmed count cleared. On failure,
   it SHALL explain that no records changed and offer a concrete recovery
   action.

## Approval

Product Owner: User, explicit request for all-or-nothing section-level clears
and direct deletion of current stock records, 2026-12-23.
Technical/design approver: System after review of RLS transaction, foreign-key,
reservation, pallet-tracking, and permanent-audit safeguards, 2026-12-23.

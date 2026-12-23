# Design amendment — hard delete and location stock clearing

Status: Approved

## Dependencies

This proposal depends on `01-core-data-model`, `02-rbac-roles`,
`06-party-and-item-enrollment`, and `26-stock-count-and-reconciliation`.
It touches `parties`, `party_roles`, `party_flow_relationships`, `items`,
`item_categories`, `locations`, `lots`, `wrr_items`, `wrr_documents`,
`lot_location_balances`, `inventory_transactions`, `pick_lists`,
`pick_list_items`, `inventory_commitments`, pallet and transfer records,
`user_party_scopes`, and permanent `audit_log` records.

## Deletion contract

Deletion is eligible only when a target has no dependent row in any owning
domain. The server performs the eligibility query and delete inside one
transaction, locks the target, and relies on restrictive foreign keys as the
final guard. It does not cascade, anonymize, or erase history. A failed
eligibility check returns stable blocker categories for display. Revalidation
inside the transaction prevents a stale UI check from racing a new reference.

The Location Stock action creates or opens an existing authorized cycle-count
session for that Location. It does not set balances to zero. The count workflow
owns recount, approval, adjustment posting, transaction recording, and audit.
After any stock is reconciled, the Location remains undeletable when historical
references still exist.

No client-side control is authoritative for eligibility or authorization.

## UI

Data Management Organization and Material list rows gain a secondary
Delete action when the user has the relevant manage capability. The action
opens a confirmation dialog that names the record and reason requirement.
A server-confirmed reference conflict leaves the record unchanged and presents
the blocker categories.

Location rows and detail views gain a “Clear Location Stock” action that opens
the existing stock-count/reconciliation flow for the selected Location. The
action is unavailable without the existing count capability or when another
active count session prevents a new session. No direct “delete inventory”
command is introduced.

The implemented confirmation is a responsive, keyboard-operable dialog with a
required reason, explicit permanent-delete submission, and server-returned
blocker categories. “Clear Location Stock” invokes the existing cycle-count
server action and is shown only to users with `cycle_count.create`. HIG topics
reviewed: Entering Data, Alerts, Action Sheets, and Feedback. These topics are
applied as web patterns for clear labels, deliberate destructive confirmation,
actionable error feedback, and responsive presentation; Apple-only controls
are not copied. The local `/ui-ux-pro-max` guidance was also reviewed for
accessibility, focus, touch targets, layout, and form feedback.

## Verification

Use existing server-side authorization and count/reconciliation commands.
Add tests for eligible and blocked records, each capability, concurrent
reference insertion, transaction rollback, permanent history preservation,
and Location count navigation. Confirm no existing inventory, receipt, pick,
dispatch, transfer, or audit record is modified or deleted.

## Approval

Product Owner: User, explicit request to implement this amendment, 2026-12-23.
Technical/design approver: System after review of restrictive deletion eligibility and reconciliation-only stock clearing, 2026-12-23.

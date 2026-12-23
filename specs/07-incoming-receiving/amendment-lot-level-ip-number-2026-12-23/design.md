# Lot-Level Import Permit Number — Design

Status: Approved — Product/Operations Lead and Technical Lead, 2026-12-23.

## Scope and dependencies

This is a focused amendment to Spec 07. It depends on `01-core-data-model`,
`02-rbac-roles`, `04-audit-logging`, and the existing Spec 07 Receiving
contracts. It touches `wrr_items`, `lots`, `inventory_transactions` only for
read context, and `audit_log`. Use the existing `lots.ip_number` field as the
canonical post-receiving value; add nullable `wrr_items.ip_number` so each
expected lot can carry a permit number before receiving. Keep the legacy WRR
header column readable for existing records, but stop presenting or writing it
for new WRRs. Do not migrate old header values onto every line automatically.

## Stage 1 receiving and lot creation

New WRR does not show an IP control. On every Stage 1 pallet content row, show
an optional IP Number input immediately below Lot Number. Initialize it from
the WRR line's existing `ip_number` when present, allowing the receiver to
confirm or correct it without changing the source WRR value. Store the
normalized value on `receiving_pallet_draft_contents.ip_number` so saving,
resuming/editing, idempotent retry, and splitting a draft preserve it. Lot
creation reads the saved pallet content value into canonical `lots.ip_number`;
a blank value stays null. Editing an IP value does not create a stock
transaction. Keep the existing Incoming Ledger update path available.

## Incoming Ledger edit

Add a per-row Edit IP action to the Incoming Ledger. Open a compact accessible
dialog showing item, lot, WRR, current value, and a single IP field. Submit to
a server action guarded by the existing Receiving ledger permission. Lock the
target lot, verify the received lot is unambiguous, update only `lots.ip_number`
and `updated_at`, and append the required audit record in the same transaction.
Use optimistic expected-current-value checking to reject stale edits. Revalidate
the ledger/detail paths after a confirmed write.

## UI and feedback

Retain the current Receiving design system and four-step workflow. Use the
existing card, label, input, and dialog patterns with mobile-sized controls.
Use the repository's mobile-first form, label, input, and feedback patterns.
For future UI redesigns, review relevant Apple HIG guidance alongside the
repository UI/UX design plan, error-message guide, and `/ui-ux-pro-max` skill;
record the guidance reviewed.

## Verification

Add focused tests for draft parse/restore, line-level propagation to lots,
ledger permission, stale edits, audit atomicity, and unchanged inventory
quantities. Verify the DB update and audit transaction against disposable real
Postgres before marking database tasks complete.

## Sign-off

- Product/Operations Lead: User, approved in conversation, 2026-12-23.
- Technical Lead: System, approved in conversation, 2026-12-23.

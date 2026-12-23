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

## New WRR and receiving

Remove the header IP control and leave MAWB / MBL unchanged. Show an optional
IP Number input immediately below Lot Number on each New WRR line. Keep the
existing hidden `line_N_ipNumber` form value synchronized with the visible
controlled input so create and draft-save actions receive the current value.
Draft restore and CIPL import already populate the same line state. Keep the
existing WRR edit and Incoming Ledger update paths available. Receiving copies
the line value to its canonical lot; a blank value stays null. Editing an IP
value does not create a stock transaction.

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
For a future UI implementation, review Apple HIG Forms, Modality, Feedback,
Accessibility, and Layout topics alongside the repository UI/UX design plan,
error-message guide, and `/ui-ux-pro-max` skill; record the guidance reviewed.

## Verification

Add focused tests for draft parse/restore, line-level propagation to lots,
ledger permission, stale edits, audit atomicity, and unchanged inventory
quantities. Verify the DB update and audit transaction against disposable real
Postgres before marking database tasks complete.

## Sign-off

- Product/Operations Lead: User, approved in conversation, 2026-12-23.
- Technical Lead: System, approved in conversation, 2026-12-23.

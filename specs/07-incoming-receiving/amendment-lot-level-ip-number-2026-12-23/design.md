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

New WRR shows an optional IP Number in Header Information and saves it on the
WRR document. Apply a nonblank header value to every WRR line as its initial
receiving value. On every Stage 1 pallet content row, show the existing
optional IP Number input immediately below Lot Number. Initialize it from the
WRR line's IP Number, allowing the receiver to confirm or correct it without
changing the WRR source value. A WRR uses one shared IP Number. When a saved
pallet content has a nonblank IP Number, use the most recently saved value to
prefill rows on subsequently built pallets in that WRR. Within the current
pallet, changing one IP input updates every content row to keep the shared
value consistent. Keep the value on pallet contents so saving, resuming/editing,
idempotent retry, and splitting a draft preserve it. Lot creation reads the
saved pallet content value into canonical `lots.ip_number`; a blank value
stays null. Editing an IP value does not create a stock transaction. Keep the
existing Incoming Ledger update path available.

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

## Approved revision — optional WRR header field (2026-12-26)

The optional New WRR header value is the source for the existing Stage 1
per-lot defaults. Stage 1 remains editable, and later lot-level Incoming
Ledger correction remains available. No other receiving behavior changes.

- Product/Operations Lead: User, explicit instruction in conversation,
  2026-12-26.
- Technical Lead: System, standing approval convention, 2026-12-26.

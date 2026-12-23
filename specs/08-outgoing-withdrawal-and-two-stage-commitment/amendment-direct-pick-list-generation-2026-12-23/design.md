# Design amendment — direct Pick List generation from the draft

Status: Approved

## Dependencies

Depends on the Approved `08-outgoing-withdrawal-and-two-stage-commitment`
requirements/design/tasks and `00-steering/ui-ux-design-plan.md`,
`error-message-writing-guide.md`, and `revision-log.md`. Existing tables and
commands remain authoritative: `parties`, `items`, `lots`,
`lot_location_balances`, `inventory_commitments`, `pick_lists`, and
`pick_list_items`.

## Interaction

Remove the extra `Review Pick List` state transition. Keep every editable
line and the two allocation cards visible in the draft. Render required
expiry acknowledgements and any other pre-commitment confirmation inline
before the primary action. The action label is `Generate Pick List`; it
submits the current complete draft to the existing `createPickList` action.

The current line form is the review surface: users can inspect all lines and
allocation details before submitting. Existing blockers remain visible, and
the primary action remains disabled while a client-visible blocker exists.
The submission uses the current request version/idempotency contract and
does not reuse stale review state. The server remains authoritative for every
precondition and atomically commits every line or none.

On confirmed success, retain the existing redirect to the Pick List queue and
its newly-created-list confirmation. On failure, leave the draft values in
place and show the canonical, recoverable validation message. No schema,
reservation, picking, dispatch, pallet, or document contract changes.

## HIG review

Reviewed Apple HIG Layout, Typography, Accessibility, Controls, and Feedback.
Apply relevant web patterns: keep the complete draft readable, make the
primary action and unresolved blockers easy to identify, preserve keyboard
and touch access, adapt the line cards at narrow widths, and announce server
results. Do not claim Apple-platform conformance. Local `/ui-ux-pro-max`
guidance is also required for final UI review.

## Approval

Product Owner: User, explicit request to replace the separate review step with
direct generation, 2026-12-23.
Technical/design approver: System after review of existing atomic commitment,
visible draft review, and server-side validation boundaries, 2026-12-23.

# Tasks amendment — direct Pick List generation from the draft

Status: Approved

## Implementation

- [x] Remove the separate review-only state and use one direct `Generate Pick
  List` action from the visible editable draft.
- [x] Keep expiry acknowledgements and all required confirmations inline before
  generation; preserve every existing blocker and unresolved mapping state.
- [x] Submit to the existing atomic `createPickList` action and return to the
  Pick List queue after confirmed generation.
- [x] Preserve entered draft values and show canonical recoverable feedback on
  server validation failure.
- [x] Confirm the existing server action remains the only reservation and
  inventory-write boundary; those writes occur only after submission.
- [x] Record Apple HIG Layout, Typography, Accessibility, Controls, and
  Feedback guidance in the revision log after implementation.

Verification note (2026-12-23): TypeScript and `git diff --check` passed.
The server commit action remains unchanged; reservation occurs only after
direct form submission. Automated tests were not run in this pass.

## Sign-off

Product Owner: User, 2026-12-23.
Technical/design approver: System, 2026-12-23.

# Lot-Level Import Permit Number — Tasks

Status: Draft — Product/Operations and Technical approval required.

- [ ] Approve requirements, design, and tasks together.
- [ ] Add nullable WRR line IP storage and schema tests; preserve old WRR
  header values without automatic reassignment.
- [ ] Remove New WRR header IP input and add the optional line field below Lot
  Number, preserving draft, import, and edit behavior.
- [ ] Copy the WRR line IP value to the canonical lot during receiving.
- [ ] Add authorized Incoming Ledger IP edit dialog and atomic audit-backed
  server action with stale-value protection.
- [ ] Show current lot IP in Incoming Ledger and applicable lot details.
- [ ] Review all user-facing states against the error-message writing guide.
- [ ] Review the UI against Apple HIG Forms, Modality, Feedback, Accessibility,
  and Layout; record the topics reviewed and apply `/ui-ux-pro-max` guidance.
- [ ] Run TypeScript, focused tests, `git diff --check`, and responsive UI
  review.
- [ ] Verify schema, authorization, stale edit, audit atomicity, and unchanged
  inventory quantities in disposable real Postgres.

## Sign-off

- Product/Operations Lead: Pending.
- Technical Lead: Pending.

# Lot-Level Import Permit Number — Tasks

Status: Approved — Product/Operations Lead and Technical Lead, 2026-12-23.

- [x] Approve requirements, design, and tasks together.
- [x] Add nullable WRR line IP storage and schema tests; preserve old WRR
  header values without automatic reassignment.
- [x] Remove New WRR header IP input. **Product Owner revision, 2026-12-23:**
  remove the editable per-line IP field from New WRR while preserving existing
  per-line storage and draft values for receiving, plus existing WRR edit and
  Incoming Ledger update behavior.
- [x] Copy the WRR line IP value to the canonical lot during receiving.
- [x] Add authorized Incoming Ledger IP edit dialog and atomic audit-backed
  server action with stale-value protection.
- [x] Show current lot IP in Incoming Ledger and applicable lot details.
- [x] Review user-facing states against the error-message writing guide.
- [x] Review the UI against Apple HIG Forms, Modality, Feedback, Accessibility,
  and Layout; record the topics reviewed and apply `/ui-ux-pro-max` guidance.
- [x] Run TypeScript, focused schema/validation tests, and `git diff --check`.
- [ ] Complete responsive UI review and verify authorization, stale edit,
  audit atomicity, schema migration, and unchanged inventory quantities in
  disposable real Postgres.
- [ ] Verify schema, authorization, stale edit, audit atomicity, and unchanged
  inventory quantities in disposable real Postgres.

## Sign-off

- Product/Operations Lead: User, approved in conversation, 2026-12-23.
- Technical Lead: System, approved in conversation, 2026-12-23.

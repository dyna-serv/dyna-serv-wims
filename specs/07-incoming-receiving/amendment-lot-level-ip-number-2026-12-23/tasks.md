# Lot-Level Import Permit Number — Tasks

Status: Approved — Product/Operations Lead and Technical Lead, 2026-12-23.

- [x] Approve requirements, design, and tasks together.
- [x] Add nullable WRR line IP storage and schema tests; preserve old WRR
  header values without automatic reassignment.
- [x] Remove New WRR header IP input and retain the WRR line IP storage for
  source/import compatibility.
- [x] Show an optional Stage 1 IP Number input below Lot Number, seeded from
  the WRR value when present.
- [x] Persist Stage 1 IP values through draft save/edit/retry/split and copy
  the saved value to the canonical lot.
- [x] Verify blank Stage 1 IP remains valid and creates a lot with a null IP.
- [x] Add authorized Incoming Ledger IP edit dialog and atomic audit-backed
  server action with stale-value protection.
- [x] Show current lot IP in Incoming Ledger and applicable lot details.
- [x] Review user-facing states against the error-message writing guide.
- [x] Prior UI review against Apple HIG Forms, Modality, Feedback,
  Accessibility, and Layout is recorded in the revision log.
- [x] Run TypeScript, focused schema/validation tests, and `git diff --check`.
- [ ] Complete responsive UI review and verify authorization, stale edit,
  audit atomicity, and unchanged inventory quantities in disposable real
  Postgres. Stage 1 IP column presence was verified in the configured database.
- [ ] Verify schema, authorization, stale edit, audit atomicity, and unchanged
  inventory quantities in disposable real Postgres.

## Sign-off

- Product/Operations Lead: User, approved in conversation, 2026-12-23.
- Product/Operations Lead revision: User, explicit instruction in conversation
  moving the input to Stage 1 pallet grouping, 2026-12-23.
- Technical Lead: System, standing approval after spec reconciliation,
  2026-12-23.

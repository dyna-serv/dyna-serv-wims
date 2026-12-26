# Lot-Level Import Permit Number — Tasks

Status: Approved — Product/Operations Lead and Technical Lead, 2026-12-23.

- [x] Approve requirements, design, and tasks together.
- [x] Add nullable WRR line IP storage and schema tests; preserve old WRR
  header values without automatic reassignment.
- [x] Original 2026-12-23 decision removed the New WRR header IP input; this
  was superseded by the 2026-12-26 approved revision below.
- [x] Show an optional Stage 1 IP Number input below Lot Number, seeded from
  the WRR value when present.
- [x] Carry the latest saved nonblank Stage 1 IP Number forward as the initial
      value when building another pallet in the same WRR.
- [x] Keep one shared IP Number across every content row on a pallet.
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
- Product/Operations Lead revision: User, explicit instruction in conversation
  that one IP Number is shared across all pallets in a WRR, 2026-12-26.
- Technical Lead: System, standing approval after spec reconciliation,
  2026-12-23.

## Approved revision — optional WRR header field (2026-12-26)

- [x] Restore IP Number to New WRR Header Information as an optional field.
- [x] Save its value on the WRR and apply it to WRR lines as the initial
      Stage 1 value; retain editable per-lot Stage 1 and Incoming Ledger use.
- [x] Keep blank input valid and preserve existing lot creation and correction
      behavior.
- [x] Product/Operations Lead approval — User, explicit instruction,
      2026-12-26.
- [x] Technical approval — System standing approval convention, 2026-12-26.

# Tasks — Import-Type Hub and Five-Step Migration Workflow

Status: Approved — Product Owner and Technical Lead, 2026-12-23.

- [x] Add Data Management navigation and the five import-type cards.
- [x] Implement focused type-specific upload and worksheet selection, including
  drag/drop, CSV handling, previews, header selection, and row boundaries.
- [x] Implement required/optional mapping rows, suggestions, samples, templates,
  unmapped indicators, and source-field navigation.
- [x] Implement server-backed preview filters, corrections, exclusions,
  duplicate review, missing-master enrollment, and exception reports.
- [x] Implement reviewed explicit confirmation, idempotent batches, typed
  history, server search/pagination, and read-only rollback eligibility.
- [x] Reuse canonical organization/item and historical inventory contracts;
  verify ownership, FIFO dates, cut-off boundaries, and pending palletization.
- [ ] Verify authorization and transaction isolation for each import type in
  real Postgres.
- [x] Run TypeScript, review responsive UI states, and add/update focused
  migration contract tests.
- [ ] Run real-Postgres verification for migration writes, constraints,
  idempotency, and transaction isolation.
- [x] Review current Apple HIG Layout, Accessibility, Entering Data, Feedback,
  and Navigation and record design guidance.

## Sign-off

Product Owner: User, explicit approval in conversation, 2026-12-23.
Technical Lead: System, design and contract review, 2026-12-23.

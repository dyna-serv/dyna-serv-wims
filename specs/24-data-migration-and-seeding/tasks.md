# One-Time Data Migration and Simulation Seeding - Tasks

Status: Approved

## Approved amendment gate

The existing approved tasks below describe the UBoT/current-state baseline.
Conflicting history/reference-only tasks are superseded by the approved
[amendment-multi-organization-history-and-ux.md](amendment-multi-organization-history-and-ux.md).
The required canonical data-contract amendments in Specs 01, 04, 07, and 08
are approved and linked from their parent specs. No Spec 10 amendment is needed
because imported history does not synthesize pick lists or acknowledgement
receipts. Existing approval records below remain unchanged and apply to the
original baseline.

No migration schema, importer, route, server action, or application code may be
implemented until `requirements.md`, `design.md`, and this file are Approved
with both sign-offs. This feature is intentionally a one-time migration and
simulation-seeding capability, not a live legacy synchronization service.

## Confirmed Initial Decisions

- [x] Organization is UBoT Incorporated Limited.
- [x] Inventory model is VMI/vendor-owned inventory.
- [x] Opening date is `2026-10-09`.
- [x] `Location Matrix` is authoritative for opening inventory.
- [x] `Inventory` is reconciliation-only; `CODES` supplies item enrollment.
- [x] `RCV` is a temporary receiving/holding location.
- [x] Incomplete or unmatched records go to a review queue before commit.
- [x] `Rates` is included for billing simulation.
- [x] Historical movement and billing ledgers are reference-only initially.
- [x] End-customers remain linked to stock where applicable and are excluded
      from billing.
- [x] Initial migration uses current-state opening stock rather than a full
      historical replay.

## Sign-off

- Technical Lead: User / System, 2026-10-17
- Product/Operations Lead: User / System, 2026-10-17

## Task Group A - Contract and fixture

- [x] Confirm the canonical opening-balance date for the supplied workbook.
- [x] Confirm the organization and inventory model represented by the workbook.
- [x] Confirm `Location Matrix` as the UBoT opening-stock authority and
      `Inventory` as its reconciliation source.
- [ ] Preserve the supplied workbook as a versioned, test-only fixture without
      modifying the original file.
- [x] Record decisions for unknown owners, missing lot fields, `RCV` location
      semantics, and item-code scientific notation.

## Task Group B - Staging and batch model

- [ ] Define and review migration batch, source file, source row, match, and
      exception tables against `01`, `02`, and `04`.
- [ ] Define batch states, import-phase boundaries, idempotency keys, and
      rollback behavior.
- [ ] Define source-file retention, audit references, and administrator access.
- [ ] Have `db-migration-verifier` review the staging and canonical-write plan.
- [ ] Have `rbac-rls-reviewer` review upload, review, approve, commit, and
      override access.

## Task Group C - UBoT adapter

- [ ] Implement `ubot-vmi-v1` workbook discovery and sheet/header detection.
- [ ] Implement source mappings for `Customers`, `CODES`, `Racking ID`,
      `RACKING`, `Location Matrix`, `Inventory`, and `Rates`.
- [ ] Mark `IN`, `OUT`, `Transactions`, `SOA Details`, `CBM Ledger`, and
      `Storage Ledger` as reference or separately approved historical sources.
- [ ] Preserve raw item codes and reject unsafe scientific-notation conversion.
- [ ] Normalize source dates, numeric quantities, whitespace, and blank values.

## Task Group D - Validation and reconciliation

- [ ] Implement required-field, reference-match, duplicate, quantity, box, CBM,
      location, and date validation.
- [ ] Implement an actionable exception/review queue with source coordinates.
- [ ] Implement the dry-run preview and reconciliation report.
- [ ] Verify totals by item, lot, location, owner party, and inventory model.
- [ ] Block commit on unresolved blocking exceptions unless an authorized
      override is recorded.

## Task Group E - Canonical commit

- [ ] Implement master-data commit in dependency order: parties, items,
      locations, lots, and opening balances.
- [x] Implement the approved opening-balance event/transaction boundary without
      inventing receiving/withdrawal documents or unobserved physical units.

- [x] Record physical counts and storage locations for opening balances before
      migration approval. The earlier pre-commit manifest builder and pallet
      commit were superseded by the approved deferred-palletization amendment.
- [ ] Implement optional rates/contracts only after confirming the owning `12` or
      `13` contract model.
- [x] Ensure the commit is idempotent and atomic per approved phase.
- [x] Link every canonical opening-stock result to its migration batch and
      source row.

## Task Group F - Verification and simulation handoff

- [ ] Run fixture dry-run tests against the supplied workbook.
- [ ] Run malformed-workbook tests covering missing sheets, duplicate rows,
      invalid codes, unmatched references, and quantity discrepancies.
- [ ] Run real-Postgres tests for constraints, rollback, idempotency, and total
      reconciliation.
- [ ] Run Playwright coverage for upload, preview, review, approval, commit, and
      post-import inventory verification.
- [ ] Verify that subsequent simulated receiving, transfer, inspection,
      withdrawal, pick-list, acknowledgement, and billing workflows use normal
      WIMS commands rather than the migration staging data.
- [ ] Produce a migration runbook for future organization workbooks.

## Completion criteria

- [ ] The supplied workbook seeds a clean simulation database through the
      `ubot-vmi-v1` profile.
- [ ] The committed opening inventory reconciles to the approved workbook
      snapshot.
- [ ] A repeated import cannot duplicate canonical stock.
- [ ] Blocking errors are visible and explain how they must be resolved.
- [ ] Required reviewer and verifier checks pass.

## Approved amendment tasks

- [x] Reconcile Specs 01/04/07/08 contracts for historical actor identity,
      provenance, canonical receiving/withdrawal representation, and unknown
      legacy approval state; retain incomplete rows as linked evidence until
      safely representable.
- [x] Define adapter/profile selection and organization/model resolution for
      multiple parties, organizations, and inventory models.
- [x] Define the non-overlapping opening/history cutoff strategy;
      reconcile totals without replaying movements already represented by the
      snapshot.
- [x] Implement the approved Setup → Review → Confirm UX, with opening counts
      inside Review and sheet-by-sheet treatment and source-row issue drilldown.
- [ ] Verify idempotent historical import, actor attribution, per-party/model
      totals, evidence-only rows, authorization, and rollback in real Postgres.
- [x] Record Apple HIG Layout, Accessibility, and Feedback topics, local
      impeccable distill/operate guidance, and repository `/ui-ux-pro-max`
      searches for focus, progress, inline errors, and Next.js authorization.

## Approved deferred palletization amendment tasks

- [x] Remove physical pallet creation, scan verification, and manifest
      reconciliation as prerequisites for migration approval and commit.
- [x] Commit opening balances and exact locations as visible,
      palletization-pending inventory that cannot be allocated to physical
      pallet operations.
- [x] Add a post-commit Pallet Builder with location-scoped search, generated
      Pallet IDs, staff-confirmed contents,
      one active pallet per exact position, and label printing.
- [x] Verify pending stock is counted and visible but excluded from pick,
      transfer, dispatch, and other pallet-based operations until built.
- [ ] Verify duplicate commit/build retries, concurrent builds, source
      provenance, and rollback against real Postgres.

The Product/Operations Lead and Technical Lead approved this amendment on
2026-12-22. The implementation tasks remain incomplete until verified.

## Approved AI-assisted review amendment

The Product/Operations and Technical leads approved
[amendment-ai-assisted-review.md](amendment-ai-assisted-review.md) on
2026-12-16. AI assists review but never changes the human approval or
deterministic commit contract.

- [x] Add a server-only suggestion service for UBoT mapping/exception review,
  bounded to deterministic stage output and server-produced candidate lists.
- [x] Integrate bounded OpenRouter suggestions for unclear generic multi-
  organization column mappings with server-side allowlists, explicit
  accept/reject audit, data-policy gating, and deterministic staging validation.
- [x] Add suggestion review UI that identifies AI-originated suggestions and
  requires an explicit human accept/reject choice.
- [x] Revalidate accepted choices server-side; prevent model access to resolve,
  approve, override, or commit actions.
- [ ] Add prompt-injection, candidate-scope, provider-error, quota, and
  AI-disabled/manual-fallback coverage.
- [x] Extend the same suggestion-only pattern to CIPL, DRA, and bulk item
  enrollment under their owning specs and capabilities.
- [x] Remove the separate Opening Stock import path; route opening balances
      through UBoT migration only, per the Product Owner decision on 2026-12-16.
- [ ] Verify source-row provenance, human decision audit, RLS, and
  provider-approved data minimization for every supported import surface.

Approval amendment sign-off:

- Technical Lead: User/System — approved in conversation, 2026-12-16
- Product/Operations Lead: User/System — approved in conversation, 2026-12-16

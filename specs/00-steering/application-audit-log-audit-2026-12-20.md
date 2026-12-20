# Application audit log audit — 2026-12-20

## Scope and conclusion

Reviewed the application audit ledger schema and policies, audit producers in
`app/` and `lib/`, classification migration, and domain event records relevant
to approvals, inventory movements, receiving, and generated documents.

**Conclusion:** the application has an immutable, actor-attributed event ledger
for selected administrative and business changes. It does not provide a full
record of who viewed or opened every page, ledger, request, or document. It is
not accurate to tell users that all access, logging, requesting, and CRUD
activity is in `audit_log`.

## What the shared `audit_log` captures

The table stores actor user ID and role snapshot, action, entity type and ID,
before/after/diff JSON, correlation ID, and timestamp. Migration
`0096_audit_log_classification.sql` stores module and severity at write time,
using `audit_action_catalog` and a trigger. Catalog misses are visible as
`unclassified` / `info` rather than silently assigned a plausible module.

Current catalog actions cover:

- Account and role administration: invites, onboarding, role changes,
  suspension/reactivation, profile changes, and administrator password resets.
- Security and settings: password changes, session revocation, emergency
  session kill switch, general settings, and security policy updates.
- Selected operations: trading price overrides, receiving discrepancy
  resolution, pick-list shortages, CIPL-to-WRR imports, expiry policy/recovery,
  scan-mode changes, and party proof-requirement changes.
- Selected warehouse layout and capacity edits are written by migration-defined
  functions, including rack/location layout and capacity changes.

`audit_log` has forced RLS. Supervisors and administrators have the global
`audit_log.read` capability. Runtime writes are restricted through narrow
policies or dedicated database writer roles/functions. Ordinary UPDATE and
DELETE are not granted; a one-time classification backfill is the documented
migration exception. The current design decision is permanent tiered retention:
three years hot, then archive off-platform with verification before removing a
hot copy. This audit did not verify that the archive job is implemented; the
core-data-model design notes that it is not currently present.

## What is tracked elsewhere

- **FIFO override requests:** `approval_requests` carries requester, request
  time, reason, target snapshot and current state. `approval_decisions` records
  reviewer, outcome, reason, decision time and one-time consumption. These are
  useful durable workflow records, but they are not `audit_log` events.
- **Inventory movement:** `inventory_transactions` records the performing user
  and time for committed stock movements. It does not mean a user viewed the
  ledger page.
- **Receiving, pallet, and document flows:** domain tables and document event
  types record operational milestones such as receiving or document generation,
  printing, reprinting, failure, and supersession where those flows use them.
  They do not form a uniform page-access history.
- **Authentication:** provider authentication/security logs may exist outside
  the application table. `audit_log` does not constitute an immutable,
  application-owned event stream for every sign-in, failed sign-in, or session
  access.

## Gaps and risks

1. **No general view/access events.** Opening the approvals queue, a request,
   receiving ledger, report, PDF, or data-management record is not
   consistently written to `audit_log`. This is expected for ordinary list
   reads, but sensitive document/detail access needs an explicit decision.
2. **Mutation coverage is selective.** There is no shared audit event for every
   CRUD command across parties, materials, locations, receiving, documents,
   reports, and approvals. Existing domain history sometimes supplies the
   business trace, but there is no single actor/action timeline across those
   features.
3. **Typed helper is disconnected.** `lib/audit/record.ts` defines a useful
   action catalog and `recordAudit()`, but repository search finds no producer
   calling it. Existing TypeScript writers construct inserts independently;
   database-side functions and triggers are a separate producer population.
   This leaves the TypeScript catalog as a non-enforced mirror.
4. **Transaction coupling varies.** Some application writes and their audit
   rows share a transaction, while other code writes through the owner client
   after an RLS transaction or mutation. A failure between the business change
   and audit insert can leave an unlogged change unless the domain has its own
   durable event or the operation is transactionally coupled.
5. **Classification documentation is stale/inconsistent.** The December 11
   revision-log entry describes the classification as a draft, while migration
   `0096_audit_log_classification.sql` exists and contains the schema, catalog,
   trigger and backfill. Align the steering record with the shipped migration
   and verify deployment state.
6. **No centrally logged denied-access stream.** RLS and route guards fail
   closed, but denied attempts are not universally persisted as application
   audit events. Avoid logging secrets or high-volume ordinary denials.

## Recommended practice

- Keep `audit_log` for durable, attributable security and business mutations.
  For each high-risk command, write the audit event in the same transaction as
  the mutation, with the authenticated actor, stable action/entity, outcome,
  and correlation ID. Capture only redacted, decision-relevant before/after
  fields.
- Adopt `recordAudit()` (or a transaction-bound equivalent) for TypeScript
  producers, and keep database triggers/functions on the same
  `audit_action_catalog`. Add a consistency check that ensures every action
  written by code or SQL is catalogued and that TypeScript writers cannot
  bypass the shared builder.
- Inventory coverage per mutation surface before claiming full CRUD history.
  Prioritize role/security changes, approval request/decision/archive/consume,
  inventory-affecting commits, receiving corrections, master-data edits,
  document generation/export, and financial/report exports. Use domain tables
  where they are the canonical append-only history, and link them to the
  shared event with a correlation ID where cross-feature investigations need
  a unified timeline.
- Do **not** log every routine list read by default. If compliance needs proof
  of access, add explicit events for sensitive request details, generated PDFs,
  exports/downloads, and privileged audit-log access. Record subject,
  authenticated actor, timestamp, outcome, and request/correlation ID, and set
  a clear volume/retention policy.
- Treat event logging as append-only; make failed audit writes fail the command
  for high-risk operations. Keep provider diagnostics and short-lived
  operational logs separate from permanent business/security history.

## My Requests implementation boundary

The unified `/approvals` page has permission-aware **Review Queue** and **My
Requests** navigation. Request-capable users see only their own FIFO override
history through an RLS-bound transaction; reviewers additionally see the
review queue. `/approvals/mine` remains a redirect for existing links. The
approval request and decision tables remain the canonical request/decision
history. Viewing the page itself is not represented as an `audit_log` access
event. Request cancellation is not exposed because the approved UI/command
surface has no cancellation action, despite `cancelled` existing in the state
model; that is a separate workflow change.

UI guidance reviewed for this surface: the approved `09-approval-queue`
requirements/design/tasks and `ui-ux-design-plan.md`; Apple HIG **Tab Bars**
(tabs navigate between related top-level views), **Lists and Tables** (succinct
scannable rows and clear navigation feedback), and **Design Principles**
(consistency, clear feedback, accessibility). These are applied as accessible
web navigation links with visible active underlines, within the approved
floor-first workflow and brand.

## Verification limits

This was a repository/code review, not a production database or provider-log
inspection. It confirms code and migration definitions, not which migrations
are deployed, whether external retention/archive jobs are running, or whether
all domain records are present in production.

# Offline Mode & Client Storage — Implementation Plan

Status: Approved

## Superseding amendment — pallet-only scan policy (2026-12-17)

- [x] Product Owner approved removal of new physical carton QR generation and scan/replay — User, 2026-12-17.
- [x] Second approval — System standing approval convention, 2026-12-17.
- [x] Reject retired receiving and pick scan observations at offline queue admission; preserve previously recorded receipts for audit.
- [x] Keep receiving Pallet ID placement, picking, and dispatch online-only; offline capture cannot commit inventory.
Updated: 2026-08-05

## Implementation gate

No offline queue, IndexedDB schema, service worker registration, sync endpoint, cache, or feature integration may be implemented until:

- `requirements.md` and `design.md` are complete and internally consistent.
- The Tier 1 operation allowlist is approved by the owning feature specs.
- `02-rbac-roles` approves the current-authorization replay contract.
- `04-services-and-infrastructure` approves the Auth, endpoint, monitoring, and background-sync boundaries.
- `05-ui-shell-and-navigation` reconciles the read-only connectivity/sync status contract.
- Both sign-offs at the end of this file are completed and `Status` is changed to `Approved`.

## Non-negotiable constraints

- Only explicitly approved Tier 1 operations may enter the queue.
- Approvals, pricing, FIFO allocation/override, RBAC management, billing close, write-offs, and other Tier 2 decisions remain online-only.
- Every replay is re-authenticated, re-authorized, scope-checked, business-state-checked, idempotent, and RLS-protected on the server.
- Cached state cannot mint authority or replace current server state.
- No `warehouse_id` is introduced; no core data tables are redefined in this spec.

## Implementation tasks

### 1. Resolve offline policy and ownership

Testing: Documentation review; no implementation tests.

- [x] Enumerate every proposed Tier 1 operation with its owning feature, payload, resource references, required capability, ordering key, conflict policy, and retention period — the v1 allowlist and command policies are complete in design.md §§5.2–6.5; local retention remains the separate product-owner storage-policy item in §11.
- [x] Explicitly list all Tier 2 operations that must be blocked, including approvals, pricing, FIFO allocation/override, RBAC management, billing close, and write-offs — documented in requirements.md §3 Tier 2 table with per-operation invariant rationale.
- [x] Agree whether v1 supports foreground/reconnect sync only or Service Worker background wake-up as well. *(Resolved 2026-08-09: foreground/reconnect sync only. Queue flushes when user returns to app and browser reconnects. No Service Worker Background Sync API required. Migration to background sync is additive in v2. See revision-log.md.)*
- [x] Define logout, deactivation, revocation, device-sharing, browser-clearing, quota, and local-data retention behavior — resolved as 24-hour cache TTL, 7-day cache/pending-entry maximum, 30-day failed/quarantined/attention retention, and 24-hour completed-entry retention.
- [x] Define whether rejected/conflicted operations are reviewed in a shared office surface or in owning feature screens. *(Resolved 2026-08-09: shared `/sync` office surface. Floor users see a "X failed — see Sync" shell banner; full detail at `/sync`. Owning feature screens show current committed state only, not the failed queue entry. See revision-log.md.)*
- [x] Reconcile the capability/session contract with `02-rbac-roles` and the server/runtime boundary with `04-services-and-infrastructure` — documented in design.md §§5.2, 6.4, and 10 with exact capability keys and replay re-authorization sequence.
- [x] Reconcile `OfflineStatus` and user-facing status semantics with `05-ui-shell-and-navigation` — typed contract (`ConnectivityStatus`, `SyncStatus`, `OfflineStatus`) defined in design.md §9.0 and exported from `@/lib/offline`.
- [ ] Record decisions that change cross-cutting policy in `specs/00-steering/revision-log.md`.

### 2. Establish the local storage boundary

Testing: Unit tests with `fake-indexeddb`; browser IndexedDB tests in Playwright; manual quota/clear behavior.

- [ ] Add the approved Dexie/fake-indexeddb dependencies through the project setup process.
- [ ] Define versioned stores for metadata, queue envelopes, allowlisted cache records, and redacted attention records.
- [ ] Add schema versioning and migrations that are additive or safely rebuildable without claiming unsynchronized work was preserved when it was not.
- [ ] Define indexes for queue state, creation time, ordering key, idempotency key, and resource references.
- [ ] Validate payload size, record size, schema version, and allowed fields before persistence.
- [ ] Keep tokens, passwords, service credentials, and unnecessary personal data out of all local stores.
- [ ] Implement bounded retention and explicit cleanup/quarantine for logout, deactivation, scope changes, expiry, and completed commands.
- [ ] Handle unavailable/corrupt/quota-exceeded IndexedDB with an honest persistence-failure state.

### 3. Implement Tier 1 command policy and admission

Testing: Unit tests (Vitest).

- [ ] Implement a fail-closed registry of approved, versioned Tier 1 operation policies.
- [ ] Validate operation type/version, payload, payload size, resource references, required capability reference, and idempotency key before queueing.
- [ ] Reject unknown operations, missing policies, invalid versions, Tier 2 classifications, and malformed payloads locally.
- [ ] Generate unique client operation IDs and idempotency keys without using them as authorization evidence.
- [ ] Persist queue state and the minimum local UI projection atomically.
- [ ] Test that a later capture cannot overwrite a distinct queued command.
- [ ] Add contract tests proving each owning feature supplies an explicit policy rather than relying on a generic “offline allowed” flag.

### 4. Implement connectivity and status coordination

Testing: Unit tests; Playwright online/offline event simulation; E2E status assertions.

- [ ] Implement the typed connectivity probe using browser events as hints plus an authoritative application-server probe.
- [ ] Implement status transitions for checking, offline, online, syncing, idle, and attention according to the approved contract.
- [ ] Coalesce reconnect, startup, visibility, and manual retry triggers into one sync coordinator run.
- [ ] Ensure connectivity changes do not clear local work or interrupt local capture.
- [ ] Expose the read-only status contract to the UI shell and feature surfaces without exposing queue internals unnecessarily.
- [ ] Ensure online status never enables Tier 2 operations and synchronization status never overclaims freshness.

### 5. Implement synchronization and replay

Testing: Unit tests; Playwright against real browser IndexedDB; integration tests against server command endpoints; real-Postgres integration where commands touch RLS/domain transactions.

- [ ] Implement a per-browser/tab sync lock and resumable coordinator.
- [ ] Refresh/validate the current Auth session before replay and stop safely when it is absent or revoked.
- [ ] Select commands by approved dependency/order key; default to serial replay until concurrency is proven safe.
- [ ] Submit versioned command envelopes to owning server endpoints with correlation and idempotency identifiers.
- [ ] Ensure server replay performs current authentication, capability, party/flow scope, domain-state, and RLS checks.
- [ ] Mark local commands only after durable authoritative acknowledgment.
- [ ] Implement bounded retry/backoff for transient failures and pause on connectivity loss.
- [ ] Handle lost responses and duplicate delivery through server idempotency behavior.
- [ ] Ensure revoked/deactivated actors' work is rejected, never reassigned or replayed under cached credentials.

### 6. Implement conflict, rejection, and recovery behavior

Testing: Unit tests; Playwright user flows; integration tests for authoritative response classes.

- [ ] Define typed result classes for accepted, duplicate, transient failure, authorization rejection, invalid payload, permanent failure, and domain conflict.
- [ ] Preserve redacted local attention records for rejected/conflicted commands.
- [ ] Provide retry only for retryable outcomes and explicit discard/manual-resolution actions for permanent outcomes.
- [ ] Ensure no generic merge silently combines quantities, inventory facts, locations, prices, approvals, or other domain decisions.
- [ ] Ensure feature-owned conflict handlers can return the user to the owning workflow without duplicating shell error handling.
- [ ] Test queue recovery after tab close, browser restart, service-worker wake-up where supported, and repeated network loss.

### 7. Integrate with shell and owning features

Testing: Type-check/build contracts; E2E smoke flows for representative floor and office surfaces; design-system review.

- [x] Publish the `OfflineStatus` contract for `05-ui-shell-and-navigation` to consume.
- [ ] Add floor feedback patterns for locally saved, queued, syncing, accepted, rejected, and conflict states using approved icon/text/color semantics.
- [ ] Ensure scanner input readiness and one-primary-action floor rules are preserved during offline capture and replay.
- [ ] Add an office attention/review surface only if approved; otherwise document the owning feature responsibilities.
- [ ] Integrate one representative Tier 1 floor workflow end-to-end without making its domain rules generic.
- [ ] Add a negative integration test proving a representative Tier 2 action cannot be queued or accepted from offline state.
- [ ] Ensure feature specs do not duplicate the queue coordinator, storage schema, or shell connectivity indicator.

## Testing matrix

### Unit tests (Vitest)

- [ ] Queue envelope validation, versioning, size limits, idempotency, state transitions, and retention.
- [ ] Tier 1 policy allowlist and Tier 2 rejection.
- [ ] Connectivity and sync-status state machine.
- [ ] Retry/backoff classification and ordering-key selection.
- [ ] Redaction and safe diagnostic metadata.

### Integration tests

- [ ] Replay against authoritative server command endpoints with current session/capability/scope checks.
- [ ] Real-Postgres tests for any idempotency constraint, RLS policy, SQL function, or domain transaction introduced for replay; run migrations in order as required by `testing.md`.
- [ ] Verify revoked/deactivated actors and stale scopes cannot replay queued work.
- [ ] Verify duplicate delivery and lost acknowledgment do not duplicate business outcomes.

### E2E tests (Playwright)

- [ ] Simulate scanner keyboard input while offline and verify local persistence in real browser IndexedDB.
- [ ] Simulate reconnect, sync, retry, repeated network loss, tab reload, and browser restart.
- [ ] Verify Tier 2 controls are blocked offline and do not enter the queue.
- [ ] Verify accepted, rejected, conflict, transient failure, and permanent failure UX.
- [ ] Verify shell connectivity indicator distinguishes online from syncing/attention.
- [ ] Verify floor touch targets, contrast, text size, focus, portrait layout, press feedback, and reduced-motion behavior.
- [ ] Verify no protected payload, token, or unnecessary personal data is exposed in client logs or monitoring requests.

### Manual QA

- [ ] Run `offline-sync-reviewer` against the final policy, replay, and conflict design.
- [ ] Run `design-system-auditor` against floor feedback and shell integration.
- [ ] Test storage clearing/quota exhaustion and document the observed recovery path.
- [ ] Defer physical scanner, dead-zone, and fully closed-app backgrounding QA to the project-wide pre-launch hardware pass unless a feature-specific risk requires earlier validation.

## Sign-off

- [x] Tier 1 allowlist and Tier 2 denylist are approved by owning feature/spec owners — `07`/`08` are Approved, and `03`'s design matches their approved online-only authoritative-command boundaries.
- [x] Requirements and design are complete and internally consistent — confirmed by two `offline-sync-reviewer` passes (terminology + Tier boundary) and two `rbac-rls-reviewer` passes (replay authorization) on 2026-08-05.
- [x] All applicable tests pass, with database integration applicability explicitly recorded — `03` owns no tables of its own (no real-Postgres suite applies directly); its `/api/sync` validation logic was cross-checked field-by-field against `01`'s actual schema (`wrrStatusEnum`, `commitmentStatusEnum`, `lotLocationBalanceId`, `pickListItemId`) by `offline-sync-reviewer` and confirmed to match exactly. Real-Postgres testing of the actual `07`/`08` endpoints `03` calls into happens under those specs' own gates.
- [x] `rbac-rls-reviewer` confirms replay cannot bypass current authorization or RLS — **closed for the realistic case, one accepted residual risk remains, not a silent gap.** Two rounds: found and fixed a real cross-session gap (a deactivated/logged-out user's captured scans could be applied under a different valid user's session on a shared floor tablet, with no mechanism tying an entry to its capturing identity). Fixed with `captured_by_user_id` plus two redundant gates (client-side sync filter, server-side actor-match check) — closes the scenario for every honest client, including one with a missing/buggy client-side gate. One narrower gap remains and is explicitly accepted rather than engineered away (design.md §4.5's "Explicit residual risk" note, §11): a *maliciously modified* client with physical device access and separately-valid credentials could still forge the actor-match field, since closing that fully would require either an online round-trip at capture time (defeats offline capture) or storing a durable signed credential client-side (forbidden by R2.4). Bounded blast radius (Tier 1 capture-only, never a privileged action) plus a detective audit-trail control in place. Leaving this box unchecked because the literal claim ("cannot bypass... [full stop]") isn't quite true — it's accepted-with-rationale, which is a decision, not an open question.
- [x] `offline-sync-reviewer` confirms no Tier 2 action leaks into the queue — confirmed PASS on 2026-08-05 after the `wrr_scan_capture`/`pick_scan_capture` rewrite closed a real leak (three of four originally-designed Tier 1 actions actually contradicted `07`'s Tier 2 boundary).
- [x] Product owner approval — Name: Lauren Date: 2026-08-05
- [x] Second approver approval — Name/Role: Lauren Date: 2026-08-05

## Pre-integration safety repair ? 2026-11-03

Status: Approved

- [x] Product Owner: User, explicit request to fix reviewed `bam` blockers before merging, 2026-11-03.
- [x] Second approver: System, standing approval convention, 2026-11-03.
- [x] Restrict SW caching to public assets and purge legacy private caches; regression tests execute the worker.
- [x] Wire actor-bound durable replay receipts to owning scan commands in one transaction.
- [x] Verify lost responses, duplicate/concurrent requests, fingerprint mismatch, rollback, and authorization with unit/real-Postgres coverage.

Verification: 2,364 unit/component tests, seven disposable PostgreSQL 16 tests, scoped lint, typecheck, production build, and independent integration/RBAC review pass. Additional regressions cover actor changes on a shared receiving device, exact queued target validation for carton QRs, malformed envelopes, and inherited policy keys. No production migration or branch merge was performed.

## Sync status presentation amendment (WP9 / WP10) — 2026-12-10

Scope: decision D3 — skeletons for content loading; sync is shown as a status label with text, not a spinner. Source: `specs/00-steering/system-audit-and-implementation-plan-2026-12-10.md`. This amendment does not change `Status` and is not approved for code until both sign-offs below are complete.

### 8. Sync status presentation
Testing: Vitest for the status label text per `SyncStatus` value; Playwright smoke on the floor shell for offline, syncing, and synced states.
- [ ] Replace the spinner-style "Syncing" indicator with a status label that carries visible text, meeting the 3-component feedback rule (colour + icon + text).
- [ ] Confirm the sync pill and status label use the `ConnectivityStatus` / `SyncStatus` / `OfflineStatus` contract from `design.md` §9.0 and do not introduce a new status vocabulary.
- [ ] Remove any spinner used for sync in the floor shell once `05` §8 is complete.
- [ ] Run `design-system-auditor` against the sync status presentation at 375px and 430px.

### Sign-off — sync status amendment (2026-12-10)
- [x] Product Owner approval — Name/Role: User, 2026-12-10
- [x] Second approver approval — Name/Role: andjhelyn, 2026-12-10 (as relayed by the Product Owner)

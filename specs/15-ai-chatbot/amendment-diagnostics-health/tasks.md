# Spec 15 Amendment — Sanitized Health Diagnostics Tasks

Status: Approved
Updated: 2026-12-18

## Sign-off status

- Product/Operations: user confirmed Administrator-only access, app-owned
  sanitized health summaries, 30-day retention, and the listed exclusions on
  2026-12-18.
- Spec 01 schema owner: User, authorized owner sign-off, 2026-12-18.
- Spec 02 RBAC owner: User, authorized owner sign-off, 2026-12-18.
- Spec 04 infrastructure owner: User, authorized owner sign-off, 2026-12-18.
- Technical/database lead: User, authorized technical sign-off, 2026-12-18.

User approval authorizes implementation against the approved owner contracts.
External deployment prerequisites remain gates for production activation.

## 1. Contract review

- [x] Record the approved policy choices and explicit exclusions.
- [x] Spec 04: name each initial check and verify its output is app-owned,
  shallow, and free of user/party/request content.
- [x] Spec 04: confirm the collector cadence, environment isolation, least-
  privilege writer identity, failure behavior, and monitoring.
- [x] Spec 01: approve table ownership, naming, schema inventory entry, and
  migration sequencing.
- [x] Approve the `diagnostics.read` grant and Administrator-only assignment;
  implementation remains in §2.
- [x] Add `diagnostics.read` to the grant catalog and Administrator
  role grants; the authenticated RLS predicate is Administrator-only.
- [x] Spec 04: approve 30-day TTL enforcement and a monitored scheduled purge.
- [x] Confirm `/api/health` remains shallow/public and does not write snapshots
  as a side effect of user traffic.
- [ ] Record source-owner decisions in the Spec 00 revision log only after the
  related ownership files are approved.

## 2. Data model and write path

- [x] Add `system_health_snapshots` with the fixed enums and bounded nullable
  latency defined in `design.md`; no free-form error or identity fields.
- [x] Add a server-only collector that can write only approved snapshot fields
  and is rate-limited per service/environment.
- [x] Add the environment-scoped inactive schedule and a purge for rows older
  than 30 days; the database derives idempotent buckets. Alert routing remains
  an operator pre-activation task.
- [x] Add the internal shared-secret collector route. It derives the current
  environment, records only the fixed app/database health projection, and
  writes with the dedicated environment collector login.
- [ ] Prove direct authenticated user writes are denied; prove only the
  approved collector can insert.

## 3. Assistant adapter

- [x] Add typed, read-only `get_system_health` with no client-provided filters.
- [x] Require current global `diagnostics.read` and recheck it before a
  user-bound RLS query; do not use service-role reads.
- [x] Return only the latest fixed-enum snapshots, at most two service rows,
  with an as-of time and stale/unavailable status.
- [x] Add safe unable-to-verify behavior for absent, stale, or unknown checks.
- [x] Omit the health citation URL until a protected destination is approved;
  do not link raw provider consoles or logs.
- [x] Add no-mutation and prompt-injection coverage: health intent routing
  accepts only the authorized read tool even when a question asks it to make
  changes, and the assistant system contract forbids mutation.

## 4. Verification and release gates

- [x] Vitest: fixed-field projection, enum allowlist, redaction, row bounds,
  staleness, empty state, and source-link contract.
- [ ] Real Postgres: Administrator select, non-Administrator denial, revoked
  grant denial, RLS session binding, collector-only insert, and 30-day purge.
- [x] Route/server tests: unauthorized callers invoke no health query; provider
  receives no excluded data; no service-role read path exists.
- [ ] Playwright: current, stale, missing, and degraded health response;
  citations; unavailable guidance; keyboard/mobile assistant access.
- [x] Record Spec 01/02/04 owner and technical approvals, 2026-12-18.
- [ ] Before production collection, provision the dedicated collector login,
  verify Supabase cron/relay secrets, and configure a monitored purge-alert
  destination.

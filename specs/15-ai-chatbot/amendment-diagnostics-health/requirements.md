# Spec 15 Amendment — Sanitized Health Diagnostics

Status: Approved
Updated: 2026-12-18

## 1. Purpose and scope

This amendment adds a narrow, read-only WIMS health summary to the internal
assistant. It enables evidence-based troubleshooting of supported service
availability without exposing raw telemetry, user records, or provider logs.
It supplements `specs/15-ai-chatbot/amendment-system-wide-assistant/` and
depends on the approved health snapshot and RBAC amendments in Specs 01, 02,
and 04.

The approved product choices are: app-owned sanitized health summaries only;
Administrator-only access; 30-day retention; no prompts, responses, personal
data, raw logs, stack traces, SQL, secrets, or provider-specific raw events.

## 2. Dependencies and owners

- Spec 02 owns the `diagnostics.read` capability, role grant, and RLS policy.
- Spec 04 owns the health snapshot schema, source checks, safe writer,
  collection schedule, retention/purge, and operational monitoring.
- Spec 15 owns the assistant adapter, evidence labels, response behavior, and
  citation to a protected health summary screen or operations runbook, once an approved destination exists.
- Spec 01 must review canonical naming and whether the operational snapshot
  belongs in its schema inventory before migration implementation.

Product, source-owner, and technical approval authorize implementation against
these contracts. Production activation remains gated on dedicated collector
credentials, scheduled-relay setup, and an approved alert destination.

## 3. Requirements

### R1. Minimized health evidence

1. The assistant MAY read only app-owned snapshots produced from an explicit
   allowlist of shallow health checks.
2. The initial check set SHALL be limited to the WIMS application and its
   database/schema readiness checks already represented by `/api/health`.
   Other dependencies SHALL be added only after Spec 04 verifies a safe
   non-content health check for that dependency.
3. Each snapshot SHALL contain fixed-enum service key, environment, coarse
   status, fixed-enum finding code, observed timestamp, and optional bounded
   integer latency in milliseconds. It SHALL NOT contain free-form messages,
   request/user/party identifiers, correlation IDs, URLs, query text, payloads,
   prompts, responses, or stack traces.
4. A missing or stale snapshot SHALL be labeled unavailable/stale; the assistant
   SHALL NOT infer that a service is healthy from missing evidence.

### R2. Authorization and scope

1. A new global `diagnostics.read` grant SHALL be assigned only to the
   Administrator role. Capability identifiers, not role labels, SHALL gate
   reads.
2. Every assistant request SHALL resolve current grants and read through a
   user-bound RLS transaction. RLS SHALL independently require
   `diagnostics.read`.
3. A persona, page context, selected model, or client-supplied identity SHALL
   never grant access.
4. No assistant path SHALL use service-role credentials or a generic log query.

### R3. Retention and write boundary

1. Snapshots SHALL be retained for no more than 30 days. A scheduled purge
   SHALL remove older snapshots and be monitored for failure.
2. Collection writes SHALL use a server-only, least-privilege path that accepts
   only the fixed schema. Browser sessions and assistant requests SHALL have no
   insert/update/delete access.
3. The collector SHALL be rate-limited per service/environment to prevent
   public endpoint traffic from creating unbounded snapshots.
4. The snapshot store SHALL not become a proxy for Sentry, Vercel, Supabase, or
   model-provider logs. Those remain in their owning monitoring consoles.

### R4. Safe analysis

1. The assistant MAY label directly observed snapshot status and bounded
   latency. It MAY describe a likely cause only when supported by cited
   observations.
2. It SHALL label stale or absent evidence and provide a safe monitoring
   approved handoff guidance without an invented link; it SHALL NOT claim that an issue is resolved or that a
   dependency is healthy without current evidence.
3. No health query or answer may change system state.

## 4. Acceptance criteria

- An Administrator with `diagnostics.read` can receive a bounded, dated health
  summary for supported service keys.
- A user without the grant cannot discover whether snapshots exist, through
  either the assistant or direct database reads.
- Snapshot fields contain only fixed enums, timestamps, and bounded numeric
  values; free-form error text and identity fields are absent by schema.
- Rows older than 30 days are purged by the scheduled retention process.
- Missing, stale, or contradictory data yields an unable-to-verify response
  with no unsupported provider claim.
- Tests prove grant revocation, RLS denial, redaction, bounded result size,
  retention purge, citation, and no service-role bypass.

## 5. Approval state

Product and owner/technical contract decisions approved by the authorized user
on 2026-12-18. Production alert routing and any clickable health destination
remain deployment/future-UI gates; the assistant emits source/as-of metadata
without a link until a protected destination exists.

# Spec 01 Amendment — System Health Snapshot Data Contract

Status: Approved
Updated: 2026-12-18

## Purpose

Define the canonical schema boundary for the app-owned, sanitized service
health snapshots proposed by Spec 15. This is ephemeral operational state,
not business activity, audit history, or a substitute for Sentry/provider
telemetry.

## Requirements

1. Spec 04 owns the `system_health_snapshots` table and its collection and
   retention operations; Spec 01 records the table in the canonical schema
   inventory and validates naming/type conventions.
2. A row contains only an internal UUID, fixed service/environment/status/
   finding enums, optional bounded integer latency, and an observed timestamp.
3. The initial service keys are `wims_app` and `database`. The initial
   environment values are `development`, `preview`, `staging`, and
   `production`. Status and finding values are defined in the linked Spec 15
   design.
4. No user, party, route, URL, correlation ID, free-form text, JSON payload,
   prompt/response, SQL, exception, stack trace, secret, or provider-log field
   may be stored.
5. Rows expire after 30 days. No archive is required. The purge is owned by
   Spec 04 and must not affect permanent business/audit-retention tables.
6. The table is owned by Spec 04, listed in the canonical inventory by Spec 01,
   and read only through Spec 02 RLS. The collector's single validated write
   RPC is specified by Spec 04; assistant queries never use service-role
   credentials.

## Acceptance criteria

- Schema inventory identifies the owner, fixed enums, bounds, and 30-day TTL.
- Constraints prevent out-of-range latency and arbitrary service/status/code
  values.
- A retention test proves that only snapshots older than the approved cutoff
  are eligible for purge.

## Approval

- Product/Operations Lead: User, 2026-12-18 (approved sanitized app-owned
  health summaries, Administrator-only access, 30-day retention, and explicit
  exclusions).
- Technical/Data Model Lead: Pending source-owner and technical review.

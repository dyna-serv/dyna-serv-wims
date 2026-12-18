# Spec 15 Amendment — Sanitized Health Diagnostics Design

Status: Approved
Updated: 2026-12-18

## 1. Dependencies and boundaries

Depends on Specs 01 (canonical schema inventory), 02 (capability/RLS), 04
(health checks, scheduled collection, retention), and 15 (typed assistant
adapters). Current `/api/health` is a public shallow readiness endpoint. It
reports only fixed `status`, `database`, and `schema` values, but does not
retain history. It is the initial source of check semantics, not a database
projection the assistant may call or query directly.

No `service_jobs` table exists in the current Drizzle schema or migrations.
Sentry and provider telemetry have no app-queryable sanitized projection and
are excluded from this design.

## 2. Approved app-owned snapshot table

Owner: Spec 04; Spec 01 schema inventory reviewed. Name:
`system_health_snapshots`.

| Field | Type / constraint | Purpose |
|---|---|---|
| `id` | UUID primary key | Internal row identity; never sent to the model |
| `service_key` | Enum: initial values `wims_app`, `database` | Fixed monitored component allowlist |
| `environment` | Enum: `development`, `preview`, `staging`, `production` | Prevent environment mixing |
| `status` | Enum: `ok`, `degraded`, `unavailable`, `unknown` | Coarse check outcome |
| `finding_code` | Enum: `ready`, `configuration_missing`, `schema_incomplete`, `dependency_unreachable`, `check_failed`, `not_checked` | Safe, bounded reason without free-form text |
| `latency_ms` | Nullable integer, 0–30000 | Optional bounded duration for a completed check |
| `observed_at` | `timestamptz`, required | Time the check was observed |

Do not add organization, user, route, URL, correlation ID, arbitrary JSON,
exception text, stack trace, SQL, credentials, prompt/response, or provider
fields. Additional services or finding codes require Spec 04 review and a
schema amendment; the assistant must not accept them from request parameters.

## 3. Collection and retention

The health check is a controlled server/operations collection job, not a side
effect of the public `/api/health` request and not a user-triggered assistant
tool. It runs at a bounded cadence (proposed once per minute per service and
environment) and writes only the allowlisted snapshot shape. The implementation
must use a server-only insert path with narrowly constrained arguments and
must not expose a general database credential to the assistant. Spec 04 and
the database owner must approve the exact writer identity/RPC before code.

RLS grants `SELECT` to authenticated callers only when their current session
has global `diagnostics.read`. No authenticated client may insert, update, or
delete. The collector's write privilege is isolated from user and assistant
queries. A scheduled purge deletes rows where `observed_at < now() - interval
'30 days'`; the purge run and failure signal are monitored. No archive is
required because this is ephemeral diagnostic state, not business audit data.

## 4. Capability and RLS contract

Spec 02 adds `diagnostics.read` to the permission catalog and grants it only to
the Administrator role. The RLS predicate checks the current authenticated
user's effective capability, with no role-name shortcut in application code.
RLS is the final database boundary. Direct assistant reads use the normal
user-bound RLS transaction and re-resolve effective grants before execution.
No service-role read, external log search, or arbitrary SQL is allowed.

## 5. Assistant adapter contract

Approved tool: `get_system_health`. It takes no client-supplied service key,
environment, date, user ID, or free-form filter. The authenticated server
selects the current environment and retrieves at most the latest row per
allowlisted service key within the last 24 hours. The projection returns only
`serviceKey`, `status`, `findingCode`, `observedAt`, and optional `latencyMs`;
at most two rows initially. A snapshot older than 15 minutes is marked stale;
missing, stale, or unknown checks remain explicit, not silently omitted.

The result source is labeled **WIMS health checks** with an as-of timestamp and
links only to a protected operations route after one is approved; otherwise no citation link is emitted.
The assistant may report observations, clearly label hypotheses, and direct an
Administrator to the approved destination when available. It cannot initiate checks, restart services, or
modify health records.

## 6. Verification contract

Unit tests cover enum validation, no free-text fields, exact bounded output,
staleness, empty data, and inference wording. Real Postgres tests verify
Administrator access, non-Administrator denial, role/grant revocation on the
next request, user-bound RLS, collector-only writes, and purge cutoff. Route
tests verify no adapter call without the current grant and that unauthorized
users cannot distinguish missing data from inaccessible data. Playwright
checks the assistant citation and unavailable/stale presentation.

## 7. Deployment and link gates

- Before production collection, provision the dedicated collector login and
  verify pg_cron, pg_net, Vault, environment secrets, and the approved purge
  alert destination in each environment.
- Do not emit a clickable health citation until a protected health page or
  operations runbook is approved and implemented. Until then, show the source
  label and as-of timestamp and advise the Administrator to check service
  health through their existing operations process.

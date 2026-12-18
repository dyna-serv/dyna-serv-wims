# Spec 04 Amendment — Sanitized Health Snapshot Design

Status: Approved
Updated: 2026-12-18

## Source and scope

Current `/api/health` is public and shallow. Use its app and database/schema
readiness semantics as the initial check allowlist, but do not add persistence
as a side effect of that public route. The collector is an independent
server/operations job. Sentry and provider telemetry remain outside this
projection.

## Snapshot model

Spec 04 owns `system_health_snapshots`; Spec 01 reviews its canonical schema
inventory and Spec 02 owns its read capability/RLS. Fields: internal UUID;
service enum (`wims_app`, `database` initially); environment enum
(`development`, `preview`, `staging`, `production`); status enum (`ok`,
`degraded`, `unavailable`, `unknown`); finding enum (`ready`,
`configuration_missing`, `schema_incomplete`, `dependency_unreachable`,
`check_failed`, `not_checked`); nullable latency integer 0–30000; and required
`observed_at`. No free-form or identifying fields.

## Collection and write isolation

Cadence: every five minutes for each allowlisted check/environment. A
Supabase `pg_cron` job invokes the project's authenticated
`system-health-snapshot-trigger` Edge Function using the existing Vault and
`pg_net` relay pattern. The Edge Function calls only the fixed HTTPS
`/api/internal/system-health-snapshot` endpoint with a separate shared secret.
The server derives `WIMS_ENVIRONMENT` from deployment configuration, runs the
fixed `/api/health` checks, maps only their allowlisted fields, and writes
through a single fixed RPC in a non-exposed schema using the dedicated
`SYSTEM_HEALTH_SNAPSHOT_DATABASE_URL` connection. An environment-specific
`health_snapshot_collector_<environment>` login may only execute that RPC and
has no table read or write grants. Its credential is stored only in the
matching app environment and must use TLS. The function is `SECURITY DEFINER`, owned by a separate
`NOLOGIN` role with only the required `INSERT` grant and a matching RLS policy;
the owner has no `BYPASSRLS`, the function uses a fixed `search_path`, and it
contains no dynamic SQL or read path. The RPC validates every enum and bound,
derives the five-minute idempotency bucket and `observed_at` in the database,
and cannot update or delete rows. No
`service_role` key is used by the collector or assistant. The endpoint accepts
no health values or filters from request JSON. A unique bucket constraint
makes retries idempotent at one snapshot per service/environment/five-minute
window. Collector schedules are created inactive and require operator setup
before activation.

## Retention and query

Delete rows older than 30 days daily at 03:15 UTC using `pg_cron`. Operations
monitor the purge job's `cron.job_run_details`; monitoring emits only a fixed
failure code and never includes exception text. Production activation
requires an operations-owned alert destination to be configured. No archival
copy is required.
Spec 15 reads at most the latest row per allowlisted service key for the
current environment, within 24 hours; rows older than 15 minutes are marked
stale. If the application or database is unavailable, no fresh snapshot is
written and the prior reading becomes stale. No raw monitoring data is
returned. The citation contains only the source label and as-of time. It has
no link until a protected health destination is approved and implemented.

## Implementation gates

`WIMS_ENVIRONMENT` must be `development`, `preview`, `staging`, or `production`;
an absent or invalid value disables collection. The scheduled secret is
environment-specific, HTTPS-only, constant-time checked, and stored in Vault
and the app's server environment. The collector database URL must authenticate
as the matching environment-specific login so the RPC can enforce
`session_user`. `/api/health` stays shallow and public and
does not persist data. These choices and the five-minute schedule were
approved by the authorized user on 2026-12-18. Production alert routing and
collector credential provisioning remain pre-activation tasks.

# Spec 01 Amendment — System Health Snapshot Data Design

Status: Approved
Updated: 2026-12-18

## Dependencies and ownership

Depends on Specs 02 (authorization/RLS) and 04 (collection, service health,
retention). Spec 04 owns this operational table; Spec 01 owns its canonical
inventory entry and reviews schema consistency. Spec 15 consumes only the
bounded projection.

## Approved canonical table

Table: `system_health_snapshots`.

| Column | Contract |
|---|---|
| `id` | UUID primary key; internal only |
| `service_key` | Enum: `wims_app`, `database` initially |
| `environment` | Enum: `development`, `preview`, `staging`, `production` |
| `bucket_start` | Five-minute collection bucket; constrained to the current bucket by the writer RPC |
| `status` | Enum: `ok`, `degraded`, `unavailable`, `unknown` |
| `finding_code` | Enum: `ready`, `configuration_missing`, `schema_incomplete`, `dependency_unreachable`, `check_failed`, `not_checked` |
| `latency_ms` | Nullable integer, inclusive range 0–30000 |
| `observed_at` | Required `timestamptz` |

Add indexes for `(environment, service_key, observed_at DESC)` and the
retention cutoff. Avoid organization/user identifiers, arbitrary JSON, or
free-form details. Future enum/service additions require owner review.

Rows live no longer than 30 days. Spec 04 provides the monitored purge job;
the data is neither archived nor joined to `audit_log` or business records.

## Database implementation gates

The table migration, Drizzle schema, and RLS are reviewed together. Spec 02
defines authenticated read policy; Spec 04 defines the constrained collector
RPC and purge. Assistant reads use a normal user-bound transaction and never
receive a service-role credential. The collector login has EXECUTE only on a
fixed RPC in a non-exposed schema. That `SECURITY DEFINER` function is owned
by a `NOLOGIN`, non-`BYPASSRLS` role with only INSERT and a restrictive RLS
policy; it has a fixed `search_path`, no read/update/delete path, and validates
the bounded inputs.

## Verification

After approval, verify enum/check constraints, index behavior, RLS under
Administrator and non-Administrator users, collector-only writes, and the
30-day purge cutoff against real Postgres.

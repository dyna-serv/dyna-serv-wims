# Spec 02 Amendment — Health Diagnostics RBAC/RLS Design

Status: Approved
Updated: 2026-12-18

## Capability

Add `diagnostics.read` as a global permission, assigned to Administrator only.
The assistant tool `get_system_health` is available only when the current
server-resolved additive grant set contains this capability. Re-resolve grants
on each request and again before the user-bound query. Persona and role names
are not application authorization checks.

## RLS contract

Enable RLS on Spec 04-owned `system_health_snapshots`. Authenticated SELECT
requires the RBAC helper to confirm global `diagnostics.read`; authenticated
INSERT/UPDATE/DELETE policies are absent/denied. The collector write path is
specified separately by Spec 04 and must use a constrained server-only
identity/operation, not a service-role read path for the assistant.

RLS is the final boundary. Assistant queries use the user's current session
through the standard RLS transaction and return at most the latest row per
allowlisted service key in the current environment. A revoked grant denies
the next request. Unauthorized and empty outcomes are indistinguishable.

## Review gates

Permission identifier, Administrator-only grant, helper expression, migration
order, and direct SQL denial cases are approved. Implementation shall use the
same `rbac_internal.has_permission` check as the user's other global grants.

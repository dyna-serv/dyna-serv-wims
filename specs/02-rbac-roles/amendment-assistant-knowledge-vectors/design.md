# Spec 02 Amendment — Assistant Knowledge Vector RLS Design

Status: Approved
Updated: 2026-12-18

## Query authorization

Enable and force RLS on the private vector table. Authenticated SELECT first
requires a recognized global internal capability, then applies the row's
audience condition and all required global capabilities. Party-audience
documents and `reporting.party_read` are excluded from this index. Missing
identity or grant context denies.

No INSERT, UPDATE, or DELETE is granted to `anon` or `authenticated`. The
indexer uses a separate server-only database path and fixed compile-time
documents; it cannot search records. Assistant queries do not use a service
role. The application filters the retrieved document IDs through the same
current grant set before resolving source text.

## Verification

The SQL contract test checks grants, RLS policy presence, schedule state, and
invalid RPC input. It still requires execution against real Postgres before
deployment. Unit tests prove client-supplied labels and identifiers cannot
widen access.

## Sign-offs

- RBAC/RLS owner: User, authorized owner approval, 2026-12-18.
- Technical/security reviewer: User, authorized technical approval, 2026-12-18.

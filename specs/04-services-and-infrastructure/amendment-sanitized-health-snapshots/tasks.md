# Spec 04 Amendment — Sanitized Health Snapshot Tasks

Status: Approved
Updated: 2026-12-18

## Sign-offs

- Product/Operations Lead: User, 2026-12-18 (source type, data limits,
  Administrator access, and 30-day retention approved).
- Spec 04 infrastructure owner: User, authorized owner sign-off, 2026-12-18.
- Spec 01 schema owner: User, authorized owner sign-off, 2026-12-18.
- Spec 02 RBAC/RLS owner: User, authorized owner sign-off, 2026-12-18.
- Technical/database/operations reviewer: User, authorized technical sign-off, 2026-12-18.

## Tasks

- [x] Record the approved app-owned, sanitized, Administrator-only,
  30-day-retention product decision.
- [x] Use only the fixed `/api/health` app/database/schema checks and enum
  mapping in `design.md`; discard raw response text.
- [x] Approve the five-minute Supabase pg_cron/pg_net/Edge Function schedule,
  environment allowlist, HTTPS shared-secret route, one-write-per-window
  limit, and dedicated-login-only fixed RPC with a restricted, non-BYPASSRLS
  SECURITY DEFINER owner and RLS policy.
- [x] Approve the Spec 01-owned schema entry and Spec 02 Administrator-only
  `diagnostics.read` RLS contract.
- [x] Approve the daily 03:15 UTC 30-day purge and cron job-run monitoring.
- [x] Implement the table, authenticated internal collector endpoint, edge
  relay, inactive schedule, and purge. The endpoint writes via the
  environment-specific `SYSTEM_HEALTH_SNAPSHOT_DATABASE_URL` login and fixed
  RPC; it never accepts health facts or filters from the request.
- [ ] Verify real-Postgres RLS, collector-only writes, retention cutoff,
  environment isolation, and purge failure alerting.
- [x] Record Product/Operations, source-owner, and technical sign-offs on
  2026-12-18.
- [ ] Before production activation, provision the dedicated collector login,
  verify pg_cron/pg_net/Vault in each environment, and configure the approved
  alert destination.

# Spec 01 Amendment — System Health Snapshot Tasks

Status: Approved
Updated: 2026-12-18

## Sign-offs

- Product/Operations Lead: User, 2026-12-18 (policy approved).
- Spec 01 schema owner: User, authorized owner sign-off, 2026-12-18.
- Spec 04 source owner: User, authorized owner sign-off, 2026-12-18.
- Technical/database reviewer: User, authorized technical sign-off, 2026-12-18.

## Tasks

- [x] Record the user-approved data minimization and 30-day retention policy.
- [x] Approve Spec 04 as the owner of `system_health_snapshots` and add it to
  the canonical schema inventory.
- [x] Verify fixed enum values, latency bounds, indexes, and no free-text or
  identity fields.
- [ ] Review migration, Drizzle schema, RLS, collector writer, and purge as a
  single database change set.
- [ ] Run real-Postgres constraint, RLS, collector-write, and purge tests.
- [x] Obtain Spec 01, Spec 02, Spec 04, and technical/database approvals;
  user approval recorded 2026-12-18.

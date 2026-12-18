# Spec 01 Amendment — Assistant Knowledge Vector Tasks

Status: Approved
Updated: 2026-12-18

## Sign-offs

- Product/Operations Lead: User, 2026-12-18.
- Schema owner: User, authorized owner sign-off, 2026-12-18.
- Technical/database reviewer: User, authorized technical sign-off, 2026-12-18.

## Tasks

- [x] Approve private schema, 1536-dimension vector and metadata-only storage.
- [x] Approve source/version/model invalidation and retention alignment.
- [x] Approve user-bound RLS and application-side source authorization checks.
- [ ] Enable pgvector and implement the table, grants, RLS, and query path.
- [ ] Verify access-label isolation and deletion with real Postgres.
- [ ] Keep indexing and query embeddings disabled until Spec 04 pre-activation
  checks and a current region-specific disclosure are recorded.

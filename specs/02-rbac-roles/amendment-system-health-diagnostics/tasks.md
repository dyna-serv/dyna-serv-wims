# Spec 02 Amendment — Health Diagnostics Tasks

Status: Approved
Updated: 2026-12-18

## Sign-offs

- Product/Operations Lead: User, 2026-12-18 (Administrator-only access
  approved).
- Spec 02 RBAC/RLS owner: User, authorized owner sign-off, 2026-12-18.
- Technical/database reviewer: User, authorized technical sign-off, 2026-12-18.

## Tasks

- [x] Record the approved Administrator-only health access decision.
- [ ] Add global `diagnostics.read` to the permission catalog and Administrator
  grants; confirm no other role receives it.
- [ ] Add and review RLS SELECT policy on Spec 04's health snapshot table.
- [ ] Prove authenticated INSERT/UPDATE/DELETE are denied and collector writes
  use only the approved constrained path.
- [ ] Test Administrator access, non-Administrator denial, and grant revocation
  with real Postgres and the current user session.
- [x] Complete RBAC/RLS owner and technical/database sign-off; user approval
  recorded 2026-12-18.

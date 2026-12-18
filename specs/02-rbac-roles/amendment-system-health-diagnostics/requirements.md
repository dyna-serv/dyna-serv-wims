# Spec 02 Amendment — Health Diagnostics Permission

Status: Approved
Updated: 2026-12-18

## Requirements

1. Add the purpose-specific global `diagnostics.read` capability for reading
   sanitized app-owned health snapshots.
2. Grant it only to the Administrator role. No other capability, persona,
   page context, or Administrator role label without the grant may bypass it.
3. The policy applies equally to direct authenticated database access and
   assistant access. RLS independently checks the current user's effective
   `diagnostics.read` grant.
4. Authenticated users SHALL have no insert, update, or delete access to health
   snapshots. Collection is restricted to the separately approved Spec 04
   server/operations writer.
5. No grant permits access to raw Sentry/provider logs, prompts/responses,
   personal data, stack traces, SQL, or service secrets.
6. Application implementation is blocked until the Spec 02 grant catalog,
   role assignment, migration/RLS, and technical review are Approved.

## Acceptance criteria

- Administrator with current global `diagnostics.read` can read the bounded
  snapshot projection.
- Other roles, missing grants, and revoked grants cannot read rows on the next
  request; denied and empty results do not disclose row existence.
- Authenticated client writes are denied by database policy.

## Approval

- Product/Operations Lead: User, 2026-12-18 (Administrator-only health
  diagnostics approved).
- Technical/RBAC Lead: Pending source-owner and technical review.

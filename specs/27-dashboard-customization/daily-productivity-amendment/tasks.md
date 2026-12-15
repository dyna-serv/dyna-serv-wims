# Daily warehouse productivity — tasks

Status: Approved

## Sign-offs

- [x] Technical Lead sign-off — collective approval confirmed by Product Owner on 2026-12-15
- [x] Product/Operations Lead sign-off — collective approval confirmed by Product Owner on 2026-12-15

## Implementation gate

Both sign-offs are recorded for this amendment. Existing Spec 27 and 30
contracts remain in force. Foundational schema changes require a named
cross-track request and independent verification under the coordination rules.

## Tasks after approval

- [x] Confirm source contracts and capabilities for R1, R5, R6, R9 and R10
  (design §1–2), including any dependent spec amendments.
- [x] Design and approve persistence/versioning for R2, R3 and R7 (design §2–3),
  including cross-device conflicts, ownership and migration scope.
- [x] Implement bounded, authorized read contracts and direct links for R1, R5,
  R6, R9 and R10 (design §2).
- [x] Implement saved views, layouts and pinning for R2, R3 and R7 (design §3–4).
- [x] Verify existing Quick Access and compact density for R4 and R8, and
  integrate approved UI changes (design §3).

## Testing

- [x] Add schema, permissions, filter, state, time-boundary and conflict tests
  for R1–R10 (design §5).
- [x] Verify RLS with real Postgres if persistence changes, including cross-user
  denial. Verify no financial data in root payloads.
- [ ] Verify keyboard access, mobile stacking, floor/portal regression and offline
  restrictions. Run relevant unit tests, typecheck, lint and build (design §5).

# Dashboard Activity Calendar and Personal Reminders — Tasks

Status: Approved
Updated: 2026-12-16

## 1. Sign-off and implementation gate

This requirements/design/tasks bundle and the focused Spec 01/02/03 amendment bundles record user-reported Technical Lead and Product/Operations Lead approval on 2026-12-16. The cross-track request is accepted and the database-builder is assigned as sole migration/schema writer. Application implementation may proceed; migration application and release remain gated on independent real-Postgres/RLS verification.

## 2. Cross-spec and migration tasks

- [x] (Requirements §5; Design §9) Define canonical reminder table/lifecycle in Spec 01, self-only RLS/server authorization in Spec 02, and Tier 2/no-queue behavior in Spec 03; the focused amendment docs record both user-reported approvals.
- [x] (Requirements §5; Design §9) Submit and accept migration request `dashboard-calendar-personal-reminders-2026-12-16`; reserve `supabase/migrations/0130_personal_reminders.sql` after `0129` and assign `database-builder` as sole writer. Migration application remains gated on independent verifier approval.
- [x] (Spec 01 design amendment §Lifecycle and retention; Spec 02 design amendment §Migration request) Set owner FK to `ON DELETE CASCADE`, consistent with `user_preferences` and `dashboard_configurations`; normal lifecycle deactivates/suspends profiles and Auth deletion occurs only on invite rollback before profile creation.
- [ ] (Spec 01 design amendment §Migration and verification; Spec 02 design amendment §Migration request) Run independent database/RLS verifier against real Postgres before release. Production migration 0130 was applied at the user's explicit direction on 2026-12-16 while this verification gate was unavailable; independent behavior verification remains outstanding.
- [ ] (Spec 03 requirements §1–5) Ensure every reminder operation remains online-only and omitted from all offline queue/replay registries.

## 3. Application tasks after migration gate

- [x] (Requirements §2 R1/R3; Design §3–4) Register the read-only historical Activity Calendar and use the existing authorized activity loader over `inventory_transactions.created_at`, bounded to the selected historical month and Asia/Manila business dates.
- [x] (Requirements §2 R1/R3; Design §3–4) Return bounded daily activity summaries with non-financial fields only; verify current loader capability and source scope on every request.
- [x] (Requirements §2 R2/R3; Design §3–4) Build owner-scoped reminder list and create/edit/complete/delete server actions over canonical `personal_reminders`; derive owner from the verified session and use caller/RLS context.
- [x] (Requirements §2 R2/R4; Design §7) Require online confirmation for every reminder mutation, distinguish personal completion from WIMS work, and never queue or replay reminders.
- [x] (Requirements §2 R5; Design §2) Reuse existing key metrics, stock movement, occupancy, low-stock alerts, Recent Activity and My Work Queue. Leave category, hourly throughput and generic order pipeline out of the registry.
- [x] (Requirements §2 R6; Design §5) Implement accessible keyboard/month navigation, list labels/states, responsive reflow and WIMS tokens; preserve floor, reports and portal behavior.

## 4. Testing

- [x] Unit: month-boundary aggregation using canonical transaction timestamps, Asia/Manila boundaries, historical-only behavior, and no inferred dates.
- [ ] Integration: bounded activity loader, capability/scope enforcement, and no financial fields.
- [ ] Real-Postgres RLS: owner-only select/insert/update/delete; forged owner IDs and cross-user IDs denied; verify account inactivity/session revocation.
- [ ] Server action: title/date/priority validation; completion changes only a reminder; owner delete only; no workflow command invocation.
- [ ] Offline: reminder read unavailable, mutations blocked before enqueue, no reconnect replay, explicit online retry reauthorizes.
- [ ] Playwright: calendar navigation and empty/loading/unavailable states; reminder create/edit/complete/delete; screen-reader labels, focus, narrow responsive view, and separation from My Work Queue.
- [ ] Run applicable unit/integration/E2E tests, typecheck, lint and build after implementation; verify floor/portal/report regressions.

## Sign-off

- Technical Lead: User-reported approval, 2026-12-16.
- Product/Operations Lead: User-reported approval, 2026-12-16.

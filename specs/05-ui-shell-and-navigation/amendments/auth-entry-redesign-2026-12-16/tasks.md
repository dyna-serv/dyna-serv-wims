# Authentication Entry Redesign — Implementation Plan

Status: Approved
Date: 2026-12-16

## Approval gate

No application code may be written against this amendment until all three
amendment documents (requirements, design, and tasks) are approved and this
file has `Status: Approved` with both sign-offs. This plan is not approval of
the underlying invitation lifecycle change; that contract must be reconciled
with `02` and `21` first.

## Task group 1 — Reconcile account lifecycle

- [x] Compare `02` FR-2 invitation/activation requirements with the current
  `completeInvitationAcceptance` transition and `21` invitation acceptance
  contract. **Done:** the mismatch is recorded in `21` §4.2.1.
- [x] Record that account setup leaves an invited profile
  authorization-inactive until administrator activation, and use the existing
  `password_changed_at` value to identify completed setup.
- [x] Define safe behavior for re-opened, expired, replayed, and already
  accepted invitation links. Existing Auth validation remains; replay guards
  are specified in `21` §4.2.1 and still need implementation verification.
- [x] Confirm optional contact phone remains an onboarding field under `21` FR-1.
- [x] Amend the approved `21` contract to clarify administrator-only
  activation. No new persistent field is proposed, so `01` is unchanged.

## Task group 2 — Sign-in

- [x] Add an accessible password-recovery link and remove any public-signup
  implication.
- [x] Add password reveal/mask control with accessible name/state.
- [x] Preserve only safe internal `next` paths through sign-in; default to `/`
  when absent/unsafe and keep route authorization authoritative.
- [x] Add field-associated validation, pending feedback, keyboard focus, and
  appropriate global error announcements.

## Task group 3 — Invitation setup

- [x] Use invitation-neutral copy for warehouse and organization invitees.
- [x] Preserve the existing valid-session checks for PKCE, token-hash, and URL
  hash invite variants.
- [x] Align fields with the approved profile contract; do not accept client
  role/Organization/scope inputs.
- [x] Replace hardcoded password requirements with authoritative server-derived
  guidance and matching server validation.
- [x] Add password reveal controls, field-level errors, accessible match
  feedback, and the accurate pending-activation completion state.
- [x] Keep all account status and authorization changes server-validated and
  auditable.

## Task group 4 — Password recovery

- [x] Keep generic account-enumeration-safe responses and enrolled-MFA checks.
- [x] Add an email request form for missing/expired recovery sessions with a
  generic confirmation and callback into the existing token/session flow.
- [x] Align password fields and guidance with the authoritative rules.
- [x] Add reveal controls, field associations, focus/announcement behavior, and
  explicit confirmed completion navigation.

## Task group 5 — HIG and design-system review

- [x] Preserve approved Dyna-Serv brand tokens and responsive patterns,
  including the centered logo treatment requested by the Product Owner.
- [x] Review and record relevant current Apple HIG Accessibility, Layout,
  Typography, Color, Inputs, Controls, and interaction guidance.
- [ ] Complete manual keyboard-only and screen-reader checks; source review
  confirms labels, field error associations, focus targets, and announcements.
- [ ] Verify computed contrast and enlarged-text/zoom behavior; source review
  and rendered review confirm 44px+ controls and responsive layout.
- [x] Review rendered initial states at 375px, 430px, and 1440px. Error,
  pending, completion, and visible-focus screenshots remain to be reviewed.
- [x] Hand UI changes from `frontend-builder` to `design-system-auditor` and
  address the source-review findings.

## Task group 6 — Verification

- [x] Focused unit coverage includes safe destination handling and invitation
  lifecycle (invitation-session guard, invited/active status, inactive/replay
  rejection, and explicit partial success when the audit insert fails). Add
  focused field-validation and password-visibility tests, plus recovery request
  success and safe failure behavior. **Done:** 7 auth test files / 24 tests
  passed, including recovery requests, field errors, and password visibility.
- [ ] E2E coverage for successful/failed sign-in, deep-link return, invite
  token formats, invite replay/expiry, administrator-pending activation,
  recovery/MFA, and password policy.
- [ ] Accessibility review covers labels, error associations, focus order,
  announcements, keyboard operation, and contrast.
- [ ] `npx tsc --noEmit` currently fails on unrelated in-progress select-control
  typing in `AutoSubmitSelect.tsx`, `FilterSelect.tsx`, `SearchableSelect.tsx`,
  and `Select.tsx`; the auth changes are not in those diagnostics. Earlier
  `npm run build` was blocked by the unrelated import chain
  `lib/ai/auth/assistant-context.ts` → `components/ai/AssistantLauncher.tsx` →
  `components/global/ShellChrome.tsx`, where a `server-only` module is imported
  into a Client Component. Resolve those project-level failures before marking
  verification complete.

## Sign-offs

- [x] Product Owner approval — User, “we approve,” 2026-12-16.
- [x] Second specification sign-off — System standing auto-sign-off
  convention after design reconciliation, 2026-12-16.

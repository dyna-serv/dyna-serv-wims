# Authentication Entry Redesign — Design Amendment

Status: Approved
Date: 2026-12-16

## Dependencies

- `02-rbac-roles`: identity, invitation-only enrollment, inactive profile
  authorization, administrator activation, generic public auth responses.
- `04-services-and-infrastructure`: Supabase Auth, server session, recovery,
  rate limit, email, and environment contracts.
- `05-ui-shell-and-navigation`: safe deep-link return, shared visual tokens,
  accessibility, office control sizes, and global feedback behavior.
- `21-user-profile-and-settings`: profile fields, password changes, expiry,
  MFA, and authoritative password rules.
- No new canonical tables are intended by this presentation amendment. If
  contract reconciliation shows a persistence change is required, the owning
  data-model and RBAC specs must be amended and approved before migration code.

## Surface and flow

### Sign-in (`/login`)

Use one focused, single-column form. Present the product mark, a direct heading,
one short instruction, then email and password in that order. Keep the password
recovery link next to the password field. Place the primary action immediately
after the fields, followed by a concise invitation-only access note. Do not
present tabs or a “Create account” alternative.

Email uses `type=email`, `autocomplete=email`, and `required`; password uses
`autocomplete=current-password`. The show/hide control is a separate `type`
button, has a changing accessible name, and stays inside a 44px target. The
server action remains the authority for authentication and generic errors.

Capture `next` through the existing safe-auth destination helper and retain it
only after validation. After success, redirect to the safe internal path or `/`.
Do not render a protected destination before destination authorization.

### Invitation setup (`/accept-invite`)

Use invitation verification as a distinct first state, followed by a short
account setup form only after the invite session is validated. Keep the copy
role-neutral. If the validated Auth user email is shown, render it read-only
and do not treat it as the identity key.

Form order: full name; optional contact phone per `21` FR-1; new password;
password confirmation; primary action. Do not request
Organization or role data. Show password requirements beside the new-password
field, derived from approved server settings. Add reveal controls to both
password inputs. Confirmation match/mismatch text is associated with the
confirmation field and announced without moving focus on every keystroke.

Invalid/expired invite, session verification, pending save, setup saved, and
administrator-pending-access are distinct states. Follow `21` §4.2.1: preserve
`invited` status after setup, preserve `active` if an administrator already
activated the profile, and reject `inactive` profiles. Never claim that
authorization is active until the server confirms the approved activation
state.

### Password recovery (`/password-recovery`)

When no valid recovery session exists, show an email request form. Give the same
generic confirmation whether or not an account matches the submitted email;
expired links return to this request form with a clear explanation. Keep the
existing token/session and MFA sequence. Apply the same form width,
field labels, password policy presentation, show/hide control, associated
errors, pending behavior, and confirmed outcome pattern. Recovery responses
remain generic where account existence might otherwise be exposed.

## Shared interactions and accessibility

- Use semantic `main`, heading, form, label, button, and link elements.
- Keep DOM order equal to reading and keyboard order. Every input has a visible
  label; helper and error text uses stable IDs in `aria-describedby`.
- Set `aria-invalid` only on fields that failed validation. Focus the first
  invalid field after submit, or announce a page-level service error.
- Use `role=alert` for blocking failures and a polite live status for pending
  or confirmed state changes. Do not use toast-only validation.
- Retain values after retryable failures. Disable only the submit action while
  the request is in progress; announce its pending state.
- Use approved colors/tokens and verify text contrast. Pair status color with
  text and an icon/shape where useful.
- Meet 44×44px office targets, visible keyboard focus, adequate control
  spacing, zoom/text enlargement, reduced-motion preferences, and 375px/430px
  mobile layouts.

## Apple HIG traceability

Review against the live HIG topics for Accessibility, Layout, Typography,
Color, Inputs, Buttons, keyboard interaction, and applicable Patterns. Principles applied include
perceivable and adaptable communication, legible hierarchy, grouping related
fields, responsive layout, sufficient control sizing/spacing, and familiar
inputs. Record exact guidance consulted at implementation review because the
HIG is updated over time. Use web semantics and WCAG-aligned checks for this
web surface; Apple-native component prescriptions are out of scope.

### Implementation review — 2026-12-16

- **Accessibility:** visible labels, field-associated errors, deliberate
  first-invalid-field focus, named password visibility actions, and text-based
  status feedback; status meaning is not carried by color alone.
- **Layout and typography:** related fields stay in a single reading order;
  the form remains a single column at 375px, 430px, and desktop widths, with
  scrollable content and readable existing Inter type roles.
- **Color:** the approved Dyna-Serv palette is retained. Pending activation
  uses the pending token and explicit pending copy; confirmed active setup uses
  the available token and explicit active copy.
- **Inputs and interaction:** semantic email/password input types and
  autocomplete values, standard links/buttons, keyboard-operable reveal
  controls, visible focus styles, and 44px-or-larger primary controls.
- **Subdomain context:** the Product Owner selected the centered corporate
  logo lockup and wider white card from the supplied reference. The sign-in
  card uses the corporate wordmark, a clear Welcome heading, and one primary
  action; the invitation-only note clarifies access without adding website
  navigation to the short task.
- **Review limits:** 375px, 430px, and 1440px initial states were captured.
  Manual screen-reader/keyboard checks, computed contrast, enlarged-text
  behavior, and error/pending/completion renders remain follow-up checks.
- **Current HIG re-review — 2026-12-20:** Rechecked Apple HIG Accessibility,
  Layout, Typography, and Buttons. The login polish keeps the single-column
  reading order, gives the primary action clear visual priority, uses stable
  control sizes instead of viewport-height scaling, and keeps hit targets at
  or above 44px. These web patterns apply the relevant guidance without
  claiming Apple-platform conformance.

References consulted: Apple HIG [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility/), [Layout](https://developer.apple.com/design/human-interface-guidelines/layout/), [Typography](https://developer.apple.com/design/human-interface-guidelines/typography/), [Color](https://developer.apple.com/design/human-interface-guidelines/color/), [Inputs](https://developer.apple.com/design/human-interface-guidelines/inputs/), [Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons/), and [Keyboards](https://developer.apple.com/design/human-interface-guidelines/keyboards/). The web implementation applies relevant principles through HTML and ARIA semantics, not Apple-native components.

References: [Apple Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines/), [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility/), and [Layout](https://developer.apple.com/design/human-interface-guidelines/layout/). Consult the current topic pages that apply during implementation review.

## User-facing messages

Message text and status behavior SHALL follow
`specs/00-steering/error-message-writing-guide.md`. In particular:

- sign-in failures do not reveal account existence;
- invitation verification failures offer a safe resend/contact path;
- invalid field messages name the visible field and the correction;
- a saved account setup is not described as active access unless activation
  is confirmed;
- recovery completion is shown only after the authoritative Auth operation
  succeeds.

## Sign-off

- [x] Product Owner approval — User, “we approve,” 2026-12-16.
- [x] Second specification sign-off — System standing auto-sign-off
  convention after design reconciliation, 2026-12-16.

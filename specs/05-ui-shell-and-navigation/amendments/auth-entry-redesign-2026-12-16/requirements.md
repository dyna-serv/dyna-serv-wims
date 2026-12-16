# Authentication Entry Redesign — Requirements Amendment

Status: Approved
Date: 2026-12-16

## Scope

Redesign the existing sign-in (`/login`), invitation acceptance
(`/accept-invite`), and password recovery (`/password-recovery`) surfaces as one
accessible account-entry journey for invited warehouse staff and organization
users. Preserve the approved invitation-only account model. Do not add public
self-registration or let invitees choose roles, Organizations, or access
scopes.

This amendment supplements `05-ui-shell-and-navigation`. Identity, activation,
authorization, and credential policy remain governed by `02-rbac-roles`,
`04-services-and-infrastructure`, and `21-user-profile-and-settings`.

## Requirements

### R1 — Sign-in form and recovery path

1. Sign-in SHALL provide visible, programmatically associated labels for
   required email and password fields, with appropriate autocomplete values.
2. The password field SHALL provide a keyboard-operable show/hide control with
   an accessible name and state.
3. Sign-in SHALL provide an obvious password-recovery link.
4. The page SHALL explain that access is invitation-based and direct people
   who need access to their administrator. It SHALL NOT expose a public
   registration action or disclose whether an account exists.
5. The form SHALL prevent duplicate submissions while pending and identify
   retryable service failures with a useful next step.

### R2 — Safe return destination

1. A valid internal return path captured before sign-in SHALL be preserved
   across successful sign-in.
2. External, protocol-relative, malformed, or otherwise unsafe destinations
   SHALL be rejected and fall back to `/`.
3. Destination access SHALL be re-authorized by the destination route. A
   client-provided path SHALL never grant access.

### R3 — Invitation setup fields and access boundary

1. Setup SHALL require a valid invitation session and SHALL not render a
   general-purpose registration form.
2. The form SHALL collect the required display name, optional contact phone,
   new password, and password confirmation, consistent with `21` FR-1.
3. The invite email MAY be displayed read-only when it comes from the validated
   Auth session. No email, role, Organization, or scope may be trusted from
   editable client input to establish identity or authorization.
4. Invitees SHALL not select or modify role, Organization, or access scope.
5. Copy SHALL address staff and organization invitees neutrally and explain
   that an administrator prepared their access.

### R4 — Invitation completion and activation lifecycle

1. Credential/profile setup SHALL NOT grant authorization by itself.
2. The server action SHALL follow the approved clarification in
   `21-user-profile-and-settings/design.md` §4.2.1 for invitation credential
   setup, completion, and administrator activation. Expired and replayed links
   SHALL follow the approved Auth/session boundaries in `02` and `04`.
3. Until an authorized administrator activates the profile, the interface
   SHALL communicate that access is pending and SHALL not claim access is
   active. A setup confirmation SHALL distinguish saved details from granted
   access.

### R5 — Password requirements

1. Invitation setup and recovery SHALL use the authoritative server-side
   password rules from approved security settings.
2. User-facing guidance SHALL reflect the same active rules. Client checks
   SHALL provide immediate assistance but SHALL not replace server validation.
3. Password confirmation SHALL have associated inline mismatch feedback and
   preserve entered values after recoverable validation errors.
4. Password fields SHALL offer accessible show/hide controls without clearing
   the input.

### R6 — Recovery

1. Recovery SHALL retain Supabase Auth token/session validation, generic
   account-enumeration-safe responses, and applicable enrolled-MFA gates.
2. Recovery SHALL use the same authoritative password rules, form-feedback
   behavior, and accessible password controls as invitation setup.
3. A confirmed completion state SHALL provide a clear route back to sign-in.

### R7 — Feedback and accessibility

1. Each field-level error SHALL identify the field and be programmatically
   associated using accessible descriptions and invalid state.
2. Global errors, loading states, pending activation, expired/invalid
   invitations, and confirmed outcomes SHALL use appropriate semantic alert or
   status announcements and follow the canonical error-message writing guide.
3. Status SHALL not rely on color alone. Focus SHALL move or be announced
   intentionally after failed submission and successful navigation.
4. Forms SHALL support keyboard use, visible focus, screen-reader labels,
   enlarged text/zoom, and narrow viewports without horizontal scrolling.
5. Office controls SHALL meet the 44×44px touch-target minimum in the steering
   UI plan. Related controls SHALL have enough separation to prevent
   accidental activation.
6. Text SHALL remain readable with sufficient contrast and without essential
   information hidden in placeholder text, color, or tiny helper copy.

### R8 — Responsive hierarchy and brand

1. The primary action and key form instructions SHALL appear in clear reading
   order, with related fields grouped and secondary detail progressively
   disclosed where useful.
2. Layout SHALL adapt at narrow and wide viewports and when text size grows.
3. The redesign SHALL preserve the approved Dyna-Serv visual identity and
   workflow contracts.

### R9 — Apple HIG review

1. This redesign and each future redesign SHALL consult the applicable current
   Apple Human Interface Guidelines as directed by the Product Owner on
   2026-12-16.
2. The review SHALL record relevant topics and decisions, at minimum covering
   accessibility, layout/adaptability, typography, color/contrast, inputs,
   controls, feedback, and navigation as applicable to the surface.
3. For this web app, applicable principles SHALL be translated into web
   patterns. Native-only Apple treatments SHALL not be copied without a
   platform requirement, and the application SHALL not claim Apple platform
   conformance.

Reference: [Apple Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines/).

The invitation acceptance versus activation state transition follows the
approved clarification in `21-user-profile-and-settings/design.md` §4.2.1:
acceptance saves credentials/profile details but leaves an invited profile
authorization-inactive; only the administrator workflow in `02` activates it.

## Sign-off

- [x] Product Owner approval — User, “we approve,” 2026-12-16.
- [x] Second specification sign-off — System standing auto-sign-off
  convention after design reconciliation, 2026-12-16.

# User Profile & Settings — Requirements

Status: Approved
Updated: 2026-08-14 (Aligned with Unified UI/UX & Visual Design System)

## 1. Purpose and scope

This feature defines user profile management (`/profile`) and administrative settings / user management (`/settings`), acting as the visual counterpart to `02-rbac-roles`.

### Terminology Alignment
Across all user-facing settings screens, forms, headers, and modals:
- **Organization** replaces Party.
- **Inventory Model** replaces Flow Type.
- **Organization Portal** replaces Party Portal.

*(Note: `parties`, `party_user`, `user_party_scopes`, and `flow_type` remain canonical database identifiers.)*

## 2. Actors and surfaces

- **All Authenticated Users** — access `/profile` to view account details, reset passwords, and toggle user preferences.
- **Administrators & Users with `users.read` / `users.manage`** — access `/settings` to manage user accounts, assign RBAC roles (`warehouse_staff`, `supervisor`, `administrator`, `party_user`), and bind Organization scopes (`user_party_scopes`).

## 3. Functional requirements

### FR-1: User Profile (`/profile`)
1. All authenticated users access `/profile` to update `displayName` and `contactNumber`.
2. Password reset flow and UI preference toggles.

### FR-2: Administrative Settings & User Management (`/settings`)
1. Gated by `users.read` / `users.manage` capabilities.
2. Searchable, filterable user management data grid.
3. User invitation, suspension, and role assignment (`warehouse_staff`, `supervisor`, `administrator`, `party_user`).
4. Organization scope binding (`user_party_scopes`): when assigning `party_user`, selecting an Organization (`party_id`) is required.

### FR-3: Visual Design & 3-Component Error Feedback
1. Level 0 Cream White (`#F3F6FE`) background, Level 1 Solid White (`#FFFFFF`) cards with `#0A2FAE` Vibrant Blue accents, and Inter + Inter typography.
2. All form validation and server action errors display 3-component error feedback (**What happened**, **Why it failed**, **Next Action / Solution**).

### FR-5: Profile section disclosures

1. Account, Security, and Preferences SHALL remain on one continuous `/profile`
   page and SHALL be independently expandable and collapsible. They SHALL NOT
   become separate routes or sequential screens.
2. Account SHALL be expanded by default. Security and Preferences SHALL start
   collapsed so the primary profile task remains immediately visible while the
   page is shorter at first load.
3. Each disclosure control SHALL expose its expanded state, support keyboard
   and touch, and retain the approved 56px minimum target for this shared floor
   surface. Its section title and concise description remain visible when
   collapsed.

### FR-6: Administrative settings density and feedback

1. General and Security settings sections and logical subgroups SHALL be
   independently collapsible with their heading and short description visible
   while collapsed.
2. Settings sections SHALL start collapsed. A validation failure SHALL expand
   every containing section and subgroup so the inline field correction is
   visible. Existing save, error, loading, and unsaved-change feedback SHALL
   remain available in the shared save bar.
3. The Device sessions list SHALL paginate at five records per page by default
   with 5/10/20 page-size choices. Its mobile cards SHALL keep operator,
   device, status, and the record's disconnect action visible, with verbose
   browser and network details behind a disclosure.
4. The document template preview SHALL open from a labeled button in a dialog
   on desktop and mobile. It SHALL preserve page proportions and allow
   scrolling inside the preview region on narrow screens.

## 4. Acceptance criteria

- [ ] Users access `/profile`; Administrators and authorized users access `/settings`.
- [ ] User-facing UI labels use Organization, Inventory Model, and Organization Portal exclusively.
- [ ] User management binds `party_user` to specific Organization scopes (`user_party_scopes`).
- [ ] 3-component error feedback is present on all form and server errors.
- [x] Profile Account, Security, and Preferences disclose independently on the continuous page with the specified initial state and accessible touch/keyboard controls.
- [x] Settings disclosures preserve visible validation corrections and save feedback.
- [x] Device sessions paginate with the specified mobile-card summary and detail disclosure.
- [x] The document preview opens in a responsive dialog and preserves page proportions.

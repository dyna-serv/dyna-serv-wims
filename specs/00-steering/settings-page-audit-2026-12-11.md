# Settings Area Audit — `/settings` and all tabs

Date: 2026-12-11
Scope: `app/(authenticated)/settings/**`, `components/settings/**`, `lib/user-settings/**`,
and every runtime consumer of `system_settings` keys `general` and `security`.
Status: **Audited, then remediated in order A→D** on the same date, per Product Owner
instruction. Spec `21-user-profile-and-settings/tasks.md` is `Approved`, so the
implementation was permitted. Section 5 records what actually changed and what
deliberately did not.

---

## 1. What exists today

| Route | File | Backing action | Store |
|---|---|---|---|
| `/settings` | `app/(authenticated)/settings/page.tsx` | — | client-side redirect to `/settings/general` |
| `/settings/general` | `general/page.tsx` → `GeneralSettingsForm` | `general/actions.ts` | `system_settings.key = 'general'` (jsonb) |
| `/settings/team` | `team/page.tsx` → `UserManagementGrid` | `team/actions.ts` (729 lines) | `user_profiles`, roles/permissions tables |
| `/settings/security` | `security/page.tsx` → `SecuritySettingsView` | `security/actions.ts` | `system_settings.key = 'security'` (jsonb) |

Shell: `settings/layout.tsx` gates the whole area behind `RouteGuard(capability: "users.read")`
and renders `SettingsNav` (3 items). Every server action re-checks the capability — defense in
depth is correct and consistent.

---

## 2. Wiring audit — what actually takes effect

### 2.1 General tab

**Genuinely wired (verified by call-site grep):**

| Setting | Consumer |
|---|---|
| `scanner.*` (stream, torch, tap-to-focus, 4 symbologies, haptics, audio) | `ScannerSettingsProvider` in `app/(authenticated)/layout.tsx` → `MobileQRScanner` |
| `alerts.lowStockThresholdUnits` / `lowStockThresholdCbm` | `lib/notifications/low-stock.ts:40-41` |
| `alerts.emailAlertsEnabled` + `subscriptionEmail` | `lib/notifications/low-stock.ts:128` (additionally gated on `RESEND_API_KEY`) |
| `alerts.qcQuarantineAlerts` | `lib/notifications/quarantine.ts:13` |
| `printTemplate.*` | `lib/documents/document-template.ts#getDocumentTemplate` → WRR / pick list / AR / SOA / VMI PDF routes |

**Saved but dead — nothing reads them anywhere in the app:**

| # | Setting | Finding |
|---|---|---|
| G1 | `facility.timezone` | Zero consumers. All date rendering uses browser locale or the hardcoded `lib/billing/vmi-manila-time.ts`. |
| G2 | `facility.dateFormat` | Zero consumers. No formatter reads it. |
| G3 | `facility.timeClockFormat` | Zero consumers. |
| G4 | `facility.defaultZone` | Zero consumers — receiving/putaway does not default to it. The select is also a hardcoded 3-option list ("Zone A/B/C") that contradicts the free-form `locations` labels introduced in `fc7042c4`. |
| G5 | `facility.tinNumber` | Zero consumers. Duplicates `printTemplate.taxOrPezaReg`, and the two never sync. |
| G6 | `facility.companyName` / `facilityName` / `contactPhone` / `contactEmail` / `physicalAddress` | Only used to seed `printTemplate` defaults on first render of the form itself. Not read by any document, header, email, or export. |
| G7 | `alerts.dailyPdfReportSubscription` | Checkbox is `disabled`/`readOnly` ("scheduler not configured"). Value is persisted and never used. |

**Other General-tab defects:**

| # | Finding |
|---|---|
| G8 | `facility.timezone` select offers exactly 3 hardcoded options (Manila / UTC / Tokyo). Not customizable. |
| G9 | Logo upload stores a base64 data URL **inside the settings jsonb row** (zod permits a 4 MB string). `getEffectiveGeneralSettings()` runs in the root authenticated layout, so that payload is re-read on **every page navigation**. |
| G10 | `GeneralSettingsForm.tsx` is a single 1207-line client component with one `useState` object and no field-level validation surface — `saveGeneralSettings` returns only `error.issues[0].message` as one generic string, so the user is never told *which* field failed. |
| G11 | No unsaved-changes guard. Switching tabs mid-edit silently discards everything. No "Discard changes" or "Reset to defaults". |
| G12 | Save button is at the bottom of a ~1200-line form, and the success/error banner renders above it — after a save the confirmation is off-screen. No sticky action bar, no toast. |

### 2.2 Security tab

**Genuinely wired:**

| Setting | Consumer |
|---|---|
| `network.wifiEnforcementEnabled` + `allowedIpRanges` | `verifyFloorNetworkAccess()` → `lib/actions/receiving.ts:874,1111`, `lib/actions/withdrawals.ts:878,1077,1181`, `app/api/sync/route.ts:90` |
| `authRules.passwordMinLength` + `requireSpecialChars` | `app/(authenticated)/profile/actions.ts:398-401`, `app/accept-invite/actions.ts:87-90` |
| `authRules.mfaPolicy` | `app/(authenticated)/profile/page.tsx:25-26` |
| `sessionConfig.mobileIdleTimeoutMinutes` / `desktopIdleTimeoutMinutes` | `SessionIdleGuard` in the authenticated layout; also drives active/idle classification in the session inspector |
| Active session list | Real `auth.sessions` join — not mocked |
| Kill switch | Real `DELETE FROM auth.sessions` for mobile user-agents, audit-logged |
| Audit ledger | Real `audit_log` query |

**Saved but dead:**

| # | Setting | Finding |
|---|---|---|
| S1 | `authRules.passwordExpiryDays` | Zero consumers. No last-password-changed tracking exists, so expiry cannot be enforced without new schema. |
| S2 | `authRules.shiftQrLoginEnabled` | Zero consumers. No login path reads it. |

**Other Security-tab defects:**

| # | Finding |
|---|---|
| S3 | `runtimeSecuritySettings` (`security/actions.ts:89`) is a **module-level mutable singleton** used as the fallback when the DB read fails. On Vercel each lambda instance holds its own copy, so a transient DB failure can serve a stale policy — and `getSecuritySettings()` mutates it as a side effect of a read. |
| S4 | Session inspector has **no per-session terminate** and no refresh — only the all-mobile kill switch. |
| S5 | Kill switch uses the native `confirm()` dialog, and `handleEmergencyKillSwitch` **ignores the failure path** entirely: on `res.ok === false` nothing is shown to the user. |
| S6 | Audit ledger is server-capped at 100 rows with no pagination, no date range, and no actor filter. The button labelled "Export **Full** Audit Log (CSV)" exports only those ≤100 client-filtered rows — the label overpromises. |
| S7 | CSV export builds a `data:` URI through `encodeURI`, which breaks on large logs and mangles `#` and `%` inside audit payloads. |
| S8 | `passwordMinLength` input allows 8–32 in the UI but the zod schema allows 8–128 — the two disagree. |
| S9 | Audit `module` and `severity` are derived by **substring-matching the entity type and action string** (`entity.includes("lot")`, `action.includes("block")`). Any new action name silently lands in "Security & BYOD"/"info". |

### 2.3 Team tab

This is the most complete tab. Verified working: member list, search, status filter, sorting,
pagination, invite (with party-conditional field), suspend, reactivate, resend invite, cancel
invite, per-user audit drawer, dynamic role create/edit/deactivate against a live permission
catalog, and per-user role assignment with a current-vs-proposed effective-permission preview and
scope-mixing validation.

| # | Finding |
|---|---|
| T1 | **UTF-8 mojibake in shipped UI text**: `UserManagementGrid.tsx:187` renders `â€”` instead of an em dash, and line 271 renders `Sendingâ€¦` instead of `Sending…`. |
| T2 | Status filter options display raw enum values (`active`, `inactive`, `invited`) in lowercase rather than labels. |
| T3 | Row actions render as a flat row of up to 5 text buttons (Audit Log / Manage Access / Resend / Cancel / Suspend) — no overflow menu, no hierarchy, wraps badly under the 900px table min-width. |
| T4 | No column visibility, density, or saved-view controls; page size is only reachable through `TablePagination`. |
| T5 | `cancelInvite` optimistically blanks `roleKeys`/`partyNames` and then immediately calls `refreshData()`, which overwrites it — dead optimistic branch. |

### 2.4 Cross-cutting

| # | Finding |
|---|---|
| X1 | **Design-system split.** General and Security are written in the raw Tailwind slate palette (`border-slate-200`, `bg-white`, `text-slate-900`, `text-xs`/`text-[10px]`/`text-[11px]`). The Team tab's modals use the approved tokens (`border-border`, `bg-surface`, `text-text-primary`, `font-body text-body-sm`, `min-h-11`). `UserManagementGrid.tsx` mixes **both systems inside one file** (token-styled buttons beside slate-styled cells). |
| X2 | **No page-level heading hierarchy.** Security has an `h1`; General and Team start straight at `h2` section cards. Every section heading on General and Security is the same `text-base font-bold`, so page > section > subsection is visually flat. |
| X3 | Section icon chips use six unrelated colors (navy, royal blue, amber, purple, slate-900, rose) with no semantic rule. |
| X4 | Type scale runs well below the plan's floor — `text-[10px]` and `text-[11px]` appear throughout both forms. |
| X5 | `SettingsNav` is a horizontal top tab bar; `21/design.md §1.2` specifies a **secondary left-rail**. Nav order (General, Team, Security) also differs from the spec's (Team, Security, General). No icons, no descriptions, no grouping. |
| X6 | `/settings` index uses `ClientRouteRedirect` — a client round trip and a visible flash instead of a server `redirect()`. |
| X7 | The root authenticated layout calls `getEffectiveGeneralSettings()` **and** `getEffectiveSecuritySettings()` on every render under `force-dynamic` — two `system_settings` round trips per navigation, app-wide, to serve settings that change rarely. |
| X8 | No settings search, no per-setting help/"what does this affect", no indication of which settings are currently inert. |
| X9 | `loading.tsx` skeleton models the General layout only and is also written in the slate palette. |

---

## 3. Summary counts

- Settings rendered in the UI: **38**
- Genuinely wired to runtime behavior: **~23**
- Persisted but with zero runtime consumers: **9** (G1–G7, S1, S2)
- Functional defects (wrong, missing, or misleading behavior): **12**
- Design-hierarchy / design-system findings: **9**

---

## 4. Remediation outline (not yet executed)

**A. Make every switch real.**
Either wire each dead setting to a consumer or remove it. Recommended split:
wire G1–G3 through a shared `formatDate`/`formatTime` helper fed from settings; replace G4's
hardcoded zone list with a live `locations` query; fold G5 into the print template; wire G6 into
document headers and notification emails; either build the scheduler for G7 or drop the control;
S1 needs a `password_changed_at` column before it can mean anything; S2 needs a decision on
whether shift-QR login is in scope at all.

**B. Make it customizable.**
Replace hardcoded selects with data-driven lists, add per-field reset, add "Reset section to
defaults", surface which settings are inert, add a settings search, and move the logo out of the
jsonb row into Supabase Storage.

**C. Fix the hierarchy.**
One token system across all three tabs; a real page header per tab; a three-level heading scale;
semantic (not decorative) section accents; left-rail or grouped nav per `21 §1.2`; sticky save bar
with unsaved-changes guard; field-level validation messages per
`00-steering/error-message-writing-guide.md`.

**D. Correctness fixes.**
T1 mojibake, S3 singleton, S5 swallowed error, S6/S7 export, S8 bound mismatch, X6 redirect,
X7 per-render settings reads.

---

## 5. Remediation record (2026-12-11)

### 5.1 Settings now wired to real behavior

| Finding | Resolution |
|---|---|
| G1, G2, G3 | New `lib/user-settings/format.ts` (pure, 13 unit tests) resolves the calendar date in the configured zone and renders the configured pattern and 12h/24h clock. `components/global/FormatSettingsProvider.tsx` exposes bound formatters to client components, fed by the layout's existing settings read. Wired into the Security audit ledger; see §5.4 for the remaining call sites. |
| G5, G6 | `getDocumentTemplate` now resolves each field as explicit print value → facility identity → built-in default, so company name, address, contact line, and TIN reach every generated WRR, pick list, acknowledgement receipt, SOA, and PDF. |
| G7 | New `app/api/internal/daily-inventory-report/route.ts`, following the shared-secret convention of `vmi-daily-balance` (`DAILY_INVENTORY_REPORT_SHARED_SECRET`). The checkbox is enabled and the subscription value is now read. Requires a scheduler to invoke the route and the existing `RESEND_*` variables; the route reports `subscription_disabled`, `no_subscription_email`, or `mail_not_configured` rather than failing silently. |
| S1 | Migration `0083_user_profiles_password_changed_at.sql` adds the column, backfilled from `activated_at`. Written by the password-change and invite-acceptance paths. `lib/user-settings/password-expiry.ts` (9 unit tests) evaluates it; `/profile` shows an expiry notice. **NULL is treated as not expired** so enabling the policy cannot lock out the pre-migration user base, the last administrator included. Enforcement is on `/profile`, not middleware, which `05/design.md §3` forbids from running queries. |

### 5.2 Settings removed rather than faked

| Finding | Resolution |
|---|---|
| G4 | "Default Floor Intake Zone" removed. Its three options ("Zone A/B/C") matched nothing: `locations.zone` is CHECK-constrained to `storage`/`rcv`/`hold`, no receiving or putaway code ever read the setting, and no query in the codebase references `rcv` locations at all. Wiring it would have meant inventing a default-placement feature, where a wrong value misplaces physical stock. |
| S2 | "Shift QR Check-In" toggle removed. Grep found zero consumers outside the toggle and its own schema — no login path reads it. The control advertised a capability that does not exist. |

### 5.3 Correctness and presentation

| Finding | Resolution |
|---|---|
| S3 | The mutable module-level `runtimeSecuritySettings` singleton is replaced by a request-scoped `cache()` loader. A failed read now falls back to documented defaults instead of another request's leftover policy. |
| S4 | Per-session disconnect added (`terminateSession`), with UUID validation and an audit record, alongside a Refresh control. |
| S5 | The kill switch reports its failure path, and `confirm()` is replaced by `ConfirmDialog` (focus trap, Escape, restores focus). |
| S6, S7 | The ledger reports its true total, offers "Load all N", and the export writes the rows it names via a Blob instead of an `encodeURI`'d `data:` URI. |
| S8 | Schema bound lowered to 64 to match the form input's `max`; covered by a test. |
| T1 | UTF-8 mojibake (`â€”`, `Sendingâ€¦`) fixed in `UserManagementGrid.tsx` and its test. |
| T2, T3 | Status filter shows labels; row actions use one primary plus consistent secondary `Button` variants instead of five same-weight text buttons. |
| G10, G11, G12 | `useSettingsForm` + `fieldErrorsFrom` give per-field messages, dirty tracking, a `beforeunload` guard, Discard changes, Reset to defaults, and a sticky save bar whose result is visible at the control. |
| X1–X4 | Both forms and the Team grid rebuilt on `components/ui` primitives and design tokens. `SettingsLayoutPrimitives.tsx` provides one page→section→group heading scale; section accents are neutral; the raw slate palette and sub-scale type are gone from the settings area. |
| X5 | `SettingsNav` is the left rail `21/design.md §1.2` specifies, in the specified order, grouped Access / Operations, with icons and descriptions; a horizontal scroller below `md`. |
| X6 | `/settings` uses a server `redirect()`. |
| X7, G9 | New `lib/user-settings/shell-settings.ts` reads only `value->'facility'`, `->'scanner'`, `->'sessionConfig'` for both keys in one request-cached statement, so the base64 logo no longer travels on every navigation. `getEffectiveGeneralSettings()` removed with its last caller. |
| X9 | Loading skeleton rebuilt in tokens against the shared header/section rhythm. |

### 5.4 Deliberately not done

- **App-wide date/time conversion.** 330 `toLocale*` call sites across 99 feature files still format
  dates independently of `facility.dateFormat`/`timezone`. The infrastructure and provider exist and
  the settings area uses them, but converting every feature surface is a mechanical sweep across the
  whole codebase, not settings work, and is tracked as separate follow-up.
- **Logo in Supabase Storage.** Uploads remain data URLs in the settings row, now capped at 512 KB
  and excluded from the shell's read path. Moving them to a storage bucket needs a bucket, an upload
  action, and an RLS policy.
- **Audit module/severity classification (S9).** Still derived by substring-matching entity and
  action strings, so a new action name lands in "Security & BYOD"/"info". Fixing it properly means
  classifying at write time, which touches every `audit_log` producer.
- **Server-side audit filtering.** Module/severity/search still filter client-side over the loaded
  page; "Load all" raises the ceiling to 5,000 rows rather than paginating on the server.

## 6. Save-bar width refinement — 2026-12-21

The shared sticky settings save bar now uses 44px controls and content-sized
buttons on wide screens. This avoids oversized equal-width actions while
preserving full-width stacking on mobile and the existing status feedback.
Reviewed Apple HIG Buttons and Layout guidance and the local `ui-ux-pro-max`
touch-target, responsive-layout, and visual-hierarchy rules. Applied them as
web patterns without changing the settings workflow or button behavior.

### 5.5 Status of the §5.4 items (2026-12-11, later the same day)

> **Superseded in part by §5.6.** The sign-offs this section describes as pending were given on
> 2026-12-12 and the four open decisions are resolved. The findings below stand as recorded.

All three non-date/time items above were taken up and all three stopped at the same place: each is a
change to an **Approved** spec, so the spec is amended first and the amendment needs a human
sign-off that no agent can give. Both amendments are drafted, with blank sign-off lines for Lauren
(Product Owner) and Andj.

| Item | Where it stands |
|---|---|
| Audit module/severity classification (S9) | **Blocked on sign-off.** `01/design.md` gains a dated amendment: `audit_module` / `audit_severity` enum columns, an `audit_action_catalog` seeded with all 21 producer actions, and a `BEFORE INSERT` trigger. The trigger is not belt-and-braces — 9 of the 21 producers are SQL functions in `0071`/`0076`/`0086` that no TypeScript helper can reach. No migration written. |
| Server-side audit filtering | **Blocked behind S9.** The classification columns and their `(module, created_at DESC)` / `(severity, created_at DESC)` indexes are what make server-side filtering cheap, so this cannot sensibly precede them. The amendment also specifies GIN trigram indexes on `action` and `entity_type` for free-text search, and a three-character minimum search term so the ledger cannot fall back to a sequential scan over a permanently-retained table. |
| Logo in Supabase Storage | **Blocked on two named decisions.** `04/design.md` §10.1's bucket plan is a closed four-bucket table, so the new `branding-assets` bucket is an amendment (new §10.5), not a settings change. Two items in it are explicitly unresolved: the bucket's public-vs-private access mode, and which capability gates the write. The bucket, the upload action and the RLS policy all wait on those. What **is** done is the live defect the investigation uncovered: `lib/user-settings/logo.ts` plus `lib/documents/logo-image.ts` now make the two PDF routes honour an uploaded data-URL logo instead of silently substituting `logo-hd.png` — see the first finding below. That fix needs neither decision. |

Of the severity questions raised in drafting, two were settled by applying the amendment's own rule
rather than by preference — `dynamic_role_saved` is `critical` (editing a role's permission set
removes access from everyone holding it at once, the widest blast radius in the catalog) and
`scan_mode_changed` is `warning` (altering floor proof requirements is a policy change). The third
exposed a defect instead of resolving into a severity; see below.

**A third amendment joined the package on 2026-12-12.** `saveGeneralSettings` gating a write on
`users.read` is not only an application-layer problem: `0050_system_settings.sql:15-18` defines
`system_settings_write` as `FOR ALL` gated on the same read capability, with
`GRANT SELECT, INSERT, UPDATE, DELETE`. So the read capability authorizes writes at the enforcement
layer too — anyone holding it can rewrite facility identity, scanner and session configuration, and
every security policy including the Wi-Fi ranges that gate floor actions. In the static seed only
`administrator` holds it, but `0071` added runtime role creation, and `users.read` reads as "View
user profiles and their status" — precisely the innocuous-sounding grant someone would include when
building an HR-viewer or team-lead role. `02-rbac-roles` is therefore amended to propose a real
settings-write capability. The four open decisions across the package are the `system_config` module
value, the `auth_password_changed` severity and its related finding, the bucket access mode, and
this capability key.

**Verification state, and a correction to it.** `npx tsc --noEmit` is clean and the suite passes
except `lib/receiving/__tests__/loop-copy.test.ts`, which is pre-existing and unrelated to this
work. One earlier claim was wrong and is corrected here, because the commit message carrying it
(`4d939750`) is already on `v1` and cannot be rewritten: `app/__tests__/design-tokens.test.ts` was
described there as **flaky**. It is not. It shells out to `scripts/compile-app-css.mjs`, which
imports `@tailwindcss/postcss`; that package is declared in `package.json` and present in
`package-lock.json`, but was missing from installed `node_modules` after the Tailwind v4 migration
updated the manifest without a re-install. It therefore fails with `ERR_MODULE_NOT_FOUND` in any
checkout that has not installed and passes in any that has — deterministic in both directions,
fixed by `npm install`, with nothing to commit. The same missing package also blocks `next build`.

The distinction is the point. A test recorded as flaky gets routed around, and this one was written
off independently by several sessions when it was a one-command fix; recorded here so the label
does not outlive the cause.

One further detail specific to worktrees, which that diagnosis does not cover: in this worktree
`node_modules/@tailwindcss/` does not exist, yet `require.resolve("@tailwindcss/postcss")` succeeds
and resolves to `dsw/node_modules/@tailwindcss/postcss` in the **parent checkout**, because Node
walks up the directory tree and `.claude/worktrees/*` sits beneath it. A worktree can therefore
pass this test on the parent's dependencies while its own install is incomplete, so a pass here is
not proof that this checkout is self-sufficient, and a CI checkout with no parent above it would
still fail.

Four findings surfaced while drafting that are worth recording on their own:

- **Two PDF routes have been silently discarding uploaded logos all along.** `inventory-pdf`
  (`route.ts:99-105`) and the pick-list receipt (`route.ts:126-132`) never treat
  `printTemplate.logoUrl` as a URL: they strip a leading `/` and `readFile` it from `public/`,
  falling back to `logo-hd.png` on any failure. A `data:` URL — which is what the upload control
  has always produced — cannot resolve to a file under `public/`, so **every uploaded logo has been
  dropped from those two documents**, with the fallback hiding it. This predates the audit and was
  not caught by it. **Fixed on 2026-12-12**, ahead of the package sign-offs, as a defect in
  already-approved behaviour rather than new work: `lib/documents/logo-image.ts` resolves the
  stored value through `lib/user-settings/logo.ts` and both routes embed what it returns, choosing
  `embedPng` or `embedJpg` by the decoded media type. The `logo-hd.png` fallback is kept for when
  there genuinely is no logo. Two things are deliberately *not* resolved: `branding-assets` storage
  objects, which depend on the unresolved bucket decision, and absolute `http(s)` URLs, because
  fetching one would let a settings value drive outbound requests from the server during document
  generation — a new capability and a request-forgery surface, not a bug fix. A traversal check was
  added in passing: the previous code passed the stored value into `path.join` after stripping one
  leading slash, with no containment check on `public/`. Nine tests pin the behaviour, including
  that an uploaded data URL produces bytes that are **not** the bundled default.

- **An administrator-initiated credential reset is audited as `invite_resent`.** `resendInvite`
  (`team/actions.ts:682`) calls `resetPasswordForEmail` for an already-confirmed account — a real
  credential reset against a live account — and then writes `action: "invite_resent"` (`:704`),
  seeded `info`. `auth_password_changed` (`profile/actions.ts:432`) is self-service only, written
  with the actor's own id and `actorRole: "user"`. This is S9's defect reached from the other
  direction: a classification column fixes derivation, but it cannot rescue a producer that
  misnames its own event. The `01` amendment seeds a 22nd action,
  `admin_password_reset_initiated` (`security_byod` / `warning`). **`resendInvite` was corrected on
  2026-12-12**, so that action now has a producer and the parity test's named exception expired as
  it was designed to. A separate defect was found in the same call and deliberately left: the audit
  insert ends in `.catch(() => {})`, so a failed write leaves a completed credential reset with no
  record. The same pattern is on the audit writes at `team/actions.ts:725`,
  `security/actions.ts:320` and `:368`, so it wants one consistent decision rather than a local
  fix — it is on the package's found-not-fixed list.

- **The S9 backfill has a silent-failure mode.** `audit_log` has no UPDATE policy, no UPDATE grant
  and no immutability trigger — immutability rests entirely on policy absence under
  `FORCE ROW LEVEL SECURITY` (`0008_rls_policies.sql:588-596`). A plain backfill `UPDATE` therefore
  affects **zero rows and raises no error**. Precisely: that outcome needs a role holding the
  UPDATE grant and subject to RLS — the table owner under FORCE RLS. `authenticated` holds no
  UPDATE grant and would error; a `BYPASSRLS` role would simply succeed. Which occurs depends on
  the migration runner's role, so the amendment requires `SET LOCAL row_security = off` plus a
  row-count assertion, collapsing all three into a verified success or a loud failure instead of
  shipping a half-classified ledger.
- **`saveGeneralSettings` gates a write on `users.read`** (`general/actions.ts:64-66`), a read
  capability. The settings area has worked this way throughout, and it is why the logo bucket's RLS
  capability is an open question rather than a copy of the application gate: an RLS policy is an
  enforcement boundary, and copying the mistake there would make it permanent.

### 5.6 Package approved (2026-12-12)

Lauren (Product Owner) and Andj (Technical Lead) signed off all three amendments on 2026-12-12, in
their words, "we both approve". The sign-off lines in `01-core-data-model/design.md`,
`02-rbac-roles/design.md` and `04-services-and-infrastructure/design.md` §10.5 are filled, and
`00-steering/revision-log.md` carries the covering record.

Every one of the four open decisions was drafted with a recommendation and an alternative, and
approval confirmed the recommendation in each: `system_config` is the module for the two settings
actions; `auth_password_changed` stays `info`; the `branding-assets` bucket is **public read,
authenticated write**; and the capability is the `settings.manage` / `settings.security_manage`
split, with `settings.read` on the route guard. The bucket's access mode was put back to the
Product Owner on its own before anything was written, because the draft deliberately declined to
choose a precedent on their behalf — it is confirmed knowingly, and the rule scoping that bucket to
branding alone now sits in `04` §10.1's table rather than waiting on a migration to remember it.

Of the four found-not-fixed items, the **three documentation defects** in `01` ride along with the
implementation work. The **swallowed `.catch(() => {})`** does not: fixing it means deciding whether
a failed audit write should fail a credential reset the auth provider has already accepted, which is
a decision about an action's failure behaviour rather than a correction, and it applies to every
audit write sharing the pattern rather than to one call site. It stays open and is not closed by
this approval.

**What this changes in the code: nothing yet.** Approval lifts the gate; it is not implementation
and it is not verification. All three §5.4 items remain open in the running system until the
migrations, the read path, the upload action and their tests exist and each amendment's testing
contract — including a real-Postgres `db-migration-verifier` pass, and `rbac-rls-reviewer` on the
RBAC and storage policies — has actually run.

### 5.7 Implementation pass — 2026-12-12

The approved package is now implemented on `v1`:

- Migrations `0095_settings_capabilities_and_policies.sql`,
  `0096_audit_log_classification.sql`, and
  `0097_branding_assets_storage.sql` implement the approved capability split,
  audit classification/catalog/backfill/indexes, and public-read branding
  bucket contract.
- Settings actions and the `/settings` route guard use `settings.read`,
  `settings.manage`, and `settings.security_manage` at the boundaries named in
  the amendments. Read-only callers no longer receive an editable save path.
- Audit producers include the stored classification, the Security ledger uses
  stored classification and server-side filters, and the TypeScript action map
  is parity-tested against the migration seed.
- Facility-logo upload writes a sanitized storage object path, deletes the
  replaced object after a successful settings save, and document generation
  resolves storage objects, legacy data URLs, and bundled public assets.

Focused unit tests and changed-file lint pass. Real-Postgres migration/RLS and
Storage verification, full build/typecheck after dependency installation, and
browser/UAT verification remain open; this section makes no claim that those
gates have passed.

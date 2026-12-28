# UI Shell & Navigation — Design

Status: Approved
Updated: 2026-08-23 (Sidebar interaction and visual-hierarchy amendment)

## Approved desktop Control Center visual amendment (2026-12-19)

For the office desktop shell only, the Product Owner's approved Logistics
Control Center direction supersedes the earlier white desktop sidebar surface
criteria. Use a full-height brand-navy gradient sidebar with a soft right edge,
264px expanded and 78px collapsed widths, the unchanged company logo, semantic
icon colors, accessible labels/tooltips, and a connected active-route surface
that exactly matches the main content background. Do not show a chevron on the
active row. Floor navigation, route visibility, badges, authorization,
navigation state, and persisted preferences retain their existing behavior.
The expanded and collapsed desktop states must remain keyboard accessible and
work without hover; motion respects reduced-motion settings.

Apple HIG topics reviewed for this amendment: Layout, Sidebars, Typography,
and Accessibility. Apply their hierarchy, responsive-adaptation, legibility,
and navigation principles through accessible web patterns; this does not claim
Apple-platform conformance. Also apply `.claude/skills/ui-ux-pro-max/SKILL.md`
priority guidance for contrast, responsive layout, touch/keyboard feedback,
and reduced motion. Existing Dyna-Serv fonts and brand tokens remain canonical.

### R14 sidebar highlight and logo badge amendment (2026-12-19)

The Product Owner's final sidebar polish supersedes R13 item 3's connected
active-route surface. Keep the full-height navy Control Center panel, but render
the selected route as a fully contained rounded pill with a subtle blue outline
and a slightly lighter navy/blue fill from the existing palette. Do not use
curve shadows, masks, pseudo-elements, negative margins, or other extensions
for this active state. The pill follows the current route in expanded and
collapsed modes; the active-row chevron remains hidden.

Place the unchanged original logo inside a 1:1 pure-white circle with internal
padding, `object-fit: contain`, and a subtle border or shadow. The badge alone
has a white background; the surrounding header remains navy. Keep the same
badge dimensions in both sidebar states, aligned to the brand text when
expanded and centered when collapsed. Keep the viewport-attached left edge
square and retain the approved right-side panel curves.

Apple HIG Sidebars, Layout, and Accessibility guidance was reviewed for this
amendment. Apply adaptable layout, clear selection, and perceivable focus using
accessible web patterns; this does not claim Apple-platform conformance.

### R15 collapsed icon and alignment amendment (2026-12-19)

The office desktop navigation uses white 2.5px icon strokes consistently in
expanded and collapsed states. The selected pill uses a 2px outline in both
states. Widen the collapsed rail from 78px to 88px and keep its 44px icon
targets centered; synchronize the header and main-content offsets to the new
rail width. The expanded width and all navigation behavior remain unchanged.

Apple HIG Sidebars, Layout, and Accessibility were reviewed for icon legibility,
consistent hierarchy, responsive layout, and perceivable selected state. Apply
these principles through accessible web patterns; this does not claim
Apple-platform conformance.

### R16 D-shaped desktop sidebar edge amendment (2026-12-19)

Following the Product Owner's reference, the office sidebar keeps a straight,
viewport-attached left edge and rounds both exposed right corners equally. The
Midnight Navy surface fills the complete shape. This supersedes the earlier
square top-right treatment; rail widths and all navigation behavior remain
unchanged.

Apple HIG Sidebars and Layout guidance reviewed for consistent shape, clear
navigation boundaries, and responsive placement. Apply these principles with
the established web layout and Dyna-Serv visual tokens; this does not claim
Apple-platform conformance.

### R17 desktop sidebar navigation scrolling amendment (2026-12-19)

The navigation list is an explicit vertical scroll region constrained to the
space between the fixed brand header and account footer. Contain overscroll in
that region and make it keyboard-focusable with the shared visible focus style.
The header, footer, selection, and navigation destinations do not move or
change while the list scrolls.

Apple HIG Sidebars and Accessibility guidance reviewed for navigation
continuity, clear focus, and content that remains reachable at shorter viewport
heights. Apply these principles to the web sidebar without claiming
Apple-platform conformance.

### R18 office warehouse search entry point (2026-12-21)

Warehouse lookup is a shell-level office utility, not a dashboard widget. The
desktop sidebar exposes a compact field-style trigger before the navigation
links. The mobile office navigation sheet exposes the same trigger at the top
of its scroll region. `Ctrl+K` and `Command+K` open a single shared dialog;
the shortcut is ignored while a user is typing in an editable control. The
dialog reuses the existing authorized item/lot/location autosuggest and
verification actions, and exposes the mobile QR scanner inside the dialog.
The shell does not add a separate lookup route or duplicate search records.
Floor and Organization Portal presentations do not mount this utility.

Apple HIG Search Fields, Searching, Sidebars, Keyboards, and Accessibility
guidance reviewed on 2026-12-21. The search is paired with rich inventory
suggestions, so it opens a dedicated search dialog rather than filtering the
navigation list. HIG's sidebar search placement for filtering navigation is
not applicable here. Translate guidance to keyboard and touch web patterns;
do not claim Apple-platform conformance.

### R19 dark sidebar and brand asset amendment (2026-12-21)

In dark appearance, the desktop office sidebar and page-level background
surfaces use the same neutral metallic charcoal family as the main shell.
Remove the navy gradient and remap legacy page-background utilities in this
appearance; keep the existing rounded active route and restrained blue
selection cue. The brand logo remains in its original blue and red source
colors on a pure-white circular badge in both appearances. Use that same logo
artwork for the browser favicon; do not tint or invert the brand asset to fit
the theme.

Apple HIG Dark Mode, Color, Sidebars, and Accessibility were reviewed for a
consistent dark palette, clear navigation separation, and legible full-color
brand imagery. Apply these as responsive web patterns; this does not claim
Apple-platform conformance.

### R20 mobile WIMS Assistant entry point (2026-12-21)

On mobile, place a labeled WIMS Assistant action in the navigation sheet and
remove the floating launcher to preserve page space. Activating the action
closes the sheet and opens the existing assistant modal over the current page;
it does not navigate or reset page state. Desktop keeps the floating launcher.
The action remains available in the floor More sheet between scan workflows;
active scan loops continue to hide navigation as already specified.

Apple HIG Sheets, Modality, Layout, and Accessibility guidance was reviewed
for retaining the current page context, clear dismissal, adaptive sizing, and
keyboard/touch access. Translate those principles to the existing accessible
web modal and Dyna-Serv styling; do not claim Apple-platform conformance.

### R21 icon-only mobile floor navigation (2026-12-21)

The mobile floor bottom bar shows its four primary destinations and More as
equally sized icon-only targets. Use 30px icons inside 56px targets, with the
wide Receiving truck icon at 36px and the More hamburger at 28px so both fit
their slots clearly. Keep
four-pixel gaps and consistent inset panel padding so targets stay separate on
narrow screens. Give the panel a soft elevation-2 floating shadow. The active target
uses a tinted blue surface, the darker primary-hover icon color, and the
existing subtle inset selection treatment. Keep the rounded white panel and
use a smaller rounded-lg active surface inside the outer pill,
border, reduced-motion-aware transitions, and safe-area offset. Increase page
bottom clearance to account for the taller fixed bar. Each control retains
its visible focus treatment and accessible name; destination links also keep
a short title. Desktop navigation is unchanged.

Apple HIG Tab Bars, Layout, and Accessibility were reviewed for persistent
navigation, clear targets, adaptive spacing, and accessible control names.
Although HIG recommends visible labels, this requested compact web treatment
keeps names available to assistive technology and on hover/focus. Apply this
as an accessible web pattern without claiming Apple-platform conformance.

### R22 WRR list search and filters layout (2026-12-21)

Place the WRR search and Filters toolbar beneath the “Search WRRs” heading.
Keep search flexible and Filters beside it so the controls remain aligned and
do not overlap the heading on narrow screens. Preserve the existing search,
filter, record-count, and desktop-table behavior.

Apple HIG Search Fields, Searching, Layout, and Accessibility were reviewed
for contextual search placement, filter access, and adaptable narrow layouts.
Translate the guidance to the existing responsive web table controls and
Dyna-Serv design system; do not claim Apple-platform conformance.

### R23 active receiving pallet editor navigation (2026-12-21)

Treat the receiving pallet create/edit page as an active floor flow. Hide the
global floor tab bar on this route so it cannot cover the pallet form; the
receiving flow retains its own step navigation and controls. Office desktop
navigation behavior is unchanged.

Apple HIG Layout and Accessibility guidance was reviewed for keeping content
clear of persistent controls and preserving accessible flow navigation. Apply
these principles through the existing web shell; do not claim Apple-platform
conformance.

## 1. Design intent

The shell is a thin, shared frame that makes feature routes discoverable and safe without owning feature business logic. It provides one authenticated route boundary, a typed navigation registry, responsive shell variants, and shared page-state conventions.

The design strictly follows the unified visual design system (`specs/00-steering/design.md` and `specs/00-steering/ui-ux-design-plan.md`): floor/mobile is the primary interaction target (375–430px portrait handheld scanner), office/desktop is an enhancement, and no shell component may introduce custom visual tokens or unapproved hex values.

### Terminology Rules
The shell enforces approved user-facing UI labels across all navigation elements, headers, page titles, and state copy:
- **Organization** (replaces Party)
- **Inventory Model** (replaces Flow Type)
- **Organization Portal** (replaces Party Portal)
- **Inspection** (replaces Daily Inspection)
- **Delivery Receipt / Acknowledgement Receipt** (replaces Acknowledgement Receipt until formal document decision)

*(Canonical database schema identifiers `parties` and `flow_type` remain technical terms in code/API contracts until a data-model amendment is approved.)*

## 2. Foundational dependencies

This design depends on:

- `specs/00-steering/design.md` and `specs/00-steering/ui-ux-design-plan.md` for colors, typography, spacing, breakpoints, touch targets, surfaces, motion, accessibility, and component patterns.
- `02-rbac-roles` for the approved typed effective-capability/session context. This design consumes the capability interface without defining role names or permissions.
- `03-offline-mode-and-client-storage` for the approved read-only connectivity/synchronization-status contract.
- `04-services-and-infrastructure` for Supabase SSR Auth clients, session refresh, validated configuration, Sentry, and runtime/security boundaries.

This feature touches no tables from `01-core-data-model`. It must not redefine or query `parties`, `items`, `locations`, lots, or transactions merely to render navigation.

## 3. Route and layout architecture

The target App Router structure is:

```text
app/
  (public)/
    sign-in/
    recovery/
  (authenticated)/
    layout.tsx                 # server session boundary + shared shell
    loading.tsx                # authenticated shell loading state
    error.tsx                  # authenticated shell recovery state (3-component feedback)
    not-found.tsx              # safe scoped not-found state
    page.tsx                   # general operational landing page (/)
    receiving/                 # feature-owned route (07)
    inventory/                 # feature-owned route (08, 11)
    outgoing/                  # feature-owned route (08)
    master-data/               # feature-owned route (06)
      parties/                 # Organization management
      items/                   # Items management (Inventory Model first)
      locations/               # Locations management (Bulk generator)
    billing-pricing/           # feature-owned route (12, 13)
    reports/                   # feature-owned route (16)
    documents/                 # feature-owned route (10)
    portal/                    # feature-owned route (22 - Organization Portal)
  layout.tsx                   # document metadata, fonts (Inter + Inter), providers
```

The authenticated layout resolves the server session and passes a typed, minimal shell context to client components. It must not pass raw access tokens or trust client-provided role/Organization/capability values.

Middleware is restricted to lightweight session refresh or coarse public/protected routing; it does not execute TCP/Drizzle database queries or replace server resource authorization.

### 3.2 Route inventory

The table below lists every authenticated route planned at launch. Each route names the presentation surface, the required capability key from `02-rbac-roles`, the owning feature spec, and launch status.

| Path | Surface | Required capability | Feature spec | Launch status |
| --- | --- | --- | --- | --- |
| `/` | shared | none | `05-ui-shell-and-navigation` | Launch |
| `/profile` | shared | none | `21-user-profile-and-settings` | Launch |
| `/settings` | office | `users.read` | `21-user-profile-and-settings` | Launch |
| `/receiving` | floor | `receiving.view` | `07-incoming-receiving` | Launch |
| `/receiving/[wrr_id]` | floor | `receiving.view` | `07-incoming-receiving` | Launch |
| `/receiving/new` | office | `receiving.confirm` | `07-incoming-receiving` | Launch |
| `/receiving/[wrr_id]/edit` | office | `receiving.confirm` | `07-incoming-receiving` | Launch |
| `/receiving/[wrr_id]/receive` | floor | `receiving.scan` (placement commit also requires `receiving.confirm`) | `07-incoming-receiving` | Launch |
| `/receiving/[wrr_id]/print` | office | `receiving.view` | `07-incoming-receiving`, `10-pick-list-and-acknowledgement-receipt` | Launch |
| `/inventory` | office | `pick_list.read` | `08-outgoing-withdrawal-and-two-stage-commitment` | Launch |
| `/inventory/pallets/[pallet_id]` | shared | `pick_list.read` | `01-core-data-model`, `08-outgoing-withdrawal-and-two-stage-commitment`, `11-transfer-and-inspection` | Planned (path proposed; see revision log 2026-12-10, gap G2) |
| `/pick-lists/[pickListId]/pick` | floor | `pick_list.execute` | `08-outgoing-withdrawal-and-two-stage-commitment` | Launch |
| `/pick-lists/[pickListId]/dispatch` | floor | `dispatch.execute` | `08-outgoing-withdrawal-and-two-stage-commitment` | Launch |
| `/pick-lists/[pickListId]/print` | office | `pick_list.read` | `10-pick-list-and-acknowledgement-receipt` | Launch |
| `/inspection` | shared | `inspection.perform` | `07-incoming-receiving`, `08`, `11-transfer-and-inspection` | Launch |
| `/inspection/[inspection_id]` | floor | `inspection.perform` | `07-incoming-receiving`, `08`, `11-transfer-and-inspection` | Launch |
| `/outgoing` | office | `dispatch.read` | `08-outgoing-withdrawal-and-two-stage-commitment` | Launch |
| `/documents` | office | `documents.read` | `10-pick-list-and-acknowledgement-receipt` | Planned |
| `/approvals` | office | `fifo_override.approve` | `09-approval-queue` | Launch |
| `/sync` | floor | none | `03-offline-mode-and-client-storage` | Planned (when offline enabled) |
| `/transfers` | shared | `transfer.view` | `11-transfer-and-inspection` | Launch |
| `/master-data/parties` | office | `parties.read` | `06-party-and-item-enrollment` | Launch |
| `/master-data/items` | office | `items.read` | `06-party-and-item-enrollment` | Launch |
| `/master-data/locations` | office | `locations.read` | `06-party-and-item-enrollment` | Launch |
| `/billing-pricing` | office | `reporting.financial_read` | `12-vmi-billing`, `13-trading-orders-and-pricing` | Launch (corrected 2026-08-24 — page reads real data via `lib/billing/queries/`, see revision-log.md) |
| `/reports` | office | `reporting.read` | `16-reporting-and-analytics` | Planned |
| `/portal` | party | none | `22-parties-portal` | Planned |
| `/portal/inventory` | party | `reporting.read` | `22-parties-portal` | Planned |
| `/portal/orders` | party | `pick_list.read` | `22-parties-portal` | Planned |
| `/portal/documents` | party | `documents.read` | `22-parties-portal` | Planned |
| `/portal/notifications` | party | `notifications.read` | `22-parties-portal` | Planned |
| `/portal/labels` | party | `shipment_labels.generate` | `22-parties-portal` | Planned |

#### Route Alignment & Sub-tab Structure
- **`/receiving`**: Features 4 operational tabs: *Work Queue* (open WRRs), *Receive* (mobile scan interface), *WRRs* (staged WRRs & item barcode print/reprint), and *Incoming Ledger* (confirmed receiving history).
- **`/inventory`**: Features 3 tabs: *Stock View* (searchable by item, Organization, Inventory Model, category, subcategory, lot, location, status, date; expandable item → lot → location view; lot history/aging, Excel export), *Pick Lists* (FIFO/FEFO allocation preview, selected lots/locations, override requests), and *Inspection* (aging candidates, queue, supervisor resolution).
- **`/outgoing`**: Office-first page featuring *Outgoing Ledger* (read-only dispatch history) and *Logistics* (delivery/PEZA references, document uploads, manual updates, Add Charges).
- **`/master-data/parties` (Organizations)**: Form fields for Organization name/code, role, registered country, shipping origin, contacts, addresses, registration/billing details.
- **`/master-data/items`**: Form hierarchy starts with **Inventory Model** dropdown → Category (dropdown) → Subcategory (dropdown) → Item identity/code.
- **`/master-data/locations`**: Includes bulk location generator, naming configuration, preview, duplicate/error report, capacity, occupancy, and rejects-location fields.
- **`/billing-pricing`**: VMI Billing (daily VMI accrual, daily CBM calculations, SOAs) and Trading Pricing (Cost of Goods = Buy Cost, Selling Price = Customer Price, Gross Margin = Selling Price − Cost of Goods, Margin % = Gross Margin ÷ Selling Price).
- **`/reports`**: Excel exports for authorized tables, weekly transaction/CBM line graphs, monthly KPI trends.
- **`/documents`**: Central archive for WRRs, Pick Lists, DR/AR, SOAs, Logistics/PEZA documents.
- **`/portal` (Organization Portal)**: Dedicated external portal featuring Organization Home and Pre-arrival Label Form (item selection, quantity, supplier lot number, barcode generation).

### 3.3 Floor versus office shell behavior and outbound flow model

**Outbound flow — no withdrawal request.** The system does not use a withdrawal-request document. An office user selects items directly from Master Inventory, the system computes FIFO/FEFO allocations, and a committed pick list is generated directly (`pick_list.generate`). Non-standard allocations trigger a FIFO override request resolved via `/approvals`. The floor user executes the pick list at `/pick-lists/[pickListId]/pick` (`pick_list.execute`) and dispatches it at `/pick-lists/[pickListId]/dispatch` (`dispatch.execute`).

**Surface routing rules:**

| Route | Floor-only | Office-only | Shared | Party (Organization) |
| --- | --- | --- | --- | --- |
| `/` | | | ✓ (floor presentation for floor; office presentation for office & Organization Portal) | |
| `/receiving`, `/receiving/[wrr_id]` | ✓ | | | |
| `/receiving/[wrr_id]/receive` | ✓ | | | |
| `/receiving/new`, `/receiving/[wrr_id]/edit`, `/receiving/[wrr_id]/print`, `/pick-lists/[pickListId]/print` | | ✓ | | |
| `/inventory/pallets/[pallet_id]` | | | ✓ (floor-first layout) | |
| `/inventory` | | ✓ | | |
| `/pick-lists/[pickListId]/pick`, `/pick-lists/[pickListId]/dispatch` | ✓ | | | |
| `/inspection`, `/inspection/[inspection_id]` | | | ✓ (floor-first layout) | |
| `/outgoing` | | ✓ | | |
| `/documents` | | ✓ | | |
| `/approvals` | | ✓ | | |
| `/sync` | ✓ | | | |
| `/transfers` | | | ✓ (floor-first layout) | |
| `/master-data/parties`, `/master-data/items`, `/master-data/locations` | | ✓ | | |
| `/reports` | | ✓ | | |
| `/billing-pricing` | | ✓ | | |
| `/portal`, `/portal/*` | | | | ✓ (dedicated Organization Portal surface) |

**Shell adaptation by surface:**

- **Floor routes**: Single-column layout targeting 375–430px portrait. Persistent sidebar is omitted. During active scan flows, navigation is completely hidden and replaced by a feature-owned flow header. Bottom tabs appear only between scan steps. Floor primary CTA is Vibrant Blue (`#0A2FAE`), full-width, minimum 64px height, positioned in the bottom third thumb zone.
- **Office routes**: Desktop sidebar rendered on `md`/`lg` viewports. Sidebar features a Solid White background, Deep Navy (`#33414F`) active text, Slate (`#64748B`) inactive text, Vibrant Blue (`#0A2FAE`) active rail and icon tile, Inter Bold labels, 44px minimum rows, restrained hover motion/shadow, clear group dividers, and the real letter-mark logo asset. A bounded signed-in identity summary anchors the bottom. The desktop sidebar is viewport-fixed and uses no independent vertical scroll region. It collapses to a left-side mobile drawer on narrow viewports using the same active/hover semantics.
- **Shared routes**: Default to floor-first layout and touch targets. Enhance to desktop sidebar only on `lg` viewports where explicitly specified.
- **Organization Portal routes (`"party"`)**: Consume office-tier composition (`AuthenticatedLayout`, `DesktopSidebar`, mobile drawer) with dedicated Organization Portal navigation entries and explicit "your organization" framing.

### 3.4 Application state catalog

#### Scroll-aware floor tab bar (2026-11-04)

Retain the rounded, solid floating bar with 16px outer spacing and device safe-area clearance. Listen passively to window scrolling; after 10px of directional movement, hide on downward scroll and reveal on upward scroll. Keep it visible within 16px of the top, after route changes, while More is open, or while a tab has keyboard focus. Ignore nested list scrolling. Hidden tabs are inert and excluded from accessibility navigation; Tab reveals the bar again. Animate translation/opacity over 200ms and disable transitions for reduced motion. Reserve bottom content padding for the bar, outer gap, and safe area.

#### Mobile navigation sheet handle (2026-11-03)

The existing bottom-sheet presentation shared by the floor More menu and narrow office navigation gains an interactive top handle. Use local presentation state only: initial 85dvh, settled heights 55/85/95dvh, and live pixel height during a gesture. Capture the primary pointer on the handle; isolate `touch-action: none` to that handle so the navigation list retains native vertical scrolling. Ignore secondary pointers and non-primary mouse buttons. On release, close below 35% viewport height, otherwise select the nearest settled height. Pointer cancellation or lost capture restores the pre-gesture settled height without closing. Disable height transitions during dragging; settled transitions respect reduced motion. Preserve list `min-height: 0`, contained vertical scrolling, and safe-area bottom spacing.

Expose the handle as a focusable vertical slider with an accessible name, current height, and 55–95 range. Arrow Up/Down selects the adjacent settled height (bounded at each end); Home selects 55 and End selects 95. Existing Escape, close-button, backdrop, and navigate-then-close behavior remains. The drag target is at least 56px high and uses the shared blue focus token. No business data, capabilities, or persistence changes are involved.

The shell owns the global application state catalog. All error states MUST follow the mandatory 3-component structure: **What happened**, **Why it failed**, and **Next Action / Solution**.

| State | Trigger / condition | Shell behavior | Key constraints |
| --- | --- | --- | --- |
| **Session checking** | Initial request resolving session | Render minimal skeleton shell; never render protected content optimistically | Must not flash protected content or claim session active before server resolution |
| **Revoked session** | Server detects expired/revoked session | Immediately redirect to sign-in boundary; clear server-side tokens | No protected UI rendered after revocation |
| **Deep link** | Inbound link while unauthenticated | Preserve path in server-validated parameter; return only after auth check | Destination re-authorized on arrival; reject open redirects |
| **Sign-out transition** | User requests sign-out | Disable duplicate activation; clear client state on success | Failed sign-out must show retry without claiming completion |
| **Loading** | Resolving route, session, or capabilities | Render skeleton preserving expected layout geometry | Skeletons contain no real data; scanner readiness not delayed |
| **Retrying** | Transient request retry in progress | Preserve landmarks, show non-blocking retry status | Retries bounded; user can cancel or navigate away |
| **Timeout / retry exhausted** | Time budget exceeded or retries failed | Display 3-component error with Retry / Home / Sign out actions | Must not spin indefinitely or convert timeout to success |
| **Error** | Unhandled exception in shell or route | Render 3-component error surface (What, Why, Next Action); log Sentry correlation ID | No stack traces, SQL, access tokens, or record data exposed; works without JS |
| **Not found** | Route/resource does not exist | Render safe 3-component not-found surface with Home action | Must not reveal existence of protected resource to unauthorized users |
| **Forbidden** | Known route/resource unauthorized | Render safe 3-component forbidden surface with support link | Server authorization authoritative; nav omission is not security |
| **Empty** | User with zero active capabilities | Render safe landing confirming identity, stating no access configured | Full navigation chrome not rendered with locked links |
| **Stale** | Capability revoked mid-session | Display explicit indicator in status region; re-resolve on next navigation | Client cannot assume cached capabilities remain valid |
| **Connectivity** | Supplied by `03` offline contract | Display `online`, `offline`, or `checking`; hide if contract absent | Informational only; does not grant offline authorization |
| **Synchronization** | Supplied by `03` offline contract | Display `idle`, `syncing`, or `attention` | Never display "synced" as synonym for online |
| **Storage attention** | Browser storage corrupted/full | Display explicit persistence warning and recovery path | Never claim offline work saved when storage unavailable |
| **Online required** | Tier 2 action attempted offline | Display 3-component online-required explanation; preserve local state | Action not queued or committed offline |
| **Navigation transition** | Route change or drawer toggle | Update focus intentionally, close transient drawer | Active route driven by server-authorized location |

## 4. Shell composition

```text
AuthenticatedLayout
├── SessionBoundary (server)
├── ShellProvider (minimal client state)
├── DesktopSidebar (office / organization portal enhancement)
│   ├── Brand Logo (real letter-mark logo, Inter heading style, no diagonal cut)
│   ├── NavigationItems (Inter Bold 14px, Deep Navy active, Slate inactive)
│   └── OrganizationScopeIndicator (Organization Portal surface)
├── MobileFloorNavigation (floor mode: bottom tabs between steps; hidden during active scan loops)
├── AppHeader
│   ├── PageHeader slot
│   ├── ConnectivityIndicator (optional, read-only: online/offline/checking)
│   └── AccountControl (displayName, email, Organization scope, Sign Out)
├── StatusRegion (storage / synchronization attention alerts)
└── MainContent slot (Level 0 Cool Blue-Gray #F3F6FE background, Level 1 Solid White #FFFFFF cards)
```

## 5. Navigation registry contract

The typed central navigation registry shape is:

```ts
type ShellSurface = "floor" | "office" | "shared" | "party";

type NavigationEntry = {
  id: string;
  href: string;
  label: string;                  # Approved terms: Organization, Inventory Model, Organization Portal, Inspection
  accessibleLabel?: string;
  group: string;
  order: number;
  surface: ShellSurface;
  icon: string;
  capability?: string;
  featureStatus: "available" | "planned" | "disabled";
};
```

Canonical capability resource keys from `02-rbac-roles`:

| Resource key | Permitted actions in this field |
| --- | --- |
| `receiving` | `view`, `scan`, `confirm` |
| `inspection` | `perform`, `resolve` |
| `inventory` | `read`, `manage` |
| `locations` | `read`, `manage` |
| `pick_list` | `generate`, `execute`, `read` |
| `fifo_override` | `request`, `approve` |
| `dispatch` | `read`, `execute` |
| `transfers` | `read`, `request`, `execute` |
| `documents` | `read`, `generate`, `download` |
| `reporting` | `read`, `export`, `financial_read` |
| `parties` | `read`, `manage` |
| `items` | `read`, `manage` |
| `forex_rates` | `read`, `manage` |
| `notifications` | `read` |
| `vmi_statements` | `read` |
| `shipment_labels` | `generate` |
| `users` | `read`, `manage` |

Entries with missing capabilities are hidden from navigation presentation (not greyed out).

## 6. Visual Design System & Brand Identity Integration

### 6.1 Color System

| Color Role | Color Name | Hex Code | Recommended Usage |
| --- | --- | --- | --- |
| **Primary** | 🔵 Vibrant Blue | `#0A2FAE` | Primary buttons, links, active controls, focus rings |
| **Primary Hover** | 🔵 Deep Blue | `#1E3A8A` | Button hover and pressed states |
| **Secondary** | 🟣 Violet | `#7C3AED` | Secondary accents, selected highlights |
| **Neutral** | ◻️ Cool Gray | `#94A3B8` | Disabled states, secondary icons |
| **Background** | Cool Blue-Gray | `#F3F6FE` | Main application background (Level 0) |
| **Surface** | ⬜ Solid White | `#FFFFFF` | Cards, tables, modals, sidebar (Level 1) |
| **Text Primary** | 🌑 Deep Navy | `#33414F` | Headings, labels, body text, active nav text |
| **Text Secondary** | 🩶 Slate | `#64748B` | Subtitles, helper text, inactive nav text |
| **Border** | ◽ Light Blue-Gray | `#E2E8F0` | Card, input, and table borders |
| **Success** | 🟢 Emerald | `#10B981` | Received, available, approved, completed |
| **Warning** | 🟠 Amber | `#F59E0B` | Low stock, partial, pending attention |
| **Error** | 🔴 Red | `#EF4444` | Failed, rejected, out of stock, destructive actions |

**Text-Color Rule**: Headings, body copy, and labels use Text Primary (`#33414F`) or Text Secondary (`#64748B`), NEVER Primary or Secondary brand colors. Brand colors are strictly reserved for backgrounds, icons, borders, active-state fills, and chart marks.

### 6.2 Typography System

Only two type families establish the entire application hierarchy:

| Family Role | Font Family | Weights | Usage |
| --- | --- | --- | --- |
| **Primary Heading** | Inter | 700 (Bold), 600 (SemiBold) | Page titles, hero displays, large KPI numbers |
| **Secondary UI & Body** | Inter | 700 (Bold), 400 (Regular) | Body copy, navigation, labels, badges, buttons, table headers, data entry |

#### Type Scale
- `headline-xl`: Inter Bold, 40px (line-height 48px)
- `headline-lg`: Inter Bold, 32px (line-height 40px)
- `headline-md`: Inter SemiBold, 24px (line-height 32px)
- `data-display`: Inter SemiBold, 20px (line-height 24px)
- `body-lg`: Inter Regular, 18px (line-height 28px)
- `body-md`: Inter Regular, 16px (line-height 24px)
- `body-sm`: Inter Regular, 14px (line-height 20px - Office only)
- `label`: Inter Bold, 14px (line-height 16px - Office only)

*Floor screens NEVER use text below 16px (`body-md` minimum). Font roles (decision D1, 2026-12-10): Inter for headings, body and labels; JetBrains Mono only for codes and identifiers.*

### 6.3 Shape and Radii Tokens
- `radius-sm` (4px): Inner table cells and compact details
- `radius-default` (8px): Standard cards
- `radius-md` (12px): Larger cards and modals
- `radius-lg` (16px): Hero cards, feature panels
- `radius-control` (12px): Buttons, fields, dropdown triggers, search/filter controls, navigation actions, and text badges
- `radius-full` (9999px): Circular indicators and avatars

*Interactive controls and text badges use the shared fixed 12px `radius-control` rounded-rectangle token. Primary buttons are not capsules. Circular indicators and avatars retain `radius-full`. The retired diagonal-cut motif must NOT be reintroduced.*

### 6.4 Surfaces and Elevation
Glassmorphism and backdrop blur are completely retired across the application.
- **Level 0 Background**: Cool Blue-Gray (`#F3F6FE`), shadow `none` — Base application container.
- **Level 1 Surface**: Solid White (`#FFFFFF`), shadow `0 1px 2px rgba(15, 23, 42, 0.08)` — Cards, modals, panels, sidebar.

## 7. Authentication and authorization boundary

The shell consumes a server-resolved context shaped as:

```ts
type ShellSessionContext = {
  authenticated: true;
  userId: string;
  displayName?: string;
  email?: string;
  organizationScope?: string;
  capabilities: ReadonlySet<string>;
  status: "active";
};
```

Server enforcement sequence:
1. Resolve/refresh Auth session on the server.
2. Resolve effective capability context through `02-rbac-roles` boundary.
3. Reject unauthenticated/inactive sessions before rendering protected markup.
4. Render navigation filtered for usability.
5. Re-check capabilities at server actions, route handlers, and database RLS predicates.

## 8. Shared table, row-action, and filter/search contract

All feature tables consume this shared contract:

- **Row Actions**: Vocabulary: `view`, `edit`, `deactivate`. Unauthorized actions are omitted (not disabled). Primary action is explicit and reachable without hover. Minimum touch targets: 56×56px floor, 44×44px office.
- **Shared Filter Bar**: Standard fields: Date range (`from`, `to`), Organization, Inventory Model, and item/entity search.
- **Flow-Based Item Code Display**: `vmi` → `supplier_item_code`; `trading`/`supplies` → `dsgc_item_number`. The forbidden label `dsgc part number` is prohibited.

### 8.1 Search, autosuggest, and selectable-option contract

The Product Owner's 2026-12-16 request applies autosuggest to every user-facing search field and searchable suggestions to every value-selection dropdown. This extends the shared interaction contract; it does not authorize broader data visibility or change feature workflow ownership.

- Search suggestions come from the active, authorized search scope. Table searches may suggest only server-authorized matches; entity searches may use the current authorized option set or an authorized asynchronous query. Selecting a suggestion applies that exact result or its search term without silently changing unrelated filters.
- Search fields expose a visible label or accessible name, scope-revealing placeholder/helper text, an explicit clear action, and a suggestion surface with a concise result identity. Search updates as the user types where the underlying data source permits it. Suggestions are not stored as history by default.
- Every value-selection dropdown exposes a query field when opened, narrows its existing options as text is entered, and presents the filtered options as suggestions. It preserves existing value IDs, form names, single/multi-select semantics, dependent-option behavior, and authorization checks. Multi-select filters remain checkable multi-select lists.
- Use accessible web semantics for editable comboboxes: `role="combobox"`, `aria-expanded`, `aria-controls`, `aria-autocomplete`, listbox/option semantics, stable option IDs, and active-descendant state where applicable. Support Arrow Up/Down, Enter, Escape, Tab, pointer, and touch without trapping focus. Announce result count and empty/loading/unavailable states.
- Searchable option controls must support long content and small screens without clipping the active option or covering the field's recovery action. Office targets remain at least 44×44px; floor controls follow the 56px default and 64px primary-action rule.
- Keep exact scanner/QR/barcode validation fields scan-ready and exact-match. They are operational inputs, not predictive record searches. Dedicated date/time pickers and command/action menus keep their distinct selection semantics.
- Preserve server-side query authorization and RLS. Suggestions may not expose records merely because their names match. Do not introduce recent-search persistence without an approved privacy decision.

Apple Human Interface Guidelines reviewed 2026-12-16: Search Fields (clear affordance, scope, immediate search, contextual suggestions); Searching (suggestions, corrections, privacy of history); Text Fields (labels and combo boxes when text pairs with choices); Pickers (selection presentation depends on choice list and use). Apply these as accessible web patterns alongside the approved Dyna-Serv workflow and visual system; this is not a claim of Apple-platform conformance.

## 9. Shared state boundaries

| State | Owner | Shell Responsibility |
| --- | --- | --- |
| Authenticated Session | Auth / Infrastructure + RBAC | Resolve, protect, display safe identity, sign out |
| Capability Authorization | RBAC + Server Data Boundary | Consume typed context; filter navigation presentation |
| Connectivity Signal | Offline Spec (`03`) | Display optional read-only status (`online`/`offline`/`checking`) |
| Feature Workflow State | Feature Spec | Provide screen content and workflow feedback |
| Global Shell State | Shell / App Router | Provide 3-component loading/error/not-found recovery |
| Design Tokens | Brand Design System | Enforce exact visual design system tokens |

## 10. Accessibility and failure design

- Use semantic landmarks (`nav`, `header`, `main`).
- Visible 2px Vibrant Blue (`#0A2FAE`) focus ring on all interactive elements.
- Never communicate status by color alone.
- Error states explicitly display 3 components (What happened, Why it failed, Next Action / Solution).
- Respect `prefers-reduced-motion`.

## 11. Integration with downstream specs

Feature specs `06`–`22` consume this shell design for:
- Route registration and shell surface selection (`floor`, `office`, `shared`, `party`);
- Approved terminology (Organization, Inventory Model, Organization Portal, Inspection);
- Page title, header, and back actions;
- Navigation hiding during active floor scan flows;
- Standard visual design tokens and 3-component error feedback.

## 12. Design verification before approval

- [x] Reconcile route inventory with approved feature specs and Gantt mapping.
- [x] Integrate unified visual design system (Inter + Inter, Vibrant Blue `#0A2FAE`, Solid White surfaces, 3-component error feedback).
- [x] Enforce approved terminology (Organization, Inventory Model, Organization Portal, Inspection).
- [x] Ground RBAC capability context in approved `02-rbac-roles` catalog.
- [x] Confirm Auth session integration against `04-services-and-infrastructure`.
- [x] Confirm offline indicator semantics against `03-offline-mode-and-client-storage`.
- [x] Reconcile this design with `requirements.md` and `tasks.md`.

## Shared control, feedback, and document consistency amendment (2026-12-18)

Apply `specs/00-steering/ui-unification-amendment-2026-12-18.md` to the
existing shell contracts:

- Use React Aria as the common dialog/date interaction foundation, migrating
  only the dashboard and Reports surfaces in this delivery. Preserve explicit
  non-modal workflow patterns and task-specific calendar/heatmap purpose.
- Keep TanStack Table/DataTable as the office list default and align shared
  loading, empty, unavailable, error, and row-action presentation in the
  migrated surfaces.
- Keep the established toast service. Feedback type and wording must follow
  `error-message-writing-guide.md`; only confirmed outcomes use success toast.
- Keep renderer-specific PDF adapters and physical label formats. Standardize
  compatible report document metadata, styling, pagination, naming, and output
  checks without claiming parity before output inspection.

HIG topics reviewed: Feedback, Pickers, Buttons, Text Fields, Layout, and
Accessibility. Apply as accessible web patterns, preserving product behavior.

Approval: Product Owner User and System, 2026-12-18, per linked amendment.

## Mobile floor tab active state — 2026-12-29

Keep the existing floating pill dimensions, placement, and shadow. Give the
active destination a compact soft-blue icon tile with a navy icon; inactive
icons stay muted gray-blue and receive a subtle hover fill. Remove the
selected-item outline/shadow, retain the full touch target and a distinct
visible keyboard-focus ring, and use brief color/background transitions that
respect reduced motion. Resolve the selected item from the current pathname,
including nested work-area routes.

HIG topics reviewed: Tab Bars, Focus and Selection, Layout, and Accessibility.
Apply these as accessible web patterns within the WIMS design system; do not
claim Apple-platform conformance.

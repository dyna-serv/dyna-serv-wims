# Screen Change Plan — Receiving, Storage, Picking, Dispatch, Inspection

Status: **Plan for review.** Derived from `ui-ux-design-plan.md` (principles, pattern library, design gates), `ui-implementation-plan.md` (per-page priorities P3–P5), `05-ui-shell-and-navigation` (route inventory), and the approved reconciliations in `01`, `07`, `08`, `11`, `18`, `23`, `25`.
Date: 2026-12-10

## 1. How the screens were chosen

Rules applied, in order:

1. **A screen changes only if a physical action or a decision on it changes.** If the action is the same, the screen stays and only its copy or data changes.
2. **Extend an existing route before creating one.** A new route is allowed only for a new floor step that needs its own focus (e.g. the Receive loop, the putaway step).
3. **Floor work goes on the floor surface; configuration goes on the office surface** (`ui-ux-design-plan.md` §2, §4).
4. **Every physical commit is pessimistic.** No success state until the server confirms (§3.1).
5. **One primary action per floor screen**, full width, at least 64px high, in the bottom third of the viewport (§3.3).
6. **Every error shows What happened / Why / Next action** (`ui-ux-design-plan.md` Error States; `error-message-writing-guide.md`).
7. **Capability-gated, server-authoritative.** Hidden links are not a control (§3.7).

## 2. Floor screens (mobile, 375–430px, scan-first)

Priority order follows `ui-implementation-plan.md`: Receiving first, then Pick and Dispatch.

| # | Route | Change | Pattern (§5) | Primary action |
|---|---|---|---|---|
| F1 | `/receiving/[wrr_id]/receive` | **Major rework.** Per-line loop: select line → lot groups → pallet scan → blind count → unwrap and split → placement → confirm placement. | Scan flow; work queue card-list; commitment confirmation | "Confirm placement" (per line) |
| F2 | `/receiving/[wrr_id]/receive` (putaway step) | New step on the same route. Scan position, scan pallet, place. Occupied or wrong-type positions are rejected. | Scan flow; location override | "Place pallet" |
| F3 | `/pick-lists/[id]/pick` | **Major rework.** Advisory route and checklist. Each stop shows customer part number, item code, description, FIFO/FEFO lot, location, source Pallet ID, and cartons planned. The picker records actual carton count and condition; short, damaged, and alternate-recovery states remain open until resolved. Picking does not scan cartons or print carton labels. | Quantity-entry flow; expected-versus-picked counter; mismatch feedback | "Save pick count" |
| F4 | `/pick-lists/[id]/dispatch` | **Rework of states.** One scan per line. Blocked states for shortfall, unapproved alternate, and wrong line. | Scan flow; commitment confirmation | "Dispatch" (final) |
| F5 | `/inventory` pallet detail (opened from scan) | New floor-usable actions: record item/lot quantity sample, whole-pallet hold, reprint pallet label. | Scan flow | Context-specific (one per state) |
| F6 | `/inventory?tab=inspection` (floor view of a case) | Per-lot-group case; sampling result entry; pass/fail/hold. Supervisor resolution stays office-side. | Scan flow; commitment confirmation | "Record sample result" |

Floor rules for all six: navigation hidden during active scan flows (§3.3); scanner input ready on open (§3.2); manual entry only as recovery; status never by colour alone (§3.4).

## 3. Office screens (desktop, tables and tabs)

| # | Route | Change | Pattern | Notes |
|---|---|---|---|---|
| O1 | `/receiving` (Work Queue) | Shows lines and lot groups, not only WRRs. | Work queue | Filterable table; floor card-list equivalent. |
| O2 | `/receiving` (WRRs tab) | **Adds pallet label reprint** (L2). Watermarked reprint. | Work queue; reprint action | Matches the approved placement decision. |
| O3 | `/receiving/new`, `/receiving/[wrr_id]/edit` | **Remove the lot number field** from expected lines. Lot number is entered at receiving. | Master-data form | Keep the optional supplier lot as reference only (lot-group R-LG-9). |
| O4 | `/receiving/[wrr_id]` (WRR detail) | Shows committed lot groups and pallets, read-only. | Data exploration (mega-card) | Discrepancy resolution is a supervisor action here. |
| O5 | `/inventory` (Stock View) | Expandable item → lot → location → **pallet** view. Pallet detail page with split (L3), carton reprint (L5), position. | Data exploration; inline expansion | No modals; use side drawers (§5). |
| O6 | `/inventory` (Pick Lists) | Allocation preview shows **stops by position** and each stop's proof level. | Data exploration | Replaces the line-only preview. |
| O7 | `/approvals` (09) | **Alternate-pallet requests** appear as a new approval type. | Work queue | Supervisor approves or rejects; self-approval blocked. |
| O8 | `/master-data/locations` | Free-text label, capacity, pick sequence, occupancy (0 or 1 pallet). Bulk generator uses a template with preview. | Master-data form; bulk preview | Rack, level, position become optional filter tags. |
| O9 | `/master-data/items` | **Scan mode field** (`pallet` default, `carton`). | Master-data form; conditional fields | Needs a schema field (see §5 gap G1). |
| O10 | `/master-data/parties` | **Customer proof requirement** (carton proof required, yes or no). | Master-data form | Needs a schema field (see §5 gap G1). |
| O11 | `/inventory` (Inspection tab) | Merged queue shows one case per lot group. | Work queue | Rename "Daily Inspection" to "Inspection" (already approved). |
| O12 | `/documents` and WRR print | Pick list shows stops; WRR print shows lot groups. | Document | Owned by `10`. |
| O13 | Location Map (`25`) | Each cell is one position, empty or one pallet. | Map | Deferred in the earlier plan; now in scope. |

## 4. Shared patterns to build once

Built before any page, per the design sequence (§15):

- **Scan flow shell:** scanner-ready input, current-item card, expected-versus-scanned counter, location override.
- **Lot group card:** lot number, destination, blind count, pallets, primary and secondary actions.
- **Stop card:** position, pallet ID, item, lot, count, proof level, state.
- **Commitment confirmation:** the irreversible effect in one line before Confirm placement, Dispatch, or Store.
- **Three-part error component:** What happened / Why / Next action.
- **Approval request card:** for alternate pallets and discrepancy dispositions.

## 5. Gaps to close before build

- **G1 (schema): closed 2026-12-10.** `items.scan_mode` and `parties.proof_requirement` are in the `01` reconciliation (migration `0083`), with snapshot columns on pick stops and receiving lot groups. O9 and O10 can now be built after that migration.
- **G2 (route inventory):** `05` route table still lists `/receiving/[wrr_id]` for receiving. This plan adds `/receiving/[wrr_id]/receive`. Update the `05` route table and navigation registry.
- **G3 (screen copy):** every new error and success state needs wording from `error-message-writing-guide.md` before build.
- **G4 (prototype):** the design gates require floor prototypes at 375px and 430px for F1 and F3 before they are built. Review each with a warehouse user.
- **G5 (accessibility):** check the new floor screens against `ui-ux-design-plan.md` §13 before sign-off.

## 6. Build order (follows the implementation plan)

1. Shared patterns (§4) and G1 schema.
2. F1 and F2 (receiving), then O2, O3, O4.
3. F3 and F4 (picking and dispatch), then O6, O7.
4. F5 and F6 (breakout, sampling, inspection), then O5, O11.
5. O8, O9, O10 (configuration).
6. O13 (map), O12 (documents).

Each screen is built with a scanner-simulated Playwright test, and `design-system-auditor` reviews it before it is marked done (`CLAUDE.md`).

## 7. Visual rule for all new screens (Product Owner, 2026-12-10)

- No glassmorphism and no backdrop blur on any screen. Standard, flat surfaces with clear contrast.
- Use standard, accessible components: large touch targets, clear focus states, text and icon labels (never colour alone), and WCAG 2.1 AA contrast.
- Apple-style component shapes and spacing are allowed where they do not rely on blur or transparency.
- Check each new screen against `ui-ux-design-plan.md` §13 (accessibility) before sign-off.

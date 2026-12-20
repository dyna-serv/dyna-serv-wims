# Design — Stock View Restoration and Pallet Monitoring Tab

Status: Approved for implementation

## Dependencies and data ownership

Depends on approved `01-core-data-model` and `23-carton-level-traceability` contracts. Reads `lot_location_balances`, existing lot/item/location relations, pallet manifests and allocations, `inventory_units`, reservation allocations, and existing pallet movement/event records. No schema change or second quantity ledger is proposed.

## Presentation

- Stock View returns to the item → lot → carton layout and existing filters; remove pallet data from the lot disclosure.
- Pallet Monitoring is a sibling tab. Use a dense table with a responsive row disclosure, not summary cards or large gallery cards.
- The collapsed row contains one original pallet identity, summed on-hand carton count, compact location summary, available/reserved counts, and an expand control.
- The expanded section groups the pallet’s contents by item and lot, then lists carton quantity and each location allocation. It shows recorded movement history and reservations from existing data.
- Mixed-item/mixed-lot records are grouped within the original pallet row. Split locations remain allocations under that same pallet ID. A pallet appearing in multiple item/lot contexts must not contribute duplicate totals.
- Legacy, unassigned stock stays visible in Stock View and is not assigned synthetic pallets.

## Query and safety behavior

Reuse the existing pallet monitoring read model and balance-backed Stock View query. Keep authorization and RLS unchanged. Search and expandable details are read-only. Any aggregate is derived from existing stock/traceability records with unique pallet identities counted once; no inventory mutation is added.

## Review guidance

Apply repository `specs/00-steering/ui-ux-design-plan.md` and existing accessible table/disclosure patterns. Relevant Apple HIG topics for web translation: Lists and Tables, Disclosure Controls, and Accessibility. Use semantic controls, keyboard-operable expansion, visible focus, and responsive overflow/wrapping; no Apple-platform conformance is claimed.

UI polish review, 2026-12-20: consulted the current Apple HIG topics Lists and
Tables, Disclosure Controls, Accessibility, and Layout. The search and table
share one surface; rows remain compact with a full-ID disclosure label and
responsive columns; expansion uses progressive disclosure and a 60/40 desktop
split that stacks on smaller screens. Movement event names are presented in
plain language while their recorded values and ordering remain unchanged.
Also reviewed `.claude/skills/ui-ux-pro-max/SKILL.md`, its UX search results,
and the accessibility, touch, responsive-layout, typography, truncation, and
spacing guidance in `references/quick-reference.md`.

UI consistency follow-up, 2026-12-20: reviewed current Apple HIG topics Lists
and Tables, Disclosure Controls, Accessibility, and Layout, alongside the
approved design plan and local UI/UX Pro Max guidance. Pallet status now lives
in one labelled card-level filter popover on desktop and mobile; column headers
are reserved for sorting. Empty results have a visible explanation, and rows
surface on-hand, available, and reserved quantities before expansion. The
detail view uses the shared neutral card surfaces and compact section headings.
The QR is progressively disclosed through a View QR dialog, which explains
the payload and offers printing. Its 2 × 2 inch label encodes the raw original
Pallet ID, also printed as readable text below the code. The Recorded contents
table uses the dark surface and high-contrast text tokens in dark appearance,
so light-theme rows cannot remain white behind light text.

# Master Inventory Pallet Monitoring Amendment — 2026-12-18

Status: Approved for implementation

## Approval

- Product Owner: User, explicit approval of the attached “Dyna-Serv WIMS — Master Inventory Implementation Plan,” 2026-12-18.
- Second approver: System, approval conveyed by the user's “both parties approved” instruction, 2026-12-18.

This amendment is owned by `01-core-data-model`. The attached plan is the scope and acceptance source; this amendment resolves its terminology and data-authority relationship with the 2026-12-17 pallet-only physical identity decision.

## Identity and quantity contract

- Each original receiving pallet keeps its immutable Pallet ID and pallet QR as the physical scan identity through location changes, picking, and dispatch.
- Cartons have durable digital/internal identities for traceability, location, status, and movement history. These IDs are not physical carton labels or carton QR codes, and no carton scan is required. This supersedes the 2026-12-17 prohibition only for internal digital carton identity records.
- `inventory_units` is the individual digital-carton traceability relation. `pallet_ref` remains the immutable original receiving pallet; `current_handling_unit_ref` records the current pallet/tote when one exists. The two are not interchangeable.
- `lot_location_balances` remains the authoritative stock quantity and reservation source. Pallet allocations, pallet contents, and `inventory_units` provide traceability and must reconcile to it; they must not become an independent balance ledger.
- Legacy stock without pallet provenance remains visible as legacy/unassigned stock. Never invent pallet IDs or movement history.
- Receiving commits atomically persist pallet identity, pallet contents and location allocations, digital carton rows, balances, transactions, and events. Retries are idempotent and failed commits leave no partial stock.

## Approved deliverables

Implement the attached plan's phases: repair and verify receiving-to-inventory commit; preserve Stock View and its existing columns, filters, search, sorting, and export while adding item → lot → original pallet → location → on-demand digital-carton disclosure; improve Pallet Monitoring with actual summary metrics, gallery/table views, combined search/filter/sort/pagination; complete pallet details and event history; preserve cross-module behavior for locations, FIFO/FEFO picking, inspection, dispatch, and stock count; refine responsive and accessible Inventory presentation; and add data-integrity, integration, and UI regression coverage.

The implementation must preserve existing RLS/RBAC, mixed-item pallets, correct item UOM/SPQ conversions, current allocation rules, and historical records. Do not add physical carton QR or label workflows, duplicate quantity ledgers, fabricate history, or change production data as part of development verification.

## Review guidance recorded

- Apple Human Interface Guidelines reviewed: Layout, Accessibility, Inputs, and Buttons. Applied as accessible responsive web patterns; no Apple-platform conformance is claimed.
- Repository UI guidance reviewed: `specs/00-steering/ui-ux-design-plan.md` and `.claude/skills/ui-ux-pro-max/SKILL.md`. Use progressive disclosure, keyboard-operable filters and disclosures, readable status cues, consistent Dyna-Serv tokens, and 44px touch targets.

## Product Owner clarification — consolidated Stock View (2026-12-19)

The Product Owner directed that Pallet Monitoring be consolidated into Stock View rather than remain a separate Inventory tab. This supersedes only the separate-tab and standalone-gallery/table presentation in the deliverables above. Stock View retains its item and lot grouping and presents original pallets, their locations, and optional digital-carton details beneath each lot. A mixed-item/mixed-lot pallet may appear beneath each relevant item/lot, while unique original-pallet metrics count its physical identity once. Split-location allocations remain grouped under that same original Pallet ID. Existing tables, balance authority, permissions, queries, and pallet detail/activity behavior remain intact; this is a UI consolidation and query presentation filter, not a data-model change.

Apple Human Interface Guidelines topics reviewed for this clarification: Lists and Tables, Disclosure Controls, and Accessibility. Their relevant guidance is applied as responsive, semantic web lists and progressive disclosure with keyboard-operable controls and visible focus; no Apple-platform conformance is claimed.

## Implementation checklist

- [x] Remove the migration/runtime conflict that blocks Receiving from writing approved internal carton traceability rows; preserve pallet-only physical scans in migrations `0138` and `0139`.
- [x] Repair Receiving's digital carton insertion loop: stable per-WRR carton indexes, deterministic internal UUIDs, carton-count response, and unique movement transaction numbers.
- [x] Verify a rollback-only Receiving commit against real development PostgreSQL, then verify idempotent retry and no partial rows on failure. A staging draft was exercised inside a rollback-only transaction with an injected late transaction failure; no stock changes were retained.
- [x] Add carton-ID search, cross-filters, sorting, pagination, and derived summary metrics to Pallet Monitoring; live PostgreSQL checks exercised all filters and sorting.
- [x] Load digital carton records only when a user expands a pallet/location; expose original/current handling unit, item, lot, location, status, and recorded event references.
- [x] Keep Stock View UOM values and existing exports intact; the change only moves carton identity loading to an on-demand disclosure and adds no quantity conversion or export changes.
- [ ] Reconcile current and legacy quantities to canonical balance records and handle mixed-item pallets without duplicate counts. The implementation derives current Pallet Monitoring quantities from allocations/movements/reservations and does not write balances; broader cross-module reconciliation remains open.
- [ ] Verify cross-module read paths and responsive/keyboard interaction; record remaining deployment prerequisites. TypeScript and scoped lint pass; browser/hardware scanning remains unverified.

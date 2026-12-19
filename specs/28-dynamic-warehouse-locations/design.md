# Dynamic Warehouse Locations — Design

Status: Approved — Product Owner and second approver, 2026-12-13 (both confirmed in conversation).
Depends on: [requirements.md](requirements.md) and the owning feature specs named there.

## Approved pallet handling-unit location integration — 2026-12-15

Apply the location-consumer rules from [`../23-carton-level-traceability/amendment-pallet-based-end-to-end-workflow.md`](../23-carton-level-traceability/amendment-pallet-based-end-to-end-workflow.md). Resolve locations by stable ID and display current handling unit plus original pallet lineage. Capacity and occupancy use existing services and update in the same transaction as confirmed movement.

## Current architecture and reconciliation

`locations.id` is already the foreign key used by balances, units, pallets, receiving allocations, and transactions. Keep it. `lib/location-map/layout.ts` currently fixes rack geometry A–I and creates 472 SVG cells in code. `LocationMapView.tsx` and `listLocationMapRows()` match those cells to `locations.label`, producing 440 matched locations and 367 unmapped location rows on the connected database; 32 unmapped rows hold positive stock. The table reads all location rows independently. The database's 807 rows are all active, and zone values include rack codes, `FS`, `J`, and custom values rather than only `storage`/`rcv`/`hold`. These facts prohibit automatic zone normalization or dropping unmatched locations.

Product Owner confirmed on 2026-12-13 that unmatched locations stay in an Unmapped list for staff to link individually to saved map cells. The map and table must expose every unmatched row, including stock-bearing rows, without guessing its physical position.

Zone semantics: use `location_type` for eligibility and one-pallet storage rules. `zone` is a physical tag and may contain rack/custom values. The old three-value zone constraint and receiving/pallet guards are replaced additively in migrations 0105–0107. Effective capacity remains `locations.max_cbm_capacity`; physical dimensions are calculated into that field only on an explicit configuration save.

## Proposed persistence

- Add one versioned warehouse-layout record for the single warehouse (no `warehouse_id`), with map bounds and near-capacity threshold.
- Add rack configuration rows with stable rack IDs, code/name, geometry, active/archive state, default dimensions/capacity, and version. Add level defaults and optional per-position overrides only where needed.
- Add a location-to-map-cell relation keyed by `locations.id`, not label, with rack ID, level/position coordinates and display footprint. Seed it only for unambiguous existing label matches; store unmatched location IDs in a reconciliation report, never discard them.
- Model merged operational locations as canonical `locations` rows plus a membership table referencing the original component `locations.id` values. Enforce unique active membership and nonoverlap in the database. Component rows remain readable/history-preserving and become unavailable for new placement. Keep separate physical cell counts and operational-location counts.
- Store physical dimensions separately from visual map geometry. Persist defaults, optional level/position overrides, and optional manual CBM; derive one effective maximum CBM in shared server logic (or a proven database projection) used by all location consumers.
- Reuse existing `locations.manage`/`locations.read` permissions and audit log. Define transaction locks/version checks for structural changes and occupancy/commitment checks; new operational commands must lock/revalidate the selected location at commit.

## Rollout sequence

1. Read-only inventory and reference census; export a location-ID manifest including matched/unmatched map cells, positive balances, units, active pallets, staged scans, and references. Reconcile the zone rules and existing constraints against the deployed database before finalizing SQL.
2. Add additive schema and seed current PDF layout by stable location ID. Keep the existing map working while data parity is verified on a production copy.
3. Introduce shared eligibility/effective-capacity queries and backend validation. Update every receiving/transfer/pick destination consumer and capacity summary before allowing edits.
4. Render monitoring map from saved configuration. Show all unmatched records as exceptions in map/table. Add an authorized editor with progressive disclosure: layout → selected rack configuration (levels, positions, map footprint and new-location defaults) → contextual merge/split. Keep standalone move-location, rack-grid, rack-default, and service-area panels out of the editor.
5. Enable structural save only after transactional guards, audit, concurrency handling, and tests pass. Review preview counts/capacity against original data. Preserve historical labels in transaction history where a record currently stores only a live label reference.

## UI behavior

Normal Map View remains clean. Edit Layout offers a dedicated Rearrange all racks mode where every rack can be dragged; neighboring racks automatically shift into available space in the unsaved draft. Focused racks also move with arrow keys for keyboard and assistive-technology users. Saving submits all rack positions together and enforces non-overlap against racks and areas, with an audit record for each changed rack. Undo/redo applies to the complete unsaved arrangement. Do not show rack nudge arrow buttons. Keep map navigation to zoom-in and zoom-out controls. A selected rack's edit form combines level and position counts, Map length and Map height, and a small labeled rack preview. Put physical dimensions and default CBM for new locations in an expandable section; editing these rack defaults alone does not change existing positions. Existing positions are updated only through the separate, explicit bulk capacity editor described below. Keep Undo/Redo left and Cancel/Save right in one action row. Omit duplicate-rack, manual map-coordinate, mapped-location move, standalone grid/default and service-area panels. Limit the Unmapped location panel to two visible rows with scrolling for the rest. Position selection supports click, Shift+Click, and keyboard equivalents; merge actions appear only for physically valid selections. Show merged cells as one hit target with level range and status text. On mobile, use a rack-focused accessible grid/table instead of requiring precise drag. Do not convey occupancy solely through color. Follow `specs/00-steering/ui-ux-design-plan.md` and `error-message-writing-guide.md`.

### Global bulk capacity editor

Data Management → Locations exposes a separate Bulk Edit Rack Capacity action. The editor scopes to all active racks, selected racks, or selected rack levels and may limit changes to empty positions. It previews affected positions and occupancy before saving. Partial field changes apply only to those fields; cell, level, and per-position dimension/CBM overrides cause only the corresponding field updates to be skipped unless the operator explicitly opts to apply changed fields to overridden positions. Dimension-only updates retain the old effective CBM by storing it as a manual capacity; calculated CBM changes only on explicit recalculation. Capacity writes update the canonical `locations` record and versioned layout in one transaction, with before/after audit data and current occupancy/fit guards. Shared consumers continue to read canonical location capacity.

Receiving presents active and inactive Storage candidates in one searchable list, with valid recommendations first. Disabled options remain discoverable by search and explain the failing constraint. Active/staged pallet count, allocated CBM/weight, stacking height, dimensions, and other staged drafts inform recommendation order and eligibility. An unknown physical fit may be selected only as unverified and continues through supervisor approval; known capacity or physical failures cannot be overridden. Server-side confirmation is authoritative.

UI guidance reviewed: Apple HIG Layout, Typography, Buttons, Inputs, and Accessibility; the steering UI/UX design plan; and `.claude/skills/ui-ux-pro-max/SKILL.md` (responsive forms, bulk actions, numerical input, and accessible feedback). Guidance is applied as responsive accessible web patterns; Apple-platform conformance is not claimed.

## Verification gates

Real-Postgres migration rehearsal on a copy; before/after manifest with identical location IDs and inventory references; RLS denial tests; merge/split/occupied/concurrent-edit tests; capacity parity across map/table/receiving/transfers/dashboard/reporting; 375px/430px and keyboard accessibility review. Production migration needs separate explicit approval under the user's request.

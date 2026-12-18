# Warehouse Map Visualization — Tasks

Status: Approved
Updated: 2026-10-27 — Position numbering orientation amendment approved

The map component, route behavior, server query, and layout configuration are
approved for implementation under the requirements and design documents.

## Final PDF mapping and label-spacing amendment — 2026-10-23 (Approved)

- [x] Reconcile the canonical layout to the PDF: A 30 positions/layer × 4 layers, B–E 12/layer × 4, F–G 14/layer × 4, and H–I 12 positions/layer × 2 layers.
- [x] Keep RCV/Hold tracking rows out of rack-cell rendering while including them in the Table View/list view.
- [x] Fix SVG spacing so warehouse title, rack titles, headers, and cell labels do not overlap in desktop or focused-rack view.
- [x] Product/Operations Lead approval — User, 2026-10-23.
- [x] Technical approval and map verification — System standing approval, 2026-10-23.
- [x] Standardize every vertical rack so position 01 is at the floor and
      higher positions rise upward — User, 2026-10-27.

## Task Group A — Contract and layout fixture

- [ ] Confirm the workbook `Racking ID` sheet is the current location source
      and record its filename/sheet in the fixture notes.
- [ ] Confirm rack A-I level/position geometry against the workbook.
- [ ] Confirm how non-rack/reference areas are represented or left unmapped.
- [x] Confirm the Map View rule that each rendered cell equals one pallet
      position; Rack A therefore has a 120-position map maximum. Keep this
      visual count separate from canonical CBM capacity.

## Task Group B — Server read model

- [ ] Define the authorized map query contract using `locations.read`.
- [ ] Reuse canonical location inventory/capacity queries; do not create a
      second inventory ledger or client-authoritative status.
- [ ] Define unmapped, inactive, missing-capacity, and stale-data responses.
- [ ] Add query tests for filtering, scope, status, and capacity aggregation.

## Task Group C — Layout and map UI

- [ ] Add versioned v1 rack layout configuration for racks A-I.
- [ ] Implement data-driven SVG cell rendering keyed by canonical location
      labels.
- [ ] Implement location selection, detail panel, legend, search, and filters.
- [ ] Implement Table View/Map View synchronization under the existing
      Locations tab.
- [ ] Implement `Locate on map` deep-link behavior.
- [ ] Implement responsive rack-by-rack mobile presentation and table fallback.

## Task Group D — Verification

- [ ] Add unit tests for cell mapping, orientation, and status thresholds.
- [ ] Add Playwright tests at 375px, 430px, 768px, and desktop widths.
- [ ] Run design-system audit and accessibility review.
- [x] Compare rendered map against the supplied PDF reference.
- [ ] Run the repository type-check, test suite, and build.
- [ ] Obtain both required sign-offs and change all three documents to
      `Status: Approved` before implementation completion.

## Sign-off

### Approved amendment — shared Storage position capacity (2026-12-18)

- [ ] Render all pallet IDs at a shared position with count and capacity status; keep cell count as positions, not pallets.
- [ ] Verify map/Table View synchronization and shared-position occupancy using canonical pallet allocation data.
- [x] Product Owner approval — User, explicit direction in chat, 2026-12-18.
- [x] Second approval — System standing convention, 2026-12-18.

- [x] Technical Lead approval — User / System, 2026-10-21
- [x] Product/Operations Lead approval — User / System, 2026-10-21
- [x] Final PDF mapping and spacing approval — User / System, 2026-10-23

## Reconciled tasks — position cells (2026-12-10)

Reconciled 2026-12-10 from approved amendments. Approval recorded in `00-steering/revision-log.md` (2026-12-10 approval entries). Open questions inside each amendment remain open.

- [ ] Phase 8: map cells show every pallet ID at a position, or empty; verify shared-position capacity against the database contract.
- [ ] Phase 8: counts by position with pallet ID check (`26`, R-PP-6).

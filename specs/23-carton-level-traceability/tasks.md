# Pallet and Lot Traceability — Tasks

Status: Approved
Updated: 2026-12-17 — Product Owner pallet-only amendment

## Contract decisions

- [x] Use one ID-only Pallet QR as the physical handling-unit identity.
- [x] Keep Customer Part Number and Item Code adjacent on pick screens.
- [x] Scan outbound Pallet IDs during dispatch; count each frozen manifest by
      item and lot.
- [x] Keep picking scan-free and select locations from the location list.
- [x] Keep location-route order advisory and permit checklist completion in any
      order.
- [x] Retain pick reservations during pause and revalidate on resume.
- [x] Record current Apple HIG Accessibility, Layout, Feedback, Alerts, and
      Design Principles guidance as accessible web patterns.

## Implementation and verification

### Approved amendment — shared Storage position capacity (2026-12-18)

- [ ] Show every active Pallet ID and allocation at shared positions in pallet/location traceability.
- [ ] Preserve one Pallet ID and digital carton provenance while a pallet spans locations and positions.
- [ ] Verify shared-position counts never duplicate quantity totals in inventory, pick, dispatch, and history views.
- [x] Product Owner approval — User, explicit direction in chat, 2026-12-18.
- [x] Second approval — System standing convention, 2026-12-18.

- [x] Remove new physical per-carton ID generation, labels, scan acceptance,
      and operator-facing physical identity from receiving and migration paths.
- [x] Add pallet pick allocation, pause lifecycle, outbound manifest, count
      observation, and event schema in migration 0134.
- [x] Add FIFO/FEFO source allocation display and the advisory map checklist.
- [x] Add per-outbound-pallet 2 × 2 ID-only QR label, scan, and count screen.
- [x] Support assigning a source allocation across multiple outbound pallets
      and require exact quantity conservation before dispatch.
- [ ] Implement partial-pick recovery through supervisor approval and an
      alternate eligible FIFO/FEFO source.
- [ ] Complete state-aware pick-list edit/revision and cancellation after
      physical picking has begun.
- [ ] Add UI selection for unexpected item/lot pairs and supervisor
      discrepancy disposition.
- [ ] Validate migration 0134, RLS, concurrency, idempotency, and quantity
      conservation against real PostgreSQL before applying it.
- [ ] Verify the complete receive → pick → outbound pallet → dispatch path on
      mobile with scanner fallback, accessibility review, and user acceptance.

## Sign-off

- Product Owner: User, 2026-12-17.
- Second sign-off: System standing approval convention, 2026-12-17.

# Approved Amendment — Storage-only pallet location splits

Status: **Approved 2026-12-17 — Product Owner and second approval conveyed by User.**

This amendment replaces the child-pallet requirement for cartons distributed
across storage locations. It applies to the pallet-mode receiving contract and
must be read with `requirements.md`, `design.md`, and `tasks.md`.

## Contract

- A physical pallet has exactly one server-issued Pallet ID and one QR identity,
  regardless of how many storage locations receive its cartons digitally.
- A location split creates no child pallet, no second Pallet ID, and no carton
  QR code. The original pallet association is retained on every digital carton
  record.
- Step 2 is a persisted allocation workspace. Staff distribute each item/lot's
  carton quantity across one or more eligible Storage locations. Every
  allocation records the original draft/pallet, item code, lot number, carton
  quantity, unit CBM snapshot, and destination. Allocation totals must equal
  the pallet contents before Step 3 can continue.
- Storage locations occupied by another active pallet are unavailable for a
  new pallet assignment. A staged pallet assigned to exactly one location
  reserves that position for its batch; a staged pallet split across multiple
  locations contributes to live CBM capacity and can share a position with
  another multi-location pallet when capacity permits. Step 2 and Step 4
  recheck capacity and active-pallet occupancy before posting.
- Step 2 shows one allocation editor for the current pallet and a compact
  Pending/Completed list for the batch. Opening a Pending pallet saves the
  current complete allocation first. Completed staged allocations include an
  Edit action; editing one opens only that pallet's allocation card. Pending
  also includes saved allocations that are invalid, conflict with an active
  pallet, or duplicate another staged single-location pallet, so they can be
  corrected before Step 3.
- Step 3 renders and prints exactly one QR label for each original pallet.
- Step 4 verifies each original Pallet ID and confirms each saved location
  allocation separately using location identification and actual carton
  quantities. Confirmation is atomic and idempotent for the original pallet.
- A committed pallet is not represented as occupying multiple racks. Its
  `pallets.location_id` is populated only for a single-location placement and
  is null for a multi-location digital split; allocation/location records and
  carton inventory-unit rows are authoritative for the destinations.
- Master Inventory and Location views must show the complete allocation
  distribution and trace every stored carton back to the original Pallet ID.
- If the operator cannot reliably distinguish cartons for an allocation using
  existing markings or a dedicated storage position, the flow stops with an
  identification issue requiring resolution; it must not generate extra QR IDs.
- All inventory quantities remain single-source. A retry or duplicate scan
  cannot create duplicate lots, balances, units, allocations, or transactions.

## Required verification

- Real-Postgres tests prove multi-location allocation conservation, capacity and
  location conflict checks, RLS, retry idempotency, and one-pallet/one-QR output.
- Browser/scanner tests prove Step 2 persistence, Step 3 one-label-per-pallet
  rendering, and Step 4 per-allocation verification for one and multiple
  destinations.

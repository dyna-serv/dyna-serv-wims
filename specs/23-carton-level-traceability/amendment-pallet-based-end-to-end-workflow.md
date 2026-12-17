> **Superseded for all new work on 2026-12-17:** Historical proposal retained
> for decision history only. Any clause requiring digital or physical per-
> carton identities or carton scans is inactive. Current pallet-only contracts
> are in the owning feature requirements and the 2026-12-17 amendment.

# Approved Amendment — Pallet-Based Inventory and End-to-End Handling Units

Status: **Approved 2026-12-15 — Product Owner and second approval conveyed collectively by User.**
Scope: `01-core-data-model`, `07-incoming-receiving`, `08-outgoing-withdrawal-and-two-stage-commitment`, `11-transfer-and-inspection`, `18-barcode-integration`, `23-carton-level-traceability`, and `28-dynamic-warehouse-locations`.
Authority: The user's approved request, “Dyna-Serv WIMS — Pallet-Based Inventory Tracking and End-to-End Workflow Integration.” This amendment supersedes conflicting carton-by-carton operational scan assumptions only for pallet-based handling. Existing exact carton identities and explicitly required carton scan paths remain supported.

### Clarification — shared original pallet QR and digital carton monitoring (2026-12-15)

This clarification is part of the approved workflow and governs storage splits across all affected features. It supersedes older requirements that make individual carton labels/scans or split-group QR codes mandatory merely because cartons are stored in different locations.

1. Every carton received on an original pallet keeps the same immutable `pallet_ref` and original Pallet ID/QR reference for its entire traceable life, regardless of its current location or later handling unit.
2. A storage split across rack locations is represented by the cartons' current location IDs and digital carton rows. It does not, by itself, create a new handling unit, QR code, physical carton label, or scan requirement. Carton IDs remain available in the database for monitoring and history; they are not evidence of a physical label or scan.
3. A split group may receive an additional physical identifier only when staff cannot reliably identify it using the existing location and physical storage identification. This is an exception to be recorded with its reason, not a default group-label workflow.
4. Master Inventory's original-pallet view shows all remaining cartons grouped by current location, item, and lot. A location view links each carton group to its original pallet, where staff can inspect the pallet's distribution across every location.
5. When picked cartons are consolidated into a distinct physical pallet or tote for dispatch, the system may issue that outbound handling unit its own QR and manifest. This identity is additive: each carton retains its original pallet reference and the outbound manifest links back to all source pallets.

## 1. Identity and inventory authority

1. A physical receiving pallet receives one system-issued Pallet ID and one primary QR. Its committed manifest contains item, item-scoped lot, carton count, base-unit quantity, organization/flow ownership, WRR reference, and current location.
2. `inventory_units` remain internal digital carton identities and retain immutable original pallet provenance. Their IDs do not claim that each carton has an individual physical label or was individually scanned.
3. Track current physical handling-unit identity separately from original pallet provenance only when cartons are physically formed into a distinct handling unit. A location-only storage split uses current location IDs and needs no new group identity. Reuse the existing pallet, parent, event, and breakout architecture where it can represent a physical pallet/tote. Add only the minimum current-handling-unit relationship needed for outbound totes or other groups. Never overwrite `inventory_units.pallet_ref` to represent a later move.
4. `lot_location_balances` remain the sole authority for on-hand, available, and committed quantities. Pallet manifests, handling-unit manifests, and carton identities are traceability/allocation relationships; they must reconcile to those balances and must not create another quantity ledger.
5. Legacy units without a reliable pallet link remain usable through the existing legacy path. Do not invent receiving provenance or silently assign them to a pallet.

## 2. Receiving and inventory visibility

1. Preserve the approved mixed-pallet receiving flow: one pallet can contain multiple item/lot rows; one item/lot can span pallets. A committed pallet has one destination. Draft contents are never available stock.
2. Receipt commitment creates the pallet manifest, digital carton identities, location, authoritative balances, receiving transactions, and pallet event atomically. The pallet QR is resolvable in Master Inventory and Location after commit.
3. Keep the item-based Stock View and add Pallet Monitoring within Master Inventory. Pallet and carton details link to receiving documents, lots, locations, and supported movement records. Individual digital carton IDs are presented as system identities unless an individual physical scan/label exists.
4. Location details show original pallet links for cartons stored there, their item/lot and available/reserved counts, and capacity from existing location and inventory services. Opening an original pallet shows its complete remaining distribution across locations. A separate current handling unit is shown only when one physically exists.

## 3. Transfers and splitting

1. A full physical pallet transfer scans its existing QR and moves the pallet and its contents between stable location IDs in one authorized, atomic transfer. It preserves the Pallet ID and does not change total inventory.
2. A partial transfer records source pallet, item, lot, carton quantity, destination, actor, time, and reason. Moving cartons to another storage location does not require a new QR, physical carton label, or handling-unit identity. Assign a separate current handling-unit identity only when staff physically forms a distinct pallet/tote, or records an identification exception because location and physical storage identification are insufficient. Original pallet provenance remains unchanged for every carton.
3. Parent remainder plus all separated groups must conserve carton and base-unit quantities. Capacity, occupancy, reservation, and one-active-pallet-per-storage-position checks run in the same authoritative transaction. Reservations alone do not free physical capacity.

## 4. Pick allocation, physical pick, and staging

1. Preserve the existing pick-list document, commercial line, pricing, approval, FIFO/FEFO, expiry, and two-stage commitment behavior.
2. After existing allocation selects item/lot/location quantities, Stage 1 associates those quantities and existing digital carton rows with specific source handling units in the same transaction as the existing commitment. Do not create a second reservation ledger.
3. A pick line may draw from multiple pallets. Show source Pallet/Handling Unit QR, location, item, lot, and carton quantity as sub-allocations; do not duplicate the commercial line.
4. A full-pallet pick scans and confirms the source pallet only when the complete eligible manifest is allocated. A partial pick confirms the actual removed item/lot/carton counts against the digital source manifest and records the breakout; it does not require scanning or labeling each carton. If picked cartons are consolidated into a distinct outbound pallet/tote, the system may issue that physical unit an additional QR and manifest linked to the source pallet(s). When issued, dispatch verifies that unit QR and its manifest. A pallet scan alone never confirms an unallocated or unpicked remainder.
5. Picked stock remains on hand and committed until final dispatch. The source remainder and outbound manifest update atomically. Physical staging occupancy follows the actual staging location.

## 5. Dispatch and traceability

1. For pallet-based orders, replace representative-carton-per-line scanning with outbound-unit verification when a QR was issued for a consolidated physical pallet/tote. Validate its pick list, organization/flow, item/lot/carton manifest, source pallet references, and outstanding assigned quantity. If no outbound unit QR is issued, verify against the assigned source QR or existing location/physical storage identifier and exact reserved counts. Mixed handling units validate every manifest row.
2. Dispatch finalizes the existing commitment once, decrements authoritative balances once, transitions the existing digital carton identities, updates handling-unit/pallet status, releases staging occupancy, and writes existing transaction/history records atomically.
3. Reject duplicate, wrong-list, wrong-owner/flow, wrong-item/lot, excess, stale, cancelled, and already-dispatched scans. Multiple outbound units may satisfy one pick list; completion requires every assigned quantity to be verified.
4. Retain carton QR verification for legacy inventory and items/exceptions requiring carton-level verification. Both scan modes use the same commitment and dispatch transaction authority.
5. Reuse `pallet_events`, `carton_breakout_events`, `carton_status_history`, and immutable `inventory_transactions` where they cover the event. Add only missing relationships/events; do not create a parallel audit ledger.

## 6. Required verification

- Mixed-item/lot receipt creates one pallet QR, correct manifest, digital carton identities, one location, and matching authoritative balances.
- Master Inventory, pallet details, and Location resolve the same contents/location without duplicate counting.
- Full and partial transfers preserve quantities, capacity, original pallet provenance, and event history.
- Pick allocation reserves exact quantities from identified pallets; concurrent allocation cannot reserve the same stock.
- Partial picking conserves source remainder and outbound manifest quantities; reservations do not reduce on-hand balances.
- Dispatch verifies handling-unit manifests, updates the existing commitment/balance exactly once, and rejects duplicate or mismatched scans.
- Existing carton QR and legacy unlinked inventory paths remain available.
- Storage splits retain one original Pallet ID/QR reference across all cartons and display the full location distribution from both the pallet and location views.
- Outbound handling-unit QR records link to, and never replace, each carton’s original pallet provenance.
- Database changes are additive, RLS/permission reviewed, and real-Postgres verified. Do not apply them to production until separately approved after verification.

## 7. Approval

- [x] Product Owner approval — User, 2026-12-15 (“both parties approved” for the attached end-to-end workflow request).
- [x] Second approval — collectively conveyed by User, 2026-12-15.

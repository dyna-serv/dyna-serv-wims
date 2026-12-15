# Amendment — One Pallet Per Position (Storage Key and Pallet Identity)

Status: **Approved 2026-12-10 — Product Owner: User; second approver: andjhelyn (both relayed in chat). Implementation not started; each owning `tasks.md` item needs RED → GREEN → VERIFY evidence before it is checked off.**
Owner: Product Owner (decisions), implementation lead (plan)
Affects: `01-core-data-model` (`locations`, `lot_location_balances`, pallet link, unique constraint), `06-party-and-item-enrollment` (`/master-data/locations`, capacity fields), `07-incoming-receiving` (putaway, unwrap split), `08-outgoing-withdrawal-and-two-stage-commitment` (location-directed picks), `25-warehouse-map-visualization` (position cells), `26-stock-count-and-reconciliation` (count by position)
Depends on: `amendment-pallet-label-format.md`, `amendment-scan-per-pallet.md`, `receiving-lot-groups-and-location-customisation-amendment.md`

## 1. Decisions confirmed by the Product Owner (2026-12-10)

- **D-PP1** Each storage position holds **one pallet at a time**.
- **D-PP2** Pallets are **not stacked**, including on the floor.

## 2. Model

- **Position (location)** is the storage key. It answers "where is it?"
- **Pallet ID** is the unit's identity. It answers "which unit is it?" It is kept for receiving, moves, splits, breakout, and history.
- A position holds at most one active pallet. Because a pallet holds one item and one lot (`amendment-pallet-label-format.md` R-PL-3), a position also holds one item and one lot.
- Loose cartons are handled under §4.

## 3. Requirements (draft, R-PP-n)

- **R-PP-1** A storage position SHALL hold at most one active pallet at a time. The database SHALL enforce this with a unique constraint on the pallet-to-position link for active pallets.
- **R-PP-2** Putaway SHALL place a pallet into an empty position. Placing a pallet into an occupied position SHALL be rejected with a recoverable reason that names the pallet already there.
- **R-PP-3** Putaway SHALL keep the pallet scan as a verification step: the operator scans the position label, then the pallet ID. A mismatch between the pallet being placed and the position's expected pallet SHALL be rejected (`amendment-scan-per-pallet.md` R-SP-5).
- **R-PP-4** Picking SHALL direct the operator to a position. A whole-pallet pick SHALL scan the pallet ID at that position before it is confirmed.
- **R-PP-5** A split at receiving or later SHALL place each child pallet in its own empty position (`amendment-pallet-label-format.md` R-PL-4). A split cannot put two child pallets in one position.
- **R-PP-6** Occupancy is the number of active pallets in a position: 0 (empty) or 1 (occupied). Cycle counts SHALL count by position, then check the pallet ID at that position (`26`).
- **R-PP-7** Position capacity (`max_cbm_capacity`) SHALL be checked against the pallet's CBM at putaway, not against a summed CBM of several pallets, because only one pallet is allowed.
- **R-PP-8** The Location Map (`25`) SHALL show each position as empty or occupied by one pallet ID, with its item code (per `05` R5 flow rules) and lot.

## 4. Loose cartons

A position with loose cartons (no pallet ID) would break R-PP-1's "one pallet" rule in practice. Proposed rule:

- **R-PP-9 (clarified 2026-12-15)** A position MAY hold loose cartons only when they are one item and one lot, and they count as one occupied position. The position and digital carton records identify their storage; they retain their original pallet references. Carton labels or group QR codes are not required solely because cartons are separated.
- **R-PP-10** A loose-carton group SHALL NOT share a position with a pallet.

This keeps the one-occupant rule without forcing every loose carton onto a new pallet. It needs Product Owner confirmation (§6, Q2).

## 5. What this changes

| Area | Change |
|---|---|
| `01` | Unique constraint for one active pallet per position. Pallet-to-position link stays in `lot_location_balances` (quantity authority is unchanged, `23` R10). |
| `06` capacity | `max_cbm_capacity` becomes a per-pallet fit check (R-PP-7). Occupancy is 0 or 1. The R-LG-12 "below occupied CBM" rule becomes "below one pallet's CBM when occupied." |
| `07` putaway | Position scan, then pallet scan, then place. Child pallets from a split each go to their own empty position (R-PP-5). |
| `08` picking | Pick directs by position (existing rule in `08` R5/R6). Whole-pallet pick scans the pallet at its position. |
| `25` map | Each cell = one position, showing one pallet, or empty. Matches the existing 2026-11-04 entry. |
| `26` counts | Count by position, then check the pallet ID (R-PP-6). |

## 6. Open decisions for Product Owner

1. **Pallet scan at putaway (R-PP-3):** keep it as a check (recommended), or drop it so the position alone is enough?
2. **Loose cartons in a position (R-PP-9):** allow a loose-carton group to occupy one position, or require every loose carton to go onto a pallet?
3. **Pallet size vs position (R-PP-7):** do positions have a fixed footprint or CBM limit, or is it one number per position?
4. **Floor staging:** the unwrap area or dock is not a storage position. Should staging areas be separate location types (`rcv` already exists), with the same one-pallet rule?

## 7. Implementation order (after sign-off only)

1. Unique constraint and migration check on existing data: confirm no position holds more than one active pallet today.
2. Putaway rejection on an occupied position (R-PP-2). RED tests first.
3. Split placement into separate empty positions (R-PP-5).
4. Position-based pick direction and pallet scan (R-PP-4).
5. Count by position (R-PP-6, with `26`).
6. Map display (R-PP-8, with `25`).

Testing follows `testing.md`: real-Postgres for the unique constraint and migration check, Vitest for putaway rules, Playwright scanner simulation for putaway and pick.

## 8. Sign-off

- [x] Product Owner approval — User, 2026-12-10 (relayed in chat)
- [x] Second sign-off — andjhelyn, 2026-12-10 (relayed in chat)

# Amendment — Receiving Line Loop (Per-Line Process, Commit, and Edge Cases)

**Superseded for current physical verification by the 2026-12-17 pallet-only placement contract in `requirements.md`.** Retained as decision history; per-unit scan steps are not current workflow.

Status: **Approved 2026-12-10 — Product Owner: User; second approver: andjhelyn (both relayed in chat). Implementation not started; depends on the pallet and scan-per-pallet drafts in `23`, which are not yet approved. Each owning `tasks.md` item needs RED → GREEN → VERIFY evidence before it is checked off.**
Owner: Product Owner (decisions), implementation lead (plan)
Affects: `07-incoming-receiving` (receive screen, placement, commit), `23-carton-level-traceability` (pallet and carton identity), `06-party-and-item-enrollment` (unknown-item hold), `11-transfer-and-inspection` (inspection cases), `03-offline-mode-and-client-storage` (online-only commit), `26-stock-count-and-reconciliation` (position checks)
Depends on: `receiving-lot-groups-and-location-customisation-amendment.md`, `../23-carton-level-traceability/amendment-scan-per-pallet.md`, `../23-carton-level-traceability/amendment-one-pallet-per-position.md`, `../23-carton-level-traceability/amendment-pallet-label-format.md`, `../23-carton-level-traceability/amendment-inspection-sampling-and-holds.md`, `../23-carton-level-traceability/amendment-label-printing-placement.md`

## 1. Principle

Receiving works **one WRR line at a time**. A line is committed **once**, at its placement confirmation. Placement is where each pallet or loose carton gets its position, so putaway and "log the storage" are one action. Nothing from a line is stored until the whole line is placed.

## 2. The loop

1. **Select a line.** The screen shows the item, the expected quantity, and how much of the line is already committed.
2. **Enter lot groups for the line.** A line can have more than one lot. Each lot group has a lot number, a destination (Storage, Inspection, or Missing), and a blind carton count per pallet.
3. **Scan each pallet** in each group. Each pallet gets its Pallet ID label (`amendment-label-printing-placement.md` L1).
4. **Unwrap and split, if needed.** Cartons that must be opened may be grouped into child pallets by destination. Cartons placed directly into storage locations retain their original pallet references and are tracked by location; no carton or group QR is required solely for this split. Child counts must add up to the parent (R-SP-11).
5. **Place each pallet.** For each pallet or loose group, scan the empty position, then the pallet, then confirm the placement (`amendment-one-pallet-per-position.md` R-PP-2 to R-PP-5). Inspection destinations open an inspection case (§3, R-RL-9).
6. **Confirm placement (commit the line).** One command commits the whole line: balances, carton records, inventory transactions, and lot segments. Missing creates nothing.
7. **Next line.** The next line may use the same lot number or a new one. Lot numbers are entered again for every line. The loop repeats until every line is committed or discarded.

## 3. Requirements (draft, R-RL-n)

- **R-RL-1** Receiving SHALL process lines one at a time. The screen SHALL show each line's progress and the WRR's remaining lines.
- **R-RL-2** Lot groups SHALL be entered per line before the line's pallets are scanned (R-LG-2, R-LG-3).
- **R-RL-3** Each pallet SHALL be scanned and labelled before it is placed (R-SP-1, L1).
- **R-RL-4** Unwrapping SHALL create child pallets and re-verify counts (R-PL-7, R-SP-11).
- **R-RL-5** A line SHALL NOT be committed until every pallet and loose group on it has a position or a Missing destination (`07` R2a(3)).
- **R-RL-6** Placement confirmation SHALL be the single commit for the line, and SHALL be idempotent: a repeated request returns the original result (`07` R2a(4), R2a(8)).
- **R-RL-7** A committed line SHALL be terminal. A correction SHALL go through a controlled amendment with an audit record, not an edit of the committed line.
- **R-RL-8** Lot numbers SHALL be entered fresh for each line. Reusing a lot number from the previous line is allowed (R-LG-4) but SHALL be entered again.
- **R-RL-9** An Inspection destination SHALL open one inspection case per lot group (Product Owner decision 2026-12-10, in conversation; `amendment-inspection-sampling-and-holds.md` I1, R-IN-1). A discrepancy and an inspection case are separate records (R-IN-8).
- **R-RL-10** A line that cannot be fully placed (for example, no empty position) SHALL stay open. Partial placement SHALL NOT be saved as stock.
- **R-RL-11** The WRR SHALL become `confirmed` only when every line is committed or discarded (`07`, WRR lifecycle).

## 4. Edge cases

| Situation | Resolution | Status |
|---|---|---|
| Pallet not on this WRR | Rejected with reason. Nothing recorded. | Approved (`07` R3) |
| Wrong item scanned | Rejected. Other lines unaffected. | Approved (`07` R3) |
| Unknown barcode or unenrolled item | Line held for enrollment (`06`). Rest of WRR continues. | Approved (`06`) |
| Same pallet scanned twice | Duplicate rejected. | Draft (R-SP-2) |
| Count short | Receiver enters the real count. Shortage shown. Supervisor decides disposition. | Approved in principle (`07` discrepancies) |
| Count over | Supervisor disposition, as for short. | Approved in principle |
| Pallet damaged | Inspection destination (one case per lot group), or Rejects with return-to-vendor. | Approved (`07`), Product Owner decision (I1) |
| Vendor label only, no Pallet ID | New Pallet ID printed at receiving. Vendor label kept as reference. | Draft (R-PL-6) |
| Lot number typed wrong | Editable until the line is committed. After commit, corrected by controlled amendment. | Draft (R-RL-7) |
| Position occupied | Rejected. Screen suggests empty positions. | Draft (R-PP-2) |
| No empty position | Line stays open (R-RL-10). Pallet waits on staging (`rcv`). | Draft, see Q2 |
| Unwrapped counts do not add up | Discrepancy raised. Child counts must sum to parent. | Draft (R-SP-11) |
| Loose carton without a separate label | Use its digital carton record, original pallet reference, and source/destination location IDs. Add physical identification only if existing identification is unreliable. | Clarified 2026-12-15 |
| Handheld loses connection | Scans queue locally. Confirmation blocked until online. | Approved (`03`) |
| Two users on the same line | Confirmation is idempotent. Second request gets the original result. | Approved (`07` R2a(8)) |
| Scanning stops mid-line | Line stays open. WRR stays `receiving_in_progress`. | Approved (`07`) |
| WRR cancelled mid-way | Committed lines stay. Uncommitted lines discarded. | Approved (`07` tasks) |
| Same lot number on another WRR | Allowed. Lot number is not a unique key. | Draft (R-LG-4) |
| Pallet placed in wrong position | Found at count and corrected as a discrepancy. | Draft (R-PP-6, `26`) |
| Sample needed on a storage pallet | Breakout and sampling per `amendment-inspection-sampling-and-holds.md`. | Draft (I2) |

## 5. Open decisions for Product Owner

1. **Commit grain:** whole-line commit at placement (as drafted and approved in `07`), or commit each pallet as it is placed? Per-pallet commit lets a long line start earlier but adds partial-line states.
2. **Blocked lines:** when a line can't be placed (no empty position), should it wait in a "pending putaway" list, or should the supervisor change its destination?
3. **Lot shortcut:** may the screen pre-fill the previous line's lot number as a suggestion? It must still be confirmed, per R-RL-8.

## 6. Sign-off

- [x] Product Owner approval — User, 2026-12-10 (relayed in chat)
- [x] Second sign-off — andjhelyn, 2026-12-10 (relayed in chat)

> **Superseded for all new work on 2026-12-17:** Historical proposal retained
> for decision history only. Do not implement any per-carton identity, label,
> scan-mode exception, or carton-scan requirement stated below. Current
> physical identity and scan rules are in `requirements.md` and the 2026-12-17
> pallet-only amendment.

# Amendment — Scan Per Pallet (Receiving, Putaway, Picking)

Status: **Approved 2026-12-10 — Product Owner: User; second approver: andjhelyn (both relayed in chat). Implementation not started; each owning `tasks.md` item needs RED → GREEN → VERIFY evidence before it is checked off.**
Owner: Product Owner (decisions), implementation lead (plan)
Affects: `07-incoming-receiving` (R3.1–R3.7, R2a, design §6.2), `18-barcode-integration` (§2.2 unit labels, §2.3 carton QR), `23-carton-level-traceability` (R1, R9, R11, R12), `08-outgoing-withdrawal-and-two-stage-commitment` (pick and Dispatch wording only), `11-transfer-and-inspection` (sampling), `26-stock-count-and-reconciliation` (count checks)
Depends on: `amendment-pallet-label-format.md` (Pallet ID, one item and lot per pallet), `receiving-lot-groups-and-location-customisation-amendment.md` (lot groups, R-LG-16 to R-LG-19), `amendment-label-printing-placement.md`
Not dependent on GS1 (withdrawn).

## 1. Purpose

Move the scanning unit from **each carton** to **each pallet** for receiving, putaway, and picking, as the default for general goods. Per-carton identity is still kept in the database. Per-carton scanning is kept only where it adds value: breakout, inspection sampling, exceptions, and damage.

This matches common third-party logistics practice for general goods, where the pallet is the scanned unit and cartons are confirmed by count.

## 2. What changes from the approved specs

| Current approved rule | Proposed rule |
|---|---|
| `07` R3.1–R3.7: each carton or pallet scan is reconciled against the line, and duplicate or over-quantity scans are rejected per carton | One scan per **pallet**. A duplicate pallet scan is rejected. Carton count is checked per pallet against the lot group count. |
| `07` R2a(6) and design §6.2: the individual-label scan path is required before placement; each carton has a unique label | The pallet scan is the required line-identifying scan. Individual carton scans are optional and used only on exception (§4.3). |
| `18` §2.2: N unit labels per line, one per carton, each unique | One Pallet ID label per pallet (`amendment-pallet-label-format.md`). Per-carton labels are printed only at breakout (`amendment-label-printing-placement.md`, L4), or for items set to `carton` scan mode (R-SP-9). |
| `23` R1: a unique Carton ID for every received physical carton | Carton IDs still exist in the database for every carton, derived from the Pallet ID and position. A physical label is applied only at breakout. |
| `23` R11–R12, `08` Dispatch: one scan per committed line | No change. Dispatch already scans one unit per line. |
| `07` §6.2 putaway: staff assign every carton by index | Staff assign **pallets** to locations. A pallet's cartons move with it. Per-carton location assignment is kept only for split pallets (see §3.2). |

## 3. Receiving, putaway, and picking flow

### 3.1 Receiving (per lot group, `07`)

1. Staff scan the Pallet ID on arrival. The scan identifies the WRR line and lot group. Pallet IDs are created at receiving commit, so for the first receipt the staff member enters the pallet from the lot group card and prints its label (`amendment-label-printing-placement.md` L1).
2. For each pallet, staff enter the **carton count on the pallet** as a blind count: the expected count is not shown before entry (R-SP-10). The system then compares the entry with the expected count and with the lot group total (R-LG-7). A vendor label is used as a cross-check only when it shows a count.
3. The system checks the pallet's item and lot against the lot group. A mismatch is rejected with a recoverable reason.
4. The pallet is confirmed as one unit. Cartons on it are recorded by count, with database carton identities derived from Pallet ID and position.

### 3.2 Putaway (`07` placement)

1. Staff scan the **location label**, then the **pallet**. The system confirms the pallet is put away to that location.
2. A whole pallet goes to one location. A pallet that must go to several locations is split first (§3.4), and each child pallet gets its own location.
3. Storage and inspection destinations are per pallet. Missing is per pallet, with the carton count recorded.

### 3.3 Picking (`08`)

1. Whole-pallet picks scan the **pallet** once.
2. Partial picks break the pallet out (§3.4): the box is removed, labelled, and its breakout is recorded before the pick is confirmed.
3. Dispatch keeps one scan per committed line, as already approved.

### 3.4 Splits and breakout

- Splits create child pallets with new Pallet IDs and a parent link (`amendment-pallet-label-format.md` R-PL-4).
- Breakout labels one carton at the moment it is removed (`amendment-label-printing-placement.md` L4).

## 4. Requirements (draft, R-SP-n)

- **R-SP-1** Receiving SHALL identify the line and lot group by scanning the Pallet ID. Per-carton scanning SHALL NOT be required for line identification.
- **R-SP-2** A duplicate pallet scan SHALL be rejected with the existing What/Why/Next feedback, naming the pallet and the commit it belongs to.
- **R-SP-3** Pallet carton counts SHALL sum to the lot group total (R-LG-7). A shortage or overage SHALL be shown per pallet and per line before commit.
- **R-SP-4** Individual carton scans SHALL be available only for: (a) sampling for inspection (`11`), (b) a damaged or suspect carton, (c) a supervisor-requested check, and (d) a breakout (`amendment-label-printing-placement.md` L4). Each use SHALL be recorded with its reason.
- **R-SP-5** Putaway SHALL require a location scan and a pallet scan for each placement. A location or pallet mismatch SHALL be rejected before posting.
- **R-SP-6** A pallet SHALL be put away as one unit unless it is split first. Cartons SHALL NOT move between pallets without a recorded split or combine (`amendment-pallet-label-format.md` R-PL-4, R-PL-4a).
- **R-SP-7** Every pallet-level confirmation SHALL be an explicit operator attestation that the counted cartons are present, recorded with actor and time, the same way `07` R2a(5) attests placement.
- **R-SP-8** Carton counts SHALL be reconciled through `26` cycle counts. A pallet count difference found at count SHALL create a discrepancy, not a silent correction.
- **R-SP-9** Each item SHALL carry a scan mode: `pallet` (default) or `carton`. Items set to `carton` keep per-carton scanning at receiving and putaway, and their carton labels are printed under §4 of `18`. Which items are set to `carton` is a Product Owner decision (§7 Q3).
- **R-SP-10** Carton count entry at receiving SHALL be a blind count. The expected count SHALL NOT be displayed before the operator submits the entry. The system SHALL then show any difference from the expected count and from the lot group total.
- **R-SP-11** Unwrapping at receiving SHALL re-verify the pallet count. The child pallet counts SHALL sum to the parent pallet's count (R-SP-3), and any difference SHALL create a discrepancy (R-SP-8).
- **R-SP-13** Pallet scans and count entries SHALL be made per line, in the line loop of `07/amendment-receiving-line-loop.md`. A line SHALL be committed once, at placement confirmation, after every pallet on it is placed (that amendment's R-RL-5, R-RL-6).
- **R-SP-12 (clarified 2026-12-15)** A storage move for cartons retains original pallet provenance and records source/destination location IDs; it does not require carton QR scans or new group IDs. An explicitly configured carton verification path remains available for its own workflow and is not triggered merely by a location split.

## 5. What this does not change

- Carton IDs stay in the database for every carton (`23` R1 as to identity).
- Quantities stay in `lot_location_balances` (`23` R10). No second ledger.
- Lot groups, lot numbers, and the commit transaction stay as drafted in the lot-group amendment.
- Floor UI stays scanner-first with one primary action per screen (`ui-ux-design-plan.md` §3).

## 6. Risks and controls

| Risk | Control |
|---|---|
| Miscount inside a sealed pallet | Count is an operator attestation with actor and time. Random cycle counts (`26`) and a discrepancy record for any difference. |
| Wrong cartons on a pallet | Lot and item are checked at the pallet scan. Breakout reveals the true contents when a carton is taken out. |
| Loss of per-carton evidence for regulated goods | Out of scope for general goods. If a regulated item is enrolled, its flow keeps per-carton scanning (flag to be decided — §7 Q3). |
| Count entered wrong at receiving | Pallet count is checked against the lot group total. An unexplained difference blocks commit until a supervisor resolves it (`07` R3.2 pattern). |

## 7. Open decisions for Product Owner

1. **Default scan unit:** accept pallet-level scanning as the default for receiving, putaway, and picking?
2. **Scope of `07` R3.1–R3.7 and R2a(6):** do you want these rewritten to pallet scanning, or kept for a per-item mode?
3. **Regulated or high-value items (recommendation):** add a per-item scan mode (R-SP-9). Default is `pallet`. Set regulated or high-value items to `carton`. The Product Owner must supply the list, because the specs have no regulated-goods flag today.
4. **Count entry (recommendation):** a blind count typed by the operator (R-SP-10), checked against the expected count. Scanning the vendor label is a cross-check only when that label shows a count.
5. **Existing `18` unit-label design (§2.2) (recommendation):** retire it as the default. Keep it only for items set to `carton` scan mode (R-SP-9), and for vendors whose own per-carton labels are already unique, decided vendor by vendor.

## 8. Implementation order (after sign-off only)

1. Reconcile `07` R3 and R2a, `18` §2.2, and `23` R1 with this amendment.
2. Pallet scan at receiving with count check and duplicate rejection (R-SP-1 to R-SP-3). RED tests first.
3. Pallet putaway with location and pallet scan (R-SP-5, R-SP-6).
4. Whole-pallet pick scan and breakout path (§3.3).
5. Sampling and exception scans (R-SP-4).
6. Cycle-count reconciliation (R-SP-8, with `26`).

Testing follows `testing.md`: Vitest for matcher rules, real-Postgres for the commit and count checks, Playwright scanner simulation for each flow.

## 9. Sign-off

- [x] Product Owner approval — User, 2026-12-10 (relayed in chat)
- [x] Second sign-off — andjhelyn, 2026-12-10 (relayed in chat)

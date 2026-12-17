> **Superseded for all new work on 2026-12-17:** Historical proposal retained
> for decision history only. Inspection sampling and breakout use aggregate
> item/lot quantities and pallet lineage; do not issue per-carton physical IDs
> or labels.

# Amendment — Inspection Cases, Sampling, and Holds

Status: **Approved 2026-12-10 — Product Owner: User; second approver: andjhelyn (both relayed in chat). Implementation not started; each owning `tasks.md` item needs RED → GREEN → VERIFY evidence before it is checked off.**
Owner: Product Owner (decisions), implementation lead (plan)
Affects: `11-transfer-and-inspection` (inspection cases), `07-incoming-receiving` (Inspection destination, R2a(7)), `23-carton-level-traceability` (carton identity at breakout), `01-core-data-model` (lot segments, inspection case link), `08-outgoing-withdrawal-and-two-stage-commitment` (quarantined stock excluded from picks)
Depends on: `receiving-lot-groups-and-location-customisation-amendment.md`, `amendment-pallet-label-format.md`, `amendment-one-pallet-per-position.md`, `amendment-label-printing-placement.md`, `amendment-scan-per-pallet.md`

## 1. Principle

Stock is quarantined at the level the problem is found. Identity is recorded at the level the unit is handled. Carton-level identity is kept whenever a carton is handled on its own: at breakout, sampling, picking, or a loose move. A carton still sealed in a pallet is tracked by pallet and count.

## 2. Decisions

- **I1** One inspection case per **lot group** at receiving, and one per **lot segment** for stored stock. Set by the Product Owner on 2026-12-10 in conversation, superseding the per-WRR-line entry recorded earlier that day. A line with several lots opens several cases.
- **I2** Sampling a carton from stored stock does not move the whole pallet. The sampled carton is removed as a breakout event and quarantined. The rest of the pallet stays available in its position.
- **I3** A whole-pallet hold moves the pallet to an Inspection position as one unit. Use it only when the problem covers the whole pallet, for example water damage or a vendor recall.
- **I4** Quarantined stock is never allocated for picks until the case closes with a pass.

## 3. Requirements (draft, R-IN-n)

- **R-IN-1** An Inspection destination at receiving SHALL create quarantined lot stock and one inspection case per lot group (I1, `07` R2a(7)).
- **R-IN-2** An inspection case SHALL record: the lot segment, the item, the quantity held, the sampled carton IDs (if any), the inspector, the outcome, and the timestamps.
- **R-IN-3** Sampling from stored stock SHALL be recorded as a breakout event (`23` breakout rule). The sampled carton keeps its original pallet reference and is tracked at its Inspection location. A physical carton label is not required unless staff cannot reliably identify it by location and existing physical storage identification; record the exception reason.
- **R-IN-4** A sampled carton SHALL move to an Inspection position as a loose-carton group. That group SHALL hold one item and one lot only (`amendment-one-pallet-per-position.md` R-PP-9).
- **R-IN-5** When a sample is taken from stored stock, the lot is split by status: the remaining quantity stays available in its storage position, and the sampled quantity is quarantined under the case (`08` R6, `07` R2a(7)).
- **R-IN-6** A whole-pallet hold SHALL move the pallet to one empty Inspection position (`amendment-one-pallet-per-position.md` R-PP-2) and quarantine the full lot segment.
- **R-IN-7** Case outcomes:
  - **Pass:** quarantined quantity becomes available in its current position, and the carton label stays on the carton.
  - **Fail:** quantity moves to the rejects location, and return-to-vendor is opened (`07` rejects).
  - **Hold:** quantity stays quarantined until a supervisor decides.
- **R-IN-8** A discrepancy (count) and an inspection case (condition) are separate records. Neither closes the other (`07`, R2a and discrepancies).
- **R-IN-9** Inspection cases SHALL be worked from the inspection area (`11`, Master Inventory dashboard). A quarantined carton SHALL NOT be picked, withdrawn, or moved to storage without a passed case.

## 4. Open decisions

1. **Sampling rule:** how many cartons per case, and does the inspector choose or does the system pick a sample?
4. **Stored-stock cases (I1):** confirm one case per lot segment for stored stock (the drafted default). *Decision 2026-12-10 (Product Owner, in conversation): confirmed, one case per lot segment. Each case stores quantity held (base units and cartons), fixed when it opens. See `00-steering/revision-log.md`.*
2. **Hold reasons:** keep the current hold reasons, or add a standard list?
3. **Re-inspection:** can a held case be reopened after a pass?

## 5. Sign-off

- [x] Product Owner approval — User, 2026-12-10 (relayed in chat)
- [x] Second sign-off — andjhelyn, 2026-12-10 (relayed in chat)

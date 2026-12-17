> **Superseded for all new work on 2026-12-17:** Historical proposal retained
> for decision history only. Per-carton and exception labels/scans below are
> not active requirements. Use one ID-only Pallet ID label per physical pallet.

# Amendment — Label Printing Placement

Status: **Approved 2026-12-10 — Product Owner: User; second approver: andjhelyn (both relayed in chat). Implementation not started; each owning `tasks.md` item needs RED → GREEN → VERIFY evidence before it is checked off.**
Owner: Product Owner (decisions), implementation lead (plan)
Affects: `23-carton-level-traceability`, `07-incoming-receiving`, `08-outgoing-withdrawal-and-two-stage-commitment`, `11-transfer-and-inspection`, `18-barcode-integration`, `24-data-migration-and-seeding`, `05-ui-shell-and-navigation` (route placement only)
Depends on: `amendment-pallet-label-format.md`, `amendment-gs1-logistics-units.md` (if adopted), `receiving-lot-groups-and-location-customisation-amendment.md`

> **2026-12-15 governing clarification:** Storage splits keep the original pallet QR reference and use current location IDs for digital carton monitoring. A split alone never requires individual carton labels/scans or a split-group QR. The approved pallet-based workflow amendment supersedes the mandatory loose-carton-label rules below; issue an extra physical label only when location and existing physical identification cannot reliably distinguish stock.

## 1. Purpose

Say where each label is printed, who can print it, when in the workflow it happens, and where it can be reprinted. Labels are printed where the physical event happens, so the floor never has to leave its task to print.

## 2. Principles

- **Print at the event, on the floor.** A label is printed in the same flow as the action that creates or changes the unit it identifies.
- **Reprint is allowed; re-issue is not.** A reprint shows the same ID and is watermarked as a reprint (`07` §5.4, `18` §2). A new ID is never created to replace a lost label.
- **Labels are online-only in v1.** Pallet, carton, and breakout IDs are issued by the server at committed events. Printing before the server issues the ID is not allowed.
- **Printing is not an inventory outcome.** It never changes stock. The stock change happens at the committed event (`07` commit, `08` dispatch, `11` inspection case).
- **One primary action per screen** (`ui-ux-design-plan.md` §3). Print is a secondary action next to the primary commit action.

## 3. Placement by label

| # | Label | When printed | Screen (route) | Surface | Capability | Notes |
|---|---|---|---|---|---|---|
| L1 | **Pallet label** (Pallet ID + item + lot + count) | Immediately after a lot group is committed at receiving | `/receiving/[wrr_id]/receive`, in the committed lot group card | Floor | `receiving.confirm` | Prints one label per pallet created by the group (R-LG-16). Shows a "Print pallet labels" secondary action. |
| L2 | **Pallet label reprint** | Any time a pallet label is damaged or lost | `/receiving` → **WRRs** tab (existing item-barcode print/reprint location, `05` §Route Alignment), and pallet detail on `/inventory` | Floor or Office | `receiving.view` | Watermarked as reprint. Same Pallet ID. |
| L3 | **Child pallet label** (after a split) | Immediately after the split is confirmed | `/receiving/[wrr_id]/receive` → **Unwrap and split** (at receiving); `/inventory`, pallet detail → **Split** (later splits) | Office or Floor | `inventory.adjust` *(confirm capability key with `02`)* | One label per child pallet. Parent label is not reprinted. |
| L4 | **Carton box label** (breakout for pick, withdrawal, or inspection sample) | When a box is taken out of a sealed pallet, before the line or case is confirmed | `/outgoing` To Dispatch line detail → **Break out** (pick); `/inventory` pallet detail → **Sample carton** (inspection sampling from storage, `amendment-inspection-sampling-and-holds.md` R-IN-3) | Floor | `dispatch.execute` (pick) or the inspection capability (`11`) | Breakout event is recorded in the same step. A label is printed only for a box that was actually broken out. |
| L4a | **Loose carton label** (exception only, when location and physical storage identification are insufficient) | Only when staff cannot reliably identify it by location and existing physical identification | `/receiving/[wrr_id]/receive` → **Unwrap** (at receiving); breakout step (`/outgoing`, `/inventory`) | Floor | `receiving.confirm` (receiving) or `dispatch.execute` (breakout) | Optional exception label; no label or carton scan is required solely because stock is distributed across locations. Preserve the original pallet reference. |
| L5 | **Carton label reprint** | Damaged or lost carton label | `/inventory`, carton/pallet detail | Floor or Office | `inventory.view` | Watermarked as reprint. Same Carton ID. |
| L6 | **Migration carton labels (bulk)** | After a migration carton count is confirmed (`24` amendment) | `/master-data` migration review surface (owned by `24`) | Office | `migration.*` *(confirm with `24`)* | One print job for all confirmed carton QRs (`24` QR contracts). Lot QR printing stays unchanged. |
| L7 | **Lot label (aggregate)** | Unchanged from `24` and `18` today | Enrollment / lot detail | Office | existing lot-label capability | Not part of this amendment. Listed for completeness. |

Documents stay where they are and are not labels: WRR print at `/receiving/[wrr_id]/print`, pick list and acknowledgement receipt through `10` (`/documents`).

## 4. What the floor sees

- **Receiving (L1):** the lot group card shows "Committed — 40 cartons, Lot ABC" with the primary action "Next lot group" and a secondary "Print pallet labels." The pallet label print is confirmed by the same card, not a separate screen.
- **Dispatch (L4):** when a line needs a loose box, the line detail shows "Break out one box" with a label print in the same step. The line cannot be confirmed until the breakout is recorded.
- **Inspection (L4):** the inspection case shows "Sample box" and prints the sample label in the same step.

## 5. Rules

- **R-LP-1** A label SHALL be printed only from a screen whose underlying event has committed (or is committing in the same request).
- **R-LP-2** A reprint SHALL keep the original ID, carry a reprint watermark, and record a reprint event with actor and time.
- **R-LP-3** A label SHALL NOT be printed for a unit that does not exist in the database.
- **R-LP-4** The machine payload SHALL be the ID only. Item, lot, count, and owner text are rendered from the database at print time (`23` R9, `18`).
- **R-LP-5** Print failures SHALL NOT roll back the committed event. The label can be reprinted (L2 or L5), and the screen SHALL show a recoverable message ("Label did not print. The pallet is recorded. Reprint from WRRs.").
- **R-LP-6** The label printing screen SHALL NOT be a separate page in the floor flow. It is a secondary action on the screen that owns the event.
- **R-LP-7 (superseded for storage splits)** A carton may be moved between storage locations using its digital carton record, original pallet reference, and source/destination location IDs. A physical carton label or scan is required only for an explicitly configured carton-verification exception or when existing physical identification cannot reliably distinguish it; record the reason.
- **R-LP-8 (superseded for storage splits)** A sampled carton remains digitally linked to its original pallet and is tracked at its Inspection location. A physical carton label is optional unless the same identification exception applies.
- **R-LP-9** A whole-pallet inspection hold moves the existing pallet and prints no new label. Only the position changes.

## 6. Open decisions for Product Owner

1. **Pallet reprint route (L2):** is `/receiving` → WRRs tab the right place for reprints, or should pallet reprints also appear on `/inventory`?
2. **Break-out screen (L4):** should breakout live on the To Dispatch line, or on a separate floor screen?
3. **Split screen (L3):** is `/inventory` pallet detail the right home for splits, or should splits be on the floor screen?
4. **Capability keys:** confirm the keys for L3, L4, and L6 with `02-rbac-roles`. This draft does not invent new keys. *Decision 2026-12-10 (Product Owner, in conversation): separate keys `pallets.split`, `pallets.combine`, `cartons.breakout`, seeded to every role holding `receiving.confirm` (and `cartons.breakout` also to roles holding `inspection.perform`). Reprint and migration-printing keys stay open. See `00-steering/revision-log.md`.*
5. **Offline label printing (v1):** confirm that label printing is online-only, as this draft assumes.

## 7. Sign-off

- [x] Product Owner approval — User, 2026-12-10 (relayed in chat)
- [x] Second sign-off — andjhelyn, 2026-12-10 (relayed in chat)

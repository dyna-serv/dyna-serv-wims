# Amendment — Receiving Lot Groups and Customisable Locations

Status: **Approved 2026-12-10 — Product Owner: User; second approver: andjhelyn (relayed in chat). Inspection case grain changed to per lot group by the Product Owner in conversation on 2026-12-10; reapproved 2026-12-10 — Product Owner: User; second approver: andjhelyn (both relayed in chat). Implementation not started; each owning `tasks.md` item needs RED → GREEN → VERIFY evidence before it is checked off.**
Owner: Product Owner (decisions), implementation lead (plan)
Affects: `01-core-data-model`, `06-party-and-item-enrollment`, `07-incoming-receiving`, `22-parties-portal`, `00-steering/structure.md` (glossary), `00-steering/per page specs.md` §8

## 1. Decisions (Product Owner, 2026-12-09)

| # | Topic | Decision |
|---|---|---|
| D1 | Lot entry granularity | A lot number is entered **per lot group**. A lot group is a set of cartons on one WRR line that share one lot number and one carton destination (Storage, Inspection, or Missing). One WRR line may have several lot groups. |
| D2 | Lot number on the WRR | Removed from WRR creation and editing. The lot number is captured at receiving, not on the expected line. |
| D3 | Supplier lot number | Kept on the Organization Portal thin form (`22`) as **informational only**. It never drives stock, lots, or allocation. |
| D4 | Location naming | Superseded by the approved 2026-12-24 Spec 01/06 amendment: Storage labels are generated as `RackPosition-Level` (two-digit position, e.g. `A01-4`); RCV/Hold labels remain NULL. |
| D5 | Location measurements | Location **capacity measurements** are editable after creation (`max_cbm_capacity`, positive). Optional length, width, and height in cm are proposed below and need confirmation (see §9). |

## 2. Requirements

Format follows the existing EARS convention used in the feature specs. IDs are `R-LG-n`.

### 2.1 Lot groups at receiving (`07`)

- **R-LG-1** WHEN a WRR is created or edited, THE SYSTEM SHALL NOT require or store a lot number on any expected line.
- **R-LG-2** WHEN an operator receives cartons for a WRR line, THE SYSTEM SHALL require each carton group to carry exactly one lot number before the group can be committed.
- **R-LG-3** THE SYSTEM SHALL allow one WRR line to have multiple lot groups, each with its own lot number, carton count, and destination.
- **R-LG-4** THE SYSTEM SHALL allow the same lot number on more than one WRR line or more than one lot group, including across different WRRs for the same Organization and Inventory Model.
- **R-LG-5** WHEN a lot group is committed, THE SYSTEM SHALL create exactly one lot segment for that group (available for Storage, quarantined for Inspection, none for Missing), copying its lot number and source line.
- **R-LG-6** THE SYSTEM SHALL reject a lot number that is empty after trimming, longer than 100 characters, or repeated within the same line and destination (these are the same physical group entered twice).
- **R-LG-7** THE SYSTEM SHALL keep the expected quantity per WRR line as the control total: committed lot groups for a line SHALL sum to the line's received quantity, and any difference SHALL be shown as a shortage or overage before commit.
- **R-LG-8** Lot identity in inventory SHALL remain `lots.lot_id`. Lot number SHALL NOT be used as a unique key.

### 2.1a Lot groups and pallets (`23`, pallet label amendment)

- **R-LG-16** Each committed lot group SHALL map to one or more pallets, and each pallet SHALL carry exactly one lot number (`23` pallet label amendment, R-PL-3). A lot group split across several pallets keeps the same lot number on every pallet.
- **R-LG-17** A pallet split after receiving SHALL create child pallets that keep the parent's item and lot number (`23` pallet label amendment, R-PL-4). Child pallets do not create a new lot group or a new `lots` row.
- **R-LG-18** Pallets SHALL be combined only when item and lot number are identical (`23` pallet label amendment, R-PL-4a). Pallets with different lots SHALL NOT be combined.
- **R-LG-19** A WRR line with several lot groups SHALL produce several pallets, one per lot group, and SHALL NOT produce a mixed pallet.

### 2.2 Supplier lot (`22`)

- **R-LG-9** THE Organization Portal thin form SHALL keep the optional `supplier_lot_number`. It SHALL be displayed to staff as informational and SHALL NOT be copied to `lots.lot_number`.

### 2.3 Customisable locations (`01`, `06`)

- **R-LG-10** (superseded 2026-12-24) Storage labels follow the approved `RackPosition-Level` format in Spec 01/06. The earlier free-text label requirement is retired.
- **R-LG-11** (superseded 2026-12-24) Storage rack, level, and position follow the approved Spec 01/06 validation and are required to generate the canonical label. The earlier optional-tag requirement is retired.
- **R-LG-12** WHEN a storage location's `max_cbm_capacity` is edited, THE SYSTEM SHALL require a positive value and SHALL reject a value below the current occupied CBM, with an explicit message.
- **R-LG-13** THE bulk location generator (`per page specs.md` §8) SHALL produce labels from a user-defined naming template, previewed before commit, with duplicates and invalid rows reported per row.
- **R-LG-14** THE SYSTEM SHALL keep `zone` values `storage`, `rcv`, and `hold` unchanged. RCV and Hold rows SHALL still store no label and no capacity.
- **R-LG-15** Location pick order SHALL be an explicit stored value (`pick_sequence`), not inferred from the label. Allocation SHALL use `pick_sequence`, then label, then location ID as the stable fallback.

## 3. Data model (`01`)

### 3.1 Migration `0077_receiving_lot_groups.sql`

1. Create `receiving_lot_groups`:
   - `id uuid pk`, `wrr_item_id uuid not null references wrr_items(id)`
   - `lot_number varchar(100) not null` with a check that `btrim(lot_number) <> ''`
   - `carton_count integer not null check (carton_count > 0)`
   - `quantity integer not null check (quantity > 0)` (base units, matching `wrr_items.expected_qty`)
   - `destination text not null check (destination in ('storage','inspection','missing'))`
   - `created_at`, `created_by`
   - Unique `(wrr_item_id, lot_number, destination)` — prevents the same group being entered twice (R-LG-6).
2. Backfill: for every existing `wrr_items` row, insert one lot group from its current `lot_number`, with `quantity = scanned_qty` (accepted physical scans) and `carton_count` derived from `scanned_qty` ÷ item SPQ. Map the legacy `disposition` to destination: `store` → `storage`, `inspect` → `inspection`. Lines with `scanned_qty = 0` get no group.
3. `wrr_items.lot_number`: change to nullable. Keep the column for compatibility and read-only display of history. Do not drop it in this migration.
4. `lots.lot_number`: unchanged (`not null`). It is now copied from the lot group, not the expected line.
5. RLS: mirror the `wrr_items` policies on `receiving_lot_groups` (receiving-confirm insert, scoped read, no update after commit).

### 3.2 Migration `0078_location_free_label_and_pick_sequence.sql`

1. Drop the check `locations_zone_fields_valid` clause that requires `label = rack || level || '-' || position`. Replace it with: `storage` rows require a non-empty label and positive `max_cbm_capacity`; `rcv`/`hold` rows require null label and null capacity.
2. Keep the unique index on `label`. Add a unique index on `lower(label)` so the uniqueness is case-insensitive (R-LG-10).
3. Add `pick_sequence integer null`. Backfill it from the current label ordering (numeric-aware, rack → level → position) so existing allocation order does not change.
4. Add optional `length_cm`, `width_cm`, `height_cm` numeric (null allowed). Pending §9.

## 4. Backend (`lib/`)

| Area | Change |
|---|---|
| `lib/receiving/wrr-schema.ts` | Remove the required `lotNumber` check on expected lines (current lines 160–162 and 238). |
| `lib/db/schema/wrr.ts` | `lotNumber` becomes nullable. |
| `lib/actions/receiving.ts` | Accept a list of lot groups per line at commit. Validate R-LG-2, R-LG-6, R-LG-7. |
| `lib/receiving/commit-validation.ts` | Validate per-group rules; compare group totals against line quantity. |
| Commit transaction | Create one `lots` row per committed group, copying `lot_number`. Create `lot_location_balances` as today. |
| `lib/actions/locations.ts` | Remove the rack/level/position label generation (`generateLocationLabel`, lines ~105, ~230). Validate the free label and capacity rules (R-LG-10 to R-LG-12). |
| `lib/enrollment/location-schema.ts` | Replace `maxPositionForRack` and the format builder with label and capacity validation. |
| `lib/withdrawal/allocation.ts` | Replace label-based ordering (lines ~116–121, ~241, ~295) with `pick_sequence`, then label, then location ID (R-LG-15). |
| Bulk generator | Naming template engine with preview and per-row errors (R-LG-13). |
| Documents | WRR and Delivery Receipt print lot numbers from lot groups, not `wrr_items.lot_number`. |

## 5. UI

- **WRR form (`07`):** remove the lot field from the line editor. Show "Lot assigned at receiving" as read-only text.
- **Receiving page (`07`):** for each line, a lot-group editor (same pattern as the pick-list lot card): add group, set lot number, carton count, destination. Show received total against expected quantity with an explicit shortage or overage line.
- **Scan flow (`25`):** scanning a carton selects its line; the operator assigns it to an existing lot group or starts a new one. Scan feedback follows the What/Why/Next pattern.
- **Locations (`06`, superseded 2026-12-24):** capacity remains editable; Storage labels use the canonical server-generated `RackPosition-Level` contract. The earlier free-text label and optional-coordinate decision is retired by the Spec 01/06 naming amendment.
- **Portal (`22`):** supplier lot stays on the thin form, labelled "Supplier lot (reference only)".

## 6. Downstream impacts to check before build

- **FIFO/FEFO allocation (`08`, `lib/withdrawal/allocation.ts`):** ordering remains based on `pick_sequence`, then canonical label, then location ID. The label's displayed/stored order does not become a business allocation rule.
- **Pick-list lot grouping (revision log 2026-11-03):** the lot card groups repeated lot numbers in one rank. It already supports several lots with the same number, so it should keep working. Confirm with a test.
- **Scanner and carton labels (`18`, `23`):** carton QR identity must not depend on the lot number. Confirm before build.
- **Inspection (`11`):** one inspection case per lot group (Product Owner, 2026-12-10, in conversation). This supersedes the per-WRR-line entry recorded earlier that day. Reapproved 2026-12-10 by the Product Owner and second approver (relayed in chat).
- **Reports (`16`):** lot-level reports group by `lots.lot_number`, which can repeat. Check that aggregations use `lot_id`.
- **Glossary (`structure.md`):** update `location` (no longer `rack-level-position`) and `lot` (lot number may repeat). Add `lot_group`.

## 7. Implementation plan

Follows `gantt-mapping.md` and the owning `tasks.md`: one RED → GREEN → VERIFY cycle per slice, tests before code.

| Phase | Slice | RED (failing test first) | GREEN | VERIFY |
|---|---|---|---|---|
| 0 | Sign-off | — | Product Owner approves this amendment; second sign-off per repo convention | — |
| 1 | Schema: lot groups | Vitest schema shape; integration test: duplicate group rejected | Migration 0077 + RLS | Real-Postgres: backfill, RLS denial |
| 2 | Validation | Unit: R-LG-2, R-LG-6, R-LG-7 cases | `commit-validation.ts` updates | Unit suite passes |
| 3 | Commit | Integration: one line, three groups → three lot segments with correct destinations and totals | Commit transaction change | Real-Postgres, ledger unchanged for Missing |
| 4 | WRR without lot | Unit: expected line saves without lot; integration: legacy line still reads | Schema and action changes | — |
| 5 | Location schema | Unit: free label accepted; duplicate case-insensitive rejected; capacity below occupancy rejected | Migration 0078 + validation | Real-Postgres: check constraint |
| 6 | Pick order | Unit: `pick_sequence` ordering; backfill keeps current order | Allocation change | FIFO regression suite |
| 7 | Bulk generator | Unit: template preview, per-row errors | Generator | — |
| 8 | UI: receiving lot groups | Playwright: multi-group line, shortage display, scanner simulated | Receiving UI | — |
| 9 | UI: WRR and locations | Playwright: WRR without lot; location edit | Forms | — |
| 10 | Documents | Snapshot test: WRR and DR show lot per group | Document queries | — |
| 11 | Release | UAT with real WRR data; migration dry run on a copy of production | — | Product Owner sign-off |

Testing layers follow `testing.md`: Vitest for logic, real-Postgres for RLS, migrations, and commit functions, Playwright for flows with simulated scanner input.

## 8. Risks

- **Backfill correctness:** the existing single lot per line must map to one group with the right destination. Dry-run on a production copy before release.
- **Ordering change:** replacing label order with `pick_sequence` can change which location FIFO picks first if the backfill is wrong.
- **Lot number reuse:** the same lot number across WRRs is allowed by D1 and R-LG-4. Any report or search that assumes lot number is unique will show wrong totals.
- **Free-text labels:** typos become permanent identifiers. Mitigation: case-insensitive uniqueness, preview before bulk commit, and an edit path for labels.

## 9. Open questions — decisions recorded 2026-12-10

Product Owner approved the amendment. Decisions below supersede the recommended defaults where noted. Each default below is the recorded decision; change any of them through a new revision-log entry.

1. **Measurements:** `max_cbm_capacity` is the only enforced capacity limit, because it matches the CBM basis used for VMI billing and allocation. Optional `length_cm`, `width_cm`, and `height_cm` are stored as reference data for fit checks only. They are not used in allocation, and no validation derives CBM from them, so the two cannot disagree silently.
2. **Inspection case:** one inspection case per lot group (Product Owner, 2026-12-10, in conversation; supersedes the per-WRR-line decision recorded earlier that day). Each lot group that goes to Inspection opens its own case, so each lot's inspection is traceable on its own.
3. **Lot number format:** free text after trimming, 1–100 characters, no prefix or format rule.
4. **Committed WRRs:** existing lot numbers remain as history only. Corrections go through a controlled amendment, not an edit.

### Original questions (for reference)

1. **"Measurements":** confirm this means `max_cbm_capacity` only, or also length, width, and height (§3.2 step 4 assumes they are optional).
2. **Inspection case per group or per line (§6)?** *Decision 2026-12-10 (Product Owner, in conversation): one inspection case per lot group.*
3. **Lot number format:** is any format or prefix rule required, or is free text acceptable beyond the 100-character limit?
4. **Existing WRRs already committed:** keep their lot numbers as history only, or allow correction through a controlled amendment?

# Approved amendment — Storage Position Shared Pallet Capacity

Status: **Approved 2026-12-18 — Product Owner: User, explicit direction in chat; second approver: System standing approval convention.**

This amendment replaces the one-active-pallet-per-position rule in `01`, `06`,
`07`, `08`, `23`, `25`, and `26`. It changes capacity admission and location
occupancy only. It does not rewrite inventory quantities or historical pallet
records.

## Contract

1. A Storage `location` is one configured physical position. Rack layout may
   contain many independently configured Storage positions.
2. `locations.max_pallet_count` is a positive integer with default `1`. The
   migration backfills `1` for every existing Storage location. Raising the
   limit requires an authorized, audited location configuration change.
3. A position may contain more than one active pallet only when all configured
   limits permit it: distinct pallet count, effective CBM, maximum weight,
   position length/width/height, and configured stacking policy/clearance.
   Existing positions do not gain extra capacity automatically.
4. One original pallet is counted once per location, regardless of how many
   item/lot allocation rows point to that same location. A pallet split across
   several locations counts once in each distinct position it occupies.
5. Receiving estimates each pallet's CBM and gross weight from its mixed
   manifest using item-master outer-carton volume and weight snapshots. Step 1
   has an optional collapsed measured-pallet dimensions/weight override; these
   values are saved to the staged draft and then the committed pallet.
6. CBM is cubic metres (`m³`, 1 CBM = 1 m³). Item and position dimensions are
   centimetres. Effective position CBM SHALL NOT exceed both the configured
   maximum and geometric volume `length × width × height ÷ 1,000,000`.
   Legacy capacity settings that exceed geometric volume are preserved in the
   database for review; runtime admission and UI use the safe geometric bound.
7. Physical fit is `Verified` only when the pallet envelope and destination
   dimensions are known and fit, and the position's stacking policy and
   clearance can accommodate all staged and active pallets. If configuration
   or measurement data is missing, show `Unverified` and do not treat the
   position as available for physical placement. Staff can resolve missing
   data through the optional pallet measurement or location configuration.
8. Item-master estimate snapshots and optional measured overrides remain
   attached to the original pallet. They do not create quantity, handling-unit,
   QR, or inventory ledgers. Original Pallet IDs and digital carton provenance
   remain unchanged.
9. Remaining capacity includes active committed pallets and other staged
   allocations in the same receiving batch. The current pallet is excluded
   from “other pallet” counts and capacity, then counted once using its
   aggregate manifest. Reusing a selected location across item/lot rows of the
   same pallet does not consume another pallet slot.
10. Location suggestions prioritize positions whose pallet count, CBM, weight,
    geometry, and stacking checks all pass. A location remains selectable when
    already used by another pallet only if the combined checks pass. Full,
    over-count, overweight, dimension-conflicting, and unverified positions
    expose a textual reason and cannot be saved.
11. Server transactions lock affected location rows in stable ID order and
    recheck every capacity rule before saving a staged allocation or committing
    a pallet. Concurrent assignments cannot overbook count, CBM, weight, or
    physical clearance. Client checks are advisory only.
12. Picking, stock count, inventory/location drilldowns, and Warehouse Map
    represent every active Pallet ID at a shared position. Counts and stock
    quantities remain sourced from existing pallet/allocation and
    `lot_location_balances` records.

## Data model changes

- `locations`: `max_pallet_count integer NOT NULL DEFAULT 1`,
  `max_weight_kg numeric(10,3) NULL`, `stacking_allowed boolean NOT NULL
  DEFAULT false`, and `max_stack_height_cm numeric(10,2) NULL`.
- `receiving_pallet_drafts`: nullable measured length, width, height, and gross
  weight overrides, plus the estimated CBM/weight snapshots needed to explain
  the location-fit result.
- `pallets`: nullable final length, width, height, and gross-weight snapshots
  copied from the staged draft at atomic commit.
- Replace `pallets_one_active_per_location_unique` with transactional
  capacity enforcement. Preserve foreign keys, historical rows, source
  identity, and quantity authorities.
- `items.weight_kg` is the gross weight of one outer carton. Its existing
  carton dimensions and calculated `volume_cbm` are the estimate source.

For multi-pallet vertical stacking, `stacking_allowed` must be true and total
measured pallet height must be within `max_stack_height_cm` and the position's
height. Without reliable pallet envelope or stacking data, the fit stays
unverified even if CBM remains.

## Required verification

- Migration preserves all existing pallet, inventory, location, and capacity
  values and backfills `max_pallet_count = 1` for existing Storage positions.
- Real PostgreSQL proves the count/CBM/weight/dimension/stacking checks,
  rollback behavior, RLS, and races at the same location.
- Unit and browser/scanner coverage proves same-pallet location reuse, mixed
  item/lot estimate aggregation, optional measured overrides, unverified fit,
  full locations, multi-pallet capacity, split allocations, and step navigation.
- Receiving, Picking, Stock Count, Master Inventory, Location detail, and
  Warehouse Map show all Pallet IDs at shared positions without changing
  quantity totals.
- Review the 10,000 CBM/m³ case against configured centimetre dimensions. The
  interface must show both the effective geometric limit and the separately
  configured limit when they differ.

## Sign-offs

- Product Owner — User, explicit direction and approval in chat, 2026-12-18.
- Second approver — System standing approval convention, 2026-12-18.

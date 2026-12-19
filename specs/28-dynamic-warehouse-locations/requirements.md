# Dynamic Warehouse Locations — Requirements

Status: Approved — Product Owner and second approver, 2026-12-13 (both confirmed in conversation).
Source: Product Owner's "Dynamic and Customizable Warehouse Location Management" request, 2026-12-13 (attached to conversation).
Depends on: `01-core-data-model`, `02-rbac-roles`, `06-party-and-item-enrollment`, `07-incoming-receiving`, `08-outgoing-withdrawal-and-two-stage-commitment`, `11-transfer-and-inspection`, `16-reporting-and-analytics`, `23-carton-level-traceability`, `25-warehouse-map-visualization`.

## Approved pallet handling-unit location integration — 2026-12-15

See [`../23-carton-level-traceability/amendment-pallet-based-end-to-end-workflow.md`](../23-carton-level-traceability/amendment-pallet-based-end-to-end-workflow.md). Location details resolve current pallet/separated handling unit, original pallet lineage, item/lot quantities, reservations, and capacity from existing authorities. Confirmed movement updates occupancy atomically without changing total stock or double-counting original and separated units.

## Goal and existing-data contract

Authorized users configure one warehouse's racks, areas, dimensions, positions, merges, and map geometry in Data Management → Locations. The saved configuration drives the map, table, eligible destination choices, and capacity calculations. Preserve all existing location UUIDs, inventory, transactions, and references. Import the existing map as the initial configuration; leave unmatched records visible for reconciliation. No automatic deletion, inventory movement, or reassignment.

The initial map has 472 drawn cells; 440 match current location labels. The live database has 807 location rows, of which 367 are outside the drawn map and 32 of those have positive stock balances (read-only census on 2026-12-13). These are different counts, not interchangeable totals.

Product Owner decision, 2026-12-13: keep all unmatched locations in an Unmapped list for staff to place individually. Do not infer their physical positions or hide stock-bearing locations.

## Acceptance requirements

1. Monitoring and editing are separate modes. Only `locations.manage` holders may save edits; `locations.read` holders may monitor. Every write is checked server-side and audited.
2. Users can create, rename, duplicate configuration without duplicating inventory, reposition, rotate, resize visually, and archive eligible racks and non-rack areas. In Rearrange mode, every rack is directly draggable; when a moved rack reaches another rack, affected neighbors cascade into clear space in the unsaved draft. Saving persists the complete arrangement atomically. Visual size/orientation never changes physical dimensions or capacity.
3. Each rack has configurable code/name, levels, positions, geometry, physical dimensions, default CBM and optional weight limit. Each level and position inherits defaults unless explicitly overridden. Changing a default preserves overrides; Restore Defaults removes only the chosen override.
4. Users can select adjacent levels in one position and merge them into one operational location; the same operation on several positions creates one merged location per position. Other cells stay unchanged. Split restores eligible component locations. Merged location dimensions, label, and effective CBM are independently configurable; capacity is never assumed to be the sum of components.
5. Merge/split/remove/archive is rejected if affected locations have stock, reserved cartons, active pallets, staged placements, or another operational claim. Historical references remain. Any rack/area overlaps remaining after draft reflow, nonadjacent levels, conflicting labels, and invalid physical geometry are rejected in a transaction.
6. Merged component locations remain as historical records but cannot be selected for new work. One stable operational location UUID represents each merge. Counting and capacity include that operational location once and exclude its components. Splitting cannot recycle the merged UUID.
7. Users can edit dimensions and capacity for individual or compatible bulk-selected positions, disable unused positions, and manage floor, staging, HOLD, temporary, and other areas as appropriate to existing location types and zone rules.
8. Internally normalize physical dimensions to meters. Calculated CBM is length × width × height; a manual maximum CBM override is optional and visibly distinct. Effective CBM is the sole capacity limit for new inbound assignments; occupancy remains derived from actual inventory. Show occupied, available, excess, and utilization safely when capacity is zero or exceeded.
9. New receiving, transfer-in, putaway, and pick-related destination choices use only eligible current operational locations. Commit-time checks reread current configuration and enforce capacity. Outbound and transfer-out from an over-capacity location remain possible.
10. Map and table use the same database layout/location version, preserve lookup by stable UUID, show unmapped and disabled records explicitly, and update after saved changes. Selection and comparison are keyboard accessible and do not rely on color alone. Provide simple zoom-in and zoom-out controls, accessible cell selection, contextual edit actions, and responsive office/mobile views.
11. Save checks a layout version against concurrent edits; on conflict, preserve the user's draft and offer a review/reload path. Undo/redo affect only unsaved edits. Show a server-verified impact summary before structural save and report success only after commit.
12. Location exports, dashboard, reports, receiving, transfers, picking, and inventory views use shared effective capacity and operational-status logic. Existing financial and inventory history remains untouched by layout edits.

## Approved global rack-capacity editor follow-up — 2026-12-19

The Product Owner and second approver approved an explicit bulk operation for updating existing Storage positions. Rack defaults continue to affect newly created positions only. Authorized users may apply selected fields to all racks, selected racks, selected rack levels, or empty positions. Blank fields preserve their current values. Existing cell, level, and per-position overrides remain unchanged by default; an explicit option applies only the selected fields to overridden positions. Changing dimensions alone preserves effective CBM; geometric recalculation requires an explicit choice. Every target is previewed, occupancy/fit guards are transactional, every changed location is audited, and canonical `locations` values remain the shared capacity source for consumers.

Receiving suggestions use the latest active Storage location configuration and current committed plus staged occupancy. Eligible positions sort first; known inactive, merged, full, CBM-insufficient, weight, dimension, or stacking failures remain searchable with a reason and cannot be selected. Missing physical evidence remains an unverified-fit state requiring supervisor review before posting, while capacity and known safety failures remain hard blocks. Commit-time checks remain authoritative.

## Boundaries and unresolved decisions

- No destructive production migration or production inventory change is authorized by this draft.
- The current spec `25` deliberately defines a read-only PDF-based map; this package must formally supersede that limitation before implementation.
- Zone reconciliation, confirmed by the Product Owner's approval of this package: `zone` is a physical tag, while `location_type` controls operational storage, inspection, and other placement rules. Existing values such as `A`, `FS`, and `J` are preserved; no automatic zone rewrite is allowed.
- Capacity reconciliation, confirmed by the Product Owner's approval of this package: `max_cbm_capacity` remains the one authoritative effective limit. Configured dimensions calculate that field unless a manual maximum is supplied; existing locations keep their present limit until explicitly changed.
- Define how a currently occupied location can be renamed or visually moved without being structurally removed; these should preserve its UUID and remain allowed when inventory remains valid.

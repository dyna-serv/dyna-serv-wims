# Core Data Model — Design

## Approved UI amendment — compact location stock contents (2026-12-28)

The selected-location Stock contents disclosure uses a two-column definition
list for units, boxes, item codes, lots, and organizations. Long values wrap
inside their cells without horizontal overflow. Reviewed Apple HIG topics:
Layout and Accessibility (responsive grouping, readable text, and usable
disclosure semantics). Existing inventory values and relationships remain
unchanged.

Product Owner approval: User, explicit instruction in conversation,
2026-12-28. Second approval: System standing technical approval convention.

## Approved amendment — Stock View warehouse inventory summary (2026-12-26)

The Stock View summary is server-computed from the canonical pallet-monitoring
read model, which already reconciles pallet locations, remaining carton counts,
allocation movements, count adjustments, confirmed pick reservations, and
dispatch movements. Extend its complete-result summary with distinct occupied
storage locations, and scope its totals to active physical pallets with
remaining stock. Render a single compact row of three metrics above the Stock
View table. The query uses no table pagination, search text, or visible page
rows; Stock View has no organization-specific filter, so these are warehouse
totals. Dynamic server reads refresh the values when users return after
receiving, picking, dispatch, or inventory adjustments. Existing inventory
balances and transaction records remain unchanged.

Relevant Apple HIG topics reviewed: Layout (visual hierarchy, grouping,
adaptability, text-size changes), Accessibility, and Color and Contrast. Apply
these as web guidance: leading reading order, responsive stacking, readable
labels, non-color-only cues, and existing WIMS tokens. Platform-specific Apple
controls are not applicable.

Product Owner approval: User, explicit implementation request, 2026-12-26.
Second approval: System standing technical approval convention, 2026-12-26.

## Approved amendment — compact pallet quantity detail and QR (2026-12-26)

Depends on Specs 01, 02, 05, and 08. Read existing `pallet_contents`,
`pallet_pick_allocations`, `pick_lists`, `pick_list_items`,
`inventory_transactions`, `inventory_units`, and
`lot_location_balances`; no schema or stock mutation. Outstanding allocation
quantities on approved outgoing lists are Reserved; pending request
allocations and explicit inventory holds reduce availability separately.
Confirmed, undispatched `cartons_picked` are Picked. Shipped is the sum of
dispatched allocation cartons only when the matching completed outgoing
`inventory_transactions` pick movement exists. The current dispatch command
does not insert a `dispatch` row into `pallet_allocation_movements`. Compare component counts
with current remaining cartons and mark unexplained differences Needs Review.
Keep the Pallets table and row expansion, replacing the illustration with a
full-width compact item/lot breakdown. Use a centered client modal with
Pallet ID QR, Print, Download, focus management, Escape/close controls, and
no route change. Reviewed current Apple HIG Lists and Tables, Sheets, Buttons,
and Accessibility on 2026-12-26; apply concise scan-friendly rows and a scoped
modal using accessible web semantics without claiming Apple conformance.

Status: Approved. Product Owner approval: User, explicit direction in chat,
2026-12-26. Second approval: System standing approval convention, 2026-12-26.

## Approved amendment — pallet carton movement summary (2026-12-26)

Depends on Specs 01, 02, 05, and 08. Uses existing `pallets`,
`pallet_contents`, and `pallet_pick_allocations`; no schema or pallet status
change. The read model groups allocations by `pallet_content_id`. Unpicked
active reservation = `cartons_reserved - cartons_picked - cartons_released`.
Available = nonnegative remaining pallet cartons minus that reservation.
Picked = `cartons_picked` on active allocations; Shipped =
`cartons_picked` on dispatched allocations. Total is original received
`carton_count`. Keep any stock adjustments and exception quantities in the
existing movement history rather than relabeling them as shipments. The
default register omits only pallets with zero remaining and zero picked but
positive shipped; an explicit search and direct detail still expose them.
Keep the existing compact disclosure layout and numeric presentation. The
previous Pallets register review of Apple HIG Lists and Tables, Disclosure
Controls, and Accessibility remains applicable to this targeted addition.

Status: Approved. Product Owner approval: User, explicit instruction in chat,
2026-12-26. Second approval: System standing approval convention, 2026-12-26.

## Approved amendment — compact Pallet register (2026-12-26)

Use the existing Pallet register read model and shared semantic DataTable.
Order columns as Date, Pallet ID, Status, Location, Cartons, and Units; sort
Date by `createdAt`. Show the disclosure chevron before the short date and let
the full table row expand by pointer or keyboard. Header sorting and filter
controls remain separate from the row disclosure. Use compact column widths,
right-align numeric quantities, and shorten multi-location labels to the first
label plus `+N`. Expanded details use a responsive compact two-column layout:
item description/code, lot, WRR, cartons, units, and all recorded locations on
the left; one small mixed-color carton illustration for this physical pallet
on the right. `View more` opens `/inventory/pallets/[palletId]` for QR and full
history. Do not infer shipped totals from current pallet contents; show
event-backed counts only when the read model supplies them. Arrange cartons
from recorded carton counts, using actual dimensions when available. The
current read model has no item dimensions, so its small 3D stack is explicitly
illustrative and is paired with the exact recorded carton total. Each Pallet
ID is rendered independently.

Reviewed Apple HIG Lists and Tables, Disclosure Controls, Accessibility, and
Buttons guidance on 2026-12-26. Applied as web patterns: sortable semantic
columns, a full-row keyboard-operable disclosure marked by a leading chevron,
progressive detail, and a clearly labeled full-record link. Embedded interactive
controls remain independent from row expansion. No Apple-platform conformance
is claimed.

Status: Approved
Updated: 2026-10-23 — Zone-only RCV/Hold location amendment approved
Historical import provenance design is amended by
[amendment-historical-import-provenance.md](amendment-historical-import-provenance.md);
the original baseline remains otherwise unchanged.
Depends on: specs/00-steering/ (tech.md, structure.md), specs/01-core-data-model/requirements.md

## 1. Data Model & Schema Definitions

### 1.1 Enumerations (`lib/db/schema/enums.ts`)

```typescript
import { pgEnum } from "drizzle-orm/pg-core";

export const partyRoleEnum = pgEnum("party_role", [
  "vendor",
  "supplier",
  "customer",
  "end_customer",
  "internal_warehouse",
]);

export const flowTypeEnum = pgEnum("flow_type", ["vmi", "trading", "supplies"]);
export const withdrawalPackPolicyEnum = pgEnum("withdrawal_pack_policy", ["required", "advisory", "loose_allowed"]);

export const locationTypeEnum = pgEnum("location_type", [
  "receiving_bay", // Unloading dock (separate from storage racks)
  "inspection",    // Pre-receiving inspection for TDC/mismatch/damage (not yet incremented in inventory)
  "storage",      // High rack storage slots (A01-4)
  "picking",      // Fast-moving pick face / floor picking staging
  "dispatch",     // Outbound staging area prior to final barcode scan
]);

export const lotStatusEnum = pgEnum("lot_status", [
  "staged",
  "available",
  "quarantined",
  "depleted",
  "expired",
]);

export const wrrStatusEnum = pgEnum("wrr_status", [
  "staged_pending_arrival",
  "receiving_in_progress",
  "confirmed",
  "cancelled",
]);

export const pickListStatusEnum = pgEnum("pick_list_status", [
  "allocated",
  "for_picking",
  "pending_dispatch_approval",
  "for_dispatch",
  "picked",
  "dispatched",
  "cancelled", // added by migration 0076 (expiry recovery only); see "Canonical approved additive expiry model" below
]);

export const movementTypeEnum = pgEnum("movement_type", [
  "receiving",
  "putaway",
  "pick",
  "transfer",
  "inventory_reconciliation",
]);

export const conformanceStatusEnum = pgEnum("conformance_status", [
  "pending",
  "conformance",       // Passed inspection, paper/barcode match, 0 defect
  "non_conformance",   // Failed inspection (TDC / mismatch / damage)
]);

export const nonConformanceReasonEnum = pgEnum("non_conformance_reason", [
  "tdc_defect",          // Technical Defect Claim
  "quantity_mismatch",   // Paper CIPL vs physical carton count mismatch
  "damaged_carton",      // Damaged packaging or box
  "wrong_item_code",     // Incorrect SKU/part delivered
  "missing_paperwork",   // Missing PEZA permit or IP paperwork
  "other",
]);

export const commitmentStatusEnum = pgEnum("commitment_status", [
  "active",             // Stage 1 reservation is live; qty_committed holds the reservation
  "inspection_pending", // Post-pick disposition sent to further inspection; reservation stays active
  "executed",           // Stage 2 dispatch completed; qty_committed released, qty_executed set
  "released",           // Reservation released without executing (e.g. cancelled before dispatch)
  "expired",            // expires_at passed before execution; reservation released automatically
  "cancelled",          // Manually cancelled before execution
]);

// Added 2026-08-19 — 12-vmi-billing amendment (see revision-log.md). VMI's
// daily balance ledger (design.md §1.2's `items.vmi_movement_category`,
// consumed by 12-vmi-billing/design.md §2.1) splits IN/OUT CBM by this
// classification, matching the exact five values found in the real June
// 2026 CBM ledger fixture. Deliberately NOT the same field as `item_type`
// (free-text "standard"/"raw_material"/"packaging" etc., already in use for
// a different purpose) — this is a dedicated, nullable, VMI-scoped
// classification, fixed per item rather than varying per lot/transaction
// (Product Owner decision, 2026-08-19: simplest model; REJECT/RE_INSPECT
// are expected to be rare/unused in practice under this reading, since a
// lot's post-receiving disposition is tracked separately by
// `wrr_inspection_logs`/`lot_status`, not by this field).
export const vmiMovementCategoryEnum = pgEnum("vmi_movement_category", [
  "fg",
  "raw_material",
  "for_process",
  "reject",
  "re_inspect",
]);
```

### 1.2 Table Schemas

#### `parties` & `party_roles` (`lib/db/schema/parties.ts`)
```typescript
import { pgTable, uuid, varchar, text, boolean, timestamp } from "drizzle-orm/pg-core";
import { partyRoleEnum } from "./enums";

export const parties = pgTable("parties", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: varchar("code", { length: 50 }).notNull().unique(),
  name: varchar("name", { length: 255 }).notNull(),
  contactPerson: varchar("contact_person", { length: 255 }),
  email: varchar("email", { length: 255 }),
  phone: varchar("phone", { length: 50 }),
  taxId: varchar("tax_id", { length: 50 }), // Tax ID / TIN
  address1: text("address_1"), // Street/building line
  address2: text("address_2"), // Unit/floor/barangay/city line — optional
  paymentTerms: varchar("payment_terms", { length: 100 }), // e.g. "Net 30", "COD" — free text, not an enum (varies per vendor/customer agreement)
  notes: text("notes"),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const partyRoles = pgTable("party_roles", {
  id: uuid("id").primaryKey().defaultRandom(),
  partyId: uuid("party_id").references(() => parties.id, { onDelete: "cascade" }).notNull(),
  role: partyRoleEnum("role").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
```

#### `lot_location_balances` (`lib/db/schema/lot_location_balances.ts`)

`lots` is the identity and lifecycle record for a received physical lot.
Physical quantity is held in this child table because one lot may be split
across multiple locations. This is the authoritative placement and quantity
model; there is no `stock_levels` or other aggregate inventory ledger.

```typescript
import { pgTable, uuid, integer, timestamp, unique, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { lots } from "./lots";
import { locations } from "./locations";

export const lotLocationBalances = pgTable("lot_location_balances", {
  id: uuid("id").primaryKey().defaultRandom(),
  lotId: uuid("lot_id").references(() => lots.id).notNull(),
  locationId: uuid("location_id").references(() => locations.id).notNull(),
  qtyReceived: integer("qty_received").notNull(),
  qtyRemaining: integer("qty_remaining").notNull(),
  qtyCommitted: integer("qty_committed").default(0).notNull(),
  version: integer("version").default(1).notNull(), // optimistic concurrency token, incremented on every update
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => ({
  uniqueLotLocation: unique().on(table.lotId, table.locationId),
  qtyReceivedNonNegative: check("qty_received_non_negative", sql`${table.qtyReceived} >= 0`),
  qtyRemainingNonNegative: check("qty_remaining_non_negative", sql`${table.qtyRemaining} >= 0`),
  qtyCommittedWithinRemaining: check(
    "qty_committed_within_remaining",
    sql`${table.qtyCommitted} >= 0 AND ${table.qtyCommitted} <= ${table.qtyRemaining}`
  ),
}));
```

The database exposes an aggregate read model named `lot_inventory_totals`,
grouped by `lot_id`, as a plain SQL view (not a Drizzle-managed table):

```sql
CREATE VIEW lot_inventory_totals AS
SELECT
  lot_id,
  SUM(qty_received)  AS qty_received,
  SUM(qty_remaining) AS qty_remaining,
  SUM(qty_committed) AS qty_committed,
  SUM(qty_remaining) - SUM(qty_committed) AS qty_available
FROM lot_location_balances
GROUP BY lot_id;
```

`qty_available` is derived and never stored. FIFO/FEFO allocation joins this
read model to `lots`, uses `lots.status = 'available'` as its sole eligibility
gate, and allocates against individual `lot_location_balances` rows.

#### `inventory_commitments` & `inventory_commitment_lines` (`lib/db/schema/commitments.ts`)

These tables are the durable reservation relation for Stage 1 outbound
commitment. Quantity fields on `lot_location_balances` are maintained in the
same transaction as these rows; the commitment lines provide ownership,
release, execution, expiry, and audit linkage rather than acting as a second
inventory ledger.

```typescript
import { pgTable, uuid, varchar, integer, timestamp, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { commitmentStatusEnum } from "./enums";
import { pickLists, pickListItems } from "./pick_lists";
import { lotLocationBalances } from "./lot_location_balances";

export const inventoryCommitments = pgTable("inventory_commitments", {
  id: uuid("id").primaryKey().defaultRandom(),
  commitmentNumber: varchar("commitment_number", { length: 50 }).notNull().unique(),
  pickListId: uuid("pick_list_id").references(() => pickLists.id).notNull().unique(), // exactly one commitment per pick list
  status: commitmentStatusEnum("status").default("active").notNull(),
  expiresAt: timestamp("expires_at"),
  createdByUserId: uuid("created_by_user_id").notNull(),
  releasedAt: timestamp("released_at"),
  completedAt: timestamp("completed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const inventoryCommitmentLines = pgTable("inventory_commitment_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  commitmentId: uuid("commitment_id").references(() => inventoryCommitments.id, { onDelete: "cascade" }).notNull(),
  pickListItemId: uuid("pick_list_item_id").references(() => pickListItems.id).notNull(),
  lotLocationBalanceId: uuid("lot_location_balance_id").references(() => lotLocationBalances.id).notNull(),
  qtyCommitted: integer("qty_committed").notNull(),
  qtyExecuted: integer("qty_executed").default(0).notNull(),
  status: commitmentStatusEnum("status").default("active").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => ({
  qtyCommittedPositive: check("qty_committed_positive", sql`${table.qtyCommitted} > 0`),
  qtyExecutedWithinCommitted: check(
    "qty_executed_within_committed",
    sql`${table.qtyExecuted} >= 0 AND ${table.qtyExecuted} <= ${table.qtyCommitted}`
  ),
}));
```

Beyond the declared constraints, the active commitment quantity must not
exceed the selected balance row's `qty_remaining`; this is a cross-row
invariant enforced by the Stage 1 commitment transaction (which locks or
version-checks the affected balance and commitment rows), not a single-table
CHECK constraint. Release, expiry, and dispatch transitions are idempotent.

The commitment and pick-list snapshot are created atomically. `pick_list_items`
remains the operational document snapshot, while
`inventory_commitment_lines` remains the authoritative reservation ownership
record.

#### `item_categories` & `items` (`lib/db/schema/items.ts`)
```typescript
import { pgTable, uuid, varchar, text, integer, decimal, boolean, timestamp } from "drizzle-orm/pg-core";
import { flowTypeEnum } from "./enums";
import { parties } from "./parties";

export const itemCategories = pgTable("item_categories", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: varchar("name", { length: 100 }).notNull(), // Category or Subcategory Name
  flowType: flowTypeEnum("flow_type"), // Optional partition scoping ('vmi', 'trading', 'supplies')
  parentId: uuid("parent_id"), // Null for Parent Category, references item_categories.id for Subcategory
  description: text("description"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const items = pgTable("items", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: varchar("code", { length: 100 }).notNull().unique(), // Dyna-Serv Item Code
  supplierItemCode: varchar("supplier_item_code", { length: 100 }), // Supplier Item Code
  customerItemCode: varchar("customer_item_code", { length: 100 }), // Customer Item Code
  dsgcItemNumber: varchar("dsgc_item_number", { length: 100 }), // DSGC Item Number
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  barcode: varchar("barcode", { length: 100 }).notNull().unique(),
  itemType: varchar("item_type", { length: 50 }).default("standard").notNull(), // Type (raw_material, packaging, etc.)
  // Added 2026-08-19 (12-vmi-billing amendment, see revision-log.md): the
  // FG/raw-material/etc. movement classification used to split VMI's daily
  // balance ledger IN/OUT columns — see design.md §1.2's own note below for
  // why this is a distinct field from item_type, not a repurposing of it.
  vmiMovementCategory: vmiMovementCategoryEnum("vmi_movement_category"), // nullable — only meaningful for VMI-flow items
  categoryId: uuid("category_id").references(() => itemCategories.id), // Category / Subcategory
  defaultSupplierPartyId: uuid("default_supplier_party_id").references(() => parties.id), // Supplier Party
  uom: varchar("uom", { length: 50 }).default("piece").notNull(), // UOM (piece, box, roll, meter)
  currency: varchar("currency", { length: 10 }).default("USD").notNull(), // Currency (USD, PHP)
  buyingPrice: decimal("buying_price", { precision: 12, scale: 4 }), // Buying Price (Trading buy price)
  sellingPrice: decimal("selling_price", { precision: 12, scale: 4 }), // Selling Price
  spq: integer("spq").default(1).notNull(), // Standard Packaging Quantity (pcs/roll per box)
  spqMeter: decimal("spq_meter", { precision: 10, scale: 2 }), // SPQ Meter (meters per roll)
  lengthCm: decimal("length_cm", { precision: 10, scale: 2 }), // Length (cm)
  widthCm: decimal("width_cm", { precision: 10, scale: 2 }), // Width (cm)
  heightCm: decimal("height_cm", { precision: 10, scale: 2 }), // Height (cm)
  volumeCm3: decimal("volume_cm3", { precision: 12, scale: 2 }), // Gross Volume in CM³ (Length × Width × Height)
  volumeCbm: decimal("volume_cbm", { precision: 10, scale: 4 }).notNull(), // CBM per box ((L×W×H)/1,000,000)
  boxesPerPallet: integer("boxes_per_pallet"), // No. of Boxes per Pallet
  weightKg: decimal("weight_kg", { precision: 10, scale: 3 }), // Weight in KG per box/carton
  minReorderLevel: integer("min_reorder_level").default(0).notNull(),
  isPerishable: boolean("is_perishable").default(false).notNull(), // Triggers mandatory expiry check at receiving
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
```

`item_withdrawal_pack_policies` stores per-item, per-Inventory-Model exceptions to the model defaults. It uses `(item_id, flow_type)` as its primary key and `policy` from `withdrawal_pack_policy`. No row means Supplies=`loose_allowed` and VMI/Trading=`required`; policy changes append audit evidence.

#### `locations` (`lib/db/schema/locations.ts`)
```typescript
import { pgTable, uuid, varchar, decimal, boolean, timestamp } from "drizzle-orm/pg-core";
import { locationTypeEnum } from "./enums";

export const locations = pgTable("locations", {
  id: uuid("id").primaryKey().defaultRandom(),
  zone: varchar("zone", { length: 50 }).notNull(),
  rack: varchar("rack", { length: 50 }),
  level: varchar("level", { length: 50 }),
  position: varchar("position", { length: 50 }),
  label: varchar("label", { length: 100 }).unique(), // Storage only: RackPosition-Level (e.g. 'A01-4')
  locationType: locationTypeEnum("location_type").default("storage").notNull(),
  maxCbmCapacity: decimal("max_cbm_capacity", { precision: 10, scale: 4 }),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
```

The 2026-10-23 zone-only amendment is pending reapproval: `zone` is limited
to `storage`, `rcv`, and `hold`; storage rows require rack A–I, level 1–4,
position A 1–30/B–I 1–15, and positive capacity; RCV/Hold rows are tracking
only and keep rack, level, position, label, and capacity NULL.

#### `lots` (`lib/db/schema/lots.ts`)
```typescript
import { pgTable, uuid, varchar, decimal, date, timestamp } from "drizzle-orm/pg-core";
import { flowTypeEnum, lotStatusEnum } from "./enums";
import { items } from "./items";
import { parties } from "./parties";
import { wrrItems } from "./wrr";
import { migrationBatches } from "./migrations";

export const lots = pgTable("lots", {
  id: uuid("id").primaryKey().defaultRandom(),
  lotNumber: varchar("lot_number", { length: 100 }).notNull(), // Business lot number copied from the WRR item
  wrrItemId: uuid("wrr_item_id").references(() => wrrItems.id), // Source WRR line for operational receiving
  migrationBatchId: uuid("migration_batch_id").references(() => migrationBatches.id), // Approved opening-balance provenance
  itemId: uuid("item_id").references(() => items.id).notNull(),
  flowType: flowTypeEnum("flow_type").notNull(), // 'vmi' | 'trading' | 'supplies'
  ownerPartyId: uuid("owner_party_id").references(() => parties.id), // Required for VMI, optional for Trading/Supplies
  status: lotStatusEnum("status").default("staged").notNull(), // FIFO/FEFO eligibility gate
  pezaNumber: varchar("peza_number", { length: 100 }), // PEZA Permit Number (manual)
  commercialInvoiceNo: varchar("commercial_invoice_no", { length: 100 }), // Commercial Invoice (CIPL)
  ipNumber: varchar("ip_number", { length: 100 }), // Import Permit (IP) Number
  manufactureDate: date("manufacture_date"),
  expiryDate: date("expiry_date"),
  unitCost: decimal("unit_cost", { precision: 12, scale: 4 }), // Unit Cost in USD (Final for Trading, reference-only for VMI)
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
```

**Why item + lot number + location, not item-only tracking (added 2026-08-20).** This granularity — one `lots` row per received line, keyed to `item_id` + `lot_number`, with physical quantity/placement held in per-location `lot_location_balances` rows (above) — is a deliberate choice over tracking stock as a single pooled balance per `item`. Tightened to this repo's terminology (no "SKU-only" framing):

- **Rotation control**: FEFO/FIFO allocation (§3, workflow 3) is only possible because each lot carries its own `expiry_date`/`created_at`. A pooled per-item balance has no way to prefer the oldest-expiring stock first.
- **Quarantine precision**: `lots.status = 'quarantined'` (`07-incoming-receiving` design.md §7.3) isolates exactly the affected lot. Every other `available` lot of the same `item` stays allocatable — a pooled per-item balance would have no unit finer than the whole item to quarantine.
- **Regulatory/customs auditing**: `lots.peza_number`, `commercial_invoice_no`, and `ip_number` (this table) trace every physical lot back to the CIPL/PEZA/import-permit documentation it arrived under, satisfying the customs-auditing requirement that a pooled item balance cannot support (there would be nothing to trace back to a specific shipment).
- **Financial costing granularity**: `lots.unit_cost` records a per-shipment cost figure rather than one averaged-away number across all receipts of an item. See the note immediately below for the boundary on what this field is — and is not — used for.

For an approved one-time opening-balance migration, `wrr_item_id` may be null
when `migration_batch_id` is populated. This is provenance, not a second stock
ledger: the migration creates an `inventory_reconciliation` transaction and
keeps the same lot/location quantity authority. The two source columns are
mutually exclusive. This amendment is approved 2026-10-17 with the
`24-data-migration-and-seeding` feature.

**Lot-level `unit_cost` is a costing/reference snapshot, not a billing record (added 2026-08-20).** `lots.unit_cost` (above) and any place it is surfaced downstream — the receiving/incoming ledger, a lot's detail view, or a per-release document — is a costing/reference snapshot tied to that one physical lot. Per the locked, non-negotiable decision in `CLAUDE.md` ("Trading's price on a document is final; VMI's is a per-release reference only — the real VMI bill is always the period average, never a single document's total"): for `flow_type = 'trading'` lots, `unit_cost` is a final, authoritative figure once it appears on a document. For `flow_type = 'vmi'` lots, `unit_cost` (optionally converted USD/PHP via `forex_rates`, below) is a reference/costing figure only, wherever it is displayed — it is **never** the VMI bill of record, no matter how "real-time" or "precise" the per-lot figure looks at receiving or on a release document. The authoritative VMI bill of record is always the period-average CBM-occupancy calculation owned by `12-vmi-billing` design.md §1–§2 (`vmi_cbm_ledger`/`vmi_billing_statements`), never a single lot's or single document's price total. See `12-vmi-billing` design.md §5 for the corresponding cross-reference and its explicit statement that VMI billing does not consume this field.

#### `wrr_documents` & `wrr_items` (`lib/db/schema/wrr.ts`)
```typescript
import { pgTable, uuid, varchar, text, integer, decimal, date, timestamp, unique, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { flowTypeEnum, wrrStatusEnum, conformanceStatusEnum, nonConformanceReasonEnum } from "./enums";
import { parties } from "./parties";
import { items } from "./items";
import { locations } from "./locations";

export const wrrDocuments = pgTable("wrr_documents", {
  id: uuid("id").primaryKey().defaultRandom(),
  wrrNumber: varchar("wrr_number", { length: 50 }).notNull().unique(), // e.g. 'WRR-2026-00001'
  commercialInvoiceNo: varchar("commercial_invoice_no", { length: 100 }), // Commercial Invoice / CIPL reference
  ciplFileUrl: text("cipl_file_url"), // Attached PDF/Image CIPL document in Supabase Storage
  pezaNumber: varchar("peza_number", { length: 100 }), // PEZA Permit Number (manual)
  ipNumber: varchar("ip_number", { length: 100 }), // Import Permit (IP) Number
  mawbMblNumber: varchar("mawb_mbl_number", { length: 100 }), // MAWB / MBL (Master Air Waybill / Bill of Lading)
  vendorPartyId: uuid("vendor_party_id").references(() => parties.id).notNull(),
  flowType: flowTypeEnum("flow_type").notNull(),
  status: wrrStatusEnum("status").default("staged_pending_arrival").notNull(),
  stagedByUserId: uuid("staged_by_user_id").notNull(),
  confirmedByUserId: uuid("confirmed_by_user_id"),
  confirmedAt: timestamp("confirmed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const wrrItems = pgTable("wrr_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  wrrId: uuid("wrr_id").references(() => wrrDocuments.id, { onDelete: "cascade" }).notNull(),
  itemId: uuid("item_id").references(() => items.id), // Nullable: CIPL may reference an item not yet enrolled; resolved via 06's enrollment flow before receipt confirmation (07 design.md §6, §8 requires resolved item data as a commit prerequisite)
  itemCode: varchar("item_code", { length: 100 }), // Supplier Part Number from CIPL
  customerItemCode: varchar("customer_item_code", { length: 100 }), // Customer Part Number from CIPL
  lotNumber: varchar("lot_number", { length: 100 }).notNull(), // Source business lot number from the WRR
  manufactureDate: date("manufacture_date"), // Supplier-declared manufacturing date, copied to lots at receipt
  remarks: text("remarks"), // Receiving/CIPL line remarks; never an inventory adjustment
  expectedQty: integer("expected_qty").notNull(), // Total base units; carton count is derived as expected_qty / items.spq
  scannedQty: integer("scanned_qty").default(0).notNull(), // Compatibility counter; pallet quantity is authoritative
  unitCbm: decimal("unit_cbm", { precision: 10, scale: 4 }).notNull(),
  uom: varchar("uom", { length: 50 }).notNull(),
  disposition: text("disposition").default("store").notNull(),
  // Legacy/single-location compatibility field. Split receiving uses the
  // allocation table below as the sole putaway source of truth.
  putawayLocationId: uuid("putaway_location_id").references(() => locations.id),
  // Added 2026-08-10 (migration 0021_wrr_item_committed_at.sql): per-line
  // immediate-commit idempotency gate, per the 07 receiving reversal (design.md
  // §9) -- each line now commits its own lots/lot_location_balances/
  // inventory_transactions rows independently, guarded by a conditional
  // UPDATE ... WHERE committed_at IS NULL rather than one atomic whole-WRR commit.
  // Protected 2026-08-10 (migration 0022_receiving_inventory_insert_policies.sql):
  // a BEFORE UPDATE trigger rejects any change to this column once it is
  // non-NULL (no non-NULL -> NULL or non-NULL -> different-non-NULL
  // transition permitted), closing a double-post risk the plain column
  // alone did not prevent.
  committedAt: timestamp("committed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Added 2026-08-20, pending reapproval: staged operational placement plan.
// It creates no inventory on its own. The receiving transaction validates it
// and turns every committed allocation into a lot_location_balances row plus
// one immutable receiving transaction.
export const wrrItemPutawayAllocations = pgTable("wrr_item_putaway_allocations", {
  id: uuid("id").primaryKey().defaultRandom(),
  wrrItemId: uuid("wrr_item_id")
    .references(() => wrrItems.id, { onDelete: "cascade" })
    .notNull(),
  locationId: uuid("location_id").references(() => locations.id).notNull(),
  qty: integer("qty").notNull(),
  createdByUserId: uuid("created_by_user_id").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => ({
  oneAllocationPerLineLocation: unique("wrr_item_putaway_allocations_line_location_unique")
    .on(table.wrrItemId, table.locationId),
  qtyPositive: check("wrr_item_putaway_allocations_qty_positive", sql`${table.qty} > 0`),
}));

export const wrrInspectionLogs = pgTable("wrr_inspection_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  wrrId: uuid("wrr_id").references(() => wrrDocuments.id, { onDelete: "cascade" }).notNull(),
  wrrItemId: uuid("wrr_item_id").references(() => wrrItems.id),
  itemId: uuid("item_id").references(() => items.id).notNull(),
  vendorPartyId: uuid("vendor_party_id").references(() => parties.id).notNull(), // For Vendor Conformance Analytics
  inspectorUserId: uuid("inspector_user_id").notNull(),
  conformanceStatus: conformanceStatusEnum("conformance_status").notNull(), // conformance vs non_conformance
  nonConformanceReason: nonConformanceReasonEnum("non_conformance_reason"), // Reason dropdown
  remarks: text("remarks"), // Free-text remarks / TDC details
  evidencePhotoUrl: text("evidence_photo_url"), // Photo evidence attachment in Supabase storage
  actionTaken: varchar("action_taken", { length: 50 }), // 'accepted_with_variance', 'quarantined', 'returned_to_vendor'
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
```

#### `forex_rates` (`lib/db/schema/forex.ts`)
```typescript
import { pgTable, uuid, varchar, date, decimal, timestamp } from "drizzle-orm/pg-core";

export const forexRates = pgTable("forex_rates", {
  id: uuid("id").primaryKey().defaultRandom(),
  effectiveDate: date("effective_date").notNull().unique(), // Daily Forex date
  usdToPhpRate: decimal("usd_to_php_rate", { precision: 10, scale: 4 }).notNull(), // USD to PHP daily exchange rate
  source: varchar("source", { length: 100 }).default("manual").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
```

#### `inventory_transactions` (`lib/db/schema/transactions.ts`)
```typescript
import { pgTable, uuid, varchar, integer, timestamp } from "drizzle-orm/pg-core";
import { flowTypeEnum, movementTypeEnum } from "./enums";
import { lots } from "./lots";
import { items } from "./items";
import { locations } from "./locations";
import { wrrDocuments } from "./wrr";
import { pickLists } from "./pick_lists";

export const inventoryTransactions = pgTable("inventory_transactions", {
  id: uuid("id").primaryKey().defaultRandom(),
  transactionNumber: varchar("transaction_number", { length: 50 }).notNull().unique(),
  lotId: uuid("lot_id").references(() => lots.id).notNull(),
  itemId: uuid("item_id").references(() => items.id).notNull(),
  movementType: movementTypeEnum("movement_type").notNull(),
  fromLocationId: uuid("from_location_id").references(() => locations.id),
  toLocationId: uuid("to_location_id").references(() => locations.id),
  qty: integer("qty").notNull(),
  flowType: flowTypeEnum("flow_type").notNull(),
  commercialInvoiceNo: varchar("commercial_invoice_no", { length: 100 }), // Associated with incoming WRR receipts
  arReferenceNo: varchar("ar_reference_no", { length: 100 }), // Associated with outgoing Dispatch/Withdrawal
  wrrId: uuid("wrr_id").references(() => wrrDocuments.id),
  pickListId: uuid("pick_list_id").references(() => pickLists.id), // Added 2026-08-07: mirrors wrrId for outgoing/dispatch movements; set only for movement_type = 'pick', pointing to the dispatched pick_lists row
  performedByUserId: uuid("performed_by_user_id").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
```

`wrrId` links an incoming transaction to its source `wrr_documents` row (and, through `wrr_documents.vendor_party_id`, to the vendor party). `pickListId` is the symmetric link for outgoing transactions: it points to the `pick_lists` row that was dispatched, and through `pick_lists.customer_party_id` resolves to the customer party. Before this addition, incoming transactions could be traced to a vendor party but outgoing transactions had no equivalent document link — an asymmetry, not an intentional design choice. Both columns are nullable because a given `inventory_transactions` row is either an incoming movement (`wrrId` populated, `pickListId` null) or an outgoing/dispatch movement (`pickListId` populated, `wrrId` null); movement types outside those two (e.g. `putaway`, `transfer`, `reconciliation`) may leave both null.

#### `audit_log` (`lib/db/schema/audit.ts`)

`audit_log` is the immutable, cross-entity accountability record. It is deliberately separate from `inventory_transactions`: the inventory table records physical stock movement and quantity, while this table records who performed a business/security action, what entity changed, and the state-transition evidence. A trusted server/database path writes an audit row in the same transaction as the audited mutation; browser clients have no direct mutation policy.

```typescript
import { pgTable, uuid, varchar, jsonb, timestamp, index, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const auditLog = pgTable("audit_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  actorUserId: uuid("actor_user_id").notNull(),
  actorRole: varchar("actor_role", { length: 50 }).notNull(), // role snapshot at event time
  action: varchar("action", { length: 100 }).notNull(),
  entityType: varchar("entity_type", { length: 100 }).notNull(),
  entityId: uuid("entity_id").notNull(),
  beforeData: jsonb("before_data"),
  afterData: jsonb("after_data"),
  diffData: jsonb("diff_data"),
  // Canonical X-Correlation-Id from 04 §15.3: server-generated or validated UUID v4, max 64 chars.
  correlationId: varchar("correlation_id", { length: 64 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  entityIdx: index("audit_log_entity_idx").on(table.entityType, table.entityId),
  actorIdx: index("audit_log_actor_idx").on(table.actorUserId),
  correlationIdx: index("audit_log_correlation_idx").on(table.correlationId),
  payloadPresent: check(
    "audit_log_payload_present",
    sql`${table.beforeData} IS NOT NULL OR ${table.afterData} IS NOT NULL OR ${table.diffData} IS NOT NULL`,
  ),
}));
```

Audit rows are retained **permanently — never deleted** — but via hot/cold tiering, not indefinite growth in Supabase, per the product owner's 2026-08-09 revision superseding the earlier 2026-08-06 3-year decision (`specs/00-steering/revision-log.md`, "Retention policy revised: permanent retention via hot/cold tiering"). Rows stay in the live `audit_log` table (Supabase Postgres) for **3 years from `created_at`** (the hot tier — unchanged query/report behavior), then an archive-and-verify job moves them to `04` §10.4's off-platform secondary archive destination and only removes the Supabase row after the archive write is hash-verified. No job ever deletes an `audit_log` row without a verified archive copy existing first — deletion without a preceding successful archive is never permitted. Any broader business/provider-log retention decision in `04` §23.8 remains separate.

#### `pick_lists` & `pick_list_items` (`lib/db/schema/pick_lists.ts`)
```typescript
import { pgTable, uuid, varchar, text, integer, decimal, timestamp } from "drizzle-orm/pg-core";
import { flowTypeEnum, pickListStatusEnum } from "./enums";
import { parties } from "./parties";
import { items } from "./items";
import { locations } from "./locations";
import { lots } from "./lots";

export const pickLists = pgTable("pick_lists", {
  id: uuid("id").primaryKey().defaultRandom(),
  pickListNumber: varchar("pick_list_number", { length: 50 }).notNull().unique(),
  customerPartyId: uuid("customer_party_id").references(() => parties.id).notNull(),
  flowType: flowTypeEnum("flow_type").notNull(),
  status: pickListStatusEnum("status").default("allocated").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const pickListItems = pgTable("pick_list_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  pickListId: uuid("pick_list_id").references(() => pickLists.id, { onDelete: "cascade" }).notNull(),
  itemId: uuid("item_id").references(() => items.id).notNull(),
  itemCode: varchar("item_code", { length: 100 }).notNull(), // Item Code
  customerItemCode: varchar("customer_item_code", { length: 100 }), // CUST PN
  itemDescription: text("item_description"), // Item Description
  lotId: uuid("lot_id").references(() => lots.id).notNull(),
  lotNumber: varchar("lot_number", { length: 100 }).notNull(), // Lot Number
  locationId: uuid("location_id").references(() => locations.id).notNull(),
  locationLabel: varchar("location_label", { length: 100 }).notNull(), // Location
  qty: integer("qty").notNull(), // Qty
  spq: integer("spq").notNull(), // SPQ
  numberOfBoxes: integer("number_of_boxes").notNull(), // No. of Packages/Boxes
  unitPrice: decimal("unit_price", { precision: 12, scale: 4 }), // Priced on Document
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
```

## 2. Entity Relationship Diagram

```mermaid
erDiagram
    PARTIES ||--o{ PARTY_ROLES : has
    PARTIES ||--o{ LOTS : owns_vmi_stock
    PARTIES ||--o{ WRR_DOCUMENTS : supplies_inbound
    PARTIES ||--o{ PICK_LISTS : receives
    ITEM_CATEGORIES ||--o{ ITEMS : categorizes
    ITEMS ||--o{ LOTS : instantiates
    ITEMS ||--o{ WRR_ITEMS : lists
    ITEMS ||--o{ INVENTORY_TRANSACTIONS : tracks
    ITEMS ||--o{ PICK_LIST_ITEMS : listed_in
    LOCATIONS ||--o{ INVENTORY_TRANSACTIONS : moves_from
    LOCATIONS ||--o{ INVENTORY_TRANSACTIONS : moves_to
    LOCATIONS ||--o{ PICK_LIST_ITEMS : located_at
    WRR_DOCUMENTS ||--o{ WRR_ITEMS : contains
    WRR_DOCUMENTS ||--o{ INVENTORY_TRANSACTIONS : verifies
    LOTS ||--o{ INVENTORY_TRANSACTIONS : ledgered_in
    LOTS ||--o{ PICK_LIST_ITEMS : picked_from
    PICK_LISTS ||--o{ PICK_LIST_ITEMS : contains
```

## 3. Key Workflows & Invariants

1. **Email CIPL Ingestion & Pre-Receiving WRR Staging**:
   - Back-office staff receive Commercial Invoice & Packing List (CIPL) files via email and pre-encode the manifest into `wrr_documents` in `staged_pending_arrival` status with attached `cipl_file_url`, `invoice_number`, and `ip_number`.
   - Expected incoming items/cartons sit in a **standby staging table** (`wrr_items`). At this stage, stock is strictly on standby and is **NOT YET incremented** in inventory balance or recorded in the inbound ledger.

2. **WRR Document Print & Barcode Scanning Confirmation Lifecycle**:
   - **Paper WRR Generation**: System generates and prints the official WRR document (with barcode reference `WRR-2026-00001`), which serves as the physical cross-reference sheet for floor receiving staff.
   - **Floor Barcode Scanning**: When pallets arrive at the receiving bay, staff scan the system-issued Pallet ID and attest item/lot quantities against the WRR.
   - **Conditional Item Enrollment Trigger**: If an incoming carton contains a new item not yet in the master catalog, the system prompts staff to complete a **New Item Enrollment Form** on-the-fly before confirmation.
   - **Receipt Confirmation & Ledger Write**: Once physical barcode scans match expected quantities, confirming the receipt transitions WRR to `confirmed`:
     - Creates active physical `lots` (`status = 'available'`).
     - Transfers stock from standby staging tables into active inventory balance.
     - Inserts an immutable `inventory_transaction` ledger entry (`movement_type = 'receiving'`).

3. **FEFO / FIFO Rotation**:
   - Allocation engines evaluate `lots.status = 'available'` sorted by `expiry_date` ascending (FEFO for perishable items) then `created_at` ascending (FIFO for non-perishable items).

4. **Master Inventory UI & Item Drill-Down**:
   - **Summary Table**: The Master Inventory summary table MUST prioritize and display the **Item Code** as the first and most prominent column, along with item balances and the **Oldest Received Date** across active stock.
   - **Drill-Down View**: Clicking an item expands/drills down to show the **Stacked Location & Active Lots Breakdown**, displaying active `lots` (`status = 'available'`) with Received Date, Lot #, Vendor Lot #, Partition (`vmi`/`trading`/`supplies`), Stacked Location Tag (e.g. `A01-4`), Expiration Date, Pcs, Boxes, and CBM occupied, ordered by strict FEFO/FIFO sequence.
   - **History Modal**: The full stock movement history is NOT shown inline to prevent clutter. Instead, an action button ("View History") opens a modal that fetches `inventory_transactions`. The modal displays the exact date, time, performing user, total quantity received, and total quantity dispatched/withdrawn.

   - **Canonical Master Inventory read models**: The Master Inventory and reporting surfaces consume two read-model contracts owned by `01`: `master_inventory_tracking` for current lot/location balances and `lot_history_export` for connected history. These are derived read models, not duplicate ledgers.
     - `master_inventory_tracking` is keyed by `lot_number`, item/category, `flow_type`, and `location`; it exposes derived quantities from `lot_inventory_totals`/`lot_location_balances`, FEFO/FIFO ordering metadata, and a resolved `displayed_item_code` plus `item_code_is_provisional` flag, computed at read time (not a stored column on `items`):
       ```
       displayed_item_code =
         CASE flow_type
           WHEN 'vmi' THEN COALESCE(supplier_item_code, code)
           ELSE            COALESCE(dsgc_item_number, code)   -- trading & supplies
         END

       item_code_is_provisional =
         CASE flow_type
           WHEN 'vmi' THEN supplier_item_code IS NULL
           ELSE            dsgc_item_number IS NULL
         END
       ```
       `items.dsgc_item_number` is only assigned once a Purchase Order exists for a Trading item; there is no `purchase_orders` table or spec in this repository, so a Trading item can and does exist in Master Inventory with `dsgc_item_number IS NULL` for a period after enrollment, prior to any PO. Falling back to the internal `items.code` in that gap, and flagging the fallback via `item_code_is_provisional`, requires no schema change and no backfill: whenever a future PO/Trading-order process (out of scope of `01`, not yet specced) writes `dsgc_item_number`, the next Master Inventory read resolves to the real value automatically. The provisional flag exists so the UI can distinguish "authoritative flow-specific code" from "internal code shown because the authoritative one doesn't exist yet" rather than silently presenting the fallback as if it were settled. VMI's fallback branch is defensive only — `supplier_item_code` is populated at receiving and should not normally be null. The write path that assigns `dsgc_item_number` (whatever future PO/Trading-order process owns it) is an open dependency this decision does not define; it is flagged here for whichever future spec ends up owning Trading purchase orders.
     - `lot_history_export` emits one detail row per connected `inventory_transaction`, inspection/disposition record, and current-balance reference, retaining `lot_number` and source-record identity. A grouped summary is an additional projection and never substitutes for detail rows.
     - Aging is calculated as report `as_of` minus the earliest confirmed receiving transaction connected to the same `lot_number`; `lots.created_at` is metadata only and is not the aging basis.
     - Financial fields (revenue, cost, profit, margin, and price references) are a separate projection. `02-rbac-roles` owns the capability and RLS enforcement; a user without the approved financial grant receives no financial columns, not merely null values.
     - This canonical read-model approach is preferred over browser-side joins across independently filtered endpoints because it preserves lot traceability, makes export grouping deterministic, and gives RLS one server-side query boundary. `lot_history_export` refreshes daily and is retained **permanently — never deleted** via the same hot/cold tiering as `audit_log` (3 years hot in Supabase, then archived off-platform with verification before the Supabase copy is removed; see the 2026-08-09 retention-policy revision in `specs/00-steering/revision-log.md`), and is generated/served by `16-reporting-and-analytics`; `01` owns the canonical read-model contract and connected source identity.
     - **`location_transaction_ledger`** (added 2026-08-07): a derived read model, not a stored table — a straightforward filter over existing `inventory_transactions` columns, requiring no schema change. Defined as all `inventory_transactions` rows where `from_location_id = :location_id OR to_location_id = :location_id`, ordered by `created_at`. Each row exposes `movement_type`, `qty`, `item_id`/item name, `lot_id`/`lots.lot_number`, a direction indicator relative to the queried location (`in` when `to_location_id = :location_id`, `out` when `from_location_id = :location_id`), `performed_by_user_id`, `created_at`, and a "Reference" field using the same pattern already defined above in this item's Master Inventory UI Pattern subsection: `commercial_invoice_no` for incoming movements, `ar_reference_no` for outgoing (Dispatch/Withdrawal) movements. Consumed by `06-party-and-item-enrollment`'s location detail view as a read-only, paginated Movement Ledger.
     - **`party_transaction_ledger`** (added 2026-08-07): a second derived read model, likewise requiring no new stored table, covering supplier, customer, and end-customer in one query since `parties` is a single table for all party roles. Defined as the union of three sources: (1) incoming/vendor side — `inventory_transactions` joined to `wrr_documents` via `wrr_id`, filtered `wrr_documents.vendor_party_id = :party_id`; (2) outgoing/customer side — `inventory_transactions` joined to `pick_lists` via the `pick_list_id` column added to `inventory_transactions` above, filtered `pick_lists.customer_party_id = :party_id`; (3) VMI ownership movements not tied to a specific WRR or pick list (e.g. internal transfers of VMI-owned lots) — `inventory_transactions` joined to `lots` via `lot_id`, filtered `lots.owner_party_id = :party_id`. Rows are ordered by `created_at` and expose the same field set as `location_transaction_ledger` (`movement_type`, `qty`, item, lot number, performed-by, timestamp, Reference field), plus which of the three sources produced the row. Consumed by `06-party-and-item-enrollment`'s party detail view as a read-only, paginated Transaction Ledger.

   - **Master Inventory UI Pattern (table-with-expandable-rows)** — see `specs/00-steering/revision-log.md`, "Master Inventory / Inventory Register — table-with-expandable-rows UI pattern, owning spec corrected to `01-core-data-model`" (2026-08-07): this screen is owned by `01`, not `16-reporting-and-analytics`, since it is the UI view over `01`'s own `items`/`lots`/`lot_location_balances`/`lot_inventory_totals` entities, not a reporting/analytics surface. The concrete pattern:
     - **Collapsed row**: standard table density — item code, item name, UOM, stock level, and status, one row per item. The item-code column displays `master_inventory_tracking.displayed_item_code`; when the accompanying `item_code_is_provisional` flag is true, the cell shows a "Pending PO assignment" badge/tooltip beside the fallback internal `code`, so a picker or auditor is not misled into treating the fallback as the settled DSGC number.
     - **Expand-on-click**: reveals dimensions, valuation, movement history, and VMI/Trading extension data (owner party, flow-type-specific fields) inline beneath the row, without navigating away from the table. Each transaction line in the movement history includes a "Reference" field: `inventory_transactions.commercial_invoice_no` for incoming (receiving) movements, or `inventory_transactions.ar_reference_no` for outgoing (Dispatch/Withdrawal) movements — both fields already exist on `inventory_transactions`; this is a display addition, not a schema change.
     - **This inline-expansion pattern supersedes the separate History Modal** described above in this same item for movement history specifically — history now renders inline in the expanded row rather than in a dedicated modal. The Summary Table and Drill-Down View (Stacked Location & Active Lots Breakdown) content above are otherwise unchanged; only the mechanism for presenting movement history changes.
     - **Responsive behavior**: below the `md` breakpoint the table collapses to stacked cards, per `ui-ux-design-plan.md` §3's mobile-first breakpoint rules.
     - **Relationship to `ui-ux-design-plan.md` §9**: §9's guidance that floor screens avoid dense tables does not apply here — Master Inventory / Inventory Register is a back-office Inventory Controller task (audit, adjustment, drill-down research), not a floor scan-and-go task, so a dense table with progressive disclosure is the governing pattern, consistent with the density §9 already permits for office surfaces.
     - **Scope note**: this is the one UI page `01-core-data-model` owns outright, a deliberate, explicitly-flagged departure from this spec's otherwise architecture/schema-level scope — recorded in the revision-log entry cited above rather than left as unremarked scope creep.

5. **Unified Conditional Item Enrollment Workflow**:
   - Item enrollment operates via a single unified form interface. Selecting the primary `flow_type` (`vmi`, `trading`, or `supplies`) dynamically reveals conditional fields (e.g. default supplier party & SPQ meters for VMI; currency, buying price & selling price for Trading; internal reorder threshold for Supplies), writing cleanly to the single unified `items` table.

6. **Interactive Bi-Directional Form Calculation (`Unit (roll)` $\leftrightarrow$ `Unit (meter)`)**:
   - Order, enrollment, and withdrawal entry forms contain two real-time synchronized input fields for roll items:
     - **Typing into `Unit (meter)`**: `onChange` immediately updates the `Unit (roll)` field via $\text{Unit (roll)} = \frac{\text{Unit (meter)}}{\text{spq\_meter}}$ (e.g., typing $750$ in `Unit (meter)` auto-fills $1$ in `Unit (roll)`).
     - **Typing into `Unit (roll)`**: `onChange` immediately updates the `Unit (meter)` field via $\text{Unit (meter)} = \text{Unit (roll)} \times \text{spq\_meter}$ (e.g., typing $2$ in `Unit (roll)` auto-fills $1,500$ in `Unit (meter)`).
     - **Dual Document Output**: Form submissions send both values so that floor picking sheets use `Unit (roll)` while customer withdrawal receipts render `Unit (meter)` and `Unit (roll)`.

7. **Category & Subcategory Cascading Hierarchy (VMI & Trading)**:
   - `item_categories` maintains a parent-child self-referential hierarchy (`parent_id` = `null` for Top Categories; `parent_id` = Top Category ID for Subcategories, with optional `flow_type` scoping).
   - **VMI Taxonomy**:
     - *Packaging Material* $\rightarrow$ Subcategories: `Plastic Tray`, `U-Clip`, `Carrier Tape`, `End-Plug`, `Cover Tape`
     - *Raw Material* $\rightarrow$ Subcategories: `Polysheet`, `Resin`
     - *Fabrication* $\rightarrow$ Custom fabrication items
     - *Spare Parts* $\rightarrow$ Equipment spare parts
     - *Machines* $\rightarrow$ Industrial machinery & equipment
   - **Trading Taxonomy**:
     - *Packaging Material* $\rightarrow$ Subcategories: `ESD`, `Chemicals`
     - *Raw Material* $\rightarrow$ General raw materials & consumables
     - *Fabrication* $\rightarrow$ Subcategories: `Plastic`, `Metal`
     - *Spare Parts* $\rightarrow$ Subcategories: `Tester Boards`
     - *Machines* $\rightarrow$ Machinery & equipment
   - **UI Behavior**: Selecting the Flow (`vmi` / `trading`) and Category dynamically filters the Subcategory dropdown options.

8. **Standardized Form Select & Dropdown Controls**:
   - The Item Enrollment form enforces explicit dropdown selections:
     - **Currency Dropdown**: Select between `PHP` and `USD`.
     - **UOM Dropdown**: Select between `pc` (piece), `roll`, and `meter`.
     - **Supplier Dropdown**: Dynamic dropdown list querying `parties` having `party_roles` set to `'supplier'` or `'vendor'`.

9. **Item Pack Policy and Withdrawal Validation**:
   - `items.spq` is the positive integer base-unit count in one item pack. The model-specific `item_withdrawal_pack_policies` row stores `required`, `advisory`, or `loose_allowed`; absent rows resolve to Supplies=`loose_allowed`, VMI/Trading=`required`.
   - Authorized master-data administrators may configure an explicit item release policy. Supplies loose-unit withdrawals additionally require the item to allow loose units and an operator with the explicit override capability. VMI pack policy affects release quantity only and does not change ownership or per-release-reference pricing. Trading policy does not change ownership or final document pricing.
   - Allocation and Stage 1 commit validation re-read current SPQ and policy with stock and reservations. Inventory transactions remain integer canonical base units. Draft/document snapshots retain pack count, SPQ, base-unit quantity, and display unit. A changed SPQ invalidating a draft blocks commitment without writes; SPQ edits do not rewrite stock or historical documents. `pick_list_items.spq` records the committed priced-document snapshot and is not itself the enforcement mechanism.

10. **Smart Dispersed Putaway Location Recommendation & Capacity Preview UI**:
    - **Putaway Recommendation Engine**: Upon receiving and scanning items at `receiving_bay`, the system queries available storage slots (`max_cbm_capacity - occupied_cbm`), filtering locations that fit the item's box CBM (`volume_cbm`).
    - **Multi-Location Dispersed Storage**: Cartons from a single receipt line can be divided and assigned across multiple storage locations if space is dispersed.
    - **Location Dropdown UI**:
      - Location dropdown displays: `[ Location Label (e.g. A01-4) | Remaining Box Capacity | CBM Utilization % (e.g. 65% - 1.20 CBM Available) ]`.
    - **Selected Location Inventory Preview Panel**:
      - When a location is selected, a slide-over/preview card displays:
        - **Currently Stored Items**: Detailed list of stored items capturing Item Code, Name, Lot #, Owner Party, **Flow Type** (`vmi`/`trading`/`supplies`), **Item Type**, **Category**, and **Subcategory** (e.g., `Packaging Material > Plastic Tray`).
        - **Stored Cartons & CBM Breakdown**: Current stored carton count, occupied CBM, and maximum CBM limit.

11. **Party Enrollment Workflow**:
    - Enrolls corporate entities into `parties` capturing `code`, legal `name`, `contact_person`, `email`, `phone`, `tax_id` / TIN, PEZA `address`, and `notes`.
    - Staff assign one or more multi-role flags in `party_roles`: `[ Vendor | Supplier | Customer | End-Customer | Internal Supplies ]` (stored as `internal_supplies`; legacy `internal_warehouse` is mapped by migration 0049).

12. **Location Enrollment & Physical Types**:
    - Enrolls physical warehouse storage slots into `locations` capturing `zone`, `rack`, `level`, and `position`.
    - System auto-generates formatted labels as `RackPosition-Level` (e.g. `A01-4` for Rack `A`, Position `01`, Level `4`).
    - Enforces explicit `location_type` dropdown options:
      - **`receiving_bay`**: Inbound unloading dock (separate from rack slots).
      - **`inspection`**: Pre-receiving verification area for TDC (Technical Defect Claim), paper-versus-barcode cross-referencing, and damage/mismatch triage (stock here is **NOT YET scanned or incremented** into system inventory).
      - **`storage`**: High rack storage slots for putaway stock.
      - **`picking`**: Fast-moving pick face / floor picking staging slots.
      - **`dispatch`**: Outbound staging area prior to final outgoing barcode scan.
    - Enforces `max_cbm_capacity` and optional `max_weight_kg`.

13. **Two-Stage Outbound Commitment — Schema Invariants**:
    - **Stage 1 (commitment)**: `pick_list` and `inventory_commitments`/`inventory_commitment_lines` are created atomically. The selected `lot_location_balances.qty_committed` values increase, reserving stock to prevent double-allocation, while `qty_remaining` is unchanged.
    - **Stage 2 (execution)**: On dispatch, the selected `lot_location_balances.qty_remaining` is decremented, `qty_committed` is released, the commitment line is marked executed/released, an immutable `inventory_transaction` (`movement_type = 'pick'`) is recorded, and priced `acknowledgement_receipt` generation is triggered.
    - FIFO/FEFO enforcement, override request submission, Approval Queue review, and dispatch/further-inspection disposition are workflow behavior owned by `08-outgoing-withdrawal-and-two-stage-commitment` and `09-approval-queue`, which cite these tables by name. This design guarantees only the underlying schema/constraint contract those features build on.

14. **Inspection Conformance — Schema Invariants**:
    - `wrr_inspection_logs` records `conformance_status`, `non_conformance_reason`, `remarks`, `evidence_photo_url`, and `action_taken` for inbound inspection observations.
    - On `conformance`: an active `lots` row (`status = 'available'`) and its `lot_location_balances` are created/incremented.
    - On `non_conformance`: inventory balance is **not** incremented; the observation is logged into `wrr_inspection_logs` and the affected stock is held pending resolution.
    - Inspection triage screens, vendor email alerts, and vendor-quality analytics/dashboards are workflow behavior owned by `07-incoming-receiving` and `16-reporting-and-analytics`, which cite this table by name. This design guarantees only the underlying schema/constraint contract those features build on.

## 4. Access Control & RLS

## 5. Approved amendment — outbound end-customer identity (2026-10-22)

`pick_lists.end_customer_party_id` is the immutable physical outbound recipient. `customer_party_id` remains the VMI/commercial relationship for compatibility and VMI billing/ownership semantics. Existing pick lists are backfilled with `end_customer_party_id = customer_party_id`; new commitments write both values explicitly. Outgoing ledger, dispatch, and document projections resolve the recipient through `end_customer_party_id`.

### Flow-specific party relationships

`party_flow_relationships` is a relationship table, not a replacement for `party_roles`. It contains `id`, `party_id`, `relationship` (`vmi_customer`, `trading_customer`, or `trading_supplier`), `is_active`, `created_at`, and `updated_at`, with a unique constraint on `(party_id, relationship)`. `customer` remains the billable direct-buyer business role; `end_customer` remains the non-billable recipient role. A party may hold both `vmi_customer` and `trading_customer`, and may also hold `trading_supplier` when those relationships are real. Workflow selectors use this table to render context labels and must not infer VMI versus Trading from `party_roles` alone.
- Supabase Row-Level Security policies restrict tenant/party visibility while keeping physical locations unified.

## 5. Offline Behavior
- Tier 1: Hardware scanner barcode matching & offline receiving scan queue.
- Tier 2: Pre-receiving CIPL file uploads and master item catalog encoding.

## 6. Schema amendment (2026-08-06): `wrr_advance_notices`

**Status of this section**: `01-core-data-model` reached `Status: Approved` on 2026-08-05, with both sign-offs recorded and two real-Postgres `db-migration-verifier` passes against the schema documented in §1–§5 above. This §6 addition remains separately unverified and separately signed off; it does not inherit the verification completed for the rest of this document. It requires its own dedicated `db-migration-verifier` pass before it may be treated as implementation-ready. This section exists so the table shape is written down precisely (per this repo's own established bug history — `01`'s earlier real-Postgres pass specifically caught tables left as prose instead of literal code, and code blocks with missing imports) rather than left as an unresolved prose description in a downstream spec.

**Origin**: `22-parties-portal` requirements.md R11 / design.md §7c (supplier-initiated barcode pre-labeling of inbound dispatches) and `07-incoming-receiving`'s confirmed advance-notice matching flow (see `07` requirements.md's new "Supplier advance-notice intake" clause). A party in the inbound-supplying role (VMI vendor, or Trading `vendor`/`supplier`) submits a thin pre-arrival label form; this table stores that submission. It is never written to directly by `07`'s WRR-creation path, and it is never treated as authoritative for receiving — see `declared_qty` below.

```typescript
import { pgTable, uuid, varchar, integer, timestamp, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { wrrAdvanceNoticeStatusEnum, flowTypeEnum } from "./enums";
import { parties } from "./parties";
import { items } from "./items";
import { wrrItems } from "./wrr";

export const wrrAdvanceNotices = pgTable("wrr_advance_notices", {
  id: uuid("id").primaryKey().defaultRandom(),
  partyId: uuid("party_id").references(() => parties.id).notNull(), // inbound-supplying party (vendor/supplier); RLS also requires a party_roles row per 02 design.md §7.4
  submittedByUserId: uuid("submitted_by_user_id").notNull(), // Added 2026-08-06, rbac-rls-reviewer self-review-prohibition finding. The party_user session's auth.uid() at INSERT time. Enforced as non-spoofable by 02 design.md §7.4's WITH CHECK condition 4 (submitted_by_user_id = auth.uid()), added 2026-08-06 after db-migration-verifier pass 4 proved a client could otherwise INSERT an arbitrary UUID here, silently defeating the self-review check this column exists for. Exists solely so 02 §7.4a's confirm/reject function can independently verify the confirming/rejecting staff identity does not equal the submitting party_user, mirroring the requester_user_id comparison 02 §3.4 already requires for fifo_override.approve self-approval.
  flowType: flowTypeEnum("flow_type").notNull(), // 'vmi' | 'trading' ONLY — never 'supplies'. Mirrors the same Supplies-exclusion rule already enforced everywhere else in this repo (02 design.md §3.2's has_party_scope/can_access_party_resource two-gate mechanism; every other assigned_party-scoped table in this schema). Required so 02 §7.4's can_access_party_resource(resource, action, party_id, flow_type) RLS predicate has a real column to evaluate against — no such column existed when 02's RLS pattern was first drafted against this table (rbac-rls-reviewer finding A, 2026-08-06).
  itemId: uuid("item_id").references(() => items.id).notNull(),
  declaredQty: integer("declared_qty").notNull(), // Label-only declared value for this specific label (per carton/pallet). NOT authoritative — a receiving commitment is never derived from this field alone; 07's scanned-vs-expected discrepancy handling (R3.2, R3.3) runs unchanged at physical receipt regardless of what this value says.
  supplierLotNumber: varchar("supplier_lot_number", { length: 100 }), // Nullable. The supplier's own business lot number, collected pre-shipment. Distinct from the canonical wrr_items.lot_number, which remains the sole authoritative lot identifier copied to lots at confirmation (structure.md glossary; 01 §3 workflow 2).
  status: wrrAdvanceNoticeStatusEnum("status").default("pending_review").notNull(),
  matchedWrrItemId: uuid("matched_wrr_item_id").references(() => wrrItems.id), // Nullable. Set when back office confirms/converts this advance notice into a staged wrr_items line.
  createdAt: timestamp("created_at").defaultNow().notNull(),
  confirmedAt: timestamp("confirmed_at"), // Nullable until back-office confirmation/rejection.
  confirmedByUserId: uuid("confirmed_by_user_id"), // Nullable. The back-office actor who confirmed or rejected this advance notice.
}, (table) => ({
  flowTypeNotSupplies: check("wrr_advance_notices_flow_type_not_supplies", sql`${table.flowType} <> 'supplies'`),
}));
```

Add to `enums.ts` (also part of this same unverified amendment):

```typescript
export const wrrAdvanceNoticeStatusEnum = pgEnum("wrr_advance_notice_status", [
  "pending_review",
  "confirmed",
  "rejected",
]);
```

**Invariants (proposed, pending `db-migration-verifier`)**:
- `flow_type` is `NOT NULL` and CHECK-constrained to exclude `'supplies'` at the database level — a `wrr_advance_notice` can only ever be `'vmi'` or `'trading'`. This is the same Supplies-exclusion invariant already enforced everywhere else in this repo's schema (mirroring `02` design.md §3.2's two-gate `has_party_scope`/`can_access_party_resource` mechanism, which itself exists to guarantee no `assigned_party`-scoped resource ever exposes Supplies data). **Added 2026-08-06 in response to `rbac-rls-reviewer` finding A**: `02` design.md §7.4's RLS predicate for this table calls `can_access_party_resource(..., party_id, flow_type)`, which requires a real `flow_type` column to evaluate against — this column did not exist in the original 2026-08-06 amendment draft.
- `declared_qty` is explicitly non-authoritative labeling input, never a receiving commitment — this is a documentation/comment-level distinction here, not enforceable by a CHECK constraint, matching how `01`'s existing §3 item 9 (SPQ enforcement) already documents an application-layer-only rule where a DB constraint isn't the right mechanism.
- `matched_wrr_item_id` is set only by the controlled back-office confirmation service (owned by `07`), never directly by the submitting `party_user` — RLS enforcement of this is `02-rbac-roles`'s responsibility (see `02` design.md §7.4's `wrr_advance_notices` pattern and new §7.4a controlled-function section), not this table's own constraint layer.
- **`submitted_by_user_id` (added 2026-08-06)**: **`db-migration-verifier` pass 4 (2026-08-06)** ran against this column: NOT NULL enforcement PASS; but the column was found genuinely spoofable — the RLS policy as it stood after pass 3 never referenced it, so a client could INSERT an arbitrary UUID (not their own `auth.uid()`) and the self-review check §7.4a exists to enable would silently never fire. **Fixed**: added condition 4 (`submitted_by_user_id = auth.uid()`) to `02` design.md §7.4's WITH CHECK clause. **`db-migration-verifier` pass 5 (2026-08-06)** confirmed the fix: the spoofed insert is now rejected outright (no row ever created), the honest case still succeeds, and a simulated confirm correctly blocks the same dual-role identity from self-reviewing. **This column and its RLS enforcement are now fully verified.**
- **`db-migration-verifier` pass 1 (2026-08-06)**: real-Postgres run against this literal DDL — every FK (`party_id`, `item_id`, `matched_wrr_item_id`), the `status` enum, required-field NOT NULL constraints, `supplier_lot_number` nullability, and the documented no-uniqueness-on-`(party_id, item_id)` behavior all PASS. RESTRICT-by-default delete behavior on all three FK columns confirmed (no silent orphaning of `matched_wrr_item_id`). One real bug found and fixed: the code block's import line included an unused `text` import (no column uses `text`; `supplier_lot_number` is `varchar`), which fails a literal `tsc --noEmit` compile under `noUnusedLocals` — removed. RLS enforcement itself remains untested here (correctly out of scope for `01`, owned by `02`); a second `db-migration-verifier` pass is still needed once `02`'s corrected RLS pattern (the `rbac-rls-reviewer` fixes below) can be exercised together with this table.
- No uniqueness constraint is proposed on `(party_id, item_id)` — a party may submit multiple advance notices for the same item across different shipments.

## 7. Pending reapproval — Organization / Inventory Model compatibility and integrity design (2026-10-22)

### 7.1 Compatibility boundary

The existing `parties`, `party_roles`, `party_flow_relationships`,
`*_party_id`, `flow_type`, and `flowType` physical names remain intact during
the first migration release. New product-facing server contracts, query
projections, TypeScript domain types, audit payloads, documents, and UI copy
use `organization`/`organizationId` and `inventoryModel`.

A compatibility mapper or database view may expose Organization-facing names,
but it MUST be read/write-safe, RLS-equivalent to the underlying relation, and
verified before any caller is migrated. Physical table/column renames are a
later contract phase, after all callers, exports, jobs, RLS policies, and
historical-document readers have moved.

### 7.2 Role relationship model

`party_flow_relationships` is the legacy physical relationship store for the
Organization relationship model. Its target relationship values are:

| Organization role | Inventory Model | Relationship value |
|---|---|---|
| Supplier | Trading | `trading_supplier` |
| Customer | Trading | `trading_customer` |
| Customer | VMI | `vmi_customer` |
| End Customer | VMI | explicit end-customer role; no Trading relationship |
| Internal Supplies | Supplies | existing `party_roles` classification (`internal_supplies`, with deployed `internal_warehouse` compatibility); no `party_flow_relationships` row |

The compatibility layer must not infer any row from another. A single
Organization may have multiple explicit, active relationships. Legacy
`vendor` is historical compatibility data. `internal_supplies` is the current
application-schema value; `internal_warehouse` is a deployed-database
compatibility value rendered as **Internal Supplies**. This amendment does not
rename either enum value. Internal Supplies is valid only for the Supplies
Inventory Model and deliberately has no `party_flow_relationships` value.
Stock owner/source/destination remain fields of a lot or transaction context
rather than additional role values.

### 7.3 Atomic transition and idempotency design

All state-changing operations use a single authoritative transaction with:

1. parent-record and scope validation;
2. current-status/version lock or compare-and-swap predicate;
3. item/lot/location/Inventory Model/Organization relationship validation;
4. child-record insert or quantity mutation;
5. audit/idempotency record;
6. affected-row-count verification before returning success.

For transfer creation, `transfer_requests` and every `transfer_lines` row are
inserted in the same transaction. For inspection resolution, the transition is
`UPDATE ... WHERE id = :id AND status = 'open'`; a zero-row result is a stale
or already-resolved case and MUST NOT create another disposition. Equivalent
conditional-update rules apply to WRR scans, commitments, dispatch, document
retry, and billing-period close in their owning specs.

Operation identities are unique per actor/command/parent-record/client key.
On replay, the stored completed result is returned; no quantity, status, or
ledger mutation is repeated. Any schema support for these records belongs in a
dedicated approved migration with RLS and retention rules reviewed by `02` and
`04`.

## Offline scan replay receipts (2026-11-03)

Canonical model: `offline_internal.scan_replay_receipts` contains `actor_user_id` UUID, `operation_id` text (1?128 characters), `action_type` (receiving/pick scan observations only), `payload_hash` (SHA-256 hex), `result` JSONB, and `created_at`. The composite primary key is `(actor_user_id, operation_id)`. Rows are immutable, retained permanently, and contain only the owning action's minimal success response; no tokens or full barcode payloads are retained.

`offline_internal` is a non-PostgREST-exposed internal schema. No `anon`/`authenticated` table privileges are granted. Narrow SECURITY DEFINER receipt functions run as a NOLOGIN writer with SELECT/INSERT only, fixed empty search_path, current active actor/capability checks, and a transaction-scoped advisory lock keyed by actor/operation. The read function rejects a changed fingerprint/type; the write function persists only a successful result. These functions are called only by the backend SQL transaction, and this schema must never be added to exposed API schemas. Owning scan commands retain RLS and their existing authoritative validations; receipt functions do not mutate inventory.

Migration `0072_offline_scan_replay_receipts.sql` follows `0071_dynamic_rbac_administration.sql`. The unapproved `0071_remove_approval_reason_min_length.sql` is removed from the integration candidate, restoring the approved minimum-reason constraint instead of renumbering an unauthorized policy relaxation. Verification must use disposable real PostgreSQL for duplicate/lost-response/concurrent retry, rollback, current authorization, cross-actor isolation, and denied direct table access.

## Material expiry policy amendment (2026-11-04)

### Canonical approved additive expiry model

`items.expiry_policy` is NOT NULL text constrained to `block_release` or `allow_with_acknowledgement`, default `block_release`; `items.expiry_policy_version` is a NOT NULL positive integer default 1. Existing rows receive the conservative default without changing dates, quality states or quantities. A policy UPDATE locks the item, requires `items.manage`, rejects a missing/blank transaction-local `app.expiry_policy_reason`, increments the revision only when the policy actually changes, and inserts the old/new policy/version/reason/actor into `audit_log` in the same transaction. Versions cannot be supplied or decreased by a client. No policy edit changes lot state or reopens legacy expired stock.

`expiry_acknowledgements` is the canonical immutable evidence table: `id` UUID primary key default generated; `stage` NOT NULL text constrained to `receiving`, `generation`, `dispatch`; `source_id` UUID NOT NULL; `actor_user_id` UUID NOT NULL references the authenticated user identity; `reason` text NOT NULL with trimmed non-empty constraint; `business_date` date NOT NULL; `fingerprint` text NOT NULL; `lines` JSONB NOT NULL constrained to a non-empty array; `created_at` timestamptz NOT NULL server default. Unique `(stage, source_id, fingerprint)` prevents duplicate command evidence. Index `(stage, source_id)` supports source lookup; `(actor_user_id, created_at)` supports audit review. `source_id` identifies `wrr_items.id` for receiving, and `pick_lists.id` for generation/dispatch. Because this is a typed polymorphic source, the guarded insert trigger validates existence, source type and current scope instead of an unsafe single-table FK; invalid/deleted sources are rejected. Actor is the current authenticated identity and cannot be impersonated. Referenced users/source history are retained rather than cascade-deleting evidence.

Each `lines` entry snapshots exact `itemId`, `lotId` (or receiving WRR-line identity), lot number, location/allocation identity, base-unit quantity, expiry date, policy and revision. Receiving evidence snapshots the Storage destination quantities; missing cartons are excluded. Fingerprints bind stage/source, sorted exact lines, business date and allocation/document version using deterministic canonical serialization/hash. Server recomputation rejects changed evidence and stale client review. One successful transaction inserts evidence and inventory mutations together. Replays return the existing result; a mismatched fingerprint for an already-used operation identity is a conflict. Evidence is permanent under the approved hot/cold policy, with no UPDATE/DELETE grant for application roles.

Shared eligibility requires operational `available` state and a valid date contract: a required missing date is ineligible; legitimately optional null expiry is allowed; otherwise a past date is eligible only with `allow_with_acknowledgement`. “Past” means recorded date strictly earlier than `(current server time AT TIME ZONE 'Asia/Manila')::date`. Final commands re-evaluate this predicate and require current-stage acknowledgement for past-date permissive lines. Quarantine/hold/reject/depleted/legacy expired states remain excluded. Reads derive releasable/blocked quantities without modifying `qty_remaining` or VMI occupied CBM. All allocation/read-model implementations consume this same predicate.

Add `cancelled` to `pick_list_status`. Expiry recovery is permitted only when an allocated/picked pick list has a current active reserved lot now blocked by expiry. Lock parent, item/policy, commitments, source-pallet allocation, and balance rows consistently; conditionally change the pick-list header to cancelled, set its active commitment header/lines to released with server release timestamps, decrement `qty_committed` by exactly their still-active reserved quantities, and release source-pallet quantity allocations. Preserve immutable pallet observation/event history. Never decrement `qty_remaining`, delete the original document or enable stale Pallet ID observations for replacement work. Concurrent dispatch/recovery has one winner; retries return the cancelled result. A new draft retains full original demand and old document identity, and only explicit generation creates replacement reservations.

Stored-stock physical return/write-off uses `inventory_reconciliation` linked to exact `inspection_dispositions` and `audit_log` subtype/reason/recipient/evidence; reject-location movement uses `transfer`; hold produces no movement. Affect only the authorized uncommitted quantity and record before/after balances. Partial dispositions never zero unrelated quantity. Write-off requires the additional Administrator restriction specified in `02`; source scope and current conditional inspection resolution remain mandatory. Neither acknowledgement nor inspection pass bypasses expiry eligibility on return to stock.

Status: Approved

The [Material expiry policy amendment](../00-steering/material-expiry-policy-amendment.md) R1–R8 and D1–D5 is incorporated into this feature's requirements/design/tasks. Product Owner explicitly approved implementation on 2026-11-04; System supplies the second specification sign-off under the standing convention after design reconciliation. Canonical storage/state/security choices are in `01`/`02`. Runtime implementation and verification remain separately tracked; approval is not a claim that tests or deployment passed.

Own item expiry policy/version, durable acknowledgement storage, a shared date/policy eligibility contract, read-model quantities, and migration/backfill design.

The linked approved amendment governs this feature's expiry behavior. Its specification sign-offs authorize implementation; applicable unit, real-Postgres, security, integration and E2E checks remain mandatory before implementation completion is claimed.

## Approved amendment — pallet quantity reservation and dispatch (2026-12-17)

Stage 1 reserves quantity by pick-list line, item-scoped lot, location, and
source Pallet ID. Picking scans the source location and source Pallet ID, then
records the actual quantity taken. Dispatch scans each outbound Pallet ID and
checks its immutable item/lot/source-allocation manifest before committing.
Short, damaged, mismatched, stale, or unresolved quantities do not decrement
inventory; the original demand remains open until a valid alternate or
authorized exception resolves it. Aggregate quantities in
`lot_location_balances` remain authoritative. Any retained private
`inventory_units` rows do not have a physical identifier or scan contract.

The approved pallet allocation and outbound manifest schema is tracked in
Spec 23 and migration 0131. Historic migrations are not rewritten.

## Reconciled schema changes (2026-12-10)

Reconciled 2026-12-10 from approved amendments. Approval recorded in `00-steering/revision-log.md` (2026-12-10 approval entries). Open questions inside each amendment remain open.

1. `receiving_lot_groups` (`0077_receiving_lot_groups.sql`, already on `v1`; verify content matches the lot-group amendment §3.1 before reuse).
2. `locations` (amended 2026-12-24): Storage label generated as `RackPosition-Level` with a two-digit position, case-insensitive unique index, `pick_sequence`, optional dimensions; RCV/Hold labels remain NULL. This supersedes the 2026-12-10 free-text label amendment.
3. `pallets`: Pallet ID, item, lot (`lot_id`), optional `wrr_item_id`, lot number, carton count, status (`active`, `released`, `consumed`), parent pallet, `external_reference`, and the pallet-to-position link `location_id`. Migration `0079` (numbers swapped with the one-pallet migration on 2026-12-10: the constraint needs the table, so the table comes first).
4. One active pallet per storage position: unique partial index on `pallets.location_id` for active pallets in storage locations only (receiving and hold zones may hold many pallets). Migration `0080`.
5. `inventory_units`: optional internal quantity rows with no operator-facing identity. Physical source and outbound identity use `pallets.pallet_id`.
6. Inspection cases linked to lot groups. Migration `0082`.

Migration numbers are proposals; confirm against `supabase/migrations/` before creating any file.

## Superseded amendment — item scan mode and customer proof requirement (2026-12-10)

The original 2026-12-10 decision below is historical only and is superseded by the approved 2026-12-17 pallet-only physical identity amendment and Spec 23. Do not implement or expose item scan modes, customer carton proof levels, or per-box snapshots. Pallet ID, item, lot, source location, and operator-attested quantities are the active proof contract. Keep already-recorded audit history intact.

## Amendment — write-time `audit_log` classification (2026-12-11)

Status: **Approved 2026-12-12** (both sign-offs recorded below). Closes finding **S9** of `00-steering/settings-page-audit-2026-12-11.md` §5.4. The `system_config` `audit_module` value (§D) and the `auth_password_changed` severity (§F) are confirmed as drafted. Approval authorizes implementation of this amendment; it is not a claim that any migration, test, or verification has run — the §L testing contract and a dedicated `db-migration-verifier` pass remain mandatory before implementation is complete.
Depends on: this design's §1.2 `audit_log` definition, `00-steering/testing.md`, `00-steering/error-message-writing-guide.md`, `04` §10.4 (cold-tier archive destination, unimplemented).
Amends: §1.2 `audit_log` (`lib/db/schema/audit.ts`). No other table in this document changes.

### A. The defect being closed

The Security audit ledger does not store what module or severity an audited event belongs to. It infers both at read time by substring-matching the stored `entity_type` and `action` strings inside `getSystemAuditEvents` (`app/(authenticated)/settings/security/actions.ts:437-460`), and the inference ends in two catch-alls: `else → "Security & BYOD"` for module and `else → "info"` for severity. The failure mode is silence. An action name that no branch recognises is still displayed, still exportable, and still wrong — a floor stock event filed under Security, a destructive event shown as routine, with nothing anywhere indicating that classification did not actually happen. The heuristic also treats any action string containing `"error"` as `critical` (`actions.ts:455`), which is pattern-matching on vocabulary rather than on meaning.

Classification is a property of the event, decided by whoever defines the action, and therefore belongs in the row at write time. Because `01` owns the canonical schema and no feature spec may redefine it inline, the columns are defined here before any migration is written.

### B. Why the single write point is the table, not a TypeScript function

There are 21 `audit_log` write sites across the codebase producing 21 distinct action names, and they fall into two populations that do not share a code path.

Twelve are TypeScript: `lib/actions/receiving-discrepancies.ts:34` (`receiving_discrepancy_resolved`), `lib/actions/trading-pricing.ts:459` (`trading_price_override`), `lib/actions/withdrawals.ts:1822` (`pick_list_shortage_reported`), `app/(authenticated)/profile/actions.ts:372` (`profile_updated`) and `:432` (`auth_password_changed`), `app/(authenticated)/settings/general/actions.ts:83` (`general_settings_updated`), `app/(authenticated)/settings/security/actions.ts:105` (`security_policy_updated`), `:305` (`session_revoked`) and `:351` (`emergency_killswitch_executed`), `app/(authenticated)/settings/team/actions.ts:601` (`user_invited`) and `:704` (`invite_resent`), and `app/accept-invite/actions.ts:169` (`user_onboarded_and_activated`).

Nine are SQL, written from inside migration-defined functions and triggers and unreachable from any TypeScript helper: `0071` produces `dynamic_role_saved`, `dynamic_role_deactivated`, `user_roles_replaced`, `invite_cancelled`, and `user_reactivated`/`user_suspended` from a single `CASE` site; `0076` produces `expiry_policy_changed` and `expiry_recovery`; `0086` produces `scan_mode_changed` and `proof_requirement_changed`.

That split is the controlling constraint of this design. A TypeScript-only solution cannot reach nine of the producers, and a database-only solution gives no compile-time signal to the twelve that can be checked. The model below therefore has three pieces with one source of truth, and both enforcement mechanisms are required: the trigger is the only thing that reaches the SQL producers and anything added later outside the helper, and the helper is the only thing that makes an unclassified new action a compile error and keeps the classification visible at the call site. Neither alone closes S9.

### C. Amended `audit_log` and the new `audit_action_catalog`

Two `NOT NULL` enum columns are added to `audit_log`. The stored values are stable snake_case keys; display labels ("Floor & Stock", "Security & BYOD", "Unclassified") live in the read layer, so renaming a label is a code change and never a migration.

```typescript
import { pgTable, uuid, varchar, text, jsonb, timestamp, index, check, pgEnum } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const auditModuleEnum = pgEnum("audit_module", [
  "floor_stock",
  "financial_billing",
  "rbac_admin",
  "security_byod",
  "system_config",   // proposed 2026-12-11, see §D — needs Product Owner confirmation
  "unclassified",    // never seeded; the honest landing place for an unregistered action
]);

export const auditSeverityEnum = pgEnum("audit_severity", ["info", "warning", "critical"]);

export const auditLog = pgTable("audit_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  actorUserId: uuid("actor_user_id").notNull(),
  actorRole: varchar("actor_role", { length: 50 }).notNull(), // role snapshot at event time
  action: varchar("action", { length: 100 }).notNull(),
  entityType: varchar("entity_type", { length: 100 }).notNull(),
  entityId: uuid("entity_id").notNull(),
  // Added 2026-12-11 (S9): classification is stored at write time, never derived at read time.
  // Filled by the audit_log_classify() BEFORE INSERT trigger when the insert supplies NULL.
  auditModule: auditModuleEnum("audit_module").notNull(),
  auditSeverity: auditSeverityEnum("audit_severity").notNull(),
  beforeData: jsonb("before_data"),
  afterData: jsonb("after_data"),
  diffData: jsonb("diff_data"),
  // Canonical X-Correlation-Id from 04 §15.3: server-generated or validated UUID v4, max 64 chars.
  correlationId: varchar("correlation_id", { length: 64 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  entityIdx: index("audit_log_entity_idx").on(table.entityType, table.entityId),
  actorIdx: index("audit_log_actor_idx").on(table.actorUserId),
  correlationIdx: index("audit_log_correlation_idx").on(table.correlationId),
  // Added 2026-12-11: serve the ledger's module/severity filters server-side, newest first.
  moduleCreatedIdx: index("audit_log_module_created_idx").on(table.auditModule, table.createdAt.desc()),
  severityCreatedIdx: index("audit_log_severity_created_idx").on(table.auditSeverity, table.createdAt.desc()),
  // Added 2026-12-11: free-text search over the two text columns the ledger actually searches.
  actionTrgmIdx: index("audit_log_action_trgm_idx").using("gin", sql`${table.action} gin_trgm_ops`),
  entityTypeTrgmIdx: index("audit_log_entity_type_trgm_idx").using("gin", sql`${table.entityType} gin_trgm_ops`),
  payloadPresent: check(
    "audit_log_payload_present",
    sql`${table.beforeData} IS NOT NULL OR ${table.afterData} IS NOT NULL OR ${table.diffData} IS NOT NULL`,
  ),
}));
```

The catalog is the single source of truth for which action means what. It is a small, administrator-maintained reference table keyed by the action name, so adding an action is a seed row plus a matching entry in the TypeScript mirror — not a new branch in a read-time heuristic.

```typescript
export const auditActionCatalog = pgTable("audit_action_catalog", {
  action: varchar("action", { length: 100 }).primaryKey(),
  auditModule: auditModuleEnum("audit_module").notNull(),
  auditSeverity: auditSeverityEnum("audit_severity").notNull(),
  description: text("description").notNull(),
});
```

A `BEFORE INSERT` trigger `audit_log_classify()` on `audit_log` looks the incoming `NEW.action` up in `audit_action_catalog` and fills `audit_module` / `audit_severity` only when the insert supplied `NULL`. An insert that supplies both values keeps them, so the TypeScript helper's explicit classification is authoritative and the trigger is a backstop. **On a catalog miss the trigger writes `unclassified` / `info`** — it never substitutes a plausible-looking module. `unclassified` is a visible defect marker, and the point of the amendment is that an unregistered action becomes visible rather than quietly joining Security & BYOD. This single mechanism covers all nine SQL producers with zero edits to `0071`, `0076`, or `0086`.

The third piece is `lib/audit/record.ts`: a typed module exporting an `AUDIT_ACTIONS` const map — the catalog's TypeScript mirror — and a `recordAudit()` function whose `action` parameter type is keyed to that map, so writing an action name that is not in the catalog is a compile error rather than a row that silently lands in `unclassified`. The twelve TypeScript sites are migrated to `recordAudit()` and pass classification explicitly. The catalog values travel with the insert; the trigger confirms rather than supplies them.

### D. Proposed sixth module value: `system_config`

`general_settings_updated` and `security_policy_updated` fit none of the four module labels the current ledger offers. Filing configuration changes under `rbac_admin` misstates them as user/role administration, and filing them under `security_byod` reproduces exactly the mis-filing S9 is about — a catch-all absorbing events that simply have no home. A distinct `system_config` module states what these events are: changes to how the system is configured, by an administrator, affecting everyone.

This is a **recommendation requiring Product Owner confirmation**, because it changes what the ledger's module filter offers to users and therefore how the Security tab reads. If it is rejected, the two actions must be assigned to an existing module by explicit decision and recorded as such — not defaulted. Nothing else in this amendment depends on the outcome.

It goes forward as a recommendation rather than an open question: it was reviewed and endorsed during drafting on the ground that filing `general_settings_updated` under `rbac_admin` is S9 recurring in a new costume, which is the precise failure this amendment exists to stop. The confirmation still belongs to the Product Owner because it changes a user-visible filter.

### E. Severity rule

Severity describes the consequence of the event, not the vocabulary of its name.

- **`critical`** — the action removes access, voids or loses stock, or cannot be undone.
- **`warning`** — the action overrides a control, changes a policy, **or records a failed or denied attempt**.
- **`info`** — a routine recorded change that succeeded.

A recorded failure or denial is **never** `info`. The heuristic being replaced marked anything whose action string contained `"error"` as `critical` (`actions.ts:455`); none of the present 21 actions is a failure action, so the failure/denial clause is forward-looking — it governs the catalog entry for the first failure action added, and exists now so that the decision is already made when one appears.

### F. Catalog seed — all 21 current actions

| Action | Module | Severity | Producer |
|---|---|---|---|
| `user_invited` | `rbac_admin` | `info` | TS `settings/team/actions.ts:601` |
| `invite_resent` | `rbac_admin` | `info` | TS `settings/team/actions.ts:704` |
| `invite_cancelled` | `rbac_admin` | `info` | SQL `0071` |
| `user_onboarded_and_activated` | `rbac_admin` | `info` | TS `accept-invite/actions.ts:169` |
| `profile_updated` | `rbac_admin` | `info` | TS `profile/actions.ts:372` |
| `dynamic_role_saved` | `rbac_admin` | `critical` | SQL `0071` |
| `dynamic_role_deactivated` | `rbac_admin` | `critical` | SQL `0071` |
| `user_roles_replaced` | `rbac_admin` | `critical` | SQL `0071` |
| `user_reactivated` | `rbac_admin` | `info` | SQL `0071` (shared `CASE` site) |
| `user_suspended` | `rbac_admin` | `critical` | SQL `0071` (shared `CASE` site) |
| `auth_password_changed` | `security_byod` | `info` | TS `profile/actions.ts:432` (self-service only — see §F.2) |
| `admin_password_reset_initiated` | `security_byod` | `warning` | TS `settings/team/actions.ts:716` — see §F.2 |
| `session_revoked` | `security_byod` | `warning` | TS `settings/security/actions.ts:305` |
| `emergency_killswitch_executed` | `security_byod` | `critical` | TS `settings/security/actions.ts:351` |
| `general_settings_updated` | `system_config` | `info` | TS `settings/general/actions.ts:83` |
| `security_policy_updated` | `system_config` | `warning` | TS `settings/security/actions.ts:105` |
| `trading_price_override` | `financial_billing` | `warning` | TS `lib/actions/trading-pricing.ts:459` |
| `receiving_discrepancy_resolved` | `floor_stock` | `info` | TS `lib/actions/receiving-discrepancies.ts:34` |
| `pick_list_shortage_reported` | `floor_stock` | `warning` | TS `lib/actions/withdrawals.ts:1822` |
| `expiry_policy_changed` | `floor_stock` | `warning` | SQL `0076` |
| `expiry_recovery` | `floor_stock` | `critical` | SQL `0076` |
| `scan_mode_changed` | `floor_stock` | `warning` | SQL `0086` |
| `proof_requirement_changed` | `floor_stock` | `warning` | SQL `0086` |

Nothing is seeded `unclassified`. That value exists only as the landing place for an action that was never registered.

#### F.1 Assignments that are judgment calls, not facts

Three of these were raised as open and have since been **resolved by applying the §E rule rather than by preference**. They are recorded here with their reasoning so the decision is auditable, not so it is reopened:

1. **`dynamic_role_saved` → `critical`** (was proposed `warning`). §E puts "removes access" at `critical`, and editing a role's permission set removes access from every user holding that role simultaneously. It has the widest blast radius of any action in the catalog. That the edit is itself revertible does not make its effect reversible for work already blocked or data already exposed in the interval.
2. **`scan_mode_changed` → `warning`** (was proposed `info`). §E puts "changes a policy" at `warning`, and altering what proof the floor must capture is exactly that. The earlier `info` reading treated it as item-level configuration, which understates it.
3. **`auth_password_changed` stays `info`** — and the question behind it turned out to expose a real defect, recorded in §F.2.
4. **The `system_config` module value** remains the one open item in this section. See §D.

#### F.2 `auth_password_changed` covers only self-service, and the administrator path is mis-audited

The question raised against this row was whether one action name covers both a self-service password change and an administrator resetting another account's credential — because those are different events and averaging them into one severity would dilute the tier until nobody reads it. They are indeed different events, and the answer is worse than an averaging problem.

`auth_password_changed` is written at `app/(authenticated)/profile/actions.ts:432` with `actorUserId` set to the acting user's own id and `actorRole` hardcoded to `"user"`, immediately after `supabase.auth.updateUser({ password })`. It is **self-service only**, so `info` is correct for it: a person deliberately changing their own password is a routine expected event.

The administrator path is `resendInvite` in `app/(authenticated)/settings/team/actions.ts`. When the target account's email is already confirmed, it calls `serviceClient.auth.resetPasswordForEmail(...)` (`:682`) — a genuine credential-reset mechanism for an existing, active account — and then writes an audit row with **`action: "invite_resent"`** (`:704`). So an administrator initiating a credential reset against another user's live account is recorded under an action name that says an invitation was re-sent, and `invite_resent` is seeded `rbac_admin` / `info`.

This is the same defect class S9 exists to close, reached from the other direction: S9 is a correct action name landing in the wrong module because classification was guessed at read time, and this is a *wrong action name* that no classification scheme can rescue, because the catalog can only ever be as truthful as the string the producer writes. A classification column fixes derivation; it cannot fix a producer that misnames its own event.

The amendment therefore seeds a 22nd action, **`admin_password_reset_initiated`** (`security_byod` / `warning`).

**Resolved 2026-12-12: the producer now exists.** `resendInvite` derives `isCredentialReset` from `email_confirmed_at` once and uses it for both the Supabase and Resend branches, writing `action: isCredentialReset ? "admin_password_reset_initiated" : "invite_resent"` (`settings/team/actions.ts:716`) with `credentialReset` in `diffData`. Covered by `app/(authenticated)/settings/team/__tests__/resend-invite-audit.test.ts`, confirmed to fail against the pre-fix action name and pass after it.

Two consequences for the rest of this amendment. The parity test's named exception for this row (§L) **is no longer required and must not be carried** — it was written to self-expire on exactly this event, and keeping it now would convert a temporary, visible gap into a permanent hole in the one test that guarantees the catalog has no holes. And the severity is unchanged: only the action name moved, because the classification columns do not exist until this amendment is signed off.

The naming fix is therefore done; the classification of the action it produces still waits on sign-off like everything else here.

### G. Backfill, and a recorded exception to audit immutability

Both columns are `NOT NULL`, so existing rows must be classified before the constraint applies. The migration performs one `UPDATE` joining `audit_action_catalog` on `action`, in the same migration and before `SET NOT NULL`, so no NULL window ever exists. Rows whose `action` has no catalog match become `unclassified` / `info` by the same rule the trigger uses.

The backfill has a known silent-failure mode that the migration must convert into a loud one. `audit_log` is `ENABLE` + `FORCE ROW LEVEL SECURITY` (`0008_rls_policies.sql:588-596`) with exactly one SELECT policy (`audit_log_select_admin`, gated on `has_permission('audit_log','read','global')`), only a SELECT grant to `authenticated` (`0008:946`), the two narrowly-scoped INSERT policies added by `0093_audit_log_insert_policies_narrowed.sql`, and **no UPDATE policy, no UPDATE grant, and no immutability trigger**. Immutability is enforced entirely by the absence of a policy under FORCE RLS. The consequence is that a plain `UPDATE` run by a non-bypassing role affects **zero rows and raises no error**. A backfill that silently did nothing would leave `SET NOT NULL` to fail later, or worse, succeed on an empty table and ship a half-classified ledger.

One precision, so a later reader does not over-apply this. The silent zero-row outcome needs a role that **holds the UPDATE grant and is subject to RLS** — in practice the table owner under `FORCE ROW LEVEL SECURITY`. The other two cases behave differently: `authenticated` holds no UPDATE grant at all (`0008:946` grants `SELECT` only) and gets a hard permission error, while a superuser or a `BYPASSRLS` role ignores RLS entirely and the `UPDATE` simply succeeds. Which of the three occurs depends on the role the migration runner connects as, which is environment configuration rather than anything this file controls. That is the argument for the two safeguards below rather than against them: they collapse all three outcomes into either a verified success or a loud failure, and they do so without the migration needing to know which role it is running as.

The migration must therefore do two things:

1. Run the `UPDATE` with row security explicitly disabled — `SET LOCAL row_security = off` — which **errors** for a role lacking the privilege instead of silently updating nothing.
2. Capture the affected row count and compare it against the pre-count of `audit_log`, raising an exception on any mismatch so the migration aborts rather than completing partially.

This one-time migration `UPDATE` is a **deliberate, recorded exception to `audit_log`'s immutability contract**. It is acceptable because it adds classification to existing rows and alters no existing column — no actor, action, entity, payload, correlation id, or timestamp is touched — and because no equivalent UPDATE path is granted to any runtime role before, during, or after the migration. No UPDATE policy is created and no UPDATE grant is issued; the exception lives and dies inside the migration transaction. The revision-log entry for 2026-12-11 records this exception explicitly.

### H. Cold tier

No archived `audit_log` rows exist. The hot/cold tiering described in §1.2 and in the 2026-08-09 retention revision is policy that has not been implemented — there is no archive-and-verify job anywhere in `lib`, `app`, `supabase`, or `scripts`. The backfill therefore reaches every audit row in existence by construction, and there is no archived copy whose schema could diverge from the live table.

That will not stay true. When the archive-and-verify job is built, its output format must carry a **schema-version marker**, because this amendment establishes that the live table's column set can change inside a permanent-retention window: an archive written before 2026-12-11 would have no classification columns and an archive written after would have two, and a reader with no version marker cannot tell those apart from a corrupt record.

### I. Read path

The substring derivation in `getSystemAuditEvents` (`actions.ts:437-460`) is **deleted, not retained as a fallback**. After the backfill no row lacks a classification, and a fallback that still substring-matches would re-introduce the same mis-filing for exactly the rows the amendment exists to catch. The server action reads `audit_module` and `audit_severity` as stored and maps the snake_case keys to display labels.

`SystemAuditEvent["module"]` (`actions.ts:41`) widens from its four-label union to every module value, Unclassified included, and the ledger's module filter must offer an **Unclassified** option. Correct storage alone does not close S9 — an unregistered action must also be *findable*, or the defect is merely moved from the display to the filter.

### J. Indexes and the search-term floor

Module and severity filtering is served by `(audit_module, created_at DESC)` and `(audit_severity, created_at DESC)`, which match the ledger's newest-first ordering and let the filtering move off the client.

Free-text search in the ledger (`components/settings/SecuritySettingsView.tsx:187-198`) covers four fields, and they need different treatment:

- `action` and `entity_type` are substring-searched and are served by GIN trigram indexes. This requires `pg_trgm`, created into the `extensions` schema following the one existing extension precedent in this repo, `CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA extensions` in `0032`.
- `correlation_id` and `entity_id` are searched by prefix only (first 8 characters are displayed) and are already served by `audit_log_correlation_idx` and the primary key. No new index.
- Actor is matched on `user_profiles.display_name` through the join, against a small table. No new index.

Trigram indexes do not serve patterns shorter than three characters. The server action must therefore **reject a search term under three characters** rather than fall back to a sequential scan over a table that is retained permanently and only grows. The rejection is a validation state per `00-steering/error-message-writing-guide.md` — it names the field and the correction needed, preserves the entered value, and does not clear the other filters. It is not an error state and not an empty-results state, both of which would misdescribe what happened.

### K. Offline behavior

This amendment adds no user action, so no new action needs tiering. Audit writes are server- and database-side and occur in the same transaction as the mutation they record; each inherits the Tier classification of the owning command already assigned in `03-offline-mode-and-client-storage` §5.1, and nothing here changes any of those assignments. The Security audit ledger read and its CSV export are **Tier 2, online-only**: they query a server-side table gated on `audit_log.read` and are never cached, queued, or served from the offline store.

### L. Testing contract

Per `00-steering/testing.md`:

- **Unit (Vitest)** — a parity test asserting that the `AUDIT_ACTIONS` TypeScript map and the seeded SQL catalog are identical **in both directions** (no TS entry missing from the seed, no seed row missing from TS), and additionally asserting that **no seeded catalog row carries `unclassified`**, so a hole cannot ship inside the seed itself. No exceptions, and deliberately no mechanism for one. An earlier draft of this amendment carried a named allowlist entry for `admin_password_reset_initiated`, which was seeded before its producer existed; `resendInvite` was corrected on 2026-12-12 (§F.2) and the exception expired as designed, so the test asserts full parity with nothing excused. A general "producerless rows are fine" escape hatch must not be added in its place — it would defeat the only check that guarantees the catalog has no holes.
- **Integration against real Postgres** — four cases: (1) a row inserted with NULL classification is filled from the catalog by `audit_log_classify()`; (2) an action absent from the catalog lands in `unclassified` / `info`; (3) the backfill's row-count assertion aborts the migration on a deliberately induced mismatch; (4) no runtime role gains an UPDATE path to `audit_log` — attempted UPDATE by `authenticated` and by each application role still affects zero rows or is refused, after the migration as before it.
- **E2E (Playwright)** — the ledger's module filter offers Unclassified and returns the unregistered-action row; a two-character search term shows the validation message and does not run a query.
- **Manual QA** — not required.

### Amendment sign-off

- [x] Technical Lead: Andj ("we both approve"), 2026-12-12.
- [x] Product/Operations Lead: Lauren ("we both approve"), 2026-12-12.

## Versioned policy documents and acknowledgments — 2026-12-16

This amendment adds the canonical model consumed by `15-ai-chatbot` and
`21-user-profile-and-settings`:

- `policy_document_versions`: immutable published rows with `id`, `document_type`
  (`terms`, `privacy_notice`, `ai_disclosure`), `required_action`, `version`, `effective_at`,
  `content_markdown`, optional `content_source_url` to the matching
  organization-hosted copy, `content_sha256`, `published_at`, and nullable
  `published_by` (null only for the migration-seeded baseline notice approved
  and recorded in the revision log).
- `policy_document_current_versions`: one current version reference per
  `document_type`; changing the pointer does not mutate a published version.
- `user_policy_acceptances`: append-only events with `id`, `user_id`,
  `policy_document_version_id`, `action` (`accepted`, `acknowledged`, or
  `consented`, according to the approved document semantics),
  `context` (`invitation_setup` or `ai_first_use`), `accepted_at`, and a
  per-user/version/context idempotency constraint. No IP/device fields.

`user_id` references `user_profiles.id`. Runtime application roles have no
update/delete path for published versions or acceptance events. Publication
must verify the SHA-256 of the exact body and atomically move the current
pointer. If the approved current document or verified hash is missing, the
consumer fails closed. On 2026-12-16 the Product Owner approved the existing
`audit_log` permanent tiered-retention policy for published versions and
acceptance events: retain permanently, keep three years hot in Supabase, then
archive off-platform and verify the archive hash before removing the Supabase
copy. Direct deletion remains prohibited; a separately reviewed archival
process must prove off-platform verification before any authorized hot-copy
purge, and records remain hot until that process exists. Self-read is available
through RLS; administrative reads, bulk export, correction, and user-facing
deletion remain disabled pending a separate approved access/legal policy.
## Approved amendment — pallet allocation authority and reconciliation (2026-12-20)

The production schema has both a richer `pallet_pick_allocations` relation and a later `pick_list_pallet_allocations` relation. Use `pallet_pick_allocations` as the one canonical allocation relation because the approved short recovery, damage/inspection, cancellation reconciliation, and `pallet_allocation_movements` structures already target it. The canonical outbound chain is `outbound_pallet_manifests` → `outbound_pallet_manifest_lines` / `outbound_pallet_manifest_sources` → `outbound_pallet_observations` and observation events. Reconcile manifest foreign keys and server actions to that chain. Preserve `pick_list_pallet_allocations`, `dispatch_pallet_manifests`, and `dispatch_pallet_contents` as legacy parallel relations until a controlled migration proves there are no rows/references and removes them; do not query or mutate both sets as peer authorities.

Outbound pallet physical checks append `outbound_pallet_observations` per manifest item/lot and compare exact expected versus observed cartons and base units. All rows must match, with an operator and timestamp, before manifest verification. The final dispatch command locks pick list, allocation, manifest, observations, source pallet contents, and lot-location balances; it verifies quantity conservation, current source/lot/location state, approvals, expiry, and exactly-once idempotency before consuming reservations and inserting immutable pick transactions. Any mismatch rolls back the complete operation.

Pause is a lifecycle metadata state carried by existing `pick_lists` pause columns, separate from the pick-list enum. Every pick, pack, attestation, verification, and dispatch mutation checks the pause metadata under lock. Resume clears the pause only after revalidation succeeds. Cancellation after physical work uses the existing recount/reconciliation tables and independent supervisor review; reservation release is atomic with posting the approved reconciliation.

Approval: Product Owner User; second approver System standing approval convention, 2026-12-20.

## Approved amendment — source-specific outbound discrepancy evidence (2026-12-21)

Add `outbound_pallet_discrepancies` with FKs to `outbound_pallet_manifest_lines` and `outbound_pallet_manifest_sources`, plus the exact `pallet_pick_allocation_id`. Store frozen allocation source pallet, pallet content, and source location IDs; expected/observed cartons and base quantity; condition; lifecycle status; current count actor/time/reason; independent approval actor/time/reason; idempotency request ID; version; and timestamps. Add `outbound_pallet_discrepancy_events` as append-only evidence of open, recount, approval/rejection, and resolution transitions.

Constraints and database guards enforce manifest-line/source/allocation ownership, snapshot identity, nonnegative values, carton/SPQ conservation, immutable source linkage, and status transitions. RLS is default-deny: pick/dispatch read capabilities may read scoped cases; dispatch execution may record a physical observation/recount; `pick_recovery.approve` may record an independent decision. Only the transaction-bound recovery command may resolve a case after locking and validating all source, allocation, reservation, and alternate records. Discrepancy evidence is not a second quantity ledger; only the approved resolver changes pallet content and reservation quantities and records the corresponding inventory transaction/audit evidence.

Approval: Product Owner User; second approver System standing approval convention, 2026-12-21.

// `item_categories` & `items` — specs/01-core-data-model/design.md §1.2
import { pgTable, uuid, varchar, text, integer, decimal, boolean, timestamp, check, primaryKey, unique } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { flowTypeEnum, vmiMovementCategoryEnum, withdrawalPackPolicyEnum } from "./enums";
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
  code: varchar("code", { length: 100 }).notNull().unique(), // Dyna-Serv Item Code / SKU
  supplierItemCode: varchar("supplier_item_code", { length: 100 }), // Supplier Item Code
  customerItemCode: varchar("customer_item_code", { length: 100 }), // Customer Item Code
  dsgcItemNumber: varchar("dsgc_item_number", { length: 100 }), // DSGC Item Number
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  barcode: varchar("barcode", { length: 100 }).notNull().unique(),
  itemType: varchar("item_type", { length: 50 }).default("standard").notNull(), // Type (raw_material, packaging, etc.)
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
  expiryPolicy: text("expiry_policy").$type<"block_release" | "allow_with_acknowledgement">().default("block_release").notNull(),
  expiryPolicyVersion: integer("expiry_policy_version").default(1).notNull(),
  // 0086: immutable receiving-history snapshot source. The value is copied
  // to receiving_lot_groups at commit time, never read from the client.
  scanMode: text("scan_mode").$type<"pallet" | "carton">().default("pallet").notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  // VMI movement classification (fg/raw_material/for_process/reject/re_inspect).
  // Nullable — not every item is VMI-classified; "Uncategorized" bucket when
  // absent. specs/01-core-data-model/design.md §1.2 amendment (2026-08-19),
  // specs/12-vmi-billing/tasks.md B.11. Distinct from the pre-existing
  // free-text itemType column (not a repurposing of it).
  vmiMovementCategory: vmiMovementCategoryEnum("vmi_movement_category"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => ({
  // Req 2.2: spq > 0 and volume_cbm > 0
  spqPositive: check("items_spq_positive", sql`${table.spq} > 0`),
  volumeCbmPositive: check("items_volume_cbm_positive", sql`${table.volumeCbm} > 0`),
  expiryPolicyValid: check("items_expiry_policy_valid", sql`${table.expiryPolicy} IN ('block_release', 'allow_with_acknowledgement')`),
  expiryPolicyVersionPositive: check("items_expiry_policy_version_positive", sql`${table.expiryPolicyVersion} > 0`),
  scanModeValid: check("items_scan_mode_valid", sql`${table.scanMode} IN ('pallet', 'carton')`),
}));

export const itemWithdrawalPackPolicies = pgTable("item_withdrawal_pack_policies", {
  itemId: uuid("item_id").references(() => items.id, { onDelete: "cascade" }).notNull(),
  flowType: flowTypeEnum("flow_type").notNull(),
  policy: withdrawalPackPolicyEnum("policy").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  itemModelPk: primaryKey({ columns: [table.itemId, table.flowType], name: "item_withdrawal_pack_policies_pkey" }),
}));

// Canonical item-to-organization mapping. default_supplier_party_id remains a
// legacy supplier reference and must not be treated as item ownership.
export const itemOrganizationLinks = pgTable("item_organization_links", {
  itemId: uuid("item_id").references(() => items.id, { onDelete: "cascade" }).notNull(),
  partyId: uuid("party_id").references(() => parties.id, { onDelete: "restrict" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.itemId, table.partyId], name: "item_organization_links_pkey" }),
  unique("item_organization_links_item_unique").on(table.itemId),
]);

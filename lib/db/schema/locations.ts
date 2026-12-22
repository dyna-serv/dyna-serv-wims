// `locations` — specs/01-core-data-model/design.md §1.2
import { check, pgTable, uuid, varchar, decimal, boolean, integer, numeric, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { locationTypeEnum } from "./enums";

export const locations = pgTable("locations", {
  id: uuid("id").primaryKey().defaultRandom(),
  zone: varchar("zone", { length: 50 }).notNull(),
  rack: varchar("rack", { length: 50 }),
  level: varchar("level", { length: 50 }),
  position: varchar("position", { length: 50 }),
  label: varchar("label", { length: 100 }).unique(), // Storage only: free text, 1-100 chars, unique case-insensitively (0078)
  locationType: locationTypeEnum("location_type").default("storage").notNull(),
  maxCbmCapacity: decimal("max_cbm_capacity", { precision: 10, scale: 4 }),
  maxPalletCount: integer("max_pallet_count").default(1).notNull(),
  maxWeightKg: numeric("max_weight_kg", { precision: 10, scale: 3 }),
  stackingAllowed: boolean("stacking_allowed").default(false).notNull(),
  maxStackHeightCm: numeric("max_stack_height_cm", { precision: 10, scale: 2 }),
  pickSequence: integer("pick_sequence"), // explicit allocation order; null for rcv/hold (0078)
  lengthCm: numeric("length_cm"),
  widthCm: numeric("width_cm"),
  heightCm: numeric("height_cm"),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  zoneAllowed: check("locations_zone_allowed", sql`btrim(${table.zone}) <> ''`),
  conditionalFields: check(
    "locations_zone_fields_valid",
    sql`(
      (${table.label} is null or btrim(${table.label}) <> '')
      and (${table.maxCbmCapacity} is null or ${table.maxCbmCapacity} > 0)
      and (${table.locationType} <> 'storage'
        or (${table.label} is not null and ${table.maxCbmCapacity} is not null))
    )`,
  ),
  labelLowerUnique: uniqueIndex("locations_label_lower_unique").on(sql`lower(${table.label})`),
}));

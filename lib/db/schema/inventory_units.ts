import { check, index, integer, pgTable, text, timestamp, unique, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { pallets } from "./pallets";
import { wrrItems } from "./wrr";
import { lots } from "./lots";
import { locations } from "./locations";
import { pickListItems } from "./pick_lists";
import { migrationBatches } from "./migrations";

/** One durable row per physical carton/box QR. Aggregate stock remains in lot_location_balances. */
export const inventoryUnits = pgTable("inventory_units", {
  id: uuid("id").primaryKey().defaultRandom(),
  unitId: uuid("unit_id").notNull().unique(),
  // Stable human-readable identity for the physical carton. The UUID remains
  // the internal unit identity used by existing exact-pick code.
  cartonId: varchar("carton_id", { length: 80 }).notNull().unique(),
  unitIndex: integer("unit_index").notNull(),
  wrrItemId: uuid("wrr_item_id").references(() => wrrItems.id),
  migrationBatchId: uuid("migration_batch_id").references(() => migrationBatches.id),
  // 0081: pallet link. Both-or-neither; carton_id = pallets.pallet_id || '-' || lpad(position, 3, '0')
  // when linked (enforced by trigger, rejected not rewritten). NULL for legacy units.
  palletRef: uuid("pallet_ref").references(() => pallets.id, { onDelete: "restrict" }),
  palletPosition: integer("pallet_position"),
  // Current physical pallet/tote; palletRef remains immutable receipt provenance.
  currentHandlingUnitRef: uuid("current_handling_unit_ref").references(() => pallets.id, { onDelete: "restrict" }),
  lotId: uuid("lot_id").references(() => lots.id).notNull(),
  locationId: uuid("location_id").references(() => locations.id).notNull(),
  status: varchar("status", { length: 20 }).default("available").notNull(),
  pickListItemId: uuid("pick_list_item_id").references(() => pickListItems.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  uniqueLineIndex: unique("inventory_units_wrr_item_index_unique").on(table.wrrItemId, table.unitIndex),
  sourceLookup: index("inventory_units_source_idx").on(table.lotId, table.locationId, table.status),
  pickLineLookup: index("inventory_units_pick_list_item_idx").on(table.pickListItemId),
  migrationLookup: index("inventory_units_migration_batch_idx").on(table.migrationBatchId, table.lotId),
  migrationUnitIndex: unique("inventory_units_migration_index_unique").on(table.migrationBatchId, table.lotId, table.unitIndex),
  palletPositionUnique: uniqueIndex("inventory_units_pallet_position_unique").on(table.palletRef, table.palletPosition)
    .where(sql`${table.palletRef} IS NOT NULL AND ${table.palletPosition} IS NOT NULL`),
  palletPositionPositive: check("inventory_units_pallet_position_positive", sql`${table.palletPosition} IS NULL OR ${table.palletPosition} > 0`),
  palletLinkBothOrNeither: check("inventory_units_pallet_link_both_or_neither", sql`(${table.palletRef} IS NULL) = (${table.palletPosition} IS NULL)`),
  currentHandlingUnitLookup: index("inventory_units_current_handling_unit_idx")
    .on(table.currentHandlingUnitRef, table.status)
    .where(sql`${table.currentHandlingUnitRef} IS NOT NULL`),
}));

/** Immutable lifecycle events for a physical carton. */
export const cartonStatusHistory = pgTable("carton_status_history", {
  id: uuid("id").primaryKey().defaultRandom(),
  inventoryUnitId: uuid("inventory_unit_id").references(() => inventoryUnits.id).notNull(),
  cartonId: varchar("carton_id", { length: 80 }).notNull(),
  previousStatus: varchar("previous_status", { length: 30 }),
  newStatus: varchar("new_status", { length: 30 }).notNull(),
  previousQuantity: integer("previous_quantity"),
  newQuantity: integer("new_quantity"),
  locationId: uuid("location_id").references(() => locations.id),
  sourceTransactionId: uuid("source_transaction_id"),
  changedByUserId: uuid("changed_by_user_id").notNull(),
  reason: varchar("reason", { length: 500 }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  cartonTimeline: index("carton_status_history_carton_timeline_idx").on(table.cartonId, table.createdAt),
  inventoryUnitTimeline: index("carton_status_history_unit_timeline_idx").on(table.inventoryUnitId, table.createdAt),
}));

export const cartonBreakoutReasons = ["pick", "inspection_sample", "damaged", "supervisor_check", "withdrawal"] as const;

/** Append-only record of a carton taken out of its pallet (0081). */
export const cartonBreakoutEvents = pgTable("carton_breakout_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  inventoryUnitId: uuid("inventory_unit_id").references(() => inventoryUnits.id, { onDelete: "restrict" }).notNull(),
  cartonId: varchar("carton_id", { length: 80 }).notNull(),
  palletRef: uuid("pallet_ref").references(() => pallets.id, { onDelete: "restrict" }),
  fromLocationId: uuid("from_location_id").references(() => locations.id, { onDelete: "restrict" }).notNull(),
  toLocationId: uuid("to_location_id").references(() => locations.id, { onDelete: "restrict" }),
  reason: text("reason").$type<(typeof cartonBreakoutReasons)[number]>().notNull(),
  sourceRefType: text("source_ref_type"),
  sourceRefId: uuid("source_ref_id"),
  // Server-attributed: DB default auth.uid(); INSERT policy requires performed_by_user_id = auth.uid().
  performedByUserId: uuid("performed_by_user_id").notNull().default(sql`auth.uid()`),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  reasonValid: check("carton_breakout_events_reason_check", sql`${table.reason} IN ('pick', 'inspection_sample', 'damaged', 'supervisor_check', 'withdrawal')`),
  unitTimeline: index("carton_breakout_events_unit_idx").on(table.inventoryUnitId, table.createdAt),
  cartonTimeline: index("carton_breakout_events_carton_idx").on(table.cartonId, table.createdAt),
}));

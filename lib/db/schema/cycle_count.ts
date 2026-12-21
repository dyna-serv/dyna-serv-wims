import { index, integer, pgTable, timestamp, unique, uniqueIndex, uuid, varchar, text } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { locations } from "./locations";
import { items } from "./items";
import { lots } from "./lots";
import { lotLocationBalances } from "./lot_location_balances";
import { palletLocationAllocations } from "./pallet_allocations";
import { palletContents } from "./mixed_pallet_receiving";
import { pallets } from "./pallets";
import { userProfiles } from "./rbac";

export const cycleCountSessions = pgTable("cycle_count_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  countNumber: varchar("count_number", { length: 50 }).notNull().unique(),
  locationId: uuid("location_id").references(() => locations.id).notNull(),
  status: varchar("status", { length: 20 }).notNull().default("counting"),
  snapshotAt: timestamp("snapshot_at", { withTimezone: true }).defaultNow().notNull(),
  createdByUserId: uuid("created_by_user_id").notNull(),
  submittedByUserId: uuid("submitted_by_user_id"),
  approvedByUserId: uuid("approved_by_user_id"),
  postedByUserId: uuid("posted_by_user_id"),
  // Optional link used by the approved post-pick source recount workflow.
  pickListId: uuid("pick_list_id"),
  pickAllocationId: uuid("pick_allocation_id"),
  rejectionReason: text("rejection_reason"),
  version: integer("version").notNull().default(1),
  idempotencyKey: varchar("idempotency_key", { length: 120 }).notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  locationStatusIdx: index("cycle_count_sessions_location_status_idx").on(table.locationId, table.status),
}));

export const cycleCountLines = pgTable("cycle_count_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  sessionId: uuid("session_id").references(() => cycleCountSessions.id, { onDelete: "cascade" }).notNull(),
  balanceId: uuid("balance_id").references(() => lotLocationBalances.id).notNull(),
  itemId: uuid("item_id").references(() => items.id).notNull(),
  lotId: uuid("lot_id").references(() => lots.id).notNull(),
  locationId: uuid("location_id").references(() => locations.id).notNull(),
  sourcePalletId: uuid("source_pallet_id").references(() => pallets.id, { onDelete: "restrict" }),
  lineKind: varchar("line_kind", { length: 20 }).notNull().default("loose"),
  palletLocationAllocationId: uuid("pallet_location_allocation_id").references(() => palletLocationAllocations.id, { onDelete: "restrict" }),
  palletContentId: uuid("pallet_content_id").references(() => palletContents.id, { onDelete: "restrict" }),
  systemCartons: integer("system_cartons"),
  countedCartons: integer("counted_cartons"),
  spqSnapshot: integer("spq_snapshot"),
  systemQty: integer("system_qty").notNull(),
  countedQty: integer("counted_qty"),
  variance: integer("variance"),
  balanceVersion: integer("balance_version").notNull(),
  status: varchar("status", { length: 20 }).notNull().default("uncounted"),
  countedByUserId: uuid("counted_by_user_id"),
  countedAt: timestamp("counted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  sessionStatusIdx: index("cycle_count_lines_session_status_idx").on(table.sessionId, table.status),
  sessionPalletUnique: uniqueIndex("cycle_count_lines_session_pallet_allocation_unique").on(table.sessionId, table.palletLocationAllocationId).where(sql`${table.palletLocationAllocationId} IS NOT NULL`),
  sessionLooseUnique: uniqueIndex("cycle_count_lines_session_loose_balance_unique").on(table.sessionId, table.balanceId).where(sql`${table.lineKind} = 'loose'`),
  sessionContentUnique: uniqueIndex("cycle_count_lines_session_pallet_content_unique").on(table.sessionId, table.palletContentId, table.locationId).where(sql`${table.palletContentId} IS NOT NULL`),
}));

export const palletCountAdjustments = pgTable("pallet_count_adjustments", {
  id: uuid("id").primaryKey().defaultRandom(),
  cycleCountLineId: uuid("cycle_count_line_id").references(() => cycleCountLines.id, { onDelete: "restrict" }).notNull(),
  cycleCountSessionId: uuid("cycle_count_session_id").references(() => cycleCountSessions.id, { onDelete: "restrict" }).notNull(),
  palletLocationAllocationId: uuid("pallet_location_allocation_id").references(() => palletLocationAllocations.id, { onDelete: "restrict" }).notNull(),
  palletContentId: uuid("pallet_content_id").references(() => palletContents.id, { onDelete: "restrict" }).notNull(),
  palletId: uuid("pallet_id").references(() => pallets.id, { onDelete: "restrict" }).notNull(),
  locationId: uuid("location_id").references(() => locations.id, { onDelete: "restrict" }).notNull(),
  cartonsDelta: integer("cartons_delta").notNull(),
  quantityDelta: integer("quantity_delta").notNull(),
  spqSnapshot: integer("spq_snapshot").notNull(),
  actorUserId: uuid("actor_user_id").references(() => userProfiles.id, { onDelete: "restrict" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  oneAdjustmentPerCountLine: unique("pallet_count_adjustments_cycle_count_line_id_key").on(table.cycleCountLineId),
  palletLocationIdx: index("pallet_count_adjustments_pallet_location_idx").on(table.palletId, table.locationId, table.createdAt),
  contentLocationIdx: index("pallet_count_adjustments_content_location_idx").on(table.palletContentId, table.locationId),
}));

export const cycleCountEvents = pgTable("cycle_count_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  sessionId: uuid("session_id").references(() => cycleCountSessions.id, { onDelete: "cascade" }).notNull(),
  lineId: uuid("line_id").references(() => cycleCountLines.id, { onDelete: "cascade" }),
  eventType: varchar("event_type", { length: 30 }).notNull(),
  rawValue: text("raw_value"),
  countedQty: integer("counted_qty"),
  note: text("note"),
  actorUserId: uuid("actor_user_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  sessionCreatedIdx: index("cycle_count_events_session_created_idx").on(table.sessionId, table.createdAt),
}));

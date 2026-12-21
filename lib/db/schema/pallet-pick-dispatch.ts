import { check, index, integer, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { userProfiles } from "./rbac";
import { pickListItems, pickLists } from "./pick_lists";
import { items } from "./items";
import { lots } from "./lots";
import { locations } from "./locations";
import { pallets } from "./pallets";

export const palletPickAllocationStatuses = ["reserved", "partially_picked", "picked", "short", "released", "dispatched"] as const;
export type PalletPickAllocationStatus = (typeof palletPickAllocationStatuses)[number];

export const pickListPalletAllocations = pgTable("pick_list_pallet_allocations", {
  id: uuid("id").primaryKey().defaultRandom(),
  pickListItemId: uuid("pick_list_item_id").references(() => pickListItems.id, { onDelete: "restrict" }).notNull(),
  itemId: uuid("item_id").references(() => items.id, { onDelete: "restrict" }).notNull(),
  lotId: uuid("lot_id").references(() => lots.id, { onDelete: "restrict" }).notNull(),
  locationId: uuid("location_id").references(() => locations.id, { onDelete: "restrict" }).notNull(),
  sourcePalletId: uuid("source_pallet_id").references(() => pallets.id, { onDelete: "restrict" }).notNull(),
  allocatedQty: integer("allocated_qty").notNull(),
  cartonCount: integer("carton_count").notNull(),
  spqSnapshot: integer("spq_snapshot").notNull(),
  pickedQty: integer("picked_qty").notNull().default(0),
  status: text("status").$type<PalletPickAllocationStatus>().notNull().default("reserved"),
  alternateReason: text("alternate_reason"),
  approvalRequestId: uuid("approval_request_id"),
  version: integer("version").notNull().default(1),
  createdBy: uuid("created_by").references(() => userProfiles.id).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  positiveQty: check("pick_list_pallet_allocations_positive_qty", sql`${table.allocatedQty} > 0 AND ${table.cartonCount} > 0 AND ${table.spqSnapshot} > 0`),
  pickedWithin: check("pick_list_pallet_allocations_picked_within", sql`${table.pickedQty} >= 0 AND ${table.pickedQty} <= ${table.allocatedQty}`),
  versionPositive: check("pick_list_pallet_allocations_version_positive", sql`${table.version} > 0`),
  statusCheck: check("pick_list_pallet_allocations_status_check", sql`${table.status} IN ('reserved','partially_picked','picked','short','released','dispatched')`),
  lineSourceUnique: unique("pick_list_pallet_allocations_line_source_unique").on(table.pickListItemId, table.sourcePalletId, table.lotId, table.locationId),
  activeSourceIdx: index("pick_list_pallet_allocations_active_source_idx").on(table.sourcePalletId, table.lotId, table.locationId),
  lineIdx: index("pick_list_pallet_allocations_line_idx").on(table.pickListItemId, table.status),
}));

export const dispatchPalletManifests = pgTable("dispatch_pallet_manifests", {
  id: uuid("id").primaryKey().defaultRandom(),
  pickListId: uuid("pick_list_id").references(() => pickLists.id, { onDelete: "restrict" }).notNull(),
  palletId: uuid("pallet_id").references(() => pallets.id, { onDelete: "restrict" }).notNull().unique(),
  status: text("status").$type<"staged" | "verified" | "dispatched" | "void">().notNull().default("staged"),
  clientRequestId: uuid("client_request_id").notNull().unique(),
  createdBy: uuid("created_by").references(() => userProfiles.id).notNull(),
  dispatchedBy: uuid("dispatched_by").references(() => userProfiles.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
}, (table) => ({
  statusCheck: check("dispatch_pallet_manifests_status_check", sql`${table.status} IN ('staged','verified','dispatched','void')`),
  pickListIdx: index("dispatch_pallet_manifests_pick_list_idx").on(table.pickListId, table.status, table.createdAt),
}));

export const dispatchPalletContents = pgTable("dispatch_pallet_contents", {
  id: uuid("id").primaryKey().defaultRandom(),
  manifestId: uuid("manifest_id").references(() => dispatchPalletManifests.id, { onDelete: "restrict" }).notNull(),
  allocationId: uuid("allocation_id").references(() => pickListPalletAllocations.id, { onDelete: "restrict" }).notNull(),
  pickListItemId: uuid("pick_list_item_id").references(() => pickListItems.id, { onDelete: "restrict" }).notNull(),
  sourcePalletId: uuid("source_pallet_id").references(() => pallets.id, { onDelete: "restrict" }).notNull(),
  itemId: uuid("item_id").references(() => items.id, { onDelete: "restrict" }).notNull(),
  lotId: uuid("lot_id").references(() => lots.id, { onDelete: "restrict" }).notNull(),
  sourceLocationId: uuid("source_location_id").references(() => locations.id, { onDelete: "restrict" }).notNull(),
  cartonCount: integer("carton_count").notNull(),
  quantity: integer("quantity").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  positiveQty: check("dispatch_pallet_contents_positive_qty", sql`${table.cartonCount} > 0 AND ${table.quantity} > 0`),
  allocationUnique: unique("dispatch_pallet_contents_allocation_unique").on(table.manifestId, table.allocationId),
  manifestIdx: index("dispatch_pallet_contents_manifest_idx").on(table.manifestId),
  sourceIdx: index("dispatch_pallet_contents_source_idx").on(table.sourcePalletId, table.lotId, table.sourceLocationId),
}));

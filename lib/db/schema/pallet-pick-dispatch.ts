import { check, index, integer, jsonb, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { pickListItems, pickLists } from "./pick_lists";
import { pallets } from "./pallets";
import { palletContents } from "./mixed_pallet_receiving";
import { items } from "./items";
import { lots } from "./lots";
import { locations } from "./locations";
import { userProfiles } from "./rbac";

export const palletPickAllocations = pgTable("pallet_pick_allocations", {
  id: uuid("id").primaryKey().defaultRandom(),
  pickListItemId: uuid("pick_list_item_id").references(() => pickListItems.id).notNull(),
  sourcePalletId: uuid("source_pallet_id").references(() => pallets.id).notNull(),
  palletContentId: uuid("pallet_content_id").references(() => palletContents.id).notNull(),
  sourceLocationId: uuid("source_location_id").references(() => locations.id).notNull(),
  itemId: uuid("item_id").references(() => items.id).notNull(),
  lotId: uuid("lot_id").references(() => lots.id).notNull(),
  itemCodeSnapshot: text("item_code_snapshot").notNull(),
  lotNumberSnapshot: text("lot_number_snapshot").notNull(),
  sourcePalletIdSnapshot: text("source_pallet_id_snapshot").notNull(),
  locationLabelSnapshot: text("location_label_snapshot").notNull(),
  spqSnapshot: integer("spq_snapshot").notNull(),
  cartonsReserved: integer("cartons_reserved").notNull(),
  quantityReserved: integer("quantity_reserved").notNull(),
  cartonsPicked: integer("cartons_picked").notNull().default(0),
  quantityPicked: integer("quantity_picked").notNull().default(0),
  status: text("status").notNull().default("reserved"),
  reservedByUserId: uuid("reserved_by_user_id").references(() => userProfiles.id).notNull(),
  pickedByUserId: uuid("picked_by_user_id").references(() => userProfiles.id),
  pickedAt: timestamp("picked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  quantityConserved: check("pallet_pick_allocation_spq_conservation", sql`${table.quantityReserved} = ${table.cartonsReserved} * ${table.spqSnapshot} AND ${table.quantityPicked} = ${table.cartonsPicked} * ${table.spqSnapshot} AND ${table.cartonsPicked} <= ${table.cartonsReserved} AND ${table.quantityPicked} <= ${table.quantityReserved}`),
  sourceUnique: unique("pallet_pick_allocation_source_unique").on(table.pickListItemId, table.palletContentId, table.sourceLocationId),
  listStatusIdx: index("pallet_pick_allocations_list_status_idx").on(table.pickListItemId, table.status),
  sourceIdx: index("pallet_pick_allocations_source_idx").on(table.sourcePalletId, table.sourceLocationId, table.status),
}));

/** Append-only stock reduction tied to an immutable source placement row. */
export const palletAllocationMovements = pgTable("pallet_allocation_movements", {
  id: uuid("id").primaryKey().defaultRandom(),
  palletPickAllocationId: uuid("pallet_pick_allocation_id").references(() => palletPickAllocations.id, { onDelete: "restrict" }).notNull(),
  palletContentId: uuid("pallet_content_id").references(() => palletContents.id, { onDelete: "restrict" }).notNull(),
  palletId: uuid("pallet_id").references(() => pallets.id, { onDelete: "restrict" }).notNull(),
  pickListId: uuid("pick_list_id").references(() => pickLists.id, { onDelete: "restrict" }).notNull(),
  locationId: uuid("location_id").references(() => locations.id, { onDelete: "restrict" }).notNull(),
  movementType: text("movement_type").notNull().default("dispatch"),
  cartonsRemoved: integer("cartons_removed").notNull(),
  quantityRemoved: integer("quantity_removed").notNull(),
  spqSnapshot: integer("spq_snapshot").notNull(),
  actorUserId: uuid("actor_user_id").references(() => userProfiles.id).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  allocationUnique: unique("pallet_allocation_movements_allocation_unique").on(table.palletPickAllocationId),
  contentIdx: index("pallet_allocation_movements_content_idx").on(table.palletContentId, table.locationId),
  quantityConserved: check("pallet_allocation_movements_quantity_conserved", sql`${table.movementType} = 'dispatch' AND ${table.cartonsRemoved} > 0 AND ${table.quantityRemoved} = ${table.cartonsRemoved} * ${table.spqSnapshot} AND ${table.spqSnapshot} > 0`),
}));

export const pickListLifecycleEvents = pgTable("pick_list_lifecycle_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  pickListId: uuid("pick_list_id").references(() => pickLists.id).notNull(),
  eventType: text("event_type").notNull(),
  reason: text("reason"),
  phase: text("phase"),
  progress: jsonb("progress").$type<Record<string, unknown>>().notNull().default({}),
  actorUserId: uuid("actor_user_id").references(() => userProfiles.id).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({ timelineIdx: index("pick_list_lifecycle_events_timeline_idx").on(table.pickListId, table.createdAt) }));

export const outboundPalletManifests = pgTable("outbound_pallet_manifests", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientRequestId: uuid("client_request_id").notNull().unique(),
  pickListId: uuid("pick_list_id").references(() => pickLists.id).notNull(),
  palletId: uuid("pallet_id").references(() => pallets.id).notNull().unique(),
  status: text("status").notNull().default("draft"),
  createdByUserId: uuid("created_by_user_id").references(() => userProfiles.id).notNull(),
  frozenByUserId: uuid("frozen_by_user_id").references(() => userProfiles.id),
  frozenAt: timestamp("frozen_at", { withTimezone: true }),
  verifiedByUserId: uuid("verified_by_user_id").references(() => userProfiles.id),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({ listIdx: index("outbound_pallet_manifests_list_idx").on(table.pickListId, table.status) }));

export const outboundPalletManifestLines = pgTable("outbound_pallet_manifest_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  manifestId: uuid("manifest_id").references(() => outboundPalletManifests.id).notNull(),
  pickListItemId: uuid("pick_list_item_id").references(() => pickListItems.id).notNull(),
  itemId: uuid("item_id").references(() => items.id).notNull(),
  lotId: uuid("lot_id").references(() => lots.id).notNull(),
  itemCodeSnapshot: text("item_code_snapshot").notNull(),
  lotNumberSnapshot: text("lot_number_snapshot").notNull(),
  cartonsExpected: integer("cartons_expected").notNull(),
  quantityExpected: integer("quantity_expected").notNull(),
  spqSnapshot: integer("spq_snapshot").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  quantityConserved: check("outbound_manifest_line_quantity_conserved", sql`${table.quantityExpected} = ${table.cartonsExpected} * ${table.spqSnapshot}`),
  lineUnique: unique("outbound_manifest_line_key").on(table.manifestId, table.pickListItemId),
}));

export const outboundPalletManifestSources = pgTable("outbound_pallet_manifest_sources", {
  id: uuid("id").primaryKey().defaultRandom(),
  manifestLineId: uuid("manifest_line_id").references(() => outboundPalletManifestLines.id).notNull(),
  palletPickAllocationId: uuid("pallet_pick_allocation_id").references(() => palletPickAllocations.id).notNull(),
  cartons: integer("cartons").notNull(),
  quantity: integer("quantity").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  sourceUnique: unique("outbound_manifest_source_unique").on(table.manifestLineId, table.palletPickAllocationId),
  allocationIdx: index("outbound_manifest_source_allocation_idx").on(table.palletPickAllocationId),
}));

export const outboundPalletObservations = pgTable("outbound_pallet_observations", {
  id: uuid("id").primaryKey().defaultRandom(),
  manifestId: uuid("manifest_id").references(() => outboundPalletManifests.id).notNull(),
  itemId: uuid("item_id").references(() => items.id).notNull(),
  lotId: uuid("lot_id").references(() => lots.id).notNull(),
  itemCodeSnapshot: text("item_code_snapshot").notNull(),
  lotNumberSnapshot: text("lot_number_snapshot").notNull(),
  cartonsExpected: integer("cartons_expected").notNull().default(0),
  quantityExpected: integer("quantity_expected").notNull().default(0),
  cartonsObserved: integer("cartons_observed").notNull(),
  quantityObserved: integer("quantity_observed").notNull(),
  condition: text("condition").notNull(),
  countedByUserId: uuid("counted_by_user_id").references(() => userProfiles.id).notNull(),
  countedAt: timestamp("counted_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({ observationUnique: unique("outbound_observation_key").on(table.manifestId, table.itemId, table.lotId) }));

export const outboundPalletObservationEvents = pgTable("outbound_pallet_observation_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  observationId: uuid("observation_id").references(() => outboundPalletObservations.id).notNull(),
  eventType: text("event_type").notNull(),
  previousObservation: jsonb("previous_observation").$type<Record<string, unknown> | null>(),
  currentObservation: jsonb("current_observation").$type<Record<string, unknown>>().notNull(),
  reason: text("reason"),
  actorUserId: uuid("actor_user_id").references(() => userProfiles.id).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({ timelineIdx: index("outbound_observation_events_timeline_idx").on(table.observationId, table.createdAt) }));

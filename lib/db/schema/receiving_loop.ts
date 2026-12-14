// Receiving line loop tables — migrations 0077_receiving_lot_groups.sql and
// 0081_receiving_line_loop.sql. Specs: 07 amendment-receiving-line-loop.md,
// 23 amendment-scan-per-pallet.md, amendment-one-pallet-per-position.md.
import { type AnyPgColumn, check, foreignKey, index, integer, jsonb, pgTable, text, timestamp, unique, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { wrrItems } from "./wrr";
import { locations } from "./locations";
import { pallets } from "./pallets";
import { userProfiles } from "./rbac";
import { lots } from "./lots";

export const lotGroupDestinations = ["storage", "inspection", "missing"] as const;
export type ReceivingLotGroupDestination = (typeof lotGroupDestinations)[number];
export const receivingScanModes = ["pallet", "carton"] as const;
export type ReceivingScanMode = (typeof receivingScanModes)[number];

/** One lot number + one destination on one WRR line (0077). */
export const receivingLotGroups = pgTable("receiving_lot_groups", {
  id: uuid("id").primaryKey().defaultRandom(),
  wrrItemId: uuid("wrr_item_id").references(() => wrrItems.id, { onDelete: "cascade" }).notNull(),
  lotNumber: varchar("lot_number", { length: 100 }).notNull(),
  cartonCount: integer("carton_count").notNull(),
  quantity: integer("quantity").notNull(), // base units
  destination: text("destination").$type<ReceivingLotGroupDestination>().notNull(),
  lotId: uuid("lot_id").references(() => lots.id), // populated atomically when mixed pallet contents are committed
  // 0086: immutable snapshot of items.scan_mode at receipt commit.
  scanMode: text("scan_mode").$type<ReceivingScanMode>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  createdBy: uuid("created_by").references(() => userProfiles.id),
}, (table) => ({
  cartonCountPositive: check("receiving_lot_groups_carton_count_positive", sql`${table.cartonCount} > 0`),
  quantityPositive: check("receiving_lot_groups_quantity_positive", sql`${table.quantity} > 0`),
  lotNumberNonblank: check("receiving_lot_groups_lot_number_nonblank", sql`btrim(${table.lotNumber}) <> ''`),
  destinationCheck: check("receiving_lot_groups_destination_check", sql`${table.destination} in ('storage', 'inspection', 'missing')`),
  scanModeCheck: check("receiving_lot_groups_scan_mode_valid", sql`${table.scanMode} in ('pallet', 'carton')`),
  lineLotDestinationUnique: unique("receiving_lot_groups_line_lot_destination_unique").on(table.wrrItemId, table.lotNumber, table.destination),
  // 0081: composite-FK target so a pallet scan's group must belong to the same line.
  idLineUnique: unique("receiving_lot_groups_id_line_unique").on(table.id, table.wrrItemId),
  wrrItemIdx: index("receiving_lot_groups_wrr_item_idx").on(table.wrrItemId),
}));

export const receivingPalletScanStatuses = ["staged", "committed"] as const;
export type ReceivingPalletScanStatus = (typeof receivingPalletScanStatuses)[number];

/** Pre-commit staging of counted pallets. Not inventory (0081). */
export const receivingPalletScans = pgTable("receiving_pallet_scans", {
  id: uuid("id").primaryKey().defaultRandom(),
  wrrItemId: uuid("wrr_item_id").references(() => wrrItems.id, { onDelete: "cascade" }).notNull(),
  lotGroupId: uuid("lot_group_id").notNull(), // composite FK (lot_group_id, wrr_item_id) below
  palletId: text("pallet_id").notNull(),
  externalReference: text("external_reference"),
  cartonCount: integer("carton_count").notNull(),
  parentScanId: uuid("parent_scan_id").references((): AnyPgColumn => receivingPalletScans.id, { onDelete: "restrict" }),
  locationId: uuid("location_id").references(() => locations.id),
  placedBy: uuid("placed_by").references(() => userProfiles.id),
  placedAt: timestamp("placed_at", { withTimezone: true }),
  status: text("status").$type<ReceivingPalletScanStatus>().notNull().default("staged"),
  committedPalletUuid: uuid("committed_pallet_uuid").references(() => pallets.id),
  countedBy: uuid("counted_by").references(() => userProfiles.id),
  countedAt: timestamp("counted_at", { withTimezone: true }).defaultNow().notNull(),
  clientRequestId: uuid("client_request_id"), // retry key for a count (unique per line)
  splitRequestId: uuid("split_request_id"), // retry key shared by the children of one split
  splitOrdinal: integer("split_ordinal"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  lotGroupLineFk: foreignKey({
    name: "receiving_pallet_scans_lot_group_line_fk",
    columns: [table.lotGroupId, table.wrrItemId],
    foreignColumns: [receivingLotGroups.id, receivingLotGroups.wrrItemId],
  }).onDelete("cascade"),
  cartonCountPositive: check("receiving_pallet_scans_carton_count_positive", sql`${table.cartonCount} > 0`),
  statusCheck: check("receiving_pallet_scans_status_check", sql`${table.status} in ('staged', 'committed')`),
  palletIdNonblank: check("receiving_pallet_scans_pallet_id_nonblank", sql`lower(regexp_replace(${table.palletId}, '^[\\s\\u00a0]+|[\\s\\u00a0]+$', '', 'g')) <> ''`),
  noSelfParent: check("receiving_pallet_scans_no_self_parent", sql`${table.parentScanId} is null or ${table.parentScanId} <> ${table.id}`),
  splitShape: check("receiving_pallet_scans_split_shape", sql`(${table.splitRequestId} is null) = (${table.splitOrdinal} is null) and (${table.splitRequestId} is null or ${table.parentScanId} is not null)`),
  palletIdNormalisedUnique: uniqueIndex("receiving_pallet_scans_pallet_id_normalised_unique").on(sql`lower(regexp_replace(${table.palletId}, '^[\\s\\u00a0]+|[\\s\\u00a0]+$', '', 'g'))`),
  clientRequestUnique: uniqueIndex("receiving_pallet_scans_client_request_unique").on(table.wrrItemId, table.clientRequestId).where(sql`${table.clientRequestId} is not null`),
  splitRequestUnique: uniqueIndex("receiving_pallet_scans_split_request_unique").on(table.wrrItemId, table.splitRequestId, table.splitOrdinal).where(sql`${table.splitRequestId} is not null`),
  locationIdx: index("receiving_pallet_scans_location_idx").on(table.locationId).where(sql`${table.locationId} is not null`),
  lineIdx: index("receiving_pallet_scans_line_idx").on(table.wrrItemId),
  groupIdx: index("receiving_pallet_scans_group_idx").on(table.lotGroupId),
}));

/** Idempotency record, one per committed line (0081). */
export const receivingLineCommits = pgTable("receiving_line_commits", {
  id: uuid("id").primaryKey().defaultRandom(),
  wrrItemId: uuid("wrr_item_id").references(() => wrrItems.id, { onDelete: "cascade" }).notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  result: jsonb("result").$type<Record<string, unknown>>().notNull(),
  committedBy: uuid("committed_by").references(() => userProfiles.id).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  keyNonblank: check("receiving_line_commits_key_nonblank", sql`btrim(${table.idempotencyKey}) <> ''`),
  resultObject: check("receiving_line_commits_result_object", sql`jsonb_typeof(${table.result}) = 'object'`),
  lineUnique: unique("receiving_line_commits_line_unique").on(table.wrrItemId),
  keyUnique: unique("receiving_line_commits_key_unique").on(table.idempotencyKey),
}));

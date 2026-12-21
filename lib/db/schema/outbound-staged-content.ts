import { check, index, integer, pgTable, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { outboundPalletManifests, outboundPalletManifestLines, outboundPalletManifestSources, palletPickAllocations } from "./pallet-pick-canonical";
import { pallets } from "./pallets";
import { palletContents } from "./mixed_pallet_receiving";
import { locations } from "./locations";
import { items } from "./items";
import { lots } from "./lots";
import { userProfiles } from "./rbac";
import { inspectionCases } from "./transfers";
import { outboundPalletDiscrepancies } from "./pallet-pick-canonical";

/** Frozen physical contents of outbound pallet staging, separate from source inventory contents. */
export const outboundPalletStagingContents = pgTable("outbound_pallet_staging_contents", {
  id: uuid("id").primaryKey().defaultRandom(),
  manifestId: uuid("manifest_id").references(() => outboundPalletManifests.id, { onDelete: "restrict" }).notNull(),
  manifestLineId: uuid("manifest_line_id").references(() => outboundPalletManifestLines.id, { onDelete: "restrict" }).notNull(),
  manifestSourceId: uuid("manifest_source_id").references(() => outboundPalletManifestSources.id, { onDelete: "restrict" }).notNull().unique(),
  allocationId: uuid("allocation_id").references(() => palletPickAllocations.id, { onDelete: "restrict" }).notNull(),
  outboundPalletId: uuid("outbound_pallet_id").references(() => pallets.id, { onDelete: "restrict" }).notNull(),
  sourcePalletId: uuid("source_pallet_id").references(() => pallets.id, { onDelete: "restrict" }).notNull(),
  sourceContentId: uuid("source_content_id").references(() => palletContents.id, { onDelete: "restrict" }).notNull(),
  sourceLocationId: uuid("source_location_id").references(() => locations.id, { onDelete: "restrict" }).notNull(),
  itemId: uuid("item_id").references(() => items.id, { onDelete: "restrict" }).notNull(),
  lotId: uuid("lot_id").references(() => lots.id, { onDelete: "restrict" }).notNull(),
  spqSnapshot: integer("spq_snapshot").notNull(),
  cartonsStaged: integer("cartons_staged").notNull(),
  quantityStaged: integer("quantity_staged").notNull(),
  createdByUserId: uuid("created_by_user_id").references(() => userProfiles.id, { onDelete: "restrict" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  conservation: check("outbound_staging_content_conservation", sql`${table.spqSnapshot} > 0 AND ${table.cartonsStaged} > 0 AND ${table.quantityStaged} = ${table.cartonsStaged} * ${table.spqSnapshot}`),
  sourceUnique: unique("outbound_staging_manifest_source_unique").on(table.manifestLineId, table.allocationId),
  manifestIdx: index("outbound_staging_content_manifest_idx").on(table.manifestId, table.manifestLineId),
  sourceIdx: index("outbound_staging_content_source_idx").on(table.sourcePalletId, table.sourceContentId, table.sourceLocationId),
}));

export const outboundStagedContentMovements = pgTable("outbound_staged_content_movements", {
  id: uuid("id").primaryKey().defaultRandom(),
  stagingContentId: uuid("staging_content_id").references(() => outboundPalletStagingContents.id, { onDelete: "restrict" }).notNull(),
  movementType: text("movement_type").$type<"inspection_hold" | "missing" | "source_return" | "dispatch">().notNull(),
  discrepancyId: uuid("discrepancy_id").references(() => outboundPalletDiscrepancies.id, { onDelete: "restrict" }),
  inspectionCaseId: uuid("inspection_case_id").references(() => inspectionCases.id, { onDelete: "restrict" }),
  destinationPalletId: uuid("destination_pallet_id").references(() => pallets.id, { onDelete: "restrict" }),
  destinationLocationId: uuid("destination_location_id").references(() => locations.id, { onDelete: "restrict" }),
  cartonsRemoved: integer("cartons_removed").notNull(),
  quantityRemoved: integer("quantity_removed").notNull(),
  spqSnapshot: integer("spq_snapshot").notNull(),
  actorUserId: uuid("actor_user_id").references(() => userProfiles.id, { onDelete: "restrict" }).notNull(),
  clientRequestId: uuid("client_request_id").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  conservation: check("outbound_staged_movement_conservation", sql`${table.cartonsRemoved} > 0 AND ${table.quantityRemoved} = ${table.cartonsRemoved} * ${table.spqSnapshot}`),
  shape: check("outbound_staged_movement_shape", sql`(${table.movementType} = 'inspection_hold' AND ${table.discrepancyId} IS NOT NULL AND ${table.inspectionCaseId} IS NOT NULL AND ${table.destinationPalletId} IS NOT NULL AND ${table.destinationLocationId} IS NOT NULL) OR (${table.movementType} = 'missing' AND ${table.discrepancyId} IS NOT NULL AND ${table.inspectionCaseId} IS NULL AND ${table.destinationPalletId} IS NULL AND ${table.destinationLocationId} IS NULL) OR (${table.movementType} = 'source_return' AND ${table.discrepancyId} IS NOT NULL AND ${table.inspectionCaseId} IS NULL AND ${table.destinationPalletId} IS NOT NULL AND ${table.destinationLocationId} IS NOT NULL) OR (${table.movementType} = 'dispatch' AND ${table.discrepancyId} IS NULL AND ${table.inspectionCaseId} IS NULL AND ${table.destinationPalletId} IS NULL AND ${table.destinationLocationId} IS NULL)`),
  discrepancyOnce: uniqueIndex("outbound_staged_content_discrepancy_once").on(table.discrepancyId).where(sql`${table.movementType} = 'inspection_hold'`),
  sourceIdx: index("outbound_staged_content_movement_source_idx").on(table.stagingContentId, table.createdAt),
}));

export const outboundSourcePalletRecountMovements = pgTable("outbound_source_pallet_recount_movements", {
  id: uuid("id").primaryKey().defaultRandom(),
  discrepancyId: uuid("discrepancy_id").references(() => outboundPalletDiscrepancies.id, { onDelete: "restrict" }).notNull().unique(),
  sourcePalletId: uuid("source_pallet_id").references(() => pallets.id, { onDelete: "restrict" }).notNull(),
  palletContentId: uuid("pallet_content_id").references(() => palletContents.id, { onDelete: "restrict" }).notNull(),
  sourceLocationId: uuid("source_location_id").references(() => locations.id, { onDelete: "restrict" }).notNull(),
  previousRemainingCartons: integer("previous_remaining_cartons").notNull(),
  remainingGoodCartons: integer("remaining_good_cartons").notNull(),
  unrelatedRemainingCartons: integer("unrelated_remaining_cartons").notNull(),
  remainingPhysicalCartons: integer("remaining_physical_cartons").notNull(),
  pickedCartons: integer("picked_cartons").notNull(),
  damagedCartons: integer("damaged_cartons").notNull(),
  missingCartons: integer("missing_cartons").notNull(),
  spqSnapshot: integer("spq_snapshot").notNull(),
  actorUserId: uuid("actor_user_id").references(() => userProfiles.id, { onDelete: "restrict" }).notNull(),
  clientRequestId: uuid("client_request_id").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  nonnegative: check("outbound_source_recount_nonnegative", sql`${table.previousRemainingCartons} >= 0 AND ${table.remainingGoodCartons} >= 0 AND ${table.pickedCartons} >= 0 AND ${table.damagedCartons} >= 0 AND ${table.missingCartons} >= 0 AND ${table.spqSnapshot} > 0`),
}));

export const outboundDiscrepancyReplacementManifests = pgTable("outbound_discrepancy_replacement_manifests", {
  id: uuid("id").primaryKey().defaultRandom(),
  discrepancyId: uuid("discrepancy_id").references(() => outboundPalletDiscrepancies.id, { onDelete: "restrict" }).notNull(),
  manifestId: uuid("manifest_id").references(() => outboundPalletManifests.id, { onDelete: "restrict" }).notNull(),
  allocationId: uuid("allocation_id").references(() => palletPickAllocations.id, { onDelete: "restrict" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  exactAllocationUnique: unique("outbound_discrepancy_replacement_manifest_allocation_unique").on(table.discrepancyId, table.manifestId, table.allocationId),
  caseManifestIdx: index("outbound_discrepancy_replacement_manifest_idx").on(table.discrepancyId, table.manifestId),
}));

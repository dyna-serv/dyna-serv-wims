// Storage-only pallet location splits (Spec 07 amendment, 2026-12-17).
// These relations describe placement and provenance; they are not an
// additional quantity ledger. The final receiving transaction writes the
// committed rows together with pallet_contents and lot_location_balances.
import {
  check,
  decimal,
  index,
  integer,
  pgTable,
  timestamp,
  unique,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { items } from "./items";
import { locations } from "./locations";
import { pallets } from "./pallets";
import { lots } from "./lots";
import { userProfiles } from "./rbac";
import { migrationBatches, migrationSourceRows } from "./migrations";
import {
  receivingPalletDraftContents,
  receivingPalletDrafts,
  palletContents,
} from "./mixed_pallet_receiving";
import { wrrItems } from "./wrr";

/** Persisted Step 2 placement workspace. Partial totals are allowed while editing. */
export const receivingPalletDraftAllocations = pgTable(
  "receiving_pallet_draft_allocations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    draftId: uuid("draft_id")
      .references(() => receivingPalletDrafts.id, { onDelete: "restrict" })
      .notNull(),
    draftContentId: uuid("draft_content_id")
      .references(() => receivingPalletDraftContents.id, {
        onDelete: "restrict",
      })
      .notNull(),
    wrrItemId: uuid("wrr_item_id")
      .references(() => wrrItems.id, { onDelete: "restrict" })
      .notNull(),
    itemId: uuid("item_id")
      .references(() => items.id, { onDelete: "restrict" })
      .notNull(),
    itemCode: varchar("item_code", { length: 100 }).notNull(),
    lotNumber: varchar("lot_number", { length: 100 }).notNull(),
    locationId: uuid("location_id")
      .references(() => locations.id, { onDelete: "restrict" })
      .notNull(),
    cartonCount: integer("carton_count").notNull(),
    quantity: integer("quantity").notNull(),
    looseQuantity: integer("loose_quantity").notNull().default(0),
    looseQuantity: integer("loose_quantity").notNull().default(0),
    spqSnapshot: integer("spq_snapshot").notNull(),
    unitCbm: decimal("unit_cbm", { precision: 10, scale: 4 }).notNull(),
    createdByUserId: uuid("created_by_user_id")
      .references(() => userProfiles.id)
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => ({
    destinationUnique: unique(
      "receiving_pallet_draft_allocations_destination_unique",
    ).on(table.draftId, table.draftContentId, table.locationId),
    draftIdx: index("receiving_pallet_draft_allocations_draft_idx").on(
      table.draftId,
      table.createdAt,
    ),
    locationIdx: index("receiving_pallet_draft_allocations_location_idx").on(
      table.locationId,
    ),
    cartonCountPositive: check(
      "receiving_pallet_draft_allocations_carton_count_positive",
      sql`${table.cartonCount} > 0`,
    ),
    quantityPositive: check(
      "receiving_pallet_draft_allocations_quantity_positive",
      sql`${table.quantity} > 0`,
    ),
    spqPositive: check(
      "receiving_pallet_draft_allocations_spq_positive",
      sql`${table.spqSnapshot} > 0`,
    ),
    quantityMatchesSpq: check(
      "receiving_pallet_draft_allocations_quantity_matches_spq",
      sql`${table.quantity} = ${table.cartonCount} * ${table.spqSnapshot}`,
    ),
    unitCbmPositive: check(
      "receiving_pallet_draft_allocations_unit_cbm_positive",
      sql`${table.unitCbm} > 0`,
    ),
    lotNonblank: check(
      "receiving_pallet_draft_allocations_lot_nonblank",
      sql`btrim(${table.lotNumber}) <> ''`,
    ),
  }),
);

/** Immutable committed destination/provenance trace for one original pallet. */
export const palletLocationAllocations = pgTable(
  "pallet_location_allocations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    draftAllocationId: uuid("draft_allocation_id").references(
      () => receivingPalletDraftAllocations.id,
      { onDelete: "restrict" },
    ),
    draftId: uuid("draft_id").references(() => receivingPalletDrafts.id, {
      onDelete: "restrict",
    }),
    palletUuid: uuid("pallet_uuid")
      .references(() => pallets.id, { onDelete: "restrict" })
      .notNull(),
    palletContentId: uuid("pallet_content_id")
      .references(() => palletContents.id, { onDelete: "restrict" })
      .notNull(),
    wrrItemId: uuid("wrr_item_id").references(() => wrrItems.id, {
      onDelete: "restrict",
    }),
    migrationBatchId: uuid("migration_batch_id").references(
      () => migrationBatches.id,
      { onDelete: "restrict" },
    ),
    migrationSourceRowId: uuid("migration_source_row_id").references(
      () => migrationSourceRows.id,
      { onDelete: "restrict" },
    ),
    itemId: uuid("item_id")
      .references(() => items.id, { onDelete: "restrict" })
      .notNull(),
    itemCode: varchar("item_code", { length: 100 }).notNull(),
    lotId: uuid("lot_id")
      .references(() => lots.id, { onDelete: "restrict" })
      .notNull(),
    lotNumber: varchar("lot_number", { length: 100 }).notNull(),
    locationId: uuid("location_id")
      .references(() => locations.id, { onDelete: "restrict" })
      .notNull(),
    cartonCount: integer("carton_count").notNull(),
    quantity: integer("quantity").notNull(),
    spqSnapshot: integer("spq_snapshot").notNull(),
    unitCbm: decimal("unit_cbm", { precision: 10, scale: 4 }),
    committedByUserId: uuid("committed_by_user_id")
      .references(() => userProfiles.id)
      .notNull(),
    committedAt: timestamp("committed_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => ({
    draftAllocationUnique: unique(
      "pallet_location_allocations_draft_allocation_unique",
    ).on(table.draftAllocationId),
    destinationUnique: unique(
      "pallet_location_allocations_destination_unique",
    ).on(table.palletUuid, table.palletContentId, table.locationId),
    palletIdx: index("pallet_location_allocations_pallet_idx").on(
      table.palletUuid,
      table.locationId,
    ),
    locationIdx: index("pallet_location_allocations_location_idx").on(
      table.locationId,
    ),
    cartonCountPositive: check(
      "pallet_location_allocations_carton_count_positive",
      sql`${table.cartonCount} > 0`,
    ),
    quantityPositive: check(
      "pallet_location_allocations_quantity_positive",
      sql`${table.quantity} > 0`,
    ),
    spqPositive: check(
      "pallet_location_allocations_spq_positive",
      sql`${table.spqSnapshot} > 0`,
    ),
    quantityMatchesSpq: check(
      "pallet_location_allocations_quantity_matches_spq",
      sql`${table.quantity} = (${table.cartonCount} - CASE WHEN ${table.looseQuantity} > 0 THEN 1 ELSE 0 END) * ${table.spqSnapshot} + ${table.looseQuantity} AND ${table.looseQuantity} < ${table.spqSnapshot}`,
    ),
    unitCbmPositive: check(
      "pallet_location_allocations_unit_cbm_positive",
      sql`${table.unitCbm} > 0`,
    ),
    lotNonblank: check(
      "pallet_location_allocations_lot_nonblank",
      sql`btrim(${table.lotNumber}) <> ''`,
    ),
  }),
);

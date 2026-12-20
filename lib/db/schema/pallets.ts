// `pallets` — specs/23-carton-level-traceability amendments (pallet label format,
// one pallet per position); migrations 0079_pallets.sql, 0080_one_pallet_per_position.sql.
import {
  type AnyPgColumn,
  check,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { items } from "./items";
import { lots } from "./lots";
import { wrrItems } from "./wrr";
import { locations } from "./locations";
import { migrationBatches } from "./migrations";

export const palletStatuses = ["active", "released", "consumed"] as const;
export type PalletStatus = (typeof palletStatuses)[number];
export const handlingUnitTypes = ["pallet", "tote"] as const;
export type HandlingUnitType = (typeof handlingUnitTypes)[number];

export const pallets = pgTable(
  "pallets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    palletId: text("pallet_id").notNull().unique(), // system-generated, never reused
    handlingUnitType: text("handling_unit_type")
      .$type<HandlingUnitType>()
      .notNull()
      .default("pallet"),
    // Legacy summary fields are null for mixed-content pallets; pallet_contents
    // is authoritative for their item and lot composition.
    itemId: uuid("item_id").references(() => items.id),
    lotNumber: varchar("lot_number", { length: 100 }),
    lotId: uuid("lot_id").references(() => lots.id),
    wrrItemId: uuid("wrr_item_id").references(() => wrrItems.id), // optional provenance
    migrationBatchId: uuid("migration_batch_id").references(
      () => migrationBatches.id,
    ), // post-import turnover provenance
    cartonCount: integer("carton_count").notNull(),
    status: text("status").$type<PalletStatus>().notNull().default("active"),
    parentPalletId: uuid("parent_pallet_id").references(
      (): AnyPgColumn => pallets.id,
      { onDelete: "restrict" },
    ),
    externalReference: text("external_reference"), // vendor label, evidence only
    locationId: uuid("location_id").references(() => locations.id), // pallet-to-position link
    locationZone: text("location_zone"), // derived by trigger from locations.zone; never client-set
    lengthCm: numeric("length_cm", { precision: 10, scale: 2 }),
    widthCm: numeric("width_cm", { precision: 10, scale: 2 }),
    heightCm: numeric("height_cm", { precision: 10, scale: 2 }),
    weightKg: numeric("weight_kg", { precision: 10, scale: 3 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => ({
    palletIdNonblank: check(
      "pallets_pallet_id_nonblank",
      sql`lower(regexp_replace(${table.palletId}, '^[\\s\\u00a0]+|[\\s\\u00a0]+$', '', 'g')) <> ''`,
    ),
    lotNumberNonblank: check(
      "pallets_lot_number_nonblank",
      sql`btrim(${table.lotNumber}) <> ''`,
    ),
    cartonCountPositive: check(
      "pallets_carton_count_positive",
      sql`${table.cartonCount} > 0`,
    ),
    statusCheck: check(
      "pallets_status_check",
      sql`${table.status} in ('active', 'released', 'consumed')`,
    ),
    handlingUnitTypeCheck: check(
      "pallets_handling_unit_type_check",
      sql`${table.handlingUnitType} in ('pallet', 'tote')`,
    ),
    noSelfParent: check(
      "pallets_no_self_parent",
      sql`${table.parentPalletId} is null or ${table.parentPalletId} <> ${table.id}`,
    ),
    palletIdNormalisedUnique: uniqueIndex(
      "pallets_pallet_id_normalised_unique",
    ).on(
      sql`lower(regexp_replace(${table.palletId}, '^[\\s\\u00a0]+|[\\s\\u00a0]+$', '', 'g'))`,
    ),
    lotIdx: index("pallets_lot_idx").on(table.lotId),
    itemIdx: index("pallets_item_idx").on(table.itemId),
    wrrItemIdx: index("pallets_wrr_item_idx")
      .on(table.wrrItemId)
      .where(sql`${table.wrrItemId} is not null`),
    parentIdx: index("pallets_parent_idx")
      .on(table.parentPalletId)
      .where(sql`${table.parentPalletId} is not null`),
    locationIdx: index("pallets_location_idx")
      .on(table.locationId)
      .where(sql`${table.locationId} is not null`),
    // 0080: at most one active pallet per STORAGE position (rcv/hold may hold many).
    oneActivePerLocation: uniqueIndex("pallets_one_active_per_location_unique")
      .on(table.locationId)
      .where(
        sql`${table.status} = 'active' and ${table.locationZone} = 'storage'`,
      ),
  }),
);

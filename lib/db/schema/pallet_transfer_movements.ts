import {
  check,
  integer,
  pgTable,
  varchar,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { locations } from "./locations";
import { pallets } from "./pallets";
import { palletContents } from "./mixed_pallet_receiving";
import { palletLocationAllocations } from "./pallet_allocations";
import { transferLines, transferRequests } from "./transfers";
import { userProfiles } from "./rbac";

/** Candidate-backed, append-only pallet transfer provenance. */
export const palletTransferMovements = pgTable(
  "pallet_transfer_movements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    transferRequestId: uuid("transfer_request_id")
      .references(() => transferRequests.id, { onDelete: "restrict" })
      .notNull(),
    transferLineId: uuid("transfer_line_id")
      .references(() => transferLines.id, { onDelete: "restrict" })
      .notNull(),
    sourceAllocationId: uuid("source_allocation_id")
      .references(() => palletLocationAllocations.id, { onDelete: "restrict" })
      .notNull(),
    sourcePalletId: uuid("source_pallet_id")
      .references(() => pallets.id, { onDelete: "restrict" })
      .notNull(),
    sourceContentId: uuid("source_content_id")
      .references(() => palletContents.id, { onDelete: "restrict" })
      .notNull(),
    sourceLocationId: uuid("source_location_id")
      .references(() => locations.id, { onDelete: "restrict" })
      .notNull(),
    destinationPalletId: uuid("destination_pallet_id")
      .references(() => pallets.id, { onDelete: "restrict" })
      .notNull(),
    destinationContentId: uuid("destination_content_id")
      .references(() => palletContents.id, { onDelete: "restrict" })
      .notNull(),
    destinationLocationId: uuid("destination_location_id")
      .references(() => locations.id, { onDelete: "restrict" })
      .notNull(),
    cartonCount: integer("carton_count").notNull(),
    quantity: integer("quantity").notNull(),
    spqSnapshot: integer("spq_snapshot").notNull(),
    reason: varchar("reason", { length: 500 }).notNull(),
    actorUserId: uuid("actor_user_id")
      .references(() => userProfiles.id, { onDelete: "restrict" })
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    transferLineUnique: unique("pallet_transfer_movements_transfer_line_unique").on(table.transferLineId),
    cartonPositive: check("pallet_transfer_movements_cartons_positive", sql`${table.cartonCount} > 0`),
    quantityPositive: check("pallet_transfer_movements_quantity_positive", sql`${table.quantity} > 0`),
    spqPositive: check("pallet_transfer_movements_spq_positive", sql`${table.spqSnapshot} > 0`),
    quantityConserved: check("pallet_transfer_movements_quantity_conserved", sql`${table.quantity} = ${table.cartonCount} * ${table.spqSnapshot}`),
    distinctLocations: check("pallet_transfer_movements_distinct_locations", sql`${table.sourceLocationId} <> ${table.destinationLocationId}`),
  }),
);

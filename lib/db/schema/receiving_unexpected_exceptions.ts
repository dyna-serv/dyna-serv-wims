import { check, date, index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { wrrDocuments, wrrItems } from "./wrr";
import { receivingPalletDrafts } from "./mixed_pallet_receiving";
import { userProfiles } from "./rbac";

export const receivingUnexpectedExceptions = pgTable("receiving_unexpected_exceptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  wrrId: uuid("wrr_id").references(() => wrrDocuments.id, { onDelete: "restrict" }).notNull(),
  palletDraftId: uuid("pallet_draft_id").references(() => receivingPalletDrafts.id, { onDelete: "restrict" }).notNull(),
  palletId: text("pallet_id").notNull(),
  itemCode: text("item_code").notNull(),
  lotNumber: text("lot_number").notNull(),
  cartonCount: integer("carton_count").notNull(),
  spqSnapshot: integer("spq_snapshot").notNull(),
  quantity: integer("quantity").notNull(),
  manufactureDate: date("manufacture_date"),
  expiryDate: date("expiry_date"),
  reason: text("reason").notNull(),
  status: text("status").notNull().default("open"),
  resolutionType: text("resolution_type"),
  amendedWrrItemId: uuid("amended_wrr_item_id").references(() => wrrItems.id, { onDelete: "restrict" }),
  resolutionNotes: text("resolution_notes"),
  recordedBy: uuid("recorded_by").references(() => userProfiles.id, { onDelete: "restrict" }).notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).defaultNow().notNull(),
  resolvedBy: uuid("resolved_by").references(() => userProfiles.id, { onDelete: "restrict" }),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  receivedBy: uuid("received_by").references(() => userProfiles.id, { onDelete: "restrict" }),
  receivedAt: timestamp("received_at", { withTimezone: true }),
}, (table) => ({
  wrrIdx: index("receiving_unexpected_exceptions_wrr_idx").on(table.wrrId, table.recordedAt),
  draftIdx: index("receiving_unexpected_exceptions_draft_idx").on(table.palletDraftId),
  quantityPositive: check("receiving_unexpected_exceptions_quantity_check", sql`${table.quantity} = ${table.cartonCount} * ${table.spqSnapshot}`),
}));

// `lots` — specs/01-core-data-model/design.md §1.2
import { pgTable, uuid, varchar, decimal, date, timestamp, integer } from "drizzle-orm/pg-core";
import { flowTypeEnum, lotStatusEnum } from "./enums";
import { items } from "./items";
import { parties } from "./parties";
import { wrrItems } from "./wrr";
import { migrationBatches, migrationSourceRows } from "./migrations";

export const lots = pgTable("lots", {
  id: uuid("id").primaryKey().defaultRandom(),
  lotNumber: varchar("lot_number", { length: 100 }).notNull(), // Business lot number copied from the WRR item
  wrrItemId: uuid("wrr_item_id").references(() => wrrItems.id), // Source WRR line for operational receiving
  migrationBatchId: uuid("migration_batch_id").references(() => migrationBatches.id), // Provenance for approved opening-balance migration
  migrationSourceRowId: uuid("migration_source_row_id").references(() => migrationSourceRows.id), // Exact opening-balance workbook row
  itemId: uuid("item_id").references(() => items.id).notNull(),
  flowType: flowTypeEnum("flow_type").notNull(), // 'vmi' | 'trading' | 'supplies'
  ownerPartyId: uuid("owner_party_id").references(() => parties.id), // Required for VMI, optional for Trading/Supplies
  status: lotStatusEnum("status").default("staged").notNull(), // FIFO/FEFO eligibility gate
  cartonTraceStatus: varchar("carton_trace_status", { length: 20 }).default("pending").notNull(),
  // Snapshot the packaging quantity used when this lot entered inventory.
  // The live inventory schema requires this for carton-level traceability;
  // later item-master edits must not change a lot's historical box grain.
  spqSnapshot: integer("spq_snapshot").notNull(),
  pezaNumber: varchar("peza_number", { length: 100 }), // PEZA Permit Number (manual)
  commercialInvoiceNo: varchar("commercial_invoice_no", { length: 100 }), // Commercial Invoice (CIPL)
  ipNumber: varchar("ip_number", { length: 100 }), // Import Permit (IP) Number
  manufactureDate: date("manufacture_date"),
  expiryDate: date("expiry_date"),
  unitCost: decimal("unit_cost", { precision: 12, scale: 4 }), // Unit Cost in USD (Final for Trading, reference-only for VMI)
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

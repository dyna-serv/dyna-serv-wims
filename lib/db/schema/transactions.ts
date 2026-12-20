// `inventory_transactions` — specs/01-core-data-model/design.md §1.2
// One table, differentiated by `movement_type` — never split into separate
// per-flow tables (see tech.md's cross-cutting architecture principles).
//
// `wrrId` links an incoming transaction to its source `wrr_documents` row
// (and, through `wrr_documents.vendor_party_id`, to the vendor party).
// `pickListId` is the symmetric link for outgoing transactions (added
// 2026-08-07): it points to the `pick_lists` row that was dispatched, and
// through `pick_lists.customer_party_id` resolves to the customer party.
// A given row is either an incoming movement (`wrrId` populated, `pickListId`
// null) or an outgoing/dispatch movement (`pickListId` populated, `wrrId`
// null); movement types outside those two (e.g. `putaway`, `transfer`,
// `inventory_reconciliation`) may leave both null.
import {
  pgTable,
  uuid,
  varchar,
  integer,
  timestamp,
  boolean,
  check,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { flowTypeEnum, movementTypeEnum } from "./enums";
import { lots } from "./lots";
import { items } from "./items";
import { locations } from "./locations";
import { wrrDocuments } from "./wrr";
import { pickLists } from "./pick_lists";
import { transferLines } from "./transfers";
import { migrationBatches, migrationSourceRows } from "./migrations";
import { parties } from "./parties";

export const inventoryTransactions = pgTable(
  "inventory_transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    transactionNumber: varchar("transaction_number", { length: 50 })
      .notNull()
      .unique(),
    lotId: uuid("lot_id")
      .references(() => lots.id)
      .notNull(),
    itemId: uuid("item_id")
      .references(() => items.id)
      .notNull(),
    movementType: movementTypeEnum("movement_type").notNull(),
    fromLocationId: uuid("from_location_id").references(() => locations.id),
    toLocationId: uuid("to_location_id").references(() => locations.id),
    qty: integer("qty").notNull(),
    flowType: flowTypeEnum("flow_type").notNull(),
    commercialInvoiceNo: varchar("commercial_invoice_no", { length: 100 }), // Associated with incoming WRR receipts
    arReferenceNo: varchar("ar_reference_no", { length: 100 }), // Associated with outgoing Dispatch/Withdrawal
    wrrId: uuid("wrr_id").references(() => wrrDocuments.id),
    pickListId: uuid("pick_list_id").references(() => pickLists.id), // Added 2026-08-07: mirrors wrrId for outgoing/dispatch movements; set only for movement_type = 'pick', pointing to the dispatched pick_lists row
    transferLineId: uuid("transfer_line_id").references(() => transferLines.id), // Transfer movement source line; preserves exact request-to-ledger traceability
    cycleCountSessionId: uuid("cycle_count_session_id"),
    performedByUserId: uuid("performed_by_user_id"),
    originType: varchar("origin_type", { length: 30 })
      .notNull()
      .default("operational"),
    migrationBatchId: uuid("migration_batch_id").references(
      () => migrationBatches.id,
    ),
    migrationSourceRowId: uuid("migration_source_row_id").references(
      () => migrationSourceRows.id,
    ),
    recordedByUserId: uuid("recorded_by_user_id"),
    sourcePerformerStatus: varchar("source_performer_status", { length: 20 }),
    counterpartyPartyId: uuid("counterparty_party_id").references(
      () => parties.id,
    ),
    affectsCurrentStock: boolean("affects_current_stock")
      .notNull()
      .default(true),
    occurredAt: timestamp("occurred_at", { withTimezone: true }), // Source event time for historical imports; createdAt remains WIMS record time.
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    originCheck: check(
      "inventory_transactions_origin_check",
      sql`${table.originType} IN ('operational', 'historical_import')`,
    ),
    historicalAttributionCheck: check(
      "inventory_transactions_historical_attribution_check",
      sql`(${table.originType} = 'operational' AND ${table.performedByUserId} IS NOT NULL AND ${table.migrationBatchId} IS NULL AND ${table.migrationSourceRowId} IS NULL AND ${table.recordedByUserId} IS NULL AND ${table.sourcePerformerStatus} IS NULL AND ${table.affectsCurrentStock} = true) OR (${table.originType} = 'historical_import' AND ${table.performedByUserId} IS NULL AND ${table.migrationBatchId} IS NOT NULL AND ${table.migrationSourceRowId} IS NOT NULL AND ${table.recordedByUserId} IS NOT NULL AND ${table.sourcePerformerStatus} IS NOT NULL)`,
    ),
    sourcePerformerStatusCheck: check(
      "inventory_transactions_source_performer_status_check",
      sql`${table.sourcePerformerStatus} IS NULL OR ${table.sourcePerformerStatus} IN ('identified', 'unknown', 'not_supplied')`,
    ),
    historicalEventIdx: index("inventory_transactions_historical_event_idx")
      .on(table.occurredAt)
      .where(sql`${table.originType} = 'historical_import'`),
    historicalSourceLocationUnique: uniqueIndex(
      "inventory_transactions_historical_source_location_unique",
    )
      .on(
        table.migrationBatchId,
        table.migrationSourceRowId,
        table.movementType,
        sql`COALESCE(${table.toLocationId}, ${table.fromLocationId})`,
      )
      .where(sql`${table.originType} = 'historical_import'`),
  }),
);

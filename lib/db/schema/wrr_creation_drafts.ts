import { check, index, jsonb, pgTable, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { flowTypeEnum } from "./enums";
import { parties } from "./parties";
import { items } from "./items";

/** Private resumable WRR form state; it never creates receiving or inventory records. */
export const wrrCreationDrafts = pgTable("wrr_creation_drafts", {
  id: uuid("id").primaryKey(),
  createdByUserId: uuid("created_by_user_id").notNull(),
  vendorPartyId: uuid("vendor_party_id").references(() => parties.id).notNull(),
  flowType: flowTypeEnum("flow_type").notNull(),
  formPayload: jsonb("form_payload").$type<Record<string, unknown>>().notNull(),
  targetLineKey: varchar("target_line_key", { length: 100 }),
  resolvedItemId: uuid("resolved_item_id").references(() => items.id),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  ownerIdx: index("wrr_creation_drafts_owner_id_idx").on(table.createdByUserId, table.id),
  flowTypeValid: check("wrr_creation_drafts_flow_type_check", sql`${table.flowType} IN ('vmi', 'trading', 'supplies')`),
  payloadObject: check("wrr_creation_drafts_form_payload_check", sql`jsonb_typeof(${table.formPayload}) = 'object'`),
}));

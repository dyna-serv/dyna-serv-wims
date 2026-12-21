// `pick_lists` & `pick_list_items` — specs/01-core-data-model/design.md §1.2
import { pgTable, uuid, varchar, text, integer, decimal, timestamp, jsonb, check } from "drizzle-orm/pg-core";
import { flowTypeEnum, pickListStatusEnum, withdrawalPackPolicyEnum } from "./enums";
import { sql } from "drizzle-orm";
import { parties } from "./parties";
import { items } from "./items";
import { locations } from "./locations";
import { lots } from "./lots";
import { userProfiles } from "./rbac";

export const pickLists = pgTable("pick_lists", {
  id: uuid("id").primaryKey().defaultRandom(),
  pickListNumber: varchar("pick_list_number", { length: 50 }).notNull().unique(),
  customerPartyId: uuid("customer_party_id").references(() => parties.id).notNull(),
  endCustomerPartyId: uuid("end_customer_party_id").references(() => parties.id).notNull(),
  flowType: flowTypeEnum("flow_type").notNull(),
  status: pickListStatusEnum("status").default("allocated").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  deliveryReceiptPath: text("delivery_receipt_path"),
  deliveryReceiptStatus: text("delivery_receipt_status").default("missing").notNull(),
  deliveryReceiptUploadedAt: timestamp("delivery_receipt_uploaded_at"),
  deletedAt: timestamp("deleted_at"),
  pausedAt: timestamp("paused_at", { withTimezone: true }),
  pausedByUserId: uuid("paused_by_user_id").references(() => userProfiles.id),
  pauseReason: text("pause_reason"),
  pausedPhase: text("paused_phase"),
  pauseProgress: jsonb("pause_progress").$type<Record<string, unknown>>(),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  approvedByUserId: uuid("approved_by_user_id").references(() => userProfiles.id),
});

export const pickListItems = pgTable("pick_list_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  pickListId: uuid("pick_list_id").references(() => pickLists.id, { onDelete: "cascade" }).notNull(),
  itemId: uuid("item_id").references(() => items.id).notNull(),
  itemCode: varchar("item_code", { length: 100 }).notNull(), // Item Code
  customerItemCode: varchar("customer_item_code", { length: 100 }), // CUST PN
  itemDescription: text("item_description"), // Item Description
  lotId: uuid("lot_id").references(() => lots.id).notNull(),
  lotNumber: varchar("lot_number", { length: 100 }).notNull(), // Lot Number
  locationId: uuid("location_id").references(() => locations.id).notNull(),
  locationLabel: varchar("location_label", { length: 100 }).notNull(), // Location
  qty: integer("qty").notNull(), // Qty
  spq: integer("spq").notNull(), // SPQ — snapshot only; SPQ-multiple enforcement is application-layer, owned by 08's allocation engine (design.md §3 item 9), not a DB CHECK here.
  numberOfBoxes: integer("number_of_boxes").notNull(), // No. of Packages/Boxes
  looseUnitQuantity: integer("loose_unit_quantity").notNull().default(0),
  packPolicySnapshot: withdrawalPackPolicyEnum("pack_policy_snapshot").notNull(),
  unitPrice: decimal("unit_price", { precision: 12, scale: 4 }), // Priced on Document
  createdAt: timestamp("created_at").defaultNow().notNull(),
  supersededAt: timestamp("superseded_at", { withTimezone: true }),
  supersededByRevisionId: uuid("superseded_by_revision_id"),
}, (table) => ({
  packQuantityConservation: check("pick_list_items_pack_quantity_conservation", sql`${table.looseUnitQuantity} >= 0 AND ${table.looseUnitQuantity} < ${table.spq} AND ${table.qty} = ${table.numberOfBoxes} * ${table.spq} + ${table.looseUnitQuantity}`),
}));

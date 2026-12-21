import { check, index, integer, pgTable, text, timestamp, unique, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { pickLists } from "./pick_lists";
import { palletPickAllocations } from "./pallet-pick-canonical";
import { items } from "./items";
import { lots } from "./lots";
import { pallets } from "./pallets";
import { locations } from "./locations";
import { userProfiles } from "./rbac";

export const pickCancellationReconciliations = pgTable("pick_cancellation_reconciliations", {
  id: uuid("id").primaryKey().defaultRandom(),
  pickListId: uuid("pick_list_id").references(() => pickLists.id, { onDelete: "restrict" }).notNull(),
  idempotencyKey: uuid("idempotency_key").notNull().unique(),
  status: text("status").$type<"counting" | "submitted" | "approved" | "rejected" | "posted">().notNull().default("counting"),
  reason: text("reason").notNull(),
  reviewReason: text("review_reason"),
  requestedByUserId: uuid("requested_by_user_id").references(() => userProfiles.id, { onDelete: "restrict" }).notNull(),
  reviewedByUserId: uuid("reviewed_by_user_id").references(() => userProfiles.id, { onDelete: "restrict" }),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  postedAt: timestamp("posted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  openPerList: uniqueIndex("pick_cancel_reconciliation_one_open_per_list").on(table.pickListId).where(sql`${table.status} IN ('counting','submitted','approved')`),
  reviewQueue: index("pick_cancel_reconciliation_review_queue_idx").on(table.status, table.createdAt),
  independentReview: check("pick_cancel_reconciliation_independent_review", sql`${table.reviewedByUserId} IS NULL OR ${table.reviewedByUserId} <> ${table.requestedByUserId}`),
}));

export const pickCancellationReconciliationLines = pgTable("pick_cancellation_reconciliation_lines", {
  id: uuid("id").primaryKey().defaultRandom(),
  reconciliationId: uuid("reconciliation_id").references(() => pickCancellationReconciliations.id, { onDelete: "restrict" }).notNull(),
  allocationId: uuid("allocation_id").references(() => palletPickAllocations.id, { onDelete: "restrict" }).notNull(),
  itemId: uuid("item_id").references(() => items.id, { onDelete: "restrict" }).notNull(),
  lotId: uuid("lot_id").references(() => lots.id, { onDelete: "restrict" }).notNull(),
  sourcePalletId: uuid("source_pallet_id").references(() => pallets.id, { onDelete: "restrict" }).notNull(),
  sourcePalletIdSnapshot: text("source_pallet_id_snapshot").notNull(),
  sourceLocationId: uuid("source_location_id").references(() => locations.id, { onDelete: "restrict" }).notNull(),
  sourceLocationLabelSnapshot: text("source_location_label_snapshot").notNull(),
  cartonsExpectedReturned: integer("cartons_expected_returned").notNull(),
  cartonsReturned: integer("cartons_returned"),
  countedByUserId: uuid("counted_by_user_id").references(() => userProfiles.id, { onDelete: "restrict" }),
  countedAt: timestamp("counted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  lineUnique: unique("pick_cancel_reconciliation_line_unique").on(table.reconciliationId, table.allocationId),
  allocationIdx: index("pick_cancel_reconciliation_lines_allocation_idx").on(table.allocationId),
  positiveExpected: check("pick_cancel_reconciliation_expected_positive", sql`${table.cartonsExpectedReturned} > 0`),
  returnedNonnegative: check("pick_cancel_reconciliation_returned_nonnegative", sql`${table.cartonsReturned} IS NULL OR ${table.cartonsReturned} >= 0`),
}));

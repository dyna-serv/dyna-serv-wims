import { jsonb, integer, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { pickLists } from "./pick_lists";
import { userProfiles } from "./rbac";

export const pickListRevisionSnapshots = pgTable("pick_list_revision_snapshots", {
  id: uuid("id").primaryKey().defaultRandom(),
  pickListId: uuid("pick_list_id").references(() => pickLists.id, { onDelete: "restrict" }).notNull(),
  revisionNumber: integer("revision_number").notNull(),
  clientRequestId: uuid("client_request_id").notNull(),
  reason: text("reason").notNull(),
  beforeSnapshot: jsonb("before_snapshot").$type<Record<string, unknown>>().notNull(),
  afterSnapshot: jsonb("after_snapshot").$type<Record<string, unknown>>().notNull(),
  actorUserId: uuid("actor_user_id").references(() => userProfiles.id, { onDelete: "restrict" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  revisionUnique: unique("pick_list_revision_number_unique").on(table.pickListId, table.revisionNumber),
  requestUnique: unique("pick_list_revision_request_unique").on(table.pickListId, table.clientRequestId),
}));

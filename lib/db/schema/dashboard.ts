import {
  boolean,
  integer,
  jsonb,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import type { DashboardWidget } from "@/lib/dashboard/config";
import { userProfiles } from "./rbac";

export const dashboardConfigurations = pgTable(
  "dashboard_configurations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => userProfiles.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 120 }).notNull(),
    description: varchar("description", { length: 500 }),
    widgets: jsonb("widgets").$type<DashboardWidget[]>().notNull(),
    workspace: jsonb("workspace"),
    schemaVersion: integer("schema_version").notNull().default(1),
    isCustomized: boolean("is_customized").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    userUnique: uniqueIndex("dashboard_configurations_user_unique").on(table.userId),
  }),
);

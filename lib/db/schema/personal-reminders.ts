import { sql } from "drizzle-orm";
import { boolean, check, date, index, pgTable, text, timestamp, uuid, varchar } from "drizzle-orm/pg-core";
import { userProfiles } from "./rbac";

export const personalReminders = pgTable("personal_reminders", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => userProfiles.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  dueDate: date("due_date", { mode: "string" }),
  priority: varchar("priority", { length: 10 }),
  isComplete: boolean("is_complete").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  ownerDueCreatedIdx: index("personal_reminders_owner_due_created_idx").on(table.userId, table.dueDate, table.createdAt),
  titleCheck: check("personal_reminders_title_check", sql`${table.title} = btrim(${table.title}) AND char_length(${table.title}) BETWEEN 1 AND 160`),
  priorityCheck: check("personal_reminders_priority_check", sql`${table.priority} IS NULL OR ${table.priority} IN ('low', 'normal', 'high')`),
}));

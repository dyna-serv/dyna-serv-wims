"use server";

import { and, asc, eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { revalidatePath } from "next/cache";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import * as schema from "@/lib/db/schema";
import { personalReminders } from "@/lib/db/schema";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import type { RlsTransactionDeps } from "@/lib/db/rls-transaction";
import { rlsPool } from "@/lib/db/rls-pool";
import {
  PERSONAL_REMINDER_LIST_LIMIT,
  personalReminderInputSchema,
  personalReminderIdSchema,
  personalReminderUpdateInputSchema,
  serializePersonalReminder,
  type PersonalReminder,
  type PersonalReminderRow,
} from "@/lib/dashboard/personal-reminders";

const defaultRlsDeps: RlsTransactionDeps = { getAuthenticatedSession, pool: rlsPool };
type ReminderDatabase = PostgresJsDatabase<typeof schema>;

type ReminderError = "forbidden" | "invalid" | "not_found" | "unavailable";
type ReminderActionResult<T> = { ok: true; data: T } | { ok: false; error: ReminderError };

function rowShape(row: typeof personalReminders.$inferSelect): PersonalReminderRow {
  return {
    id: row.id,
    title: row.title,
    dueDate: row.dueDate,
    priority: row.priority as PersonalReminder["priority"],
    isComplete: row.isComplete,
  };
}

function unavailable<T>(): ReminderActionResult<T> {
  return { ok: false, error: "unavailable" };
}

/** Self-only, bounded online read; RLS is applied by the caller transaction. */
export async function listPersonalReminders(
): Promise<ReminderActionResult<PersonalReminder[]>> {
  try {
    const result = await withRlsTransaction(defaultRlsDeps, async (tx, session) => {
      if (!tx.db) throw new Error("Reminder database session unavailable.");
      const db = tx.db as ReminderDatabase;
      const rows = await db.select().from(personalReminders)
        .where(eq(personalReminders.userId, session.userId))
        .orderBy(asc(personalReminders.dueDate), asc(personalReminders.createdAt))
        .limit(PERSONAL_REMINDER_LIST_LIMIT);
      return rows.map((row) => serializePersonalReminder(rowShape(row)));
    });
    if (result.kind === "unauthenticated") return { ok: false, error: "forbidden" };
    return { ok: true, data: result.value };
  } catch {
    return unavailable();
  }
}

/** Creates only a personal reminder owned by the authenticated caller. */
export async function createPersonalReminder(
  input: unknown,
): Promise<ReminderActionResult<PersonalReminder>> {
  const parsed = personalReminderInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  try {
    const result = await withRlsTransaction(defaultRlsDeps, async (tx, session) => {
      if (!tx.db) throw new Error("Reminder database session unavailable.");
      const db = tx.db as ReminderDatabase;
      // Keep the INSERT column list aligned with migration 0130's
      // column-level INSERT grants. Drizzle's insert builder emits every
      // defaulted column (id, is_complete, created_at, updated_at) in the
      // INSERT list, which PostgreSQL rejects without table-level INSERT.
      // RLS remains responsible for enforcing that user_id is the caller.
      const rows = await db.execute(sql`
        INSERT INTO public.personal_reminders (user_id, title, due_date, priority)
        VALUES (${session.userId}, ${parsed.data.title}, ${parsed.data.dueDate}, ${parsed.data.priority})
        RETURNING id, title, due_date AS "dueDate", priority, is_complete AS "isComplete"
      `);
      const [row] = rows as unknown as PersonalReminder[];
      if (!row) throw new Error("Reminder was not created.");
      return serializePersonalReminder(row);
    });
    if (result.kind === "unauthenticated") return { ok: false, error: "forbidden" };
    revalidatePath("/");
    return { ok: true, data: result.value };
  } catch {
    return unavailable();
  }
}

/** Updates title, date, or priority on an owner's reminder only. */
export async function updatePersonalReminder(
  id: string,
  input: unknown,
): Promise<ReminderActionResult<PersonalReminder>> {
  if (!personalReminderIdSchema.safeParse(id).success) return { ok: false, error: "invalid" };
  const parsed = personalReminderUpdateInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  try {
    const result = await withRlsTransaction(defaultRlsDeps, async (tx, session) => {
      if (!tx.db) throw new Error("Reminder database session unavailable.");
      const db = tx.db as ReminderDatabase;
      const [row] = await db.update(personalReminders).set(parsed.data)
        .where(and(eq(personalReminders.id, id), eq(personalReminders.userId, session.userId)))
        .returning();
      return row ? serializePersonalReminder(rowShape(row)) : null;
    });
    if (result.kind === "unauthenticated") return { ok: false, error: "forbidden" };
    if (!result.value) return { ok: false, error: "not_found" };
    revalidatePath("/");
    return { ok: true, data: result.value };
  } catch {
    return unavailable();
  }
}

/** Toggle/set completion on the personal reminder only. */
export async function setPersonalReminderCompletion(
  id: string,
  isComplete: boolean,
): Promise<ReminderActionResult<PersonalReminder>> {
  if (!personalReminderIdSchema.safeParse(id).success || typeof isComplete !== "boolean") return { ok: false, error: "invalid" };
  try {
    const result = await withRlsTransaction(defaultRlsDeps, async (tx, session) => {
      if (!tx.db) throw new Error("Reminder database session unavailable.");
      const db = tx.db as ReminderDatabase;
      const [row] = await db.update(personalReminders).set({ isComplete })
        .where(and(eq(personalReminders.id, id), eq(personalReminders.userId, session.userId)))
        .returning();
      return row ? serializePersonalReminder(rowShape(row)) : null;
    });
    if (result.kind === "unauthenticated") return { ok: false, error: "forbidden" };
    if (!result.value) return { ok: false, error: "not_found" };
    revalidatePath("/");
    return { ok: true, data: result.value };
  } catch {
    return unavailable();
  }
}

/** Deletes only the specified caller-owned personal reminder. */
export async function deletePersonalReminder(
  id: string,
): Promise<ReminderActionResult<{ id: string }>> {
  if (!personalReminderIdSchema.safeParse(id).success) return { ok: false, error: "invalid" };
  try {
    const result = await withRlsTransaction(defaultRlsDeps, async (tx, session) => {
      if (!tx.db) throw new Error("Reminder database session unavailable.");
      const db = tx.db as ReminderDatabase;
      const [row] = await db.delete(personalReminders)
        .where(and(eq(personalReminders.id, id), eq(personalReminders.userId, session.userId)))
        .returning({ id: personalReminders.id });
      return row ?? null;
    });
    if (result.kind === "unauthenticated") return { ok: false, error: "forbidden" };
    if (!result.value) return { ok: false, error: "not_found" };
    revalidatePath("/");
    return { ok: true, data: result.value };
  } catch {
    return unavailable();
  }
}

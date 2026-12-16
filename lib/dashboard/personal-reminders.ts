import { z } from "zod";

const validDateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const [year, month, day] = value.split("-").map(Number);
  if (year! < 1900) return false;
  const parsed = new Date(Date.UTC(year!, month! - 1, day!));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month! - 1 && parsed.getUTCDate() === day;
}, "Enter a valid calendar date.");

const prioritySchema = z.enum(["low", "normal", "high"]).nullable().optional();
const dueDateSchema = validDateOnly.nullable().optional();
export const personalReminderIdSchema = z.string().uuid();

function removeClientOwner(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const { userId: _ignored, ...allowed } = value as Record<string, unknown>;
  return allowed;
}

/**
 * The owner is deliberately stripped before strict validation. Ownership is
 * always supplied by the authenticated server session, never this payload.
 */
export const personalReminderInputSchema = z.preprocess(removeClientOwner, z.object({
  title: z.string().trim().min(1).max(160),
  dueDate: dueDateSchema,
  priority: prioritySchema,
}).strict().transform((value) => ({
  title: value.title,
  dueDate: value.dueDate ?? null,
  priority: value.priority ?? null,
})));

export const personalReminderUpdateInputSchema = z.preprocess(removeClientOwner, z.object({
  title: z.string().trim().min(1).max(160).optional(),
  dueDate: dueDateSchema,
  priority: prioritySchema,
}).strict().refine((value) => Object.keys(value).length > 0, "Change at least one reminder field."));

export type PersonalReminderInput = z.output<typeof personalReminderInputSchema>;
export type PersonalReminderUpdateInput = z.output<typeof personalReminderUpdateInputSchema>;

export type PersonalReminder = {
  id: string;
  title: string;
  dueDate: string | null;
  priority: "low" | "normal" | "high" | null;
  isComplete: boolean;
};

export type PersonalReminderRow = PersonalReminder;

export const PERSONAL_REMINDER_LIST_LIMIT = 50;

export function serializePersonalReminder(row: PersonalReminderRow): PersonalReminder {
  return {
    id: row.id,
    title: row.title,
    dueDate: row.dueDate,
    priority: row.priority,
    isComplete: row.isComplete,
  };
}

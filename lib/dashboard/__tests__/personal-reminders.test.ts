import { describe, expect, it } from "vitest";
import { personalReminderInputSchema } from "@/lib/dashboard/personal-reminders";

describe("personal reminder input contract", () => {
  it("trims a title and accepts an optional date-only due date and priority", () => {
    const parsed = personalReminderInputSchema.safeParse({
      title: "  Check aisle labels  ",
      dueDate: "2026-12-20",
      priority: "high",
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toMatchObject({ title: "Check aisle labels", dueDate: "2026-12-20", priority: "high" });
      expect(parsed.data).not.toHaveProperty("userId");
    }
  });

  it("rejects empty or overlong titles and invalid calendar dates", () => {
    expect(personalReminderInputSchema.safeParse({ title: "   " }).success).toBe(false);
    expect(personalReminderInputSchema.safeParse({ title: "x".repeat(161) }).success).toBe(false);
    expect(personalReminderInputSchema.safeParse({ title: "Review stock", dueDate: "2026-02-30" }).success).toBe(false);
    expect(personalReminderInputSchema.safeParse({ title: "Review stock", dueDate: "2026-12-20T09:00:00Z" }).success).toBe(false);
  });

  it.each(["low", "normal", "high", null])("accepts the approved priority value %s", (priority) => {
    expect(personalReminderInputSchema.safeParse({ title: "Review stock", priority }).success).toBe(true);
  });

  it("rejects unsupported priority and task/workflow fields", () => {
    expect(personalReminderInputSchema.safeParse({ title: "Review stock", priority: "urgent" }).success).toBe(false);
    expect(personalReminderInputSchema.safeParse({ title: "Review stock", recurrence: "weekly" }).success).toBe(false);
    expect(personalReminderInputSchema.safeParse({ title: "Review stock", pickListId: "list-1" }).success).toBe(false);
  });
});

// Traceability: specs/01-core-data-model/personal-reminders-amendment
// requirements §2 and design §Canonical table.
import { describe, expect, it } from "vitest";
import { checkConstraints, column, findIndexOnColumns, referencesTable, tableName } from "./helpers";

describe("personal-reminders.ts — personal_reminders table", () => {
  it("defines only self-owned reminder fields", async () => {
    const { personalReminders } = await import("../personal-reminders");
    expect(tableName(personalReminders)).toBe("personal_reminders");
    expect(column(personalReminders, "id").notNull).toBe(true);
    expect(column(personalReminders, "userId").notNull).toBe(true);
    expect(column(personalReminders, "title").notNull).toBe(true);
    expect(column(personalReminders, "dueDate").notNull).toBe(false);
    expect(column(personalReminders, "priority").notNull).toBe(false);
    expect(column(personalReminders, "isComplete").notNull).toBe(true);
    expect(column(personalReminders, "createdAt").notNull).toBe(true);
    expect(column(personalReminders, "updatedAt").notNull).toBe(true);
    expect(Object.keys(personalReminders)).not.toContain("pickListId");
    expect(Object.keys(personalReminders)).not.toContain("wrrId");
    expect(referencesTable(personalReminders, "user_id", "user_profiles", "id")).toBe(true);
  });

  it("declares bounded title/priority checks and the owner/date/created index", async () => {
    const { personalReminders } = await import("../personal-reminders");
    expect(checkConstraints(personalReminders)).toEqual(expect.arrayContaining([
      "personal_reminders_title_check",
      "personal_reminders_priority_check",
    ]));
    const index = findIndexOnColumns(personalReminders, ["user_id", "due_date", "created_at"]);
    expect(index?.config.name).toBe("personal_reminders_owner_due_created_idx");
  });
});

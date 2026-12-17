import { describe, expect, it } from "vitest";
import { assistantWorkModeDetails, defaultAssistantWorkMode, isAssistantWorkMode } from "@/lib/ai/work-modes";
import { assistantPageContextFromPath, isAssistantPageContext } from "@/lib/ai/auth/assistant-page-context";

describe("assistant work modes", () => {
  it("recognizes only the four presentation modes", () => {
    expect(isAssistantWorkMode("inventory_receiving")).toBe(true);
    expect(isAssistantWorkMode("imports_migration")).toBe(true);
    expect(isAssistantWorkMode("reports_analytics")).toBe(true);
    expect(isAssistantWorkMode("admin_guide")).toBe(true);
    expect(isAssistantWorkMode("troubleshooting")).toBe(true);
    expect(isAssistantWorkMode("administrator")).toBe(false);
    expect(isAssistantWorkMode({ mode: "admin_guide" })).toBe(false);
  });

  it("chooses useful defaults for page families", () => {
    expect(defaultAssistantWorkMode("dashboard")).toBe("reports_analytics");
    expect(defaultAssistantWorkMode("receiving")).toBe("inventory_receiving");
    expect(defaultAssistantWorkMode("imports")).toBe("imports_migration");
    expect(defaultAssistantWorkMode("migration")).toBe("imports_migration");
    expect(defaultAssistantWorkMode("settings")).toBe("admin_guide");
    expect(defaultAssistantWorkMode("other")).toBe("troubleshooting");
  });

  it("maps imports and migration routes without changing access context", () => {
    expect(assistantPageContextFromPath("/master-data/items/import")).toBe("imports");
    expect(assistantPageContextFromPath("/migration/ubot")).toBe("migration");
    expect(isAssistantPageContext("imports")).toBe(true);
    expect(isAssistantPageContext("migration")).toBe(true);
  });

  it("keeps each mode's instructions bounded to focus and existing workflow", () => {
    expect(assistantWorkModeDetails("imports_migration").instructions).toContain("never accept");
    expect(assistantWorkModeDetails("admin_guide").instructions).toContain("do not imply that choosing this mode grants administrator permissions");
    expect(assistantWorkModeDetails("troubleshooting").instructions).toContain("Never ask for passwords, API keys, or tokens");
  });
});

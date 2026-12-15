import { describe, expect, it } from "vitest";
import { DEFAULT_DASHBOARD_CONFIGURATION, parseDashboardConfiguration, WIDGET_REGISTRY } from "@/lib/dashboard/config";

const keys = ["work-queue", "shift-summary", "actionable-alerts", "period-comparison", "inventory-aging", "inspection-queue", "stock-count-progress"] as const;

describe("daily productivity R1/R5/R6/R9/R10 — widget registry", () => {
  it.each(keys)("accepts the %s widget using its registered layout", (key) => {
    const definition = WIDGET_REGISTRY[key as keyof typeof WIDGET_REGISTRY];
    expect(definition).toBeDefined();
    const parsed = parseDashboardConfiguration({
      ...DEFAULT_DASHBOARD_CONFIGURATION,
      widgets: [{ instanceId: `test-${key}`, widgetKey: key, displayTitle: key, layout: definition!.defaultLayout, settings: {} }],
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects executable or financial settings for productivity widgets", () => {
    const parsed = parseDashboardConfiguration({
      ...DEFAULT_DASHBOARD_CONFIGURATION,
      widgets: [{ instanceId: "queue", widgetKey: "work-queue", displayTitle: "My Work Queue", layout: { x: 0, y: 0, w: 12, h: 5 }, settings: { query: "SELECT *", financial: true } }],
    });
    expect(parsed.success).toBe(false);
  });
});

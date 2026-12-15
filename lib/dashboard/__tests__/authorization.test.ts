import { describe, expect, it } from "vitest";
import { DEFAULT_DASHBOARD_CONFIGURATION, WIDGET_REGISTRY } from "@/lib/dashboard/config";
import { canUseDashboardWidget, getRequiredWidgetCapabilities, hasWidgetCapabilities } from "@/lib/dashboard/authorization";

describe("dashboard widget authorization", () => {
  it("requires a usable source for actionable alerts", () => {
    expect(canUseDashboardWidget("actionable-alerts", new Set(["reporting.read"]))).toBe(false);
    expect(canUseDashboardWidget("actionable-alerts", new Set(["reporting.read", "inventory.read"]))).toBe(false);
    expect(canUseDashboardWidget("actionable-alerts", new Set(["reporting.read", "inventory.read", "items.read"]))).toBe(false);
    expect(canUseDashboardWidget("actionable-alerts", new Set(["reporting.read", "inventory.read", "items.read", "pick_list.read"]))).toBe(true);
    expect(canUseDashboardWidget("actionable-alerts", new Set(["receiving.view"]))).toBe(true);
    expect(canUseDashboardWidget("actionable-alerts", new Set(["fifo_override.approve"]))).toBe(true);
  });
  it("R1/R7: requires one alternate source grant and every mandatory grant", () => {
    expect(canUseDashboardWidget("work-queue", new Set())).toBe(false);
    expect(canUseDashboardWidget("work-queue", new Set(["receiving.view"]))).toBe(true);
    expect(canUseDashboardWidget("work-queue", new Set(["fifo_override.approve"]))).toBe(true);
    expect(canUseDashboardWidget("inspection-queue", new Set(["inspection.perform"]))).toBe(true);
    expect(canUseDashboardWidget("inspection-queue", new Set(["inspection.perform", "pick_list.read"]))).toBe(true);
  });
  it("requires only the capabilities used by the selected widgets", () => {
    const configuration = {
      ...DEFAULT_DASHBOARD_CONFIGURATION,
      widgets: [
        {
          ...DEFAULT_DASHBOARD_CONFIGURATION.widgets[0]!,
          instanceId: "recent-receiving-1",
          widgetKey: "recent-receiving" as const,
          displayTitle: WIDGET_REGISTRY["recent-receiving"].label,
          layout: { ...WIDGET_REGISTRY["recent-receiving"].defaultLayout },
        },
        DEFAULT_DASHBOARD_CONFIGURATION.widgets.find((widget) => widget.widgetKey === "recent-activity")!,
      ],
    };

    expect(getRequiredWidgetCapabilities(configuration)).toEqual(["receiving.view"]);
  });

  it("does not allow a role to save a widget when its capability is missing", () => {
    const receivingConfiguration = {
      ...DEFAULT_DASHBOARD_CONFIGURATION,
      widgets: [{
        ...DEFAULT_DASHBOARD_CONFIGURATION.widgets[0]!,
        instanceId: "recent-receiving-1",
        widgetKey: "recent-receiving" as const,
        displayTitle: WIDGET_REGISTRY["recent-receiving"].label,
        layout: { ...WIDGET_REGISTRY["recent-receiving"].defaultLayout },
      }],
    };

    expect(hasWidgetCapabilities(receivingConfiguration, new Set())).toBe(false);
    expect(hasWidgetCapabilities(receivingConfiguration, new Set(["receiving.view"]))).toBe(true);
  });

  it("does not require financial access for any current dashboard widget", () => {
    expect(getRequiredWidgetCapabilities(DEFAULT_DASHBOARD_CONFIGURATION)).not.toContain("reporting.financial_read");
  });
});

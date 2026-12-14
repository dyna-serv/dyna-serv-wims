import { describe, expect, it } from "vitest";
import { DEFAULT_DASHBOARD_CONFIGURATION, WIDGET_REGISTRY } from "@/lib/dashboard/config";
import { getRequiredWidgetCapabilities, hasWidgetCapabilities } from "@/lib/dashboard/authorization";

describe("dashboard widget authorization", () => {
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

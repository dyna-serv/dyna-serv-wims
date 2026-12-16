import { describe, expect, it } from "vitest";
import { DEFAULT_DASHBOARD_CONFIGURATION, type DashboardConfiguration } from "@/lib/dashboard/config";
import {
  DASHBOARD_TEMPLATE_WIDGETS,
  parseDashboardWorkspace,
  restrictDashboardWorkspace,
  upgradeDashboardTemplateLayouts,
  upgradeDashboardWorkspace,
} from "@/lib/dashboard/workspace";

function makeWorkspace() {
  return upgradeDashboardWorkspace(DEFAULT_DASHBOARD_CONFIGURATION);
}

describe("daily productivity R2, R3, R7 — workspace validation", () => {
  it("removes revoked widgets and their pins from every saved layout", () => {
    const workspace = makeWorkspace();
    const layout = workspace.layouts[0]!;
    layout.configuration = { ...layout.configuration, widgets: [
      { instanceId: "notes", widgetKey: "announcement", displayTitle: "Notes", layout: { x: 0, y: 0, w: 6, h: 3 }, settings: {} },
      { instanceId: "stock", widgetKey: "low-stock", displayTitle: "Low stock", layout: { x: 6, y: 0, w: 6, h: 3 }, settings: {} },
    ] };
    layout.pinnedWidgetIds = ["stock", "notes"];
    workspace.layouts.push({ ...layout, id: "inventory", name: "Inventory" });
    const restricted = restrictDashboardWorkspace(workspace, new Set());
    expect(restricted.activeLayoutId).toBe(workspace.activeLayoutId);
    for (const entry of restricted.layouts) {
      expect(entry.configuration.widgets.map((widget) => widget.instanceId)).toEqual(["notes"]);
      expect(entry.pinnedWidgetIds).toEqual(["notes"]);
    }
  });
  it("upgrades the existing layout without losing widget settings", () => {
    const workspace = makeWorkspace();
    const parsed = parseDashboardWorkspace(workspace);
    expect(parsed.success).toBe(true);
    expect(workspace.layouts.find((layout) => layout.id === workspace.activeLayoutId)?.configuration)
      .toEqual(DEFAULT_DASHBOARD_CONFIGURATION);
    expect(workspace.layouts.length).toBeLessThanOrEqual(6);
  });

  it("defines complete approved starter widget sets for the three layouts", () => {
    for (const template of ["Daily Operations", "Inventory", "Review"] as const) {
      expect(DASHBOARD_TEMPLATE_WIDGETS[template]).toContain("activity-calendar");
      expect(DASHBOARD_TEMPLATE_WIDGETS[template]).toContain("personal-reminders");
    }
    expect(DASHBOARD_TEMPLATE_WIDGETS["Daily Operations"]).toEqual(expect.arrayContaining([
      "work-queue", "shift-summary", "actionable-alerts", "period-comparison",
      "activity-calendar", "personal-reminders", "low-stock", "quick-access",
    ]));
    expect(DASHBOARD_TEMPLATE_WIDGETS["Daily Operations"]).not.toContain("inventory-aging");
    expect(DASHBOARD_TEMPLATE_WIDGETS["Daily Operations"]).not.toContain("inspection-queue");
    expect(DASHBOARD_TEMPLATE_WIDGETS["Daily Operations"]).not.toContain("stock-count-progress");
    expect(DASHBOARD_TEMPLATE_WIDGETS.Inventory).toContain("inventory-aging");
    expect(DASHBOARD_TEMPLATE_WIDGETS.Inventory).toContain("stock-count-progress");
    expect(DASHBOARD_TEMPLATE_WIDGETS["Inventory"]).toContain("low-stock");
    expect(DASHBOARD_TEMPLATE_WIDGETS.Review).toContain("inspection-queue");
  });

  it("additively upgrades old named templates while preserving widget identity, settings, geometry, pins, and custom layouts", () => {
    const legacyConfiguration: DashboardConfiguration = {
      ...DEFAULT_DASHBOARD_CONFIGURATION,
      widgets: [
        {
          instanceId: "existing-stock-widget", widgetKey: "stock-health", displayTitle: "My stock view",
          layout: { x: 0, y: 0, w: 12, h: 7 }, settings: { format: "table" },
        },
        {
          instanceId: "operator-note", widgetKey: "announcement", displayTitle: "Shift notes",
          layout: { x: 0, y: 7, w: 12, h: 3 }, settings: { text: "Keep this note" },
        },
      ],
    };
    const base = upgradeDashboardWorkspace(legacyConfiguration);
    const daily = base.layouts[0]!;
    const custom = {
      id: "my-arrangement", name: "My Arrangement", configuration: legacyConfiguration,
      pinnedWidgetIds: ["operator-note"],
    };
    const parsed = parseDashboardWorkspace({
      ...base,
      layouts: [{ id: daily.id, name: daily.name, configuration: daily.configuration, pinnedWidgetIds: ["existing-stock-widget"] }, custom],
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;

    const originalCustomLayout = parsed.data.layouts[1]!;
    const upgraded = upgradeDashboardTemplateLayouts(parsed.data, new Set([
      "reporting.read", "inventory.read", "items.read", "receiving.view", "pick_list.read",
      "inspection.perform", "cycle_count.view", "fifo_override.approve",
    ]));
    const upgradedDaily = upgraded.layouts[0]!;
    const retainedStock = upgradedDaily.configuration.widgets.find((widget) => widget.instanceId === "existing-stock-widget")!;
    const retainedNote = upgradedDaily.configuration.widgets.find((widget) => widget.instanceId === "operator-note")!;
    const keys = upgradedDaily.configuration.widgets.map((widget) => widget.widgetKey);

    expect(upgradedDaily.templateVersion).toBe(2);
    expect(keys).toEqual(expect.arrayContaining([...DASHBOARD_TEMPLATE_WIDGETS["Daily Operations"]]));
    expect(new Set(keys).size).toBe(keys.length);
    expect(upgraded.layouts.map((layout) => layout.name)).toEqual(expect.arrayContaining([
      "Daily Operations", "Inventory", "Review", "My Arrangement",
    ]));
    expect(retainedStock).toMatchObject({ layout: { x: 0, y: 0, w: 12, h: 7 }, settings: { format: "table" } });
    expect(retainedNote).toMatchObject({ layout: { x: 0, y: 7, w: 12, h: 3 }, settings: { text: "Keep this note" } });
    expect(upgradedDaily.pinnedWidgetIds).toEqual(["existing-stock-widget"]);
    expect(upgraded.layouts[1]?.configuration).toEqual(originalCustomLayout.configuration);
    expect(upgraded.layouts[1]?.pinnedWidgetIds).toEqual(originalCustomLayout.pinnedWidgetIds);
    expect(upgradeDashboardTemplateLayouts(upgraded, new Set([
      "reporting.read", "inventory.read", "items.read", "receiving.view", "pick_list.read",
      "inspection.perform", "cycle_count.view", "fifo_override.approve",
    ]))).toEqual(upgraded);
  });

  it("adds only widgets authorized for the caller before normal workspace capability filtering", () => {
    const base = upgradeDashboardWorkspace({
      ...DEFAULT_DASHBOARD_CONFIGURATION,
      widgets: [{
        instanceId: "stock", widgetKey: "stock-health", displayTitle: "Stock",
        layout: { x: 0, y: 0, w: 12, h: 7 }, settings: {},
      }],
    });
    const parsed = parseDashboardWorkspace({
      ...base,
      layouts: [{ ...base.layouts[0]!, templateVersion: 1 }],
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    const upgraded = upgradeDashboardTemplateLayouts(parsed.data, new Set(["receiving.view"]));
    const filtered = restrictDashboardWorkspace(upgraded, new Set(["receiving.view"]));
    const keys = filtered.layouts[0]!.configuration.widgets.map((widget) => widget.widgetKey);
    expect(keys).toContain("work-queue");
    expect(keys).toContain("shift-summary");
    expect(keys).not.toContain("activity-calendar");
    expect(keys).not.toContain("inspection-queue");
    expect(keys).not.toContain("stock-count-progress");
    expect(keys).not.toContain("stock-health");
  });

  it("rejects unknown active layouts and duplicate layout IDs", () => {
    const workspace = makeWorkspace();
    expect(parseDashboardWorkspace({ ...workspace, activeLayoutId: "missing" }).success).toBe(false);
    expect(parseDashboardWorkspace({ ...workspace, layouts: [workspace.layouts[0], workspace.layouts[0]] }).success).toBe(false);
  });

  it("rejects pins that do not reference widgets in their own layout", () => {
    const workspace = makeWorkspace();
    const layout = workspace.layouts[0]!;
    expect(parseDashboardWorkspace({ ...workspace, layouts: [{ ...layout, pinnedWidgetIds: ["missing-widget"] }], activeLayoutId: layout.id }).success).toBe(false);
    const id = layout.configuration.widgets[0]!.instanceId;
    expect(parseDashboardWorkspace({ ...workspace, layouts: [{ ...layout, pinnedWidgetIds: [id, id] }], activeLayoutId: layout.id }).success).toBe(false);
  });

  it("bounds saved layouts and views and rejects unsupported filter content", () => {
    const workspace = makeWorkspace();
    const layout = workspace.layouts[0]!;
    expect(parseDashboardWorkspace({ ...workspace, layouts: Array.from({ length: 7 }, (_, i) => ({ ...layout, id: `layout-${i}` })), activeLayoutId: "layout-0" }).success).toBe(false);
    expect(parseDashboardWorkspace({ ...workspace, views: Array.from({ length: 21 }, (_, i) => ({ id: `view-${i}`, name: `View ${i}`, filters: {} })) }).success).toBe(false);
    expect(parseDashboardWorkspace({ ...workspace, views: [{ id: "view-1", name: "Invalid", filters: { query: "SELECT *" } }] }).success).toBe(false);
  });
});

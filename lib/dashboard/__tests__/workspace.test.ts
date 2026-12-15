import { describe, expect, it } from "vitest";
import { DEFAULT_DASHBOARD_CONFIGURATION } from "@/lib/dashboard/config";
import { parseDashboardWorkspace, restrictDashboardWorkspace, upgradeDashboardWorkspace } from "@/lib/dashboard/workspace";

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

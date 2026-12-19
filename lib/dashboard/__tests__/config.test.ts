import { describe, expect, it } from "vitest";
import {
  DASHBOARD_SCHEMA_VERSION,
  DEFAULT_DASHBOARD_CONFIGURATION,
  WIDGET_REGISTRY,
  normalizeDashboardConfiguration,
  parseDashboardConfiguration,
  validateLayout,
} from "@/lib/dashboard/config";
import { dashboardDateRangeStart, isDashboardFilterOptionValid } from "@/lib/dashboard/filters";

describe("dashboard configuration contract", () => {
  it("provides a versioned default with unique, non-overlapping widgets", () => {
    expect(DEFAULT_DASHBOARD_CONFIGURATION.schemaVersion).toBe(DASHBOARD_SCHEMA_VERSION);
    expect(DEFAULT_DASHBOARD_CONFIGURATION.widgets.length).toBeGreaterThan(0);
    expect(validateLayout(DEFAULT_DASHBOARD_CONFIGURATION.widgets)).toEqual({ ok: true });
  });

  it("places the featured operational widgets in the recommended hierarchy", () => {
    const keys = DEFAULT_DASHBOARD_CONFIGURATION.widgets.map((widget) => widget.widgetKey);
    expect(keys).toEqual(expect.arrayContaining([
      "work-queue", "shift-summary", "actionable-alerts", "period-comparison",
      "activity-calendar", "personal-reminders", "movement-trend",
      "location-occupancy", "low-stock", "quick-access", "recent-activity",
    ]));
    expect(keys).not.toContain("inventory-aging");
    expect(keys).not.toContain("inspection-queue");
    expect(keys).not.toContain("stock-count-progress");
    const widget = (key: string) => DEFAULT_DASHBOARD_CONFIGURATION.widgets.find((entry) => entry.widgetKey === key)!;
    expect(widget("work-queue")).toMatchObject({ displayTitle: "Current Work", layout: { x: 0, y: 0, w: 7 } });
    expect(widget("activity-calendar")).toMatchObject({ layout: { x: 7, y: 0, w: 5 } });
    expect(widget("actionable-alerts")).toMatchObject({ displayTitle: "Needs Attention", layout: { x: 7, y: 8, w: 5 } });
    expect(widget("movement-trend")).toMatchObject({ displayTitle: "Inventory Overview", layout: { x: 0, y: 8, w: 7 } });
    expect(widget("personal-reminders").layout.y).toBeGreaterThan(widget("movement-trend").layout.y);
    expect(Object.keys(WIDGET_REGISTRY)).not.toContain("hourly-throughput");
    expect(Object.keys(WIDGET_REGISTRY)).not.toContain("order-pipeline");
  });

  it("accepts a valid saved configuration and trims user text", () => {
    const parsed = parseDashboardConfiguration({
      title: "  Warehouse Overview  ",
      description: "  Shift notes  ",
      schemaVersion: DASHBOARD_SCHEMA_VERSION,
      widgets: [
        {
          instanceId: "stock-1",
          widgetKey: "stock-health",
          displayTitle: "  Stock Health  ",
          layout: { x: 0, y: 0, w: 4, h: 3 },
          settings: {},
        },
      ],
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.title).toBe("Warehouse Overview");
    expect(parsed.data.description).toBe("Shift notes");
    expect(parsed.data.widgets[0].displayTitle).toBe("Stock Health");
  });

  it("rejects unknown widgets and out-of-range layout dimensions", () => {
    const parsed = parseDashboardConfiguration({
      title: "Dashboard",
      description: null,
      schemaVersion: DASHBOARD_SCHEMA_VERSION,
      widgets: [
        {
          instanceId: "bad-1",
          widgetKey: "made-up-widget",
          displayTitle: "Bad",
          layout: { x: 0, y: 0, w: 99, h: 0 },
          settings: {},
        },
      ],
    });

    expect(parsed.success).toBe(false);
  });

  it("rejects overlapping widgets instead of silently saving a broken layout", () => {
    const result = validateLayout([
      {
        instanceId: "a",
        widgetKey: "stock-health",
        displayTitle: "A",
        layout: { x: 0, y: 0, w: 4, h: 3 },
        settings: {},
      },
      {
        instanceId: "b",
        widgetKey: "low-stock",
        displayTitle: "B",
        layout: { x: 2, y: 1, w: 4, h: 3 },
        settings: {},
      },
    ]);

    expect(result).toEqual({ ok: false, reason: "overlap" });
  });

  it("normalizes omitted optional settings and preserves registry-owned widget keys", () => {
    const normalized = normalizeDashboardConfiguration({
      title: "Dashboard",
      description: "",
      schemaVersion: DASHBOARD_SCHEMA_VERSION,
      widgets: [
        {
          instanceId: "stock-1",
          widgetKey: "stock-health",
          displayTitle: "Stock Health",
          layout: { x: 0, y: 0, w: 4, h: 3 },
        },
      ],
    });

    expect(normalized.widgets[0].settings).toEqual({});
    expect(WIDGET_REGISTRY["stock-health"]).toBeDefined();
  });

  it("rejects unsupported settings and visualization formats", () => {
    const unsupportedSettings = parseDashboardConfiguration({
      title: "Dashboard",
      description: null,
      schemaVersion: DASHBOARD_SCHEMA_VERSION,
      widgets: [{
        instanceId: "stock-1",
        widgetKey: "stock-health",
        displayTitle: "Stock Health",
        layout: { x: 0, y: 0, w: 4, h: 3 },
        settings: { arbitraryQuery: "select * from lots" },
      }],
    });
    const unsupportedFormat = parseDashboardConfiguration({
      title: "Dashboard",
      description: null,
      schemaVersion: DASHBOARD_SCHEMA_VERSION,
      widgets: [{
        instanceId: "stock-1",
        widgetKey: "stock-health",
        displayTitle: "Stock Health",
        layout: { x: 0, y: 0, w: 4, h: 3 },
        settings: { format: "raw-sql" },
      }],
    });

    expect(unsupportedSettings.success).toBe(false);
    expect(unsupportedFormat.success).toBe(false);
  });

  it("migrates older no-op formats to each widget's rendered format without dropping the layout", () => {
    const parsed = parseDashboardConfiguration({
      title: "Dashboard",
      description: null,
      schemaVersion: DASHBOARD_SCHEMA_VERSION,
      widgets: [
        {
          instanceId: "receiving-1",
          widgetKey: "receiving-volume",
          displayTitle: "Receiving",
          layout: { x: 0, y: 0, w: 4, h: 3 },
          settings: { format: "bar" },
        },
        {
          instanceId: "model-1",
          widgetKey: "inventory-model-summary",
          displayTitle: "Models",
          layout: { x: 4, y: 0, w: 4, h: 3 },
          settings: { format: "donut" },
        },
      ],
    });

    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.widgets.map((widget) => widget.settings.format)).toEqual(["kpi", "kpi"]);
  });

  it("accepts bounded filters only on widgets whose loaders support them", () => {
    const movement = parseDashboardConfiguration({
      title: "Dashboard",
      description: null,
      schemaVersion: DASHBOARD_SCHEMA_VERSION,
      widgets: [{ instanceId: "movement-1", widgetKey: "movement-trend", displayTitle: "Movement", layout: { x: 0, y: 0, w: 8, h: 6 }, settings: { dateRange: "90d", inventoryModel: "trading" } }],
    });
    const stock = parseDashboardConfiguration({
      title: "Dashboard",
      description: null,
      schemaVersion: DASHBOARD_SCHEMA_VERSION,
      widgets: [{ instanceId: "stock-1", widgetKey: "stock-health", displayTitle: "Stock", layout: { x: 0, y: 0, w: 12, h: 5 }, settings: { dateRange: "90d" } }],
    });

    expect(movement.success).toBe(true);
    expect(stock.success).toBe(false);
  });

  it("preserves distinct settings for duplicate instances of the same widget", () => {
    const parsed = parseDashboardConfiguration({
      title: "Dashboard",
      description: null,
      schemaVersion: DASHBOARD_SCHEMA_VERSION,
      widgets: [
        { instanceId: "movement-7d", widgetKey: "movement-trend", displayTitle: "Recent movement", layout: { x: 0, y: 0, w: 6, h: 6 }, settings: { dateRange: "7d", inventoryModel: "vmi" } },
        { instanceId: "movement-90d", widgetKey: "movement-trend", displayTitle: "Quarter movement", layout: { x: 6, y: 0, w: 6, h: 6 }, settings: { dateRange: "90d", inventoryModel: "trading" } },
      ],
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.widgets.map((widget) => widget.settings.dateRange)).toEqual(["7d", "90d"]);
  });

  it("maps date presets to a bounded server-side start and validates IDs against authorized options", () => {
    const now = new Date("2026-12-15T10:00:00.000Z");
    expect(dashboardDateRangeStart("7d", now, "UTC")?.toISOString()).toBe("2026-12-09T00:00:00.000Z");
    expect(dashboardDateRangeStart("7d", now, "Asia/Manila")?.toISOString()).toBe("2026-12-08T16:00:00.000Z");
    const options = { locations: [{ id: "loc-1", label: "A1" }], organizations: [{ id: "org-1", name: "North" }], canChooseLocation: true, canChooseOrganization: false };
    expect(isDashboardFilterOptionValid("movement-trend", "locationId", "loc-1", options)).toBe(true);
    expect(isDashboardFilterOptionValid("movement-trend", "locationId", "loc-2", options)).toBe(false);
    expect(isDashboardFilterOptionValid("movement-trend", "organizationId", "org-1", options)).toBe(false);
    expect(isDashboardFilterOptionValid("stock-health", "locationId", "loc-1", options)).toBe(false);
  });
});

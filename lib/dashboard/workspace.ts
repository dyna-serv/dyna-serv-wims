import { z } from "zod";
import {
  DEFAULT_DASHBOARD_CONFIGURATION,
  WIDGET_REGISTRY,
  parseDashboardConfiguration,
  type DashboardWidget,
  type WidgetKey,
  type DashboardConfiguration,
} from "./config";
import { canUseDashboardWidget } from "./authorization";

export type DashboardTemplate = "Daily Operations" | "Inventory" | "Review";
export const DASHBOARD_TEMPLATE_VERSION = 6;

/** Approved widget sets used by new layouts and additive template upgrades. */
export const DASHBOARD_TEMPLATE_WIDGETS: Record<DashboardTemplate, readonly WidgetKey[]> = {
  "Daily Operations": [
    "work-queue", "activity-calendar", "stock-health", "location-occupancy", "recent-activity",
  ],
  Inventory: [
    "stock-health", "location-occupancy", "inventory-aging", "low-stock", "stock-count-progress",
    "movement-trend", "activity-calendar", "personal-reminders", "recent-activity", "quick-access",
  ],
  Review: [
    "work-queue", "shift-summary", "actionable-alerts", "period-comparison", "inspection-queue",
    "activity-calendar", "personal-reminders", "recent-activity", "quick-access",
  ],
};

const id = z.string().trim().min(1).max(80);
const name = z.string().trim().min(1).max(120);
const filtersSchema = z.object({
  dateRange: z.enum(["today", "7d", "30d", "90d", "month_to_date"]).optional(),
  locationId: z.string().uuid().optional(),
  organizationId: z.string().uuid().optional(),
  inventoryModel: z.enum(["vmi", "trading", "supplies", "all"]).optional(),
}).strict();

const configurationSchema = z.unknown().transform((value, context): DashboardConfiguration => {
  const parsed = parseDashboardConfiguration(value);
  if (!parsed.success) {
    context.addIssue({ code: "custom", message: "Invalid dashboard configuration" });
    return z.NEVER;
  }
  return parsed.data;
});

const workspaceSchema = z.object({
  version: z.literal(1),
  templateVersion: z.number().int().min(1).max(DASHBOARD_TEMPLATE_VERSION).default(1),
  activeLayoutId: id,
  layouts: z.array(z.object({
    id,
    name,
    templateVersion: z.number().int().min(1).max(DASHBOARD_TEMPLATE_VERSION).default(1),
    configuration: configurationSchema,
    pinnedWidgetIds: z.array(id).max(24),
  }).strict()).min(1).max(6),
  views: z.array(z.object({
    id,
    name,
    filters: filtersSchema,
  }).strict()).max(20),
}).strict().superRefine((workspace, context) => {
  const layoutIds = new Set(workspace.layouts.map((layout) => layout.id));
  const viewIds = new Set(workspace.views.map((view) => view.id));
  if (layoutIds.size !== workspace.layouts.length || !layoutIds.has(workspace.activeLayoutId) ||
      viewIds.size !== workspace.views.length) {
    context.addIssue({ code: "custom", message: "Invalid workspace references" });
  }
  workspace.layouts.forEach((layout, index) => {
    const widgets = new Set(layout.configuration.widgets.map((widget) => widget.instanceId));
    if (new Set(layout.pinnedWidgetIds).size !== layout.pinnedWidgetIds.length ||
        layout.pinnedWidgetIds.some((widgetId) => !widgets.has(widgetId))) {
      context.addIssue({ code: "custom", path: ["layouts", index, "pinnedWidgetIds"], message: "Invalid pinned widgets" });
    }
  });
});

export type DashboardWorkspace = z.infer<typeof workspaceSchema>;
export type DashboardSavedView = DashboardWorkspace["views"][number];

export function parseDashboardWorkspace(input: unknown) {
  return workspaceSchema.safeParse(input);
}

export function upgradeDashboardWorkspace(configuration: DashboardConfiguration): DashboardWorkspace {
  const isPriorDefault = isPriorDefaultDashboardConfiguration(configuration);
  const isPreviousRecommendedDefault = isPreviousRecommendedDashboardConfiguration(configuration);
  const isRemovableCardsDefault = isPreviousCompactDashboardConfiguration(configuration);
  return {
    version: 1,
    templateVersion: isPriorDefault ? 1 : isPreviousRecommendedDefault ? 2 : isRemovableCardsDefault ? 4 : DASHBOARD_TEMPLATE_VERSION,
    activeLayoutId: "daily-operations",
    layouts: [{
      id: "daily-operations",
      name: "Daily Operations",
      templateVersion: isPriorDefault ? 1 : isPreviousRecommendedDefault ? 2 : isRemovableCardsDefault ? 4 : DASHBOARD_TEMPLATE_VERSION,
      configuration,
      pinnedWidgetIds: [],
    }],
    views: [],
  };
}

/**
 * Upgrade only recognized old templates. Existing widgets, settings, layout
 * coordinates, and pins are preserved; new widgets are appended below them.
 * Versioning makes this additive merge idempotent on old saved workspaces.
 */
export function upgradeDashboardTemplateLayouts(
  workspace: DashboardWorkspace,
  grants: ReadonlySet<string>,
): DashboardWorkspace {
  const upgradedLayouts = workspace.layouts.map((layout) => {
    if (layout.templateVersion >= DASHBOARD_TEMPLATE_VERSION) return layout;
    if (layout.name === "Daily Operations" && layout.pinnedWidgetIds.length === 0 && (
      isPreviousRecommendedDashboardConfiguration(layout.configuration) ||
      isPreviousCompactDashboardConfiguration(layout.configuration)
    )) {
      return {
        ...layout,
        templateVersion: DASHBOARD_TEMPLATE_VERSION,
        configuration: DEFAULT_DASHBOARD_CONFIGURATION,
      };
    }
    const template = isDashboardTemplate(layout.name) ? layout.name : null;
    if (!template) return layout;

    const existingKeys = new Set(layout.configuration.widgets.map((widget) => widget.widgetKey));
    const additions = DASHBOARD_TEMPLATE_WIDGETS[template].filter((key) =>
      !existingKeys.has(key) && canUseDashboardWidget(key, grants),
    );
    if (!additions.length) return { ...layout, templateVersion: DASHBOARD_TEMPLATE_VERSION };

    let nextY = layout.configuration.widgets.reduce(
      (bottom, widget) => Math.max(bottom, widget.layout.y + widget.layout.h), 0,
    );
    const widgets = [...layout.configuration.widgets];
    for (let index = 0; index < additions.length; index += 2) {
      const rowKeys = additions.slice(index, index + 2);
      const rowHeight = Math.max(...rowKeys.map((key) => WIDGET_REGISTRY[key].minSize.h));
      rowKeys.forEach((key, column) => {
        const definition = WIDGET_REGISTRY[key];
        widgets.push({
          instanceId: upgradedWidgetId(layout.id, key, widgets),
          widgetKey: key,
          displayTitle: definition.label,
          layout: { x: column * 6, y: nextY, w: 6, h: rowHeight },
          settings: {},
        });
      });
      nextY += rowHeight;
    }
    return {
      ...layout,
      templateVersion: DASHBOARD_TEMPLATE_VERSION,
      configuration: { ...layout.configuration, widgets },
    };
  });

  let layouts = upgradedLayouts;
  if (workspace.templateVersion < DASHBOARD_TEMPLATE_VERSION) {
    for (const template of ["Daily Operations", "Inventory", "Review"] as const) {
      if (layouts.length >= 6 || layouts.some((layout) => layout.name === template)) continue;
      layouts = [...layouts, createTemplateLayout(template, workspace, grants, layouts)];
    }
  }

  return {
    ...workspace,
    templateVersion: DASHBOARD_TEMPLATE_VERSION,
    layouts,
  };
}

function createTemplateLayout(
  template: DashboardTemplate,
  workspace: DashboardWorkspace,
  grants: ReadonlySet<string>,
  layouts: DashboardWorkspace["layouts"],
): DashboardWorkspace["layouts"][number] {
  const active = workspace.layouts.find((layout) => layout.id === workspace.activeLayoutId)!;
  let keys = DASHBOARD_TEMPLATE_WIDGETS[template].filter((key) => canUseDashboardWidget(key, grants));
  if (!keys.length && canUseDashboardWidget("quick-access", grants)) keys = ["quick-access"];
  const widgets: DashboardWidget[] = [];
  if (template === "Daily Operations") {
    const availableDefaults = DEFAULT_DASHBOARD_CONFIGURATION.widgets.filter((widget) =>
      canUseDashboardWidget(widget.widgetKey, grants),
    );
    widgets.push(...availableDefaults.map((widget) => ({
      ...widget,
      layout: { ...widget.layout },
      settings: { ...widget.settings },
    })));
  }
  const rowHeight = Math.max(6, ...keys.map((key) => WIDGET_REGISTRY[key].minSize.h));
  if (template !== "Daily Operations") keys.forEach((key, index) => {
    const definition = WIDGET_REGISTRY[key];
    const x = index % 2 === 0 ? 0 : 6;
    const y = Math.floor(index / 2) * rowHeight;
    widgets.push({
      instanceId: upgradedWidgetId(template.toLowerCase().replace(/ /g, "-"), key, widgets),
      widgetKey: key,
      displayTitle: definition.label,
      layout: { x, y, w: 6, h: rowHeight },
      settings: {},
    });
  });
  const baseId = template.toLowerCase().replace(/ /g, "-");
  let id = baseId;
  let suffix = 2;
  while (layouts.some((layout) => layout.id === id)) id = `${baseId}-${suffix++}`;
  return {
    id,
    name: template,
    templateVersion: DASHBOARD_TEMPLATE_VERSION,
    configuration: {
      ...active.configuration,
      title: template,
      widgets,
    },
    pinnedWidgetIds: [],
  };
}

function isDashboardTemplate(name: string): name is DashboardTemplate {
  return name === "Daily Operations" || name === "Inventory" || name === "Review";
}

function upgradedWidgetId(layoutId: string, widgetKey: WidgetKey, widgets: DashboardWidget[]): string {
  const prefix = `template-${layoutId.replace(/[^a-zA-Z0-9-]/g, "-").slice(0, 32)}-${widgetKey}`;
  const existingIds = new Set(widgets.map((widget) => widget.instanceId));
  let id = prefix.slice(0, 80);
  let suffix = 2;
  while (existingIds.has(id)) {
    id = `${prefix.slice(0, 76)}-${suffix++}`;
  }
  return id;
}

function isPriorDefaultDashboardConfiguration(configuration: DashboardConfiguration): boolean {
  const priorDefault = [
    { instanceId: "stock-health-1", widgetKey: "stock-health", title: "Inventory Health & Operations", layout: { x: 0, y: 0, w: 12, h: 7 } },
    { instanceId: "movement-trend-1", widgetKey: "movement-trend", title: "Monthly Flow Movement", layout: { x: 0, y: 7, w: 8, h: 6 } },
    { instanceId: "location-occupancy-1", widgetKey: "location-occupancy", title: "Warehouse Occupancy", layout: { x: 8, y: 7, w: 4, h: 6 } },
    { instanceId: "delivery-performance-1", widgetKey: "delivery-performance", title: "Delivery Conformance", layout: { x: 0, y: 13, w: 12, h: 7 } },
    { instanceId: "recent-activity-1", widgetKey: "recent-activity", title: "Recent Activity", layout: { x: 0, y: 20, w: 12, h: 5 } },
    { instanceId: "outgoing-volume-1", widgetKey: "outgoing-volume", title: "Monthly Outgoing", layout: { x: 0, y: 25, w: 4, h: 6 } },
    { instanceId: "weekly-outgoing-trend-1", widgetKey: "weekly-outgoing-trend", title: "Weekly Outgoing Trend", layout: { x: 4, y: 25, w: 8, h: 6 } },
  ] as const;
  if (configuration.title !== "Operations Dashboard" || configuration.description !== null || configuration.widgets.length !== priorDefault.length) return false;
  return priorDefault.every(({ instanceId, widgetKey, title, layout }) => {
    const widget = configuration.widgets.find((entry) => entry.instanceId === instanceId);
    return widget?.widgetKey === widgetKey && widget.displayTitle === title &&
      Object.keys(widget.settings).length === 0 &&
      widget.layout.x === layout.x && widget.layout.y === layout.y &&
      widget.layout.w === layout.w && widget.layout.h === layout.h;
  });
}

/** Match only the untouched former recommended layout; user-edited layouts are preserved. */
function isPreviousRecommendedDashboardConfiguration(configuration: DashboardConfiguration): boolean {
  const previousDefault = [
    ["stock-health-1", "stock-health", "Inventory Health & Operations", 0, 0, 12, 7],
    ["work-queue-1", "work-queue", "My Work Queue", 0, 7, 6, 6],
    ["shift-summary-1", "shift-summary", "Shift Summary", 6, 7, 6, 6],
    ["actionable-alerts-1", "actionable-alerts", "Actionable Alerts", 0, 13, 4, 6],
    ["period-comparison-1", "period-comparison", "Period Comparison", 4, 13, 4, 6],
    ["low-stock-1", "low-stock", "Low Stock Items", 8, 13, 4, 6],
    ["activity-calendar-1", "activity-calendar", "Activity Calendar", 0, 19, 6, 6],
    ["personal-reminders-1", "personal-reminders", "My Reminders", 6, 19, 6, 6],
    ["movement-trend-1", "movement-trend", "Monthly Flow Movement", 0, 25, 8, 7],
    ["location-occupancy-1", "location-occupancy", "Warehouse Occupancy", 8, 25, 4, 7],
    ["quick-access-1", "quick-access", "Quick Access", 0, 32, 6, 6],
    ["outgoing-volume-1", "outgoing-volume", "Monthly Outgoing", 6, 32, 6, 6],
    ["weekly-outgoing-trend-1", "weekly-outgoing-trend", "Weekly Outgoing Trend", 0, 38, 12, 6],
    ["delivery-performance-1", "delivery-performance", "Delivery Conformance", 0, 44, 12, 6],
    ["recent-activity-1", "recent-activity", "Recent Activity", 0, 50, 12, 5],
  ] as const;
  if (configuration.title !== "Operations Dashboard" || configuration.description !== null || configuration.widgets.length !== previousDefault.length) return false;
  return previousDefault.every(([instanceId, widgetKey, title, x, y, w, h]) => {
    const widget = configuration.widgets.find((entry) => entry.instanceId === instanceId);
    return widget?.widgetKey === widgetKey && widget.displayTitle === title &&
      Object.keys(widget.settings).length === 0 && widget.layout.x === x && widget.layout.y === y &&
      widget.layout.w === w && widget.layout.h === h;
  });
}

/** Match the untouched previous recommended layouts that included removed cards. */
function isPreviousCompactDashboardConfiguration(configuration: DashboardConfiguration): boolean {
  const base = [
    { instanceId: "work-queue-1", widgetKey: "work-queue" as const, displayTitle: "Current Work", layout: { x: 0, y: 0, w: 7, h: 8 }, settings: {} },
    { instanceId: "activity-calendar-1", widgetKey: "activity-calendar" as const, displayTitle: "Calendar", layout: { x: 7, y: 0, w: 5, h: 8 }, settings: {} },
    { instanceId: "movement-trend-1", widgetKey: "movement-trend" as const, displayTitle: "Inventory Overview", layout: { x: 0, y: 8, w: 7, h: 7 }, settings: {} },
    { instanceId: "stock-health-1", widgetKey: "stock-health" as const, displayTitle: "Inventory Health & Operations", layout: { x: 0, y: 15, w: 12, h: 7 }, settings: {} },
    { instanceId: "shift-summary-1", widgetKey: "shift-summary" as const, displayTitle: "Shift Summary", layout: { x: 0, y: 22, w: 6, h: 6 }, settings: {} },
    { instanceId: "period-comparison-1", widgetKey: "period-comparison" as const, displayTitle: "Period Comparison", layout: { x: 6, y: 22, w: 6, h: 6 }, settings: {} },
    { instanceId: "personal-reminders-1", widgetKey: "personal-reminders" as const, displayTitle: "My Reminders", layout: { x: 4, y: 28, w: 4, h: 6 }, settings: {} },
    { instanceId: "location-occupancy-1", widgetKey: "location-occupancy" as const, displayTitle: "Warehouse Occupancy", layout: { x: 8, y: 28, w: 4, h: 7 }, settings: {} },
    { instanceId: "quick-access-1", widgetKey: "quick-access" as const, displayTitle: "Quick Access", layout: { x: 0, y: 41, w: 6, h: 6 }, settings: {} },
    { instanceId: "outgoing-volume-1", widgetKey: "outgoing-volume" as const, displayTitle: "Monthly Outgoing", layout: { x: 6, y: 41, w: 6, h: 6 }, settings: {} },
    { instanceId: "weekly-outgoing-trend-1", widgetKey: "weekly-outgoing-trend" as const, displayTitle: "Weekly Outgoing Trend", layout: { x: 0, y: 35, w: 12, h: 6 }, settings: {} },
    { instanceId: "delivery-performance-1", widgetKey: "delivery-performance" as const, displayTitle: "Delivery Conformance", layout: { x: 0, y: 47, w: 12, h: 6 }, settings: {} },
    { instanceId: "recent-activity-1", widgetKey: "recent-activity" as const, displayTitle: "Recent Activity", layout: { x: 0, y: 53, w: 12, h: 5 }, settings: {} },
  ] as const;
  const removable = [
    { instanceId: "actionable-alerts-1", widgetKey: "actionable-alerts" as const, displayTitle: "Needs Attention", layout: { x: 7, y: 8, w: 5, h: 7 }, settings: {} },
    { instanceId: "low-stock-1", widgetKey: "low-stock" as const, displayTitle: "Low Stock Items", layout: { x: 0, y: 28, w: 4, h: 6 }, settings: {} },
  ];
  const expected = [
    ...base,
    removable[1]!,
    ...(configuration.widgets.some((widget) => widget.instanceId === removable[0].instanceId) ? [removable[0]] : []),
  ];
  if (configuration.title !== "Operations Dashboard" || configuration.description !== null || configuration.widgets.length !== expected.length) return false;
  return expected.every(({ instanceId, widgetKey, displayTitle, layout, settings }) => {
    const widget = configuration.widgets.find((entry) => entry.instanceId === instanceId);
    return widget?.widgetKey === widgetKey && widget.displayTitle === displayTitle &&
      JSON.stringify(widget.settings) === JSON.stringify(settings) &&
      widget.layout.x === layout.x && widget.layout.y === layout.y &&
      widget.layout.w === layout.w && widget.layout.h === layout.h;
  });
}

/** Remove revoked widgets and their pins before sending a workspace to the client. */
export function restrictDashboardWorkspace(workspace: DashboardWorkspace, grants: ReadonlySet<string>): DashboardWorkspace {
  return {
    ...workspace,
    layouts: workspace.layouts.map((layout) => {
      const widgets = layout.configuration.widgets.filter((widget) => canUseDashboardWidget(widget.widgetKey, grants));
      if (!widgets.length) {
        widgets.push({
          instanceId: "quick-access-fallback",
          widgetKey: "quick-access",
          displayTitle: "Quick Access",
          layout: { x: 0, y: 0, w: 6, h: 4 },
          settings: {},
        });
      }
      const ids = new Set(widgets.map((widget) => widget.instanceId));
      return { ...layout, configuration: { ...layout.configuration, widgets }, pinnedWidgetIds: layout.pinnedWidgetIds.filter((widgetId) => ids.has(widgetId)) };
    }),
  };
}

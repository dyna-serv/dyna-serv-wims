import { z } from "zod";

export const DASHBOARD_SCHEMA_VERSION = 1 as const;
export const DESKTOP_GRID_COLUMNS = 12;

const formatSettingsSchema = z.object({
  format: z.string().trim().min(1).max(20).optional(),
}).strict();

const analyticsFilterSettingsSchema = formatSettingsSchema.extend({
  dateRange: z.enum(["today", "7d", "30d", "90d", "month_to_date"]).optional(),
  locationId: z.string().uuid().optional(),
  organizationId: z.string().uuid().optional(),
  inventoryModel: z.enum(["vmi", "trading", "supplies", "all"]).optional(),
}).strict();

const recentFilterSettingsSchema = analyticsFilterSettingsSchema.extend({
  recordLimit: z.number().int().min(1).max(50).optional(),
  sortOrder: z.enum(["newest", "oldest"]).optional(),
}).strict();

const recentReceivingSettingsSchema = formatSettingsSchema.extend({
  dateRange: z.enum(["today", "7d", "30d", "90d", "month_to_date"]).optional(),
  organizationId: z.string().uuid().optional(),
  inventoryModel: z.enum(["vmi", "trading", "supplies", "all"]).optional(),
  recordLimit: z.number().int().min(1).max(50).optional(),
  sortOrder: z.enum(["newest", "oldest"]).optional(),
}).strict();

const recentActivitySettingsSchema = formatSettingsSchema.extend({
  dateRange: z.enum(["today", "7d", "30d", "90d", "month_to_date"]).optional(),
  organizationId: z.string().uuid().optional(),
  inventoryModel: z.enum(["vmi", "trading", "supplies", "all"]).optional(),
  recordLimit: z.number().int().min(1).max(50).optional(),
  sortOrder: z.enum(["newest", "oldest"]).optional(),
}).strict();

const announcementSettingsSchema = z.object({
  text: z.string().max(2000).optional(),
}).strict();

const periodSettingsSchema = z.object({
  period: z.enum(["today", "week", "custom"]).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
}).strict().refine((value) => value.period !== "custom" || Boolean(value.from && value.to && value.from <= value.to), {
  message: "Choose a valid date range.",
});

const WIDGET_SETTINGS_SCHEMAS = {
  "stock-health": formatSettingsSchema,
  "receiving-volume": formatSettingsSchema,
  "outgoing-volume": analyticsFilterSettingsSchema,
  "weekly-outgoing-trend": analyticsFilterSettingsSchema,
  "low-stock": formatSettingsSchema,
  "recent-receiving": recentReceivingSettingsSchema,
  "recent-outgoing": recentFilterSettingsSchema,
  "location-occupancy": z.object({ format: z.string().trim().min(1).max(20).optional(), locationId: z.string().uuid().optional(), organizationId: z.string().uuid().optional(), inventoryModel: z.enum(["vmi", "trading", "supplies", "all"]).optional() }).strict(),
  "inventory-model-summary": analyticsFilterSettingsSchema,
  "movement-trend": analyticsFilterSettingsSchema,
  "delivery-performance": analyticsFilterSettingsSchema,
  "pick-list-summary": formatSettingsSchema,
  "recent-activity": recentActivitySettingsSchema,
  "quick-access": z.object({}).strict(),
  announcement: announcementSettingsSchema,
  "work-queue": z.object({}).strict(),
  "shift-summary": periodSettingsSchema,
  "actionable-alerts": z.object({}).strict(),
  "period-comparison": z.object({ period: z.enum(["today", "week"]).optional() }).strict(),
  "inventory-aging": z.object({}).strict(),
  "inspection-queue": z.object({}).strict(),
  "stock-count-progress": z.object({}).strict(),
  "activity-calendar": formatSettingsSchema,
  "personal-reminders": z.object({}).strict(),
} as const;

export const WIDGET_REGISTRY = {
  "stock-health": {
    key: "stock-health",
    label: "Stock Health Summary",
    formats: ["kpi", "table"] as const,
    requiredCapabilities: ["reporting.read"] as const,
    defaultLayout: { x: 0, y: 0, w: 12, h: 7 },
    minSize: { w: 3, h: 2 },
    maxSize: { w: 12, h: 12 },
    settingsSchema: WIDGET_SETTINGS_SCHEMAS["stock-health"],
  },
  "receiving-volume": {
    key: "receiving-volume",
    label: "Receiving Volume",
    formats: ["kpi"] as const,
    legacyFormats: ["bar", "line"] as const,
    requiredCapabilities: ["receiving.view"] as const,
    defaultLayout: { x: 4, y: 0, w: 4, h: 3 },
    minSize: { w: 3, h: 2 },
    maxSize: { w: 12, h: 8 },
    settingsSchema: WIDGET_SETTINGS_SCHEMAS["receiving-volume"],
  },
  "outgoing-volume": {
    key: "outgoing-volume",
    label: "Outgoing Volume",
    formats: ["kpi"] as const,
    legacyFormats: ["bar", "line"] as const,
    requiredCapabilities: ["pick_list.read"] as const,
    defaultLayout: { x: 0, y: 25, w: 4, h: 6 },
    minSize: { w: 3, h: 2 },
    maxSize: { w: 12, h: 8 },
    settingsSchema: WIDGET_SETTINGS_SCHEMAS["outgoing-volume"],
  },
  "weekly-outgoing-trend": {
    key: "weekly-outgoing-trend",
    label: "Weekly Outgoing Trend",
    formats: ["line", "bar"] as const,
    requiredCapabilities: ["pick_list.read"] as const,
    defaultLayout: { x: 0, y: 38, w: 12, h: 6 },
    minSize: { w: 6, h: 4 },
    maxSize: { w: 12, h: 10 },
    settingsSchema: WIDGET_SETTINGS_SCHEMAS["weekly-outgoing-trend"],
  },
  "low-stock": {
    key: "low-stock",
    label: "Low Stock Items",
    formats: ["kpi", "table"] as const,
    requiredCapabilities: ["reporting.read"] as const,
    defaultLayout: { x: 0, y: 3, w: 4, h: 4 },
    minSize: { w: 3, h: 3 },
    maxSize: { w: 12, h: 10 },
    settingsSchema: WIDGET_SETTINGS_SCHEMAS["low-stock"],
  },
  "recent-receiving": {
    key: "recent-receiving",
    label: "Recent Receiving",
    formats: ["activity", "table"] as const,
    requiredCapabilities: ["receiving.view"] as const,
    defaultLayout: { x: 4, y: 3, w: 4, h: 4 },
    minSize: { w: 3, h: 3 },
    maxSize: { w: 12, h: 12 },
    settingsSchema: WIDGET_SETTINGS_SCHEMAS["recent-receiving"],
  },
  "recent-outgoing": {
    key: "recent-outgoing",
    label: "Recent Outgoing",
    formats: ["activity", "table"] as const,
    requiredCapabilities: ["pick_list.read"] as const,
    defaultLayout: { x: 8, y: 3, w: 4, h: 4 },
    minSize: { w: 3, h: 3 },
    maxSize: { w: 12, h: 12 },
    settingsSchema: WIDGET_SETTINGS_SCHEMAS["recent-outgoing"],
  },
  "location-occupancy": {
    key: "location-occupancy",
    label: "Location Occupancy",
    formats: ["donut", "bar"] as const,
    requiredCapabilities: ["reporting.read"] as const,
    defaultLayout: { x: 8, y: 7, w: 4, h: 6 },
    minSize: { w: 4, h: 3 },
    maxSize: { w: 12, h: 12 },
    settingsSchema: WIDGET_SETTINGS_SCHEMAS["location-occupancy"],
  },
  "inventory-model-summary": {
    key: "inventory-model-summary",
    label: "Inventory Model Summary",
    formats: ["kpi"] as const,
    legacyFormats: ["bar", "donut"] as const,
    requiredCapabilities: ["reporting.read"] as const,
    defaultLayout: { x: 6, y: 7, w: 6, h: 5 },
    minSize: { w: 4, h: 3 },
    maxSize: { w: 12, h: 12 },
    settingsSchema: WIDGET_SETTINGS_SCHEMAS["inventory-model-summary"],
  },
  "movement-trend": {
    key: "movement-trend",
    label: "Stock Movement Trend",
    formats: ["line", "bar", "area"] as const,
    requiredCapabilities: ["reporting.read"] as const,
    defaultLayout: { x: 0, y: 7, w: 8, h: 6 },
    minSize: { w: 5, h: 3 },
    maxSize: { w: 12, h: 12 },
    settingsSchema: WIDGET_SETTINGS_SCHEMAS["movement-trend"],
  },
  "delivery-performance": {
    key: "delivery-performance",
    label: "Delivery Conformance",
    formats: ["line"] as const,
    requiredCapabilities: ["reporting.read"] as const,
    defaultLayout: { x: 0, y: 13, w: 12, h: 7 },
    minSize: { w: 6, h: 4 },
    maxSize: { w: 12, h: 12 },
    settingsSchema: WIDGET_SETTINGS_SCHEMAS["delivery-performance"],
  },
  "pick-list-summary": {
    key: "pick-list-summary",
    label: "Pick List Summary",
    formats: ["kpi", "table"] as const,
    requiredCapabilities: ["pick_list.read"] as const,
    defaultLayout: { x: 8, y: 12, w: 4, h: 5 },
    minSize: { w: 3, h: 3 },
    maxSize: { w: 12, h: 10 },
    settingsSchema: WIDGET_SETTINGS_SCHEMAS["pick-list-summary"],
  },
  "recent-activity": {
    key: "recent-activity",
    label: "Recent Activity",
    formats: ["activity"] as const,
    requiredCapabilities: [] as const,
    defaultLayout: { x: 0, y: 20, w: 12, h: 5 },
    minSize: { w: 4, h: 3 },
    maxSize: { w: 12, h: 12 },
    settingsSchema: WIDGET_SETTINGS_SCHEMAS["recent-activity"],
  },
  "quick-access": {
    key: "quick-access",
    label: "Quick Access",
    formats: ["shortcuts"] as const,
    requiredCapabilities: [] as const,
    defaultLayout: { x: 8, y: 17, w: 4, h: 5 },
    minSize: { w: 3, h: 3 },
    maxSize: { w: 12, h: 8 },
    settingsSchema: WIDGET_SETTINGS_SCHEMAS["quick-access"],
  },
  announcement: {
    key: "announcement",
    label: "Announcement / Notes",
    formats: ["text"] as const,
    requiredCapabilities: [] as const,
    defaultLayout: { x: 0, y: 22, w: 12, h: 3 },
    minSize: { w: 3, h: 2 },
    maxSize: { w: 12, h: 8 },
    settingsSchema: WIDGET_SETTINGS_SCHEMAS.announcement,
  },
  "work-queue": {
    key: "work-queue", label: "My Work Queue", formats: ["list"] as const,
    requiredCapabilities: [] as const,
    anyCapabilities: ["fifo_override.approve", "inspection.perform", "receiving.view", "pick_list.read"] as const,
    defaultLayout: { x: 0, y: 0, w: 6, h: 5 }, minSize: { w: 3, h: 3 }, maxSize: { w: 12, h: 12 },
    settingsSchema: WIDGET_SETTINGS_SCHEMAS["work-queue"],
  },
  "shift-summary": {
    key: "shift-summary", label: "Shift Summary", formats: ["kpi"] as const,
    requiredCapabilities: [] as const, anyCapabilities: ["receiving.view", "pick_list.read"] as const,
    defaultLayout: { x: 0, y: 0, w: 6, h: 4 }, minSize: { w: 3, h: 3 }, maxSize: { w: 12, h: 10 },
    settingsSchema: WIDGET_SETTINGS_SCHEMAS["shift-summary"],
  },
  "actionable-alerts": {
    key: "actionable-alerts", label: "Actionable Alerts", formats: ["list"] as const,
    requiredCapabilities: [] as const,
    alternativeCapabilityGroups: [["reporting.read", "inventory.read", "items.read", "pick_list.read"], ["receiving.view"], ["fifo_override.approve"]] as const,
    defaultLayout: { x: 0, y: 0, w: 6, h: 5 }, minSize: { w: 3, h: 3 }, maxSize: { w: 12, h: 12 },
    settingsSchema: WIDGET_SETTINGS_SCHEMAS["actionable-alerts"],
  },
  "period-comparison": {
    key: "period-comparison", label: "Period Comparison", formats: ["bar"] as const,
    requiredCapabilities: [] as const, anyCapabilities: ["receiving.view", "pick_list.read"] as const,
    defaultLayout: { x: 0, y: 0, w: 6, h: 5 }, minSize: { w: 4, h: 4 }, maxSize: { w: 12, h: 12 },
    settingsSchema: WIDGET_SETTINGS_SCHEMAS["period-comparison"],
  },
  "inventory-aging": {
    key: "inventory-aging", label: "Inventory Aging", formats: ["bar"] as const,
    requiredCapabilities: ["reporting.read", "inventory.read", "items.read"] as const,
    defaultLayout: { x: 0, y: 0, w: 6, h: 5 }, minSize: { w: 4, h: 4 }, maxSize: { w: 12, h: 12 },
    settingsSchema: WIDGET_SETTINGS_SCHEMAS["inventory-aging"],
  },
  "inspection-queue": {
    key: "inspection-queue", label: "Inspection Queue", formats: ["list"] as const,
    requiredCapabilities: ["inspection.perform"] as const,
    defaultLayout: { x: 0, y: 0, w: 6, h: 5 }, minSize: { w: 3, h: 3 }, maxSize: { w: 12, h: 12 },
    settingsSchema: WIDGET_SETTINGS_SCHEMAS["inspection-queue"],
  },
  "stock-count-progress": {
    key: "stock-count-progress", label: "Stock Count Progress", formats: ["list"] as const,
    requiredCapabilities: ["cycle_count.view"] as const,
    defaultLayout: { x: 0, y: 0, w: 6, h: 5 }, minSize: { w: 3, h: 3 }, maxSize: { w: 12, h: 12 },
    settingsSchema: WIDGET_SETTINGS_SCHEMAS["stock-count-progress"],
  },
  "activity-calendar": {
    key: "activity-calendar", label: "Activity Calendar", formats: ["calendar"] as const,
    requiredCapabilities: ["reporting.read"] as const,
    defaultLayout: { x: 0, y: 0, w: 6, h: 6 }, minSize: { w: 6, h: 5 }, maxSize: { w: 12, h: 9 },
    settingsSchema: WIDGET_SETTINGS_SCHEMAS["activity-calendar"],
  },
  "personal-reminders": {
    key: "personal-reminders", label: "My Reminders", formats: ["list"] as const,
    requiredCapabilities: [] as const,
    defaultLayout: { x: 0, y: 0, w: 6, h: 6 }, minSize: { w: 4, h: 4 }, maxSize: { w: 12, h: 12 },
    settingsSchema: WIDGET_SETTINGS_SCHEMAS["personal-reminders"],
  },
} as const;

export type WidgetKey = keyof typeof WIDGET_REGISTRY;

export const WIDGET_FILTER_FIELDS: Partial<Record<WidgetKey, readonly ("dateRange" | "locationId" | "organizationId" | "inventoryModel" | "recordLimit" | "sortOrder")[]>> = {
  "outgoing-volume": ["dateRange", "locationId", "organizationId", "inventoryModel"],
  "weekly-outgoing-trend": ["dateRange", "locationId", "organizationId", "inventoryModel"],
  "recent-receiving": ["dateRange", "organizationId", "inventoryModel", "recordLimit", "sortOrder"],
  "recent-outgoing": ["dateRange", "locationId", "organizationId", "inventoryModel", "recordLimit", "sortOrder"],
  "location-occupancy": ["locationId", "organizationId", "inventoryModel"],
  "inventory-model-summary": ["dateRange", "locationId", "organizationId", "inventoryModel"],
  "movement-trend": ["dateRange", "locationId", "organizationId", "inventoryModel"],
  "delivery-performance": ["dateRange", "locationId", "organizationId", "inventoryModel"],
  "recent-activity": ["dateRange", "organizationId", "inventoryModel", "recordLimit", "sortOrder"],
};

export type DashboardLayout = {
  x: number;
  y: number;
  w: number;
  h: number;
};

export type DashboardWidget = {
  instanceId: string;
  widgetKey: WidgetKey;
  displayTitle: string;
  layout: DashboardLayout;
  settings: Record<string, unknown>;
};

export type DashboardConfiguration = {
  title: string;
  description: string | null;
  schemaVersion: typeof DASHBOARD_SCHEMA_VERSION;
  widgets: DashboardWidget[];
};

const widgetKeySchema = z.enum(
  Object.keys(WIDGET_REGISTRY) as [WidgetKey, ...WidgetKey[]],
);

const layoutSchema = z.object({
  x: z.number().int().min(0),
  y: z.number().int().min(0),
  w: z.number().int().min(1).max(DESKTOP_GRID_COLUMNS),
  h: z.number().int().min(1).max(24),
});

const widgetSchema = z.object({
  instanceId: z.string().trim().min(1).max(80),
  widgetKey: widgetKeySchema,
  displayTitle: z.string().trim().min(1).max(120),
  layout: layoutSchema,
  settings: z.record(z.string(), z.unknown()).default({}),
});

const configurationSchema = z.object({
  title: z.string().trim().min(1).max(120),
  description: z
    .union([z.string().trim().max(500), z.null()])
    .transform((value) => (value === "" ? null : value)),
  schemaVersion: z.literal(DASHBOARD_SCHEMA_VERSION),
  widgets: z.array(widgetSchema).min(1).max(24),
});

export const DEFAULT_DASHBOARD_CONFIGURATION: DashboardConfiguration = {
  title: "Operations Dashboard",
  description: null,
  schemaVersion: DASHBOARD_SCHEMA_VERSION,
  widgets: [
    createDefaultWidget("stock-health", "Inventory Health & Operations", "stock-health-1", { x: 0, y: 0, w: 12, h: 7 }),
    createDefaultWidget("work-queue", "My Work Queue", "work-queue-1", { x: 0, y: 7, w: 6, h: 6 }),
    createDefaultWidget("shift-summary", "Shift Summary", "shift-summary-1", { x: 6, y: 7, w: 6, h: 6 }),
    createDefaultWidget("actionable-alerts", "Actionable Alerts", "actionable-alerts-1", { x: 0, y: 13, w: 4, h: 6 }),
    createDefaultWidget("period-comparison", "Period Comparison", "period-comparison-1", { x: 4, y: 13, w: 4, h: 6 }),
    createDefaultWidget("low-stock", "Low Stock Items", "low-stock-1", { x: 8, y: 13, w: 4, h: 6 }),
    createDefaultWidget("activity-calendar", "Activity Calendar", "activity-calendar-1", { x: 0, y: 19, w: 6, h: 6 }),
    createDefaultWidget("personal-reminders", "My Reminders", "personal-reminders-1", { x: 6, y: 19, w: 6, h: 6 }),
    createDefaultWidget("movement-trend", "Monthly Flow Movement", "movement-trend-1", { x: 0, y: 25, w: 8, h: 7 }),
    createDefaultWidget("location-occupancy", "Warehouse Occupancy", "location-occupancy-1", { x: 8, y: 25, w: 4, h: 7 }),
    createDefaultWidget("quick-access", "Quick Access", "quick-access-1", { x: 0, y: 32, w: 6, h: 6 }),
    createDefaultWidget("outgoing-volume", "Monthly Outgoing", "outgoing-volume-1", { x: 6, y: 32, w: 6, h: 6 }),
    createDefaultWidget("weekly-outgoing-trend", "Weekly Outgoing Trend", "weekly-outgoing-trend-1", { x: 0, y: 38, w: 12, h: 6 }),
    createDefaultWidget("delivery-performance", "Delivery Conformance", "delivery-performance-1", { x: 0, y: 44, w: 12, h: 6 }),
    createDefaultWidget("recent-activity", "Recent Activity", "recent-activity-1", { x: 0, y: 50, w: 12, h: 5 }),
  ],
};

function createDefaultWidget(
  widgetKey: WidgetKey,
  displayTitle: string,
  instanceId: string,
  layout: DashboardLayout = WIDGET_REGISTRY[widgetKey].defaultLayout,
): DashboardWidget {
  return {
    instanceId,
    widgetKey,
    displayTitle,
    layout: { ...layout },
    settings: {},
  };
}

export type LayoutValidation =
  | { ok: true }
  | { ok: false; reason: "overlap" | "duplicate_instance" | "off_grid" };

function overlaps(a: DashboardLayout, b: DashboardLayout): boolean {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y
  );
}

export function validateLayout(widgets: DashboardWidget[]): LayoutValidation {
  const instanceIds = new Set<string>();
  for (const widget of widgets) {
    if (instanceIds.has(widget.instanceId)) {
      return { ok: false, reason: "duplicate_instance" };
    }
    instanceIds.add(widget.instanceId);
    if (widget.layout.x + widget.layout.w > DESKTOP_GRID_COLUMNS) {
      return { ok: false, reason: "off_grid" };
    }
    const definition = WIDGET_REGISTRY[widget.widgetKey];
    if (
      widget.layout.w < definition.minSize.w ||
      widget.layout.h < definition.minSize.h ||
      widget.layout.w > definition.maxSize.w ||
      widget.layout.h > definition.maxSize.h
    ) {
      return { ok: false, reason: "off_grid" };
    }
  }

  for (let index = 0; index < widgets.length; index += 1) {
    for (let next = index + 1; next < widgets.length; next += 1) {
      if (overlaps(widgets[index].layout, widgets[next].layout)) {
        return { ok: false, reason: "overlap" };
      }
    }
  }

  return { ok: true };
}

/** Match cards starting on the selected row while preserving their widths. */
export function matchDashboardRowHeights(
  widgets: DashboardWidget[],
  instanceId: string,
): { ok: true; widgets: DashboardWidget[] } | { ok: false; reason: string } {
  const selected = widgets.find((widget) => widget.instanceId === instanceId);
  if (!selected) return { ok: false, reason: "unknown_widget" };
  const next = widgets.map((widget) => widget.layout.y === selected.layout.y
    ? { ...widget, layout: { ...widget.layout, h: selected.layout.h } }
    : widget);
  const validation = validateLayout(next);
  return validation.ok ? { ok: true, widgets: next } : { ok: false, reason: validation.reason };
}

export function parseDashboardConfiguration(
  input: unknown,
){
  const parsed = configurationSchema.safeParse(input);
  if (!parsed.success) return parsed;

  const layoutResult = validateLayout(parsed.data.widgets);
  if (!layoutResult.ok) {
    return {
      success: false as const,
      error: new z.ZodError([
        {
          code: "custom",
          path: ["widgets"],
          message: `Invalid dashboard layout: ${layoutResult.reason}`,
        },
      ]),
    };
  }

  for (const [index, widget] of parsed.data.widgets.entries()) {
    const settingsResult = WIDGET_SETTINGS_SCHEMAS[widget.widgetKey].safeParse(widget.settings);
    if (!settingsResult.success) {
      return {
        success: false as const,
        error: new z.ZodError([
          {
            code: "custom",
            path: ["widgets", index, "settings"],
            message: "Unsupported widget settings",
          },
        ]),
      };
    }
  }

  for (const [index, widget] of parsed.data.widgets.entries()) {
    const selectedFormat = widget.settings.format;
    const widgetDefinition = WIDGET_REGISTRY[widget.widgetKey];
    const supported = widgetDefinition.formats as readonly string[];
    const legacy = "legacyFormats" in widgetDefinition ? widgetDefinition.legacyFormats as readonly string[] : [];
    if (typeof selectedFormat === "string" && !supported.includes(selectedFormat) && !legacy.includes(selectedFormat)) {
      return {
        success: false as const,
        error: new z.ZodError([
          {
            code: "custom",
            path: ["widgets", index, "settings", "format"],
            message: "Unsupported widget format",
          },
        ]),
      };
    }
  }

  const widgets = parsed.data.widgets.map((widget) => {
    const widgetDefinition = WIDGET_REGISTRY[widget.widgetKey];
    const selectedFormat = widget.settings.format;
    const supported = widgetDefinition.formats as readonly string[];
    const legacy = "legacyFormats" in widgetDefinition ? widgetDefinition.legacyFormats as readonly string[] : [];
    if (typeof selectedFormat === "string" && legacy.includes(selectedFormat) && !supported.includes(selectedFormat)) {
      return { ...widget, settings: { ...widget.settings, format: widgetDefinition.formats[0] } };
    }
    return widget;
  });

  return { success: true as const, data: { ...parsed.data, widgets } };
}

export function normalizeDashboardConfiguration(
  input: Omit<DashboardConfiguration, "widgets"> & {
    widgets: Array<Omit<DashboardWidget, "settings"> & { settings?: Record<string, unknown> }>;
  },
): DashboardConfiguration {
  const normalized = {
    ...input,
    description: input.description?.trim() || null,
    widgets: input.widgets.map((widget) => ({
      ...widget,
      displayTitle: widget.displayTitle.trim(),
      settings: widget.settings ?? {},
    })),
  };
  const parsed = parseDashboardConfiguration(normalized);
  if (!parsed.success) {
    throw new Error("Invalid dashboard configuration");
  }
  return parsed.data;
}

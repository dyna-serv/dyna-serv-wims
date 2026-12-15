import { z } from "zod";
import {
  parseDashboardConfiguration,
  type DashboardConfiguration,
} from "./config";
import { canUseDashboardWidget } from "./authorization";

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
  activeLayoutId: id,
  layouts: z.array(z.object({
    id,
    name,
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
  return {
    version: 1,
    activeLayoutId: "daily-operations",
    layouts: [{ id: "daily-operations", name: "Daily Operations", configuration, pinnedWidgetIds: [] }],
    views: [],
  };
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

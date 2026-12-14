"use client";

import { useEffect, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Copy,
  GripVertical,
  Maximize2,
  Minus,
  Plus,
  RotateCcw,
  Save,
  Settings2,
  Trash2,
} from "@/components/ui/icons";
import { FlowMovementChart } from "./FlowMovementChart";
import styles from "./CustomizableDashboard.module.css";
import { DeliveryPerformanceChart } from "./DeliveryPerformanceChart";
import { LocationOccupancyChart } from "./LocationOccupancyChart";
import { KpiGrid } from "./KpiGrid";
import { WeeklyTrendChart, type WeeklyTrendDatum } from "@/components/analytics/WeeklyTrendChart";
import type { Layout as GridLayout } from "react-grid-layout";
import type {
  DeliveryPerformanceDatum,
  DeliveryPerformanceMiniMetrics,
  DashboardKpiData,
  LocationOccupancyDatum,
  MonthlyFlowDatum,
} from "./types";
import {
  DEFAULT_DASHBOARD_CONFIGURATION,
  WIDGET_REGISTRY,
  validateLayout,
  type DashboardConfiguration,
  type DashboardWidget,
  type WidgetKey,
  WIDGET_FILTER_FIELDS,
} from "@/lib/dashboard/config";
import type { DashboardFilterOptions } from "@/lib/dashboard/filters";
import {
  resetDashboardConfiguration,
  saveDashboardConfiguration,
} from "@/lib/actions/dashboard";

const DashboardGridEditor = dynamic(
  () => import("./DashboardGridEditor").then((module) => module.DashboardGridEditor),
  { ssr: false, loading: () => <div className="min-h-48 animate-pulse rounded-xl bg-surface-light-grey" aria-label="Loading dashboard editor" /> },
);

export type DashboardWidgetData = {
  flowData?: Record<string, MonthlyFlowDatum[]>;
  occupancyData?: LocationOccupancyDatum[];
  deliveryPerformance?: { chartData: DeliveryPerformanceDatum[]; miniMetrics: DeliveryPerformanceMiniMetrics };
  recentActivity?: Array<{ id: string; description: string; timestamp?: string }>;
  weeklyTrendData?: WeeklyTrendDatum[];
  monthlyOutgoingQty?: number;
  unavailable?: boolean;
  unavailableReason?: "filter_scope" | "filter_options";
};

type Props = {
  configuration: DashboardConfiguration;
  updatedAt: string | null;
  canCustomize: boolean;
  hasReceivingAccess: boolean;
  hasPickListAccess: boolean;
  hasReportingAccess: boolean;
  openWrrs: number | null;
  openPickLists: number | null;
  kpis?: DashboardKpiData;
  flowData?: Record<string, MonthlyFlowDatum[]>;
  occupancyData?: LocationOccupancyDatum[];
  deliveryPerformance?: {
    chartData: DeliveryPerformanceDatum[];
    miniMetrics: DeliveryPerformanceMiniMetrics;
  };
  unavailableWidgets?: { deliveryPerformance?: boolean; recentActivity?: boolean; recentReceiving?: boolean; recentOutgoing?: boolean };
  recentActivity: Array<{ id: string; description: string; timestamp?: string }>;
  weeklyTrendData?: WeeklyTrendDatum[];
  monthlyOutgoingQty?: number;
  editing?: boolean;
  onEditingChange?: (editing: boolean) => void;
  showTitle?: boolean;
  showEditButton?: boolean;
  filterOptions?: DashboardFilterOptions;
  widgetData?: Record<string, DashboardWidgetData>;
};

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-US").format(value);
}

function sumFlow(flowData: Record<string, MonthlyFlowDatum[]> | undefined, field: "inbound" | "outbound"): number {
  return (flowData?.all ?? []).reduce((sum, row) => sum + Number(row[field] ?? 0), 0);
}

function updateOrder(widgets: DashboardWidget[]): DashboardWidget[] {
  let nextRow = 0;
  return widgets.map((widget) => {
    const next = { ...widget, layout: { ...widget.layout, y: nextRow, x: 0 } };
    nextRow += next.layout.h;
    return next;
  });
}

function nextAvailableRow(widgets: DashboardWidget[]): number {
  return widgets.reduce((row, widget) => Math.max(row, widget.layout.y + widget.layout.h), 0);
}

function widgetTitle(widget: DashboardWidget): string {
  return widget.displayTitle || WIDGET_REGISTRY[widget.widgetKey].label;
}

function unavailableDetail(label: string, hasAccess: boolean): string {
  return hasAccess
    ? `${label} is unavailable right now. Refresh the dashboard to try again.`
    : `${label} isn't available for your account.`;
}

function widgetUnavailableDetail(label: string, hasAccess: boolean, reason?: DashboardWidgetData["unavailableReason"]): string {
  if (reason === "filter_scope") return `The saved filter for ${label} is outside your current access. Edit the widget and clear or replace that filter.`;
  if (reason === "filter_options") return `The available filters for ${label} could not be loaded. Refresh the dashboard to try again.`;
  return unavailableDetail(label, hasAccess);
}

function MetricWidget({ title, value, detail, href, format = "kpi" }: { title: string; value: string; detail: string; href?: string; format?: string }) {
  if (format === "table") {
    return <div className="overflow-x-auto rounded-xl border border-border bg-surface-white shadow-elevation-1"><table className="w-full border-collapse text-left font-body text-body-sm"><caption className="px-4 py-3 text-left font-heading text-title-md font-bold text-brand-navy">{title}</caption><tbody><tr className="border-t border-border"><th scope="row" className="px-4 py-3 font-semibold text-on-surface">Value</th><td className="px-4 py-3 text-right tabular-nums text-on-surface">{value}</td></tr><tr className="border-t border-border"><th scope="row" className="px-4 py-3 font-semibold text-on-surface">Details</th><td className="px-4 py-3 text-right text-text-grey">{detail}</td></tr></tbody></table></div>;
  }
  const content = (
    <div className="min-w-0 rounded-xl border border-border bg-surface-white p-5 shadow-elevation-1">
      <p className="font-label text-label-xs font-bold uppercase tracking-wide text-text-grey">{title}</p>
      <p className="mt-2 font-heading text-3xl font-bold text-brand-navy">{value}</p>
      <p className="mt-2 font-body text-body-sm text-text-grey">{detail}</p>
    </div>
  );
  return href ? <Link href={href} className="block focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">{content}</Link> : content;
}

function WidgetContent({
  widget,
  hasReceivingAccess,
  hasPickListAccess,
  hasReportingAccess,
  openWrrs,
  openPickLists,
  kpis,
  flowData,
  occupancyData,
  deliveryPerformance,
  unavailableWidgets,
  recentActivity,
  weeklyTrendData,
  monthlyOutgoingQty,
  widgetData,
}: Pick<Props, "hasReceivingAccess" | "hasPickListAccess" | "hasReportingAccess" | "openWrrs" | "openPickLists" | "kpis" | "flowData" | "occupancyData" | "deliveryPerformance" | "unavailableWidgets" | "recentActivity" | "weeklyTrendData" | "monthlyOutgoingQty" | "widgetData"> & { widget: DashboardWidget }) {
  const instanceData = widgetData?.[widget.instanceId];
  const resolvedFlowData = instanceData?.flowData ?? flowData;
  const resolvedOccupancyData = instanceData?.occupancyData ?? occupancyData;
  const resolvedDeliveryPerformance = instanceData?.deliveryPerformance ?? deliveryPerformance;
  const resolvedRecentActivity = instanceData?.recentActivity ?? recentActivity;
  const resolvedWeeklyTrendData = instanceData?.weeklyTrendData ?? weeklyTrendData;
  const resolvedMonthlyOutgoingQty = instanceData?.monthlyOutgoingQty ?? monthlyOutgoingQty;
  const format = typeof widget.settings.format === "string"
    ? widget.settings.format
    : WIDGET_REGISTRY[widget.widgetKey].formats[0];
  switch (widget.widgetKey) {
    case "stock-health":
      return hasReportingAccess && kpis ? format === "table" ? <table className="w-full border-collapse rounded-xl border border-border bg-surface-white text-left font-body text-body-sm"><caption className="px-4 py-3 text-left font-heading text-title-md font-bold text-brand-navy">{widgetTitle(widget)}</caption><tbody>{[["Low stock", kpis.stockHealth.lowStockCount], ["Held lots", kpis.stockHealth.heldLotsCount], ["Inspection pass rate", `${kpis.stockHealth.qcPassRatePct}%`]].map(([label, value]) => <tr key={label} className="border-t border-border"><th scope="row" className="px-4 py-3 font-semibold text-on-surface">{label}</th><td className="px-4 py-3 text-right tabular-nums text-on-surface">{value}</td></tr>)}</tbody></table> : <KpiGrid data={kpis} title={widgetTitle(widget)} hasReceivingAccess={hasReceivingAccess} hasPickListAccess={hasPickListAccess} /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Stock health data", hasReportingAccess)} />;
    case "receiving-volume":
      return hasReceivingAccess && openWrrs !== null ? <MetricWidget title={widgetTitle(widget)} value={formatNumber(openWrrs)} detail="Receiving documents currently in progress" href="/receiving" /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Receiving queue data", hasReceivingAccess)} />;
    case "outgoing-volume":
      return instanceData?.unavailable ? <MetricWidget title={widgetTitle(widget)} value="—" detail={widgetUnavailableDetail("outgoing data", hasPickListAccess, instanceData.unavailableReason)} /> : hasPickListAccess && resolvedMonthlyOutgoingQty !== undefined ? <MetricWidget title={widgetTitle(widget)} value={formatNumber(resolvedMonthlyOutgoingQty)} detail="Outgoing quantity for the selected range" href="/outgoing" /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Outgoing data", hasPickListAccess)} />;
    case "weekly-outgoing-trend":
      return instanceData?.unavailable ? <MetricWidget title={widgetTitle(widget)} value="—" detail={widgetUnavailableDetail("weekly outgoing data", hasPickListAccess, instanceData.unavailableReason)} /> : hasPickListAccess && resolvedWeeklyTrendData ? <div className="min-w-0 rounded-xl border border-border bg-surface-white p-4"><h2 className="font-heading text-title-md font-bold text-brand-navy">{widgetTitle(widget)}</h2><p className="mt-1 font-body text-body-sm text-text-grey">Outgoing quantity and CBM for the selected range</p>{resolvedWeeklyTrendData.length ? <WeeklyTrendChart data={resolvedWeeklyTrendData} /> : <p className="mt-4 rounded-lg bg-surface-light-grey px-3 py-4 font-body text-body-sm text-text-grey">No weekly movement data is available for this view.</p>}</div> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Weekly outgoing data", hasPickListAccess)} />;
    case "low-stock":
      return hasReportingAccess && kpis ? <MetricWidget title={widgetTitle(widget)} value={formatNumber(kpis.stockHealth.lowStockCount)} detail="Items at or below their reorder level" href="/inventory" format={format} /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Low-stock data", hasReportingAccess)} />;
    case "location-occupancy":
      return instanceData?.unavailable ? <MetricWidget title={widgetTitle(widget)} value="—" detail={widgetUnavailableDetail("location occupancy data", hasReportingAccess, instanceData.unavailableReason)} /> : hasReportingAccess && resolvedOccupancyData ? <LocationOccupancyChart initialData={resolvedOccupancyData} title={widgetTitle(widget)} format={format === "bar" ? "bar" : "donut"} /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Location occupancy data", hasReportingAccess)} />;
    case "inventory-model-summary":
      return instanceData?.unavailable ? <MetricWidget title={widgetTitle(widget)} value="—" detail={widgetUnavailableDetail("Inventory Model data", hasReportingAccess, instanceData.unavailableReason)} /> : hasReportingAccess && resolvedFlowData ? <MetricWidget title={widgetTitle(widget)} value={formatNumber(sumFlow(resolvedFlowData, "inbound"))} detail="Inbound quantity across the selected Inventory Model filter" href="/reports" /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Inventory Model data", hasReportingAccess)} />;
    case "movement-trend":
      return instanceData?.unavailable ? <MetricWidget title={widgetTitle(widget)} value="—" detail={widgetUnavailableDetail("Movement data", hasReportingAccess, instanceData.unavailableReason)} /> : hasReportingAccess && resolvedFlowData ? <FlowMovementChart initialData={resolvedFlowData} title={widgetTitle(widget)} format={format === "line" ? "line" : "bar"} /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Movement data", hasReportingAccess)} />;
    case "delivery-performance":
      return instanceData?.unavailable ? <MetricWidget title={widgetTitle(widget)} value="—" detail={widgetUnavailableDetail("delivery performance data", hasReportingAccess, instanceData.unavailableReason)} /> : hasReportingAccess && resolvedDeliveryPerformance ? <DeliveryPerformanceChart initialData={resolvedDeliveryPerformance} unavailable={instanceData ? false : unavailableWidgets?.deliveryPerformance} title={widgetTitle(widget)} /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Delivery performance data", hasReportingAccess)} />;
    case "pick-list-summary":
      return hasPickListAccess && openPickLists !== null ? <MetricWidget title={widgetTitle(widget)} value={formatNumber(openPickLists)} detail="Pick Lists currently active" href="/outgoing" format={format} /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Pick List data", hasPickListAccess)} />;
    case "recent-receiving":
      return (instanceData ? instanceData.unavailable : unavailableWidgets?.recentReceiving) ? <MetricWidget title={widgetTitle(widget)} value="—" detail={widgetUnavailableDetail("recent receiving activity", true, instanceData?.unavailableReason)} /> : hasReceivingAccess ? <ActivityList title={widgetTitle(widget)} items={resolvedRecentActivity.filter((item) => item.description.toLowerCase().includes("receiving"))} empty="No recent receiving records match the current view." format={format} limit={Number(widget.settings.recordLimit ?? 10)} /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Receiving activity", hasReceivingAccess)} />;
    case "recent-outgoing":
      return (instanceData ? instanceData.unavailable : unavailableWidgets?.recentOutgoing) ? <MetricWidget title={widgetTitle(widget)} value="—" detail={widgetUnavailableDetail("recent outgoing activity", true, instanceData?.unavailableReason)} /> : hasPickListAccess ? <ActivityList title={widgetTitle(widget)} items={resolvedRecentActivity.filter((item) => item.description.toLowerCase().includes("pick list"))} empty="No recent outgoing records match the current view." format={format} limit={Number(widget.settings.recordLimit ?? 10)} /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Outgoing activity", hasPickListAccess)} />;
    case "recent-activity":
      return (instanceData ? instanceData.unavailable : unavailableWidgets?.recentActivity) ? <MetricWidget title={widgetTitle(widget)} value="—" detail={widgetUnavailableDetail("Recent activity", true, instanceData?.unavailableReason)} /> : <ActivityList title={widgetTitle(widget)} items={resolvedRecentActivity} empty="No recent warehouse activity was found." format={format} limit={Number(widget.settings.recordLimit ?? 10)} />;
    case "quick-access":
      return <section className="space-y-3"><h2 className="font-heading text-title-md font-bold text-brand-navy">{widgetTitle(widget)}</h2><div className="grid gap-2 sm:grid-cols-2">{hasReceivingAccess && <Link className="rounded-lg border border-border p-3 font-body text-body-sm text-brand-navy hover:bg-surface-light-grey" href="/receiving">Receiving / Incoming</Link>}{hasReportingAccess && <Link className="rounded-lg border border-border p-3 font-body text-body-sm text-brand-navy hover:bg-surface-light-grey" href="/inventory">Master Inventory</Link>}{hasPickListAccess && <Link className="rounded-lg border border-border p-3 font-body text-body-sm text-brand-navy hover:bg-surface-light-grey" href="/outgoing">Withdrawal / Outgoing</Link>}{hasReportingAccess && <Link className="rounded-lg border border-border p-3 font-body text-body-sm text-brand-navy hover:bg-surface-light-grey" href="/reports">Reports & Analytics</Link>}</div></section>;
    case "announcement":
      return <section className="space-y-3"><h2 className="font-heading text-title-md font-bold text-brand-navy">{widgetTitle(widget)}</h2><p className="whitespace-pre-wrap font-body text-body-md text-on-surface">{typeof widget.settings.text === "string" && widget.settings.text.trim() ? widget.settings.text : "No announcement has been added."}</p></section>;
    default:
      return <MetricWidget title={widgetTitle(widget)} value="—" detail="This widget is unavailable. Remove it or contact an Administrator." />;
  }
}

function ActivityList({ title, items, empty, format = "activity", limit = 10 }: { title: string; items: Props["recentActivity"]; empty: string; format?: string; limit?: number }) {
  if (format === "table") return <div className="overflow-x-auto rounded-xl border border-border bg-surface-white shadow-elevation-1"><table className="w-full border-collapse text-left font-body text-body-sm"><caption className="px-4 py-3 text-left font-heading text-title-md font-bold text-brand-navy">{title}</caption><thead><tr className="border-y border-border bg-surface-light-grey"><th scope="col" className="px-4 py-3">Activity</th><th scope="col" className="px-4 py-3">Time</th></tr></thead><tbody>{items.length ? items.slice(0, limit).map((item) => <tr key={item.id} className="border-b border-border"><td className="px-4 py-3 text-on-surface">{item.description}</td><td className="px-4 py-3 text-text-grey">{item.timestamp ? new Date(item.timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "—"}</td></tr>) : <tr><td colSpan={2} className="px-4 py-3 text-text-grey">{empty}</td></tr>}</tbody></table></div>;
  return <section className="min-w-0 rounded-xl border border-border bg-surface-white p-5 shadow-elevation-1"><div className="flex min-w-0 items-center gap-2"><Activity size={18} className="shrink-0 text-brand-navy" aria-hidden="true" /><h2 className="min-w-0 wrap-break-word font-heading text-title-md font-bold text-brand-navy">{title}</h2></div>{items.length ? <ol className="mt-3 divide-y divide-border">{items.slice(0, limit).map((item) => <li key={item.id} className="flex min-w-0 items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"><span className="min-w-0 wrap-break-word font-body text-body-sm text-on-surface">{item.description}</span>{item.timestamp && <time className="shrink-0 font-mono text-label-xs text-text-grey" dateTime={item.timestamp}>{new Date(item.timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</time>}</li>)}</ol> : <p className="mt-3 font-body text-body-sm text-text-grey">{empty}</p>}</section>;
}

export function CustomizableDashboard({
  configuration,
  updatedAt,
  canCustomize,
  hasReceivingAccess,
  hasPickListAccess,
  hasReportingAccess,
  openWrrs,
  openPickLists,
  kpis,
  flowData,
  occupancyData,
  deliveryPerformance,
  unavailableWidgets,
  recentActivity,
  weeklyTrendData,
  monthlyOutgoingQty,
  widgetData,
  editing,
  onEditingChange,
  showTitle = true,
  showEditButton = true,
  filterOptions,
}: Props) {
  const router = useRouter();
  const [internalEditing, setInternalEditing] = useState(false);
  const [draft, setDraft] = useState(configuration);
  const [revision, setRevision] = useState(updatedAt);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gridReady, setGridReady] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(configuration), [draft, configuration]);
  const isEditing = editing ?? internalEditing;
  const setEditing = (next: boolean) => {
    if (onEditingChange) onEditingChange(next);
    else setInternalEditing(next);
  };

  const availableWidgetKeys = useMemo(() => {
    const capabilityAccess: Record<string, boolean> = {
      "reporting.read": hasReportingAccess,
      "receiving.view": hasReceivingAccess,
      "pick_list.read": hasPickListAccess,
    };
    return (Object.keys(WIDGET_REGISTRY) as WidgetKey[]).filter((key) =>
      WIDGET_REGISTRY[key].requiredCapabilities.every((capability) => capabilityAccess[capability] === true),
    );
  }, [hasPickListAccess, hasReceivingAccess, hasReportingAccess]);

  useEffect(() => {
    if (!isEditing) {
      setGridReady(false);
      setDraft(configuration);
      setRevision(updatedAt);
    }
  }, [configuration, isEditing, updatedAt]);

  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [dirty]);

  const changeWidget = (instanceId: string, change: (widget: DashboardWidget) => DashboardWidget) => {
    setDraft((current) => ({ ...current, widgets: current.widgets.map((widget) => widget.instanceId === instanceId ? change(widget) : widget) }));
    setError(null);
  };

  const updateWidgetSettings = (instanceId: string, key: string, value: unknown) => {
    changeWidget(instanceId, (widget) => ({
      ...widget,
      settings: value === "" ? Object.fromEntries(Object.entries(widget.settings).filter(([settingKey]) => settingKey !== key)) : { ...widget.settings, [key]: value },
    }));
  };

  const reorder = (fromId: string, toId: string) => {
    if (fromId === toId) return;
    setDraft((current) => {
      const widgets = [...current.widgets];
      const fromIndex = widgets.findIndex((widget) => widget.instanceId === fromId);
      const toIndex = widgets.findIndex((widget) => widget.instanceId === toId);
      if (fromIndex < 0 || toIndex < 0) return current;
      const [moved] = widgets.splice(fromIndex, 1);
      widgets.splice(toIndex, 0, moved);
      return { ...current, widgets: updateOrder(widgets) };
    });
  };

  const resize = (widget: DashboardWidget, delta: number) => {
    const nextWidth = Math.max(3, Math.min(WIDGET_REGISTRY[widget.widgetKey].maxSize.w, widget.layout.w + delta));
    const nextWidgets = draft.widgets.map((candidate) => candidate.instanceId === widget.instanceId ? { ...candidate, layout: { ...candidate.layout, w: nextWidth } } : candidate);
    if (!validateLayout(nextWidgets).ok) {
      setError("That size would overlap another widget. Try a smaller size or move the widget first.");
      return;
    }
    setDraft((current) => ({ ...current, widgets: nextWidgets }));
    setError(null);
  };

  const resizeHeight = (widget: DashboardWidget, delta: number) => {
    const definition = WIDGET_REGISTRY[widget.widgetKey];
    const nextHeight = Math.max(definition.minSize.h, Math.min(definition.maxSize.h, widget.layout.h + delta));
    const nextWidgets = draft.widgets.map((candidate) => candidate.instanceId === widget.instanceId ? { ...candidate, layout: { ...candidate.layout, h: nextHeight } } : candidate);
    if (!validateLayout(nextWidgets).ok) {
      setError("That height would overlap another widget. Try a shorter size or move the widget first.");
      return;
    }
    setDraft((current) => ({ ...current, widgets: nextWidgets }));
    setError(null);
  };

  const addWidget = (widgetKey: WidgetKey) => {
    const definition = WIDGET_REGISTRY[widgetKey];
    const instanceId = `${widgetKey}-${Date.now()}`;
    const next = {
      instanceId,
      widgetKey,
      displayTitle: definition.label,
      layout: { ...definition.defaultLayout, x: 0, y: nextAvailableRow(draft.widgets) },
      settings: {},
    } satisfies DashboardWidget;
    setDraft((current) => ({ ...current, widgets: [...current.widgets, next] }));
    setEditing(true);
  };

  const save = async () => {
    if (isSaving) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setError("Dashboard changes cannot be saved while you are offline. Reconnect and try again.");
      return;
    }
    setError(null);
    setIsSaving(true);
    try {
      const result = await saveDashboardConfiguration(draft, revision);
      if (!result.ok) {
        setError(result.error === "conflict" ? "This dashboard changed in another session. Refresh to review the current layout before saving." : "Dashboard changes could not be saved. Review the layout and try again.");
        return;
      }
      setRevision(result.updatedAt);
      setMessage("Dashboard changes saved. The updated layout is now shown.");
      setEditing(false);
      router.refresh();
    } catch {
      setError("Dashboard changes could not be saved. Check your connection and try again.");
    } finally {
      setIsSaving(false);
    }
  };

  const reset = async () => {
    if (isSaving) return;
    if (!window.confirm("Reset this dashboard to its default layout? Your saved presentation settings will be replaced.")) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setError("The dashboard cannot be reset while you are offline. Reconnect and try again.");
      return;
    }
    setError(null);
    setIsSaving(true);
    try {
      const result = await resetDashboardConfiguration(revision);
      if (!result.ok) {
        setError(result.error === "conflict" ? "This dashboard changed in another session. Refresh before resetting." : "The dashboard could not be reset. Try again.");
        return;
      }
      setDraft(DEFAULT_DASHBOARD_CONFIGURATION);
      setRevision(result.updatedAt);
      setEditing(false);
      setMessage("Dashboard reset to the default layout. The default widgets are now shown.");
      router.refresh();
    } catch {
      setError("The dashboard could not be reset. Check your connection and try again.");
    } finally {
      setIsSaving(false);
    }
  };

  const cancel = () => {
    if (dirty && !window.confirm("Discard unsaved dashboard changes?")) return;
    setDraft(configuration);
    setEditing(false);
    setError(null);
  };

  const handleGridLayoutChange = (layout: GridLayout) => {
    const nextWidgets = draft.widgets.map((widget) => {
      const item = layout.find((candidate) => candidate.i === widget.instanceId);
      return item
        ? { ...widget, layout: { x: item.x, y: item.y, w: item.w, h: item.h } }
        : widget;
    });
    if (!validateLayout(nextWidgets).ok) {
      setError("Those widget positions overlap. Move or resize the cards and try again.");
      return;
    }
    setDraft((current) => ({ ...current, widgets: current.widgets.map((widget) => {
      const updated = nextWidgets.find((candidate) => candidate.instanceId === widget.instanceId);
      return updated ?? widget;
    }) }));
    setError(null);
  };

  const widgetCards = [...draft.widgets]
    .sort((a, b) => a.layout.y - b.layout.y || a.layout.x - b.layout.x)
    .map((widget) => (
      <div
        key={widget.instanceId}
        className={`${styles.widget} min-w-0`}
        style={{
          "--grid-x": widget.layout.x + 1,
          "--grid-y": widget.layout.y + 1,
          "--grid-w": widget.layout.w,
          "--grid-h": widget.layout.h,
        } as CSSProperties}
      >
        <div className="relative h-full min-w-0 rounded-xl">
          {isEditing && <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-brand-navy/30 bg-surface-white px-2 py-2"><div className="dashboard-widget-drag-handle flex min-h-11 min-w-11 cursor-grab touch-none items-center justify-center rounded text-text-grey" aria-label={`Drag ${widgetTitle(widget)} to reposition`}><GripVertical size={17} aria-hidden="true" /></div><input aria-label={`${widgetTitle(widget)} title`} value={widget.displayTitle} onChange={(event) => changeWidget(widget.instanceId, (current) => ({ ...current, displayTitle: event.target.value }))} className="min-w-40 flex-1 rounded border border-border px-2 py-1 font-body text-body-sm" /><button type="button" title="Move up" aria-label={`Move ${widgetTitle(widget)} up`} onClick={() => { const index = draft.widgets.findIndex((item) => item.instanceId === widget.instanceId); if (index > 0) reorder(widget.instanceId, draft.widgets[index - 1].instanceId); }} className="min-h-11 min-w-11 rounded p-2 text-brand-navy hover:bg-surface-light-grey"><ArrowUp size={16} /></button><button type="button" title="Move down" aria-label={`Move ${widgetTitle(widget)} down`} onClick={() => { const index = draft.widgets.findIndex((item) => item.instanceId === widget.instanceId); if (index >= 0 && index < draft.widgets.length - 1) reorder(widget.instanceId, draft.widgets[index + 1].instanceId); }} className="min-h-11 min-w-11 rounded p-2 text-brand-navy hover:bg-surface-light-grey"><ArrowDown size={16} /></button><button type="button" aria-label={`Make ${widgetTitle(widget)} wider`} onClick={() => resize(widget, 1)} className="min-h-11 min-w-11 rounded p-2 text-brand-navy hover:bg-surface-light-grey"><Maximize2 size={16} /></button><button type="button" aria-label={`Make ${widgetTitle(widget)} narrower`} onClick={() => resize(widget, -1)} className="min-h-11 min-w-11 rounded p-2 text-brand-navy hover:bg-surface-light-grey"><Minus size={16} /></button><button type="button" aria-label={`Make ${widgetTitle(widget)} taller`} onClick={() => resizeHeight(widget, 1)} className="min-h-11 min-w-11 rounded p-2 text-brand-navy hover:bg-surface-light-grey"><ArrowDown size={16} /></button><button type="button" aria-label={`Make ${widgetTitle(widget)} shorter`} onClick={() => resizeHeight(widget, -1)} className="min-h-11 min-w-11 rounded p-2 text-brand-navy hover:bg-surface-light-grey"><ArrowUp size={16} /></button><button type="button" aria-label={`Duplicate ${widgetTitle(widget)}`} onClick={() => setDraft((current) => ({ ...current, widgets: [...current.widgets, { ...widget, instanceId: `${widget.widgetKey}-${Date.now()}`, layout: { ...widget.layout, y: nextAvailableRow(current.widgets), x: 0 } }] }))} className="min-h-11 min-w-11 rounded p-2 text-brand-navy hover:bg-surface-light-grey"><Copy size={16} /></button><button type="button" aria-label={`Remove ${widgetTitle(widget)}`} onClick={() => setDraft((current) => ({ ...current, widgets: current.widgets.filter((item) => item.instanceId !== widget.instanceId) }))} className="min-h-11 min-w-11 rounded p-2 text-status-held hover:bg-status-held/10"><Trash2 size={16} /></button></div>}
          {isEditing && <div className="mb-2 grid gap-2 rounded-lg border border-border bg-surface-white p-3 sm:grid-cols-2">{WIDGET_REGISTRY[widget.widgetKey].formats.length > 1 && <label className="font-body text-body-sm text-text-grey">Format<select aria-label={`${widgetTitle(widget)} format`} className="mt-1 block min-h-10 w-full rounded border border-border bg-surface-white px-2 text-on-surface" value={typeof widget.settings.format === "string" && (WIDGET_REGISTRY[widget.widgetKey].formats as readonly string[]).includes(widget.settings.format) ? widget.settings.format : WIDGET_REGISTRY[widget.widgetKey].formats[0]} onChange={(event) => updateWidgetSettings(widget.instanceId, "format", event.target.value)}>{WIDGET_REGISTRY[widget.widgetKey].formats.map((format) => <option key={format} value={format}>{format}</option>)}</select></label>}{(WIDGET_FILTER_FIELDS[widget.widgetKey] ?? []).filter((field) => (field !== "locationId" || filterOptions?.canChooseLocation || widget.settings.locationId) && (field !== "organizationId" || filterOptions?.canChooseOrganization || widget.settings.organizationId)).map((field) => {
            const currentValue = typeof widget.settings[field] === "string" || typeof widget.settings[field] === "number" ? String(widget.settings[field]) : "";
            const choices: Array<{ value: string; label: string }> = field === "dateRange"
              ? [{ value: "today", label: "Today" }, { value: "7d", label: "Last 7 days" }, { value: "30d", label: "Last 30 days" }, { value: "90d", label: "Last 90 days" }, { value: "month_to_date", label: "Month to date" }]
              : field === "inventoryModel"
                ? [{ value: "all", label: "All models" }, { value: "vmi", label: "VMI" }, { value: "trading", label: "Trading" }, { value: "supplies", label: "Supplies" }]
                : field === "locationId"
                  ? (filterOptions?.locations ?? []).map(({ id, label }) => ({ value: id, label }))
                  : field === "organizationId"
                    ? (filterOptions?.organizations ?? []).map(({ id, name }) => ({ value: id, label: name }))
                    : field === "recordLimit"
                      ? [...new Set([5, 10, 20, 50, ...(currentValue ? [Number(currentValue)] : [])])].sort((a, b) => a - b).map((value) => ({ value: String(value), label: `Show ${value}` }))
                      : [{ value: "newest", label: "Newest first" }, { value: "oldest", label: "Oldest first" }];
            const label = field === "dateRange" ? "Date range" : field === "locationId" ? "Location" : field === "organizationId" ? "Organization" : field === "inventoryModel" ? "Inventory Model" : field === "recordLimit" ? "Record limit" : "Sort order";
            return <label key={field} className="font-body text-body-sm text-text-grey">{label}<select aria-label={`${widgetTitle(widget)} ${label}`} className="mt-1 block min-h-10 w-full rounded border border-border bg-surface-white px-2 text-on-surface" value={currentValue} onChange={(event) => updateWidgetSettings(widget.instanceId, field, field === "recordLimit" ? Number(event.target.value) : event.target.value)}><option value="">All / default</option>{currentValue && !choices.some((choice) => choice.value === currentValue) && <option value={currentValue}>Saved selection unavailable</option>}{choices.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}</select></label>;
          })}{(WIDGET_FILTER_FIELDS[widget.widgetKey] ?? []).includes("organizationId") && filterOptions?.canChooseOrganization && <p className="sm:col-span-2 font-body text-body-xs text-text-grey">Organization matches this widget’s source relationship, such as stock owner, receiving vendor, or outgoing customer.</p>}{widget.widgetKey === "announcement" && <label className="font-body text-body-sm text-text-grey sm:col-span-2">Announcement text<textarea aria-label="Announcement text" className="mt-1 block min-h-24 w-full rounded border border-border bg-surface-white px-2 py-1 text-on-surface" maxLength={2000} value={typeof widget.settings.text === "string" ? widget.settings.text : ""} onChange={(event) => updateWidgetSettings(widget.instanceId, "text", event.target.value)} /></label>}</div>}
          <WidgetContent widget={widget} hasReceivingAccess={hasReceivingAccess} hasPickListAccess={hasPickListAccess} hasReportingAccess={hasReportingAccess} openWrrs={openWrrs} openPickLists={openPickLists} kpis={kpis} flowData={flowData} occupancyData={occupancyData} deliveryPerformance={deliveryPerformance} unavailableWidgets={unavailableWidgets} recentActivity={recentActivity} weeklyTrendData={weeklyTrendData} monthlyOutgoingQty={monthlyOutgoingQty} widgetData={widgetData} />
        </div>
      </div>
    ));

  return <div className="space-y-5">
    {showTitle && <div className="flex flex-wrap items-start justify-between gap-4">
      <div><h1 className="font-heading text-2xl font-bold text-brand-navy">{isEditing ? <input aria-label="Dashboard title" className="rounded border border-border bg-surface-white px-2 py-1" value={draft.title} onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))} /> : configuration.title}</h1>{isEditing ? <textarea aria-label="Dashboard description" className="mt-2 w-full max-w-xl rounded border border-border bg-surface-white px-2 py-1 font-body text-body-sm" value={draft.description ?? ""} onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value || null }))} placeholder="Optional description" rows={2} /> : configuration.description && <p className="mt-1 font-body text-body-sm text-text-grey">{configuration.description}</p>}</div>
      {showEditButton && canCustomize && !isEditing && <button type="button" onClick={() => { setMessage(null); setEditing(true); }} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 py-2 font-label text-label font-bold uppercase tracking-wide text-white focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy"><Settings2 size={17} aria-hidden="true" />Edit Dashboard</button>}
    </div>}

    {isEditing && !showTitle && <div className="rounded-xl border border-brand-navy/20 bg-surface-white p-3 shadow-elevation-1"><label htmlFor="dashboard-title-editor" className="font-label text-label-xs font-bold uppercase tracking-wide text-text-grey">Dashboard title</label><input id="dashboard-title-editor" aria-label="Dashboard title" className="mt-1 block w-full rounded border border-border bg-surface-white px-2 py-1 font-heading text-lg font-bold text-brand-navy" value={draft.title} onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))} /></div>}

    {message && <div role="status" className="rounded-lg border border-status-available/30 bg-status-available/10 px-4 py-3 font-body text-body-sm text-on-surface">{message}</div>}
    {error && <div role="alert" className="rounded-lg border border-status-held/30 bg-status-held/10 px-4 py-3 font-body text-body-sm text-on-surface">{error}</div>}

    {isEditing && <div className="flex flex-wrap items-center gap-2 rounded-xl border border-brand-navy/20 bg-surface-white p-3 shadow-elevation-1" aria-busy={isSaving}><span className="mr-2 font-body text-body-sm text-text-grey">{isSaving ? "Saving dashboard" : "Edit Mode"}</span><details className="relative"><summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg border border-border px-3 py-2 font-label text-label font-bold text-brand-navy"><Plus size={16} aria-hidden="true" />Add Widget</summary><div className="absolute left-0 top-12 z-20 grid w-72 gap-1 rounded-lg border border-border bg-surface-white p-2 shadow-elevation-2">{availableWidgetKeys.map((key) => <button type="button" key={key} onClick={() => addWidget(key)} className="rounded px-3 py-2 text-left font-body text-body-sm hover:bg-surface-light-grey">{WIDGET_REGISTRY[key].label}</button>)}</div></details><button type="button" disabled={isSaving} onClick={save} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-3 py-2 font-label text-label font-bold text-white disabled:cursor-wait disabled:opacity-60"><Save size={16} aria-hidden="true" />{isSaving ? "Saving…" : "Save Changes"}</button><button type="button" disabled={isSaving} onClick={cancel} className="min-h-11 rounded-lg border border-border px-3 py-2 font-label text-label font-bold text-brand-navy disabled:opacity-60">Cancel</button><button type="button" disabled={isSaving} onClick={reset} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-status-held/30 px-3 py-2 font-label text-label font-bold text-status-held disabled:opacity-60"><RotateCcw size={16} aria-hidden="true" />Reset to Default</button></div>}

    {isEditing ? (
      <>
        {!gridReady && <div className={styles.widgetGrid}>{widgetCards}</div>}
        <DashboardGridEditor
          widgets={draft.widgets}
          onLayoutChange={handleGridLayoutChange}
          onReady={() => setGridReady(true)}
        >
          {gridReady ? widgetCards : null}
        </DashboardGridEditor>
      </>
    ) : (
      <div className={styles.widgetGrid}>{widgetCards}</div>
    )}
  </div>;
}

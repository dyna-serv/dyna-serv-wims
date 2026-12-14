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
  Plus,
  RotateCcw,
  Save,
  Settings2,
  Trash2,
  Ellipsis,
} from "@/components/ui/icons";
import { Button } from "@/components/ui/Button";
import { Modal, ModalBody, ModalFooter } from "@/components/ui/Modal";
import { Dropdown, DropdownItem, DropdownPopover, DropdownTrigger } from "@/components/ui/boardui/Dropdown";
import { Select, SelectItem } from "@/components/ui/boardui/Select";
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

function WidgetSettings({
  widget,
  filterOptions,
  onChange,
  onUpdateSetting,
}: {
  widget: DashboardWidget;
  filterOptions?: DashboardFilterOptions;
  onChange: (change: (widget: DashboardWidget) => DashboardWidget) => void;
  onUpdateSetting: (key: string, value: unknown) => void;
}) {
  const formats = WIDGET_REGISTRY[widget.widgetKey].formats;
  const fields = (WIDGET_FILTER_FIELDS[widget.widgetKey] ?? []).filter((field) =>
    (field !== "locationId" || filterOptions?.canChooseLocation || widget.settings.locationId) &&
    (field !== "organizationId" || filterOptions?.canChooseOrganization || widget.settings.organizationId),
  );
  const currentFormat = typeof widget.settings.format === "string" && (formats as readonly string[]).includes(widget.settings.format)
    ? widget.settings.format
    : formats[0];

  const choicesFor = (field: string, currentValue: string): Array<{ value: string; label: string }> => {
    if (field === "dateRange") return [
      { value: "today", label: "Today" },
      { value: "7d", label: "Last 7 days" },
      { value: "30d", label: "Last 30 days" },
      { value: "90d", label: "Last 90 days" },
      { value: "month_to_date", label: "Month to date" },
    ];
    if (field === "inventoryModel") return [
      { value: "all", label: "All models" },
      { value: "vmi", label: "VMI" },
      { value: "trading", label: "Trading" },
      { value: "supplies", label: "Supplies" },
    ];
    if (field === "locationId") return (filterOptions?.locations ?? []).map(({ id, label }) => ({ value: id, label }));
    if (field === "organizationId") return (filterOptions?.organizations ?? []).map(({ id, name }) => ({ value: id, label: name }));
    if (field === "recordLimit") return [...new Set([5, 10, 20, 50, ...(currentValue ? [Number(currentValue)] : [])])]
      .sort((a, b) => a - b)
      .map((value) => ({ value: String(value), label: `Show ${value}` }));
    return [{ value: "newest", label: "Newest first" }, { value: "oldest", label: "Oldest first" }];
  };

  const labelFor = (field: string) => field === "dateRange" ? "Date range"
    : field === "locationId" ? "Location"
      : field === "organizationId" ? "Organization"
        : field === "inventoryModel" ? "Inventory Model"
          : field === "recordLimit" ? "Record limit" : "Sort order";

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="block font-body text-[14px] leading-5 text-on-surface sm:col-span-2">
        Widget name
        <input
          aria-label={`${widget.displayTitle || WIDGET_REGISTRY[widget.widgetKey].label} title`}
          value={widget.displayTitle}
          onChange={(event) => onChange((current) => ({ ...current, displayTitle: event.target.value }))}
          className="mt-1 block min-h-11 w-full rounded-lg border border-border bg-surface-white px-3 font-body text-[14px] leading-5 text-on-surface focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"
        />
      </label>
      {formats.length > 1 && (
        <Select
          label="Chart style"
          aria-label={`${widget.displayTitle || WIDGET_REGISTRY[widget.widgetKey].label} format`}
          selectedKey={currentFormat}
          onSelectionChange={(key) => onUpdateSetting("format", key?.toString() ?? "")}
          surface="office"
        >
          {formats.map((format) => <SelectItem key={format} id={format}>{format[0].toUpperCase() + format.slice(1)}</SelectItem>)}
        </Select>
      )}
      {fields.map((field) => {
        const currentValue = typeof widget.settings[field] === "string" || typeof widget.settings[field] === "number"
          ? String(widget.settings[field])
          : "";
        const choices = choicesFor(field, currentValue);
        const selectLabel = labelFor(field);
        return (
          <Select
            key={field}
            label={selectLabel}
            aria-label={`${widget.displayTitle || WIDGET_REGISTRY[widget.widgetKey].label} ${selectLabel}`}
            selectedKey={currentValue || "default"}
            onSelectionChange={(key) => {
              const value = key?.toString() === "default" ? "" : key?.toString() ?? "";
              onUpdateSetting(field, field === "recordLimit" && value ? Number(value) : value);
            }}
            surface="office"
          >
            <SelectItem id="default">All / default</SelectItem>
            {currentValue && !choices.some((choice) => choice.value === currentValue) && (
              <SelectItem id={currentValue}>Saved selection unavailable</SelectItem>
            )}
            {choices.map((choice) => <SelectItem key={choice.value} id={choice.value}>{choice.label}</SelectItem>)}
          </Select>
        );
      })}
      {(fields.includes("organizationId") && filterOptions?.canChooseOrganization) && (
        <p className="font-body text-[14px] leading-5 text-text-grey sm:col-span-2">
          Organization choices are limited to the data this widget is allowed to show.
        </p>
      )}
      {widget.widgetKey === "announcement" && (
        <label className="block font-body text-[14px] leading-5 text-on-surface sm:col-span-2">
          Note
          <textarea
            aria-label="Announcement text"
            className="mt-1 block min-h-24 w-full rounded-lg border border-border bg-surface-white px-3 py-2 text-[14px] leading-5 text-on-surface focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"
            maxLength={2000}
            value={typeof widget.settings.text === "string" ? widget.settings.text : ""}
            onChange={(event) => onUpdateSetting("text", event.target.value)}
          />
        </label>
      )}
    </div>
  );
}

function MetricWidget({ title, value, detail, href, format = "kpi" }: { title: string; value: string; detail: string; href?: string; format?: string }) {
  if (format === "table") {
    return <div className="overflow-x-auto rounded-xl border border-border bg-surface-white shadow-elevation-1"><table className="w-full border-collapse text-left font-body text-[14px] leading-5"><caption className="px-4 py-3 text-left font-body text-[16px] leading-5 font-semibold text-on-surface">{title}</caption><tbody><tr className="border-t border-border"><th scope="row" className="px-4 py-3 font-semibold text-on-surface">Value</th><td className="px-4 py-3 text-right tabular-nums text-on-surface">{value}</td></tr><tr className="border-t border-border"><th scope="row" className="px-4 py-3 font-semibold text-on-surface">Details</th><td className="px-4 py-3 text-right text-text-grey">{detail}</td></tr></tbody></table></div>;
  }
  const content = (
    <div className="min-w-0 rounded-xl border border-border bg-surface-white p-5 shadow-elevation-1">
      <p className="font-body text-[12px] leading-4 font-semibold uppercase tracking-wide text-text-grey">{title}</p>
      <p className="mt-2 font-body text-[24px] leading-7 font-semibold tabular-nums text-brand-navy">{value}</p>
      <p className="mt-2 font-body text-[14px] leading-5 text-text-grey">{detail}</p>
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
      return hasReportingAccess && kpis ? format === "table" ? <table className="w-full border-collapse rounded-xl border border-border bg-surface-white text-left font-body text-[14px] leading-5"><caption className="px-4 py-3 text-left font-body text-[16px] leading-5 font-semibold text-on-surface">{widgetTitle(widget)}</caption><tbody>{[["Low stock", kpis.stockHealth.lowStockCount], ["Held lots", kpis.stockHealth.heldLotsCount], ["Inspection pass rate", `${kpis.stockHealth.qcPassRatePct}%`]].map(([label, value]) => <tr key={label} className="border-t border-border"><th scope="row" className="px-4 py-3 font-semibold text-on-surface">{label}</th><td className="px-4 py-3 text-right tabular-nums text-on-surface">{value}</td></tr>)}</tbody></table> : <KpiGrid data={kpis} title={widgetTitle(widget)} hasReceivingAccess={hasReceivingAccess} hasPickListAccess={hasPickListAccess} /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Stock health data", hasReportingAccess)} />;
    case "receiving-volume":
      return hasReceivingAccess && openWrrs !== null ? <MetricWidget title={widgetTitle(widget)} value={formatNumber(openWrrs)} detail="Receiving documents currently in progress" href="/receiving" /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Receiving queue data", hasReceivingAccess)} />;
    case "outgoing-volume":
      return instanceData?.unavailable ? <MetricWidget title={widgetTitle(widget)} value="—" detail={widgetUnavailableDetail("outgoing data", hasPickListAccess, instanceData.unavailableReason)} /> : hasPickListAccess && resolvedMonthlyOutgoingQty !== undefined ? <MetricWidget title={widgetTitle(widget)} value={formatNumber(resolvedMonthlyOutgoingQty)} detail="Outgoing quantity for the selected range" href="/outgoing" /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Outgoing data", hasPickListAccess)} />;
    case "weekly-outgoing-trend":
      return instanceData?.unavailable ? <MetricWidget title={widgetTitle(widget)} value="—" detail={widgetUnavailableDetail("weekly outgoing data", hasPickListAccess, instanceData.unavailableReason)} /> : hasPickListAccess && resolvedWeeklyTrendData ? <div className="flex h-full min-w-0 flex-col rounded-xl border border-border bg-surface-white p-4"><h2 className="font-body text-[16px] leading-5 font-semibold text-on-surface">{widgetTitle(widget)}</h2><p className="mt-1 font-body text-[14px] leading-5 text-text-grey">Outgoing quantity and CBM for the selected range</p>{resolvedWeeklyTrendData.length ? <WeeklyTrendChart data={resolvedWeeklyTrendData} format={format === "bar" ? "bar" : "line"} /> : <p className="mt-4 rounded-lg bg-surface-light-grey px-3 py-4 font-body text-[14px] leading-5 text-text-grey">No weekly movement data is available for this view.</p>}</div> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Weekly outgoing data", hasPickListAccess)} />;
    case "low-stock":
      return hasReportingAccess && kpis ? <MetricWidget title={widgetTitle(widget)} value={formatNumber(kpis.stockHealth.lowStockCount)} detail="Items at or below their reorder level" href="/inventory" format={format} /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Low-stock data", hasReportingAccess)} />;
    case "location-occupancy":
      return instanceData?.unavailable ? <MetricWidget title={widgetTitle(widget)} value="—" detail={widgetUnavailableDetail("location occupancy data", hasReportingAccess, instanceData.unavailableReason)} /> : hasReportingAccess && resolvedOccupancyData ? <LocationOccupancyChart initialData={resolvedOccupancyData} title={widgetTitle(widget)} format={format === "bar" ? "bar" : "donut"} /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Location occupancy data", hasReportingAccess)} />;
    case "inventory-model-summary":
      return instanceData?.unavailable ? <MetricWidget title={widgetTitle(widget)} value="—" detail={widgetUnavailableDetail("Inventory Model data", hasReportingAccess, instanceData.unavailableReason)} /> : hasReportingAccess && resolvedFlowData ? <MetricWidget title={widgetTitle(widget)} value={formatNumber(sumFlow(resolvedFlowData, "inbound"))} detail="Inbound quantity across the selected Inventory Model filter" href="/reports" /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Inventory Model data", hasReportingAccess)} />;
    case "movement-trend":
      return instanceData?.unavailable ? <MetricWidget title={widgetTitle(widget)} value="—" detail={widgetUnavailableDetail("Movement data", hasReportingAccess, instanceData.unavailableReason)} /> : hasReportingAccess && resolvedFlowData ? <FlowMovementChart initialData={resolvedFlowData} title={widgetTitle(widget)} format={format === "line" || format === "area" ? format : "bar"} /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Movement data", hasReportingAccess)} />;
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
      return <section className="space-y-3"><h2 className="font-body text-[16px] leading-5 font-semibold text-on-surface">{widgetTitle(widget)}</h2><div className="grid gap-2 sm:grid-cols-2">{hasReceivingAccess && <Link className="rounded-lg border border-border p-3 font-body text-[14px] leading-5 text-brand-navy hover:bg-surface-light-grey" href="/receiving">Receiving / Incoming</Link>}{hasReportingAccess && <Link className="rounded-lg border border-border p-3 font-body text-[14px] leading-5 text-brand-navy hover:bg-surface-light-grey" href="/inventory">Master Inventory</Link>}{hasPickListAccess && <Link className="rounded-lg border border-border p-3 font-body text-[14px] leading-5 text-brand-navy hover:bg-surface-light-grey" href="/outgoing">Withdrawal / Outgoing</Link>}{hasReportingAccess && <Link className="rounded-lg border border-border p-3 font-body text-[14px] leading-5 text-brand-navy hover:bg-surface-light-grey" href="/reports">Reports & Analytics</Link>}</div></section>;
    case "announcement":
      return <section className="space-y-3"><h2 className="font-body text-[16px] leading-5 font-semibold text-on-surface">{widgetTitle(widget)}</h2><p className="whitespace-pre-wrap font-body text-[14px] leading-5 text-on-surface">{typeof widget.settings.text === "string" && widget.settings.text.trim() ? widget.settings.text : "No announcement has been added."}</p></section>;
    default:
      return <MetricWidget title={widgetTitle(widget)} value="—" detail="This widget is unavailable. Remove it or contact an Administrator." />;
  }
}

function ActivityList({ title, items, empty, format = "activity", limit = 10 }: { title: string; items: Props["recentActivity"]; empty: string; format?: string; limit?: number }) {
  if (format === "table") return <div className="overflow-x-auto rounded-xl border border-border bg-surface-white shadow-elevation-1"><table className="w-full border-collapse text-left font-body text-[14px] leading-5"><caption className="px-4 py-3 text-left font-body text-[16px] leading-5 font-semibold text-on-surface">{title}</caption><thead><tr className="border-y border-border bg-surface-light-grey"><th scope="col" className="px-4 py-3">Activity</th><th scope="col" className="px-4 py-3">Time</th></tr></thead><tbody>{items.length ? items.slice(0, limit).map((item) => <tr key={item.id} className="border-b border-border"><td className="px-4 py-3 text-on-surface">{item.description}</td><td className="px-4 py-3 text-text-grey">{item.timestamp ? new Date(item.timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "—"}</td></tr>) : <tr><td colSpan={2} className="px-4 py-3 text-text-grey">{empty}</td></tr>}</tbody></table></div>;
  return <section className="min-w-0 rounded-xl border border-border bg-surface-white p-4 shadow-elevation-1"><div className="flex min-w-0 items-center gap-2"><Activity size={18} className="shrink-0 text-brand-navy" aria-hidden="true" /><h2 className="min-w-0 wrap-break-word font-body text-[16px] leading-5 font-semibold text-on-surface">{title}</h2></div>{items.length ? <ol className="mt-3 divide-y divide-border">{items.slice(0, limit).map((item) => <li key={item.id} className="flex min-w-0 items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"><span className="min-w-0 wrap-break-word font-body text-[14px] leading-5 text-on-surface">{item.description}</span>{item.timestamp && <time className="shrink-0 font-body text-[12px] leading-4 tabular-nums text-text-grey" dateTime={item.timestamp}>{new Date(item.timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</time>}</li>)}</ol> : <p className="mt-3 font-body text-[14px] leading-5 text-text-grey">{empty}</p>}</section>;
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
  const [settingsWidgetId, setSettingsWidgetId] = useState<string | null>(null);
  const [widgetLibraryOpen, setWidgetLibraryOpen] = useState(false);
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
          {isEditing && (
            <div className="mb-2 flex min-h-12 min-w-0 items-center gap-2 rounded-xl border border-border bg-surface-white px-2 py-1 shadow-elevation-1">
              <button type="button" className="dashboard-widget-drag-handle flex h-11 w-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-text-grey hover:bg-background" aria-label={`Drag ${widgetTitle(widget)} to reposition`}>
                <GripVertical size={18} aria-hidden="true" />
              </button>
              <span className="min-w-0 flex-1 truncate font-body text-[14px] font-semibold leading-5 text-on-surface">{widgetTitle(widget)}</span>
              <Button size="sm" variant="outline" leftIcon={<Settings2 size={16} aria-hidden="true" />} onClick={() => setSettingsWidgetId(widget.instanceId)} aria-label={`Settings for ${widgetTitle(widget)}`}>
                Settings
              </Button>
              <Dropdown surface="office">
                <DropdownTrigger aria-label={`More options for ${widgetTitle(widget)}`} className="!h-11 !w-11 !min-w-11 shrink-0 justify-center px-0">
                  <Ellipsis size={18} aria-hidden="true" />
                </DropdownTrigger>
                <DropdownPopover aria-label={`${widgetTitle(widget)} options`} variant="compact" className="w-64">
                  <DropdownItem onSelect={() => { const index = draft.widgets.findIndex((item) => item.instanceId === widget.instanceId); if (index > 0) reorder(widget.instanceId, draft.widgets[index - 1].instanceId); }}>
                    <ArrowUp size={16} aria-hidden="true" />Move up
                  </DropdownItem>
                  <DropdownItem onSelect={() => { const index = draft.widgets.findIndex((item) => item.instanceId === widget.instanceId); if (index >= 0 && index < draft.widgets.length - 1) reorder(widget.instanceId, draft.widgets[index + 1].instanceId); }}>
                    <ArrowDown size={16} aria-hidden="true" />Move down
                  </DropdownItem>
                  <DropdownItem onSelect={() => resize(widget, -1)}><span aria-hidden="true">−</span>Make narrower</DropdownItem>
                  <DropdownItem onSelect={() => resize(widget, 1)}><span aria-hidden="true">＋</span>Make wider</DropdownItem>
                  <DropdownItem onSelect={() => resizeHeight(widget, -1)}><ArrowUp size={16} aria-hidden="true" />Make shorter</DropdownItem>
                  <DropdownItem onSelect={() => resizeHeight(widget, 1)}><ArrowDown size={16} aria-hidden="true" />Make taller</DropdownItem>
                  <DropdownItem onSelect={() => setDraft((current) => ({ ...current, widgets: [...current.widgets, { ...widget, instanceId: `${widget.widgetKey}-${Date.now()}`, layout: { ...widget.layout, y: nextAvailableRow(current.widgets), x: 0 } }] }))}>
                    <Copy size={16} aria-hidden="true" />Duplicate widget
                  </DropdownItem>
                  <DropdownItem onSelect={() => setDraft((current) => ({ ...current, widgets: current.widgets.filter((item) => item.instanceId !== widget.instanceId) }))} className="text-status-held">
                    <Trash2 size={16} aria-hidden="true" />Remove widget
                  </DropdownItem>
                </DropdownPopover>
              </Dropdown>
            </div>
          )}
          <div className={isEditing ? styles.widgetContentEditing : undefined}>
            <WidgetContent widget={widget} hasReceivingAccess={hasReceivingAccess} hasPickListAccess={hasPickListAccess} hasReportingAccess={hasReportingAccess} openWrrs={openWrrs} openPickLists={openPickLists} kpis={kpis} flowData={flowData} occupancyData={occupancyData} deliveryPerformance={deliveryPerformance} unavailableWidgets={unavailableWidgets} recentActivity={recentActivity} weeklyTrendData={weeklyTrendData} monthlyOutgoingQty={monthlyOutgoingQty} widgetData={widgetData} />
          </div>
        </div>
      </div>
    ));

  const settingsWidget = draft.widgets.find((widget) => widget.instanceId === settingsWidgetId) ?? null;

  return <div className="space-y-5 font-body text-[14px] leading-5">
    {showEditButton && canCustomize && !isEditing && (
      <div className="flex justify-end">
        <Button size="sm" variant="outline" leftIcon={<Settings2 size={16} aria-hidden="true" />} onClick={() => { setMessage(null); setEditing(true); }}>
          Edit Dashboard
        </Button>
      </div>
    )}

    {message && <div role="status" className="rounded-xl border border-status-available/30 bg-status-available/10 px-4 py-3 font-body text-[14px] leading-5 text-on-surface">{message}</div>}
    {error && <div role="alert" className="rounded-xl border border-status-held/30 bg-status-held/10 px-4 py-3 font-body text-[14px] leading-5 text-on-surface">{error}</div>}

    {isEditing && (
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-surface-white p-3 shadow-elevation-1" aria-busy={isSaving}>
        <span className="mr-auto font-body text-[14px] font-semibold leading-5 text-on-surface">{isSaving ? "Saving dashboard" : "Edit Mode"}</span>
        <Dropdown surface="office" isOpen={widgetLibraryOpen} onOpenChange={setWidgetLibraryOpen}>
          <DropdownTrigger aria-label="Add widget" className="!h-11 !w-auto shrink-0 gap-2 px-3 font-body text-[14px] font-semibold leading-5">
            <Plus size={16} aria-hidden="true" />Add Widget
          </DropdownTrigger>
          <DropdownPopover aria-label="Available widgets" variant="compact" className="w-72">
            {availableWidgetKeys.map((key) => (
              <DropdownItem key={key} onSelect={() => { addWidget(key); setWidgetLibraryOpen(false); }}>
                {WIDGET_REGISTRY[key].label}
              </DropdownItem>
            ))}
          </DropdownPopover>
        </Dropdown>
        <Button size="sm" variant="primary" disabled={isSaving} isLoading={isSaving} loadingText="Saving" leftIcon={!isSaving ? <Save size={16} aria-hidden="true" /> : undefined} onClick={save}>
          Save Changes
        </Button>
        <Button size="sm" variant="outline" disabled={isSaving} onClick={cancel}>Cancel</Button>
        <Button size="sm" variant="destructive" disabled={isSaving} leftIcon={<RotateCcw size={16} aria-hidden="true" />} onClick={reset}>
          Reset
        </Button>
      </div>
    )}

    <Modal
      isOpen={isEditing && Boolean(settingsWidget)}
      onClose={() => setSettingsWidgetId(null)}
      title="Widget settings"
      size="lg"
      className="max-h-[90vh]"
    >
      {settingsWidget && (
        <>
          <ModalBody className="space-y-4">
            <p className="font-body text-[14px] leading-5 text-text-grey">{widgetTitle(settingsWidget)}</p>
            <WidgetSettings
              widget={settingsWidget}
              filterOptions={filterOptions}
              onChange={(change) => changeWidget(settingsWidget.instanceId, change)}
              onUpdateSetting={(key, value) => updateWidgetSettings(settingsWidget.instanceId, key, value)}
            />
          </ModalBody>
          <ModalFooter>
            <Button size="sm" variant="primary" onClick={() => setSettingsWidgetId(null)}>Done</Button>
          </ModalFooter>
        </>
      )}
    </Modal>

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

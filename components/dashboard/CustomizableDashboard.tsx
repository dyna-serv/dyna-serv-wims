"use client";


import { Component, useEffect, useMemo, useRef, useState } from "react";
import type { ErrorInfo, ReactNode } from "react";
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
import { FilterDateInput } from "@/components/ui/FilterDateInput";
import { Modal, ModalBody, ModalFooter } from "./DashboardModal";
import { Dropdown, DropdownItem, DropdownPopover, DropdownTrigger } from "@/components/ui/boardui/Dropdown";
const DashboardChartLoading = () => <div aria-hidden="true" className="min-h-48 animate-pulse rounded-xl bg-surface-light-grey" />;
const FlowMovementChart = dynamic(() => import("./FlowMovementChart").then((module) => module.FlowMovementChart), { loading: DashboardChartLoading });
import styles from "./CustomizableDashboard.module.css";
const DeliveryPerformanceChart = dynamic(() => import("./DeliveryPerformanceChart").then((module) => module.DeliveryPerformanceChart), { loading: DashboardChartLoading });
const LocationOccupancyChart = dynamic(() => import("./LocationOccupancyChart").then((module) => module.LocationOccupancyChart), { loading: DashboardChartLoading });
import { KpiGrid } from "./KpiGrid";
import type { WeeklyTrendDatum } from "@/components/analytics/WeeklyTrendChart";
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
  matchDashboardRowHeights,
  type DashboardConfiguration,
  type DashboardWidget,
  type WidgetKey,
  WIDGET_FILTER_FIELDS,
} from "@/lib/dashboard/config";
import type { DashboardFilterOptions } from "@/lib/dashboard/filters";
import { canUseDashboardWidget } from "@/lib/dashboard/authorization";
import { DashboardWorkspaceControls } from "./DashboardWorkspaceControls";
import { ProductivityWidget } from "./ProductivityWidget";
import { DashboardGreeting } from "./DashboardGreeting";
import type { DashboardProductivity } from "@/lib/dashboard/productivity";
import {
  DASHBOARD_TEMPLATE_VERSION,
  DASHBOARD_TEMPLATE_WIDGETS,
  upgradeDashboardWorkspace,
  type DashboardSavedView,
  type DashboardTemplate,
  type DashboardWorkspace,
} from "@/lib/dashboard/workspace";
import {
  resetDashboardConfiguration,
  saveDashboardConfiguration,
  saveDashboardWorkspace,
} from "@/lib/actions/dashboard";

const DashboardGridEditor = dynamic(
  () => import("./DashboardGridEditor").then((module) => module.DashboardGridEditor),
  { ssr: false, loading: () => <div className="min-h-48 animate-pulse rounded-xl bg-surface-light-grey" aria-label="Loading dashboard editor" /> },
);
const ActivityCalendarWidget = dynamic(
  () => import("./ActivityCalendarWidget").then((module) => module.ActivityCalendarWidget),
  { ssr: false, loading: () => <div className="min-h-48 animate-pulse rounded-xl bg-surface-light-grey" role="status">Loading Activity Calendar</div> },
);
const PersonalRemindersWidget = dynamic(
  () => import("./PersonalRemindersWidget").then((module) => module.PersonalRemindersWidget),
  { ssr: false, loading: () => <div className="min-h-48 animate-pulse rounded-xl bg-surface-light-grey" role="status">Loading your reminders</div> },
);
const WeeklyTrendChart = dynamic(
  () => import("@/components/analytics/WeeklyTrendChart").then((module) => module.WeeklyTrendChart),
  { loading: DashboardChartLoading },
);

/** Catch a failed editor chunk import as well as errors inside the grid itself. */
export class DashboardGridLoadBoundary extends Component<{
  children: ReactNode;
  fallback: ReactNode;
}, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Dashboard editor could not load; showing the responsive card editor fallback.", error, info);
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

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
  firstName?: string;
  initialTimestamp?: string;
  configuration: DashboardConfiguration;
  workspace?: DashboardWorkspace;
  allowedWidgetKeys?: WidgetKey[];
  productivityData?: Record<string, DashboardProductivity>;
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
  toolbarActions?: ReactNode;
  filterOptions?: DashboardFilterOptions;
  widgetData?: Record<string, DashboardWidgetData>;
  quickLinks?: { label: string; href: string }[];
  afterFeaturedContent?: ReactNode;
};

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-US").format(value);
}

function sumFlow(flowData: Record<string, MonthlyFlowDatum[]> | undefined, field: "inbound" | "outbound"): number {
  return (flowData?.all ?? []).reduce((sum, row) => sum + Number(row[field] ?? 0), 0);
}

function updateOrder(widgets: DashboardWidget[]): DashboardWidget[] {
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  return widgets.map((widget) => {
    if (x + widget.layout.w > 12) {
      y += rowHeight;
      x = 0;
      rowHeight = 0;
    }
    const next = { ...widget, layout: { ...widget.layout, x, y } };
    x += widget.layout.w;
    rowHeight = Math.max(rowHeight, widget.layout.h);
    return next;
  });
}

function nextAvailableRow(widgets: DashboardWidget[]): number {
  return widgets.reduce((row, widget) => Math.max(row, widget.layout.y + widget.layout.h), 0);
}

function widgetTitle(widget: DashboardWidget): string {
  if (widget.widgetKey === "delivery-performance" && widget.displayTitle === "Delivery Performance & OTIF") return "Receipt Conformance";
  return widget.displayTitle || WIDGET_REGISTRY[widget.widgetKey].label;
}

function isRecommendedDefaultLayout(widgets: DashboardWidget[]): boolean {
  if (widgets.length !== DEFAULT_DASHBOARD_CONFIGURATION.widgets.length) return false;
  return DEFAULT_DASHBOARD_CONFIGURATION.widgets.every((recommended) => {
    const widget = widgets.find((candidate) => candidate.instanceId === recommended.instanceId);
    return widget?.widgetKey === recommended.widgetKey &&
      widget.layout.x === recommended.layout.x && widget.layout.y === recommended.layout.y &&
      widget.layout.w === recommended.layout.w && widget.layout.h === recommended.layout.h;
  });
}

function widgetDataSettings(settings: Record<string, unknown>): string {
  return JSON.stringify(Object.fromEntries(Object.entries(settings).filter(([key]) => key !== "format" && key !== "text")));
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
  const selectClass = "mt-1 block min-h-11 w-full rounded-lg border border-border bg-surface-white px-3 font-body text-[14px] leading-5 text-on-surface focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary";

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
        <label className="font-body text-[14px] leading-5 text-on-surface">Chart style
          <select className={selectClass} aria-label={`${widget.displayTitle || WIDGET_REGISTRY[widget.widgetKey].label} format`} value={currentFormat} onChange={(event) => onUpdateSetting("format", event.target.value)}>
            {formats.map((format) => <option key={format} value={format}>{format[0].toUpperCase() + format.slice(1)}</option>)}
          </select>
        </label>
      )}
      {(widget.widgetKey === "shift-summary" || widget.widgetKey === "period-comparison") && (
        <label className="font-body text-[14px] leading-5 text-on-surface">Period
          <select className={selectClass} value={String(widget.settings.period ?? "today")} onChange={(event) => {
            onChange((current) => ({ ...current, settings: event.target.value === "custom"
              ? { period: "custom", from: new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10), to: new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10) }
              : { period: event.target.value } }));
          }}>
            <option value="today">Today</option>
            <option value="week">This week</option>
            {widget.widgetKey === "shift-summary" && <option value="custom">Custom dates</option>}
          </select>
        </label>
      )}
      {widget.widgetKey === "shift-summary" && widget.settings.period === "custom" && (
        <>
          {(["from", "to"] as const).map((field) => <FilterDateInput key={field} label={field === "from" ? "Start date" : "End date"} className="font-body text-[14px] leading-5 text-on-surface" value={String(widget.settings[field] ?? "")} onChange={(event) => onUpdateSetting(field, event.target.value)} />)}
          <p className="text-[14px] leading-5 text-text-grey sm:col-span-2">Choose up to 90 days in the warehouse timezone.</p>
        </>
      )}
      {fields.map((field) => {
        const currentValue = typeof widget.settings[field] === "string" || typeof widget.settings[field] === "number"
          ? String(widget.settings[field])
          : "";
        const choices = choicesFor(field, currentValue);
        const selectLabel = labelFor(field);
        return (
          <label key={field} className="font-body text-[14px] leading-5 text-on-surface">{selectLabel}
            <select className={selectClass} aria-label={`${widget.displayTitle || WIDGET_REGISTRY[widget.widgetKey].label} ${selectLabel}`} value={currentValue || "default"}
              onChange={(event) => {
              const value = event.target.value === "default" ? "" : event.target.value;
              onUpdateSetting(field, field === "recordLimit" && value ? Number(value) : value);
            }}>
            <option value="default">All / default</option>
            {currentValue && !choices.some((choice) => choice.value === currentValue) && (
              <option value={currentValue}>Saved selection unavailable</option>
            )}
            {choices.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
            </select>
          </label>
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
    return <div className="h-full overflow-x-auto rounded-xl border border-border bg-surface-white shadow-elevation-1"><table className="w-full border-collapse text-left font-body text-[14px] leading-5"><caption className="px-4 py-3 text-left font-body text-[14px] leading-5 font-semibold text-on-surface">{title}</caption><tbody><tr className="border-t border-border"><th scope="row" className="px-4 py-3 font-semibold text-on-surface">Value</th><td className="px-4 py-3 text-right tabular-nums text-on-surface">{value}</td></tr><tr className="border-t border-border"><th scope="row" className="px-4 py-3 font-semibold text-on-surface">Details</th><td className="px-4 py-3 text-right text-text-grey">{detail}</td></tr></tbody></table></div>;
  }
  const content = (
    <div className="h-full min-w-0 rounded-xl border border-border bg-surface-white p-5 shadow-elevation-1">
      <p className="font-body text-[12px] leading-4 font-semibold uppercase tracking-wide text-text-grey">{title}</p>
      <p className="mt-2 font-body text-[24px] leading-7 font-semibold tabular-nums text-brand-navy">{value}</p>
      <p className="mt-2 font-body text-[14px] leading-5 text-text-grey">{detail}</p>
    </div>
  );
  return href ? <Link href={href} className="block focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">{content}</Link> : content;
}

function WidgetContent({
  widget,
  compactFeatured = false,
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
  quickLinks = [],
  productivityData,
}: Pick<Props, "hasReceivingAccess" | "hasPickListAccess" | "hasReportingAccess" | "openWrrs" | "openPickLists" | "kpis" | "flowData" | "occupancyData" | "deliveryPerformance" | "unavailableWidgets" | "recentActivity" | "weeklyTrendData" | "monthlyOutgoingQty" | "widgetData" | "quickLinks" | "productivityData"> & { widget: DashboardWidget; compactFeatured?: boolean }) {
  const instanceData = widgetData?.[widget.instanceId];
  const resolvedFlowData = instanceData?.flowData ?? flowData;
  const resolvedOccupancyData = instanceData?.occupancyData ?? occupancyData;
  const resolvedDeliveryPerformance = instanceData?.deliveryPerformance ?? deliveryPerformance;
  const resolvedRecentActivity = instanceData?.recentActivity ?? recentActivity;
  const activeWorkLabels = Object.values(productivityData ?? {}).flatMap((data) =>
    [data.queue.approvals, data.queue.inspections, data.queue.discrepancies, data.queue.picks]
      .flatMap((source) => source.data?.items.map((item) => item.label) ?? []),
  );
  const nonRepeatedRecentActivity = resolvedRecentActivity.filter((item) =>
    !activeWorkLabels.some((label) => label.length > 0 && item.description.includes(label)),
  );
  const resolvedWeeklyTrendData = instanceData?.weeklyTrendData ?? weeklyTrendData;
  const resolvedMonthlyOutgoingQty = instanceData?.monthlyOutgoingQty ?? monthlyOutgoingQty;
  const format = typeof widget.settings.format === "string"
    ? widget.settings.format
    : WIDGET_REGISTRY[widget.widgetKey].formats[0];
  switch (widget.widgetKey) {
    case "work-queue":
    case "shift-summary":
    case "actionable-alerts":
    case "period-comparison":
    case "inventory-aging":
    case "inspection-queue":
    case "stock-count-progress":
      return <ProductivityWidget widgetKey={widget.widgetKey} title={widgetTitle(widget)} data={productivityData?.[widget.instanceId]} period={String(widget.settings.period ?? "today")} compact={compactFeatured} />;
    case "activity-calendar":
      return hasReportingAccess
        ? <ActivityCalendarWidget title={widgetTitle(widget)} compact={compactFeatured} />
        : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Activity Calendar", false)} />;
    case "personal-reminders":
      return <PersonalRemindersWidget title={widgetTitle(widget)} />;
    case "stock-health":
      return hasReportingAccess && kpis ? format === "table" ? <table className="w-full border-collapse rounded-xl border border-border bg-surface-white text-left font-body text-[14px] leading-5"><caption className="px-4 py-3 text-left font-body text-[14px] leading-5 font-semibold text-on-surface">{widgetTitle(widget)}</caption><tbody>{[["Low stock", kpis.stockHealth.lowStockCount], ["Held lots", kpis.stockHealth.heldLotsCount], ["Inspection pass rate", `${kpis.stockHealth.qcPassRatePct}%`]].map(([label, value]) => <tr key={label} className="border-t border-border"><th scope="row" className="px-4 py-3 font-semibold text-on-surface">{label}</th><td className="px-4 py-3 text-right tabular-nums text-on-surface">{value}</td></tr>)}</tbody></table> : <KpiGrid data={kpis} title={widgetTitle(widget) === "Inventory Health & Operations" ? undefined : widgetTitle(widget)} hasReceivingAccess={hasReceivingAccess} hasPickListAccess={hasPickListAccess} showFloorQueues={false} /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Stock health data", hasReportingAccess)} />;
    case "receiving-volume":
      return hasReceivingAccess && openWrrs !== null ? <MetricWidget title={widgetTitle(widget)} value={formatNumber(openWrrs)} detail="Receiving documents currently in progress" href="/receiving" /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Receiving queue data", hasReceivingAccess)} />;
    case "outgoing-volume":
      return instanceData?.unavailable ? <MetricWidget title={widgetTitle(widget)} value="—" detail={widgetUnavailableDetail("outgoing data", hasPickListAccess, instanceData.unavailableReason)} /> : hasPickListAccess && resolvedMonthlyOutgoingQty !== undefined ? <MetricWidget title={widgetTitle(widget)} value={formatNumber(resolvedMonthlyOutgoingQty)} detail="Outgoing quantity for the selected range" href="/outgoing" /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Outgoing data", hasPickListAccess)} />;
    case "weekly-outgoing-trend":
      return instanceData?.unavailable ? <MetricWidget title={widgetTitle(widget)} value="—" detail={widgetUnavailableDetail("weekly outgoing data", hasPickListAccess, instanceData.unavailableReason)} /> : hasPickListAccess && resolvedWeeklyTrendData ? <div className="flex h-full min-w-0 flex-col rounded-xl border border-border bg-surface-white p-4 shadow-elevation-1"><h2 className="font-body text-[14px] leading-5 font-semibold text-on-surface">{widgetTitle(widget)}</h2><p className="mt-1 font-body text-[14px] leading-5 text-text-grey">Outgoing quantity and CBM for the selected range</p>{resolvedWeeklyTrendData.length ? <WeeklyTrendChart data={resolvedWeeklyTrendData} format={format === "bar" ? "bar" : "line"} /> : <p className="mt-4 rounded-lg bg-surface-light-grey px-3 py-4 font-body text-[14px] leading-5 text-text-grey">No weekly movement data is available for this view.</p>}</div> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Weekly outgoing data", hasPickListAccess)} />;
    case "low-stock":
      return hasReportingAccess && kpis ? <MetricWidget title={widgetTitle(widget)} value={formatNumber(kpis.stockHealth.lowStockCount)} detail="Items at or below their reorder level" href="/inventory" format={format} /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Low-stock data", hasReportingAccess)} />;
    case "location-occupancy":
      return instanceData?.unavailable ? <MetricWidget title={widgetTitle(widget)} value="—" detail={widgetUnavailableDetail("location occupancy data", hasReportingAccess, instanceData.unavailableReason)} /> : hasReportingAccess && resolvedOccupancyData ? <LocationOccupancyChart initialData={resolvedOccupancyData} title={widgetTitle(widget)} format={format === "bar" ? "bar" : "donut"} /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Location occupancy data", hasReportingAccess)} />;
    case "inventory-model-summary":
      return instanceData?.unavailable ? <MetricWidget title={widgetTitle(widget)} value="—" detail={widgetUnavailableDetail("Inventory Model data", hasReportingAccess, instanceData.unavailableReason)} /> : hasReportingAccess && resolvedFlowData ? <MetricWidget title={widgetTitle(widget)} value={formatNumber(sumFlow(resolvedFlowData, "inbound"))} detail="Inbound quantity across the selected Inventory Model filter" href="/reports" /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Inventory Model data", hasReportingAccess)} />;
    case "movement-trend":
      return instanceData?.unavailable ? <MetricWidget title={widgetTitle(widget)} value="—" detail={widgetUnavailableDetail("Movement data", hasReportingAccess, instanceData.unavailableReason)} /> : hasReportingAccess && resolvedFlowData ? <FlowMovementChart initialData={resolvedFlowData} title={widgetTitle(widget)} format={format === "line" || format === "area" ? format : "bar"} comparison={kpis?.movementComparison} /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Movement data", hasReportingAccess)} />;
    case "delivery-performance":
      return instanceData?.unavailable ? <MetricWidget title={widgetTitle(widget)} value="—" detail={widgetUnavailableDetail("delivery performance data", hasReportingAccess, instanceData.unavailableReason)} /> : hasReportingAccess && resolvedDeliveryPerformance ? <DeliveryPerformanceChart initialData={resolvedDeliveryPerformance} unavailable={instanceData ? false : unavailableWidgets?.deliveryPerformance} title={widgetTitle(widget)} /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Delivery performance data", hasReportingAccess)} />;
    case "pick-list-summary":
      return hasPickListAccess && openPickLists !== null ? <MetricWidget title={widgetTitle(widget)} value={formatNumber(openPickLists)} detail="Pick Lists currently active" href="/outgoing" format={format} /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Pick List data", hasPickListAccess)} />;
    case "recent-receiving":
      return (instanceData ? instanceData.unavailable : unavailableWidgets?.recentReceiving) ? <MetricWidget title={widgetTitle(widget)} value="—" detail={widgetUnavailableDetail("recent receiving activity", true, instanceData?.unavailableReason)} /> : hasReceivingAccess ? <ActivityList title={widgetTitle(widget)} items={resolvedRecentActivity.filter((item) => item.description.toLowerCase().includes("receiving"))} empty="No recent receiving records match the current view." format={format} limit={Number(widget.settings.recordLimit ?? 10)} /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Receiving activity", hasReceivingAccess)} />;
    case "recent-outgoing":
      return (instanceData ? instanceData.unavailable : unavailableWidgets?.recentOutgoing) ? <MetricWidget title={widgetTitle(widget)} value="—" detail={widgetUnavailableDetail("recent outgoing activity", true, instanceData?.unavailableReason)} /> : hasPickListAccess ? <ActivityList title={widgetTitle(widget)} items={resolvedRecentActivity.filter((item) => item.description.toLowerCase().includes("pick list"))} empty="No recent outgoing records match the current view." format={format} limit={Number(widget.settings.recordLimit ?? 10)} /> : <MetricWidget title={widgetTitle(widget)} value="—" detail={unavailableDetail("Outgoing activity", hasPickListAccess)} />;
    case "recent-activity":
      return (instanceData ? instanceData.unavailable : unavailableWidgets?.recentActivity) ? <MetricWidget title={widgetTitle(widget)} value="—" detail={widgetUnavailableDetail("Recent activity", true, instanceData?.unavailableReason)} /> : <ActivityList title={widgetTitle(widget)} items={nonRepeatedRecentActivity} empty="No recent warehouse activity was found." format={format} limit={Number(widget.settings.recordLimit ?? 10)} />;
    case "quick-access":
      return <section className="flex h-full flex-col gap-3 rounded-xl border border-border bg-surface-white p-4"><h2 className="font-body text-[14px] leading-5 font-semibold text-on-surface">{widgetTitle(widget)}</h2>{quickLinks.length ? <nav aria-label="Dashboard quick access" className="grid gap-2 sm:grid-cols-2">{quickLinks.map((link) => <Link key={link.href} className="flex min-h-11 items-center rounded-lg border border-border px-3 py-2 font-body text-[14px] leading-5 text-brand-navy hover:bg-surface-light-grey focus-visible:outline-2 focus-visible:outline-brand-navy" href={link.href}>{link.label}</Link>)}</nav> : <p className="text-[14px] leading-5 text-text-grey">No shortcuts are available for your current access.</p>}</section>;
    case "announcement":
      return <section className="space-y-3"><h2 className="font-body text-[14px] leading-5 font-semibold text-on-surface">{widgetTitle(widget)}</h2><p className="whitespace-pre-wrap font-body text-[14px] leading-5 text-on-surface">{typeof widget.settings.text === "string" && widget.settings.text.trim() ? widget.settings.text : "No announcement has been added."}</p></section>;
    default:
      return <MetricWidget title={widgetTitle(widget)} value="—" detail="This widget is unavailable. Remove it or contact an Administrator." />;
  }
}

function ActivityList({ title, items, empty, format = "activity", limit = 10 }: { title: string; items: Props["recentActivity"]; empty: string; format?: string; limit?: number }) {
  if (format === "table") return <div className="overflow-x-auto rounded-xl border border-border bg-surface-white shadow-elevation-1"><table className="w-full border-collapse text-left font-body text-[14px] leading-5"><caption className="px-4 py-3 text-left font-body text-[14px] leading-5 font-semibold text-on-surface">{title}</caption><thead><tr className="border-y border-border bg-surface-light-grey"><th scope="col" className="px-4 py-3">Activity</th><th scope="col" className="px-4 py-3">Time</th></tr></thead><tbody>{items.length ? items.slice(0, limit).map((item) => <tr key={item.id} className="border-b border-border"><td className="px-4 py-3 text-on-surface">{item.description}</td><td className="px-4 py-3 text-text-grey">{item.timestamp ? new Date(item.timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "—"}</td></tr>) : <tr><td colSpan={2} className="px-4 py-3 text-text-grey">{empty}</td></tr>}</tbody></table></div>;
    return <section className={`min-w-0 rounded-xl border border-border bg-surface-white p-4 shadow-elevation-1 ${styles.activityList}`}><div className="flex min-w-0 items-center gap-2"><Activity size={18} className="shrink-0 text-brand-navy" aria-hidden="true" /><h2 className="min-w-0 wrap-break-word font-body text-[14px] leading-5 font-semibold text-on-surface">{title}</h2></div>{items.length ? <ol className="mt-3 divide-y divide-border">{items.slice(0, limit).map((item) => <li key={item.id} className={`${styles.activityRow} py-3 first:pt-0 last:pb-0`}><span className={`${styles.activityDescription} font-body text-[14px] leading-5 text-on-surface`}>{item.description}</span>{item.timestamp && <time className={`${styles.activityTime} font-body text-[12px] leading-4 tabular-nums text-text-grey`} dateTime={item.timestamp}>{new Date(item.timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</time>}</li>)}</ol> : <p className="mt-3 font-body text-[14px] leading-5 text-text-grey">{empty}</p>}</section>;
}

function DeferredWidgetBody({ children, defer }: { children: ReactNode; defer: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!defer) {
      setReady(true);
      return;
    }

    const element = host.current;
    if (!element || typeof IntersectionObserver === "undefined") {
      setReady(true);
      return;
    }

    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setReady(true);
        observer.disconnect();
      }
    }, { rootMargin: "400px 0px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [defer]);

  return (
    <div ref={host} onFocusCapture={() => setReady(true)} aria-busy={defer && !ready}>
      {ready || !defer
        ? children
        : <div aria-hidden="true" className="min-h-48 animate-pulse rounded-xl bg-surface-light-grey" />}
    </div>
  );
}

export function CustomizableDashboard({
  firstName = "",
  initialTimestamp = "2000-01-01T00:00:00.000Z",
  configuration,
  workspace,
  allowedWidgetKeys,
  productivityData,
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
  quickLinks = [],
  afterFeaturedContent,
  editing,
  onEditingChange,
  showEditButton = true,
  toolbarActions,
  filterOptions,
}: Props) {
  const router = useRouter();
  const initialWorkspace = useMemo(() => workspace ?? upgradeDashboardWorkspace(configuration), [workspace, configuration]);
  const [internalEditing, setInternalEditing] = useState(false);
  const [draft, setDraft] = useState(configuration);
  const [workspaceDraft, setWorkspaceDraft] = useState(initialWorkspace);
  const [savedWorkspace, setSavedWorkspace] = useState(initialWorkspace);
  const [pendingLayout, setPendingLayout] = useState<string | null>(null);
  const [pendingCreation, setPendingCreation] = useState<{ name: string; template: DashboardTemplate } | null>(null);
  const [pendingRevision, setPendingRevision] = useState<string | null>(null);
  const [revision, setRevision] = useState(updatedAt);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gridReady, setGridReady] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [settingsWidgetId, setSettingsWidgetId] = useState<string | null>(null);
  const [widgetLibraryOpen, setWidgetLibraryOpen] = useState(false);
  const mergedWorkspace = useMemo(() => ({
    ...workspaceDraft,
    layouts: workspaceDraft.layouts.map((layout) => {
      if (layout.id !== workspaceDraft.activeLayoutId) return layout;
      const ids = new Set(draft.widgets.map((widget) => widget.instanceId));
      return { ...layout, configuration: draft, pinnedWidgetIds: layout.pinnedWidgetIds.filter((id) => ids.has(id)) };
    }),
  }), [workspaceDraft, draft]);
  const dirty = useMemo(() => JSON.stringify(mergedWorkspace) !== JSON.stringify(savedWorkspace), [mergedWorkspace, savedWorkspace]);
  const isEditing = editing ?? internalEditing;
  const setEditing = (next: boolean) => {
    if (onEditingChange) onEditingChange(next);
    else setInternalEditing(next);
  };

  const availableWidgetKeys = useMemo(() => {
    if (allowedWidgetKeys) return allowedWidgetKeys;
    const grants = new Set([
      ...(hasReportingAccess ? ["reporting.read"] : []),
      ...(hasReceivingAccess ? ["receiving.view"] : []),
      ...(hasPickListAccess ? ["pick_list.read"] : []),
    ]);
    return (Object.keys(WIDGET_REGISTRY) as WidgetKey[]).filter((key) =>
      canUseDashboardWidget(key, grants),
    );
  }, [allowedWidgetKeys, hasPickListAccess, hasReceivingAccess, hasReportingAccess]);

  useEffect(() => {
    setWorkspaceDraft(initialWorkspace);
    setSavedWorkspace(initialWorkspace);
    setDraft(initialWorkspace.layouts.find((layout) => layout.id === initialWorkspace.activeLayoutId)!.configuration);
    setRevision(updatedAt);
    setPendingRevision((current) => current === updatedAt ? null : current);
  }, [initialWorkspace, updatedAt]);

  useEffect(() => {
    if (!isEditing) setGridReady(false);
  }, [isEditing]);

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
      const widgets = [...current.widgets].sort((a, b) => a.layout.y - b.layout.y || a.layout.x - b.layout.x);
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
    const matched = matchDashboardRowHeights(nextWidgets, widget.instanceId);
    if (!matched.ok) {
      setError("That height would overlap another widget. Try a shorter size or move the widget first.");
      return;
    }
    setDraft((current) => ({ ...current, widgets: matched.widgets }));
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
      if (workspace) {
        await persistWorkspace(mergedWorkspace);
        return;
      }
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

  const persistWorkspace = async (next: DashboardWorkspace): Promise<boolean> => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setError("Dashboard changes cannot be saved while you are offline. Reconnect and try again.");
      return false;
    }
    setError(null);
    setIsSaving(true);
    try {
      const result = await saveDashboardWorkspace(next, revision);
      if (!result.ok) {
        setError(result.error === "conflict" ? "This dashboard changed in another session. Refresh to review the current layout before saving." : "Dashboard changes could not be saved. Review your access and try again.");
        return false;
      }
      setWorkspaceDraft(result.workspace);
      setSavedWorkspace(result.workspace);
      setDraft(result.workspace.layouts.find((layout) => layout.id === result.workspace.activeLayoutId)!.configuration);
      setRevision(result.updatedAt);
      setPendingRevision(result.updatedAt);
      setMessage("Dashboard changes saved. The updated layout is now shown.");
      setEditing(false);
      router.refresh();
      return true;
    } catch {
      setError("Dashboard changes could not be saved. Check your connection and try again.");
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const switchLayout = (id: string) => {
    if (id === workspaceDraft.activeLayoutId) return;
    if (dirty) { setPendingLayout(id); return; }
    void persistWorkspace({ ...mergedWorkspace, activeLayoutId: id });
  };

  const buildLayout = (base: DashboardWorkspace, name: string, template: DashboardTemplate): DashboardWorkspace => {
    const keys = DASHBOARD_TEMPLATE_WIDGETS[template].filter((key) => availableWidgetKeys.includes(key));
    if (!keys.length) keys.push("quick-access");
    const rowHeight = Math.max(6, ...keys.map((key) => WIDGET_REGISTRY[key].minSize.h));
    const widgets = keys.map((key, index) => {
      const definition = WIDGET_REGISTRY[key];
      const lastUnpaired = keys.length % 2 === 1 && index === keys.length - 1;
      const layout = { x: lastUnpaired ? 0 : (index % 2) * 6, y: Math.floor(index / 2) * rowHeight, w: lastUnpaired ? 12 : 6, h: rowHeight };
      return { instanceId: crypto.randomUUID(), widgetKey: key, displayTitle: definition.label, layout, settings: {} };
    });
    const id = crypto.randomUUID();
    const active = base.layouts.find((layout) => layout.id === base.activeLayoutId)!;
    return {
      ...base, activeLayoutId: id,
      layouts: [...base.layouts, { id, name, templateVersion: DASHBOARD_TEMPLATE_VERSION, configuration: { ...active.configuration, title: name, widgets }, pinnedWidgetIds: [] }],
    };
  };

  const createLayout = (name: string, template: DashboardTemplate) => {
    if (dirty) { setPendingCreation({ name, template }); return; }
    const next = buildLayout(mergedWorkspace, name, template);
    setWorkspaceDraft(next);
    setDraft(next.layouts[next.layouts.length - 1].configuration);
    setEditing(true);
    setError(null);
  };

  const applyView = (view: DashboardSavedView) => {
    const filters = view.filters;
    if ((filters.locationId && (!filterOptions?.canChooseLocation || !filterOptions.locations.some((item) => item.id === filters.locationId))) ||
        (filters.organizationId && (!filterOptions?.canChooseOrganization || !filterOptions.organizations.some((item) => item.id === filters.organizationId)))) {
      setError("This view includes a filter outside your current access. Update the view before applying it.");
      return;
    }
    setDraft((current) => ({ ...current, widgets: current.widgets.map((widget) => {
      const supported = WIDGET_FILTER_FIELDS[widget.widgetKey] ?? [];
      const settings = { ...widget.settings };
      for (const key of ["dateRange", "locationId", "organizationId", "inventoryModel"] as const) {
        if (supported.includes(key) && filters[key] !== undefined) settings[key] = filters[key];
      }
      return { ...widget, settings };
    }) }));
    setEditing(true);
    setMessage("View applied to compatible widgets. Save changes to refresh their data.");
  };

  const reset = async () => {
    if (isSaving) return;
    if (!window.confirm("Reset this dashboard to its default layout? Your saved presentation settings will be replaced.")) return;
    if (workspace) {
      const widgets = DEFAULT_DASHBOARD_CONFIGURATION.widgets.filter((widget) => availableWidgetKeys.includes(widget.widgetKey));
      const resetConfig = {
        ...DEFAULT_DASHBOARD_CONFIGURATION,
        widgets: widgets.length ? widgets : [{
          instanceId: "quick-access-fallback", widgetKey: "quick-access" as const, displayTitle: "Quick Access",
          layout: { x: 0, y: 0, w: 6, h: 4 }, settings: {},
        }],
      };
      await persistWorkspace({ ...mergedWorkspace, layouts: mergedWorkspace.layouts.map((layout) =>
        layout.id === mergedWorkspace.activeLayoutId ? { ...layout, configuration: resetConfig, pinnedWidgetIds: [] } : layout) });
      return;
    }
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
    setWorkspaceDraft(savedWorkspace);
    setDraft(savedWorkspace.layouts.find((layout) => layout.id === savedWorkspace.activeLayoutId)!.configuration);
    setEditing(false);
    setError(null);
  };

  const handleGridLayoutChange = (layout: GridLayout) => {
    let nextWidgets = draft.widgets.map((widget) => {
      const item = layout.find((candidate) => candidate.i === widget.instanceId);
      return item
        ? { ...widget, layout: { x: item.x, y: item.y, w: item.w, h: item.h } }
        : widget;
    });
    const resized = nextWidgets.filter((widget) => draft.widgets.find((previous) => previous.instanceId === widget.instanceId)?.layout.h !== widget.layout.h);
    if (resized.length === 1) {
      const matched = matchDashboardRowHeights(nextWidgets, resized[0].instanceId);
      if (!matched.ok) {
        setError("Those card heights would overlap another row. Move the cards or choose a shorter height.");
        return;
      }
      nextWidgets = matched.widgets;
    }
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

  const pinnedIds = mergedWorkspace.layouts.find((layout) => layout.id === mergedWorkspace.activeLayoutId)?.pinnedWidgetIds ?? [];
  const togglePin = (id: string) => {
    setWorkspaceDraft({ ...mergedWorkspace, layouts: mergedWorkspace.layouts.map((layout) =>
      layout.id === mergedWorkspace.activeLayoutId
        ? { ...layout, pinnedWidgetIds: layout.pinnedWidgetIds.includes(id) ? layout.pinnedWidgetIds.filter((pin) => pin !== id) : [...layout.pinnedWidgetIds, id] }
        : layout) });
  };
  const visibleWidgets = !isEditing && draft.widgets.some((widget) => widget.widgetKey === "work-queue")
    ? draft.widgets.filter((widget) => widget.widgetKey !== "actionable-alerts")
    : draft.widgets;
  const orderedWidgets = [...visibleWidgets].sort((a, b) => a.layout.y - b.layout.y || a.layout.x - b.layout.x);
  const isRecommendedDefault = !isEditing && pinnedIds.length === 0 && isRecommendedDefaultLayout(draft.widgets);
  const mobilePriority: Partial<Record<WidgetKey, number>> = {
    "work-queue": 0,
    "activity-calendar": 1,
    "stock-health": 2,
    "location-occupancy": 3,
    "recent-activity": 4,
  };
  const displayWidgets = isEditing ? [...draft.widgets].sort((a, b) => a.layout.y - b.layout.y || a.layout.x - b.layout.x) : [
    ...pinnedIds.flatMap((id) => orderedWidgets.filter((widget) => widget.instanceId === id)),
    ...orderedWidgets.filter((widget) => !pinnedIds.includes(widget.instanceId)).sort((a, b) =>
      isRecommendedDefault
        ? (mobilePriority[a.widgetKey] ?? 4) - (mobilePriority[b.widgetKey] ?? 4) || a.layout.y - b.layout.y || a.layout.x - b.layout.x
        : a.layout.y - b.layout.y || a.layout.x - b.layout.x,
    ),
  ];
  const widgetCards = displayWidgets
    .map((widget) => (
      <div
        key={widget.instanceId}
        id={`dashboard-widget-${widget.instanceId}`}
        data-widget-key={widget.widgetKey}
        className={`${styles.widget} min-w-0`}
      >
        <div className={`relative flex min-w-0 flex-col rounded-xl ${isEditing ? "h-full" : ""}`}>
          {isEditing && (
            <div className={styles.widgetEditorBar}>
              <button type="button" className={`dashboard-widget-drag-handle ${styles.widgetDragHandle}`} aria-label={`Drag ${widgetTitle(widget)} to reposition`}>
                <GripVertical size={18} aria-hidden="true" />
              </button>
              <span className={styles.widgetEditorTitle}>{widgetTitle(widget)}</span>
              <Button size="sm" variant="outline" className={styles.widgetEditorControl} onClick={() => setSettingsWidgetId(widget.instanceId)} aria-label={`Settings for ${widgetTitle(widget)}`}>
                <Settings2 size={16} aria-hidden="true" />
              </Button>
              <Dropdown surface="office">
                <DropdownTrigger aria-label={`More options for ${widgetTitle(widget)}`} className={`!h-11 !w-11 !min-w-11 shrink-0 justify-center px-0 ${styles.widgetEditorControl}`}>
                  <Ellipsis size={18} aria-hidden="true" />
                </DropdownTrigger>
                <DropdownPopover aria-label={`${widgetTitle(widget)} options`} variant="compact" className="w-64">
                  <DropdownItem onSelect={() => togglePin(widget.instanceId)}>
                    {pinnedIds.includes(widget.instanceId) ? "Unpin widget" : "Pin widget"}
                  </DropdownItem>
                  <DropdownItem onSelect={() => { const first = orderedWidgets[0]; if (first) reorder(widget.instanceId, first.instanceId); }}>
                    <ArrowUp size={16} aria-hidden="true" />Move to top
                  </DropdownItem>
                  <DropdownItem onSelect={() => { const index = orderedWidgets.findIndex((item) => item.instanceId === widget.instanceId); if (index > 0) reorder(widget.instanceId, orderedWidgets[index - 1].instanceId); }}>
                    <ArrowUp size={16} aria-hidden="true" />Move up
                  </DropdownItem>
                  <DropdownItem onSelect={() => { const index = orderedWidgets.findIndex((item) => item.instanceId === widget.instanceId); if (index >= 0 && index < orderedWidgets.length - 1) reorder(widget.instanceId, orderedWidgets[index + 1].instanceId); }}>
                    <ArrowDown size={16} aria-hidden="true" />Move down
                  </DropdownItem>
                  <DropdownItem onSelect={() => resize(widget, -1)}><span aria-hidden="true">−</span>Make narrower</DropdownItem>
                  <DropdownItem onSelect={() => resize(widget, 1)}><span aria-hidden="true">＋</span>Make wider</DropdownItem>
                  <DropdownItem onSelect={() => resizeHeight(widget, -1)}><ArrowUp size={16} aria-hidden="true" />Make shorter</DropdownItem>
                  <DropdownItem onSelect={() => resizeHeight(widget, 1)}><ArrowDown size={16} aria-hidden="true" />Make taller</DropdownItem>
                  <DropdownItem onSelect={() => {
                    const matched = matchDashboardRowHeights(draft.widgets, widget.instanceId);
                    if (!matched.ok) { setError("Those card heights would overlap another row. Move the cards or choose a shorter height."); return; }
                    setDraft((current) => ({ ...current, widgets: matched.widgets }));
                    setError(null);
                  }}>Match row heights</DropdownItem>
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
          <div className={`${styles.widgetBody} ${isEditing ? `${styles.widgetBodyEditing} ${styles.widgetContentEditing}` : ""}`} tabIndex={0} role="region" aria-label={`${widgetTitle(widget)} content`}>
            {pendingRevision ? <p role="status" className="rounded-xl border border-border bg-surface-white p-4 text-[14px] leading-5 text-text-grey">Layout saved. Refresh the dashboard if data does not appear.</p>
              : isEditing && !configuration.widgets.some((saved) => saved.instanceId === widget.instanceId && widgetDataSettings(saved.settings) === widgetDataSettings(widget.settings))
                ? <p className="rounded-xl border border-border bg-surface-white p-4 text-[14px] leading-5 text-text-grey">Save changes to load this widget.</p>
                : <DeferredWidgetBody defer={!isEditing && ["weekly-outgoing-trend", "location-occupancy", "movement-trend", "delivery-performance"].includes(widget.widgetKey)}><WidgetContent widget={widget} compactFeatured={!isEditing && (widget.widgetKey === "activity-calendar" || widget.widgetKey === "actionable-alerts")} hasReceivingAccess={hasReceivingAccess} hasPickListAccess={hasPickListAccess} hasReportingAccess={hasReportingAccess} openWrrs={openWrrs} openPickLists={openPickLists} kpis={kpis} flowData={flowData} occupancyData={occupancyData} deliveryPerformance={deliveryPerformance} unavailableWidgets={unavailableWidgets} recentActivity={recentActivity} weeklyTrendData={weeklyTrendData} monthlyOutgoingQty={monthlyOutgoingQty} widgetData={widgetData} quickLinks={quickLinks} productivityData={productivityData} /></DeferredWidgetBody>}
          </div>
        </div>
      </div>
    ));

  const workspaceControls = workspace && canCustomize && isEditing ? <DashboardWorkspaceControls
    workspace={mergedWorkspace}
    editing={isEditing}
    filterOptions={filterOptions}
    onSwitch={switchLayout}
    onCreate={createLayout}
    onChange={(next) => {
      setWorkspaceDraft(next);
      setDraft(next.layouts.find((layout) => layout.id === next.activeLayoutId)!.configuration);
      setEditing(true);
    }}
    onApply={applyView}
  /> : null;

  const hasCompactToolbar = Boolean(toolbarActions || workspaceControls);
  const workWidgetId = displayWidgets.find((widget) => widget.widgetKey === "work-queue")?.instanceId;
  const calendarWidgetId = displayWidgets.find((widget) => widget.widgetKey === "activity-calendar")?.instanceId;
  const widgetCardById = new Map(widgetCards.map((card) => [
    (card as React.ReactElement<{ id?: string }>).props.id?.replace("dashboard-widget-", "") ?? "",
    card,
  ]));
  const canShowFeaturedLayout = isRecommendedDefault && !isEditing && workWidgetId && calendarWidgetId;
  const featuredIds = new Set([workWidgetId, calendarWidgetId]);
  const remainingWidgetCards = canShowFeaturedLayout
    ? widgetCards.filter((card) => {
      const instanceId = (card as React.ReactElement<{ id?: string }>).props.id?.replace("dashboard-widget-", "") ?? "";
      if (featuredIds.has(instanceId)) return false;
      const widget = displayWidgets.find((item) => item.instanceId === instanceId);
      return !widget || !["movement-trend", "location-occupancy", "stock-health"].includes(widget.widgetKey);
    })
    : widgetCards;

  const settingsWidget = draft.widgets.find((widget) => widget.instanceId === settingsWidgetId) ?? null;

  return <div className={`${styles.dashboard} font-body text-[14px] leading-5`}>
    {!isEditing && <DashboardGreeting firstName={firstName} initialTimestamp={initialTimestamp} />}
    {hasCompactToolbar ? <section aria-label="Dashboard controls" className={isEditing ? "flex min-w-0 flex-col gap-3" : styles.dashboardToolbar}>
      {toolbarActions && <div className={styles.toolbarPrimary}>{toolbarActions}</div>}
      {workspaceControls}
    </section> : workspaceControls}
    {!isEditing && pinnedIds.length > 0 && <nav aria-label="Pinned widgets" className="flex flex-wrap gap-2">
      {pinnedIds.flatMap((id) => orderedWidgets.filter((widget) => widget.instanceId === id)).map((widget) =>
        <a key={widget.instanceId} href={`#dashboard-widget-${widget.instanceId}`} className="flex min-h-11 items-center rounded-lg border border-border bg-surface-white px-3 text-[14px] font-semibold text-brand-navy">{widgetTitle(widget)}</a>)}
    </nav>}
    <Modal isOpen={pendingLayout !== null || pendingCreation !== null} onClose={() => { setPendingLayout(null); setPendingCreation(null); }} title="Switch dashboard layout" size="md">
      <ModalBody><p className="font-body text-[14px] leading-5 text-on-surface">This layout has unsaved changes. Save or discard them before switching.</p></ModalBody>
      <ModalFooter>
        <Button size="sm" variant="outline" onClick={() => { setPendingLayout(null); setPendingCreation(null); }}>Cancel</Button>
        <Button size="sm" variant="outline" disabled={isSaving || (!pendingCreation && !savedWorkspace.layouts.some((layout) => layout.id === pendingLayout))} onClick={async () => {
          const next = pendingCreation ? buildLayout(savedWorkspace, pendingCreation.name, pendingCreation.template)
            : pendingLayout ? { ...savedWorkspace, activeLayoutId: pendingLayout } : null;
          if (next && await persistWorkspace(next)) { setPendingLayout(null); setPendingCreation(null); }
        }}>Discard and switch</Button>
        <Button size="sm" variant="primary" disabled={isSaving} onClick={async () => {
          const next = pendingCreation ? buildLayout(mergedWorkspace, pendingCreation.name, pendingCreation.template)
            : pendingLayout ? { ...mergedWorkspace, activeLayoutId: pendingLayout } : null;
          if (next && await persistWorkspace(next)) { setPendingLayout(null); setPendingCreation(null); }
        }}>Save and switch</Button>
      </ModalFooter>
    </Modal>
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
        <DashboardGridLoadBoundary
          fallback={gridReady ? <div className={styles.editorFallback}>{widgetCards}</div> : null}
        >
          <DashboardGridEditor
            widgets={draft.widgets}
            onLayoutChange={handleGridLayoutChange}
            onReady={() => setGridReady(true)}
          >
            {gridReady ? widgetCards : null}
          </DashboardGridEditor>
        </DashboardGridLoadBoundary>
      </>
    ) : (
      <>
        {canShowFeaturedLayout ? <section className={styles.featuredLayout} aria-label="Featured dashboard widgets">
          <div className={styles.featuredWork}>{widgetCardById.get(workWidgetId!)}</div>
          <div className={styles.featuredCalendar}>{widgetCardById.get(calendarWidgetId!)}</div>
        </section> : null}
        {canShowFeaturedLayout && afterFeaturedContent}
        <div className={styles.widgetMasonry}>{remainingWidgetCards}</div>
      </>
    )}
  </div>;
}

"use client";

import React, { useState } from "react";
import dynamic from "next/dynamic";
import { DashboardHeader, type DateHorizon } from "./DashboardHeader";
import { KpiGrid } from "./KpiGrid";
const DashboardChartLoading = () => <div aria-hidden="true" className="min-h-48 animate-pulse rounded-xl bg-surface-light-grey" />;
const FlowMovementChart = dynamic(() => import("./FlowMovementChart").then((module) => module.FlowMovementChart), { loading: DashboardChartLoading });
const DeliveryPerformanceChart = dynamic(() => import("./DeliveryPerformanceChart").then((module) => module.DeliveryPerformanceChart), { loading: DashboardChartLoading });
const LocationOccupancyChart = dynamic(() => import("./LocationOccupancyChart").then((module) => module.LocationOccupancyChart), { loading: DashboardChartLoading });
const OverviewDashboardInsights = dynamic(() => import("./OverviewDashboardInsights").then((module) => module.OverviewDashboardInsights), { loading: DashboardChartLoading });
import { useRouter } from "next/navigation";
import type {
  DashboardKpiData,
  DashboardOverviewCounts,
  DailyMovementDatum,
  MonthlyFlowDatum,
  DeliveryPerformanceDatum,
  DeliveryPerformanceMiniMetrics,
  LocationOccupancyDatum,
} from "./types";
import type { WeeklyTrendDatum } from "@/components/analytics/WeeklyTrendChart";
import { WorkflowState } from "@/components/ui/WorkflowState";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";
import type { DashboardConfiguration } from "@/lib/dashboard/config";
import { CustomizableDashboard, type DashboardWidgetData } from "./CustomizableDashboard";
import type { DashboardFilterOptions } from "@/lib/dashboard/filters";
import type { DashboardQuickLink } from "@/lib/dashboard/quick-links";
import type { DashboardWorkspace } from "@/lib/dashboard/workspace";
import type { WidgetKey } from "@/lib/dashboard/config";
import type { DashboardProductivity } from "@/lib/dashboard/productivity";
import { toast, Toaster } from "@/components/ui/boardui/Toast";

export interface OperationsDashboardProps {
  firstName?: string;
  initialTimestamp?: string;
  kpis?: DashboardKpiData;
  flowData?: Record<string, MonthlyFlowDatum[]>;
  dailyMovementData?: DailyMovementDatum[];
  todayDateKey?: string;
  overviewCounts?: DashboardOverviewCounts;
  overviewOccupancyData?: LocationOccupancyDatum[];
  occupancyData?: LocationOccupancyDatum[];
  deliveryPerformance?: {
    chartData: DeliveryPerformanceDatum[];
    miniMetrics: DeliveryPerformanceMiniMetrics;
  };
  unavailableWidgets?: { deliveryPerformance?: boolean; recentActivity?: boolean; recentReceiving?: boolean; recentOutgoing?: boolean };
  recentActivity?: Array<{ id: string; description: string; timestamp?: string }>;
  weeklyTrendData?: WeeklyTrendDatum[];
  monthlyOutgoingQty?: number;
  hasReceivingAccess?: boolean;
  hasPickListAccess?: boolean;
  hasReportingAccess?: boolean;
  openWrrs?: number | null;
  openPickLists?: number | null;
  dashboardConfiguration?: DashboardConfiguration;
  dashboardWorkspace?: DashboardWorkspace;
  allowedWidgetKeys?: WidgetKey[];
  productivityData?: Record<string, DashboardProductivity>;
  dashboardConfigurationUpdatedAt?: string | null;
  canCustomizeDashboard?: boolean;
  dataUnavailable?: boolean;
  filterOptions?: DashboardFilterOptions;
  widgetData?: Record<string, DashboardWidgetData>;
  quickLinks?: DashboardQuickLink[];
}

export function OperationsDashboard({
  firstName = "",
  initialTimestamp = "2000-01-01T00:00:00.000Z",
  kpis,
  flowData,
  dailyMovementData,
  todayDateKey,
  overviewCounts,
  overviewOccupancyData,
  occupancyData,
  deliveryPerformance,
  unavailableWidgets,
  recentActivity = [],
  weeklyTrendData,
  monthlyOutgoingQty,
  hasReceivingAccess = false,
  hasPickListAccess = false,
  hasReportingAccess = false,
  openWrrs = null,
  openPickLists = null,
  dashboardConfiguration,
  dashboardWorkspace,
  allowedWidgetKeys,
  productivityData,
  dashboardConfigurationUpdatedAt,
  canCustomizeDashboard = false,
  dataUnavailable = false,
  filterOptions,
  widgetData,
  quickLinks,
}: OperationsDashboardProps) {
  const router = useRouter();
  const { formatTime } = useFormatSettings();
  const [dateHorizon, setDateHorizon] = useState<DateHorizon>("30D MTD");
  const [activeStockFilter, setActiveStockFilter] = useState<"all" | "low_stock" | "held">("all");
  const [editingDashboard, setEditingDashboard] = useState(false);

  const handleRefresh = async () => {
    router.refresh();
  };

  // Dynamically filter chart data based on date horizon
  const filteredDeliveryPerformance = React.useMemo(() => {
    if (!deliveryPerformance) return undefined;
    const raw = deliveryPerformance.chartData || [];
    let sliced = raw;
    if (dateHorizon === "Today") sliced = raw.slice(-2);
    else if (dateHorizon === "7D") sliced = raw.slice(-3);
    else if (dateHorizon === "30D MTD") sliced = raw.slice(-6);
    else if (dateHorizon === "90D QTD") sliced = raw.slice(-9);

    return {
      chartData: sliced,
      miniMetrics: deliveryPerformance.miniMetrics,
    };
  }, [deliveryPerformance, dateHorizon]);

  const handleGenerateReport = async () => {
    try {
      // BoardUI slice 9: this screen used to carry its own copy of the inline
      // banner markup, which had already drifted from the one in
      // WarehouseReportsHub. Both now raise the shared toast.
      toast.dismiss();
      const res = await fetch("/api/dashboard/inventory-pdf");
      if (!res.ok) {
        throw new Error(`Failed to generate PDF (${res.statusText})`);
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `wms-operations-inventory-report-${new Date().toISOString().slice(0, 10)}.pdf`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
      toast.info("Inventory report download started. It will finish in your browser.");
    } catch (err) {
      console.error(err);
      toast.error("The inventory report could not be generated. Try generating it again.");
    }
  };

  if (dashboardConfiguration) {
    return (
      <div className="mx-auto max-w-container space-y-3 bg-background px-4 pt-4 pb-32 sm:px-6 lg:px-8 lg:pb-8">
        <Toaster />
        <CustomizableDashboard
          firstName={firstName}
          initialTimestamp={initialTimestamp}
          configuration={dashboardConfiguration}
          workspace={dashboardWorkspace}
          allowedWidgetKeys={allowedWidgetKeys}
          productivityData={productivityData}
          updatedAt={dashboardConfigurationUpdatedAt ?? null}
          canCustomize={canCustomizeDashboard}
          filterOptions={filterOptions}
          widgetData={widgetData}
          quickLinks={quickLinks}
          hasReceivingAccess={hasReceivingAccess}
          hasPickListAccess={hasPickListAccess}
          hasReportingAccess={hasReportingAccess}
          openWrrs={openWrrs}
          openPickLists={openPickLists}
          kpis={kpis}
          flowData={flowData}
          occupancyData={occupancyData}
          deliveryPerformance={filteredDeliveryPerformance}
          unavailableWidgets={unavailableWidgets}
          recentActivity={recentActivity}
          weeklyTrendData={weeklyTrendData}
          monthlyOutgoingQty={monthlyOutgoingQty}
          editing={editingDashboard}
          onEditingChange={setEditingDashboard}
          showEditButton={false}
          toolbarActions={<DashboardHeader
            compact
            dateHorizon={dateHorizon}
            onDateHorizonChange={setDateHorizon}
            onRefresh={handleRefresh}
            onGenerateReport={handleGenerateReport}
            canCustomize={canCustomizeDashboard && !editingDashboard}
            onEdit={() => setEditingDashboard(true)}
            dataUnavailable={dataUnavailable}
          />}
          afterFeaturedContent={<OverviewDashboardInsights
            dateHorizon={dateHorizon}
            todayDateKey={todayDateKey ?? "2000-01-01"}
            hasReportingAccess={hasReportingAccess}
            hasReceivingAccess={hasReceivingAccess}
            hasPickListAccess={hasPickListAccess}
            kpis={kpis}
            counts={overviewCounts}
            movementData={dailyMovementData}
            occupancyData={overviewOccupancyData}
          />}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-container bg-background px-4 py-6 pb-32 sm:px-6 lg:px-8 lg:pb-8 space-y-6">
      {/* ── 1. Header & Global Toolbar ────────────────────────────────────── */}
      <DashboardHeader
        dateHorizon={dateHorizon}
        onDateHorizonChange={setDateHorizon}
        onRefresh={handleRefresh}
        onGenerateReport={handleGenerateReport}
        dataUnavailable={dataUnavailable}
      />

      <Toaster />

      {/* ── 2. Top Metric & KPI Cards (Bento Row) ─────────────────────────── */}
      {kpis ? (
        <KpiGrid
          data={kpis}
          hasReceivingAccess={hasReceivingAccess}
          hasPickListAccess={hasPickListAccess}
          onFilterStockHealth={setActiveStockFilter}
          activeStockFilter={activeStockFilter}
        />
      ) : (
        <WorkflowState
          kind="unavailable"
          title="Live KPI data is unavailable"
          description="The dashboard could not load current totals. No placeholder values are being shown. Refresh and retry, or continue with the available operational views."
          actionLabel="Refresh dashboard"
          onAction={() => router.refresh()}
          testId="dashboard-kpis-unavailable"
        />
      )}

      {/* Keep chart order and controls consistent at every viewport. */}
      <div className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-2 xl:gap-6">
        <div className="min-w-0 xl:col-span-2"><FlowMovementChart initialData={flowData} comparison={kpis?.movementComparison} /></div>
        <div className="min-w-0"><LocationOccupancyChart initialData={occupancyData} /></div>
        <div className="min-w-0"><DeliveryPerformanceChart initialData={filteredDeliveryPerformance} /></div>
      </div>

      <section aria-labelledby="recent-activity-heading" className="rounded-2xl border border-border bg-surface p-4 shadow-card sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 id="recent-activity-heading" className="font-heading text-[14px] leading-5 font-bold text-brand-navy">Recent activity</h2>
          <span className="font-label text-label-xs font-bold uppercase tracking-wide text-text-grey">Live feed</span>
        </div>
        {recentActivity.length > 0 ? (
          <ol className="mt-3 divide-y divide-border">
            {recentActivity.map((activity) => (
              <li key={activity.id} className="flex min-w-0 items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <span className="min-w-0 font-body text-body-sm text-on-surface">{activity.description}</span>
                {activity.timestamp && <time dateTime={activity.timestamp} className="shrink-0 font-mono text-label-xs text-text-grey">{formatTime(activity.timestamp)}</time>}
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-3 font-body text-body-sm text-text-grey">No recent warehouse activity.</p>
        )}
      </section>

    </div>
  );
}

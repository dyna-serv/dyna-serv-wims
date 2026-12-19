"use client";

import React, { useState } from "react";
import { DashboardHeader, type DateHorizon } from "./DashboardHeader";
import { KpiGrid } from "./KpiGrid";
import { FlowMovementChart } from "./FlowMovementChart";
import { DeliveryPerformanceChart } from "./DeliveryPerformanceChart";
import { LocationOccupancyChart } from "./LocationOccupancyChart";
import { DashboardOmniSearch } from "./DashboardOmniSearch";
import { useRouter } from "next/navigation";
import type {
  DashboardKpiData,
  MonthlyFlowDatum,
  DeliveryPerformanceDatum,
  DeliveryPerformanceMiniMetrics,
  LocationOccupancyDatum,
} from "./types";
import type { WeeklyTrendDatum } from "@/components/analytics/WeeklyTrendChart";
import {
  PieChart,
  Activity,
} from "@/components/ui/icons";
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
  kpis?: DashboardKpiData;
  flowData?: Record<string, MonthlyFlowDatum[]>;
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
  kpis,
  flowData,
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
  const [mobilePerfTab, setMobilePerfTab] = useState<"otif" | "occupancy">("otif");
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
      toast.success("Inventory report generated. Check your downloads.");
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
            showDateHorizon={false}
            dateHorizon={dateHorizon}
            onDateHorizonChange={setDateHorizon}
            onRefresh={handleRefresh}
            onGenerateReport={handleGenerateReport}
            canCustomize={canCustomizeDashboard && !editingDashboard}
            onEdit={() => setEditingDashboard(true)}
            dataUnavailable={dataUnavailable}
          />}
          dashboardSearch={<DashboardOmniSearch />}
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

      <DashboardOmniSearch />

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

      {/* ── 3. Charts & Analytics Section ─────────────────────────────────── */}
      {/* 🖥️ DESKTOP BENTO GRID (>= 1024px) */}
      <div className="hidden min-w-0 grid-cols-1 gap-6 2xl:grid 2xl:grid-cols-3">
        {/* Monthly Flow Movement (2 Cols on Desktop) */}
        <div className="min-w-0 2xl:col-span-2">
          <FlowMovementChart initialData={flowData} />
        </div>

        {/* Warehouse Location Occupancy (1 Col on Desktop) */}
        <div className="min-w-0 h-full 2xl:col-span-1">
          <LocationOccupancyChart initialData={occupancyData} />
        </div>

        {/* Total Delivery Performance Multi-Line Chart (Full Width) */}
        <div className="min-w-0 2xl:col-span-3">
          <DeliveryPerformanceChart initialData={filteredDeliveryPerformance} />
        </div>
      </div>

      {/* 📱 MOBILE COMBINED PERFORMANCE CARDS (< 1024px) */}
      <div className="block space-y-4 2xl:hidden">
        {/* Throughput Flow Movement */}
        <FlowMovementChart initialData={flowData} />

        {/* Segmented Toggle Card: [ Delivery OTIF ] | [ Capacity Donut ] */}
        <div className="rounded-2xl border border-black/5 dark:border-white/10 bg-white/80 dark:bg-zinc-900/80 p-4 shadow-xs backdrop-blur-md">
          <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 font-label text-xs font-bold mb-4">
            <button
              type="button"
              onClick={() => setMobilePerfTab("otif")}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg transition-all ${
                mobilePerfTab === "otif"
                  ? "bg-white text-brand-navy font-extrabold"
                  : "text-slate-600"
              }`}
            >
              <Activity size={14} />
              <span>Delivery OTIF SLA</span>
            </button>

            <button
              type="button"
              onClick={() => setMobilePerfTab("occupancy")}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg transition-all ${
                mobilePerfTab === "occupancy"
                  ? "bg-white text-brand-navy font-extrabold"
                  : "text-slate-600"
              }`}
            >
              <PieChart size={14} />
              <span>Capacity Donut</span>
            </button>
          </div>

          {mobilePerfTab === "otif" ? (
            <DeliveryPerformanceChart initialData={filteredDeliveryPerformance} />
          ) : (
            <LocationOccupancyChart initialData={occupancyData} />
          )}
        </div>
      </div>

      <section aria-labelledby="recent-activity-heading" className="rounded-2xl border border-border bg-surface p-4 shadow-card sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 id="recent-activity-heading" className="font-heading text-title-md font-bold text-brand-navy">Recent activity</h2>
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

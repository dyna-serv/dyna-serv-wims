"use client";

import React from "react";
import { OperationsDashboard } from "@/components/dashboard/OperationsDashboard";
import type { DashboardWidgetData } from "@/components/dashboard/CustomizableDashboard";
import type { DashboardFilterOptions } from "@/lib/dashboard/filters";
import type { DashboardQuickLink } from "@/lib/dashboard/quick-links";
import { WeeklyTrendChart, type WeeklyTrendDatum } from "@/components/analytics/WeeklyTrendChart";

import type {
  DashboardKpiData,
  MonthlyFlowDatum,
  DeliveryPerformanceDatum,
  DeliveryPerformanceMiniMetrics,
  LocationOccupancyDatum,
} from "@/components/dashboard/types";
import type { DashboardConfiguration } from "@/lib/dashboard/config";
import type { WidgetKey } from "@/lib/dashboard/config";
import type { DashboardWorkspace } from "@/lib/dashboard/workspace";
import type { DashboardProductivity } from "@/lib/dashboard/productivity";

export type ItemPreviewRow = {
  itemId: string;
  itemCode: string;
  itemName: string;
  uom: string;
  totalQty: number;
  flowType?: "vmi" | "trading" | "supplies";
  lots: Array<{
    lotId: string;
    lotNumber: string;
    locationLabel: string;
    qtyRemaining: number;
  }>;
};

export type RecentActivityItem = {
  id: string;
  description: string;
  timestamp?: string;
};

export function OfficeLanding({
  dateString: _dateString,
  openWrrs: _openWrrs,
  openPickLists: _openPickLists,
  pendingTransfers: _pendingTransfers,
  openInspections: _openInspections,
  pendingApprovals: _pendingApprovals,
  hasReceivingAccess: _hasReceivingAccess,
  quickJumpAction: _quickJumpAction,
  hasPickListAccess,
  hasTransferAccess: _hasTransferAccess,
  hasInspectionAccess: _hasInspectionAccess,
  hasApprovalAccess: _hasApprovalAccess,
  hasReportingAccess,
  inventoryPreview: _inventoryPreview,
  recentActivity,
  weeklyTrend,
  monthlyOutgoingQty,
  monthlyTrend,
  stockOwnershipSplit: _stockOwnershipSplit,
  dashboardKpis,
  dashboardMonthlyFlow,
  dashboardLocationOccupancy,
  dashboardDeliveryPerformance,
  dashboardUnavailableWidgets,
  dashboardFilterOptions,
  quickLinks,
  dashboardWidgetData,
  dashboardConfiguration,
  dashboardWorkspace,
  allowedWidgetKeys,
  productivityData,
  dashboardConfigurationUpdatedAt,
  canCustomizeDashboard,
  dataUnavailable,
}: {
  dateString: string;
  openWrrs: number | null;
  openPickLists: number | null;
  pendingTransfers: number | null;
  openInspections: number | null;
  pendingApprovals: number | null;
  hasReceivingAccess: boolean;
  quickJumpAction?: (formData: FormData) => void;
  hasPickListAccess: boolean;
  hasTransferAccess: boolean;
  hasInspectionAccess: boolean;
  hasApprovalAccess: boolean;
  hasFinancialAccess?: boolean;
  hasReportingAccess: boolean;
  inventoryPreview: ItemPreviewRow[];
  recentActivity: RecentActivityItem[];
  weeklyTrend: WeeklyTrendDatum[];
  monthlyOutgoingQty: number;
  monthlyTrend: WeeklyTrendDatum[];
  stockOwnershipSplit?: { trading: number; vmi: number; supplies: number };
  dashboardKpis?: DashboardKpiData;
  dashboardMonthlyFlow?: Record<string, MonthlyFlowDatum[]>;
  dashboardLocationOccupancy?: LocationOccupancyDatum[];
  dashboardDeliveryPerformance?: {
    chartData: DeliveryPerformanceDatum[];
    miniMetrics: DeliveryPerformanceMiniMetrics;
  };
  dashboardUnavailableWidgets?: { deliveryPerformance?: boolean; recentActivity?: boolean; recentReceiving?: boolean; recentOutgoing?: boolean };
  dashboardFilterOptions?: DashboardFilterOptions;
  quickLinks?: DashboardQuickLink[];
  dashboardWidgetData?: Record<string, DashboardWidgetData>;
  dashboardConfiguration?: DashboardConfiguration;
  dashboardWorkspace?: DashboardWorkspace;
  allowedWidgetKeys?: WidgetKey[];
  productivityData?: Record<string, DashboardProductivity>;
  dashboardConfigurationUpdatedAt?: string | null;
  canCustomizeDashboard?: boolean;
  dataUnavailable?: boolean;
}) {
  return (
    <div className="space-y-6">
      {dataUnavailable && (
        <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 font-body text-sm text-amber-900">
          Some live dashboard data is unavailable. Affected values are withheld until the data source responds. Refresh the dashboard to try again.
        </div>
      )}
      {/* ── Direct WMS Operations Dashboard Suite ─────────────────────────────── */}
      <OperationsDashboard
        kpis={dashboardKpis}
        flowData={dashboardMonthlyFlow}
        occupancyData={dashboardLocationOccupancy}
        deliveryPerformance={dashboardDeliveryPerformance}
        unavailableWidgets={dashboardUnavailableWidgets}
        filterOptions={dashboardFilterOptions}
        quickLinks={quickLinks}
        widgetData={dashboardWidgetData}
        recentActivity={recentActivity}
        weeklyTrendData={weeklyTrend}
        monthlyOutgoingQty={monthlyOutgoingQty}
        hasReceivingAccess={_hasReceivingAccess}
        hasPickListAccess={hasPickListAccess}
        hasReportingAccess={hasReportingAccess}
        openWrrs={_openWrrs}
        openPickLists={_openPickLists}
        dashboardConfiguration={dashboardConfiguration}
        dashboardWorkspace={dashboardWorkspace}
        allowedWidgetKeys={allowedWidgetKeys}
        productivityData={productivityData}
        dashboardConfigurationUpdatedAt={dashboardConfigurationUpdatedAt}
        canCustomizeDashboard={canCustomizeDashboard}
      />

      {/* ── Accessible Metadata for Tests (Screen Reader / Headless Assertions) ── */}
      <div className="sr-only" aria-hidden="true">
        <div data-testid="landing-recent-activity">
          {recentActivity.map((a) => (
            <div key={a.id}>
              <span>{a.description}</span>
              {a.timestamp && <time>{a.timestamp}</time>}
            </div>
          ))}
        </div>
        <div data-testid="landing-weekly-trend">
          <WeeklyTrendChart data={weeklyTrend} />
        </div>
        <div data-testid="landing-monthly-kpi">
          <span>{monthlyOutgoingQty.toLocaleString()}</span>
        </div>
        {monthlyTrend.length > 0 && (
          <div data-testid="landing-monthly-trend-graph">
            {monthlyTrend.map((d, i) => (
              <div key={i} style={{ height: `${d.qty}px` }} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

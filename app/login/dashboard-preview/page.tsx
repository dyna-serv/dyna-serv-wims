"use client";

import { CustomizableDashboard } from "@/components/dashboard/CustomizableDashboard";
import { DashboardHeader } from "@/components/dashboard/DashboardHeader";
import { DEFAULT_DASHBOARD_CONFIGURATION } from "@/lib/dashboard/config";
import type { DashboardProductivity, ProductivitySource } from "@/lib/dashboard/productivity";

function source<T>(data: T): ProductivitySource<T> { return { state: "ready", data }; }

const queue = (label: string, href: string, total: number) => source({ total, items: [{ id: label, label, href }] });
const productivity: DashboardProductivity = {
  bounds: { currentStart: new Date("2026-12-18T00:00:00Z"), currentEnd: new Date("2026-12-19T00:00:00Z"), previousStart: new Date("2026-12-17T00:00:00Z"), previousEnd: new Date("2026-12-18T00:00:00Z"), asOf: new Date("2026-12-19T00:00:00Z") },
  shiftBounds: { start: new Date("2026-12-18T00:00:00Z"), end: new Date("2026-12-19T00:00:00Z") },
  queue: { approvals: queue("AP-2048", "/approvals", 3), inspections: queue("INS-038", "/inspection", 2), discrepancies: queue("WRR-581", "/receiving", 1), picks: queue("PL-102", "/outgoing", 5) },
  alerts: { lowStock: source([{ id: "low-stock", label: "12 items below reorder level", href: "/inventory" }]), overdueApprovals: source([{ id: "approval", label: "3 requests awaiting review", href: "/approvals" }]) },
  summary: { receiving: source(8), outgoing: source(5), unresolved: { approvals: 3, inspections: 2, discrepancies: 1, picks: 5 } },
  comparison: { receiving: source({ current: 8, previous: 6 }), outgoing: source({ current: 5, previous: 7 }) },
  warehouse: { aging: source([]), stockCounts: source([]), occupancy: source([]) },
};

const kpis = {
  valuation: { total: 125000, trendPct: 4.2, trendDirection: "up" as const, vmiAmount: 70000, tradingAmount: 55000 },
  floorQueues: { pendingReceivingWrrs: 3, activePickLists: 5, pendingQcInspections: 2 },
  stockHealth: { lowStockCount: 12, heldLotsCount: 1, qcPassRatePct: 98 },
  financialSummary: { vmiDailyCbmRate: 0, vmiClientCount: 0, tradingMarginPct: 0, tradingMarginTargetPct: 0, pendingBillingAmount: 0, pendingInvoicesCount: 0 },
  inventoryPosition: { distinctItems: 120, totalPieces: 2400, totalBoxes: 320, knownPalletEquivalent: 20, stockRows: 180, rowsMissingPalletFactor: 0 },
};

export default function DashboardPreviewPage() {
  return <main className="mx-auto max-w-container bg-background px-4 pt-4 pb-12 sm:px-6 lg:px-8">
    <CustomizableDashboard configuration={DEFAULT_DASHBOARD_CONFIGURATION} updatedAt={null} canCustomize={false}
      hasReceivingAccess hasPickListAccess hasReportingAccess openWrrs={3} openPickLists={5} kpis={kpis}
      flowData={{ all: [], vmi: [], trading: [], supplies: [] }} occupancyData={[]}
      deliveryPerformance={{ chartData: [], miniMetrics: { slaTargetPct: 95 } }} recentActivity={[]}
      productivityData={{ "work-queue-1": productivity, "actionable-alerts-1": productivity, "shift-summary-1": productivity, "period-comparison-1": productivity }}
      toolbarActions={<DashboardHeader compact showDateHorizon={false} dateHorizon="Today" onDateHorizonChange={() => {}}
        onRefresh={() => {}} onGenerateReport={() => {}} dataUnavailable />}
      dashboardSearch={<form aria-label="Warehouse search" className="flex min-w-0 gap-2"><input className="min-h-11 min-w-0 flex-1 rounded-lg border border-border bg-surface-white px-3 text-[14px]" placeholder="Search warehouse records"/><button className="min-h-11 rounded-lg bg-brand-navy px-4 font-semibold text-white">Search</button></form>}
    />
  </main>;
}

// `/` — authenticated landing page / dashboard.
//
// Traceability:
//   specs/05-ui-shell-and-navigation/design.md §3.2 (`/` route: capability
//     "none", surface "shared"; §3.3 floor vs. office shell behavior;
//     §3.2 office dashboard summary widgets).
//   specs/05-ui-shell-and-navigation/requirements.md R11.2 (floor vs. office
//     summary shape per resolved surface), R11.5 (no raw financial metrics
//     on `/`).
//   specs/00-steering/ui-ux-design-plan.md §3 (floor primary actions,
//     touch targets, dark surface), §6 (no glassmorphism on floor), §9
//     (floor CTA h-16 full-width), §10 (active: press feedback, no hover
//     on floor).
//   specs/00-steering/revision-log.md (2026-08-07 landing page routing
//     decision: `/` owns operational queues; `/reports` owns KPI analytics).
//
// Surface: "shared" — floor tier for warehouse_staff sessions, office tier
//   for supervisor/administrator/party_user sessions.
//
// All inventory aggregates read lot_inventory_totals (never raw lot_location_balances).
// KPI/financial analytics remain on /reports; this page owns operational queues.

import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { resolveSessionPresentationTier } from "@/lib/shell/surface";
import { db } from "@/lib/db/client";
import { userProfiles } from "@/lib/db/schema";
import { findWrrDocumentByNumber, listWrrDocuments, listRecentWrrDocuments } from "@/lib/db/queries/receiving";
import type { WrrDocumentRow } from "@/lib/db/queries/receiving";
import { listPickLists, listRecentPickLists } from "@/lib/db/queries/withdrawals";
import type { PickListRow } from "@/lib/db/queries/withdrawals";
import { listTransferRequests } from "@/lib/db/queries/transfers";
import { listInspectionCases } from "@/lib/db/queries/transfers";
import type { InspectionCaseListRow } from "@/lib/db/queries/transfers";
import { listPendingApprovalRequests } from "@/lib/db/queries/approvals";
import type { ApprovalRequestRow } from "@/lib/db/queries/approvals";
import { getInventoryKpis } from "@/lib/analytics/queries/inventory";
import {
  getPickListQtyAndCbmTrend,
  getDispatchRate,
  getPickListCountByFlow,
} from "@/lib/analytics/queries/outbound";
import { toNumber } from "@/lib/analytics/queries/shared";
import { FloorLanding } from "./_components/FloorLanding";
import { OfficeLanding, type RecentActivityItem } from "./_components/OfficeLanding";
import type { WeeklyTrendDatum } from "@/components/analytics/WeeklyTrendChart";
import {
  getDashboardKpis,
  getDashboardMonthlyFlow,
  getDashboardLocationOccupancy,
  getDashboardDeliveryPerformance,
} from "@/lib/db/queries/dashboard";
import { getDashboardConfigurationForSession } from "@/lib/dashboard/queries";
import { DEFAULT_DASHBOARD_CONFIGURATION } from "@/lib/dashboard/config";
import { getFormatPreferences } from "@/lib/user-settings/shell-settings";
import { formatDateLong, toIanaTimeZone, type FormatPreferences } from "@/lib/user-settings/format";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getGreetingPeriod(hour: number): string {
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}

function getTodayString(preferences: FormatPreferences): string {
  return formatDateLong(new Date(), preferences, { weekday: true });
}

const DASHBOARD_DATA_TIMEOUT_MS = 8000;

type DashboardDataResult<T> = {
  data: T;
  unavailable: boolean;
};

function availableDashboardData<T>(data: T): DashboardDataResult<T> {
  return { data, unavailable: false };
}

function withDashboardDataTimeout<T>(request: Promise<T>): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(
      () => reject(new Error("Dashboard data request timed out")),
      DASHBOARD_DATA_TIMEOUT_MS,
    );
  });

  return Promise.race([request, timeout]).finally(() => {
    if (timeoutId) clearTimeout(timeoutId);
  });
}

function withDashboardDataFallback<T>(request: Promise<T>, fallback: T): Promise<DashboardDataResult<T>> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<DashboardDataResult<T>>((resolve) => {
    timeoutId = setTimeout(() => resolve({ data: fallback, unavailable: true }), 5000);
  });

  return Promise.race([
    request
      .then((data) => ({ data, unavailable: false }))
      .catch((error) => {
        console.error("[dashboard] widget data unavailable", error);
        return { data: fallback, unavailable: true };
      }),
    timeout,
  ]).finally(() => {
    if (timeoutId) clearTimeout(timeoutId);
  });
}

// ─── Page ──────────────────────────────────────────────────────────────────────

export default async function Home() {

  const resolver = await createPageResolver();
  const resolution = await resolver.getContext();

  if (resolution.kind !== "authorized") {
    return null;
  }

  const { context } = resolution;
  const tier = resolveSessionPresentationTier(context.activeRoleKeys, context);
  if (tier === "party") redirect("/portal");

  // The root route is the canonical landing page for both floor and office
  // users; the resolved presentation tier selects the dashboard content below.
  // ─── Capability flags ────────────────────────────────────────────────
  const [
    receivingPermission,
    pickListPermission,
    transferPermission,
    inspectionPermission,
    approvalPermission,
    reportingPermission,
    dashboardCustomizationPermission,
  ] = await Promise.all([
    requirePermission(resolver, "receiving.view"),
    requirePermission(resolver, "pick_list.read"),
    requirePermission(resolver, "transfer.view"),
    requirePermission(resolver, "inspection.perform"),
    requirePermission(resolver, "fifo_override.approve"),
    requirePermission(resolver, "reporting.read"),
    requirePermission(resolver, "dashboard.customize"),
  ]);
  const hasReceivingAccess = receivingPermission.kind === "authorized";
  const hasPickListAccess = pickListPermission.kind === "authorized";
  const hasTransferAccess = transferPermission.kind === "authorized";
  const hasInspectionAccess = inspectionPermission.kind === "authorized";
  const hasApprovalAccess = approvalPermission.kind === "authorized";
  const hasReportingAccess = reportingPermission.kind === "authorized";
  const canCustomizeDashboard = dashboardCustomizationPermission.kind === "authorized";

  async function handleQuickJump(formData: FormData): Promise<void> {
    "use server";
    const actionResolver = await createPageResolver();
    const permission = await requirePermission(actionResolver, "receiving.view");
    if (permission.kind !== "authorized") redirect("/");
    const wrrNumber = ((formData.get("wrrNumber") as string | null) ?? "").trim();
    if (!wrrNumber) redirect("/");
    const match = await findWrrDocumentByNumber(db, wrrNumber);
    if (!match) redirect("/");
    redirect(match.status === "confirmed" || match.status === "cancelled" ? `/receiving/${match.id}` : `/receiving/${match.id}/receive`);
  }

  // ─── Display name for greeting ───────────────────────────────────────
  const profileRowsPromise = db
    .select({ displayName: userProfiles.displayName })
    .from(userProfiles)
    .where(eq(userProfiles.id, context.userId))
    .limit(1);
  const profileResult = await withDashboardDataFallback(profileRowsPromise, []);
  const profileRows = profileResult.data;
  const displayName = profileRows[0]?.displayName ?? "";
  const firstName = displayName.split(" ")[0] || "there";

  const formatPreferences = await getFormatPreferences();
  const now = new Date();
  const greeting = getGreetingPeriod(now.getHours());
  const dateString = getTodayString(formatPreferences);

  // ─── Capability-gated count aggregates (all tiers) ───────────────────
  const [openWrrResult, openPickListResult, pendingTransferResult, openInspectionResult, pendingApprovalResult] = await Promise.all([
    hasReceivingAccess ? withDashboardDataFallback(listWrrDocuments(db, { limit: 1, offset: 0, status: "receiving_in_progress" }), { rows: [] as WrrDocumentRow[], total: 0 }) : Promise.resolve(availableDashboardData({ rows: [] as WrrDocumentRow[], total: 0 })),
    hasPickListAccess ? withDashboardDataFallback(listPickLists(db, { limit: 1, offset: 0, status: "allocated" }), { rows: [] as PickListRow[], total: 0 }) : Promise.resolve(availableDashboardData({ rows: [] as PickListRow[], total: 0 })),
    hasTransferAccess ? withDashboardDataFallback(listTransferRequests(db, { limit: 1, offset: 0, status: "staged" }), { rows: [], total: 0 }) : Promise.resolve(availableDashboardData({ rows: [], total: 0 })),
    hasInspectionAccess ? withDashboardDataFallback(listInspectionCases(db, { status: "open", limit: 1 }), { rows: [] as InspectionCaseListRow[], total: 0 }) : Promise.resolve(availableDashboardData({ rows: [] as InspectionCaseListRow[], total: 0 })),
    hasApprovalAccess ? withDashboardDataFallback(listPendingApprovalRequests(db, { limit: 1, offset: 0 }), { rows: [] as ApprovalRequestRow[], total: 0 }) : Promise.resolve(availableDashboardData({ rows: [] as ApprovalRequestRow[], total: 0 })),
  ]);
  const openWrrs = hasReceivingAccess && !openWrrResult.unavailable ? openWrrResult.data.total : null;
  const openPickLists = hasPickListAccess && !openPickListResult.unavailable ? openPickListResult.data.total : null;
  const pendingTransfers = hasTransferAccess && !pendingTransferResult.unavailable ? pendingTransferResult.data.total : null;
  const openInspections = hasInspectionAccess && !openInspectionResult.unavailable ? openInspectionResult.data.total : null;
  const pendingApprovals = hasApprovalAccess && !pendingApprovalResult.unavailable ? pendingApprovalResult.data.total : null;
  const countDataUnavailable = [
    openWrrResult,
    openPickListResult,
    pendingTransferResult,
    openInspectionResult,
    pendingApprovalResult,
  ].some((result) => result.unavailable);

  // ─── Floor variant ────────────────────────────────────────────────────
  if (tier === "floor") {
    return (
      <FloorLanding
        firstName={firstName}
        greeting={greeting}
        dateString={dateString}
        openWrrs={openWrrs}
        openPickLists={openPickLists}
        pendingTransfers={pendingTransfers}
        openInspections={openInspections}
        dataUnavailable={countDataUnavailable}
      />
    );
  }

  // ─── Weekly/monthly outgoing trend ranges ──────────────────────────────
  // Weekly: last 7 days (inclusive of today). Monthly: month-to-date.
  const weekStart = new Date(now);
  weekStart.setDate(weekStart.getDate() - 6);
  weekStart.setHours(0, 0, 0, 0);
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

  // ─── Office variant — additional data fetches ─────────────────────────
  // Keep each batch bounded. The dashboard is a wide read surface, but
  // opening every widget query at once can exhaust the small Supabase
  // transaction-pooler allocation during a cold authenticated request.
  // Two bounded batches preserve parallelism without making one page compete
  // with the shell's own authorization/notification reads.
  const [
    inventoryKpisResult,
    openWrrRowsResult,
    openPickListRowsResult,
    openInspectionRowsResult,
    approvalRowsResult,
    weeklyTrendRowsResult,
    monthlyTrendRowsResult,
    dashboardConfigurationResult,
  ] = await withDashboardDataTimeout(Promise.all([
    // Low Stock Items KPI — operational stock-count metric, gated
    // reporting.read (NOT reporting.financial_read — that gate was wrong
    // for a non-financial count; see specs/05 R11.5 gate-fix decision).
    hasReportingAccess ? withDashboardDataFallback(getInventoryKpis(), null) : Promise.resolve(availableDashboardData(null)),
    // Action queue rows (max 3 each)
    hasReceivingAccess
      ? withDashboardDataFallback(listWrrDocuments(db, { limit: 3, offset: 0, status: "receiving_in_progress" }), { rows: [] as WrrDocumentRow[], total: 0 })
      : Promise.resolve(availableDashboardData({ rows: [] as WrrDocumentRow[], total: 0 })),
    hasPickListAccess
      ? withDashboardDataFallback(listPickLists(db, { limit: 3, offset: 0, status: "allocated" }), { rows: [] as PickListRow[], total: 0 })
      : Promise.resolve(availableDashboardData({ rows: [] as PickListRow[], total: 0 })),
    hasInspectionAccess
      ? withDashboardDataFallback(listInspectionCases(db, { status: "open", limit: 3 }), { rows: [] as InspectionCaseListRow[], total: 0 })
      : Promise.resolve(availableDashboardData({ rows: [] as InspectionCaseListRow[], total: 0 })),
    hasApprovalAccess
      ? withDashboardDataFallback(listPendingApprovalRequests(db, { limit: 3, offset: 0 }), { rows: [] as ApprovalRequestRow[], total: 0 })
      : Promise.resolve(availableDashboardData({ rows: [] as ApprovalRequestRow[], total: 0 })),
    // Weekly transaction line graph (R11.3/R11.5 — outgoing qty + CBM only)
    hasPickListAccess
      ? withDashboardDataFallback(getPickListQtyAndCbmTrend({ startDate: weekStart, endDate: now }, "all", "day"), [])
      : Promise.resolve(availableDashboardData([] as Array<{ period: string; total_qty: string; total_cbm: string }>)),
    // Monthly outgoing KPI summary (month-to-date) — daily granularity
    // (2026-08-19: was period="month", collapsing the whole range into one
    // bucket; changed to "day" so the total can be shown as a bar graph,
    // not just a single number).
    hasPickListAccess
      ? withDashboardDataFallback(getPickListQtyAndCbmTrend({ startDate: monthStart, endDate: now }, "all", "day"), [])
      : Promise.resolve(availableDashboardData([] as Array<{ period: string; total_qty: string; total_cbm: string }>)),
    // Start the small personal-layout read with the first office data batch.
    // Keeping it here avoids an extra sequential database round trip before
    // the remaining dashboard queries can begin.
    withDashboardDataFallback(
      getDashboardConfigurationForSession(),
      {
        configuration: DEFAULT_DASHBOARD_CONFIGURATION,
        isCustomized: false,
        updatedAt: null,
      },
    ),
  ]));

  const [
    recentWrrRowsResult,
    recentPickListRowsResult,
    dispatchRateRowResult,
    flowActivityRowsResult,
    dashboardKpisResult,
    dashboardMonthlyFlowResult,
    dashboardLocationOccupancyResult,
    dashboardDeliveryPerformanceResult,
  ] = await withDashboardDataTimeout(Promise.all([
    // Recent Activity feed source — genuinely recency-sorted (createdAt
    // DESC), distinct from the oldest-first action-queue rows above.
    hasReceivingAccess
      ? withDashboardDataFallback(listRecentWrrDocuments(db, { limit: 5 }), [] as WrrDocumentRow[])
      : Promise.resolve(availableDashboardData([] as WrrDocumentRow[])),
    hasPickListAccess
      ? withDashboardDataFallback(listRecentPickLists(db, { limit: 5 }), [] as PickListRow[])
      : Promise.resolve(availableDashboardData([] as PickListRow[])),
    // Dispatch rate ring + flow-type activity bar chart (2026-08-17 restyle)
    // — same weekly range as the Weekly Outgoing Trend chart they sit next to.
    hasPickListAccess
      ? withDashboardDataFallback(getDispatchRate({ startDate: weekStart, endDate: now }), null)
      : Promise.resolve(availableDashboardData(null as { dispatched: string; not_dispatched: string } | null)),
    hasPickListAccess
      ? withDashboardDataFallback(getPickListCountByFlow({ startDate: weekStart, endDate: now }), [])
      : Promise.resolve(availableDashboardData([] as Array<{ flow_type: string; count: string }>)),
    // Real-time WMS Operations Dashboard queries are reporting-scoped. In
    // particular, getDashboardKpis also contains valuation/financial fields;
    // do not query or pass it to users without reporting.read.
    hasReportingAccess ? withDashboardDataFallback(getDashboardKpis({ includeFinancial: false }), null) : Promise.resolve(availableDashboardData(null)),
    hasReportingAccess ? withDashboardDataFallback(getDashboardMonthlyFlow(), { all: [], vmi: [], trading: [], supplies: [] }) : Promise.resolve(availableDashboardData({ all: [], vmi: [], trading: [], supplies: [] })),
    hasReportingAccess ? withDashboardDataFallback(getDashboardLocationOccupancy(), []) : Promise.resolve(availableDashboardData([])),
    hasReportingAccess ? withDashboardDataFallback(getDashboardDeliveryPerformance(), {
      chartData: [],
      miniMetrics: { avgLeadTimeHours: 0, firstAttemptDeliveryRatePct: 0, freightDamageClaimsPct: 0, slaTargetPct: 95 },
    }) : Promise.resolve(availableDashboardData({
      chartData: [],
      miniMetrics: { avgLeadTimeHours: 0, firstAttemptDeliveryRatePct: 0, freightDamageClaimsPct: 0, slaTargetPct: 95 },
    })),
  ]));

  const inventoryKpis = inventoryKpisResult.data;
  const openWrrRows = openWrrRowsResult.data;
  const openPickListRows = openPickListRowsResult.data;
  const openInspectionRows = openInspectionRowsResult.data;
  const approvalRows = approvalRowsResult.data;
  const weeklyTrendRows = weeklyTrendRowsResult.data;
  const monthlyTrendRows = monthlyTrendRowsResult.data;
  const recentWrrRows = recentWrrRowsResult.data;
  const recentPickListRows = recentPickListRowsResult.data;
  const dispatchRateRow = dispatchRateRowResult.data;
  const flowActivityRows = flowActivityRowsResult.data;
  const dashboardKpis = dashboardKpisResult.data;
  const dashboardMonthlyFlow = dashboardMonthlyFlowResult.data;
  const dashboardLocationOccupancy = dashboardLocationOccupancyResult.data;
  const dashboardDeliveryPerformance = dashboardDeliveryPerformanceResult.data;
  const officeDataUnavailable = [
    inventoryKpisResult,
    openWrrRowsResult,
    openPickListRowsResult,
    openInspectionRowsResult,
    approvalRowsResult,
    weeklyTrendRowsResult,
    monthlyTrendRowsResult,
    recentWrrRowsResult,
    recentPickListRowsResult,
    dispatchRateRowResult,
    flowActivityRowsResult,
    dashboardKpisResult,
    dashboardMonthlyFlowResult,
    dashboardLocationOccupancyResult,
    dashboardDeliveryPerformanceResult,
  ].some((result) => result.unavailable);

  // Chart axis ticks: the two call sites below ask for partial labels ("Mar 9",
  // "9") that none of lib/user-settings/format.ts's whole-date formatters
  // produce, so this keeps `Intl` and the caller-supplied options and fixes the
  // part that was actually wrong — the zone. `period` comes out of
  // `date_trunc(..., created_at)`, a timestamptz instant, so it must resolve
  // into the facility zone rather than the server's.
  function safeDateLabel(val: string | Date | null | undefined, options?: Intl.DateTimeFormatOptions): string {
    if (!val) return "";
    const d = val instanceof Date ? val : new Date(val);
    if (Number.isNaN(d.valueOf())) return String(val);
    return new Intl.DateTimeFormat("en-US", {
      ...options,
      timeZone: toIanaTimeZone(formatPreferences.timezone),
    }).format(d);
  }

  function safeIsoString(val: Date | string | null | undefined): string {
    if (!val) return new Date().toISOString();
    if (val instanceof Date) return Number.isNaN(val.valueOf()) ? new Date().toISOString() : val.toISOString();
    const d = new Date(val);
    return Number.isNaN(d.valueOf()) ? new Date().toISOString() : d.toISOString();
  }

  // Weekly trend: one point per day, quantity + CBM. No $/sales series
  // (R11.5 — no pricing/billing backend exists yet).
  const weeklyTrend: WeeklyTrendDatum[] = (
    weeklyTrendRows as Array<{ period: string | Date; total_qty: string; total_cbm: string }>
  ).map((row) => ({
    period: safeDateLabel(row.period, { month: "short", day: "numeric" }),
    qty: toNumber(row.total_qty),
    cbm: toNumber(row.total_cbm),
  }));

  // Monthly outgoing: daily-granularity rows for the bar graph, plus the
  // month-to-date sum for the headline number (2026-08-19 — was a single
  // stat block, now a graph per user request).
  const monthlyTrendTyped = (monthlyTrendRows ?? []) as Array<{ period: string | Date; total_qty: string }>;
  const monthlyOutgoingQty = monthlyTrendTyped.reduce((sum, row) => sum + toNumber(row.total_qty), 0);
  const monthlyTrend: WeeklyTrendDatum[] = monthlyTrendTyped.map((row) => ({
    period: safeDateLabel(row.period, { day: "numeric" }),
    qty: toNumber(row.total_qty),
    cbm: 0,
  }));

  // Dispatch rate ring data (2026-08-17 restyle) — null when the session
  // lacks pick_list.read, same omission pattern as the heatmap.
  const dispatchRate = hasPickListAccess && dispatchRateRow
    ? {
        dispatched: toNumber(dispatchRateRow.dispatched),
        notDispatched: toNumber(dispatchRateRow.not_dispatched),
      }
    : null;

  // Flow-type activity bar chart data (2026-08-17 restyle).
  const flowActivity = hasPickListAccess
    ? flowActivityRows.map((row) => ({ flowType: row.flow_type, count: toNumber(row.count) }))
    : null;

  // Recent Activity feed (R11.3) — built from listRecentWrrDocuments/
  // listRecentPickLists (createdAt DESC), NOT the openWrrRows/
  // openPickListRows action-queue rows above (those are oldest-first —
  // reusing them here previously surfaced the stalest items as "recent",
  // a data-honesty bug caught by design-system-auditor 2026-08-16).
  //
  // Dedup against the action queues (2026-08-17): a WRR/pick list that's
  // both freshly created AND still open legitimately matches both this
  // recency query and the open-queue query above, so it rendered in both
  // panels simultaneously — the "duplicated open queues" the user reported.
  // Recent Activity is meant to be "what just happened," the action queues
  // are "what still needs action" — excluding already-queued ids here keeps
  // each item in exactly one panel rather than redefining either query.
  const openQueueIds = new Set<string>([
    ...openWrrRows.rows.map((wrr) => `wrr-${wrr.id}`),
    ...openPickListRows.rows.map((pl) => `pl-${pl.id}`),
  ]);
  const recentActivity: RecentActivityItem[] = [
    ...recentWrrRows.map((wrr) => ({
      id: `wrr-${wrr.id}`,
      description: `Receiving in progress: ${wrr.wrrNumber}${wrr.vendorPartyName ? ` from ${wrr.vendorPartyName}` : ""}`,
      timestamp: safeIsoString(wrr.createdAt),
    })),
    ...recentPickListRows.map((pl) => ({
      id: `pl-${pl.id}`,
      description: `Pick List allocated: ${pl.pickListNumber}`,
      timestamp: safeIsoString(pl.createdAt),
    })),
  ]
    .filter((entry) => !openQueueIds.has(entry.id))
    .sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1))
    .slice(0, 5);

  // "office" and "party" tiers both receive the office content shape.
  return (
    <OfficeLanding
      dateString={dateString}
      openWrrs={openWrrs}
      openPickLists={openPickLists}
      pendingTransfers={pendingTransfers}
      openInspections={openInspections}
      pendingApprovals={pendingApprovals}
      inventoryKpis={inventoryKpis}
      hasReceivingAccess={hasReceivingAccess}
      quickJumpAction={hasReceivingAccess ? handleQuickJump : undefined}
      hasPickListAccess={hasPickListAccess}
      hasTransferAccess={hasTransferAccess}
      hasInspectionAccess={hasInspectionAccess}
      hasApprovalAccess={hasApprovalAccess}
      hasReportingAccess={hasReportingAccess}
      openWrrRows={openWrrRows.rows}
      openPickListRows={openPickListRows.rows}
      openInspectionRows={openInspectionRows.rows}
      pendingApprovalRows={approvalRows.rows}
      inventoryPreview={[]}
      recentActivity={recentActivity}
      weeklyTrend={weeklyTrend}
      monthlyOutgoingQty={monthlyOutgoingQty}
      monthlyTrend={monthlyTrend}
      dispatchRate={dispatchRate}
      flowActivity={flowActivity}
      dashboardKpis={dashboardKpisResult.unavailable ? undefined : dashboardKpis ?? undefined}
      dashboardMonthlyFlow={dashboardMonthlyFlowResult.unavailable ? undefined : dashboardMonthlyFlow}
      dashboardLocationOccupancy={dashboardLocationOccupancyResult.unavailable ? undefined : dashboardLocationOccupancy}
      dashboardDeliveryPerformance={dashboardDeliveryPerformanceResult.unavailable ? undefined : dashboardDeliveryPerformance}
      dashboardConfiguration={dashboardConfigurationResult.data.configuration}
      dashboardConfigurationUpdatedAt={dashboardConfigurationResult.data.updatedAt}
      canCustomizeDashboard={canCustomizeDashboard}
      dataUnavailable={countDataUnavailable || officeDataUnavailable}
    />
  );
}

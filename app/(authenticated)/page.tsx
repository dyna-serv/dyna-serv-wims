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

import { and, eq, inArray } from "drizzle-orm";
import { redirect } from "next/navigation";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { resolveSessionPresentationTier } from "@/lib/shell/surface";
import { db } from "@/lib/db/client";
import { locations, parties, userProfiles } from "@/lib/db/schema";
import { findWrrDocumentByNumber, listWrrDocuments, listRecentWrrDocuments } from "@/lib/db/queries/receiving";
import type { WrrDocumentRow } from "@/lib/db/queries/receiving";
import { listPickLists, listRecentPickLists } from "@/lib/db/queries/withdrawals";
import type { PickListRow } from "@/lib/db/queries/withdrawals";
import { listTransferRequests } from "@/lib/db/queries/transfers";
import { listInspectionCases } from "@/lib/db/queries/transfers";
import type { InspectionCaseListRow } from "@/lib/db/queries/transfers";
import { listPendingApprovalRequests } from "@/lib/db/queries/approvals";
import type { ApprovalRequestRow } from "@/lib/db/queries/approvals";
import {
  getPickListQtyAndCbmTrend,
} from "@/lib/analytics/queries/outbound";
import { toNumber } from "@/lib/analytics/queries/shared";
import { FloorLanding } from "./_components/FloorLanding";
import { OfficeLanding, type RecentActivityItem } from "./_components/OfficeLanding";
import type { WeeklyTrendDatum } from "@/components/analytics/WeeklyTrendChart";
import {
  getDashboardKpis,
  getDashboardMonthlyFlow,
  getDashboardDailyMovement,
  getDashboardOverviewCounts,
  getDashboardOverviewOccupancy,
  getDashboardLocationOccupancy,
  getDashboardDeliveryPerformance,
} from "@/lib/db/queries/dashboard";
import { getDashboardConfigurationForSession } from "@/lib/dashboard/queries";
import { canUseDashboardWidget, getDashboardWidgetCapabilities } from "@/lib/dashboard/authorization";
import { restrictDashboardWorkspace, upgradeDashboardTemplateLayouts, upgradeDashboardWorkspace } from "@/lib/dashboard/workspace";
import { getDashboardProductivity, type DashboardProductivity, type ProductivityWidgetKey } from "@/lib/dashboard/productivity";
import type { WidgetKey } from "@/lib/dashboard/config";
import { DASHBOARD_QUICK_LINK_CAPABILITIES, getDashboardQuickLinks } from "@/lib/dashboard/quick-links";
import { DEFAULT_DASHBOARD_CONFIGURATION, WIDGET_FILTER_FIELDS, WIDGET_REGISTRY, type DashboardWidget } from "@/lib/dashboard/config";
import { dashboardDateRangeStart, dashboardWidgetFilters, isDashboardFilterOptionValid, type DashboardFilterOptions } from "@/lib/dashboard/filters";
import type { DashboardWidgetData } from "@/components/dashboard/CustomizableDashboard";
import { getFormatPreferences } from "@/lib/user-settings/shell-settings";
import { formatDateKey, formatDateLong, toIanaTimeZone, type FormatPreferences } from "@/lib/user-settings/format";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getGreetingPeriod(hour: number): string {
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}

function getTodayString(preferences: FormatPreferences): string {
  return formatDateLong(new Date(), preferences, { weekday: true });
}

type DashboardDataResult<T> = {
  data: T;
  unavailable: boolean;
};

function availableDashboardData<T>(data: T): DashboardDataResult<T> {
  return { data, unavailable: false };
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
  const [profileResult, formatPreferences] = await Promise.all([
    withDashboardDataFallback(profileRowsPromise, []),
    getFormatPreferences(),
  ]);
  const profileRows = profileResult.data;
  const displayName = profileRows[0]?.displayName ?? "";
  const firstName = displayName.split(" ")[0] || "there";

  const now = new Date();
  const greeting = getGreetingPeriod(now.getHours());
  const dateString = getTodayString(formatPreferences);

  // ─── Capability-gated count aggregates (all tiers) ───────────────────
  const [openWrrResult, openPickListResult, pendingTransferResult, openInspectionResult, pendingApprovalResult] = await Promise.all([
    hasReceivingAccess ? withDashboardDataFallback(listWrrDocuments(db, { limit: 1, offset: 0, status: "receiving_in_progress" }), { rows: [] as WrrDocumentRow[], total: 0 }) : Promise.resolve(availableDashboardData({ rows: [] as WrrDocumentRow[], total: 0 })),
    hasPickListAccess ? withDashboardDataFallback(listPickLists(db, { limit: 1, offset: 0, status: ["allocated", "for_picking", "pending_dispatch_approval"] }), { rows: [] as PickListRow[], total: 0 }) : Promise.resolve(availableDashboardData({ rows: [] as PickListRow[], total: 0 })),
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

  const quickLinkPermissions = await Promise.all(DASHBOARD_QUICK_LINK_CAPABILITIES.map(async (capability) => ({
    capability,
    authorized: (await requirePermission(resolver, capability)).kind === "authorized",
  })));
  const quickLinks = getDashboardQuickLinks(quickLinkPermissions.filter((entry) => entry.authorized).map((entry) => entry.capability));

  // ─── Weekly/monthly outgoing trend ranges ──────────────────────────────
  // Weekly: last 7 days (inclusive of today). Monthly: month-to-date.
  const weekStart = dashboardDateRangeStart("7d", now, toIanaTimeZone(formatPreferences.timezone))!;
  const monthStart = dashboardDateRangeStart("month_to_date", now, toIanaTimeZone(formatPreferences.timezone))!;

  // ─── Office variant — additional data fetches ─────────────────────────
  // Keep each batch bounded. The dashboard is a wide read surface, but
  // opening every widget query at once can exhaust the small Supabase
  // transaction-pooler allocation during a cold authenticated request.
  // Two bounded batches preserve parallelism without making one page compete
  // with the shell's own authorization/notification reads.
  const [
    dashboardConfigurationResult,
  ] = await Promise.all([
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
  ]);

  const widgetKeys = Object.keys(WIDGET_REGISTRY) as WidgetKey[];
  const widgetCapabilities = getDashboardWidgetCapabilities(widgetKeys);
  const widgetPermissionResults = await Promise.all(widgetCapabilities.map(async (capability) => ({
    capability, allowed: (await requirePermission(resolver, capability)).kind === "authorized",
  })));
  const widgetGrants = new Set(widgetPermissionResults.filter((result) => result.allowed).map((result) => result.capability));
  const allowedWidgetKeys = widgetKeys.filter((key) => canUseDashboardWidget(key, widgetGrants));
  const baseWorkspace = dashboardConfigurationResult.data.workspace ?? upgradeDashboardWorkspace(dashboardConfigurationResult.data.configuration);
  const dashboardWorkspace = restrictDashboardWorkspace(
    upgradeDashboardTemplateLayouts(baseWorkspace, widgetGrants),
    widgetGrants,
  );
  const activeDashboardLayout = dashboardWorkspace.layouts.find((layout) => layout.id === dashboardWorkspace.activeLayoutId)!;
  const dashboardConfiguration = activeDashboardLayout.configuration;
  const configuredWidgets = dashboardConfiguration.widgets;
  const authorizedConfiguredWidgets = configuredWidgets;
  const productivityKeys = new Set<ProductivityWidgetKey>([
    "work-queue", "shift-summary", "actionable-alerts", "period-comparison",
    "inventory-aging", "inspection-queue", "stock-count-progress",
  ]);
  const productivityPromise = (async (): Promise<Record<string, DashboardProductivity>> => {
    const groups = new Map<string, {
      period: "today" | "week";
      range?: { from: string; to: string };
      widgets: DashboardWidget[];
    }>();
    for (const widget of configuredWidgets) {
      if (!productivityKeys.has(widget.widgetKey as ProductivityWidgetKey)) continue;
      const period = widget.settings.period === "week" ? "week" : "today";
      const range = widget.widgetKey === "shift-summary" && widget.settings.period === "custom"
        ? { from: String(widget.settings.from ?? ""), to: String(widget.settings.to ?? "") }
        : undefined;
      const key = JSON.stringify([period, range]);
      const group = groups.get(key) ?? { period, range, widgets: [] };
      group.widgets.push(widget);
      groups.set(key, group);
    }
    const pending = [...groups.values()];
    const data: Record<string, DashboardProductivity> = {};
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(2, pending.length) }, async () => {
      while (next < pending.length) {
        const group = pending[next++];
        const result = await withDashboardDataFallback(
          getDashboardProductivity(resolver, group.period, now, group.range, group.widgets.map((widget) => widget.widgetKey)),
          null as DashboardProductivity | null,
        );
        if (result.data) for (const widget of group.widgets) data[widget.instanceId] = result.data;
      }
    }));
    return data;
  })();
  const requestedFilterFields = new Set(authorizedConfiguredWidgets.flatMap((widget) => WIDGET_FILTER_FIELDS[widget.widgetKey] ?? []));
  if (canCustomizeDashboard) {
    requestedFilterFields.add("locationId");
    requestedFilterFields.add("organizationId");
  }
  const filterOptionsPromise = (async (): Promise<DashboardFilterOptions> => {
    const options: DashboardFilterOptions = { locations: [], organizations: [], canChooseLocation: false, canChooseOrganization: false, locationOptionsUnavailable: false, organizationOptionsUnavailable: false };
    const locationOptionsResult = requestedFilterFields.has("locationId")
      ? await (async () => {
          const permission = await requirePermission(resolver, "locations.read");
          if (permission.kind !== "authorized") return availableDashboardData([] as Array<{ id: string; label: string }>);
          return withDashboardDataFallback(
            db.select({ id: locations.id, label: locations.label }).from(locations).where(and(eq(locations.isActive, true), eq(locations.locationType, "storage"))).limit(500),
            [] as Array<{ id: string; label: string }>,
          );
        })()
      : availableDashboardData([] as Array<{ id: string; label: string }>);
    options.locations = locationOptionsResult.data.filter((row): row is { id: string; label: string } => Boolean(row.label));
    options.locationOptionsUnavailable = locationOptionsResult.unavailable;
    options.canChooseLocation = requestedFilterFields.has("locationId") && !locationOptionsResult.unavailable && (await requirePermission(resolver, "locations.read")).kind === "authorized";

    const partyReadGrants = context.grants.filter((grant) => grant.resource === "parties" && grant.action === "read");
    if (requestedFilterFields.has("organizationId") && partyReadGrants.length > 0) {
      const partyReadIsGlobal = partyReadGrants.some((grant) => grant.scopeKind === "global");
      const scopedPartyIds = partyReadIsGlobal
        ? []
        : await Promise.all(context.partyScopes.map(async (scope) => {
            const result = await requirePermission(resolver, "parties.read", { partyId: scope.partyId, flowType: scope.flowType ?? "trading" });
            return result.kind === "authorized" ? scope.partyId : null;
          }));
      if (partyReadIsGlobal || scopedPartyIds.some(Boolean)) {
        const partyQuery = db.select({ id: parties.id, name: parties.name }).from(parties).where(
          partyReadIsGlobal ? eq(parties.isActive, true) : and(eq(parties.isActive, true), inArray(parties.id, scopedPartyIds.filter((id): id is string => Boolean(id)))),
        ).limit(500);
        const optionsResult = await withDashboardDataFallback(partyQuery, [] as Array<{ id: string; name: string }>);
        options.organizations = optionsResult.data;
        options.canChooseOrganization = !optionsResult.unavailable;
        options.organizationOptionsUnavailable = optionsResult.unavailable;
      }
    }
    return options;
  })();

  const widgetHasFilters = (widget: DashboardWidget) => Object.values(dashboardWidgetFilters(widget)).some((value) => value !== undefined);
  const hasWidget = (...keys: string[]) => configuredWidgets.some((widget) => keys.includes(widget.widgetKey));
  const hasUnfilteredWidget = (...keys: string[]) => configuredWidgets.some((widget) => keys.includes(widget.widgetKey) && !widgetHasFilters(widget));
  const isRecommendedDefaultDashboard = activeDashboardLayout.pinnedWidgetIds.length === 0 &&
    configuredWidgets.length === DEFAULT_DASHBOARD_CONFIGURATION.widgets.length &&
    DEFAULT_DASHBOARD_CONFIGURATION.widgets.every((recommended) => {
      const widget = configuredWidgets.find((candidate) => candidate.instanceId === recommended.instanceId);
      return Boolean(widget && widget.widgetKey === recommended.widgetKey &&
        widget.layout.x === recommended.layout.x && widget.layout.y === recommended.layout.y &&
        widget.layout.w === recommended.layout.w && widget.layout.h === recommended.layout.h);
    });
  const needsRecentReceiving = hasUnfilteredWidget("recent-activity", "recent-receiving");
  const needsRecentOutgoing = hasUnfilteredWidget("recent-activity", "recent-outgoing");
  const needsWeeklyTrend = hasPickListAccess && hasUnfilteredWidget("weekly-outgoing-trend");
  const needsMonthlyOutgoing = hasPickListAccess && hasUnfilteredWidget("outgoing-volume");
  const needsDashboardKpis = hasReportingAccess && !isRecommendedDefaultDashboard && hasWidget("stock-health", "low-stock");
  const needsMonthlyFlow = hasReportingAccess && !isRecommendedDefaultDashboard && hasUnfilteredWidget("movement-trend", "inventory-model-summary");
  const needsLocationOccupancy = hasReportingAccess && !isRecommendedDefaultDashboard && hasUnfilteredWidget("location-occupancy");
  const needsDeliveryPerformance = hasReportingAccess && hasUnfilteredWidget("delivery-performance");
  const needsOverviewCounts = hasReportingAccess && isRecommendedDefaultDashboard;
  const needsOverviewOccupancy = needsOverviewCounts;

  const dashboardDataResultsPromise = Promise.all([
    // Chart and KPI data is loaded only when its widget is in the effective
    // saved configuration. The role check remains independent and server-side.
    needsWeeklyTrend
      ? withDashboardDataFallback(getPickListQtyAndCbmTrend({ startDate: weekStart, endDate: now }, "all", "day"), [])
      : Promise.resolve(availableDashboardData([] as Array<{ period: string; total_qty: string; total_cbm: string }>)),
    needsMonthlyOutgoing
      ? withDashboardDataFallback(getPickListQtyAndCbmTrend({ startDate: monthStart, endDate: now }, "all", "day"), [])
      : Promise.resolve(availableDashboardData([] as Array<{ period: string; total_qty: string; total_cbm: string }>)),
    // Recent Activity feed source — genuinely recency-sorted (createdAt
    // DESC), distinct from the oldest-first action-queue rows above.
    hasReceivingAccess && needsRecentReceiving
      ? withDashboardDataFallback(listRecentWrrDocuments(db, { limit: 5 }), [] as WrrDocumentRow[])
      : Promise.resolve(availableDashboardData([] as WrrDocumentRow[])),
    hasPickListAccess && needsRecentOutgoing
      ? withDashboardDataFallback(listRecentPickLists(db, { limit: 5 }), [] as PickListRow[])
      : Promise.resolve(availableDashboardData([] as PickListRow[])),
    // Real-time WMS Operations Dashboard queries are reporting-scoped. In
    // particular, getDashboardKpis also contains valuation/financial fields;
    // do not query or pass it to users without reporting.read.
    needsDashboardKpis ? withDashboardDataFallback(getDashboardKpis({
      includeFinancial: false,
      includeReceiving: hasReceivingAccess,
      includePickLists: hasPickListAccess,
    }), null) : Promise.resolve(availableDashboardData(null)),
    needsMonthlyFlow ? withDashboardDataFallback(getDashboardMonthlyFlow({ timeZone: toIanaTimeZone(formatPreferences.timezone) }), { all: [], vmi: [], trading: [], supplies: [] }) : Promise.resolve(availableDashboardData({ all: [], vmi: [], trading: [], supplies: [] })),
    needsLocationOccupancy ? withDashboardDataFallback(getDashboardLocationOccupancy(), []) : Promise.resolve(availableDashboardData([])),
    needsDeliveryPerformance ? withDashboardDataFallback(getDashboardDeliveryPerformance({ timeZone: toIanaTimeZone(formatPreferences.timezone) }), {
      chartData: [],
      miniMetrics: { avgLeadTimeHours: 0, firstAttemptDeliveryRatePct: 0, freightDamageClaimsPct: 0, slaTargetPct: 95 },
    }) : Promise.resolve(availableDashboardData({
      chartData: [],
      miniMetrics: { avgLeadTimeHours: 0, firstAttemptDeliveryRatePct: 0, freightDamageClaimsPct: 0, slaTargetPct: 95 },
    })),
    needsOverviewCounts
      ? withDashboardDataFallback(getDashboardDailyMovement(toIanaTimeZone(formatPreferences.timezone)), [] as Array<{ date: string; inbound: number; outbound: number }>)
      : Promise.resolve(availableDashboardData([] as Array<{ date: string; inbound: number; outbound: number }>)),
    needsOverviewCounts
      ? withDashboardDataFallback(getDashboardOverviewCounts(hasReceivingAccess, hasPickListAccess), null)
      : Promise.resolve(availableDashboardData(null)),
    needsOverviewOccupancy
      ? withDashboardDataFallback(getDashboardOverviewOccupancy(), [] as Array<{ name: string; value: number; chartValue?: number; color: string; cbmUsed: number; cbmTotal: number }>)
      : Promise.resolve(availableDashboardData([] as Array<{ name: string; value: number; chartValue?: number; color: string; cbmUsed: number; cbmTotal: number }>)),
  ]);
  const [dashboardDataResults, filterOptions] = await Promise.all([dashboardDataResultsPromise, filterOptionsPromise]);
  const [
    weeklyTrendRowsResult,
    monthlyTrendRowsResult,
    recentWrrRowsResult,
    recentPickListRowsResult,
    dashboardKpisResult,
    dashboardMonthlyFlowResult,
    dashboardLocationOccupancyResult,
    dashboardDeliveryPerformanceResult,
    dashboardDailyMovementResult,
    dashboardOverviewCountsResult,
    dashboardOverviewOccupancyResult,
  ] = dashboardDataResults;

  const weeklyTrendRows = weeklyTrendRowsResult.data;
  const monthlyTrendRows = monthlyTrendRowsResult.data;
  const recentWrrRows = recentWrrRowsResult.data;
  const recentPickListRows = recentPickListRowsResult.data;
  const dashboardKpis = dashboardKpisResult.data;
  const dashboardMonthlyFlow = dashboardMonthlyFlowResult.data;
  const dashboardLocationOccupancy = dashboardLocationOccupancyResult.data;
  const dashboardDeliveryPerformance = dashboardDeliveryPerformanceResult.data;
  const officeDataUnavailable = (needsRecentReceiving && recentWrrRowsResult.unavailable) ||
    (needsRecentOutgoing && recentPickListRowsResult.unavailable) ||
    (needsDashboardKpis && dashboardKpisResult.unavailable) ||
    (needsLocationOccupancy && dashboardLocationOccupancyResult.unavailable);
  const officeQueueDataUnavailable = hasWidget("work-queue") && [
    openWrrResult,
    openPickListResult,
    openInspectionResult,
    pendingApprovalResult,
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

  const filteredWidgetData: Record<string, DashboardWidgetData> = {};
  const filteredWidgets = configuredWidgets.filter(widgetHasFilters);
  const filteredQueryCache = new Map<string, Promise<DashboardDataResult<unknown>>>();
  const loadFilteredQuery = <T,>(key: string, request: () => Promise<T>, fallback: T) => {
    const existing = filteredQueryCache.get(key);
    if (existing) return existing as Promise<DashboardDataResult<T>>;
    const result = withDashboardDataFallback(request(), fallback);
    filteredQueryCache.set(key, result as Promise<DashboardDataResult<unknown>>);
    return result;
  };
  const loadOneFilteredWidget = async (widget: DashboardWidget): Promise<void> => {
    const filters = dashboardWidgetFilters(widget);
    if (
      !isDashboardFilterOptionValid(widget.widgetKey, "locationId", filters.locationId, filterOptions) ||
      !isDashboardFilterOptionValid(widget.widgetKey, "organizationId", filters.organizationId, filterOptions)
    ) {
      filteredWidgetData[widget.instanceId] = {
        unavailable: true,
        unavailableReason:
          (filters.locationId && filterOptions.locationOptionsUnavailable) || (filters.organizationId && filterOptions.organizationOptionsUnavailable)
            ? "filter_options"
            : "filter_scope",
      };
      return;
    }
    const queryKey = (source: string) => `${source}:${JSON.stringify(filters)}`;
    const emptyFlow = { all: [], vmi: [], trading: [], supplies: [] };
    const emptyDelivery = { chartData: [], miniMetrics: { avgLeadTimeHours: 0, firstAttemptDeliveryRatePct: 0, freightDamageClaimsPct: 0, slaTargetPct: 95 } };
    switch (widget.widgetKey) {
      case "movement-trend":
      case "inventory-model-summary": {
        if (!hasReportingAccess) return;
        const result = await loadFilteredQuery(queryKey("movement"), () => getDashboardMonthlyFlow({ ...filters, timeZone: toIanaTimeZone(formatPreferences.timezone) }), emptyFlow);
        filteredWidgetData[widget.instanceId] = { flowData: result.data as typeof emptyFlow, unavailable: result.unavailable };
        return;
      }
      case "location-occupancy": {
        if (!hasReportingAccess) return;
        const result = await loadFilteredQuery(queryKey("occupancy"), () => getDashboardLocationOccupancy(filters), []);
        filteredWidgetData[widget.instanceId] = { occupancyData: result.data as Awaited<ReturnType<typeof getDashboardLocationOccupancy>>, unavailable: result.unavailable };
        return;
      }
      case "delivery-performance": {
        if (!hasReportingAccess) return;
        const result = await loadFilteredQuery(queryKey("delivery"), () => getDashboardDeliveryPerformance({ ...filters, timeZone: toIanaTimeZone(formatPreferences.timezone) }), emptyDelivery);
        filteredWidgetData[widget.instanceId] = { deliveryPerformance: result.data as typeof emptyDelivery, unavailable: result.unavailable };
        return;
      }
      case "weekly-outgoing-trend":
      case "outgoing-volume": {
        if (!hasPickListAccess) return;
        const defaultStart = widget.widgetKey === "weekly-outgoing-trend" ? weekStart : monthStart;
        const startDate = dashboardDateRangeStart(filters.dateRange, now, toIanaTimeZone(formatPreferences.timezone)) ?? defaultStart;
        const flow = filters.inventoryModel ?? "all";
        const requestFilters = { locationId: filters.locationId, organizationId: filters.organizationId };
        const result = await loadFilteredQuery(queryKey(widget.widgetKey), () => getPickListQtyAndCbmTrend({ startDate, endDate: now }, flow, "day", undefined, requestFilters), [] as Array<{ period: string | Date; total_qty: string; total_cbm: string }>);
        const rows = result.data as Array<{ period: string | Date; total_qty: string; total_cbm: string }>;
        const trend = rows.map((row) => ({ period: safeDateLabel(row.period, { month: "short", day: "numeric" }), qty: toNumber(row.total_qty), cbm: toNumber(row.total_cbm) }));
        filteredWidgetData[widget.instanceId] = widget.widgetKey === "weekly-outgoing-trend"
          ? { weeklyTrendData: trend, unavailable: result.unavailable }
          : { monthlyOutgoingQty: rows.reduce((sum, row) => sum + toNumber(row.total_qty), 0), unavailable: result.unavailable };
        return;
      }
      case "recent-receiving": {
        if (!hasReceivingAccess) return;
        const result = await loadFilteredQuery(queryKey("recent-receiving"), () => listRecentWrrDocuments(db, { ...filters, timeZone: toIanaTimeZone(formatPreferences.timezone), limit: filters.recordLimit ?? 5 }), [] as WrrDocumentRow[]);
        filteredWidgetData[widget.instanceId] = { recentActivity: result.data.map((row) => ({ id: `wrr-${row.id}`, description: `Receiving in progress: ${row.wrrNumber}${row.vendorPartyName ? ` from ${row.vendorPartyName}` : ""}`, timestamp: safeIsoString(row.createdAt) })), unavailable: result.unavailable };
        return;
      }
      case "recent-outgoing": {
        if (!hasPickListAccess) return;
        const result = await loadFilteredQuery(queryKey("recent-outgoing"), () => listRecentPickLists(db, { ...filters, timeZone: toIanaTimeZone(formatPreferences.timezone), limit: filters.recordLimit ?? 5 }), [] as PickListRow[]);
        filteredWidgetData[widget.instanceId] = { recentActivity: result.data.map((row) => ({ id: `pl-${row.id}`, description: `Pick List allocated: ${row.pickListNumber}`, timestamp: safeIsoString(row.createdAt) })), unavailable: result.unavailable };
        return;
      }
      case "recent-activity": {
        const sources: Promise<DashboardDataResult<RecentActivityItem[]>>[] = [];
        if (hasReceivingAccess) sources.push(loadFilteredQuery(queryKey("recent-receiving"), () => listRecentWrrDocuments(db, { ...filters, timeZone: toIanaTimeZone(formatPreferences.timezone), limit: filters.recordLimit ?? 5 }), [] as WrrDocumentRow[]).then((result) => ({ data: result.data.map((row) => ({ id: `wrr-${row.id}`, description: `Receiving in progress: ${row.wrrNumber}${row.vendorPartyName ? ` from ${row.vendorPartyName}` : ""}`, timestamp: safeIsoString(row.createdAt) })), unavailable: result.unavailable })));
        if (hasPickListAccess) sources.push(loadFilteredQuery(queryKey("recent-outgoing"), () => listRecentPickLists(db, { ...filters, timeZone: toIanaTimeZone(formatPreferences.timezone), limit: filters.recordLimit ?? 5 }), [] as PickListRow[]).then((result) => ({ data: result.data.map((row) => ({ id: `pl-${row.id}`, description: `Pick List allocated: ${row.pickListNumber}`, timestamp: safeIsoString(row.createdAt) })), unavailable: result.unavailable })));
        const results = await Promise.all(sources);
        filteredWidgetData[widget.instanceId] = {
          recentActivity: results.flatMap((result) => result.data).sort((a, b) => filters.sortOrder === "oldest" ? ((a.timestamp ?? "") > (b.timestamp ?? "") ? 1 : -1) : ((a.timestamp ?? "") < (b.timestamp ?? "") ? 1 : -1)).slice(0, filters.recordLimit ?? 5),
          unavailable: results.some((result) => result.unavailable),
        };
      }
    }
  };
  let nextFilteredWidgetIndex = 0;
  await Promise.all(Array.from({ length: Math.min(4, filteredWidgets.length) }, async () => {
    while (nextFilteredWidgetIndex < filteredWidgets.length) {
      const widget = filteredWidgets[nextFilteredWidgetIndex++];
      await loadOneFilteredWidget(widget);
    }
  }));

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

  // Recent Activity feed (R11.3) — built from bounded, recency-sorted
  // listRecentWrrDocuments/listRecentPickLists results.
  //
  // Keep recency independent from queue state. New records may still be open;
  // excluding them here made the recent widgets appear empty during busy
  // periods even though matching records existed.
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
    .sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1))
    .slice(0, 5);

  // "office" and "party" tiers both receive the office content shape.
  return (
    <OfficeLanding
      firstName={firstName}
      initialTimestamp={now.toISOString()}
      dateString={dateString}
      openWrrs={openWrrs}
      openPickLists={openPickLists}
      pendingTransfers={pendingTransfers}
      openInspections={openInspections}
      pendingApprovals={pendingApprovals}
      hasReceivingAccess={hasReceivingAccess}
      quickJumpAction={hasReceivingAccess ? handleQuickJump : undefined}
      hasPickListAccess={hasPickListAccess}
      hasTransferAccess={hasTransferAccess}
      hasInspectionAccess={hasInspectionAccess}
      hasApprovalAccess={hasApprovalAccess}
      hasReportingAccess={hasReportingAccess}
      inventoryPreview={[]}
      recentActivity={recentActivity}
      weeklyTrend={weeklyTrend}
      monthlyOutgoingQty={monthlyOutgoingQty}
      monthlyTrend={monthlyTrend}
      dashboardKpis={dashboardKpisResult.unavailable ? undefined : dashboardKpis ?? undefined}
      dashboardMonthlyFlow={dashboardMonthlyFlowResult.unavailable ? undefined : dashboardMonthlyFlow}
      dashboardDailyMovement={dashboardDailyMovementResult.unavailable ? undefined : dashboardDailyMovementResult.data}
      dashboardOverviewCounts={dashboardOverviewCountsResult.unavailable ? undefined : dashboardOverviewCountsResult.data ?? undefined}
      dashboardOverviewOccupancy={dashboardOverviewOccupancyResult.unavailable ? undefined : dashboardOverviewOccupancyResult.data}
      dashboardTodayDateKey={formatDateKey(now, formatPreferences)}
      dashboardLocationOccupancy={dashboardLocationOccupancyResult.unavailable ? undefined : dashboardLocationOccupancy}
      dashboardDeliveryPerformance={dashboardDeliveryPerformanceResult.unavailable ? undefined : dashboardDeliveryPerformance}
      dashboardUnavailableWidgets={{
        deliveryPerformance: dashboardDeliveryPerformanceResult.unavailable,
        recentReceiving: recentWrrRowsResult.unavailable,
        recentOutgoing: recentPickListRowsResult.unavailable,
        recentActivity: recentWrrRowsResult.unavailable || recentPickListRowsResult.unavailable,
      }}
      dashboardFilterOptions={filterOptions}
      quickLinks={quickLinks}
      dashboardWidgetData={filteredWidgetData}
      dashboardConfiguration={dashboardConfiguration}
      dashboardWorkspace={dashboardWorkspace}
      allowedWidgetKeys={allowedWidgetKeys}
      productivityData={await productivityPromise}
      dashboardConfigurationUpdatedAt={dashboardConfigurationResult.data.updatedAt}
      canCustomizeDashboard={canCustomizeDashboard}
      dataUnavailable={officeQueueDataUnavailable || officeDataUnavailable}
    />
  );
}

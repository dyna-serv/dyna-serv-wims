// lib/db/queries/dashboard.ts
//
// Real-time operations telemetry, inventory valuation, flow movement, and heatmap analytics
// backing the Operations Dashboard (/dashboard).

import { and, gte, inArray, lt, or, sql, eq, ilike } from "drizzle-orm";
import { displayLocationLabel } from "@/lib/location-map/label";
import { db } from "@/lib/db/client";
import { lots } from "@/lib/db/schema/lots";
import { lotLocationBalances } from "@/lib/db/schema/lot_location_balances";
import { items } from "@/lib/db/schema/items";
import { locations } from "@/lib/db/schema/locations";
import { parties } from "@/lib/db/schema/parties";
import { inventoryTransactions } from "@/lib/db/schema/transactions";
import { pickLists, pickListItems } from "@/lib/db/schema/pick_lists";
import { pallets } from "@/lib/db/schema/pallets";
import { palletContents } from "@/lib/db/schema/mixed_pallet_receiving";
import { wrrDocuments, wrrInspectionLogs } from "@/lib/db/schema/wrr";
import { vmiContractTerms, vmiBillingPeriods } from "@/lib/db/schema/vmi_billing";
import { tradingPolicies } from "@/lib/db/schema/trading_pricing";
import { getInventoryPositionSummary } from "@/lib/db/queries/inventory";
import { dashboardDateRangeStart, dashboardLast12MonthsStart, type DashboardWidgetFilters } from "@/lib/dashboard/filters";
import type {
  DashboardKpiData,
  DailyMovementDatum,
  DashboardOverviewCounts,
  MonthlyFlowDatum,
  DeliveryPerformanceDatum,
  DeliveryPerformanceMiniMetrics,
  LocationOccupancyDatum,
  HeatmapCellDatum,
  MasterInventoryItem,
  FlowTypeFilter,
} from "@/components/dashboard/types";

/**
 * 1. Live Dashboard KPIs & Financial / Stock Telemetry
 */
export async function getDashboardKpis(options: { includeFinancial?: boolean; includeReceiving?: boolean; includePickLists?: boolean } = {}): Promise<DashboardKpiData> {
  try {
    const includeFinancial = options.includeFinancial ?? true;
    const includeReceiving = options.includeReceiving ?? true;
    const includePickLists = options.includePickLists ?? true;
    const comparisonEnd = new Date();
    const currentStart = new Date(comparisonEnd.valueOf() - 7 * 86_400_000);
    const previousStart = new Date(comparisonEnd.valueOf() - 14 * 86_400_000);
    const [
      inventoryPosition,
      movementRows,
      valuationRows,
      [wrrPendingRow],
      [pickActiveRow],
      [qcPendingRow],
      lowStockRows,
      [heldLotsRow],
      [qcInspectionStats],
      [vmiAvgRateRow],
      [tradingMarginAgg],
      [pendingBillingAgg],
    ] = await Promise.all([
      getInventoryPositionSummary(db),
      db.select({
      flowType: inventoryTransactions.flowType,
      currentInbound: sql<number>`coalesce(sum(case when ${inventoryTransactions.createdAt} >= ${currentStart} and ${inventoryTransactions.movementType} = 'receiving' then ${inventoryTransactions.qty} else 0 end), 0)::int`,
      previousInbound: sql<number>`coalesce(sum(case when ${inventoryTransactions.createdAt} < ${currentStart} and ${inventoryTransactions.movementType} = 'receiving' then ${inventoryTransactions.qty} else 0 end), 0)::int`,
      currentOutbound: sql<number>`coalesce(sum(case when ${inventoryTransactions.createdAt} >= ${currentStart} and ${inventoryTransactions.movementType} = 'pick' then ${inventoryTransactions.qty} else 0 end), 0)::int`,
      previousOutbound: sql<number>`coalesce(sum(case when ${inventoryTransactions.createdAt} < ${currentStart} and ${inventoryTransactions.movementType} = 'pick' then ${inventoryTransactions.qty} else 0 end), 0)::int`,
    }).from(inventoryTransactions).where(and(
      gte(inventoryTransactions.createdAt, previousStart),
      lt(inventoryTransactions.createdAt, comparisonEnd),
      eq(inventoryTransactions.originType, "operational"),
      inArray(inventoryTransactions.movementType, ["receiving", "pick"]),
      )).groupBy(inventoryTransactions.flowType),
      includeFinancial ? db
        .select({
          flowType: lots.flowType,
          totalValue: sql<string>`coalesce(sum(case when ${lotLocationBalances.qtyRemaining} > 0 then (${lotLocationBalances.qtyRemaining} - ${lotLocationBalances.qtyCommitted}) * coalesce(${lots.unitCost}, ${items.buyingPrice}, 0) else 0 end), 0)`,
        })
        .from(lots)
        .leftJoin(lotLocationBalances, eq(lots.id, lotLocationBalances.lotId))
        .leftJoin(items, eq(lots.itemId, items.id))
        .groupBy(lots.flowType) : Promise.resolve([]),
      includeReceiving ? db.select({ count: sql<number>`count(*)::int` }).from(wrrDocuments)
        .where(inArray(wrrDocuments.status, ["staged_pending_arrival", "receiving_in_progress"])) : Promise.resolve([]),
      includePickLists ? db.select({ count: sql<number>`count(*)::int` }).from(pickLists)
        .where(inArray(pickLists.status, ["allocated", "picked"])) : Promise.resolve([]),
      db.select({ count: sql<number>`count(*)::int` }).from(lots)
        .where(inArray(lots.status, ["staged", "quarantined"])),
      db.select({ itemId: items.id }).from(items)
        .leftJoin(lots, eq(items.id, lots.itemId))
        .leftJoin(lotLocationBalances, eq(lots.id, lotLocationBalances.lotId))
        .where(sql`${items.minReorderLevel} > 0`)
        .groupBy(items.id, items.minReorderLevel)
        .having(sql`coalesce(sum(case when ${lots.status} = 'available' then ${lotLocationBalances.qtyRemaining} - ${lotLocationBalances.qtyCommitted} else 0 end), 0) <= ${items.minReorderLevel}`),
      db.select({ count: sql<number>`count(*)::int` }).from(lots)
        .where(inArray(lots.status, ["quarantined"])),
      db.select({
        total: sql<number>`count(*)::int`,
        passed: sql<number>`count(case when ${wrrInspectionLogs.conformanceStatus} = 'conformance' then 1 end)::int`,
      }).from(wrrInspectionLogs),
      includeFinancial ? db.select({
        avgRate: sql<string>`coalesce(avg(${vmiContractTerms.storageRatePerCbmDay}), 0)`,
        clientCount: sql<number>`count(distinct ${vmiContractTerms.partyId})::int`,
      }).from(vmiContractTerms).where(eq(vmiContractTerms.isActive, true)) : Promise.resolve([]),
      includeFinancial ? db.select({ avgTarget: sql<string>`coalesce(avg(${tradingPolicies.marginValue}), 0)` })
        .from(tradingPolicies) : Promise.resolve([]),
      includeFinancial ? db.select({
        totalAmount: sql<string>`coalesce(sum(${vmiBillingPeriods.billingStatementTotalUsd}), 0)`,
        openCount: sql<number>`count(case when ${vmiBillingPeriods.status} = 'draft' then 1 end)::int`,
      }).from(vmiBillingPeriods) : Promise.resolve([]),
    ]);
    const periodComparison = (current: number, previous: number) => ({
      current,
      previous,
      percentChange: previous > 0 ? Number((((current - previous) / previous) * 100).toFixed(1)) : null,
      currentLabel: "Last 7 days",
      previousLabel: "Previous 7 days",
    });
    const flowMovement = {
      vmi: { currentInbound: 0, previousInbound: 0, currentOutbound: 0, previousOutbound: 0 },
      trading: { currentInbound: 0, previousInbound: 0, currentOutbound: 0, previousOutbound: 0 },
      supplies: { currentInbound: 0, previousInbound: 0, currentOutbound: 0, previousOutbound: 0 },
    };
    for (const row of movementRows) {
      const flowType = row.flowType as keyof typeof flowMovement;
      flowMovement[flowType] = {
        currentInbound: row.currentInbound,
        previousInbound: row.previousInbound,
        currentOutbound: row.currentOutbound,
        previousOutbound: row.previousOutbound,
      };
    }
    const allMovement = Object.values(flowMovement).reduce((all, flow) => ({
      currentInbound: all.currentInbound + flow.currentInbound,
      previousInbound: all.previousInbound + flow.previousInbound,
      currentOutbound: all.currentOutbound + flow.currentOutbound,
      previousOutbound: all.previousOutbound + flow.previousOutbound,
    }), { currentInbound: 0, previousInbound: 0, currentOutbound: 0, previousOutbound: 0 });
    const movementComparisonEntries: Array<[string, typeof allMovement]> = [["all", allMovement]];
    for (const flow of ["vmi", "trading", "supplies"] as const) {
      movementComparisonEntries.push([flow, flowMovement[flow]]);
    }
    const movementComparison = Object.fromEntries(movementComparisonEntries.map(([flow, values]) => {
      const inbound = periodComparison(values.currentInbound, values.previousInbound);
      const outbound = periodComparison(values.currentOutbound, values.previousOutbound);
      return [flow, { inbound, outbound, total: periodComparison(inbound.current + outbound.current, inbound.previous + outbound.previous) }];
    })) as DashboardKpiData["movementComparison"];
    // A. Valuation (Lots available quantity * items unit/buying price grouped by flow type)
    let vmiValuation = 0;
    let tradingValuation = 0;
    for (const row of valuationRows) {
      const val = parseFloat(row.totalValue) || 0;
      if (row.flowType === "vmi") vmiValuation += val;
      if (row.flowType === "trading") tradingValuation += val;
    }
    const totalValuation = vmiValuation + tradingValuation;

    // B. Floor Queues
    const passRate =
      qcInspectionStats && qcInspectionStats.total > 0
        ? Number(((qcInspectionStats.passed / qcInspectionStats.total) * 100).toFixed(1))
        : 0;

    // D. Financial Summary
    return {
      movementComparison,
      valuation: {
        total: totalValuation,
        trendPct: 0,
        trendDirection: "flat" as const,
        vmiAmount: vmiValuation,
        tradingAmount: tradingValuation,
      },
      floorQueues: {
        pendingReceivingWrrs: wrrPendingRow?.count ?? 0,
        activePickLists: pickActiveRow?.count ?? 0,
        pendingQcInspections: qcPendingRow?.count ?? 0,
      },
      stockHealth: {
        lowStockCount: lowStockRows.length,
        heldLotsCount: heldLotsRow?.count ?? 0,
        qcPassRatePct: passRate,
      },
      financialSummary: {
        vmiDailyCbmRate: parseFloat(vmiAvgRateRow?.avgRate || "0"),
        vmiClientCount: vmiAvgRateRow?.clientCount || 0,
        tradingMarginPct: 0,
        tradingMarginTargetPct: parseFloat(tradingMarginAgg?.avgTarget || "0"),
        pendingBillingAmount: parseFloat(pendingBillingAgg?.totalAmount || "0"),
        pendingInvoicesCount: pendingBillingAgg?.openCount || 0,
      },
      inventoryPosition,
    };
  } catch (error) {
    console.error("Error fetching dashboard KPIs:", error);
    throw error;
  }
}

/** Narrow lower-dashboard counts. This read is intentionally isolated from the
 * existing KPI and Current Work query so failures cannot change protected UI. */
export async function getDashboardOverviewCounts(includeReceiving: boolean, includePickLists: boolean): Promise<DashboardOverviewCounts> {
  const [inventoryPosition, [pendingReceivingRow], [activePalletCountRow], [pendingDispatchRow]] = await Promise.all([
    getInventoryPositionSummary(db),
    includeReceiving ? db.select({ count: sql<number>`count(*)::int` }).from(wrrDocuments)
      .where(inArray(wrrDocuments.status, ["staged_pending_arrival", "receiving_in_progress"])) : Promise.resolve([]),
    db.select({ count: sql<number>`count(distinct ${pallets.id})::int` })
      .from(pallets)
      .innerJoin(palletContents, eq(palletContents.palletId, pallets.id))
      .where(and(
        eq(pallets.status, "active"),
        sql`${palletContents.remainingCartonCount} > 0`,
      )),
    includePickLists ? db.select({ count: sql<number>`count(*)::int` }).from(pickLists)
      .where(and(
        eq(pickLists.status, "for_dispatch"),
        sql`${pickLists.deletedAt} IS NULL`,
      )) : Promise.resolve([]),
  ]);
  return {
    availableCartons: inventoryPosition.totalBoxes,
    pendingReceivingWrrs: includeReceiving ? pendingReceivingRow?.count ?? 0 : null,
    activePallets: activePalletCountRow?.count ?? 0,
    pendingDispatchPickLists: includePickLists ? pendingDispatchRow?.count ?? 0 : null,
  };
}

/** Strict lower-overview occupancy read; never fills missing item volume with an estimate. */
export async function getDashboardOverviewOccupancy(): Promise<LocationOccupancyDatum[]> {
  const visibleRacks = ["A", "B", "C", "D", "E", "F", "G", "H", "I"];
  const [locationRows, usedRows] = await Promise.all([
    db.select({ id: locations.id, rack: locations.rack, capacityCbm: locations.maxCbmCapacity })
      .from(locations)
      .where(and(eq(locations.isActive, true), eq(locations.locationType, "storage"), inArray(locations.rack, visibleRacks))),
    db.select({
      locationId: lotLocationBalances.locationId,
      usedCbm: sql<string>`coalesce(sum(case when ${lotLocationBalances.qtyRemaining} > 0 and ${items.spq} > 0 and ${items.volumeCbm} is not null then (${lotLocationBalances.qtyRemaining}::numeric / ${items.spq}) * ${items.volumeCbm} else 0 end), 0)`,
      missingVolumeCount: sql<number>`count(*) filter (where ${lotLocationBalances.qtyRemaining} > 0 and (${items.spq} <= 0 or ${items.volumeCbm} is null))::int`,
    })
      .from(lotLocationBalances)
      .innerJoin(lots, eq(lotLocationBalances.lotId, lots.id))
      .innerJoin(items, eq(lots.itemId, items.id))
      .innerJoin(locations, eq(lotLocationBalances.locationId, locations.id))
      .where(and(eq(locations.isActive, true), eq(locations.locationType, "storage"), inArray(locations.rack, visibleRacks)))
      .groupBy(lotLocationBalances.locationId),
  ]);

  if (usedRows.some((row) => row.missingVolumeCount > 0)) {
    throw new Error("Location capacity cannot be measured because stock dimensions are incomplete.");
  }

  const usedByLocation = new Map(usedRows.map((row) => [row.locationId, Number(row.usedCbm) || 0]));
  const racks = new Map<string, { used: number; capacity: number; configuredLocationCount: number; unconfiguredLocationCount: number }>();
  for (const location of locationRows) {
    const rack = location.rack;
    if (!rack) continue;
    const totals = racks.get(rack) ?? { used: 0, capacity: 0, configuredLocationCount: 0, unconfiguredLocationCount: 0 };
    totals.used += usedByLocation.get(location.id) ?? 0;
    // Legacy 9999.9999 values mean capacity was not configured. This sentinel
    // is documented by the receiving capacity warning and must not inflate
    // the warehouse's actual configured capacity.
    const configuredCapacity = Number(location.capacityCbm ?? 0) || 0;
    if (configuredCapacity > 0 && configuredCapacity !== 9999.9999) {
      totals.capacity += configuredCapacity;
      totals.configuredLocationCount += 1;
    } else {
      totals.unconfiguredLocationCount += 1;
    }
    racks.set(rack, totals);
  }

  return [...racks.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([rack, totals]) => ({
    name: `Rack ${rack}`,
    value: totals.capacity > 0 ? Math.min(100, Number(((totals.used / totals.capacity) * 100).toFixed(2))) : 0,
    chartValue: totals.used,
    color: "var(--color-brand-navy)",
    cbmUsed: Number(totals.used.toFixed(4)),
    cbmTotal: Number(totals.capacity.toFixed(4)),
    configuredLocationCount: totals.configuredLocationCount,
    unconfiguredLocationCount: totals.unconfiguredLocationCount,
    averageLocationCapacityCbm: totals.configuredLocationCount > 0
      ? Number((totals.capacity / totals.configuredLocationCount).toFixed(4))
      : undefined,
  }));
}

/** Daily completed operational receiving/dispatch quantities for the current quarter. */
export async function getDashboardDailyMovement(timeZone = "UTC"): Promise<DailyMovementDatum[]> {
  const startDate = new Date(dashboardDateRangeStart("90d", new Date(), timeZone)!.valueOf() - 14 * 86_400_000);
  const dayBucket = sql`date_trunc('day', ${inventoryTransactions.createdAt} AT TIME ZONE ${timeZone})`;
  const rows = await db
    .select({
      date: sql<string>`to_char(${dayBucket}, 'YYYY-MM-DD')`,
      inbound: sql<number>`coalesce(sum(case when ${inventoryTransactions.movementType} = 'receiving' then ${inventoryTransactions.qty} else 0 end), 0)::int`,
      outbound: sql<number>`coalesce(sum(case when ${inventoryTransactions.movementType} = 'pick' then ${inventoryTransactions.qty} else 0 end), 0)::int`,
    })
    .from(inventoryTransactions)
    .where(and(
      gte(inventoryTransactions.createdAt, startDate),
      eq(inventoryTransactions.originType, "operational"),
      inArray(inventoryTransactions.movementType, ["receiving", "pick"]),
    ))
    .groupBy(dayBucket)
    .orderBy(dayBucket);

  return rows.map((row) => ({
    date: row.date,
    inbound: row.inbound,
    outbound: row.outbound,
  }));
}

/**
 * 2. Live Monthly Flow Movement Aggregated from inventory_transactions
 */
export async function getDashboardMonthlyFlow(filters: DashboardWidgetFilters = {}): Promise<Record<string, MonthlyFlowDatum[]>> {
  try {
    const startDate = dashboardDateRangeStart(filters.dateRange, new Date(), filters.timeZone) ?? dashboardLast12MonthsStart(new Date(), filters.timeZone);
    const conditions = [];
    conditions.push(gte(inventoryTransactions.createdAt, startDate));
    conditions.push(inArray(inventoryTransactions.movementType, ["receiving", "pick"]));
    if (filters.inventoryModel && filters.inventoryModel !== "all") conditions.push(eq(inventoryTransactions.flowType, filters.inventoryModel));
    if (filters.locationId) conditions.push(or(eq(inventoryTransactions.fromLocationId, filters.locationId), eq(inventoryTransactions.toLocationId, filters.locationId))!);
    if (filters.organizationId) conditions.push(eq(lots.ownerPartyId, filters.organizationId));
    const monthBucket = sql`date_trunc('month', (${inventoryTransactions.createdAt} AT TIME ZONE 'UTC') AT TIME ZONE ${filters.timeZone ?? "UTC"})`;
    const rawMovements = await db
      .select({
        monthStr: sql<string>`to_char(${monthBucket}, 'Mon YYYY')`,
        flowType: inventoryTransactions.flowType,
        inboundQty: sql<number>`coalesce(sum(case when ${inventoryTransactions.movementType} = 'receiving' then ${inventoryTransactions.qty} else 0 end), 0)::int`,
        outboundQty: sql<number>`coalesce(sum(case when ${inventoryTransactions.movementType} = 'pick' then ${inventoryTransactions.qty} else 0 end), 0)::int`,
      })
      .from(inventoryTransactions)
      .innerJoin(lots, eq(inventoryTransactions.lotId, lots.id))
      .where(conditions.length ? and(...conditions) : undefined)
      .groupBy(
        sql`1`,
        inventoryTransactions.flowType
      )
      .orderBy(sql`min(${inventoryTransactions.createdAt})`);

    const months = Array.from(new Set(rawMovements.map((row) => row.monthStr)));
    const flowResult: Record<string, MonthlyFlowDatum[]> = {
      all: [],
      vmi: [],
      trading: [],
      supplies: [],
    };

    // Baseline structure with real 0 starting counts
    const baselineMap: Record<string, { all: MonthlyFlowDatum; vmi: MonthlyFlowDatum; trading: MonthlyFlowDatum; supplies: MonthlyFlowDatum }> = {};
    for (const m of months) {
      baselineMap[m] = {
        all: { month: m, inbound: 0, outbound: 0, flowType: "all" },
        vmi: { month: m, inbound: 0, outbound: 0, flowType: "vmi" },
        trading: { month: m, inbound: 0, outbound: 0, flowType: "trading" },
        supplies: { month: m, inbound: 0, outbound: 0, flowType: "supplies" },
      };
    }

    for (const r of rawMovements) {
      const m = r.monthStr;
      if (baselineMap[m]) {
        const ft = r.flowType as "vmi" | "trading" | "supplies";
        if (baselineMap[m][ft]) {
          baselineMap[m][ft].inbound += r.inboundQty;
          baselineMap[m][ft].outbound += r.outboundQty;
          baselineMap[m].all.inbound += r.inboundQty;
          baselineMap[m].all.outbound += r.outboundQty;
        }
      }
    }

    for (const m of months) {
      flowResult.all.push(baselineMap[m].all);
      flowResult.vmi.push(baselineMap[m].vmi);
      flowResult.trading.push(baselineMap[m].trading);
      flowResult.supplies.push(baselineMap[m].supplies);
    }

    return flowResult;
  } catch (error) {
    console.error("Error fetching dashboard monthly flow:", error);
    throw error;
  }
}

/**
 * 3. Live Location Occupancy & Zone CBM Distribution
 */
export async function getDashboardLocationOccupancy(filters: DashboardWidgetFilters = {}): Promise<LocationOccupancyDatum[]> {
  try {
    // Aggregate capacities independently from balances. Joining locations to
    // lot_location_balances before summing capacity multiplies each location's
    // capacity once per balance row, making occupancy look effectively empty.
    const [locationRows, usedRows] = await Promise.all([
      db
        .select({
          id: locations.id,
          zone: locations.zone,
          totalCapacityCbm: locations.maxCbmCapacity,
        })
        .from(locations)
        .where(and(eq(locations.isActive, true), eq(locations.locationType, "storage"), ...(filters.locationId ? [eq(locations.id, filters.locationId)] : []))),
      db
        .select({
          locationId: lotLocationBalances.locationId,
          usedCbm: sql<string>`coalesce(sum(case when ${lotLocationBalances.qtyRemaining} > 0 then ((${lotLocationBalances.qtyRemaining}::numeric / nullif(${items.spq}, 0)) * coalesce(${items.volumeCbm}, 0.05)) else 0 end), 0)`,
        })
        .from(lotLocationBalances)
        .leftJoin(lots, eq(lotLocationBalances.lotId, lots.id))
        .leftJoin(items, eq(lots.itemId, items.id))
        .where(and(
          ...(filters.locationId ? [eq(lotLocationBalances.locationId, filters.locationId)] : []),
          ...(filters.organizationId ? [eq(lots.ownerPartyId, filters.organizationId)] : []),
          ...(filters.inventoryModel && filters.inventoryModel !== "all" ? [eq(lots.flowType, filters.inventoryModel)] : []),
        ))
        .groupBy(lotLocationBalances.locationId),
    ]);

    const usedByLocation = new Map(
      usedRows.map((row) => [row.locationId, parseFloat(row.usedCbm) || 0]),
    );
    const zoneTotals = new Map<string, { total: number; used: number }>();

    for (const location of locationRows) {
      const current = zoneTotals.get(location.zone) ?? { total: 0, used: 0 };
      current.total += parseFloat(location.totalCapacityCbm ?? "0") || 0;
      current.used += usedByLocation.get(location.id) ?? 0;
      zoneTotals.set(location.zone, current);
    }

    const zoneRows = Array.from(zoneTotals, ([zone, totals]) => ({
      zone,
      totalCapacityCbm: totals.total,
      usedCbm: totals.used,
    }));

    const colors = ["#002B49", "#00A8B5", "#2563EB", "#F59E0B", "#10B981", "#8B5CF6"];

    if (zoneRows.length > 0) {
      return zoneRows.map((z, idx) => {
        const total = z.totalCapacityCbm || 0;
        const used = z.usedCbm || 0;
        const pct = total > 0 ? Math.min(100, Number(((used / total) * 100).toFixed(2))) : 0;
        return {
          name: z.zone.startsWith("Zone") ? z.zone : `Zone ${z.zone}`,
          value: pct,
          chartValue: used,
          color: colors[idx % colors.length],
          cbmUsed: Math.round(used),
          cbmTotal: Math.round(total),
        };
      });
    }

    return [];
  } catch (error) {
    console.error("Error fetching location occupancy:", error);
    throw error;
  }
}

/**
 * 4. Live Delivery OTIF & Fulfillment Performance
 */
export async function getDashboardDeliveryPerformance(filters: DashboardWidgetFilters = {}): Promise<{
  chartData: DeliveryPerformanceDatum[];
  miniMetrics: DeliveryPerformanceMiniMetrics;
}> {
  try {
    const monthBucket = sql`date_trunc('month', (${pickLists.createdAt} AT TIME ZONE 'UTC') AT TIME ZONE ${filters.timeZone ?? "UTC"})`;
    const startDate = dashboardDateRangeStart(filters.dateRange, new Date(), filters.timeZone) ?? dashboardLast12MonthsStart(new Date(), filters.timeZone);
    const deliveryConditions = [];
    deliveryConditions.push(gte(pickLists.createdAt, startDate));
    deliveryConditions.push(eq(pickLists.status, "dispatched"));
    if (filters.organizationId) deliveryConditions.push(eq(pickLists.customerPartyId, filters.organizationId));
    if (filters.inventoryModel && filters.inventoryModel !== "all") deliveryConditions.push(eq(pickLists.flowType, filters.inventoryModel));
    if (filters.locationId) deliveryConditions.push(sql`${pickLists.id} in (select ${pickListItems.pickListId} from ${pickListItems} where ${pickListItems.locationId} = ${filters.locationId} and ${pickListItems.supersededAt} is null)`);
    const rawDelivery = await db
      .select({
        monthStr: sql<string>`to_char(${monthBucket}, 'Mon YYYY')`,
        totalPicks: sql<number>`count(*)::int`,
        conformingPicks: sql<number>`count(case when ${pickLists.deliveryReceiptStatus} = 'uploaded' or ${pickLists.deliveryReceiptPath} is not null then 1 end)::int`,
      })
      .from(pickLists)
      .where(deliveryConditions.length ? and(...deliveryConditions) : undefined)
      .groupBy(sql`1`)
      .orderBy(sql`min(${pickLists.createdAt})`);

    const chartData: DeliveryPerformanceDatum[] = rawDelivery.map((found) => {
      const conformance = found.totalPicks > 0 ? (found.conformingPicks / found.totalPicks) * 100 : 0;
      return {
        month: found.monthStr,
        conformanceRate: Number(conformance.toFixed(1)),
      };
    });

    return {
      chartData,
      miniMetrics: {
        slaTargetPct: 98.0,
      },
    };
  } catch (error) {
    console.error("Error fetching delivery performance:", error);
    throw error;
  }
}

/**
 * 5. Live monthly Bin Activity Heatmap & Interactive Audit Drawer Data
 */
export async function getDashboardHeatmapData(
  requestedMonth?: { year: number; month: number },
): Promise<HeatmapCellDatum[][]> {
  try {
    const now = new Date();
    const year = Number.isInteger(requestedMonth?.year) ? requestedMonth!.year : now.getFullYear();
    const month = Number.isInteger(requestedMonth?.month) && requestedMonth!.month >= 1 && requestedMonth!.month <= 12
      ? requestedMonth!.month
      : now.getMonth() + 1;
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const rangeStart = new Date(Date.UTC(year, month - 1, 1));
    const rangeEnd = new Date(Date.UTC(year, month, 1));
    const monthName = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(rangeStart);
    const queriedLocRows = await db
      .select({
        rack: locations.rack,
        id: locations.id,
      })
      .from(locations)
      .where(and(
        eq(locations.isActive, true),
        eq(locations.locationType, "storage"),
        inArray(locations.rack, ["A", "B", "C", "D", "E", "F", "G", "H", "I"]),
      ));

    const locRows = queriedLocRows.filter((row) => row.rack !== null);

    if (locRows.length === 0) {
      return [];
    }

    const locIds = locRows.map((l) => l.id);
    const rackMap = new Map(locRows.map((l) => [l.id, `Rack ${l.rack}`]));
    const binRows = [...new Set(locRows.map((l) => `Rack ${l.rack}`))].sort();
    const grid: HeatmapCellDatum[][] = [];

    // Read completed pick movements for the selected racks and month.
    const locationTxnsRaw = await db
      .select({
        toLocationId: inventoryTransactions.toLocationId,
        fromLocationId: inventoryTransactions.fromLocationId,
        dayDate: sql<string>`to_char(${inventoryTransactions.createdAt}, 'YYYY-MM-DD')`,
        action: inventoryTransactions.movementType,
        qty: inventoryTransactions.qty,
        sku: items.code,
        itemName: items.name,
        uom: items.uom,
        lotNumber: lots.lotNumber,
        timestamp: sql<string>`to_char(${inventoryTransactions.createdAt}, 'YYYY-MM-DD HH24:MI:SS')`,
      })
      .from(inventoryTransactions)
      .leftJoin(items, eq(inventoryTransactions.itemId, items.id))
      .leftJoin(lots, eq(inventoryTransactions.lotId, lots.id))
      .where(
        and(
          or(
            inArray(inventoryTransactions.toLocationId, locIds),
            inArray(inventoryTransactions.fromLocationId, locIds),
          ),
          eq(inventoryTransactions.movementType, "pick"),
          gte(inventoryTransactions.createdAt, rangeStart),
          lt(inventoryTransactions.createdAt, rangeEnd),
        ),
      )
      .orderBy(inventoryTransactions.createdAt);

    const locationTxns = locationTxnsRaw.map((t) => {
      const matchedId = locIds.find((id) => id === t.toLocationId || id === t.fromLocationId);
      const label = matchedId ? rackMap.get(matchedId) || "" : "";
      return {
        ...t,
        locationLabel: displayLocationLabel(label) ?? label,
      };
    });

    for (let r = 0; r < binRows.length; r++) {
      const rowData: HeatmapCellDatum[] = [];
      const binName = binRows[r];

      for (let day = 1; day <= daysInMonth; day++) {
        const currentDate = new Date(Date.UTC(year, month - 1, day));
        const dateKey = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
        const isWeekend = currentDate.getUTCDay() === 0 || currentDate.getUTCDay() === 6;
        const dayTxns = locationTxns.filter((t) => t.locationLabel === binName && t.dayDate === dateKey);
        const basePick = dayTxns.length;

        rowData.push({
          binRow: binName,
          day,
          isWeekend,
          pickActivityCount: basePick,
          inventoryAgingDays: 0,
          varianceRatePct: 0,
          auditRecord: {
            binId: binName,
            date: dateKey,
            dayNumber: day,
            monthName,
            year,
            metricType: "pickActivity",
            metricValue: basePick,
            metricFormatted: `${basePick} Picks`,
            status: basePick > 35 ? "critical" : basePick > 20 ? "warning" : basePick > 0 ? "normal" : "idle",
            activities: dayTxns.map((t) => {
              const rawAction = (t.action || "PICK").toUpperCase();
              const validAction: "PICK" | "PUTAWAY" | "INSPECTION" | "CYCLE_COUNT" =
                rawAction === "PUTAWAY"
                  ? "PUTAWAY"
                  : rawAction === "INSPECTION"
                  ? "INSPECTION"
                  : rawAction === "CYCLE_COUNT"
                  ? "CYCLE_COUNT"
                  : "PICK";

              return {
                sku: t.sku || "N/A",
                itemName: t.itemName || "Item",
                action: validAction,
                qty: t.qty || 0,
                uom: t.uom || "piece",
                lotNumber: t.lotNumber || "N/A",
                timestamp: t.timestamp || dateKey,
                operatorBadge: "Recorded warehouse transaction",
              };
            }),
          },
        });
      }
      grid.push(rowData);
    }

    return grid;
  } catch (error) {
    console.error("Error generating heatmap data:", error);
    return [];
  }
}

/**
 * 6. Live Master Inventory Table with Stock Balances, Status, and Pagination
 */
export async function getDashboardMasterInventory(params?: {
  search?: string;
  flowType?: FlowTypeFilter;
  status?: "all" | "low_stock" | "held";
  limit?: number;
  offset?: number;
}): Promise<{ items: MasterInventoryItem[]; total: number }> {
  try {
    const rawLots = await db
      .select({
        id: items.id,
        itemCode: items.code,
        description: items.name,
        flowType: sql<string>`coalesce(min(case when ${lots.status} = 'available' then ${lots.flowType} end), 'trading')`,
        partyName: sql<string>`coalesce(min(${parties.name}), 'Dyna-Serv General')`,
        availableQty: sql<number>`coalesce(sum(case when ${lots.status} = 'available' then greatest(${lotLocationBalances.qtyRemaining} - ${lotLocationBalances.qtyCommitted}, 0) else 0 end), 0)::int`,
        availableBoxes: sql<number>`coalesce(sum(case when ${lots.status} = 'available' then greatest(${lotLocationBalances.qtyRemaining} - ${lotLocationBalances.qtyCommitted}, 0)::numeric / nullif(${items.spq}, 0) else 0 end), 0)`,
        uom: items.uom,
        reorderLevel: items.minReorderLevel,
        lotCount: sql<number>`count(distinct case when ${lots.status} = 'available' and ${lotLocationBalances.qtyRemaining} > ${lotLocationBalances.qtyCommitted} then ${lots.id} end)::int`,
        primaryLocation: sql<string>`coalesce(min(case when ${lots.status} = 'available' and ${lotLocationBalances.qtyRemaining} > ${lotLocationBalances.qtyCommitted} then ${locations.label} end), 'Unassigned')`,
        heldQty: sql<number>`coalesce(sum(case when ${lots.status} IN ('quarantined') then (${lotLocationBalances.qtyRemaining} - ${lotLocationBalances.qtyCommitted}) else 0 end), 0)::int`,
      })
      .from(items)
      .leftJoin(lots, eq(items.id, lots.itemId))
      .leftJoin(lotLocationBalances, eq(lots.id, lotLocationBalances.lotId))
      .leftJoin(locations, eq(lotLocationBalances.locationId, locations.id))
      .leftJoin(parties, eq(lots.ownerPartyId, parties.id))
      .groupBy(items.id, items.code, items.name, items.uom, items.minReorderLevel)
      .limit(params?.limit ?? 50)
      .offset(params?.offset ?? 0);

    const formatted: MasterInventoryItem[] = rawLots.map((row) => {
      const avail = row.availableQty || 0;
      const reorder = row.reorderLevel || 0;
      let status: "available" | "low_stock" | "held" = "available";
      if (row.heldQty > 0) {
        status = "held";
      } else if (reorder > 0 && avail <= reorder) {
        status = "low_stock";
      }

      return {
        id: row.id,
        itemCode: row.itemCode,
        description: row.description,
        flowType: (row.flowType as "vmi" | "trading" | "supplies") || "trading",
        partyName: row.partyName,
        availableQty: avail,
        availableBoxes: Number(row.availableBoxes || 0),
        uom: row.uom,
        reorderLevel: reorder,
        status,
        lotCount: Math.max(1, row.lotCount),
        primaryLocation: row.primaryLocation,
      };
    });

    return {
      items: formatted,
      total: formatted.length,
    };
  } catch (error) {
    console.error("Error fetching master inventory:", error);
    throw error;
  }
}

/**
 * 7. Live Barcode & QR Code Item / Location Lookup
 */
export async function lookupBarcodeOrQr(code: string): Promise<{
  found: boolean;
  type: "item" | "location" | "lot";
  id: string;
  title: string;
  code: string;
  details: string;
} | null> {
  try {
    const cleanCode = code.trim();

    // Check items table
    const [itemMatch] = await db
      .select({
        id: items.id,
        code: items.code,
        name: items.name,
        barcode: items.barcode,
        uom: items.uom,
      })
      .from(items)
      .where(sql`${items.code} = ${cleanCode} OR ${items.barcode} = ${cleanCode} OR ${items.dsgcItemNumber} = ${cleanCode}`)
      .limit(1);

    if (itemMatch) {
      return {
        found: true,
        type: "item",
        id: itemMatch.id,
        title: itemMatch.name,
        code: itemMatch.code,
        details: `Barcode: ${itemMatch.barcode} · UOM: ${itemMatch.uom}`,
      };
    }

    // Check locations table
    const [locMatch] = await db
      .select({
        id: locations.id,
        label: locations.label,
        zone: locations.zone,
        rack: locations.rack,
      })
      .from(locations)
      .where(eq(locations.label, cleanCode))
      .limit(1);

    if (locMatch?.label) {
      return {
        found: true,
        type: "location",
        id: locMatch.id,
        title: `Location ${displayLocationLabel(locMatch.label) ?? locMatch.label}`,
        code: displayLocationLabel(locMatch.label) ?? locMatch.label,
        details: `Zone ${locMatch.zone} · Rack ${locMatch.rack}`,
      };
    }

    // Check lots table
    const [lotMatch] = await db
      .select({
        id: lots.id,
        lotNumber: lots.lotNumber,
        flowType: lots.flowType,
        status: lots.status,
      })
      .from(lots)
      .where(or(eq(lots.lotNumber, cleanCode), eq(lots.id, cleanCode)))
      .limit(1);

    if (lotMatch) {
      return {
        found: true,
        type: "lot",
        id: lotMatch.id,
        title: `Lot ${lotMatch.lotNumber}`,
        code: lotMatch.lotNumber,
        details: `Flow: ${lotMatch.flowType.toUpperCase()} · Status: ${lotMatch.status}`,
      };
    }

    return null;
  } catch (error) {
    console.error("Error looking up barcode:", error);
    return null;
  }
}

/** Small, permission-scoped suggestion set for the dashboard's manual exact-code lookup. */
export async function searchBarcodeSuggestions(query: string): Promise<Array<{
  id: string;
  type: "item" | "location" | "lot";
  label: string;
  description: string;
}>> {
  const cleanQuery = query.trim().slice(0, 100);
  if (cleanQuery.length < 2) return [];
  const pattern = `%${cleanQuery.replace(/[\\%_]/g, "\\$&")}%`;
  const [itemRows, locationRows, lotRows] = await Promise.all([
    db.select({ id: items.id, code: items.code, name: items.name })
      .from(items)
      .where(or(ilike(items.code, pattern), ilike(items.name, pattern), ilike(items.barcode, pattern), ilike(items.dsgcItemNumber, pattern)))
      .limit(4),
    db.select({ id: locations.id, label: locations.label, zone: locations.zone })
      .from(locations)
      .where(ilike(locations.label, pattern))
      .limit(3),
    db.select({ id: lots.id, lotNumber: lots.lotNumber, itemCode: items.code, itemName: items.name })
      .from(lots)
      .innerJoin(items, eq(lots.itemId, items.id))
      .where(or(ilike(lots.lotNumber, pattern), ilike(items.code, pattern), ilike(items.name, pattern)))
      .limit(3),
  ]);

  return [
    ...itemRows.map((row) => ({ id: `item:${row.id}`, type: "item" as const, label: row.code, description: `${row.name} · Item` })),
    ...locationRows.flatMap((row) => row.label ? [{ id: `location:${row.id}`, type: "location" as const, label: displayLocationLabel(row.label) ?? row.label, description: `${row.zone} · Location` }] : []),
    ...lotRows.map((row) => ({ id: `lot:${row.id}`, type: "lot" as const, label: row.lotNumber, description: `${row.itemCode} · ${row.itemName} · Lot` })),
  ].slice(0, 8);
}

// lib/db/queries/reports.ts
//
// Live analytics, financial settlement, and operational reporting queries
// backing the Reports Hub (/reports).

import { sql, eq, desc, and, inArray, gte, lte, ne, isNull } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { lots } from "@/lib/db/schema/lots";
import { items, itemCategories } from "@/lib/db/schema/items";
import { parties, partyRoles } from "@/lib/db/schema/parties";
import { pickLists, pickListItems } from "@/lib/db/schema/pick_lists";
import { inventoryTransactions } from "@/lib/db/schema/transactions";
import { vmiBillingPeriods, vmiContractTerms, vmiDailyBalanceLedger, vmiPayments } from "@/lib/db/schema/vmi_billing";
import { tradingInvoiceLines } from "@/lib/db/schema/trading_pricing";
import { resolveManilaLedgerDate } from "@/lib/billing/vmi-manila-time";
import { generatedDocuments } from "@/lib/db/schema/documents";
import { userProfiles } from "@/lib/db/schema/rbac";
import { locations } from "@/lib/db/schema/locations";
import { previousReportRange, reportRangeFromParams, reportRangeInstants, type ReportInterval, type ReportRange } from "@/lib/reports/filters";
import { getDeliveryConformanceTrend } from "@/lib/analytics/queries/conformance";
import type { PeriodComparison } from "@/components/analytics/types";
import type {
  VmiBillingRow,
  TradingMarginRow,
  TradingCategoryPerformance,
  MovementThroughputDatum,
  DeliverySlaDatum,
  ReportArchiveItem,
  DateHorizon,
  FacilityZone,
  FlowSegment,
} from "@/components/reports/types";

export interface ReportFilterParams {
  facility?: FacilityZone;
  horizon?: DateHorizon;
  startDate?: string;
  endDate?: string;
  flow?: FlowSegment;
}

/**
 * 1. Executive Settlement & Financial Reporting KPIs
 */
export async function getReportsExecutiveKpis(includeFinancial = false) {
  try {
    // Inventory Valuation
    const [valRow] = includeFinancial ? await db.execute<{ total: string }>(sql`
      SELECT coalesce(sum(lit.qty_remaining * coalesce(l.unit_cost, i.buying_price, 0)), 0) AS total
      FROM lot_inventory_totals lit JOIN lots l ON l.id = lit.lot_id
      JOIN items i ON i.id = l.item_id WHERE lit.qty_remaining > 0
    `) : [];

    // VMI Accrued Storage (from vmi_daily_balance_ledger)
    const reportToday = resolveManilaLedgerDate(new Date());
    const reportMonthStart = `${reportToday.slice(0, 7)}-01`;
    const [vmiAccruedRow] = includeFinancial ? await db
      .select({
        accrued: sql<string>`coalesce(sum(${vmiDailyBalanceLedger.storageAmountUsd}), 0)`,
      })
      .from(vmiDailyBalanceLedger)
      .where(and(
        gte(vmiDailyBalanceLedger.ledgerDate, reportMonthStart),
        lte(vmiDailyBalanceLedger.ledgerDate, reportToday),
      )) : [];

    // Trading Gross Revenue & Margin Realized
    const [tradingMarginAgg] = includeFinancial ? await db
      .select({
        grossRevenue: sql<string>`coalesce(sum(${tradingInvoiceLines.qty} * coalesce(${tradingInvoiceLines.sellPrice}, 0)), 0)`,
        cogs: sql<string>`coalesce(sum(${tradingInvoiceLines.qty} * ${tradingInvoiceLines.buyCost}), 0)`,
      })
      .from(tradingInvoiceLines)
      .innerJoin(pickListItems, eq(tradingInvoiceLines.pickListItemId, pickListItems.id))
      .innerJoin(pickLists, eq(pickListItems.pickListId, pickLists.id))
      .where(and(eq(tradingInvoiceLines.direction, "sale"), eq(pickLists.flowType, "trading"), eq(pickLists.status, "dispatched"), isNull(pickListItems.supersededAt))) : [];

    // Active lots count
    const [lotsRow] = await db
      .select({
        count: sql<number>`count(*)::int`,
      })
      .from(lots)
      .where(inArray(lots.status, ["staged", "available", "quarantined"]));

    const rev = parseFloat(tradingMarginAgg?.grossRevenue || "0");
    const cogs = parseFloat(tradingMarginAgg?.cogs || "0");
    const marginPct = rev > 0 ? Number((((rev - cogs) / rev) * 100).toFixed(1)) : 0.0;

    return {
      ...(includeFinancial ? {
        valuationTotal: parseFloat(valRow?.total || "0"),
        vmiAccruedStorage: parseFloat(vmiAccruedRow?.accrued || "0"),
        tradingGrossRevenue: rev,
        tradingMarginPct: marginPct,
        tradingCogs: cogs,
      } : {}),
      activeLotsCount: lotsRow?.count ?? 0,
    };
  } catch (error) {
    console.error("Error fetching reports executive KPIs:", error);
    throw error;
  }
}

/**
 * 2. VMI Client Storage & CBM Billing Reconciliation
 */
export async function getVmiBillingReconciliationReport(): Promise<VmiBillingRow[]> {
  try {
    const today = resolveManilaLedgerDate(new Date());
    const monthStart = `${today.slice(0, 7)}-01`;
    const clientRows = await db
      .select({
        id: parties.id,
        name: parties.name,
        code: parties.code,
        contactPerson: parties.contactPerson,
        cbmRate: vmiContractTerms.storageRatePerCbmDay,
        cbmThresholdType: vmiContractTerms.cbmThresholdType,
        cbmThreshold: vmiContractTerms.cbmThreshold,
        currency: vmiContractTerms.billingCurrency,
      })
      .from(parties)
      .innerJoin(partyRoles, eq(parties.id, partyRoles.partyId))
      .innerJoin(vmiContractTerms, and(eq(parties.id, vmiContractTerms.partyId), eq(vmiContractTerms.isActive, true)))
      .where(sql`${partyRoles.role} = 'customer'`);

    const dailyRows = await db
      .select({
        partyId: vmiDailyBalanceLedger.partyId,
        date: vmiDailyBalanceLedger.ledgerDate,
        beginningCbm: vmiDailyBalanceLedger.beginningCbm,
        inboundFgCbm: vmiDailyBalanceLedger.inboundCbmFg,
        inboundRawCbm: vmiDailyBalanceLedger.inboundCbmRawMaterial,
        outboundFgCbm: vmiDailyBalanceLedger.outboundCbmFg,
        outboundRawCbm: vmiDailyBalanceLedger.outboundCbmRawMaterial,
        endingCbm: vmiDailyBalanceLedger.endingCbm,
        billedBalanceCbm: vmiDailyBalanceLedger.billedBalanceCbm,
        appliedRateUsd: vmiDailyBalanceLedger.appliedStorageRateUsd,
        storageAmountUsd: vmiDailyBalanceLedger.storageAmountUsd,
      })
      .from(vmiDailyBalanceLedger)
      .where(and(gte(vmiDailyBalanceLedger.ledgerDate, monthStart), lte(vmiDailyBalanceLedger.ledgerDate, today)))
      .orderBy(vmiDailyBalanceLedger.ledgerDate);

    const periodRows = await db
      .select({
        partyId: vmiBillingPeriods.partyId,
        periodNumber: vmiBillingPeriods.periodNumber,
        status: vmiBillingPeriods.status,
        totalUsd: vmiBillingPeriods.billingStatementTotalUsd,
        closingBalanceUsd: vmiBillingPeriods.soaClosingBalanceUsd,
        closedAt: vmiBillingPeriods.closedAt,
        createdAt: vmiBillingPeriods.createdAt,
        id: vmiBillingPeriods.id,
      })
      .from(vmiBillingPeriods)
      .where(and(eq(vmiBillingPeriods.periodStartDate, monthStart), ne(vmiBillingPeriods.status, "voided")))
      .orderBy(desc(vmiBillingPeriods.createdAt));

    const paymentRows = periodRows.length > 0
      ? await db
        .select({ periodId: vmiPayments.appliedToPeriodId, amountUsd: vmiPayments.amountUsd, type: vmiPayments.type, createdAt: vmiPayments.createdAt })
        .from(vmiPayments)
        .where(inArray(vmiPayments.appliedToPeriodId, periodRows.map((period) => period.id)))
      : [];

    const dailyByParty = new Map<string, typeof dailyRows>();
    for (const row of dailyRows) {
      const existing = dailyByParty.get(row.partyId) ?? [];
      existing.push(row);
      dailyByParty.set(row.partyId, existing);
    }
    const periodByParty = new Map<string, (typeof periodRows)[number]>();
    for (const period of periodRows) {
      if (!periodByParty.has(period.partyId)) periodByParty.set(period.partyId, period);
    }

    return clientRows.map((client) => {
      const clientDailyRows = dailyByParty.get(client.id) ?? [];
      const accrued = clientDailyRows.reduce((sum, row) => sum + Number(row.storageAmountUsd ?? 0), 0);
      const occupied = clientDailyRows.length > 0
        ? clientDailyRows.reduce((sum, row) => sum + Number(row.endingCbm ?? 0), 0) / clientDailyRows.length
        : 0;
      const period = periodByParty.get(client.id);
      const postIssuePayments = period?.status === "issued" && period.closedAt
        ? paymentRows
          .filter((payment) => payment.periodId === period.id && payment.type === "payment" && payment.createdAt > period.closedAt!)
          .reduce((sum, payment) => sum + Number(payment.amountUsd ?? 0), 0)
        : 0;
      const soaBalance = period ? Number(period.closingBalanceUsd ?? 0) - postIssuePayments : null;
      const billingStatus = period?.status === "draft"
        ? "Draft Generated" as const
        : period?.status === "issued"
          ? (soaBalance === 0 ? "Paid" as const : (soaBalance !== null && soaBalance < 0 ? "Credit Balance" as const : "Issued" as const))
          : clientDailyRows.length > 0 ? "Ready to Invoice" as const : "No Data" as const;
      const threshold = client.cbmThreshold === null ? null : Number(client.cbmThreshold);

      return {
        id: client.id,
        clientName: client.name,
        clientCode: client.code,
        cbmThresholdType: client.cbmThresholdType,
        cbmThresholdCbm: threshold,
        occupiedCbm: occupied,
        contractedRatePerCbmDay: Number(client.cbmRate ?? 0),
        mtdAccruedStorage: accrued,
        unbilledDays: period?.status === "issued" ? 0 : clientDailyRows.length,
        billingStatus,
        currentPeriodNumber: period?.periodNumber ?? null,
        currentPeriodTotalUsd: period ? Number(period.totalUsd ?? 0) : null,
        soaBalanceUsd: soaBalance,
        dailyLedgerRows: clientDailyRows.map((row) => ({
          date: String(row.date),
          beginningCbm: Number(row.beginningCbm ?? 0),
          inboundCbm: Number(row.inboundFgCbm ?? 0) + Number(row.inboundRawCbm ?? 0),
          outboundCbm: Number(row.outboundFgCbm ?? 0) + Number(row.outboundRawCbm ?? 0),
          billedBalanceCbm: Number(row.billedBalanceCbm ?? 0),
          appliedRateUsd: Number(row.appliedRateUsd ?? 0),
          storageAmountUsd: Number(row.storageAmountUsd ?? 0),
        })),
        contactPerson: client.contactPerson || "",
        currency: client.currency || "USD",
      };
    });
  } catch (error) {
    console.error("Error fetching VMI billing reconciliation:", error);
    return [];
  }
}

/**
 * 3. Trading Revenue, COGS & Realized Margin Report
 */
export async function getTradingMarginReport(): Promise<{
  marginHistory: TradingMarginRow[];
  categoryBreakdown: TradingCategoryPerformance[];
}> {
  try {
    const monthlyAgg = await db
      .select({
        period: sql<string>`to_char(${tradingInvoiceLines.lockedAt}, 'Mon YYYY')`,
        monthNum: sql<number>`extract(month from ${tradingInvoiceLines.lockedAt})::int`,
        grossRevenue: sql<string>`coalesce(sum(${tradingInvoiceLines.qty} * coalesce(${tradingInvoiceLines.sellPrice}, 0)), 0)`,
        cogs: sql<string>`coalesce(sum(${tradingInvoiceLines.qty} * ${tradingInvoiceLines.buyCost}), 0)`,
      })
      .from(tradingInvoiceLines)
      .innerJoin(pickListItems, eq(tradingInvoiceLines.pickListItemId, pickListItems.id))
      .innerJoin(pickLists, eq(pickListItems.pickListId, pickLists.id))
      .where(and(eq(tradingInvoiceLines.direction, "sale"), eq(pickLists.flowType, "trading"), eq(pickLists.status, "dispatched"), isNull(pickListItems.supersededAt)))
      .groupBy(
        sql`to_char(${tradingInvoiceLines.lockedAt}, 'Mon YYYY')`,
        sql`extract(month from ${tradingInvoiceLines.lockedAt})`,
        sql`date_trunc('month', ${tradingInvoiceLines.lockedAt})`,
      )
      .orderBy(sql`date_trunc('month', ${tradingInvoiceLines.lockedAt})`);

    const marginHistory: TradingMarginRow[] = monthlyAgg.map((m) => {
      const rev = parseFloat(m.grossRevenue) || 0;
      const cogs = parseFloat(m.cogs) || 0;
      const marginPct = rev > 0 ? Number((((rev - cogs) / rev) * 100).toFixed(1)) : 0.0;
      return {
        period: m.period,
        grossRevenue: rev,
        cogs,
        marginPct,
        targetMarginPct: 20.0,
      };
    });

    const catAgg = await db
      .select({
        category: sql<string>`coalesce(${itemCategories.name}, 'General')`,
        unitsSold: sql<number>`coalesce(sum(${tradingInvoiceLines.qty}), 0)::int`,
        grossRevenue: sql<string>`coalesce(sum(${tradingInvoiceLines.qty} * coalesce(${tradingInvoiceLines.sellPrice}, 0)), 0)`,
        cogs: sql<string>`coalesce(sum(${tradingInvoiceLines.qty} * ${tradingInvoiceLines.buyCost}), 0)`,
      })
      .from(tradingInvoiceLines)
      .innerJoin(pickListItems, eq(tradingInvoiceLines.pickListItemId, pickListItems.id))
      .innerJoin(pickLists, eq(pickListItems.pickListId, pickLists.id))
      .innerJoin(items, eq(tradingInvoiceLines.itemId, items.id))
      .leftJoin(itemCategories, eq(items.categoryId, itemCategories.id))
      .where(and(eq(tradingInvoiceLines.direction, "sale"), eq(pickLists.flowType, "trading"), eq(pickLists.status, "dispatched"), isNull(pickListItems.supersededAt)))
      .groupBy(itemCategories.name);

    const categoryBreakdown: TradingCategoryPerformance[] = catAgg.map((c) => {
      const rev = parseFloat(c.grossRevenue) || 0;
      const cogs = parseFloat(c.cogs) || 0;
      const netMargin = rev - cogs;
      const marginPct = rev > 0 ? Number(((netMargin / rev) * 100).toFixed(1)) : 0.0;
      return {
        category: c.category,
        unitsSold: c.unitsSold,
        grossRevenue: rev,
        cogs,
        netMargin,
        marginPct,
        deltaVsSlaPct: Number((marginPct - 20.0).toFixed(1)),
      };
    });

    return { marginHistory, categoryBreakdown };
  } catch (error) {
    console.error("Error fetching trading margin report:", error);
    return {
      marginHistory: [],
      categoryBreakdown: [],
    };
  }
}

/**
 * 4. Movement Throughput Trends (Daily / Weekly / Monthly)
 */
export async function getThroughputReport(interval: ReportInterval = "daily", range: ReportRange = reportRangeFromParams({})): Promise<MovementThroughputDatum[]> {
  try {
    const { startDate, endDate } = reportRangeInstants(range);
    const unit = interval === "weekly" ? "week" : interval === "monthly" ? "month" : "day";
    const bucket = sql`date_trunc(${sql.raw(`'${unit}'`)}, (${inventoryTransactions.createdAt} AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Manila')`;
    const rawTxns = await db
      .select({
        label: sql<string>`to_char(${bucket}, 'Mon DD, YYYY')`,
        inboundQty: sql<number>`coalesce(sum(case when ${inventoryTransactions.movementType} = 'receiving' then ${inventoryTransactions.qty} else 0 end), 0)::int`,
        outboundQty: sql<number>`coalesce(sum(case when ${inventoryTransactions.movementType} = 'pick' then ${inventoryTransactions.qty} else 0 end), 0)::int`,
        vmiQty: sql<number>`coalesce(sum(case when ${inventoryTransactions.flowType} = 'vmi' then ${inventoryTransactions.qty} else 0 end), 0)::int`,
        tradingQty: sql<number>`coalesce(sum(case when ${inventoryTransactions.flowType} = 'trading' then ${inventoryTransactions.qty} else 0 end), 0)::int`,
        suppliesQty: sql<number>`coalesce(sum(case when ${inventoryTransactions.flowType} = 'supplies' then ${inventoryTransactions.qty} else 0 end), 0)::int`,
      })
      .from(inventoryTransactions)
      .where(and(sql`${inventoryTransactions.createdAt} >= (${startDate.toISOString()}::timestamptz AT TIME ZONE 'UTC') and ${inventoryTransactions.createdAt} <= (${endDate.toISOString()}::timestamptz AT TIME ZONE 'UTC') and ${inventoryTransactions.movementType} in ('receiving', 'pick')`, range.flow !== "all" ? eq(inventoryTransactions.flowType, range.flow) : undefined))
      .groupBy(sql`1`)
      .orderBy(sql`min(${inventoryTransactions.createdAt})`);

    if (rawTxns && rawTxns.length > 0) {
      return rawTxns.map((t) => ({
        label: t.label,
        inboundQty: t.inboundQty,
        outboundQty: t.outboundQty,
        vmiQty: t.vmiQty,
        tradingQty: t.tradingQty,
        suppliesQty: t.suppliesQty,
      }));
    }

    return [];
  } catch (error) {
    console.error("Error fetching throughput report:", error);
    throw error;
  }
}

/** Operational movement for the selected range compared with the immediately preceding range of equal duration. */
export async function getMovementComparisonReport(range: ReportRange): Promise<PeriodComparison> {
  const prior = previousReportRange(range);
  const [currentRows, previousRows] = await Promise.all([
    getThroughputReport(range.interval, range),
    getThroughputReport(range.interval, {
      ...prior,
    }),
  ]);
  const current = currentRows.reduce((sum, row) => sum + row.inboundQty + row.outboundQty, 0);
  const previous = previousRows.reduce((sum, row) => sum + row.inboundQty + row.outboundQty, 0);
  return {
    current,
    previous,
    percentChange: previous > 0 ? Number((((current - previous) / previous) * 100).toFixed(1)) : null,
    currentLabel: `${range.from} to ${range.to}`,
    previousLabel: `${prior.from} to ${prior.to}`,
  };
}

/**
 * 5. Delivery Performance & SLA Report
 */
export async function getDeliveryPerformanceReport(range: ReportRange = reportRangeFromParams({})): Promise<DeliverySlaDatum[]> {
  const period = range.interval === "weekly" ? "week" : range.interval === "monthly" ? "month" : "day";
  const rows = await getDeliveryConformanceTrend(reportRangeInstants(range), range.flow, period);
  return rows.filter((row) => row.totalDispatched > 0).map((row) => ({
    period: new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", month: "short", day: "numeric", year: "numeric" }).format(new Date(row.period)),
    conformanceRate: row.conformanceRate,
  }));
}

/**
 * 6. Live Reports Archive & Generated Document Retrieval
 */
export async function getReportArchiveList(includeFinancial = false): Promise<ReportArchiveItem[]> {
  try {
    const rawDocs = await db
      .select({
        id: generatedDocuments.id,
        documentNumber: generatedDocuments.documentNumber,
        documentType: generatedDocuments.documentType,
        status: generatedDocuments.status,
        createdAt: generatedDocuments.createdAt,
        userName: sql<string>`coalesce(${userProfiles.displayName}, 'System Automated')`,
        userRole: sql<string>`'Warehouse Staff'`,
      })
      .from(generatedDocuments)
      .leftJoin(userProfiles, eq(generatedDocuments.createdBy, userProfiles.id))
      .where(includeFinancial ? undefined : inArray(generatedDocuments.documentType, ["pick_list", "acknowledgement_receipt"]))
      .orderBy(desc(generatedDocuments.createdAt))
      .limit(20);

    if (rawDocs.length > 0) {
      return rawDocs.map((doc, idx) => {
        let cat: "Financial" | "Inventory" | "Operations" | "Settlement" = "Operations";
        if (doc.documentType.includes("soa") || doc.documentType.includes("billing")) cat = "Financial";
        else if (doc.documentType.includes("wrr") || doc.documentType.includes("cipl")) cat = "Inventory";
        else if (doc.documentType.includes("receipt") || doc.documentType.includes("settlement")) cat = "Settlement";

        return {
          id: doc.id,
          reportName: `${doc.documentNumber || `RPT-${idx}`}.pdf`,
          category: cat,
          dateRangeCovered: doc.createdAt ? doc.createdAt.toISOString().slice(0, 10) : "Current",
          generatedBy: {
            name: doc.userName,
            role: doc.userRole,
          },
          generatedAt: doc.createdAt ? doc.createdAt.toISOString().replace("T", " ").slice(0, 16) : "",
          fileSizeFormatted: "—",
          format: "PDF",
          status: doc.status === "ready" ? "Ready" : doc.status === "failed" ? "Failed" : "Processing",
          downloadUrl: doc.status === "ready" ? `/api/documents/${doc.id}/download` : undefined,
        };
      });
    }

    return [];
  } catch (error) {
    console.error("Error fetching report archive:", error);
    throw error;
  }
}

/**
 * 7. Live Warehouse Storage Zones Query (Single Warehouse)
 */
export async function getWarehouseZonesList(): Promise<string[]> {
  try {
    const rows = await db
      .select({
        zone: locations.zone,
      })
      .from(locations)
      .where(and(eq(locations.isActive, true), eq(locations.locationType, "storage")))
      .groupBy(locations.zone)
      .orderBy(locations.zone);

    if (rows && rows.length > 0) {
      return (rows as Array<{ zone: string }>).map((r) => r.zone).filter(Boolean);
    }
    return [];
  } catch (error) {
    console.error("Error fetching warehouse zones:", error);
    return [];
  }
}


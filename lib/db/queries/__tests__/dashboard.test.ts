import { describe, it, expect, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { db } from "@/lib/db/client";
import {
  getDashboardKpis,
  getDashboardMonthlyFlow,
  getDashboardLocationOccupancy,
  getDashboardDeliveryPerformance,
  getDashboardHeatmapData,
  getDashboardMasterInventory,
  lookupBarcodeOrQr,
} from "@/lib/db/queries/dashboard";

describe("Dashboard Query Layer", () => {
  it("applies bounded movement filters to its database predicate", async () => {
    const database = db as unknown as { select: { mockClear: () => void; mock: { results: Array<{ value: { where: ReturnType<typeof vi.fn> } }> } } };
    database.select.mockClear();
    await getDashboardMonthlyFlow({
      dateRange: "30d",
      timeZone: "UTC",
      locationId: "11111111-1111-4111-8111-111111111111",
      organizationId: "22222222-2222-4222-8222-222222222222",
      inventoryModel: "trading",
    });
    const queryChain = database.select.mock.results[0].value;
    const whereClause = queryChain.where.mock.calls.at(-1)?.[0];
    const compiled = new PgDialect().sqlToQuery(whereClause);

    expect(compiled.params).toContain("11111111-1111-4111-8111-111111111111");
    expect(compiled.params).toContain("22222222-2222-4222-8222-222222222222");
    expect(compiled.sql).toContain('"inventory_transactions"."created_at"');
    expect(compiled.sql).toContain('"inventory_transactions"."from_location_id"');
    expect(compiled.sql).toContain('"lots"."owner_party_id"');
    expect(compiled.sql).toContain('"inventory_transactions"."flow_type"');
  });

  it("applies active location, owner Organization, and model filters to occupancy", async () => {
    const database = db as unknown as { select: { mockClear: () => void; mock: { results: Array<{ value: { where: ReturnType<typeof vi.fn> } }> } } };
    database.select.mockClear();
    await getDashboardLocationOccupancy({
      locationId: "11111111-1111-4111-8111-111111111111",
      organizationId: "22222222-2222-4222-8222-222222222222",
      inventoryModel: "vmi",
    });
    const queryChain = database.select.mock.results[0].value;
    const whereClause = queryChain.where.mock.calls.at(-1)?.[0];
    const compiled = new PgDialect().sqlToQuery(whereClause);

    expect(compiled.params).toContain("11111111-1111-4111-8111-111111111111");
    expect(compiled.params).toContain("22222222-2222-4222-8222-222222222222");
    expect(compiled.sql).toContain('"lot_location_balances"."location_id"');
    expect(compiled.sql).toContain('"lots"."owner_party_id"');
    expect(compiled.sql).toContain('"lots"."flow_type"');
  });

  it("applies date, customer Organization, model, and location filters to delivery performance", async () => {
    const database = db as unknown as { select: { mockClear: () => void; mock: { results: Array<{ value: { where: ReturnType<typeof vi.fn> } }> } } };
    database.select.mockClear();
    await getDashboardDeliveryPerformance({
      dateRange: "7d",
      timeZone: "UTC",
      locationId: "11111111-1111-4111-8111-111111111111",
      organizationId: "22222222-2222-4222-8222-222222222222",
      inventoryModel: "trading",
    });
    const queryChain = database.select.mock.results[0].value;
    const whereClause = queryChain.where.mock.calls.at(-1)?.[0];
    const compiled = new PgDialect().sqlToQuery(whereClause);

    expect(compiled.params).toContain("11111111-1111-4111-8111-111111111111");
    expect(compiled.params).toContain("22222222-2222-4222-8222-222222222222");
    expect(compiled.sql).toContain('"pick_lists"."created_at"');
    expect(compiled.sql).toContain('"pick_lists"."customer_party_id"');
    expect(compiled.sql).toContain('"pick_lists"."flow_type"');
    expect(compiled.sql).toContain('"pick_list_items"."location_id"');
  });

  it("getDashboardKpis returns structured live KPI telemetry with fallbacks", async () => {
    const kpis = await getDashboardKpis();
    expect(kpis).toBeDefined();
    expect(kpis.valuation).toBeDefined();
    expect(typeof kpis.valuation.total).toBe("number");
    expect(kpis.floorQueues).toBeDefined();
    expect(typeof kpis.floorQueues.pendingReceivingWrrs).toBe("number");
    expect(kpis.stockHealth).toBeDefined();
    expect(typeof kpis.stockHealth.qcPassRatePct).toBe("number");
    expect(kpis.financialSummary).toBeDefined();
    expect(typeof kpis.financialSummary.tradingMarginPct).toBe("number");
  });

  it("getDashboardMonthlyFlow returns monthly grouped flows", async () => {
    const flow = await getDashboardMonthlyFlow();
    expect(flow).toBeDefined();
    expect(Array.isArray(flow.all)).toBe(true);
    expect(Array.isArray(flow.vmi)).toBe(true);
    expect(Array.isArray(flow.trading)).toBe(true);
    expect(Array.isArray(flow.supplies)).toBe(true);
    if (flow.all.length > 0) {
      expect(flow.all[0]).toHaveProperty("month");
      expect(flow.all[0]).toHaveProperty("inbound");
      expect(flow.all[0]).toHaveProperty("outbound");
    }
  });

  it("getDashboardLocationOccupancy returns zone allocations", async () => {
    const occ = await getDashboardLocationOccupancy();
    expect(Array.isArray(occ)).toBe(true);
    if (occ.length > 0) {
      expect(occ[0]).toHaveProperty("name");
      expect(occ[0]).toHaveProperty("value");
      expect(occ[0]).toHaveProperty("cbmUsed");
    }
  });

  it("getDashboardDeliveryPerformance returns OTIF chart data and mini-metrics", async () => {
    const perf = await getDashboardDeliveryPerformance();
    expect(perf).toBeDefined();
    expect(Array.isArray(perf.chartData)).toBe(true);
    expect(perf.miniMetrics).toBeDefined();
    expect(perf.miniMetrics.slaTargetPct).toBe(98.0);
    if (perf.chartData.length > 0) {
      expect(perf.chartData[0]).toHaveProperty("conformanceRate");
    }
  });

  it("getDashboardHeatmapData returns the requested calendar-month activity grid", async () => {
    const heatmap = await getDashboardHeatmapData({ year: 2026, month: 11 });
    expect(Array.isArray(heatmap)).toBe(true);
    if (heatmap.length > 0) {
      expect(heatmap[0].length).toBe(30);
      expect(heatmap[0][0]).toHaveProperty("binRow");
      expect(heatmap[0][0]).toHaveProperty("day");
      expect(heatmap[0][0]).toHaveProperty("auditRecord");
    }
  });

  it("getDashboardMasterInventory returns inventory positions and count", async () => {
    const master = await getDashboardMasterInventory({ limit: 10 });
    expect(master).toBeDefined();
    expect(Array.isArray(master.items)).toBe(true);
    expect(typeof master.total).toBe("number");
  });

  it("lookupBarcodeOrQr returns null for blank or unmatched codes", async () => {
    const result = await lookupBarcodeOrQr("NON-EXISTENT-SKU-9999");
    expect(result).toBeNull();
  });
});

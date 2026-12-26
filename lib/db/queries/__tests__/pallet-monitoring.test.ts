import { describe, expect, it, vi } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import { listPalletMonitoring, listStockPalletTraceability } from "../pallet-monitoring";

describe("listStockPalletTraceability", () => {
  it("groups digital cartons under their original pallet, lot, and storage locations", async () => {
    const execute = vi.fn().mockResolvedValue([
      {
        lot_id: "lot-1",
        pallet_id: "DSGC-PLT-000001",
        cartons: 3,
        available: 2,
        reserved: 1,
        locations: [{
          id: "loc-1",
          label: "A01-1",
          cartons: 3,
        }],
      },
      {
        lot_id: "lot-1",
        pallet_id: "DSGC-PLT-000002",
        cartons: 2,
        available: 2,
        reserved: 0,
        locations: [{ id: "loc-2", label: "A02-1", cartons: 2 }],
      },
    ]);

    const result = await listStockPalletTraceability({ execute });
    const query = new PgDialect().sqlToQuery(execute.mock.calls[1]?.[0] as Parameters<PgDialect["sqlToQuery"]>[0]);

    expect(query.sql).toContain("public.pallet_location_allocations");
    expect(query.sql).toContain("public.pallet_allocation_movements");
    expect(query.sql).toContain("NOT EXISTS");
    expect(result["lot-1"]).toEqual([
      expect.objectContaining({ palletId: "DSGC-PLT-000001", cartonCount: 3, available: 2, reserved: 1 }),
      expect.objectContaining({ palletId: "DSGC-PLT-000002", cartonCount: 2, locations: [expect.objectContaining({ label: "A02-1", cartons: 2 })] }),
    ]);
    expect(execute).toHaveBeenCalledTimes(2);
    expect(query.sql).not.toContain("FROM public.pallet_count_adjustments");
  });

  it("uses recorded adjustments when the optional count table is installed", async () => {
    const execute = vi.fn()
      .mockResolvedValueOnce([{ has_disposition_movements: true, has_count_adjustments: true }])
      .mockResolvedValueOnce([]);

    await listStockPalletTraceability({ execute });
    const query = new PgDialect().sqlToQuery(execute.mock.calls[1]?.[0] as Parameters<PgDialect["sqlToQuery"]>[0]);

    expect(query.sql).toContain("FROM public.pallet_count_adjustments");
    expect(query.sql).toContain("FROM public.inbound_pallet_disposition_movements");
  });
});

describe("listPalletMonitoring original pallet view", () => {
  it("filters monitoring pagination to original pallets so physical-unit totals cannot count outbound totes too", async () => {
    const execute = vi.fn().mockResolvedValue([{
      id: "pallet-1", pallet_id: "DSGC-PLT-000001", handling_unit_type: "pallet", status: "active",
      created_at: new Date("2026-01-01"), original_cartons: 4, on_hand: 3, available: 2, reserved: 1,
      current_locations: [{ id: "loc-1", label: "A01-1", cartons: 3 }], contents: [], total_count: 1,
      summary_original_pallets: 1, summary_cartons_on_hand: 3, summary_occupied_locations: 1,
      summary_split_pallets: 0, summary_reserved_pallets: 1,
    }]);

    const result = await listPalletMonitoring({ execute }, { limit: 1, filter: "with-stock", originalPalletsOnly: true });
    const statement = execute.mock.calls[1]?.[0];
    const query = new PgDialect().sqlToQuery(statement as Parameters<PgDialect["sqlToQuery"]>[0]);

    expect(query.sql).toContain("matched.handling_unit_type = 'pallet'");
    expect(query.sql).toContain("matched.on_hand > 0 OR matched.dispatched_cartons = 0");
    expect(query.sql).toContain("p.status = 'active'");
    expect(query.sql).toContain("summary_cartons_on_hand");
    expect(query.sql).toContain("OVER () AS summary_original_pallets");
    expect(query.sql).toContain("location.is_active = true AND location.location_type = 'storage'");
    expect(query.sql).toContain("count(DISTINCT location.id)");
    expect(query.params).toContain(true);
    expect(result).toMatchObject({
      total: 1,
      summary: { originalPallets: 1, cartonsOnHand: 3, occupiedLocations: 1, reservedPallets: 1 },
    });
    expect(query.sql).not.toContain("FROM public.pallet_count_adjustments");
  });

  it("returns zero warehouse totals when no physical pallet has on-hand cartons", async () => {
    const execute = vi.fn().mockResolvedValue([]);

    const result = await listPalletMonitoring({ execute }, { limit: 1, filter: "with-stock", originalPalletsOnly: true });

    expect(result).toEqual({
      rows: [],
      total: 0,
      summary: { originalPallets: 0, cartonsOnHand: 0, occupiedLocations: 0, splitPallets: 0, reservedPallets: 0 },
    });
  });
});

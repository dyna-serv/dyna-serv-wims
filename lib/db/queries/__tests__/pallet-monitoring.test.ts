import { describe, expect, it, vi } from "vitest";
import { listStockPalletTraceability } from "../pallet-monitoring";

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
          label: "A1-01",
          cartons: 3,
        }],
      },
      {
        lot_id: "lot-1",
        pallet_id: "DSGC-PLT-000002",
        cartons: 2,
        available: 2,
        reserved: 0,
        locations: [{ id: "loc-2", label: "A1-02", cartons: 2 }],
      },
    ]);

    const result = await listStockPalletTraceability({ execute });

    expect(result["lot-1"]).toEqual([
      expect.objectContaining({ palletId: "DSGC-PLT-000001", cartonCount: 3, available: 2, reserved: 1 }),
      expect.objectContaining({ palletId: "DSGC-PLT-000002", cartonCount: 2, locations: [expect.objectContaining({ label: "A1-02", cartons: 2 })] }),
    ]);
    expect(execute).toHaveBeenCalledOnce();
  });
});

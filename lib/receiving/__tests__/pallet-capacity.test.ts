import { describe, expect, it } from "vitest";
import { packReceivingCartons, receivingPalletFootprintFits } from "../pallet-capacity";

describe("receiving pallet carton capacity", () => {
  it("uses a 3 by 3 layer when equal cartons fit that preferred arrangement", () => {
    const result = packReceivingCartons([{ itemCode: "BOX", cartonCount: 10, lengthCm: 30, widthCm: 30, heightCm: 20 }]);
    expect(result.ok).toBe(true);
    expect(result.placements.filter((placement) => placement.layer === 0)).toHaveLength(9);
    expect(result.placements.filter((placement) => placement.layer === 1)).toHaveLength(1);
    expect(result.stackHeightCm).toBe(40);
    expect(new Set(result.placements.map((placement) => `${placement.x},${placement.y},${placement.z}`)).size).toBe(10);
  });

  it("uses another carton orientation when it fits the default pallet footprint", () => {
    const result = packReceivingCartons([{ itemCode: "ROTATED", cartonCount: 1, lengthCm: 30, widthCm: 105, heightCm: 20 }]);
    expect(result.ok).toBe(true);
    expect(result.placements[0]).toMatchObject({ length: 105, width: 30 });
  });

  it("blocks missing dimensions and cartons that cannot fit either orientation", () => {
    expect(packReceivingCartons([{ itemCode: "MISSING", cartonCount: 1, lengthCm: null, widthCm: 30, heightCm: 20 }])).toMatchObject({ ok: false, error: expect.stringContaining("are required") });
    expect(packReceivingCartons([{ itemCode: "TOO-LARGE", cartonCount: 1, lengthCm: 130, widthCm: 110, heightCm: 20 }])).toMatchObject({ ok: false, error: expect.stringContaining("exceeds the 120 × 100 cm pallet footprint") });
  });

  it("enforces an optional configured per-item carton limit and verified stack height", () => {
    expect(packReceivingCartons([{ itemCode: "LIMIT", cartonCount: 5, lengthCm: 30, widthCm: 30, heightCm: 20, boxesPerPallet: 4 }])).toMatchObject({ ok: false, error: expect.stringContaining("configured limit of 4") });
    expect(packReceivingCartons([{ itemCode: "HEIGHT", cartonCount: 10, lengthCm: 30, widthCm: 30, heightCm: 20 }], { maxHeightCm: 30 })).toMatchObject({ ok: false, error: expect.stringContaining("verified 30 cm limit") });
  });

  it("does not stack different carton heights with unsupported gaps", () => {
    const result = packReceivingCartons([
      { itemCode: "SHORT", cartonCount: 10, lengthCm: 30, widthCm: 30, heightCm: 10 },
      { itemCode: "TALL", cartonCount: 4, lengthCm: 30, widthCm: 30, heightCm: 20 },
    ]);
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("different heights") });
  });

  it("honors the default pallet footprint in either orientation", () => {
    expect(receivingPalletFootprintFits(120, 100)).toBe(true);
    expect(receivingPalletFootprintFits(100, 120)).toBe(true);
    expect(receivingPalletFootprintFits(110, 100)).toBe(false);
  });
});

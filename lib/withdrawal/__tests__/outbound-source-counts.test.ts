import { describe, expect, it } from "vitest";
import { isOutboundSourceCartonCountConserved, remainingPickableCartons } from "../pallet-pick-conservation";

describe("outbound source pallet carton conservation", () => {
  it("includes picked cartons in good and conserves reserved cartons", () => {
    expect(isOutboundSourceCartonCountConserved({
      cartonsReserved: 12,
      goodCartons: 8,
      pickedCartons: 5,
      damagedCartons: 2,
      missingCartons: 2,
      spq: 24,
    })).toBe(true);
  });

  it("accepts a conserved good/damaged/missing count with picked as a good sub-count", () => {
    expect(isOutboundSourceCartonCountConserved({
      cartonsReserved: 12,
      goodCartons: 9,
      pickedCartons: 5,
      damagedCartons: 1,
      missingCartons: 2,
      spq: 24,
    })).toBe(true);
  });

  it("rejects unaccounted, negative, fractional, and picked-greater-than-good counts", () => {
    const base = { cartonsReserved: 12, goodCartons: 8, pickedCartons: 5, damagedCartons: 2, missingCartons: 2, spq: 24 };
    expect(isOutboundSourceCartonCountConserved({ ...base, missingCartons: 1 })).toBe(false);
    expect(isOutboundSourceCartonCountConserved({ ...base, damagedCartons: -1 })).toBe(false);
    expect(isOutboundSourceCartonCountConserved({ ...base, goodCartons: 5.5 })).toBe(false);
    expect(isOutboundSourceCartonCountConserved({ ...base, pickedCartons: 9 })).toBe(false);
    expect(isOutboundSourceCartonCountConserved({ ...base, spq: 0 })).toBe(false);
  });

  it("only allows picking remaining good cartons after released cartons are excluded", () => {
    expect(remainingPickableCartons(12, 7, 3)).toBe(2);
    expect(remainingPickableCartons(12, 9, 3)).toBe(0);
    expect(remainingPickableCartons(12, 10, 3)).toBeNull();
    expect(remainingPickableCartons(12, -1, 0)).toBeNull();
  });
});

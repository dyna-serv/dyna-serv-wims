import { describe, expect, it } from "vitest";
import { assessReceivingLocation, type ReceivingFitInput } from "../location-recommendations";

const base: ReceivingFitInput = {
  locationLabel: "A1-04", maximumCbm: 165, occupiedCbm: 1, maxWeightKg: 500,
  isActive: true, isMerged: false,
  occupiedWeightKg: 10, occupiedWeightVerified: true, maxPalletCount: 2, activePalletCount: 0, stagedPalletCount: 0,
  maxStackHeightCm: 180, occupiedStackHeightCm: 0, stackingAllowed: true, lengthCm: 120, widthCm: 100, heightCm: 180,
  requiredCbm: 1.2, requiredCbmVerified: true, requiredWeightKg: 20, requiredWeightVerified: true, measuredPallet: { lengthCm: 80, widthCm: 60, heightCm: 100 },
};

describe("Receiving location recommendations", () => {
  it("offers an eligible position and ranks it as a verified recommendation", () => {
    expect(assessReceivingLocation(base)).toMatchObject({ disabled: false, recommendationRank: 1, remainingCbm: 164 });
  });

  it("keeps full positions visible but disabled with the slot reason", () => {
    expect(assessReceivingLocation({ ...base, activePalletCount: 1, stagedPalletCount: 1 }))
      .toMatchObject({ disabled: true, recommendationRank: 3, reason: "Location full — 2 of 2 pallet slots occupied." });
  });

  it("keeps inactive and merged locations searchable but unavailable", () => {
    expect(assessReceivingLocation({ ...base, isActive: false })).toMatchObject({ disabled: true, reason: "Storage position is inactive." });
    expect(assessReceivingLocation({ ...base, isMerged: true })).toMatchObject({ disabled: true, reason: "Storage position is a merged component and cannot receive pallets." });
  });

  it("keeps CBM per-position and disables a pallet allocation that exceeds it", () => {
    expect(assessReceivingLocation({ ...base, maximumCbm: 2, occupiedCbm: 1.5, requiredCbm: 0.6 }))
      .toMatchObject({ disabled: true, reason: "Insufficient capacity — requires 0.60 CBM, only 0.50 CBM available." });
  });

  it("rejects known dimension, height, and weight violations", () => {
    expect(assessReceivingLocation({ ...base, measuredPallet: { lengthCm: 130, widthCm: 60, heightCm: 100 } }).disabled).toBe(true);
    expect(assessReceivingLocation({ ...base, measuredPallet: { lengthCm: 80, widthCm: 60, heightCm: 181 } }).reason)
      .toBe("Pallet height 181 cm exceeds A1-04 limit 180 cm.");
    expect(assessReceivingLocation({ ...base, requiredWeightKg: 600 }).reason)
      .toBe("Weight limit exceeded — 610.00 kg would exceed 500.00 kg.");
  });

  it("allows selection but marks missing measurements or limits for supervisor verification", () => {
    expect(assessReceivingLocation({ ...base, lengthCm: null, measuredPallet: null }))
      .toMatchObject({ disabled: false, physicalFitUnverified: true, recommendationRank: 2 });
    expect(assessReceivingLocation({ ...base, requiredWeightVerified: false, occupiedWeightVerified: false }))
      .toMatchObject({ disabled: false, physicalFitUnverified: true, recommendationRank: 2 });
    expect(assessReceivingLocation({ ...base, requiredCbmVerified: false }))
      .toMatchObject({ disabled: true, reason: "Carton CBM is not configured — capacity cannot be verified." });
  });

  it("allows rotated footprints when the configured orientation fits", () => {
    expect(assessReceivingLocation({ ...base, measuredPallet: { lengthCm: 100, widthCm: 120, heightCm: 100 } }).disabled).toBe(false);
  });

  it("rejects known stack-height violations and leaves unknown occupied stacks selectable for review", () => {
    expect(assessReceivingLocation({ ...base, activePalletCount: 1, occupiedStackHeightCm: 100 }).reason)
      .toBe("Stack height exceeds the configured 180 cm limit.");
    expect(assessReceivingLocation({ ...base, activePalletCount: 1, occupiedStackHeightCm: null }))
      .toMatchObject({ disabled: false, physicalFitUnverified: true, recommendationRank: 2 });
  });
});

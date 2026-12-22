import { describe, expect, it } from "vitest";
import { assessReceivingLocation, type ReceivingFitInput } from "../location-recommendations";

const base: ReceivingFitInput = {
  locationLabel: "A1-04", maximumCbm: 165, occupiedCbm: 1,
  isActive: true, isMerged: false,
  maxPalletCount: 2, activePalletCount: 0, stagedPalletCount: 0,
  requiredCbm: 1.2, requiredCbmVerified: true,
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

  it("does not require physical dimensions or weight to select an otherwise eligible location", () => {
    expect(assessReceivingLocation(base)).toMatchObject({ disabled: false, recommendationRank: 1 });
    expect(assessReceivingLocation({ ...base, requiredCbmVerified: false }))
      .toMatchObject({ disabled: true, reason: "Carton CBM is not configured — capacity cannot be verified." });
  });
});

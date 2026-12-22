export type ReceivingFitInput = {
  locationLabel: string;
  isActive: boolean;
  isMerged: boolean;
  maximumCbm: number;
  occupiedCbm: number;
  maxPalletCount: number;
  activePalletCount: number;
  stagedPalletCount: number;
  requiredCbm: number;
  requiredCbmVerified: boolean;
};

export type ReceivingFitAssessment = {
  disabled: boolean;
  reason: string;
  recommendationRank: number;
  remainingCbm: number;
};

/** UI recommendation; commit-time SQL revalidates active status and capacity. */
export function assessReceivingLocation(input: ReceivingFitInput): ReceivingFitAssessment {
  const remainingCbm = Math.max(0, input.maximumCbm - input.occupiedCbm);
  const palletCount = input.activePalletCount + input.stagedPalletCount;
  const cbmUnverified = !input.requiredCbmVerified || input.requiredCbm <= 0;
  const cbmInsufficient = !cbmUnverified && input.requiredCbm > remainingCbm + 1e-6;
  const reason = !input.isActive
    ? "Storage position is inactive."
    : input.isMerged
      ? "Storage position is a merged component and cannot receive pallets."
      : input.maximumCbm <= 0
        ? "Storage capacity is not configured."
        : palletCount >= input.maxPalletCount
          ? `Location full — ${palletCount} of ${input.maxPalletCount} pallet slots occupied.`
          : cbmUnverified
            ? "Carton CBM is not configured — capacity cannot be verified."
            : cbmInsufficient
              ? `Insufficient capacity — requires ${input.requiredCbm.toFixed(2)} CBM, only ${remainingCbm.toFixed(2)} CBM available.`
              : "";
  const disabled = Boolean(reason);
  return {
    disabled,
    reason: reason || `Storage · ${remainingCbm.toFixed(2)} CBM available`,
    recommendationRank: disabled ? 3 : 1,
    remainingCbm,
  };
}

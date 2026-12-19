export type ReceivingFitInput = {
  locationLabel: string;
  isActive: boolean;
  isMerged: boolean;
  maximumCbm: number;
  occupiedCbm: number;
  maxWeightKg: number | null;
  occupiedWeightKg: number;
  occupiedWeightVerified: boolean;
  maxPalletCount: number;
  activePalletCount: number;
  stagedPalletCount: number;
  maxStackHeightCm: number | null;
  occupiedStackHeightCm: number | null;
  stackingAllowed: boolean;
  lengthCm: number | null;
  widthCm: number | null;
  heightCm: number | null;
  requiredCbm: number;
  requiredCbmVerified: boolean;
  requiredWeightKg: number;
  requiredWeightVerified: boolean;
  measuredPallet: { lengthCm: number; widthCm: number; heightCm: number } | null;
};

export type ReceivingFitAssessment = {
  disabled: boolean;
  reason: string;
  physicalFitUnverified: boolean;
  stackingFitUnverified: boolean;
  recommendationRank: number;
  remainingCbm: number;
};

/** Shared UI recommendation assessment; commit-time SQL remains authoritative. */
export function assessReceivingLocation(input: ReceivingFitInput): ReceivingFitAssessment {
  const remainingCbm = Math.max(0, input.maximumCbm - input.occupiedCbm);
  const palletCount = input.activePalletCount + input.stagedPalletCount;
  const slotsFull = palletCount >= input.maxPalletCount;
  const cbmUnverified = !input.requiredCbmVerified || input.requiredCbm <= 0;
  const cbmInsufficient = !cbmUnverified && input.requiredCbm > remainingCbm + 1e-6;
  const weightInsufficient = input.maxWeightKg !== null && input.maxWeightKg > 0 && input.requiredWeightKg > 0 &&
    input.occupiedWeightKg + input.requiredWeightKg > input.maxWeightKg + 0.001;
  let dimensionFailure = "";
  if (input.measuredPallet && input.lengthCm && input.widthCm && input.heightCm) {
    const footprintFits = (input.measuredPallet.lengthCm <= input.lengthCm && input.measuredPallet.widthCm <= input.widthCm) ||
      (input.measuredPallet.widthCm <= input.lengthCm && input.measuredPallet.lengthCm <= input.widthCm);
    if (!footprintFits) dimensionFailure = `Pallet footprint exceeds ${input.locationLabel} dimensions.`;
    else if (input.measuredPallet.heightCm > input.heightCm) {
      dimensionFailure = `Pallet height ${input.measuredPallet.heightCm} cm exceeds ${input.locationLabel} limit ${input.heightCm} cm.`;
    }
  }
  const stackingFitUnverified = palletCount > 0 && input.maxPalletCount > 1 &&
    (!input.maxStackHeightCm || input.occupiedStackHeightCm === null || !input.measuredPallet);
  const physicalFitUnverified = !input.lengthCm || !input.widthCm || !input.heightCm || !input.maxWeightKg ||
    !input.measuredPallet || !input.requiredWeightVerified || input.requiredWeightKg <= 0 || !input.occupiedWeightVerified;
  const stackExceedsLimit = palletCount > 0 && input.maxPalletCount > 1 && input.stackingAllowed &&
    input.maxStackHeightCm !== null && input.occupiedStackHeightCm !== null && input.measuredPallet !== null &&
    input.occupiedStackHeightCm + input.measuredPallet.heightCm > Math.min(input.maxStackHeightCm, input.heightCm ?? Number.POSITIVE_INFINITY);
  const stackingForbidden = palletCount > 0 && input.maxPalletCount > 1 && !input.stackingAllowed;
  const reason = !input.isActive
    ? "Storage position is inactive."
    : input.isMerged
      ? "Storage position is a merged component and cannot receive pallets."
    : input.maximumCbm <= 0
      ? "Storage capacity is not configured."
    : slotsFull
    ? `Location full — ${palletCount} of ${input.maxPalletCount} pallet slots occupied.`
      : cbmUnverified
        ? "Carton CBM is not configured — capacity cannot be verified."
      : cbmInsufficient
        ? `Insufficient capacity — requires ${input.requiredCbm.toFixed(2)} CBM, only ${remainingCbm.toFixed(2)} CBM available.`
      : weightInsufficient
        ? `Weight limit exceeded — ${(input.occupiedWeightKg + input.requiredWeightKg).toFixed(2)} kg would exceed ${input.maxWeightKg!.toFixed(2)} kg.`
        : dimensionFailure || (stackExceedsLimit
          ? `Stack height exceeds the configured ${Math.min(input.maxStackHeightCm!, input.heightCm ?? input.maxStackHeightCm!)} cm limit.`
          : stackingForbidden ? `Pallet stacking is not allowed at ${input.locationLabel}.` : "");
  const disabled = Boolean(reason);
  return {
    disabled,
    reason: reason || `Storage · ${remainingCbm.toFixed(2)} CBM available${stackingFitUnverified ? " · stacking fit not verified" : physicalFitUnverified ? " · physical fit not verified" : ""}`,
    physicalFitUnverified: physicalFitUnverified || stackingFitUnverified,
    stackingFitUnverified,
    recommendationRank: disabled ? 3 : physicalFitUnverified || stackingFitUnverified ? 2 : 1,
    remainingCbm,
  };
}

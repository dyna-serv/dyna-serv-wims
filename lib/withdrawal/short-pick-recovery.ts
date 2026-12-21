/** Split an approved replacement from a pick line without losing cartons or units. */
export function splitDemandForRecovery(
  totalUnits: number,
  totalCartons: number,
  spq: number,
  recoveryCartons: number,
) {
  if (![totalUnits, totalCartons, spq, recoveryCartons].every(Number.isSafeInteger)
      || totalUnits <= 0 || totalCartons <= 0 || spq <= 0 || recoveryCartons <= 0
      || totalUnits !== totalCartons * spq || recoveryCartons > totalCartons) return null;
  const alternateUnits = recoveryCartons * spq;
  return {
    originalUnits: totalUnits - alternateUnits,
    originalCartons: totalCartons - recoveryCartons,
    alternateUnits,
    alternateCartons: recoveryCartons,
  };
}

export function canReserveRecoveryCartons(availableCartons: number, requestedCartons: number): boolean {
  return Number.isSafeInteger(availableCartons) && Number.isSafeInteger(requestedCartons)
    && availableCartons >= 0 && requestedCartons > 0 && availableCartons >= requestedCartons;
}

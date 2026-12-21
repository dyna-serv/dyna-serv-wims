export type PickAllocationConservation = {
  status: string;
  cartonsReserved: number;
  quantityReserved: number;
  cartonsPicked: number;
  quantityPicked: number;
  cartonsReleased: number;
  quantityReleased: number;
  pickCondition?: "good" | "missing" | "damaged";
  recoveryApplied?: boolean;
};

/** A short stop is dispatchable only after every reserved carton is either picked or released. */
export function isResolvedPickAllocation(row: PickAllocationConservation): boolean {
  const quantitiesConserved = row.cartonsPicked + row.cartonsReleased === row.cartonsReserved
    && row.quantityPicked + row.quantityReleased === row.quantityReserved;
  if (!quantitiesConserved || row.cartonsPicked < 0 || row.quantityPicked < 0 || row.cartonsReleased < 0 || row.quantityReleased < 0) return false;
  // Damaged cartons leave this source stop for inspection and are released
  // from its reservation. Keep the allocation blocked until a terminal
  // supervisor disposition is recorded and any approved alternate is applied.
  if (row.pickCondition === "damaged" && row.recoveryApplied !== true) return false;
  if (row.status === "short" && row.cartonsPicked < row.cartonsReserved && row.recoveryApplied !== true) return false;
  return row.status === "picked"
    ? row.pickCondition !== "missing" && row.cartonsPicked === row.cartonsReserved && row.quantityPicked === row.quantityReserved
    : row.status === "short";
}

export function hasPickedQuantity(row: PickAllocationConservation): boolean {
  return row.cartonsPicked > 0 && row.quantityPicked > 0;
}

/** Cartons still safe to pick after an approved physical release was posted. */
export function remainingPickableCartons(cartonsReserved: number, cartonsPicked: number, cartonsReleased: number): number | null {
  const values = [cartonsReserved, cartonsPicked, cartonsReleased];
  if (values.some((value) => !Number.isSafeInteger(value) || value < 0) || cartonsPicked + cartonsReleased > cartonsReserved) return null;
  return cartonsReserved - cartonsPicked - cartonsReleased;
}

export type OutboundManifestCount = {
  itemId: string;
  lotId: string;
  cartonsExpected: number;
  quantityExpected: number;
  cartonsObserved: number;
  quantityObserved: number;
  condition: string;
};

export type OutboundSourceCartonCounts = {
  cartonsReserved: number;
  /** Cumulative good cartons, including picked and still-at-source cartons. */
  goodCartons: number;
  /** Picked cartons are a sub-count of goodCartons. */
  pickedCartons: number;
  damagedCartons: number;
  missingCartons: number;
  spq: number;
};

/** Validate the approved cumulative source-pallet recount before any stock write. */
export function isOutboundSourceCartonCountConserved(counts: OutboundSourceCartonCounts): boolean {
  const values = [counts.cartonsReserved, counts.goodCartons, counts.pickedCartons,
    counts.damagedCartons, counts.missingCartons, counts.spq];
  if (values.some((value) => !Number.isSafeInteger(value) || value < 0) || counts.spq < 1) return false;
  return counts.pickedCartons <= counts.goodCartons
    && counts.goodCartons + counts.damagedCartons + counts.missingCartons === counts.cartonsReserved;
}

/**
 * A manifest reconciles when every frozen row is counted exactly and every
 * unexpected item/lot previously observed on the outbound pallet has a
 * recount showing zero cartons/units in good condition.
 */
export function isOutboundManifestReconciled(
  expectedRows: OutboundManifestCount[],
  observations: OutboundManifestCount[],
): boolean {
  if (expectedRows.length === 0) return false;
  const expectedByKey = new Map(expectedRows.map((row) => [`${row.itemId}|${row.lotId}`, row]));
  if (expectedByKey.size !== expectedRows.length) return false;

  for (const expected of expectedRows) {
    const actual = observations.find((row) => row.itemId === expected.itemId && row.lotId === expected.lotId);
    if (!actual || actual.cartonsObserved !== expected.cartonsExpected
        || actual.quantityObserved !== expected.quantityExpected || actual.condition !== "good") return false;
  }

  return observations.every((row) => {
    if (expectedByKey.has(`${row.itemId}|${row.lotId}`)) return true;
    return row.cartonsObserved === 0 && row.quantityObserved === 0 && row.condition === "good";
  });
}

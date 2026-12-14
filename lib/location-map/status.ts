export type LocationMapStatus =
  | "unavailable"
  | "available"
  | "occupied"
  | "near_capacity"
  | "full";

export type LocationMapStatusInput = {
  isActive: boolean;
  maxCbmCapacity: number | string | null | undefined;
  occupiedCbm: number | string | null | undefined;
  isMapped?: boolean;
};

export type LocationCapacitySummary = {
  capacityCbm: number | null;
  occupiedCbm: number;
  availableCbm: number | null;
  excessCbm: number | null;
  utilizationPct: number | null;
  fillPct: number;
};

/** Shared capacity presentation. Fill is bounded; reported use and excess are not. */
export function getLocationCapacitySummary(
  maxCbmCapacity: number | string | null | undefined,
  occupiedCbm: number | string | null | undefined,
): LocationCapacitySummary {
  const rawCapacity = Number(maxCbmCapacity);
  const capacityCbm = Number.isFinite(rawCapacity) && rawCapacity > 0 ? rawCapacity : null;
  const rawOccupied = Number(occupiedCbm);
  const occupied = Number.isFinite(rawOccupied) ? Math.max(0, rawOccupied) : 0;
  if (capacityCbm === null) {
    return {
      capacityCbm: null,
      occupiedCbm: occupied,
      availableCbm: null,
      excessCbm: null,
      utilizationPct: null,
      fillPct: 0,
    };
  }
  const utilizationPct = occupied / capacityCbm * 100;
  return {
    capacityCbm,
    occupiedCbm: occupied,
    availableCbm: Math.max(0, capacityCbm - occupied),
    excessCbm: Math.max(0, occupied - capacityCbm),
    utilizationPct,
    fillPct: Math.min(100, utilizationPct),
  };
}

/**
 * A mapped rack slot is usable when it is empty, even if an older location
 * row has stale inactive/capacity metadata. Keep unavailable for records
 * outside the reference geometry, but render mapped empty slots as available.
 */
export function getMapCellDisplayStatus(
  status: LocationMapStatus | undefined,
  occupiedCbm: number | string | null | undefined,
): Exclude<LocationMapStatus, "unavailable"> {
  if (status !== undefined && status !== "unavailable") return status;
  return Number(occupiedCbm ?? 0) > 0 ? "occupied" : "available";
}

export function getLocationMapStatus({
  isActive,
  maxCbmCapacity,
  occupiedCbm,
  isMapped = true,
}: LocationMapStatusInput): LocationMapStatus {
  const capacity = Number(maxCbmCapacity ?? 0);
  if (!isActive || !isMapped || !Number.isFinite(capacity) || capacity <= 0) return "unavailable";

  const occupied = Math.max(0, Number(occupiedCbm ?? 0));
  const utilization = occupied / capacity;

  if (occupied <= 0) return "available";
  if (utilization >= 0.9) return "full";
  if (utilization >= 0.75) return "near_capacity";
  return "occupied";
}

export function getLocationUtilizationPct(
  maxCbmCapacity: number | string | null | undefined,
  occupiedCbm: number | string | null | undefined,
): number | null {
  const utilization = getLocationCapacitySummary(maxCbmCapacity, occupiedCbm).utilizationPct;
  return utilization === null ? null : Math.round(utilization * 10) / 10;
}


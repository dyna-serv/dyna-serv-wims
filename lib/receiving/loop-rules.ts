// Pure rules for the receiving line loop. No DB access.
// R-SP-3, R-SP-10, R-SP-11, R-PL-2, R-PP-7.

// DSGC-PLT-YYYYMMDD-NNNNNN with a calendar-shaped date (year 2000-2099, month
// 01-12, day 01-31). Only the server issues IDs in this format (R-PL-1, R-PL-2).
export const PALLET_ID_PATTERN = /^DSGC-PLT-20\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])-\d{6}$/;
export const MAX_SPLIT_CHILDREN = 50;

/** Trim all surrounding whitespace including NBSP (same as the pallets index, 0079), then upper-case. */
export function normalisePalletId(value: string): string {
  return value.replace(/^[\s\u00a0]+|[\s\u00a0]+$/g, "").toUpperCase();
}

export function isWholePositive(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n > 0;
}

export function cleanLotNumber(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const t = value.trim();
  return t.length >= 1 && t.length <= 100 ? t : null;
}

export type SplitPlan =
  | { ok: true; childCounts: number[]; remainder: number }
  | { ok: false; code: "split_invalid" | "split_count_mismatch"; difference?: number };

/** Child counts + parent remainder must equal the original count (R-SP-11). */
export function planSplit(parentCount: number, childCounts: readonly unknown[], remainder: unknown): SplitPlan {
  if (childCounts.length === 0 || childCounts.length > MAX_SPLIT_CHILDREN) return { ok: false, code: "split_invalid" };
  if (!childCounts.every(isWholePositive) || !isWholePositive(remainder)) return { ok: false, code: "split_invalid" };
  const counts = childCounts as number[];
  const total = counts.reduce((a, b) => a + b, 0) + remainder;
  if (total !== parentCount) return { ok: false, code: "split_count_mismatch", difference: total - parentCount };
  return { ok: true, childCounts: counts, remainder };
}

/** WRR unit_cbm is per carton; SPQ affects pieces, not pallet volume. */
export function palletCbm(cartons: number, _spq: number, unitCbm: number): number {
  return cartons * unitCbm;
}

export function fitsCapacity(cbm: number, maxCbm: number | null): boolean {
  if (maxCbm === null) return true;
  // Small tolerance for decimal(10,4) rounding.
  return cbm <= maxCbm + 1e-9;
}

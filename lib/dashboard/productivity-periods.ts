export type ProductivityPeriod = "today" | "week";

export type ProductivityPeriodBounds = {
  currentStart: Date;
  currentEnd: Date;
  previousStart: Date;
  previousEnd: Date;
  asOf: Date;
};

export type ProductivityShiftRange = { from: string; to: string };

/** Inclusive Manila calendar dates, bounded to 90 days and capped at the current instant. */
export function getProductivityShiftBounds(range: ProductivityShiftRange, now: Date): { start: Date; end: Date } | null {
  if (Number.isNaN(now.valueOf())) return null;
  const parse = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
    const utc = Date.parse(`${value}T00:00:00Z`);
    return Number.isFinite(utc) && new Date(utc).toISOString().slice(0, 10) === value ? utc : NaN;
  };
  const from = parse(range.from);
  const to = parse(range.to);
  const day = 86_400_000;
  const offset = 8 * 60 * 60 * 1000;
  const today = Math.floor((now.valueOf() + offset) / day) * day;
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from || to > today || (to - from) / day >= 90) return null;
  return { start: new Date(from - offset), end: new Date(Math.min(to + day - offset, now.valueOf())) };
}

/** Half-open intervals in the warehouse's Asia/Manila business timezone. */
export function getProductivityPeriodBounds(period: ProductivityPeriod, now: Date): ProductivityPeriodBounds {
  if (Number.isNaN(now.valueOf())) throw new Error("Invalid comparison time.");
  const dayMs = 86_400_000;
  const offsetMs = 8 * 60 * 60 * 1000;
  const local = new Date(now.valueOf() + offsetMs);
  const localDay = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  const daysSinceMonday = (new Date(localDay).getUTCDay() + 6) % 7;
  const currentStart = new Date(localDay - offsetMs - (period === "week" ? daysSinceMonday * dayMs : 0));
  const previousStart = new Date(currentStart.valueOf() - (period === "week" ? 7 : 1) * dayMs);
  const elapsed = now.valueOf() - currentStart.valueOf();
  const previousEnd = new Date(Math.min(currentStart.valueOf(), previousStart.valueOf() + elapsed));
  return { currentStart, currentEnd: new Date(now), previousStart, previousEnd, asOf: new Date(now) };
}

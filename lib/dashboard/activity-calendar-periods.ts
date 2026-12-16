const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

export type ActivityCalendarBounds = {
  start: Date;
  end: Date;
};

/**
 * Returns the half-open UTC interval for a Manila calendar month.
 * Future months are rejected, and the current month is capped at `now` so
 * the historical activity view cannot imply scheduled warehouse work.
 */
export function getActivityCalendarMonthBounds(
  year: number,
  month: number,
  now: Date = new Date(),
): ActivityCalendarBounds | null {
  if (
    !Number.isInteger(year) || year < 1900 ||
    !Number.isInteger(month) || month < 1 || month > 12 ||
    Number.isNaN(now.valueOf())
  ) {
    return null;
  }

  const manilaMonthStartUtc = (targetYear: number, targetMonth: number) =>
    new Date(Date.UTC(targetYear, targetMonth - 1, 1) - MANILA_OFFSET_MS);
  const start = manilaMonthStartUtc(year, month);
  const endOfMonth = manilaMonthStartUtc(year + (month === 12 ? 1 : 0), month === 12 ? 1 : month + 1);
  const nowInManila = new Date(now.valueOf() + MANILA_OFFSET_MS);
  const currentMonthStart = manilaMonthStartUtc(nowInManila.getUTCFullYear(), nowInManila.getUTCMonth() + 1);

  if (start > now || start > currentMonthStart) return null;

  return {
    start,
    end: endOfMonth > now ? now : endOfMonth,
  };
}

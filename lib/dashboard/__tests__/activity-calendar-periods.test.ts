import { describe, expect, it } from "vitest";
import { getActivityCalendarMonthBounds } from "@/lib/dashboard/activity-calendar-periods";

describe("dashboard activity calendar — Asia/Manila month boundaries", () => {
  it("maps a past Manila calendar month to a half-open UTC interval", () => {
    const bounds = getActivityCalendarMonthBounds(2024, 2, new Date("2026-12-15T16:00:00.000Z"));

    expect(bounds).toEqual({
      start: new Date("2024-01-31T16:00:00.000Z"),
      end: new Date("2024-02-29T16:00:00.000Z"),
    });
  });

  it("starts the current month at Manila midnight and caps its end at now", () => {
    const now = new Date("2026-12-16T01:00:00.000Z");

    expect(getActivityCalendarMonthBounds(2026, 12, now)).toEqual({
      start: new Date("2026-11-30T16:00:00.000Z"),
      end: now,
    });
  });

  it("uses the Manila calendar month when UTC has already crossed month-end", () => {
    const now = new Date("2026-12-31T16:30:00.000Z");

    expect(getActivityCalendarMonthBounds(2027, 1, now)).toEqual({
      start: new Date("2026-12-31T16:00:00.000Z"),
      end: now,
    });
    expect(getActivityCalendarMonthBounds(2027, 2, now)).toBeNull();
  });

  it("rejects future months so the historical calendar cannot imply scheduled activity", () => {
    expect(getActivityCalendarMonthBounds(2027, 1, new Date("2026-12-16T01:00:00.000Z"))).toBeNull();
  });

  it.each([
    [2026, 0],
    [2026, 13],
    [1899, 12],
    [Number.NaN, 12],
  ])("rejects invalid year/month input (%s, %s)", (year, month) => {
    expect(getActivityCalendarMonthBounds(year, month, new Date("2026-12-16T01:00:00.000Z"))).toBeNull();
  });
});

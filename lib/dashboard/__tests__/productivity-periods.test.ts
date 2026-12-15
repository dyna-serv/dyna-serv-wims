import { describe, expect, it } from "vitest";
import { getProductivityPeriodBounds, getProductivityShiftBounds } from "@/lib/dashboard/productivity-periods";

describe("daily productivity R5 and R9 — Manila period boundaries", () => {
  it("compares today with the same elapsed time yesterday", () => {
    const now = new Date("2026-12-15T05:30:00.000Z");
    expect(getProductivityPeriodBounds("today", now)).toEqual({
      currentStart: new Date("2026-12-14T16:00:00.000Z"),
      currentEnd: now,
      previousStart: new Date("2026-12-13T16:00:00.000Z"),
      previousEnd: new Date("2026-12-14T05:30:00.000Z"),
      asOf: now,
    });
  });

  it("starts weeks on Monday and compares equal elapsed time", () => {
    const now = new Date("2026-12-15T05:30:00.000Z");
    expect(getProductivityPeriodBounds("week", now)).toEqual({
      currentStart: new Date("2026-12-13T16:00:00.000Z"),
      currentEnd: now,
      previousStart: new Date("2026-12-06T16:00:00.000Z"),
      previousEnd: new Date("2026-12-08T05:30:00.000Z"),
      asOf: now,
    });
  });

  it("handles Manila Monday midnight with an empty elapsed comparison", () => {
    const now = new Date("2026-12-13T16:00:00.000Z");
    const bounds = getProductivityPeriodBounds("week", now);
    expect(bounds.currentStart).toEqual(now);
    expect(bounds.currentEnd).toEqual(now);
    expect(bounds.previousStart).toEqual(new Date("2026-12-06T16:00:00.000Z"));
    expect(bounds.previousEnd).toEqual(bounds.previousStart);
  });
});

describe("daily productivity R5 — selected shift dates", () => {
  const now = new Date("2026-12-15T05:30:00.000Z");

  it("uses inclusive Manila dates with an exclusive end capped at now", () => {
    expect(getProductivityShiftBounds({ from: "2026-12-14", to: "2026-12-15" }, now))
      .toEqual({ start: new Date("2026-12-13T16:00:00.000Z"), end: now });
    expect(getProductivityShiftBounds({ from: "2026-12-14", to: "2026-12-14" }, now))
      .toEqual({ start: new Date("2026-12-13T16:00:00.000Z"), end: new Date("2026-12-14T16:00:00.000Z") });
  });

  it.each([
    { from: "2026-02-30", to: "2026-03-01" },
    { from: "2026-12-15", to: "2026-12-14" },
    { from: "2026-12-15", to: "2026-12-16" },
    { from: "2026-01-01", to: "2026-12-15" },
  ])("rejects invalid, reversed, future or excessive date ranges", (range) => {
    expect(getProductivityShiftBounds(range, now)).toBeNull();
  });
});

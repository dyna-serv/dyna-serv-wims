import { describe, expect, it } from "vitest";
import { defaultReportPanels, parseReportPanels, REPORT_PANEL_KEYS, reportWorkspaceStorageKey } from "../workspace";
import { parseSavedReportRange, reportRangeFromParams, reportRangeInstants } from "../filters";

describe("report workspace preferences", () => {
  it("removes financial panels when access is revoked", () => {
    const saved = defaultReportPanels(REPORT_PANEL_KEYS, true);
    const restored = parseReportPanels(saved, REPORT_PANEL_KEYS, false);
    expect(restored?.map((panel) => panel.key)).not.toContain("vmi");
    expect(restored?.map((panel) => panel.key)).not.toContain("trading");
  });

  it("rejects invalid layouts and scopes storage by account", () => {
    const saved = defaultReportPanels(REPORT_PANEL_KEYS, true);
    expect(parseReportPanels([{ ...saved[0], w: 99 }], REPORT_PANEL_KEYS, true)).toBeNull();
    expect(parseReportPanels([saved[0], saved[0]], REPORT_PANEL_KEYS, true)).toBeNull();
    expect(reportWorkspaceStorageKey("a")).not.toBe(reportWorkspaceStorageKey("b"));
  });
});

describe("report date ranges", () => {
  it("validates dates and bounds the range", () => {
    const now = new Date("2026-12-15T01:00:00Z");
    expect(reportRangeFromParams({ from: "2026-02-30", to: "2026-12-15" }, now).from).toBe("2026-11-16");
    expect(reportRangeFromParams({ from: "2020-01-01", to: "2026-12-15" }, now).from).toBe("2026-11-16");
    const range = reportRangeFromParams({ from: "2026-12-01", to: "2026-12-02", interval: "weekly", flow: "vmi" }, now);
    expect(range.interval).toBe("weekly");
    expect(range.flow).toBe("vmi");
    expect(reportRangeInstants(range).startDate.toISOString()).toBe("2026-11-30T16:00:00.000Z");
    expect(parseSavedReportRange(range)).toEqual(range);
    expect(parseSavedReportRange({ ...range, flow: "admin" })).toBeNull();
    expect(reportRangeFromParams({ flow: "admin" }, now).flow).toBe("all");
  });
});

// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ProductivityWidget } from "../ProductivityWidget";
import { getProductivityPeriodBounds } from "@/lib/dashboard/productivity-periods";
import type { DashboardProductivity } from "@/lib/dashboard/productivity";

vi.mock("recharts", () => ({
  ResponsiveContainer: () => null, BarChart: () => null, CartesianGrid: () => null,
  XAxis: () => null, YAxis: () => null, Tooltip: () => null, Bar: () => null,
}));

function fixture(): DashboardProductivity {
  const forbidden = { state: "forbidden", data: null } as const;
  const bounds = getProductivityPeriodBounds("today", new Date("2026-12-15T04:00:00Z"));
  return {
    bounds, shiftBounds: { start: bounds.currentStart, end: bounds.currentEnd },
    queue: { approvals: forbidden, inspections: forbidden, discrepancies: forbidden, picks: forbidden },
    alerts: { lowStock: forbidden, overdueApprovals: forbidden },
    summary: { receiving: forbidden, outgoing: forbidden, unresolved: { approvals: null, inspections: null, discrepancies: null, picks: null } },
    comparison: { receiving: forbidden, outgoing: forbidden },
    warehouse: { aging: forbidden, stockCounts: forbidden, occupancy: forbidden },
  };
}

describe("productivity widget presentation", () => {
  it("distinguishes empty and unavailable data and omits forbidden queue sections", () => {
    const data = fixture();
    data.queue.approvals = { state: "empty", data: { items: [], total: 0 } };
    data.queue.picks = { state: "unavailable", data: null };
    render(<ProductivityWidget widgetKey="work-queue" title="My work" data={data} />);
    expect(screen.getByText("No matching records.")).toBeInTheDocument();
    expect(screen.getByText(/Data is unavailable/)).toBeInTheDocument();
    expect(screen.queryByText("Inspections")).not.toBeInTheDocument();
  });

  it("labels comparison periods and provides readable values", () => {
    const data = fixture();
    data.comparison.receiving = { state: "ready", data: { current: 8, previous: 5 } };
    render(<ProductivityWidget widgetKey="period-comparison" title="Comparison" data={data} period="week" />);
    expect(screen.getByText(/This week vs last week/)).toBeInTheDocument();
    expect(screen.getByText(/Receiving documents · 8 current \/ 5 previous/)).toBeInTheDocument();
  });

  it("shows linked stock count progress with an accessible value", () => {
    const data = fixture();
    data.warehouse.stockCounts = { state: "ready", data: [{ id: "count-1", label: "COUNT-1", href: "/inventory?tab=stock-count&count=count-1", counted: 3, total: 8 }] };
    render(<ProductivityWidget widgetKey="stock-count-progress" title="Stock counts" data={data} />);
    expect(screen.getByRole("link", { name: "COUNT-1" })).toHaveAttribute("href", "/inventory?tab=stock-count&count=count-1");
    expect(screen.getByText("3 of 8 lines counted")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "COUNT-1 count progress" })).toHaveAttribute("value", "3");
  });
});

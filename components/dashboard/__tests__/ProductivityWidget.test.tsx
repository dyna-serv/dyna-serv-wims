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

  it("shows the four existing Current Work metrics in a compact card grid with unavailable counts kept distinct", () => {
    const data = fixture();
    data.queue.approvals = { state: "ready", data: { total: 3, items: [{ id: "approval-1", label: "AP-1", href: "/approvals/AP-1" }] } };
    data.queue.inspections = { state: "unavailable", data: null };
    data.queue.discrepancies = { state: "empty", data: { total: 0, items: [] } };
    data.queue.picks = { state: "ready", data: { total: 5, items: [] } };

    render(<ProductivityWidget widgetKey="work-queue" title="Current Work" data={data} />);

    expect(screen.getByTestId("current-work-grid").className).toContain("currentWorkGrid");
    expect(screen.getByTestId("current-work-grid").className).not.toContain("min-[420px]");
    expect(screen.getByText("Approvals")).toBeInTheDocument();
    expect(screen.getByText("Inspections")).toBeInTheDocument();
    expect(screen.getByText("Receiving discrepancies")).toBeInTheDocument();
    expect(screen.getByText("Pick lists")).toBeInTheDocument();
    expect(screen.getByLabelText("3 approvals")).toBeInTheDocument();
    expect(screen.getByLabelText("Inspections count unavailable")).toHaveTextContent("—");
    expect(screen.getByRole("link", { name: "AP-1" })).toHaveAttribute("href", "/approvals/AP-1");
    expect(screen.getAllByText("Data is unavailable. Refresh the dashboard to try again.").length).toBeGreaterThan(0);
  });

  it("keeps receiving discrepancies in Current Work instead of repeating them under Needs Attention", () => {
    const data = fixture();
    data.queue.discrepancies = { state: "empty", data: { total: 0, items: [] } };
    data.alerts.lowStock = { state: "empty", data: [] };
    data.alerts.overdueApprovals = { state: "empty", data: [] };

    render(<>
      <ProductivityWidget widgetKey="work-queue" title="Current Work" data={data} />
      <ProductivityWidget widgetKey="actionable-alerts" title="Needs Attention" data={data} />
    </>);

    expect(screen.getAllByText("Receiving discrepancies")).toHaveLength(1);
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

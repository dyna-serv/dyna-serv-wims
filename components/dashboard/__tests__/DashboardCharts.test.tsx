// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { FlowMovementChart } from "../FlowMovementChart";
import { LocationOccupancyChart } from "../LocationOccupancyChart";
import { WeeklyTrendChart } from "@/components/analytics/WeeklyTrendChart";

vi.mock("@/components/analytics/chart-primitives", () => ({
  ResponsiveContainer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  BarChart: ({ children }: { children: ReactNode }) => <div data-testid="bar-chart">{children}</div>,
  LineChart: ({ children }: { children: ReactNode }) => <div data-testid="line-chart">{children}</div>,
  AreaChart: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  PieChart: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Pie: ({ data, children }: { data: Array<{ name: string; volume: number }>; children: ReactNode }) =>
    <div data-testid="pie" data-values={JSON.stringify(data)}>{children}</div>,
  Cell: () => null, Bar: () => null, Line: () => null, Area: () => null,
  XAxis: () => null, YAxis: () => null, CartesianGrid: () => null, Tooltip: () => null,
}));

describe("dashboard charts", () => {
  it("shows columns for one period and never substitutes all flows for a missing model", () => {
    render(<FlowMovementChart initialData={{ all: [{ month: "December", inbound: 10, outbound: 2, flowType: "all" }] }} />);
    expect(screen.getByTestId("bar-chart")).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Monthly Flow Movement" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "VMI" }));
    expect(screen.getByRole("status")).toHaveTextContent("No movement data for this period");
    expect(screen.queryByTestId("bar-chart")).not.toBeInTheDocument();
  });

  it("shows a line for multiple weekly periods and columns for one", () => {
    const { rerender } = render(<WeeklyTrendChart data={[{ period: "Week 1", qty: 8, cbm: 3 }]} />);
    expect(screen.getByTestId("bar-chart")).toBeInTheDocument();
    rerender(<WeeklyTrendChart data={[{ period: "Week 1", qty: 8, cbm: 3 }, { period: "Week 2", qty: 9, cbm: 4 }]} />);
    expect(screen.getByTestId("line-chart")).toBeInTheDocument();
  });

  it("uses available capacity in the ring and lists individual zones", () => {
    render(<LocationOccupancyChart initialData={[{ name: "Zone A", color: "#123456", value: 1, cbmUsed: 1, cbmTotal: 1000 }]} />);
    expect(screen.getByText("<1%")).toBeInTheDocument();
    expect(JSON.parse(screen.getByTestId("pie").getAttribute("data-values")!)).toEqual([
      expect.objectContaining({ name: "Allocated", volume: 1 }),
      expect.objectContaining({ name: "Available", volume: 999 }),
    ]);
    expect(screen.getByRole("list", { name: "Largest zone allocations" })).toHaveTextContent("Zone A");
  });
});

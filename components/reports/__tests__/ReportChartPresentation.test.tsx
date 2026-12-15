 // @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ThroughputSection } from "../ThroughputSection";
import { TradingMarginSection } from "../TradingMarginSection";

afterEach(cleanup);

describe("report chart presentation", () => {
  it("distinguishes unavailable movement data from an empty period", () => {
    const view = render(<ThroughputSection />);
    expect(screen.getByRole("status")).toHaveTextContent("Movement data is unavailable");
    view.rerender(<ThroughputSection initialData={[]} />);
    expect(screen.getByRole("status")).toHaveTextContent("No movements match the selected period");
  });

  it("summarizes and exposes the source values for a single period", () => {
    render(<ThroughputSection initialData={[{ label: "December", inboundQty: 25, outboundQty: 12 }]} />);
    expect(screen.getAllByText("25").length).toBeGreaterThan(0);
    expect(screen.getAllByText("12").length).toBeGreaterThan(0);
    expect(screen.getByText("A single period is shown as columns.")).toBeInTheDocument();
    fireEvent.click(screen.getByText("View movement data"));
    const table = screen.getByRole("table", { name: "Movement throughput" });
    expect(within(table).getByRole("row", { name: "December 25 12" })).toBeInTheDocument();
  });

  it("keeps an unavailable trading read separate from an empty history", () => {
    const view = render(<TradingMarginSection />);
    expect(screen.getByRole("status")).toHaveTextContent("Trading margin data is unavailable");
    view.rerender(<TradingMarginSection initialData={{ marginHistory: [], categoryBreakdown: [] }} />);
    expect(screen.getByText("No trading margin history is available.")).toBeInTheDocument();
  });
});

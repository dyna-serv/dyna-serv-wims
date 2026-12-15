// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { WarehouseHeatmap } from "../WarehouseHeatmap";

describe("WarehouseHeatmap", () => {
  it("exposes location values to keyboard and touch users without inventing missing values", () => {
    render(<WarehouseHeatmap title="Picking density" rows={["A"]} columns={["1", "2"]}
      matrix={[{ row: "A", col: "1", value: 4, meta: "Morning shift" }]} />);
    const cell = screen.getByRole("button", { name: "A, 1: 4 picks" });
    fireEvent.focus(cell);
    expect(screen.getByText(/Morning shift/)).toBeInTheDocument();
    fireEvent.click(cell);
    fireEvent.blur(cell);
    expect(cell).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/Morning shift/)).toBeInTheDocument();
    expect(screen.getByLabelText("No data")).toHaveTextContent("—");
  });

  it("shows negative values in profitability data", () => {
    render(<WarehouseHeatmap title="Profitability" mode="profitability" unit="PHP"
      rows={["A"]} columns={["1"]} matrix={[{ row: "A", col: "1", value: -5 }]} />);
    expect(screen.getByRole("button", { name: "A, 1: -5 PHP" })).toHaveTextContent("-5");
  });
});

// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StockViewWarehouseSummary } from "../StockViewWarehouseSummary";

describe("StockViewWarehouseSummary", () => {
  it("shows complete warehouse totals in a compact responsive row", () => {
    const { container } = render(
      <StockViewWarehouseSummary cartonsOnHand={1234} activePallets={27} occupiedLocations={18} />,
    );

    expect(screen.getByRole("region", { name: "Warehouse inventory summary" })).toBeTruthy();
    expect(screen.getByText("Cartons On Hand")).toBeTruthy();
    expect(screen.getByText("1,234")).toBeTruthy();
    expect(screen.getByText("Active Pallets")).toBeTruthy();
    expect(screen.getByText("27")).toBeTruthy();
    expect(screen.getByText("Occupied Locations")).toBeTruthy();
    expect(screen.getByText("18")).toBeTruthy();

    const row = container.querySelector("section");
    expect(row?.className).toContain("sm:grid-cols-3");
    expect(container.querySelectorAll("article")).toHaveLength(3);
    expect([...container.querySelectorAll("article")].every((card) => card.className.includes("h-[84px]"))).toBe(true);
  });
});

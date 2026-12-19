// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PalletMonitoringControls } from "../PalletMonitoringControls";

describe("PalletMonitoringControls in Stock View", () => {
  it("keeps pallet search, monitoring filters, unique-pallet metrics, and paging together", () => {
    render(<PalletMonitoringControls data={{
      rows: [], total: 51,
      summary: { originalPallets: 51, cartonsOnHand: 105, splitPallets: 2, reservedPallets: 1 },
    }} search="ABC" page={1} filter="split" sort="pallet-asc" />);

    expect(screen.getByRole("heading", { name: "Pallet overview" })).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: /Pallet ID, item, lot, organization, WRR, location, or carton/i })).toHaveValue("ABC");
    expect(screen.getByLabelText("Filter pallets")).toHaveValue("split");
    expect(screen.getByLabelText("Sort pallets")).toHaveValue("pallet-asc");
    expect(screen.getByText("51", { selector: "dd" })).toBeInTheDocument();
    expect(screen.getByText("Showing 1–50 of 51 original pallets")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Next" })).toHaveAttribute("href", expect.stringContaining("tab=stock-view"));
    expect(screen.getByRole("link", { name: "Next" })).toHaveAttribute("href", expect.stringContaining("palletPage=2"));
  });
});

// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PalletMonitoringControls } from "../PalletMonitoringControls";

describe("PalletMonitoringControls in Stock View", () => {
  it("shows each receiving pallet once with its item and split locations", () => {
    render(<PalletMonitoringControls data={{
      rows: [{
        id: "pallet-1", palletId: "DSGC-PLT-000123", handlingUnitType: "pallet", status: "active",
        organizationName: "Customer", wrrNumber: "WRR-123", receivedAt: new Date("2026-12-19"),
        originalCartons: 3, onHandCartons: 3, availableCartons: 2, reservedCartons: 1,
        currentLocations: [{ id: "loc-a", label: "A1-08", cartons: 2 }, { id: "loc-b", label: "A1-09", cartons: 1 }],
        contents: [{ itemId: "item-1", itemCode: "ITEM-1", itemName: "Tape", lotId: "lot-1", lotNumber: "LOT-1", expiryDate: null, cartons: 3 }],
      }], total: 1, summary: { originalPallets: 1, cartonsOnHand: 3, splitPallets: 1, reservedPallets: 1 },
    }} />);

    expect(screen.getByRole("link", { name: "DSGC-PLT-000123" })).toHaveAttribute("href", "/inventory/pallets/DSGC-PLT-000123");
    expect(screen.getByText(/ITEM-1 · Lot LOT-1 · 3 cartons/)).toBeInTheDocument();
    expect(screen.getByText(/Split locations: A1-08 \(2\) · A1-09 \(1\)/)).toBeInTheDocument();
  });

  it("keeps pallet search, monitoring filters, unique-pallet metrics, and paging together", () => {
    render(<PalletMonitoringControls data={{
      rows: [], total: 51,
      summary: { originalPallets: 51, cartonsOnHand: 105, splitPallets: 2, reservedPallets: 1 },
    }} search="ABC" page={1} filter="split" sort="pallet-asc" />);

    expect(screen.getByRole("heading", { name: "Pallet overview" })).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: /Pallet ID, item, lot, organization, WRR, or location/i })).toHaveValue("ABC");
    expect(screen.getByLabelText("Filter pallets")).toHaveValue("split");
    expect(screen.getByLabelText("Sort pallets")).toHaveValue("pallet-asc");
    expect(screen.getByText("51", { selector: "dd" })).toBeInTheDocument();
    expect(screen.getByText("Showing 1–50 of 51 original pallets")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Next" })).toHaveAttribute("href", expect.stringContaining("tab=stock-view"));
    expect(screen.getByRole("link", { name: "Next" })).toHaveAttribute("href", expect.stringContaining("palletPage=2"));
  });
});

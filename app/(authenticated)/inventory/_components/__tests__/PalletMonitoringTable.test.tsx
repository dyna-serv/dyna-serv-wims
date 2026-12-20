// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PalletMonitoringTable } from "../PalletMonitoringTable";
import type { PalletEventRow, PalletMonitorRow } from "@/lib/db/queries/pallet-monitoring";

const pallet: PalletMonitorRow = {
  id: "pallet-db-id",
  palletId: "DSGC-PLT-20261220-000001",
  handlingUnitType: "pallet",
  status: "active",
  organizationName: "Example Organization",
  wrrNumber: "WRR-20261220-123456",
  receivedAt: new Date("2026-12-20T08:00:00Z"),
  originalCartons: 5,
  onHandCartons: 3,
  availableCartons: 2,
  reservedCartons: 1,
  currentLocations: [
    { id: "location-a", label: "A1-01", cartons: 2 },
    { id: "location-b", label: "A1-02", cartons: 1 },
  ],
  locationAllocations: [
    { itemId: "item-a", itemCode: "ITEM-A", lotId: "lot-a", lotNumber: "LOT-A", locationId: "location-a", label: "A1-01", cartons: 2 },
    { itemId: "item-a", itemCode: "ITEM-A", lotId: "lot-a", lotNumber: "LOT-A", locationId: "location-b", label: "A1-02", cartons: 1 },
  ],
  contents: [
    { itemId: "item-a", itemCode: "ITEM-A", itemName: "Material A", lotId: "lot-a", lotNumber: "LOT-A", expiryDate: null, cartons: 3 },
  ],
};

const event: PalletEventRow = {
  eventType: "receiving_placed",
  eventData: { location: "A1-01", locationId: "c55b...", scannedPalletId: "DSGC-PLT-20261220-000001" },
  createdAt: new Date("2026-12-20T08:00:00Z"),
  actorName: "Warehouse user",
};

describe("PalletMonitoringTable", () => {
  it("expands mixed pallet traceability, split item/lot locations, reservations, and QR access", () => {
    render(<PalletMonitoringTable rows={[pallet]} events={{ [pallet.palletId]: [event] }} total={1} page={1} pageSize={50} query="" />);

    expect(screen.getAllByText(pallet.palletId).length).toBeGreaterThan(0);
    expect(screen.getAllByText("3").length).toBeGreaterThan(0);
    expect(screen.getAllByText("2 available", { exact: false }).length).toBeGreaterThan(0);
    expect(screen.getAllByText("1 reserved", { exact: false }).length).toBeGreaterThan(0);
    expect(screen.getByText("Current location")).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: `Expand pallet ${pallet.palletId} details` })[0]);

    expect(screen.getAllByRole("button", { name: `Collapse pallet ${pallet.palletId} details` })).toHaveLength(2);
    expect(screen.getAllByText(/Locations: A1-01 \(2\) · A1-02 \(1\)/)).toHaveLength(2);
    expect(screen.getAllByText("Pallet received and QR verified.")).toHaveLength(2);
    expect(screen.getAllByRole("link", { name: "View Pallet QR" })).toHaveLength(2);
    expect(screen.queryByText(/Scanned Pallet ID|Location ID/)).not.toBeInTheDocument();
  });

  it("uses a native disclosure button with an accessible expanded state", () => {
    render(<PalletMonitoringTable rows={[pallet]} events={{}} total={1} page={1} pageSize={50} query="" />);
    const buttons = screen.getAllByRole("button", { name: `Expand pallet ${pallet.palletId} details` });
    expect(buttons).toHaveLength(2);
    expect(buttons[0].tagName).toBe("BUTTON");
    expect(buttons[0]).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(buttons[0]);
    expect(screen.getAllByRole("button", { name: `Collapse pallet ${pallet.palletId} details` })).toHaveLength(2);
  });

  it("renders a stacked mobile card with clear summary labels and mobile filters", () => {
    render(<PalletMonitoringTable rows={[pallet]} events={{}} total={1} page={1} pageSize={50} query="" />);

    expect(screen.getByRole("article")).toHaveClass("rounded-xl");
    expect(screen.getAllByText("Cartons on hand")).toHaveLength(2);
    expect(screen.getAllByText("Availability", { exact: true }).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Current location")).toHaveLength(1);
    expect(screen.getAllByText("Filter", { exact: true })).toHaveLength(1);
  });

  it("keeps page navigation available in the stacked mobile layout", () => {
    render(<PalletMonitoringTable rows={[pallet]} events={{}} total={51} page={1} pageSize={50} query="" />);

    expect(screen.getAllByRole("navigation", { name: "Pallet monitoring pages" })).toHaveLength(2);
    expect(screen.getAllByRole("link", { name: "Next" })).toHaveLength(2);
  });
});

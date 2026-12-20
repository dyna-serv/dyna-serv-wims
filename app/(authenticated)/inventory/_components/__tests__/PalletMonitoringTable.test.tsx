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
  dispatchedCartons: 0,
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
  eventData: { location: "A1-01" },
  createdAt: new Date("2026-12-20T08:00:00Z"),
  actorName: "Warehouse user",
};

describe("PalletMonitoringTable", () => {
  it("expands mixed pallet traceability, split item/lot locations, reservations, and QR access", () => {
    render(<PalletMonitoringTable rows={[pallet]} events={{ [pallet.palletId]: [event] }} total={1} page={1} pageSize={50} query="" />);

    expect(screen.getByText(pallet.palletId)).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("Available")).toBeInTheDocument();
    expect(screen.queryByText("Material A")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: `Expand pallet ${pallet.palletId} details` }));

    expect(screen.getByRole("button", { name: `Collapse pallet ${pallet.palletId} details` })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/Locations: A1-01 \(2\) · A1-02 \(1\)/)).toBeInTheDocument();
    expect(screen.getByText("1 carton reserved")).toBeInTheDocument();
    expect(screen.getByText("Pallet received and QR verified.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View Pallet QR" })).toHaveAttribute(
      "href",
      `/inventory/pallets/${encodeURIComponent(pallet.palletId)}`,
    );
  });

  it("uses a native disclosure button with an accessible expanded state", () => {
    render(<PalletMonitoringTable rows={[pallet]} events={{}} total={1} page={1} pageSize={50} query="" />);
    const button = screen.getByRole("button", { name: `Expand pallet ${pallet.palletId} details` });
    expect(button.tagName).toBe("BUTTON");
    expect(button).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
  });

  it("shows one status for partially and fully dispatched pallets", () => {
    const partial = { ...pallet, id: "partial", palletId: "PALLET-PARTIAL", dispatchedCartons: 2 };
    const complete = { ...pallet, id: "complete", palletId: "PALLET-COMPLETE", onHandCartons: 0, availableCartons: 0, reservedCartons: 0, dispatchedCartons: 5 };
    render(<PalletMonitoringTable rows={[partial, complete]} events={{}} total={2} page={1} pageSize={10} query="" />);

    expect(screen.getByText("Partially dispatched")).toBeInTheDocument();
    expect(screen.getByText("Dispatched")).toBeInTheDocument();
    expect(screen.queryByText(/\d+ available/)).not.toBeInTheDocument();
    expect(screen.getByText("Showing 1 to 2 of 2 entries")).toBeInTheDocument();
  });
});

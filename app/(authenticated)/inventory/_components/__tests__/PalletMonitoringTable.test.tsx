// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PalletMonitoringTable } from "../PalletMonitoringTable";
import type { PalletMonitorRow } from "@/lib/db/queries/pallet-monitoring";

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

describe("PalletMonitoringTable", () => {
  it("keeps the table headers and filters when no pallets match", () => {
    const { container } = render(<PalletMonitoringTable rows={[]} total={0} page={1} pageSize={10} query="" filter="partially-dispatched" />);
    expect(container.querySelectorAll("table thead th")).toHaveLength(5);
    expect(container.querySelectorAll("table tbody tr")).toHaveLength(0);
    expect(screen.getByRole("combobox", { name: "Filter pallet status" })).toHaveValue("partially-dispatched");
    expect(screen.getByText("Showing 0 to 0 of 0 entries")).toBeInTheDocument();
  });

  it("expands pallet contents, split item/lot locations, reservations, and details access", () => {
    render(<PalletMonitoringTable rows={[pallet]} total={1} page={1} pageSize={50} query="" />);

    expect(screen.getAllByText(pallet.palletId).length).toBeGreaterThan(0);
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getAllByText("Available").filter((element) => element.tagName === "SPAN")).toHaveLength(2);
    expect(screen.queryByText("Material A")).not.toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: `Expand pallet ${pallet.palletId} details` })[1]);

    expect(screen.getAllByRole("button", { name: `Collapse pallet ${pallet.palletId} details` })[1]).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/Locations: A1-01 \(2\) · A1-02 \(1\)/)).toBeInTheDocument();
    expect(screen.getAllByText("1 carton reserved")).toHaveLength(2);
    expect(screen.queryByText("Movement history")).not.toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "More details" })[0]).toHaveAttribute(
      "href",
      `/inventory/pallets/${encodeURIComponent(pallet.palletId)}`,
    );
  });

  it("uses a native disclosure button with an accessible expanded state", () => {
    render(<PalletMonitoringTable rows={[pallet]} total={1} page={1} pageSize={50} query="" />);
    const button = screen.getAllByRole("button", { name: `Expand pallet ${pallet.palletId} details` })[0];
    expect(button.tagName).toBe("BUTTON");
    expect(button).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
  });

  it("shows one status for partially and fully dispatched pallets", () => {
    const partial = { ...pallet, id: "partial", palletId: "PALLET-PARTIAL", dispatchedCartons: 2 };
    const complete = { ...pallet, id: "complete", palletId: "PALLET-COMPLETE", onHandCartons: 0, availableCartons: 0, reservedCartons: 0, dispatchedCartons: 5 };
    render(<PalletMonitoringTable rows={[partial, complete]} total={2} page={1} pageSize={10} query="" />);

    expect(screen.getAllByText("Partially dispatched").filter((element) => element.tagName === "SPAN")).toHaveLength(2);
    expect(screen.getAllByText("Dispatched").filter((element) => element.tagName === "SPAN")).toHaveLength(2);
    expect(screen.queryByText(/\d+ available/)).not.toBeInTheDocument();
    expect(screen.getByText("Showing 1 to 2 of 2 entries")).toBeInTheDocument();
  });

  it("places status at the far right while keeping the pallet ID disclosure", () => {
    const { container } = render(<PalletMonitoringTable rows={[pallet]} total={1} page={1} pageSize={10} query="" />);
    const headers = [...container.querySelectorAll("table thead th")].map((header) => header.textContent?.trim());
    expect(headers[0]).toContain("Pallet ID");
    expect(headers.at(-1)).toMatch(/^Status/);
    expect(screen.getAllByRole("button", { name: `Expand pallet ${pallet.palletId} details` })).toHaveLength(2);
    const statusFilter = screen.getByRole("combobox", { name: "Filter pallet status" });
    expect(statusFilter).toHaveValue("all");
    expect(statusFilter).toHaveTextContent("Available");
    expect(statusFilter).toHaveTextContent("Partially dispatched");
    expect(statusFilter.querySelectorAll("option")).toHaveLength(3);
  });

  it("uses up to four equal card slots for item and lot entries", () => {
    const mixed = { ...pallet, contents: [...pallet.contents, { ...pallet.contents[0], itemId: "item-b", itemCode: "ITEM-B", itemName: "Material B", lotId: "lot-b", lotNumber: "LOT-B", cartons: 2 }] };
    const { container } = render(<PalletMonitoringTable rows={[mixed]} total={1} page={1} pageSize={10} query="" />);
    fireEvent.click(screen.getAllByRole("button", { name: `Expand pallet ${pallet.palletId} details` })[1]);
    expect(screen.getAllByText("Material B").length).toBeGreaterThan(0);
    expect(container.querySelector("#pallet-details-pallet-db-id ul")).toHaveClass("lg:grid-cols-3");
    expect(container.querySelector("#pallet-details-pallet-db-id ul")).toHaveClass("2xl:grid-cols-4");
    expect(container.querySelectorAll("#pallet-details-pallet-db-id li")).toHaveLength(2);
  });

  it("summarizes split locations without carton counts in the table", () => {
    const { container, rerender } = render(<PalletMonitoringTable rows={[pallet]} total={1} page={1} pageSize={10} query="" />);
    const locationCell = () => container.querySelector("table tbody tr:first-child td:nth-child(3)");
    expect(locationCell()).toHaveTextContent("A1-01 +1");
    expect(locationCell()?.querySelector("span")).toHaveAttribute("title", "A1-01 · A1-02");

    const threeLocations = { ...pallet, currentLocations: [...pallet.currentLocations, { id: "location-c", label: "A1-03", cartons: 1 }] };
    rerender(<PalletMonitoringTable rows={[threeLocations]} total={1} page={1} pageSize={10} query="" />);
    expect(locationCell()).toHaveTextContent("A1-01 +2");
  });
});

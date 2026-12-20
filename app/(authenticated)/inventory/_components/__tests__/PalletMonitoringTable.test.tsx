// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PalletMonitoringTable } from "../PalletMonitoringTable";
import type { PalletMonitorRow } from "@/lib/db/queries/pallet-monitoring";

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => <a href={href} {...props}>{children}</a>,
}));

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
  it("uses the shared table header, responsive rows, and server pagination", () => {
    const { container } = render(<PalletMonitoringTable rows={[pallet]} total={26} page={1} pageSize={10} query="" />);

    expect(screen.getByRole("heading", { name: "Pallet Monitoring" })).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "Search pallets" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Filters" })).toBeInTheDocument();
    expect(container.querySelector("table.bui-table")).toBeInTheDocument();
    expect(container.querySelectorAll("table thead th")).toHaveLength(6);
    expect(screen.getByText("Showing 1 to 10 of 26 entries")).toBeInTheDocument();
    expect(screen.getAllByText(pallet.palletId).length).toBeGreaterThan(0);
    expect(screen.getAllByText("3 cartons").length).toBeGreaterThan(0);
    expect(screen.getAllByText("A1-01 +1").length).toBeGreaterThan(0);
  });

  it("keeps the authoritative status filter and empty state in the shared table header", () => {
    render(<PalletMonitoringTable rows={[]} total={0} page={1} pageSize={10} query="" filter="partially-dispatched" />);

    expect(screen.getByRole("heading", { name: "Pallet Monitoring" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("No pallets match the current search or filters");
    fireEvent.click(screen.getByRole("button", { name: /Filters/ }));
    expect(screen.getByRole("combobox", { name: "Pallet status" })).toHaveValue("partially-dispatched");
    expect(screen.getByRole("combobox", { name: "Sort pallets" })).toBeInTheDocument();
  });

  it("opens pallet contents and allocations through a shared expandable row detail", () => {
    render(<PalletMonitoringTable rows={[pallet]} total={1} page={1} pageSize={10} query="" />);

    fireEvent.click(screen.getAllByRole("button", { name: `View contents for pallet ${pallet.palletId}` })[0]);

    expect(screen.getAllByText("Material A").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Locations: A1-01 \(2\) · A1-02 \(1\)/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/1 reserved/).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: "More details" })[0]).toHaveAttribute(
      "href",
      `/inventory/pallets/${encodeURIComponent(pallet.palletId)}`,
    );
  });

  it("shows available, partial-dispatch, and dispatched status labels", () => {
    const partial = { ...pallet, id: "partial", palletId: "PALLET-PARTIAL", dispatchedCartons: 2 };
    const complete = { ...pallet, id: "complete", palletId: "PALLET-COMPLETE", onHandCartons: 0, availableCartons: 0, reservedCartons: 0, dispatchedCartons: 5 };
    render(<PalletMonitoringTable rows={[pallet, partial, complete]} total={3} page={1} pageSize={10} query="" />);

    expect(screen.getAllByText("Available").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Partially dispatched").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Dispatched").length).toBeGreaterThan(0);
  });
});

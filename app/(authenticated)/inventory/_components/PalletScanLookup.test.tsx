// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PalletScanLookup } from "./PalletScanLookup";
import type { PalletMonitorRow } from "@/lib/db/queries/pallet-monitoring";

vi.mock("@/components/barcode/MobileQRScanner", () => ({
  MobileQRScanner: ({ onScan }: { onScan: (payload: string) => void }) => <button type="button" onClick={() => onScan("DSGC-PLT-TEST-0001")}>Simulate pallet scan</button>,
}));

const pallet: PalletMonitorRow = {
  id: "pallet-uuid-1", palletId: "DSGC-PLT-TEST-0001", handlingUnitType: "pallet", status: "active",
  organizationName: "Example Organization", wrrNumber: "WRR-0001", receivedAt: new Date("2026-12-01T00:00:00Z"),
  originalCartons: 12, onHandCartons: 10, availableCartons: 7, reservedCartons: 3, dispatchedCartons: 2,
  currentLocations: [{ id: "location-1", label: "A07-1", cartons: 10 }],
  locationAllocations: [{ itemId: "item-1", itemCode: "ITEM-100", lotId: "lot-1", lotNumber: "LOT-10", locationId: "location-1", label: "A07-1", cartons: 10 }],
  contents: [{ itemId: "item-1", itemCode: "ITEM-100", itemName: "Test item", lotId: "lot-1", lotNumber: "LOT-10", expiryDate: null, cartons: 10 }],
};

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
});

describe("PalletScanLookup", () => {
  it("shows scanned pallet details in a dismissible dialog and links to the full inventory history", async () => {
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value: function (this: HTMLDialogElement) { this.setAttribute("open", ""); } });
    Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value: function (this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); } });
    const lookup = vi.fn().mockResolvedValue({ ok: true, pallet });
    render(<PalletScanLookup lookup={lookup} />);

    fireEvent.click(screen.getByRole("button", { name: "Scan with camera" }));
    fireEvent.click(screen.getByRole("button", { name: "Simulate pallet scan" }));

    expect(lookup).toHaveBeenCalledWith(pallet.palletId);
    expect(await screen.findByRole("dialog", { name: pallet.palletId })).toBeInTheDocument();
    expect(screen.getByText("ITEM-100")).toBeInTheDocument();
    expect(screen.getByText("A07-1")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open full inventory history" })).toHaveAttribute("href", `/inventory/pallets/${pallet.palletId}`);

    fireEvent.click(screen.getByRole("button", { name: "Close pallet details" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("searchbox", { name: "Scan or enter a Pallet ID" })).toHaveValue(pallet.palletId);
  });

  it("keeps unknown scans on Pallet Monitoring with a recovery message", async () => {
    const lookup = vi.fn().mockResolvedValue({ ok: false, reason: "not_found" });
    render(<PalletScanLookup lookup={lookup} />);
    fireEvent.change(screen.getByRole("searchbox", { name: "Scan or enter a Pallet ID" }), { target: { value: "UNKNOWN" } });
    fireEvent.click(screen.getByRole("button", { name: "View pallet" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No active Pallet ID matches that scan");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

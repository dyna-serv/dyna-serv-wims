// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PalletQrScanInput } from "./PalletQrScanInput";

vi.mock("../../../_components/ReceivingCameraScanner", () => ({
  ReceivingCameraScanner: ({ onScanSubmitted }: { onScanSubmitted: (value: string) => void }) => (
    <button type="button" onClick={() => onScanSubmitted("PAL-20261215-000001")}>Simulate camera scan</button>
  ),
}));

afterEach(() => vi.restoreAllMocks());

describe("PalletQrScanInput", () => {
  it("submits a matching QR for server verification", () => {
    const submit = vi.spyOn(HTMLFormElement.prototype, "requestSubmit").mockImplementation(() => {});
    render(<form><PalletQrScanInput palletId="PAL-20261215-000001" /></form>);
    const input = screen.getByRole("textbox", { name: "Pallet" });

    fireEvent.change(input, { target: { value: "PAL-20261215-000001" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(screen.getByRole("status")).toHaveTextContent(/checking the scanned pallet id/i);
    expect(submit).toHaveBeenCalledOnce();
    expect(input).toHaveAttribute("name", "scannedPalletId");
  });

  it("does not label another scanned Pallet ID as a mismatch before server lookup", () => {
    render(<PalletQrScanInput palletId="PAL-20261215-000001" />);
    const input = screen.getByRole("textbox", { name: "Pallet" });

    fireEvent.change(input, { target: { value: "PAL-OTHER" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(screen.getByRole("status")).toHaveTextContent(/checking the scanned pallet id/i);
    expect(screen.getByText("PAL-20261215-000001")).toBeInTheDocument();
    expect(screen.queryByText(/did not match/i)).not.toBeInTheDocument();
  });

  it("accepts the same Pallet ID from the camera scanner", () => {
    const submit = vi.spyOn(HTMLFormElement.prototype, "requestSubmit").mockImplementation(() => {});
    render(<form><PalletQrScanInput palletId="PAL-20261215-000001" /></form>);

    fireEvent.click(screen.getByRole("button", { name: "Simulate camera scan" }));

    expect(screen.getByRole("status")).toHaveTextContent(/checking the scanned pallet id/i);
    expect(screen.getByRole("textbox", { name: "Pallet" })).toHaveValue("PAL-20261215-000001");
    return waitFor(() => expect(submit).toHaveBeenCalledOnce());
  });

  it("accepts the correct pallet ID when the scanner changes letter case", () => {
    render(<PalletQrScanInput palletId="DSGC-PLT-20261215-000001" initialValue="dsgc-plt-20261215-000001" />);
    expect(screen.getByText(/pallet.*verified/i)).toBeInTheDocument();
  });

  it("shows the saved location totals and waits for explicit placement confirmation", async () => {
    const submit = vi.spyOn(HTMLFormElement.prototype, "requestSubmit").mockImplementation(() => {});
    render(<form><PalletQrScanInput palletId="DSGC-PLT-20261215-000001" initialValue="dsgc-plt-20261215-000001" placementLines={[
      { itemCode: "ITEM-1", itemName: "Carrier Tape", lotNumber: "LOT-1", locationLabel: "A01-1", cartonCount: 4, quantity: 400 },
      { itemCode: "ITEM-1", itemName: "Carrier Tape", lotNumber: "LOT-2", locationLabel: "A01-1", cartonCount: 6, quantity: 600 },
      { itemCode: "ITEM-2", itemName: "Labels", lotNumber: "LOT-3", locationLabel: "B02-2", cartonCount: 5, quantity: 100 },
    ]} /></form>);
    expect(screen.getByText("A01-1")).toBeInTheDocument();
    expect(screen.getByText("10 cartons · 1,000 units")).toBeInTheDocument();
    expect(screen.getByText("B02-2")).toBeInTheDocument();
    expect(screen.getAllByText("5 cartons · 100 units")).toHaveLength(2);
    expect(screen.getByRole("status")).toHaveTextContent(/review the location totals/i);
    expect(submit).not.toHaveBeenCalled();
  });

  it("keeps the Pallet ID emphasized without overpowering the item details", () => {
    render(<PalletQrScanInput palletId="DSGC-PLT-20261215-000001" placementLines={[
      { itemCode: "ITEM-1", itemName: "Carrier Tape", lotNumber: "LOT-1", locationLabel: "A01-1", cartonCount: 4, quantity: 400 },
    ]} />);
    expect(screen.getByText("DSGC-PLT-20261215-000001")).toHaveClass("text-body-md");
    expect(screen.getByRole("figure", { name: "Pallet QR for DSGC-PLT-20261215-000001" })).toBeInTheDocument();
  });
});

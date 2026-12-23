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

    expect(screen.getByRole("status")).toHaveTextContent(/checking verification/i);
    expect(submit).toHaveBeenCalledOnce();
    expect(input).toHaveAttribute("name", "scannedPalletId");
  });

  it("rejects a different QR in the visible scan feedback", () => {
    render(<PalletQrScanInput palletId="PAL-20261215-000001" />);
    const input = screen.getByRole("textbox", { name: "Pallet" });

    fireEvent.change(input, { target: { value: "PAL-OTHER" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(screen.getByRole("status")).toHaveTextContent(/does not match/i);
  });

  it("accepts the same Pallet ID from the camera scanner", () => {
    const submit = vi.spyOn(HTMLFormElement.prototype, "requestSubmit").mockImplementation(() => {});
    render(<form><PalletQrScanInput palletId="PAL-20261215-000001" /></form>);

    fireEvent.click(screen.getByRole("button", { name: "Simulate camera scan" }));

    expect(screen.getByRole("status")).toHaveTextContent(/checking verification/i);
    expect(screen.getByRole("textbox", { name: "Pallet" })).toHaveValue("PAL-20261215-000001");
    return waitFor(() => expect(submit).toHaveBeenCalledOnce());
  });

  it("accepts the correct pallet ID when the scanner changes letter case", () => {
    render(<PalletQrScanInput palletId="DSGC-PLT-20261215-000001" initialValue="dsgc-plt-20261215-000001" />);
    expect(screen.getByText(/pallet.*verified/i)).toBeInTheDocument();
  });

  it("automatically submits a verified pallet when reached from an out-of-order scan", async () => {
    const submit = vi.spyOn(HTMLFormElement.prototype, "requestSubmit").mockImplementation(() => {});
    render(<form><PalletQrScanInput palletId="DSGC-PLT-20261215-000001" initialValue="dsgc-plt-20261215-000001" autoConfirm /></form>);
    await waitFor(() => expect(submit).toHaveBeenCalledOnce());
  });

  it("keeps the Pallet ID emphasized without overpowering the item details", () => {
    render(<PalletQrScanInput palletId="DSGC-PLT-20261215-000001" placementLines={[
      { itemName: "Carrier Tape", lotNumber: "LOT-1", locationLabel: "A1-01", cartonCount: 4 },
    ]} />);
    expect(screen.getByText("DSGC-PLT-20261215-000001")).toHaveClass("text-body-lg");
  });
});

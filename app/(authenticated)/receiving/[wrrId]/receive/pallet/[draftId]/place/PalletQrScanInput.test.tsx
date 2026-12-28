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
    expect(screen.queryByText("PAL-20261215-000001")).not.toBeInTheDocument();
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

  it("keeps scanning when the matching ID still needs another destination-label scan", () => {
    render(<PalletQrScanInput palletId="DSGC-PLT-20261215-000001" initialValue="DSGC-PLT-20261215-000001" isVerified={false} />);
    expect(screen.getByRole("textbox", { name: "Pallet" })).toBeInTheDocument();
    expect(screen.queryByText(/pallet verified/i)).not.toBeInTheDocument();
  });

  it("hides the scanner after the parent confirms all required label scans", async () => {
    const submit = vi.spyOn(HTMLFormElement.prototype, "requestSubmit").mockImplementation(() => {});
    render(<form><PalletQrScanInput palletId="DSGC-PLT-20261215-000001" initialValue="dsgc-plt-20261215-000001" isVerified /></form>);
    expect(screen.getByRole("status")).toHaveTextContent(/required location-label scans are recorded/i);
    expect(screen.queryByLabelText("Pallet details")).not.toBeInTheDocument();
    expect(submit).not.toHaveBeenCalled();
  });

  it("does not show QR, Pallet ID, or quantity details while waiting for a scan", () => {
    render(<PalletQrScanInput palletId="DSGC-PLT-20261215-000001" />);
    expect(screen.queryByText("DSGC-PLT-20261215-000001")).not.toBeInTheDocument();
    expect(screen.queryByRole("figure")).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Pallet" })).toBeInTheDocument();
  });
});

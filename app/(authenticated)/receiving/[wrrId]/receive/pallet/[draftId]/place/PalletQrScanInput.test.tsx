// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PalletQrScanInput } from "./PalletQrScanInput";

vi.mock("../../../_components/ReceivingCameraScanner", () => ({
  ReceivingCameraScanner: ({ onScanSubmitted }: { onScanSubmitted: (value: string) => void }) => (
    <button type="button" onClick={() => onScanSubmitted("PAL-20261215-000001")}>Simulate camera scan</button>
  ),
}));

describe("PalletQrScanInput", () => {
  it("confirms the exact pallet QR and submits its scanned value", () => {
    render(<form><PalletQrScanInput palletId="PAL-20261215-000001" /></form>);
    const input = screen.getByRole("textbox", { name: /scan this pallet qr/i });

    fireEvent.change(input, { target: { value: "PAL-20261215-000001" } });

    expect(screen.getByRole("status")).toHaveTextContent(/pallet qr verified/i);
    expect(input).toHaveAttribute("name", "scannedPalletId");
  });

  it("rejects a different QR in the visible scan feedback", () => {
    render(<PalletQrScanInput palletId="PAL-20261215-000001" />);
    const input = screen.getByRole("textbox", { name: /scan this pallet qr/i });

    fireEvent.change(input, { target: { value: "PAL-OTHER" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(screen.getByRole("status")).toHaveTextContent(/does not match/i);
  });

  it("accepts the same Pallet ID from the camera scanner", () => {
    render(<PalletQrScanInput palletId="PAL-20261215-000001" />);

    fireEvent.click(screen.getByRole("button", { name: "Simulate camera scan" }));

    expect(screen.getByRole("status")).toHaveTextContent(/pallet qr verified/i);
    expect(screen.getByRole("textbox", { name: /scan this pallet qr/i })).toHaveValue("PAL-20261215-000001");
  });
});

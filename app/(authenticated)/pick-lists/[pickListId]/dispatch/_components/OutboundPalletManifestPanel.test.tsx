// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
vi.mock("@/components/barcode/MobileQRScanner", () => ({ MobileQRScanner: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
import { OutboundPalletManifestPanel, type OutboundPalletCard } from "./OutboundPalletManifestPanel";

const pallets: OutboundPalletCard[] = [{
  palletId: "OUT-1",
  status: "waiting",
  manifest: [{ id: "row-1", customerItemCode: "CUST-1", itemName: "Widget", lotNumber: "LOT-1", sourceLocation: "A-01", sourcePalletId: "SRC-1", cartonCount: 3, quantity: 30, state: "matched", observationState: "pending" }],
}];

describe("outbound item/lot attestation", () => {
  it("requires the outbound Pallet ID scan and matching count before dispatch", async () => {
    const onScan = vi.fn().mockResolvedValue({ ok: true, message: "Pallet verified" });
    const onAttest = vi.fn().mockResolvedValue({ ok: true, message: "Count saved" });
    const onConfirmDispatch = vi.fn().mockResolvedValue({ ok: true, message: "Dispatch confirmed" });
    render(<OutboundPalletManifestPanel pickListNumber="PL-1" pallets={pallets} onScan={onScan} onAttest={onAttest} onConfirmDispatch={onConfirmDispatch} />);

    const count = screen.getByRole("spinbutton", { name: "Physically counted cartons for this item and lot" });
    expect(count).toBeDisabled();
    const scan = screen.getByRole("textbox", { name: "Scan outbound Pallet ID" });
    fireEvent.change(scan, { target: { value: "OUT-1" } });
    fireEvent.submit(scan.closest("form")!);
    await waitFor(() => expect(count).toBeEnabled());

    fireEvent.change(count, { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Record count" }));
    await waitFor(() => expect(onAttest).toHaveBeenCalledWith("OUT-1", "row-1", 3, ""));
    expect(screen.getByRole("button", { name: "Confirm dispatch" })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "Confirm dispatch" }));
    await waitFor(() => expect(onConfirmDispatch).toHaveBeenCalledOnce());
  });

  it("keeps dispatch blocked when the observed count differs from expected", async () => {
    const onScan = vi.fn().mockResolvedValue({ ok: true, message: "Pallet verified" });
    const onAttest = vi.fn().mockResolvedValue({ ok: true, message: "Count saved" });
    const onConfirmDispatch = vi.fn().mockResolvedValue({ ok: true, message: "Dispatch confirmed" });
    render(<OutboundPalletManifestPanel pickListNumber="PL-1" pallets={pallets} onScan={onScan} onAttest={onAttest} onConfirmDispatch={onConfirmDispatch} />);
    const scan = screen.getByRole("textbox", { name: "Scan outbound Pallet ID" });
    fireEvent.change(scan, { target: { value: "OUT-1" } });
    fireEvent.submit(scan.closest("form")!);
    const count = await screen.findByRole("spinbutton", { name: "Physically counted cartons for this item and lot" });
    await waitFor(() => expect(count).toBeEnabled());
    fireEvent.change(count, { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Record count" }));
    await waitFor(() => expect(onAttest).toHaveBeenCalledWith("OUT-1", "row-1", 2, ""));
    expect(screen.getByRole("button", { name: "Confirm dispatch" })).toBeDisabled();
    expect(onConfirmDispatch).not.toHaveBeenCalled();
  });
});

// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PalletPickPanel, type PalletPickAllocation } from "./PalletPickPanel";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const allocation: PalletPickAllocation = {
  allocationId: "allocation-1", customerItemCode: "CUST-01", internalItemCode: "ITEM-01", itemName: "Bearing",
  fifoRank: 1, lotId: "lot-1", lotNumber: "LOT-A", locationId: "loc-1",
  locationLabel: "A01-1", palletId: "PLT-0001", allocatedCartons: 8,
  allocatedUnits: 80, pickedCartons: 0, sourceRemainingCartons: 12, status: "reserved",
};

function scan(value: string) {
  fireEvent.change(screen.getByLabelText("Source Pallet ID"), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Scan" }));
}

describe("PalletPickPanel source-pallet scan and confirm", () => {
  it("shows allocation details for an assigned pallet and confirms the reserved quantity without a quantity input", async () => {
    const onConfirmPick = vi.fn().mockResolvedValue({ ok: true, pickedCartons: 8, remainingDemand: 0 });
    render(<PalletPickPanel pickListNumber="PL-TEST-01" allocations={[allocation]} onConfirmPick={onConfirmPick} onReportIssue={vi.fn()} />);
    scan("plt-0001");
    expect(screen.getByText("LOT-A")).toBeTruthy();
    expect(screen.getByText("A01-1")).toBeTruthy();
    expect(screen.getByText("Picked Cartons")).toBeTruthy();
    expect(screen.getByText("Units")).toBeTruthy();
    expect(screen.queryByLabelText(/actual good cartons/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Confirm Pick" }));
    await waitFor(() => expect(onConfirmPick).toHaveBeenCalledWith("PLT-0001", "allocation-1", expect.any(String)));
    expect(screen.getByText("Pick confirmed")).toBeTruthy();
  });

  it("rejects an unrelated source pallet scan", () => {
    render(<PalletPickPanel pickListNumber="PL-TEST-01" allocations={[allocation]} onConfirmPick={vi.fn()} onReportIssue={vi.fn()} />);
    scan("PLT-9999");
    expect(screen.getByText("Pallet is not assigned to this Pick List")).toBeTruthy();
    expect(screen.queryByText("LOT-A")).toBeNull();
  });

  it("rejects a duplicate scan after every allocation on that pallet has been confirmed", async () => {
    const onConfirmPick = vi.fn().mockResolvedValue({ ok: true, pickedCartons: 8, remainingDemand: 0 });
    render(<PalletPickPanel pickListNumber="PL-TEST-01" allocations={[allocation]} onConfirmPick={onConfirmPick} onReportIssue={vi.fn()} />);
    scan("PLT-0001");
    fireEvent.click(screen.getByRole("button", { name: "Confirm Pick" }));
    await screen.findByText("Pick confirmed");
    scan("PLT-0001");
    expect(screen.getByText("This pallet was already confirmed")).toBeTruthy();
  });

  it("reports a source issue only through the secondary disclosure", async () => {
    const onReportIssue = vi.fn().mockResolvedValue({ ok: false, code: "pick_exception_recorded", message: "Short count recorded.", nextAction: "Recount with a supervisor." });
    render(<PalletPickPanel pickListNumber="PL-TEST-01" allocations={[allocation]} onConfirmPick={vi.fn()} onReportIssue={onReportIssue} />);
    scan("PLT-0001");
    fireEvent.click(screen.getByText("Report issue"));
    fireEvent.change(screen.getByLabelText("Good cartons found"), { target: { value: "6" } });
    fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Short quantity" } });
    fireEvent.click(screen.getByRole("button", { name: "Record issue" }));
    await waitFor(() => expect(onReportIssue).toHaveBeenCalledWith(expect.objectContaining({ allocationId: "allocation-1", actualCartons: 6, outcome: "short", reason: "Short quantity" })));
  });
});

// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PalletPickPanel, type PalletPickAllocation } from "./PalletPickPanel";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const allocation: PalletPickAllocation = {
  allocationId: "allocation-1", customerItemCode: "CUST-01", internalItemCode: "ITEM-01", itemName: "Bearing",
  fifoRank: 1, lotId: "lot-1", lotNumber: "LOT-A", locationId: "loc-1",
  locationLabel: "A1-01", palletId: "PLT-0001", allocatedCartons: 8,
  allocatedUnits: 80, pickedCartons: 0, sourceRemainingCartons: 12,
};

describe("PalletPickPanel pallet-only quantity checklist", () => {
  beforeEach(() => refresh.mockClear());

  it("submits a partial good pick without source scan fields and keeps the same stop open", async () => {
    const onConfirmPick = vi.fn().mockResolvedValue({ ok: true, pickedCartons: 3, remainingDemand: 5 });
    render(<PalletPickPanel allocations={[allocation]} onConfirmPick={onConfirmPick} />);
    expect(screen.queryByText(/scan the location|scan source|scan pallet/i)).toBeNull();
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm picked quantity" }));
    await waitFor(() => expect(onConfirmPick).toHaveBeenCalledWith(expect.objectContaining({ allocationId: "allocation-1", operationRequestId: expect.any(String), actualCartons: 3, outcome: "picked", reason: undefined })));
    expect(screen.getByText("Partial pick recorded")).toBeTruthy();
    expect(screen.getAllByText(/5 cartons remain on this allocation/).length).toBeGreaterThan(0);
    expect(screen.getByText("Pick stop 1 of 1")).toBeTruthy();
  });

  it("keeps a short observation blocked and asks for a reason", async () => {
    const onConfirmPick = vi.fn().mockResolvedValue({ ok: false, code: "pick_exception_recorded", message: "Short count recorded.", nextAction: "Recount with a supervisor." });
    render(<PalletPickPanel allocations={[allocation]} onConfirmPick={onConfirmPick} />);
    fireEvent.click(screen.getByLabelText("short"));
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm picked quantity" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("A reason is required");
    fireEvent.change(screen.getByLabelText("Reason for short quantity or damage"), { target: { value: "Short quantity" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm picked quantity" }));
    await waitFor(() => expect(onConfirmPick).toHaveBeenCalledWith(expect.objectContaining({ allocationId: "allocation-1", operationRequestId: expect.any(String), actualCartons: 0, outcome: "short", reason: "Short quantity" })));
    expect(await screen.findByText(/Picking exception recorded/)).toBeTruthy();
  });

  it("keeps damage separate from a successful pick and requires a reason", async () => {
    const onConfirmPick = vi.fn().mockResolvedValue({ ok: false, code: "pick_exception_recorded", message: "Damage recorded.", nextAction: "Open the inspection case." });
    render(<PalletPickPanel allocations={[allocation]} onConfirmPick={onConfirmPick} />);
    fireEvent.click(screen.getByLabelText("damaged"));
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Reason for short quantity or damage"), { target: { value: "Damage found" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm picked quantity" }));
    await waitFor(() => expect(onConfirmPick).toHaveBeenCalledWith(expect.objectContaining({ allocationId: "allocation-1", operationRequestId: expect.any(String), actualCartons: 2, outcome: "damaged", reason: "Damage found" })));
    expect(await screen.findByText(/Picking exception recorded/)).toBeTruthy();
  });

  it("reuses the request ID after a lost response and creates a new ID after the observation changes", async () => {
    const onConfirmPick = vi.fn()
      .mockRejectedValueOnce(new Error("connection lost"))
      .mockResolvedValueOnce({ ok: true, pickedCartons: 3, remainingDemand: 5 })
      .mockResolvedValueOnce({ ok: true, pickedCartons: 2, remainingDemand: 3 });
    render(<PalletPickPanel allocations={[allocation]} onConfirmPick={onConfirmPick} />);
    const quantity = screen.getByRole("spinbutton");
    const submit = screen.getByRole("button", { name: "Confirm picked quantity" });
    fireEvent.change(quantity, { target: { value: "3" } });
    fireEvent.click(submit);
    await screen.findByText(/server did not confirm/i);
    fireEvent.click(submit);
    await waitFor(() => expect(onConfirmPick).toHaveBeenCalledTimes(2));
    const firstRequest = onConfirmPick.mock.calls[0][0];
    const retryRequest = onConfirmPick.mock.calls[1][0];
    expect(retryRequest.operationRequestId).toBe(firstRequest.operationRequestId);

    fireEvent.change(quantity, { target: { value: "2" } });
    fireEvent.click(submit);
    await waitFor(() => expect(onConfirmPick).toHaveBeenCalledTimes(3));
    expect(onConfirmPick.mock.calls[2][0].operationRequestId).not.toBe(firstRequest.operationRequestId);
  });

  it("subtracts each confirmed partial from the next quantity limit", async () => {
    const onConfirmPick = vi.fn()
      .mockResolvedValueOnce({ ok: true, pickedCartons: 3, remainingDemand: 5 })
      .mockResolvedValueOnce({ ok: true, pickedCartons: 2, remainingDemand: 3 });
    render(<PalletPickPanel allocations={[allocation]} onConfirmPick={onConfirmPick} />);
    const quantity = screen.getByRole("spinbutton") as HTMLInputElement;
    const submit = screen.getByRole("button", { name: "Confirm picked quantity" });
    fireEvent.change(quantity, { target: { value: "3" } });
    fireEvent.click(submit);
    await waitFor(() => expect(quantity.max).toBe("5"));
    expect(quantity.max).toBe("5");
    fireEvent.change(quantity, { target: { value: "2" } });
    fireEvent.click(submit);
    await waitFor(() => expect(quantity.max).toBe("3"));
    expect(quantity.max).toBe("3");
    expect(onConfirmPick.mock.calls[1][0].actualCartons).toBe(2);
  });

  it("does not offer released damage and missing cartons as pickable source stock", () => {
    render(<PalletPickPanel allocations={[{ ...allocation, allocatedCartons: 8, pickedCartons: 3, releasedCartons: 3 }]} onConfirmPick={vi.fn()} />);
    expect((screen.getByRole("spinbutton") as HTMLInputElement).max).toBe("2");
    expect(screen.getByText(/2 cartons remain on this allocation/)).toBeTruthy();
  });
});

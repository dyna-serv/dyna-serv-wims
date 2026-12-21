// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InboundPalletDispositionForm } from "./InboundPalletDispositionForm";

const mocks = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));

const holds = [{ id: "hold-1", palletId: "pallet-1", palletCode: "PAL-001", contentId: "content-1", locationId: "inspection-1", locationLabel: "INSP-01", cartons: 2, quantity: 20, spq: 10 }];
const locations = [{ id: "storage-1", label: "A-01", remainingCbm: 1.2, occupied: false }];
const baseProps = { caseId: "case-1", caseVersion: 3, holds, locations, isAdministrator: false, recipientPartyId: "party-1", itemUom: "units" };

function setup(action: (input: { caseId: string; idempotencyKey: string; expectedCaseVersion: number; mode: "hold" | "terminal" }) => Promise<{ ok: true; status: "open" | "passed" | "failed"; replayed: boolean; wrrConfirmed: boolean } | { ok: false; code: string }>) {
  return render(<InboundPalletDispositionForm {...baseProps} action={action as never} />);
}

beforeEach(() => { vi.clearAllMocks(); });

describe("InboundPalletDispositionForm", () => {
  it("records a hold and states stock remains unavailable", async () => {
    const action = vi.fn().mockResolvedValue({ ok: true, status: "open", replayed: false, wrrConfirmed: false });
    setup(action);
    fireEvent.change(screen.getByLabelText("Hold reason"), { target: { value: "Awaiting supplier review" } });
    fireEvent.click(screen.getByRole("button", { name: /keep on hold/i }));
    expect(await screen.findByRole("status")).toHaveTextContent(/stock stays unavailable/i);
    expect(action).toHaveBeenCalledWith(expect.objectContaining({ mode: "hold", outcomes: [] }));
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it("confirms terminal disposition once and refreshes the case", async () => {
    const action = vi.fn().mockResolvedValue({ ok: true, status: "passed", replayed: false, wrrConfirmed: true });
    setup(action);
    fireEvent.click(screen.getByLabelText(/I matched Pallet ID PAL-001/i));
    const button = screen.getByRole("button", { name: /confirm disposition/i });
    expect(button).toBeEnabled();
    expect(button).toHaveClass("h-16", "w-full", "sm:w-auto");
    expect(screen.getByRole("button", { name: /keep on hold/i })).toHaveClass("h-12");
    fireEvent.click(button);
    expect(await screen.findByRole("status")).toHaveTextContent(/WRR receiving is confirmed/i);
    expect(button).toBeDisabled();
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it("uses a fresh idempotency key after a typed failure and corrected retry", async () => {
    const action = vi.fn()
      .mockResolvedValueOnce({ ok: false, code: "conflict" })
      .mockResolvedValueOnce({ ok: true, status: "passed", replayed: false, wrrConfirmed: false });
    setup(action);
    fireEvent.click(screen.getByLabelText(/I matched Pallet ID PAL-001/i));
    const button = screen.getByRole("button", { name: /confirm disposition/i });
    fireEvent.click(button);
    await screen.findByRole("alert");
    fireEvent.click(button);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(2));
    expect(action.mock.calls[0][0].idempotencyKey).not.toBe(action.mock.calls[1][0].idempotencyKey);
  });

  it("reuses the same key after an uncertain response so retry remains idempotent", async () => {
    const action = vi.fn()
      .mockRejectedValueOnce(new Error("network lost"))
      .mockResolvedValueOnce({ ok: true, status: "open", replayed: true, wrrConfirmed: false });
    setup(action);
    fireEvent.change(screen.getByLabelText("Hold reason"), { target: { value: "Awaiting supplier review" } });
    const button = screen.getByRole("button", { name: /keep on hold/i });
    fireEvent.click(button);
    await screen.findByRole("alert");
    fireEvent.click(button);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(2));
    expect(action.mock.calls[0][0].idempotencyKey).toBe(action.mock.calls[1][0].idempotencyKey);
  });
});

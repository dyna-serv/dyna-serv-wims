// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { record, refresh } = vi.hoisted(() => ({ record: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/actions/receiving-unexpected-exceptions", () => ({ recordUnexpectedReceivingException: record }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

import { UnexpectedReceivingExceptionForm } from "./UnexpectedReceivingExceptionForm";

describe("unexpected receiving exception form", () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it("records pallet-linked unexpected goods and confirms the WRR remains open", async () => {
    record.mockResolvedValue({ ok: true, id: "exception-1" });
    render(<UnexpectedReceivingExceptionForm wrrId="wrr-1" drafts={[{ id: "draft-1", palletId: "PAL-0001" }]} />);
    expect(screen.getByLabelText("Staged Pallet ID")).toHaveValue("draft-1");
    fireEvent.change(screen.getByLabelText("Internal item code"), { target: { value: "ITEM-9" } });
    fireEvent.change(screen.getByLabelText("Lot number"), { target: { value: "LOT-9" } });
    fireEvent.change(screen.getByLabelText("Cartons observed"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("Units per carton (SPQ)"), { target: { value: "20" } });
    fireEvent.change(screen.getByLabelText("What is unexpected?"), { target: { value: "Not on the WRR" } });
    fireEvent.submit(screen.getByRole("button", { name: "Record for supervisor review" }).closest("form")!);
    await waitFor(() => expect(record).toHaveBeenCalledWith(expect.objectContaining({ palletDraftId: "draft-1", itemCode: "ITEM-9", lotNumber: "LOT-9", cartonCount: 3, spqSnapshot: 20, quantity: 60 })));
    expect(await screen.findByRole("status")).toHaveTextContent("The WRR remains open");
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("shows the action error when duplicate open pallet/item/lot data is returned", async () => {
    record.mockResolvedValue({ ok: false, error: "duplicate_open_exception" });
    render(<UnexpectedReceivingExceptionForm wrrId="wrr-1" drafts={[{ id: "draft-1", palletId: "PAL-0001" }]} />);
    fireEvent.submit(screen.getByRole("button", { name: "Record for supervisor review" }).closest("form")!);
    expect(await screen.findByRole("alert")).toHaveTextContent("An open exception already records this item and lot on that pallet.");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("does not show an exception form without a staged Pallet ID", () => {
    const { container } = render(<UnexpectedReceivingExceptionForm wrrId="wrr-1" drafts={[]} />);
    expect(container.firstChild).toBeNull();
  });
});

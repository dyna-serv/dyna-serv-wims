// @vitest-environment jsdom

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StorageAllocationEditor } from "./StorageAllocationEditor";

const locationId = "66666666-6666-4666-8666-666666666666";
const contentId = "55555555-5555-4555-8555-555555555555";

const baseProps = {
  contents: [{ id: contentId, itemName: "Carrier Tape, SO8 1000M", lotNumber: "99999", cartonCount: 2, quantity: 2000, uom: "pieces", unitCbm: 0.13 }],
  options: [{ id: locationId, label: "A07-1", detail: "Storage · 165.00 CBM available", capacity: { occupied: 0, maximum: 165, remaining: 165 } }],
  currentDraftId: "22222222-2222-4222-8222-222222222222",
};

describe("StorageAllocationEditor", () => {
  it("keeps an unselected location blank and disables continuation until explicit selection", () => {
    render(<form><StorageAllocationEditor {...baseProps} /></form>);
    expect(screen.getByRole("combobox", { name: /Storage location/i })).toHaveValue("");
    expect(screen.getByRole("button", { name: "Proceed to Step 3" })).toBeDisabled();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("submits the selected location UUID with conserved carton quantity", () => {
    render(<form><StorageAllocationEditor {...baseProps} /></form>);
    const input = screen.getByRole("combobox", { name: /Storage location/i });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "A07-1" } });
    fireEvent.click(screen.getByRole("option", { name: /A07-1/ }));
    expect(input).toHaveValue("A07-1");
    expect(screen.getByRole("button", { name: "Proceed to Step 3" })).toBeEnabled();
    expect(document.querySelector<HTMLInputElement>('input[name="allocations"]')).toHaveValue(JSON.stringify([{ draftContentId: contentId, locationId, cartonCount: 2 }]));
  });

  it("shows the current pallet first in the batch status list", () => {
    const currentDraftId = baseProps.currentDraftId;
    render(<form><StorageAllocationEditor
      {...baseProps}
      batchPallets={[
        { id: "11111111-1111-4111-8111-111111111111", palletId: "DSGC-PLT-000016", completed: false },
        { id: currentDraftId, palletId: "DSGC-PLT-000017", completed: false },
      ]}
    /></form>);

    const status = screen.getByRole("region", { name: "Pallet location status" });
    const firstPallet = status.querySelector("li");
    expect(firstPallet).toHaveTextContent("DSGC-PLT-000017 · Current");
  });
});

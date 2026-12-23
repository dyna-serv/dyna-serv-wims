// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { WrrLineItems } from "../wrr-line-items";

const assignedItem = {
  id: "item-1",
  defaultSupplierPartyId: "vendor-1",
  code: "ITEM-1",
  name: "Test material",
  description: "Test material description",
  supplierItemCode: "SUP-ITEM-1",
  customerItemCode: "CUST-ITEM-1",
  dsgcItemNumber: "DSGC-ITEM-1",
  uom: "piece",
  volumeCbm: "0.0010",
  spq: 100,
  isPerishable: false,
};

describe("WrrLineItems mobile item selection", () => {
  it("labels the item and date controls with their visible field names", () => {
    render(<WrrLineItems flowType="trading" vendorPartyId="vendor-1" itemOptions={[assignedItem]} />);

    expect(screen.getByRole("combobox", { name: "DSGC Item Number" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Manufacturing Date/ }));
    expect(screen.getByRole("dialog", { name: "Choose date" })).toBeInTheDocument();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.getByRole("button", { name: /Expiry Date/ })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Choose date" })).not.toBeInTheDocument();
  });

  it("keeps lot identity out of the WRR line form", () => {
    render(<WrrLineItems flowType="trading" vendorPartyId="vendor-1" itemOptions={[assignedItem]} />);

    expect(screen.queryByText(/Expected Lot Number/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Expected Lot Number/i)).not.toBeInTheDocument();
  });

  it("keeps the edited IP Number in the WRR form payload", () => {
    render(<WrrLineItems flowType="trading" vendorPartyId="vendor-1" itemOptions={[assignedItem]} />);

    fireEvent.change(screen.getByRole("textbox", { name: "IP Number" }), {
      target: { value: "IP-2026-0042" },
    });

    expect(document.querySelector<HTMLInputElement>('input[name="line_0_ipNumber"]')).toHaveValue("IP-2026-0042");
  });

  it("constrains the responsive calendar popover to the viewport", () => {
    render(<WrrLineItems flowType="trading" vendorPartyId="vendor-1" itemOptions={[assignedItem]} />);
    fireEvent.click(screen.getByRole("button", { name: /Manufacturing Date/ }));
    expect(screen.getByRole("dialog", { name: "Choose date" }).parentElement).toHaveClass("max-w-[calc(100vw-0.5rem)]");
  });

  it("shows an assigned material and applies its enrolled values", () => {
    render(
      <WrrLineItems
        flowType="trading"
        vendorPartyId="vendor-1"
        itemOptions={[assignedItem]}
      />,
    );

    const input = screen.getByPlaceholderText(/Type item code/i);
    fireEvent.focus(input);

    expect(screen.getByText("DSGC-ITEM-1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("option", { name: /DSGC-ITEM-1/ }));

    expect(input).toHaveValue("DSGC-ITEM-1");
    expect(screen.getByRole("textbox", { name: "Item Description" })).toHaveValue("Test material description");
    expect(screen.getByDisplayValue("piece")).toBeInTheDocument();
    expect(screen.getByText("0 cartons × SPQ 100.")).toBeInTheDocument();
  });

  it("derives total units from the CIPL carton quantity without generating carton labels", () => {
    render(
      <WrrLineItems
        flowType="trading"
        vendorPartyId="vendor-1"
        itemOptions={[assignedItem]}
      />,
    );

    const itemInput = screen.getByPlaceholderText(/Type item code/i);
    fireEvent.focus(itemInput);
    fireEvent.click(screen.getByRole("option", { name: /DSGC-ITEM-1/ }));

    fireEvent.change(screen.getByLabelText(/Expected Cartons \/ Packages \(CIPL\)/i), {
      target: { value: "5" },
    });

    expect(screen.getByDisplayValue("500")).toBeInTheDocument();
    expect(screen.getByText("5 cartons × SPQ 100.")).toBeInTheDocument();
    expect(screen.queryByText(/Carton QR Labels/i)).not.toBeInTheDocument();
  });

  it("hides a legacy catalog material with no organization assignment", () => {
    render(
      <WrrLineItems
        flowType="vmi"
        vendorPartyId="vendor-1"
        itemOptions={[{ ...assignedItem, defaultSupplierPartyId: null }]}
      />,
    );

    fireEvent.focus(screen.getByPlaceholderText(/Type item code/i));

    expect(screen.queryByText("SUP-ITEM-1")).not.toBeInTheDocument();
    expect(screen.queryByText("Legacy item")).not.toBeInTheDocument();
  });

  it("does not treat typed text as an enrolled CIPL item", () => {
    render(
      <WrrLineItems
        flowType="vmi"
        vendorPartyId="vendor-1"
        itemOptions={[]}
      />,
    );

    const input = screen.getByPlaceholderText(/Type item code/i);
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "SUP-NEW-001" } });

    expect(input).toHaveValue("SUP-NEW-001");
    expect(document.querySelector('input[name="line_0_itemId"]')).toHaveValue("");
    expect(document.querySelector('input[name="line_0_itemCode"]')).toHaveValue("");
  });

  it("offers a refresh action when no catalog materials are loaded", () => {
    const reload = vi.fn();

    render(
      <WrrLineItems
        flowType="vmi"
        vendorPartyId="vendor-1"
        itemOptions={[]}
        onRefresh={reload}
      />,
    );

    fireEvent.focus(screen.getByPlaceholderText(/Type item code/i));
    fireEvent.click(screen.getByRole("button", { name: "Refresh item catalog" }));

    expect(reload).toHaveBeenCalledOnce();
  });

  it("deletes a selected imported line and keeps remaining source rows aligned", async () => {
    const onImportedLinesChange = vi.fn();
    const importedLines = [
      { itemId: "", sourceItemCode: "SOURCE-1", customerItemCode: "CUST-1", lotNumber: "", mfgDate: "", expiryDate: "", expectedQty: "100", unitCbm: "0.1", uom: "piece", remarks: "", disposition: "store" as const, isImportedSource: true },
      { itemId: "", sourceItemCode: "SOURCE-2", customerItemCode: "CUST-2", lotNumber: "", mfgDate: "", expiryDate: "", expectedQty: "200", unitCbm: "0.2", uom: "piece", remarks: "", disposition: "store" as const, isImportedSource: true },
    ];
    render(<WrrLineItems flowType="trading" vendorPartyId="vendor-1" itemOptions={[]} importedLines={importedLines} onImportedLinesChange={onImportedLinesChange} />);

    await waitFor(() => expect(screen.getByRole("button", { name: "Delete line 1" })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Delete line 1" }));

    expect(onImportedLinesChange).toHaveBeenCalledOnce();
    expect(onImportedLinesChange.mock.calls[0][0]).toHaveLength(1);
    expect(onImportedLinesChange.mock.calls[0][0][0].sourceItemCode).toBe("SOURCE-2");
    expect(screen.getByRole("combobox", { name: "DSGC Item Number" })).toHaveValue("SOURCE-2");
    expect(screen.queryByRole("button", { name: "Delete line 2" })).not.toBeInTheDocument();
  });
});

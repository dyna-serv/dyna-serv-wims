// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { WrrItemOption } from "@/lib/db/queries/items";
import { CiplItemPicker } from "../CiplItemPicker";

const item: WrrItemOption = {
  id: "item-1", code: "DS-123", name: "Carrier tape", description: null,
  supplierItemCode: "SUP-123", customerItemCode: "CUST-456",
  dsgcItemNumber: null, defaultSupplierPartyId: "org-1",
  uom: "piece", volumeCbm: "0.01", spq: 100, isPerishable: false,
};

describe("CiplItemPicker", () => {
  it("offers code, name and part numbers and maps a selected suggestion", () => {
    const onChange = vi.fn();
    render(<CiplItemPicker options={[item]} value="" organizationId="org-1" sourceCode="SOURCE" onChange={onChange} />);
    const input = screen.getByLabelText("Search master items");
    const suggestion = document.querySelector("datalist option") as HTMLOptionElement;
    expect(suggestion.value).toContain("CUST-456");
    fireEvent.change(input, { target: { value: suggestion.value } });
    expect(onChange).toHaveBeenCalledWith("item-1");
    expect(screen.getByRole("link", { name: /enroll item/i })).toHaveAttribute("href", expect.stringContaining("organizationId=org-1"));
  });
});

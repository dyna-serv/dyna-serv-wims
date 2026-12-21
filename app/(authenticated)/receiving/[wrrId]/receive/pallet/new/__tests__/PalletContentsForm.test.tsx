// @vitest-environment jsdom

import { fireEvent,render,screen } from "@testing-library/react";
import { describe,expect,it,vi } from "vitest";
import { PalletContentsForm } from "../PalletContentsForm";

describe("PalletContentsForm remaining quantity",()=>{
	it("shows remaining quantity and caps the selected pallet count",()=>{
    render(<PalletContentsForm lines={[{id:"line-1",itemId:"item-1",itemCode:"MAT-A",itemName:"Material A",lot:"LOT-A",spq:12,remainingCartons:9}]} save={vi.fn(async()=>{})}/>);
    const submit = screen.getByRole("button", { name: /Save pallet contents/i });
    expect(submit).toBeDisabled();
    const search = screen.getByRole("combobox", { name: /Search expected WRR items/i });
    fireEvent.focus(search);
    fireEvent.change(search,{target:{value:"MAT-A"}});
    fireEvent.keyDown(search,{key:"ArrowDown"});
    expect(search).toHaveAttribute("aria-activedescendant");
    fireEvent.keyDown(search,{key:"Enter"});
    expect(submit).toBeEnabled();
    expect(screen.getByLabelText(/Cartons on this pallet/i)).toHaveValue(1);
		expect(screen.getByLabelText(/Cartons on this pallet/i)).toHaveAttribute("max", "9");
		expect(document.body.textContent).toMatch(/Up to 9 cartons remain across all not-yet-placed pallets/i);
  });
});

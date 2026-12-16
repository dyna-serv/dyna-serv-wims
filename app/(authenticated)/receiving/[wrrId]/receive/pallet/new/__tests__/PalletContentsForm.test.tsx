// @vitest-environment jsdom

import { fireEvent,render,screen } from "@testing-library/react";
import { describe,expect,it,vi } from "vitest";
import { PalletContentsForm } from "../PalletContentsForm";

describe("PalletContentsForm allocation limits",()=>{
  it("shows the remaining allocation and caps carton entry",()=>{
    render(<PalletContentsForm lines={[{id:"line-1",itemId:"item-1",itemCode:"MAT-A",itemName:"Material A",lot:"LOT-A",spq:12,uom:"piece",expectedCartons:9,allocatedCartons:0,remainingCartons:9,unitCbm:0.1}]} save={vi.fn(async()=>{})} totalPalletsCreated={0}/>);
    const submit = screen.getByRole("button", { name: /Save pallet contents/i });
    expect(submit).toBeDisabled();
    const search = screen.getByRole("combobox", { name: /Search expected WRR items/i });
    fireEvent.focus(search);
    fireEvent.change(search,{target:{value:"MAT-A"}});
    fireEvent.keyDown(search,{key:"ArrowDown"});
    expect(search).toHaveAttribute("aria-activedescendant");
    expect(screen.getByRole("listbox")).toHaveClass("top-full");
    fireEvent.keyDown(search,{key:"Enter"});
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(submit).toBeEnabled();
    expect(screen.getByLabelText(/Cartons on this pallet/i)).toHaveValue(1);
    expect(screen.getByLabelText(/Cartons on this pallet/i)).toHaveAttribute("max", "9");
    expect(document.body.textContent).toMatch(/Remaining\s+8/);
  });
});

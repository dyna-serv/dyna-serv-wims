// @vitest-environment jsdom

import { fireEvent,render,screen } from "@testing-library/react";
import { describe,expect,it,vi } from "vitest";
import { PalletContentsForm } from "../PalletContentsForm";

describe("PalletContentsForm allocation limits",()=>{
  it("keeps the fit preview but hides success feedback when the cartons fit",()=>{
    render(<PalletContentsForm lines={[{id:"line-1",itemId:"item-1",itemCode:"MAT-A",itemName:"Material A",lot:"LOT-A",spq:12,uom:"piece",expectedCartons:1,allocatedCartons:0,remainingCartons:1,lengthCm:30,widthCm:30,heightCm:20}]} save={vi.fn(async()=>{})} initialContents={[{wrrItemId:"line-1",itemId:"item-1",lotNumber:"LOT-A",cartonCount:1}]}/>);
    expect(screen.queryByText(/cartons fit within the .* pallet surface/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Save pallet contents/i })).toBeEnabled();
  });

  it("keeps the warning when carton dimensions exceed pallet capacity",()=>{
    const save = vi.fn(async()=>{});
    const { container } = render(<PalletContentsForm lines={[{id:"line-1",itemId:"item-1",itemCode:"MAT-A",itemName:"Material A",lot:"LOT-A",spq:12,uom:"piece",expectedCartons:1,allocatedCartons:0,remainingCartons:1,lengthCm:130,widthCm:110,heightCm:20}]} save={save} initialContents={[{wrrItemId:"line-1",itemId:"item-1",lotNumber:"LOT-A",cartonCount:1}]}/>);
    expect(screen.getByRole("alert")).toHaveTextContent(/exceeds pallet capacity/i);
    fireEvent.submit(container.querySelector("form")!);
    expect(save).not.toHaveBeenCalled();
    expect(screen.getAllByRole("alert").length).toBeGreaterThan(1);
  });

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
    expect(submit).toBeDisabled();
    expect(screen.getByLabelText(/Cartons on this pallet/i)).toHaveValue("1");
    expect(screen.getByLabelText(/Cartons on this pallet/i)).toHaveAttribute("pattern", "[0-9]*");
    expect(screen.getByText(/Remaining on this WRR line/)).toHaveTextContent(/8 cartons/);
    const cartonInput = screen.getByLabelText(/Cartons on this pallet/i);
    fireEvent.change(cartonInput, { target: { value: "03" } });
    expect(cartonInput).toHaveValue("3");
    expect(screen.getByRole("button", { name: /Save pallet contents/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Save & build another pallet/i })).toBeEnabled();
    fireEvent.change(cartonInput, { target: { value: "9" } });
    expect(screen.getByRole("button", { name: /Save pallet contents/i })).toBeEnabled();
  });

  it("prefills saved pallet quantities for an in-place edit without adding a new draft",()=>{
    render(<PalletContentsForm lines={[{id:"line-1",itemId:"item-1",itemCode:"MAT-A",itemName:"Material A",lot:"LOT-A",spq:12,uom:"piece",expectedCartons:9,allocatedCartons:0,remainingCartons:9,unitCbm:0.1}]} save={vi.fn(async()=>{})} initialContents={[{wrrItemId:"line-1",itemId:"item-1",lotNumber:"LOT-A",cartonCount:2}]} editDraftId="draft-1"/>);
    expect(screen.getByLabelText(/Cartons on this pallet/i)).toHaveValue("2");
    expect(screen.getByRole("button", {name:/Save pallet contents/i})).toBeDisabled();
    expect(screen.getByDisplayValue(/draft-1/)).toBeInTheDocument();
    expect(screen.getByText(/2 cartons · 0.20 CBM · 24 units/)).toBeInTheDocument();
  });

  it("shows the Stage 1 IP Number below Lot Number and serializes edits into the save payload",()=>{
    const { container } = render(<PalletContentsForm lines={[{id:"line-1",itemId:"item-1",itemCode:"MAT-A",itemName:"Material A",lot:"LOT-A",ipNumber:"IP-OLD",spq:12,uom:"piece",expectedCartons:9,allocatedCartons:0,remainingCartons:9,unitCbm:0.1}]} save={vi.fn(async()=>{})} initialContents={[{wrrItemId:"line-1",itemId:"item-1",lotNumber:"LOT-A",ipNumber:"IP-OLD",cartonCount:2}]} editDraftId="draft-1"/>);
    const lot = screen.getByLabelText(/Lot number/i);
    const ip = screen.getByLabelText(/IP Number/i);
    expect(lot.compareDocumentPosition(ip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(ip).toHaveValue("IP-OLD");
    fireEvent.change(ip, { target: { value: " IP-NEW " } });
    const contents = container.querySelector<HTMLInputElement>('input[name="contents"]');
    expect(JSON.parse(contents?.value ?? "[]")).toMatchObject([{ ipNumber: " IP-NEW " }]);
  });
});

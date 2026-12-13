// @vitest-environment jsdom

import { fireEvent,render,screen } from "@testing-library/react";
import { describe,expect,it,vi } from "vitest";
import { PalletContentsForm } from "../PalletContentsForm";

describe("PalletContentsForm blind count",()=>{
  it("keeps WRR remaining quantity hidden until pallet contents are entered",()=>{
    render(<PalletContentsForm lines={[{id:"line-1",itemId:"item-1",item:"Material A",lot:"LOT-A",spq:12,remainingCartons:9}]} save={vi.fn(async()=>{})}/>);
    fireEvent.change(screen.getByLabelText(/Expected WRR item/i),{target:{value:"line-1"}});
    fireEvent.click(screen.getByRole("button",{name:/Add selected item or lot/i}));
    expect(screen.getByLabelText(/Cartons on this pallet/i)).toHaveValue(1);
    expect(screen.getByLabelText(/Cartons on this pallet/i)).not.toHaveAttribute("max");
    expect(document.body.textContent).not.toMatch(/9\s+(?:cartons?|remaining)/i);
  });
});

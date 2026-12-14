// @vitest-environment jsdom

import { fireEvent,render,screen } from "@testing-library/react";
import { describe,expect,it,vi } from "vitest";
import { SplitDraftForm } from "../SplitDraftForm";

const rows=[
  {wrrItemId:"line-a",lotNumber:"LOT-A",item:"Material A",cartonCount:4,spq:10},
  {wrrItemId:"line-b",lotNumber:"LOT-B",item:"Material B",cartonCount:3,spq:20},
];

describe("SplitDraftForm",()=>{
  it("allows a whole line to stay together while the other line moves to the second pallet",()=>{
    const save=vi.fn(async()=>{});
    const {container}=render(<SplitDraftForm rows={rows} requestId="request-1" save={save}/>);
    const inputs=screen.getAllByLabelText(/Cartons on the first child pallet/i,{selector:"input"});
    fireEvent.change(inputs[0],{target:{value:"4"}});
    fireEvent.change(inputs[1],{target:{value:"0"}});
    fireEvent.submit(container.querySelector("form")!);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    const payload=container.querySelector<HTMLInputElement>('input[name="firstCartons"]')?.value;
    expect(JSON.parse(payload??"[]")).toEqual([
      {wrrItemId:"line-a",lotNumber:"LOT-A",cartonCount:4},
      {wrrItemId:"line-b",lotNumber:"LOT-B",cartonCount:0},
    ]);
  });

  it("rejects a split that leaves either child pallet empty",()=>{
    const {container}=render(<SplitDraftForm rows={rows} requestId="request-1" save={vi.fn(async()=>{})}/>);
    const inputs=screen.getAllByLabelText(/Cartons on the first child pallet/i,{selector:"input"});
    fireEvent.change(inputs[0],{target:{value:"4"}});
    fireEvent.change(inputs[1],{target:{value:"3"}});
    fireEvent.submit(container.querySelector("form")!);
    expect(screen.getByRole("alert")).toHaveTextContent(/at least one carton on each child pallet/i);
  });

  it("allows a one-carton line to stay intact while the other line moves",()=>{
    const singleAndThree=[
      {wrrItemId:"line-a",lotNumber:"LOT-A",item:"Material A",cartonCount:1,spq:10},
      {wrrItemId:"line-b",lotNumber:"LOT-B",item:"Material B",cartonCount:3,spq:20},
    ];
    const {container}=render(<SplitDraftForm rows={singleAndThree} requestId="request-2" save={vi.fn(async()=>{})}/>);
    const inputs=screen.getAllByLabelText(/Cartons on the first child pallet/i,{selector:"input"});
    fireEvent.change(inputs[0],{target:{value:"1"}});
    fireEvent.change(inputs[1],{target:{value:"0"}});
    fireEvent.submit(container.querySelector("form")!);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    const payload=container.querySelector<HTMLInputElement>('input[name="firstCartons"]')?.value;
    expect(JSON.parse(payload??"[]")).toEqual([
      {wrrItemId:"line-a",lotNumber:"LOT-A",cartonCount:1},
      {wrrItemId:"line-b",lotNumber:"LOT-B",cartonCount:0},
    ]);
  });
});

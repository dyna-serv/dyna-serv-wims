"use client";

import { useState } from "react";
import { PalletSubmitButton } from "../../PalletSubmitButton";

type Row={wrrItemId:string;lotNumber:string;item:string;cartonCount:number;spq:number};
export function SplitDraftForm({rows,requestId,save}:{rows:Row[];requestId:string;save:(data:FormData)=>Promise<void>}){
  const defaults=rows.map(row=>Math.floor(row.cartonCount/2));
  const initialCounts: number[]=defaults.every(count=>count===0)&&defaults.length
    ? [1,...defaults.slice(1)]
    : defaults;
  const [counts,setCounts]=useState(initialCounts);
  const [error,setError]=useState("");
  return <form action={save} className="space-y-4" onSubmit={event=>{
    const firstTotal=counts.reduce((sum,count)=>sum+count,0);
    const originalTotal=rows.reduce((sum,row)=>sum+row.cartonCount,0);
    if(counts.some((count,index)=>!Number.isSafeInteger(count)||count<0||count>rows[index].cartonCount)||firstTotal<1||firstTotal>=originalTotal){
      event.preventDefault();setError("Place at least one carton on each child pallet. Each row can stay together or split across both.");return;
    }
    const hidden=event.currentTarget.elements.namedItem("firstCartons") as HTMLInputElement|null;
    if(hidden) hidden.value=JSON.stringify(rows.map((row,index)=>({wrrItemId:row.wrrItemId,lotNumber:row.lotNumber,cartonCount:counts[index]})));
  }}>
    {rows.map((row,index)=><section key={`${row.wrrItemId}-${row.lotNumber}`} className="rounded-xl border border-slate-300 bg-white p-4">
      <h2 className="text-body-md font-semibold">{row.item} · Lot {row.lotNumber}</h2>
      <p className="mt-1 text-body-md text-on-surface">{row.cartonCount} cartons total · {row.spq} units per carton</p>
      <label className="mt-3 block text-body-md font-medium" htmlFor={`split-${index}`}>Cartons on the first child pallet</label>
      <input id={`split-${index}`} type="number" inputMode="numeric" min={0} max={row.cartonCount} value={counts[index]} onChange={event=>setCounts(current=>current.map((count,i)=>i===index?Number(event.target.value):count))} className="mt-1 h-14 w-full rounded-md border border-slate-400 px-3 text-body-md" required />
      <p className="mt-2 text-body-md text-on-surface">The second pallet will hold {row.cartonCount-counts[index]} cartons. Both labels get new Pallet IDs.</p>
    </section>)}
    {error&&<p role="alert" className="rounded-lg bg-rose-50 p-3 text-body-md text-rose-900">{error}</p>}
    <input type="hidden" name="firstCartons" value="[]" />
    <input type="hidden" name="requestId" value={requestId} />
    <PalletSubmitButton label="Split into two pallets" pendingLabel="Splitting pallet" />
  </form>;
}

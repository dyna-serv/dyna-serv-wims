"use client";

import { useState } from "react";
import { PalletDistributionPreview } from "@/components/receiving/PalletDistributionPreview";

type Row={wrrItemId:string;lotNumber:string;item:string;itemCode?:string;cartonCount:number;spq:number};
export function SplitDraftForm({rows,requestId,save}:{rows:Row[];requestId:string;save:(data:FormData)=>Promise<void>}){
  const defaults=rows.map(row=>Math.floor(row.cartonCount/2));
  const initialCounts: number[]=defaults.every(count=>count===0)&&defaults.length
    ? [1,...defaults.slice(1)]
    : defaults;
  const [counts,setCounts]=useState(initialCounts);
  const [error,setError]=useState("");
  const sourceRows = rows.map((row) => ({ itemCode: row.itemCode ?? row.item, itemName: row.item, lotNumber: row.lotNumber, cartonCount: row.cartonCount, quantity: row.cartonCount * row.spq, spq: row.spq }));
  return <form action={save} className="space-y-4" onSubmit={event=>{
    const firstTotal=counts.reduce((sum,count)=>sum+count,0);
    const originalTotal=rows.reduce((sum,row)=>sum+row.cartonCount,0);
    if(counts.some((count,index)=>!Number.isSafeInteger(count)||count<0||count>rows[index].cartonCount)||firstTotal<1||firstTotal>=originalTotal){
      event.preventDefault();setError("Place at least one carton on each child pallet. Each row can stay together or split across both.");return;
    }
    const hidden=event.currentTarget.elements.namedItem("firstCartons") as HTMLInputElement|null;
    if(hidden) hidden.value=JSON.stringify(rows.map((row,index)=>({wrrItemId:row.wrrItemId,lotNumber:row.lotNumber,cartonCount:counts[index]})));
  }}>
    <PalletDistributionPreview source={sourceRows} firstCartons={counts} />
    {rows.map((row,index)=><section key={`${row.wrrItemId}-${row.lotNumber}`} className="rounded-xl border border-slate-300 bg-white p-4">
      <h2 className="text-base font-semibold">{row.item} · Lot {row.lotNumber}</h2>
      <p className="mt-1 text-sm text-slate-700">{row.cartonCount} cartons total · {row.spq} units per carton</p>
      <label className="mt-3 block text-base font-medium" htmlFor={`split-${index}`}>Cartons on the first child pallet</label>
      <input id={`split-${index}`} type="number" inputMode="numeric" min={0} max={row.cartonCount} value={counts[index]} onChange={event=>setCounts(current=>current.map((count,i)=>i===index?Number(event.target.value):count))} className="mt-1 h-12 w-full rounded-md border border-slate-400 px-3 text-base" required />
      <p className="mt-2 text-sm text-slate-700">The second pallet will hold {row.cartonCount-counts[index]} cartons. Both labels get new Pallet IDs.</p>
    </section>)}
    {error&&<p role="alert" className="rounded-lg bg-rose-50 p-3 text-base text-rose-900">{error}</p>}
    <input type="hidden" name="firstCartons" value="[]" />
    <input type="hidden" name="requestId" value={requestId} />
    <footer className="mt-5 flex justify-end border-t border-slate-200 pt-4">
      <button type="submit" className="min-h-11 rounded-lg bg-brand-navy px-5 text-base font-bold text-white shadow-sm hover:bg-brand-navy/90 focus:outline-hidden focus-visible:ring-4 focus-visible:ring-brand-navy/30">Split into two pallets</button>
    </footer>
  </form>;
}

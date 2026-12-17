"use client";

import { useMemo, useState } from "react";
import type { LocationOption } from "../../../_components/LocationCombobox";

type Content = { id: string; itemName: string; lotNumber: string; cartonCount: number; quantity: number; uom: string | null };
type Allocation = { draftContentId: string; locationLabel: string; cartonCount: number };

export function StorageAllocationEditor({ contents, options, initialAllocations = [], nextStepLabel = "Continue to Step 3 · Pallet QR" }: { contents: Content[]; options: LocationOption[]; initialAllocations?: Allocation[]; nextStepLabel?: string }) {
  const first = useMemo(() => contents.flatMap((content) => {
    const saved = initialAllocations.filter((allocation) => allocation.draftContentId === content.id);
    return saved.length ? saved : [{ draftContentId: content.id, locationLabel: "", cartonCount: content.cartonCount }];
  }), [contents, initialAllocations]);
  const [rows, setRows] = useState<Allocation[]>(first);
  const totals = new Map<string, number>();
  rows.forEach((row) => totals.set(row.draftContentId, (totals.get(row.draftContentId) ?? 0) + (Number(row.cartonCount) || 0)));
  const complete = contents.every((content) => totals.get(content.id) === content.cartonCount && rows.filter((row) => row.draftContentId === content.id).every((row) => row.locationLabel));
  function update(index: number, patch: Partial<Allocation>) { setRows((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, ...patch } : row)); }
  function add(contentId: string) { setRows((current) => [...current, { draftContentId: contentId, locationLabel: "", cartonCount: 0 }]); }
  function remove(index: number) { setRows((current) => current.length > 1 ? current.filter((_, rowIndex) => rowIndex !== index) : current); }
  return <section aria-label="Storage allocations" className="space-y-3 rounded-xl border border-slate-300 bg-white p-3">
    <div><h2 className="text-base font-bold">2. Distribute cartons across storage locations</h2><p className="mt-1 text-sm text-slate-700">Keep one pallet QR. Assign every carton to a storage location; totals must match before continuing.</p></div>
    {contents.map((content) => <div key={content.id} className="rounded-lg border border-slate-200 p-3">
      <div className="flex items-start justify-between gap-3"><div><p className="font-semibold">{content.itemName}</p><p className="text-sm text-slate-600">Lot {content.lotNumber} · {content.cartonCount} cartons · {content.quantity} {content.uom ?? "units"}</p></div><span className={`font-mono text-sm font-bold ${totals.get(content.id) === content.cartonCount ? "text-emerald-700" : "text-amber-700"}`}>{totals.get(content.id) ?? 0}/{content.cartonCount}</span></div>
      <div className="mt-2 space-y-2">{rows.map((row, index) => row.draftContentId !== content.id ? null : <div key={`${content.id}-${index}`} className="grid gap-2 sm:grid-cols-[1fr_7rem_auto]">
        <label className="sr-only" htmlFor={`allocation-location-${index}`}>Storage location</label>
        <select id={`allocation-location-${index}`} value={row.locationLabel} onChange={(event) => update(index, { locationLabel: event.target.value })} className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold"><option value="">Choose storage location</option>{options.map((option) => <option key={option.id} value={option.label}>{option.label}</option>)}</select>
        <label className="sr-only" htmlFor={`allocation-count-${index}`}>Cartons at location</label>
        <input id={`allocation-count-${index}`} type="number" min={0} max={content.cartonCount} value={row.cartonCount} onChange={(event) => update(index, { cartonCount: Number(event.target.value) })} className="min-h-11 rounded-lg border border-slate-300 px-3 text-center font-mono" />
        <button type="button" onClick={() => remove(index)} className="min-h-11 rounded-lg border border-slate-300 px-3 text-sm font-bold text-slate-700 hover:bg-slate-50" aria-label={`Remove allocation ${index + 1}`}>×</button>
      </div>)}</div>
      <button type="button" onClick={() => add(content.id)} className="mt-2 min-h-10 rounded-lg border border-brand-navy px-3 text-sm font-bold text-brand-navy hover:bg-brand-navy/5">+ Add another location</button>
    </div>)}
    <input type="hidden" name="allocations" value={JSON.stringify(rows)} />
    {!complete && <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">Assign every carton exactly once. The Continue button stays unavailable until each line is conserved.</p>}
    <button type="submit" name="flowAction" value="save_location" disabled={!complete} className="min-h-16 w-full rounded-lg bg-brand-navy px-4 py-2 text-base font-bold text-white hover:bg-brand-navy/90 disabled:cursor-not-allowed disabled:opacity-50">{nextStepLabel}</button>
  </section>;
}

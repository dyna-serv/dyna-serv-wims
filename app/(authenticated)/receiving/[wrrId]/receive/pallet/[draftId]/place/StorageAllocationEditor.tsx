"use client";

import { useMemo, useState } from "react";
import { LocationCombobox, type LocationOption } from "../../../_components/LocationCombobox";

type Content = { id: string; itemName: string; lotNumber: string; cartonCount: number; quantity: number; uom: string | null; unitCbm: number };
type Allocation = { draftContentId: string; locationLabel: string; cartonCount: number };

export function StorageAllocationEditor({ contents, options, initialAllocations = [], nextStepLabel = "Proceed to Step 3", batchPallets = [], currentDraftId }: { contents: Content[]; options: LocationOption[]; initialAllocations?: Allocation[]; nextStepLabel?: string; batchPallets?: Array<{ id: string; palletId: string; completed: boolean }>; currentDraftId: string }) {
  const first = useMemo(() => contents.flatMap((content) => {
    const saved = initialAllocations.filter((allocation) => allocation.draftContentId === content.id);
    return saved.length ? saved : [{ draftContentId: content.id, locationLabel: "", cartonCount: content.cartonCount }];
  }), [contents, initialAllocations]);
  const [rows, setRows] = useState<Allocation[]>(first);
  const totals = new Map<string, number>();
  rows.forEach((row) => totals.set(row.draftContentId, (totals.get(row.draftContentId) ?? 0) + (Number(row.cartonCount) || 0)));
  const complete = contents.every((content) => totals.get(content.id) === content.cartonCount && rows.filter((row) => row.draftContentId === content.id).every((row) => row.locationLabel && row.cartonCount > 0));
  function update(index: number, patch: Partial<Allocation>) { setRows((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, ...patch } : row)); }
  function updateCartonCount(index: number, nextCount: number) {
    setRows((current) => {
      const row = current[index];
      if (!row) return current;
      const content = contents.find((item) => item.id === row.draftContentId);
      if (!content) return current;
      const assignedElsewhere = current.reduce((sum, allocation, allocationIndex) =>
        allocationIndex !== index && allocation.draftContentId === row.draftContentId
          ? sum + (Number(allocation.cartonCount) || 0)
          : sum, 0);
      const available = Math.max(0, content.cartonCount - assignedElsewhere);
      const cartonCount = Math.min(available, Math.max(0, Number.isFinite(nextCount) ? Math.floor(nextCount) : 0));
      return current.map((allocation, allocationIndex) => allocationIndex === index ? { ...allocation, cartonCount } : allocation);
    });
  }
  function optionsForRow(index: number): LocationOption[] {
    const row = rows[index];
    if (!row) return options;
    const content = contents.find((item) => item.id === row.draftContentId);
    const unitCbm = Number(content?.unitCbm) || 0;
    return options.map((option) => {
      if (!option.capacity) return option;
      const maximum = Number(option.capacity.maximum) || 0;
      const baseOccupied = Number(option.capacity.occupied) || 0;
      const assignedElsewhere = rows.reduce((sum, allocation, allocationIndex) => {
        if (allocationIndex === index || allocation.locationLabel !== option.label) return sum;
        const allocatedContent = contents.find((item) => item.id === allocation.draftContentId);
        return sum + (Number(allocation.cartonCount) || 0) * (Number(allocatedContent?.unitCbm) || 0);
      }, 0);
      const currentCbm = row.locationLabel === option.label ? (Number(row.cartonCount) || 0) * unitCbm : 0;
      const occupied = baseOccupied + assignedElsewhere + currentCbm;
      const remainingBeforeThisRow = Math.max(0, maximum - baseOccupied - assignedElsewhere);
      const fits = remainingBeforeThisRow + 0.000001 >= (Number(row.cartonCount) || 0) * unitCbm;
      const remaining = Math.max(0, maximum - occupied);
      return {
        ...option,
        detail: `Storage · ${remaining.toFixed(2)} CBM available`,
        capacity: { occupied, maximum, remaining },
        disabled: option.disabled || (!fits && row.locationLabel !== option.label),
      };
    });
  }
  function add(contentId: string) { setRows((current) => [...current, { draftContentId: contentId, locationLabel: "", cartonCount: 0 }]); }
  function remove(index: number) { setRows((current) => current.length > 1 ? current.filter((_, rowIndex) => rowIndex !== index) : current); }
  return <>
  <section aria-label="Storage allocations" className="space-y-3 rounded-xl border border-slate-300 bg-white p-3">
    <div><h2 className="text-base font-bold">2. Distribute cartons across storage locations</h2><p className="mt-1 text-sm text-slate-700">Keep one pallet QR. Assign every carton to a storage location; totals must match before continuing.</p></div>
    <input type="hidden" name="flowAction" value="save_location" />
    {batchPallets.length > 1 && <section aria-label="Pallet location status" className="space-y-2 rounded-lg border border-slate-200 p-3"><h3 className="font-semibold">Pallets in this batch</h3><ul className="space-y-2">{batchPallets.map((pallet) => <li key={pallet.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2"><span className="min-w-0 break-all font-mono text-sm font-bold">{pallet.palletId}{pallet.id === currentDraftId ? " · Current" : ""}</span><span className="flex shrink-0 items-center gap-3">{pallet.completed ? <><span className="font-semibold text-emerald-700">Completed</span>{pallet.id !== currentDraftId && <button type="submit" name="targetDraftId" value={pallet.id} disabled={!complete} className="min-h-11 rounded-lg border border-brand-navy px-3 font-semibold text-brand-navy hover:bg-brand-navy/5 disabled:cursor-not-allowed disabled:opacity-50" aria-label={`Save current pallet and edit completed pallet ${pallet.palletId}`}>Edit</button>}</> : pallet.id === currentDraftId ? <span className="font-semibold text-amber-800">Pending</span> : <button type="submit" name="targetDraftId" value={pallet.id} disabled={!complete} className="min-h-11 rounded-lg border border-brand-navy px-3 font-semibold text-brand-navy hover:bg-brand-navy/5 disabled:cursor-not-allowed disabled:opacity-50" aria-label={`Save current pallet and open pending pallet ${pallet.palletId}`}>Pending</button>}</span></li>)}</ul></section>}
    {contents.map((content) => <div key={content.id} className="rounded-lg border border-slate-200 p-3">
      <div className="flex items-start justify-between gap-3"><div><p className="font-semibold">{content.itemName}</p><p className="text-sm text-slate-600">Lot {content.lotNumber} · {content.cartonCount} cartons · {content.quantity} {content.uom ?? "units"}</p></div><span className={`font-mono text-sm font-bold ${totals.get(content.id) === content.cartonCount ? "text-emerald-700" : "text-amber-700"}`}>{totals.get(content.id) ?? 0}/{content.cartonCount}</span></div>
      <div className="mt-2 space-y-2">{rows.map((row, index) => row.draftContentId !== content.id ? null : <div key={`${content.id}-${index}`} className="grid items-start gap-2 sm:grid-cols-[1fr_7rem_auto]">
        <LocationCombobox id={`allocation-location-${index}`} options={optionsForRow(index)} value={row.locationLabel} onChange={(locationLabel) => update(index, { locationLabel })} placeholder="Search storage locations" required ariaLabel={`Storage location for ${content.itemName}, lot ${content.lotNumber}`} compact />
        <label className="sr-only" htmlFor={`allocation-count-${index}`}>Cartons at location</label>
        <input id={`allocation-count-${index}`} type="number" min={0} max={Math.max(0, content.cartonCount - ((totals.get(content.id) ?? 0) - (Number(row.cartonCount) || 0)))} value={row.cartonCount} onChange={(event) => updateCartonCount(index, Number(event.target.value))} className="h-14 min-w-0 rounded-lg border border-slate-300 px-3 text-center font-mono" />
        <button type="button" onClick={() => remove(index)} className="min-h-11 min-w-11 rounded-lg border border-slate-300 px-3 text-sm font-bold text-slate-700 hover:bg-slate-50" aria-label={`Remove allocation ${index + 1}`}>×</button>
      </div>)}</div>
      <button type="button" onClick={() => add(content.id)} className="mt-2 min-h-11 rounded-lg border border-brand-navy px-3 text-sm font-bold text-brand-navy hover:bg-brand-navy/5">+ Add another location</button>
    </div>)}
    <input type="hidden" name="allocations" value={JSON.stringify(rows)} />
    {!complete && <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">Assign every carton exactly once. The Continue button stays unavailable until each line is conserved.</p>}
  </section>
  <button type="submit" disabled={!complete} className="min-h-12 w-full rounded-lg bg-primary px-4 py-2 text-base font-bold text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50">{nextStepLabel}</button>
  </>;
}

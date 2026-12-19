"use client";

import { useMemo, useState } from "react";
import { PalletVisualization, type PalletVisualizationRow } from "@/components/receiving/PalletVisualization";

type Line = {
  id: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  lot: string;
  spq: number;
  uom: string;
  expectedCartons: number;
  allocatedCartons: number;
  remainingCartons: number;
  unitCbm?: number;
};

type SelectedRow = { wrrItemId: string; itemId: string; lotNumber: string; cartonCount: number };

const controlClass = "h-11 w-full rounded-lg border border-slate-300 bg-white px-3 font-body text-body-md text-slate-900 focus:border-brand-navy focus:outline-hidden focus:ring-2 focus:ring-brand-navy/20";
const labelClass = "block min-h-6 font-label text-label font-semibold text-slate-600";

export function PalletContentsForm({ lines, save, requestId, totalPalletsCreated = 0, initialContents = [], editDraftId }: { lines: Line[]; save: (data: FormData) => Promise<void>; requestId?: string; totalPalletsCreated?: number; initialContents?: SelectedRow[]; editDraftId?: string }) {
  const [selected, setSelected] = useState<SelectedRow[]>(initialContents);
  const [search, setSearch] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const [error, setError] = useState("");
  const suggestionsId = "expected-wrr-line-suggestions";

  const lineFor = (id: string) => lines.find((line) => line.id === id);
  const selectedForLine = (id: string, except = -1) => selected.reduce((sum, row, index) => index === except || row.wrrItemId !== id ? sum : sum + row.cartonCount, 0);
  const maximumFor = (index: number) => {
    const row = selected[index];
    const line = row ? lineFor(row.wrrItemId) : undefined;
    return Math.max(0, (line?.remainingCartons ?? 0) - selectedForLine(row?.wrrItemId ?? "", index));
  };

  function addLine(id: string) {
    const line = lineFor(id);
    if (!line || line.remainingCartons - selectedForLine(id) < 1) return;
    setSelected((current) => [...current, { wrrItemId: line.id, itemId: line.itemId, lotNumber: line.lot, cartonCount: 1 }]);
    setSearch(""); setSearchFocused(false); setActiveSuggestion(-1); setError("");
  }

  function updateCount(index: number, raw: string) {
    const next = raw === "" ? 0 : Number(raw);
    setSelected((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, cartonCount: next } : row));
    setError(raw !== "" && (!Number.isSafeInteger(next) || next < 1 || next > maximumFor(index)) ? `Enter a whole number from 1 to ${maximumFor(index)} cartons for this line.` : "");
  }

  function adjustCount(index: number, delta: number) {
    const row = selected[index];
    if (!row) return;
    const next = Math.min(maximumFor(index), Math.max(0, row.cartonCount + delta));
    setSelected((current) => current.map((entry, rowIndex) => rowIndex === index ? { ...entry, cartonCount: next } : entry));
    setError("");
  }

  const normalizedSearch = search.trim().toLocaleLowerCase();
  const filteredLines = useMemo(() => lines.filter((line) => !normalizedSearch || line.itemCode.toLocaleLowerCase().includes(normalizedSearch) || line.itemName.toLocaleLowerCase().includes(normalizedSearch) || line.lot.toLocaleLowerCase().includes(normalizedSearch)), [lines, normalizedSearch]);
  const suggestions = filteredLines.slice(0, 8);
  const showSuggestions = searchFocused && suggestions.length > 0;
  const selectedCartons = selected.reduce((sum, row) => sum + (Number.isFinite(row.cartonCount) ? row.cartonCount : 0), 0);
  const selectedUnits = selected.reduce((sum, row) => { const line = lineFor(row.wrrItemId); return sum + (line ? row.cartonCount * line.spq : 0); }, 0);
  const selectedCbm = selected.reduce((sum, row) => { const line = lineFor(row.wrrItemId); return sum + (line ? row.cartonCount * Number(line.unitCbm ?? 0) : 0); }, 0);
  const expectedCartons = lines.reduce((sum, line) => sum + line.expectedCartons, 0);
  const previouslyAllocated = lines.reduce((sum, line) => sum + line.allocatedCartons, 0);
  const remainingBeforeThisPallet = Math.max(0, expectedCartons - previouslyAllocated);
  const remainingAfterThisPallet = Math.max(0, remainingBeforeThisPallet - selectedCartons);
  const progressPercent = expectedCartons > 0 ? Math.min(100, ((previouslyAllocated + selectedCartons) / expectedCartons) * 100) : 0;
  const visualizationRows: PalletVisualizationRow[] = selected.flatMap((entry) => {
    const line = lineFor(entry.wrrItemId);
    return line ? [{ itemCode: line.itemCode, itemName: line.itemName, lotNumber: entry.lotNumber, cartonCount: Math.max(0, entry.cartonCount), quantity: Math.max(0, entry.cartonCount) * line.spq, spq: line.spq, unitCbm: line.unitCbm }] : [];
  });

  return (
    <form action={save} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 lg:p-6" onSubmit={(event) => {
      const keys = new Set<string>();
      const invalid = selected.some((row, index) => {
        const key = `${row.wrrItemId}|${row.lotNumber.trim().toLocaleLowerCase()}`;
        const duplicate = keys.has(key); keys.add(key);
        return duplicate || !row.lotNumber.trim() || !Number.isSafeInteger(row.cartonCount) || row.cartonCount < 1 || row.cartonCount > maximumFor(index);
      });
      if (invalid) { event.preventDefault(); setError("Review each pallet row: enter a unique lot number and a whole carton quantity within the remaining WRR allocation."); return; }
      const key = event.currentTarget.elements.namedItem("clientRequestId") as HTMLInputElement | null;
      if (key && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key.value)) key.value = crypto.randomUUID();
    }}>
      <input type="hidden" name="contents" value={JSON.stringify(selected)} />
      <input type="hidden" name="clientRequestId" defaultValue={requestId ?? ""} />
      {editDraftId && <input type="hidden" name="editDraftId" value={editDraftId} />}

      <section className="mb-5 rounded-xl border border-slate-200 bg-slate-50/80 p-4" aria-label="Shipment reconciliation summary">
        <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="font-label text-label font-bold uppercase tracking-[0.12em] text-brand-navy">Shipment reconciliation</p><p className="mt-1 font-body text-body-sm text-slate-600">Allocation updates as you build this pallet.</p></div><p className="font-mono text-body-sm font-bold text-slate-700">{totalPalletsCreated} {totalPalletsCreated === 1 ? "pallet" : "pallets"} created</p></div>
        <div className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4"><div><span className="block text-slate-500">Expected</span><strong className="font-mono text-slate-900">{expectedCartons} cartons</strong></div><div><span className="block text-slate-500">Previously allocated</span><strong className="font-mono text-slate-900">{previouslyAllocated} cartons</strong></div><div><span className="block text-slate-500">On this pallet</span><strong className="font-mono text-brand-navy">{selectedCartons} cartons</strong></div><div><span className="block text-slate-500">Remaining</span><strong className={`font-mono ${remainingAfterThisPallet === 0 ? "text-emerald-700" : "text-slate-900"}`}>{remainingAfterThisPallet} cartons {remainingAfterThisPallet === 0 ? "✓" : ""}</strong></div></div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200" aria-label={`${Math.round(progressPercent)} percent allocated`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progressPercent)}><div className="h-full rounded-full bg-brand-navy transition-[width] motion-reduce:transition-none" style={{ width: `${progressPercent}%` }} /></div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.45fr)_minmax(20rem,.9fr)] lg:items-start">
        <div className="min-w-0 space-y-5">
          <section aria-labelledby="pallet-contents-heading" className="space-y-3"><div className="flex flex-wrap items-baseline justify-between gap-3"><div><h2 id="pallet-contents-heading" className="font-heading text-title-md font-bold text-slate-950">On this pallet</h2><p className="mt-1 font-body text-body-sm text-slate-600">Add each physical lot once, then enter its carton quantity.</p></div><span className="font-mono text-body-sm text-slate-600">{selected.length} {selected.length === 1 ? "line" : "lines"}</span></div>{selected.length === 0 && <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 font-body text-body-sm text-slate-600">No items added yet. Choose an eligible WRR line below.</p>}
            {selected.map((entry, index) => { const line = lineFor(entry.wrrItemId); if (!line) return null; const max = maximumFor(index); const lineOnPallet = selectedForLine(line.id); const remainingAfter = Math.max(0, line.remainingCartons - lineOnPallet); const countInvalid = !Number.isSafeInteger(entry.cartonCount) || entry.cartonCount < 1 || entry.cartonCount > max; return <article key={`${entry.wrrItemId}-${index}`} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"><header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3"><div className="min-w-0"><p className="font-mono text-body-md font-bold text-brand-navy">{line.itemCode}</p><p className="mt-0.5 truncate font-body text-body-sm text-slate-700">{line.itemName}</p><p className="mt-0.5 font-body text-body-xs text-slate-500">WRR line · {line.id.slice(0, 8)}</p></div><button type="button" onClick={() => setSelected((current) => current.filter((_, rowIndex) => rowIndex !== index))} className="min-h-10 rounded-lg border border-rose-200 px-3 font-label text-label-xs font-bold text-rose-700 hover:bg-rose-50">Remove item</button></header><div className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 text-label-xs"><div><span className="block text-slate-500">Expected</span><strong className="font-mono text-slate-900">{line.expectedCartons}</strong></div><div><span className="block text-slate-500">Allocated</span><strong className="font-mono text-slate-900">{line.allocatedCartons + lineOnPallet}</strong></div><div><span className="block text-slate-500">Remaining</span><strong className="font-mono text-emerald-700">{remainingAfter}</strong></div></div><div className="mt-4 grid gap-4 sm:grid-cols-2"><div><label className={labelClass} htmlFor={`lot-${index}`}>Lot number</label><input id={`lot-${index}`} value={entry.lotNumber} onChange={(event) => setSelected((current) => current.map((row, rowIndex) => rowIndex === index ? { ...row, lotNumber: event.target.value } : row))} className={controlClass} required maxLength={100} /></div><div><label className={labelClass} htmlFor={`count-${index}`}>Cartons on this pallet</label><div className={`flex h-11 overflow-hidden rounded-lg border bg-white ${countInvalid ? "border-rose-400" : "border-slate-300"}`}><button type="button" aria-label={`Decrease cartons for ${line.itemCode}`} onClick={() => adjustCount(index, -1)} className="flex w-12 shrink-0 items-center justify-center border-r border-slate-200 text-xl font-bold text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40" disabled={entry.cartonCount <= 0}>−</button><input id={`count-${index}`} type="number" inputMode="numeric" min={0} max={max} step={1} value={Number.isFinite(entry.cartonCount) ? entry.cartonCount : ""} onChange={(event) => updateCount(index, event.target.value)} aria-invalid={countInvalid} className="receiving-carton-count min-w-0 flex-1 border-0 bg-transparent px-2 text-center font-mono text-body-md focus:outline-none" required /><button type="button" aria-label={`Increase cartons for ${line.itemCode}`} onClick={() => adjustCount(index, 1)} className="flex w-12 shrink-0 items-center justify-center border-l border-slate-200 text-xl font-bold text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40" disabled={entry.cartonCount >= max}>+</button></div><p className={`mt-1 min-h-8 font-body text-body-sm ${countInvalid ? "text-rose-700" : "text-slate-600"}`}>{countInvalid ? `Enter a whole number from 1 to ${max} cartons.` : `Maximum for this line: ${max} cartons`}</p></div></div><div className="mt-3 grid grid-cols-2 gap-3 border-t border-slate-100 pt-3 text-label-xs sm:grid-cols-4"><div><span className="block text-slate-500">SPQ</span><strong className="font-mono text-slate-800">{line.spq}</strong></div><div><span className="block text-slate-500">Total units</span><strong className="font-mono text-slate-800">{Math.max(0, entry.cartonCount) * line.spq}</strong></div><div><span className="block text-slate-500">UOM</span><strong className="font-mono text-slate-800">{line.uom.toUpperCase()}</strong></div><div><span className="block text-slate-500">CBM</span><strong className="font-mono text-slate-800">{(Math.max(0, entry.cartonCount) * Number(line.unitCbm ?? 0)).toFixed(2)}</strong></div></div></article>; })}
          </section>

          <section aria-labelledby="add-pallet-item-heading" className="rounded-xl border border-slate-200 bg-slate-50/70 p-4"><h2 id="add-pallet-item-heading" className="font-heading text-body-lg font-bold text-slate-950">Available WRR lines</h2><p id="expected-line-help" className="mt-1 font-body text-body-sm text-slate-600">Search by item code, description, or lot, or choose a line directly.</p><div className="relative mt-3"><label htmlFor="expected-line-search" className="sr-only">Search expected WRR items</label><input id="expected-line-search" type="search" role="combobox" aria-autocomplete="list" aria-expanded={showSuggestions} aria-controls={suggestionsId} aria-activedescendant={showSuggestions && activeSuggestion >= 0 && suggestions[activeSuggestion] ? `${suggestionsId}-${suggestions[activeSuggestion].id}` : undefined} aria-describedby="expected-line-help" autoComplete="off" value={search} onFocus={() => setSearchFocused(true)} onBlur={() => setSearchFocused(false)} onChange={(event) => { setSearch(event.target.value); setActiveSuggestion(-1); }} onKeyDown={(event) => { if (event.key === "ArrowDown" && suggestions.length) { event.preventDefault(); setActiveSuggestion((current) => current < 0 ? 0 : (current + 1) % suggestions.length); } else if (event.key === "ArrowUp" && suggestions.length) { event.preventDefault(); setActiveSuggestion((current) => current < 0 ? suggestions.length - 1 : (current - 1 + suggestions.length) % suggestions.length); } else if (event.key === "Enter" && showSuggestions) { event.preventDefault(); const suggestion = suggestions[activeSuggestion >= 0 ? activeSuggestion : 0]; if (suggestion) addLine(suggestion.id); } else if (event.key === "Escape") setSearchFocused(false); }} placeholder="Search item code, name, or lot" className={`${controlClass} h-12`} />{showSuggestions && <ul id={suggestionsId} role="listbox" aria-label="Matching expected WRR lines" className="absolute inset-x-0 top-full z-50 mt-1 max-h-72 overflow-y-auto rounded-lg border border-slate-300 bg-white p-1 shadow-xl">{suggestions.map((line, index) => <li key={line.id} role="presentation"><button type="button" role="option" aria-selected={index === activeSuggestion} onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setActiveSuggestion(index)} onClick={() => addLine(line.id)} disabled={line.remainingCartons - selectedForLine(line.id) < 1} className={`flex min-h-14 w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left ${index === activeSuggestion ? "bg-sky-50" : "hover:bg-slate-50"} disabled:cursor-not-allowed disabled:opacity-50`}><span className="min-w-0"><span className="block truncate font-mono font-semibold text-brand-navy">{line.itemCode}</span><span className="block truncate font-body text-body-sm text-slate-700">{line.itemName}{line.lot ? ` · Lot ${line.lot}` : ""}</span></span><span className="shrink-0 font-mono text-label-xs text-slate-600">{Math.max(0, line.remainingCartons - selectedForLine(line.id))} left</span></button></li>)}</ul>}</div><div className="mt-3 grid gap-2 sm:grid-cols-2">{filteredLines.map((line) => { const onPallet = selectedForLine(line.id); const remaining = Math.max(0, line.remainingCartons - onPallet); const complete = remaining === 0; return <article key={line.id} className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3"><div className="min-w-0"><p className="truncate font-mono text-body-sm font-bold text-slate-900">{line.itemCode} {complete && <span className="text-emerald-700">✓</span>}</p><p className="truncate font-body text-body-xs text-slate-600">{line.itemName}</p><p className="mt-1 font-mono text-label-xs text-slate-500">Expected {line.expectedCartons} · Allocated {line.allocatedCartons + onPallet} · Remaining {remaining}</p></div><button type="button" onClick={() => addLine(line.id)} disabled={complete} className="min-h-10 shrink-0 rounded-lg bg-brand-navy px-3 font-label text-label-xs font-bold text-white disabled:cursor-not-allowed disabled:bg-slate-300">{complete ? "Complete" : "Add"}</button></article>; })}</div></section>
        </div>
        <aside className="min-w-0 lg:sticky lg:top-5"><PalletVisualization rows={visualizationRows} label="Live pallet preview" /></aside>
      </div>

      <details className="mt-5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
        <summary className="min-h-11 cursor-pointer py-2 font-label text-label font-semibold text-slate-800">Optional measured pallet size and weight</summary>
        <p className="mb-3 text-sm text-slate-600">Use these only when the loaded pallet differs from the item-master estimate. Measurements help verify whether a storage position physically fits.</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[["measuredLengthCm", "Length (cm)"], ["measuredWidthCm", "Width (cm)"], ["measuredHeightCm", "Height (cm)"], ["measuredWeightKg", "Total weight (kg)"]].map(([name, label]) => <label key={name} className="text-sm font-semibold text-slate-700">{label}<input name={name} type="number" min="0.01" step="0.01" inputMode="decimal" className={`${controlClass} mt-1`} /></label>)}
        </div>
      </details>

      {error && <p role="alert" className="mt-5 rounded-lg border border-rose-300 bg-rose-50 p-3 font-body text-body-sm text-rose-900">{error}</p>}
      <footer className="mt-6 flex flex-col gap-4 border-t border-slate-200 pt-4 sm:flex-row sm:items-center sm:justify-between"><p className="font-mono text-body-sm text-slate-600">{selectedCartons} cartons · {selectedCbm.toFixed(2)} CBM · {selectedUnits} units</p><div className="flex flex-col gap-2 sm:flex-row"><button type="submit" name="nextAction" value="build_another" disabled={!selected.length} className="min-h-12 rounded-lg border border-brand-navy px-4 text-sm font-bold text-brand-navy hover:bg-brand-navy/5 disabled:cursor-not-allowed disabled:opacity-50 sm:shrink-0">Save &amp; build another pallet</button><button type="submit" disabled={!selected.length} className="min-h-12 rounded-lg bg-brand-navy px-4 text-sm font-bold text-white shadow-sm hover:bg-brand-navy/90 disabled:cursor-not-allowed disabled:opacity-50 sm:shrink-0">Save pallet contents</button></div></footer>
    </form>
  );
}

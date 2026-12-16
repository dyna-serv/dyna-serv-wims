"use client";

import { useState } from "react";
import { PalletVisualization, type PalletVisualizationRow } from "@/components/receiving/PalletVisualization";

type Line = { id: string; itemId: string; itemCode: string; itemName: string; lot: string; spq: number; remainingCartons: number; unitCbm?: number };

export function PalletContentsForm({ lines, save, requestId }: { lines: Line[]; save: (data: FormData) => Promise<void>; requestId?: string }) {
  const [selected, setSelected] = useState<Array<{ wrrItemId: string; itemId: string; lotNumber: string; cartonCount: number }>>([]);
  const [search, setSearch] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const [error, setError] = useState("");
  const suggestionsId = "expected-wrr-line-suggestions";

  function addLine(lineId: string) {
    const line = lines.find((candidate) => candidate.id === lineId);
    if (!line) return;
    const existing = selected.filter((entry) => entry.wrrItemId === line.id);
    if (line.lot && existing.length > 0) return;
    setSelected((current) => [...current, {
      wrrItemId: line.id, itemId: line.itemId, lotNumber: line.lot, cartonCount: 1,
    }]);
    setSearch("");
    setActiveSuggestion(-1);
    setError("");
  }

  const availableLines = lines.filter((line) => {
    const existing = selected.filter((entry) => entry.wrrItemId === line.id);
    return !line.lot || existing.length === 0;
  });
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const suggestions = availableLines.filter((line) => {
    if (!normalizedSearch) return true;
    return line.itemCode.toLocaleLowerCase().includes(normalizedSearch)
      || line.itemName.toLocaleLowerCase().includes(normalizedSearch)
      || line.lot.toLocaleLowerCase().includes(normalizedSearch);
  }).slice(0, 8);
  const showSuggestions = searchFocused && suggestions.length > 0;
  const visualizationRows: PalletVisualizationRow[] = selected.map((entry) => {
    const line = lines.find((candidate) => candidate.id === entry.wrrItemId)!;
    return { itemCode: line.itemCode, itemName: line.itemName, lotNumber: entry.lotNumber, cartonCount: entry.cartonCount, quantity: entry.cartonCount * line.spq, spq: line.spq, unitCbm: line.unitCbm };
  });

  return (
    <form action={save} className="space-y-4 pb-28" onSubmit={(event) => {
      if (selected.some((row) => !row.lotNumber.trim() || !Number.isSafeInteger(row.cartonCount) || row.cartonCount < 1)) {
        event.preventDefault(); setError("Enter a lot number and a positive carton count for each pallet content row."); return;
      }
      const key = event.currentTarget.elements.namedItem("clientRequestId") as HTMLInputElement | null;
      if (key && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key.value)) key.value = crypto.randomUUID();
    }}>
      <section aria-labelledby="pallet-contents-heading" className="space-y-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="pallet-contents-heading" className="text-lg font-bold text-slate-950">On this pallet</h2>
          <span className="text-sm text-slate-600">{selected.length} {selected.length === 1 ? "line" : "lines"}</span>
        </div>
        {selected.length === 0 && (
          <p className="rounded-lg border border-dashed border-slate-400 bg-white p-4 text-sm text-slate-700">No items added yet. Search the WRR lines below and add what is physically on this pallet.</p>
        )}
      {selected.map((entry, index) => {
        const line = lines.find((candidate) => candidate.id === entry.wrrItemId)!;
        return (
          <section key={`${entry.wrrItemId}-${index}`} className="rounded-xl border border-slate-300 bg-white p-4">
            <h2 className="break-words font-mono text-base font-semibold text-slate-900">{line.itemCode}</h2>
            <p className="mt-1 text-sm text-slate-700">{line.itemName} · {line.spq} units per carton</p>
            <label className="mt-3 block text-sm font-medium" htmlFor={`lot-${index}`}>Lot number</label>
            <input id={`lot-${index}`} value={entry.lotNumber} onChange={(event) => setSelected((current) => current.map((row, i) => i === index ? { ...row, lotNumber: event.target.value } : row))} className="mt-1 h-12 w-full rounded-md border border-slate-400 px-3 text-base" required maxLength={100} />
            <label className="mt-3 block text-sm font-medium" htmlFor={`count-${index}`}>Cartons on this pallet</label>
            <input id={`count-${index}`} type="number" inputMode="numeric" min={1} value={entry.cartonCount} onChange={(event) => setSelected((current) => current.map((row, i) => i === index ? { ...row, cartonCount: Number(event.target.value) } : row))} className="mt-1 h-12 w-full rounded-md border border-slate-400 px-3 text-base" required />
            <p className="mt-2 text-sm text-slate-700">{entry.cartonCount * line.spq} total units</p>
            <button type="button" onClick={() => setSelected((current) => current.filter((_, i) => i !== index))} className="mt-3 min-h-11 text-sm font-semibold text-rose-700">Remove content</button>
          </section>
        );
      })}
      </section>
      {selected.length > 0 && <PalletVisualization rows={visualizationRows} label="Live pallet preview" />}
      {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      <input type="hidden" name="contents" value={JSON.stringify(selected)} />
      <input type="hidden" name="clientRequestId" defaultValue={requestId ?? ""} />
      <section aria-labelledby="add-pallet-item-heading" className="space-y-2">
        <h2 id="add-pallet-item-heading" className="text-lg font-bold text-slate-950">Add another expected item or lot</h2>
        <p id="expected-line-help" className="text-sm text-slate-700">Search by item code, item name, or lot. Choose a WRR line to add one carton; you can adjust its count below.</p>
        <div className="relative">
          <label htmlFor="expected-line-search" className="sr-only">Search expected WRR items</label>
          <input
            id="expected-line-search"
            type="search"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={showSuggestions}
            aria-controls={suggestionsId}
            aria-activedescendant={showSuggestions && activeSuggestion >= 0 && suggestions[activeSuggestion] ? `${suggestionsId}-${suggestions[activeSuggestion].id}` : undefined}
            aria-describedby="expected-line-help"
            autoComplete="off"
            value={search}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            onChange={(event) => { setSearch(event.target.value); setActiveSuggestion(-1); }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown" && suggestions.length) {
                event.preventDefault(); setSearchFocused(true); setActiveSuggestion((current) => current < 0 ? 0 : (current + 1) % suggestions.length);
              } else if (event.key === "ArrowUp" && suggestions.length) {
                event.preventDefault(); setActiveSuggestion((current) => current < 0 ? suggestions.length - 1 : (current - 1 + suggestions.length) % suggestions.length);
              } else if (event.key === "Enter" && showSuggestions) {
                event.preventDefault();
                const suggestion = suggestions[activeSuggestion >= 0 ? activeSuggestion : 0];
                if (suggestion) addLine(suggestion.id);
              } else if (event.key === "Escape") {
                setSearchFocused(false);
              }
            }}
            placeholder="Search item code, name, or lot"
            className="h-12 w-full rounded-md border border-slate-400 bg-white px-3 text-base focus:border-sky-800 focus:outline-none focus:ring-2 focus:ring-sky-800/30"
          />
          {showSuggestions && (
            <ul id={suggestionsId} role="listbox" aria-label="Matching expected WRR lines" className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-lg border border-slate-300 bg-white p-1 shadow-lg">
              {suggestions.map((line, index) => (
                <li key={line.id} role="presentation">
                  <div
                    id={`${suggestionsId}-${line.id}`}
                    role="option"
                    aria-selected={index === activeSuggestion}
                    tabIndex={-1}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActiveSuggestion(index)}
                    onClick={() => addLine(line.id)}
                    className={`min-h-14 w-full cursor-pointer rounded-md px-3 py-2 text-left ${index === activeSuggestion ? "bg-sky-50 text-sky-950" : "text-slate-900 hover:bg-slate-50"}`}
                  >
                    <span className="block break-words font-mono font-semibold">{line.itemCode}</span>
                    <span className="block break-words text-sm text-slate-700">{line.itemName} · {line.lot ? `Lot ${line.lot}` : "Lot to confirm on pallet"}</span>
                    <span className="block text-xs text-slate-600">{line.spq} units per carton</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
        {searchFocused && suggestions.length === 0 && (
          <p className="rounded-md bg-white p-3 text-sm text-slate-700" role="status">{normalizedSearch ? `No outstanding WRR items or lots match “${search}”. Try another item code or lot.` : "No outstanding WRR item or lot remains available to add."}</p>
        )}
      </section>
      <button type="submit" disabled={!selected.length} className="fixed inset-x-0 bottom-0 z-10 min-h-16 border-t border-slate-300 bg-white px-5 pb-[env(safe-area-inset-bottom)] text-lg font-bold text-white [background:#174A6E] disabled:opacity-50">Save pallet contents</button>
    </form>
  );
}

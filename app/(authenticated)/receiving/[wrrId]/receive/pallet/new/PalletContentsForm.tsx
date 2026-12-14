"use client";

import { useState } from "react";

type Line = { id: string; itemId: string; item: string; lot: string; spq: number; remainingCartons: number };

export function PalletContentsForm({ lines, save, requestId }: { lines: Line[]; save: (data: FormData) => Promise<void>; requestId?: string }) {
  const [selected, setSelected] = useState<Array<{ wrrItemId: string; itemId: string; lotNumber: string; cartonCount: number }>>([]);
  const [selectedLineId, setSelectedLineId] = useState("");
  const [error, setError] = useState("");

  function addLine() {
    const line = lines.find((candidate) => candidate.id === selectedLineId);
    if (!line) return;
    const existing = selected.filter((entry) => entry.wrrItemId === line.id);
    if (line.lot && existing.length > 0) return;
    setSelected((current) => [...current, {
      wrrItemId: line.id, itemId: line.itemId, lotNumber: line.lot, cartonCount: 1,
    }]);
  }

  return (
    <form action={save} className="space-y-4 pb-28" onSubmit={(event) => {
      if (selected.some((row) => !row.lotNumber.trim() || !Number.isSafeInteger(row.cartonCount) || row.cartonCount < 1)) {
        event.preventDefault(); setError("Enter a lot number and a positive carton count for each pallet content row."); return;
      }
      const key = event.currentTarget.elements.namedItem("clientRequestId") as HTMLInputElement | null;
      if (key && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key.value)) key.value = crypto.randomUUID();
    }}>
      {selected.map((entry, index) => {
        const line = lines.find((candidate) => candidate.id === entry.wrrItemId)!;
        return (
          <section key={`${entry.wrrItemId}-${index}`} className="rounded-xl border border-slate-300 bg-white p-4">
            <h2 className="text-base font-semibold text-slate-900">{line.item}</h2>
            <p className="mt-1 text-sm text-slate-700">{line.spq} units per carton</p>
            <label className="mt-3 block text-sm font-medium" htmlFor={`lot-${index}`}>Lot number</label>
            <input id={`lot-${index}`} value={entry.lotNumber} onChange={(event) => setSelected((current) => current.map((row, i) => i === index ? { ...row, lotNumber: event.target.value } : row))} className="mt-1 h-12 w-full rounded-md border border-slate-400 px-3 text-base" required maxLength={100} />
            <label className="mt-3 block text-sm font-medium" htmlFor={`count-${index}`}>Cartons on this pallet</label>
            <input id={`count-${index}`} type="number" inputMode="numeric" min={1} value={entry.cartonCount} onChange={(event) => setSelected((current) => current.map((row, i) => i === index ? { ...row, cartonCount: Number(event.target.value) } : row))} className="mt-1 h-12 w-full rounded-md border border-slate-400 px-3 text-base" required />
            <p className="mt-2 text-sm text-slate-700">{entry.cartonCount * line.spq} total units</p>
            <button type="button" onClick={() => setSelected((current) => current.filter((_, i) => i !== index))} className="mt-3 min-h-11 text-sm font-semibold text-rose-700">Remove content</button>
          </section>
        );
      })}
      {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
      <input type="hidden" name="contents" value={JSON.stringify(selected)} />
      <input type="hidden" name="clientRequestId" defaultValue={requestId ?? ""} />
      <label htmlFor="expected-line" className="block text-sm font-semibold">Expected WRR item / lot</label>
      <select id="expected-line" value={selectedLineId} onChange={(event) => setSelectedLineId(event.target.value)} className="h-12 w-full rounded-md border border-slate-400 bg-white px-3 text-base">
        <option value="">Choose an outstanding item</option>
        {lines.filter((line) => {
          const existing = selected.filter((entry) => entry.wrrItemId === line.id);
          return !line.lot || existing.length === 0;
        }).map((line) => <option key={line.id} value={line.id}>{line.item} · {line.lot || "lot to confirm"}</option>)}
      </select>
      <button type="button" onClick={addLine} disabled={!selectedLineId} className="min-h-12 w-full rounded-lg border border-slate-500 bg-white px-4 font-semibold text-slate-900 disabled:opacity-50">Add selected item or lot</button>
      <button type="submit" disabled={!selected.length} className="fixed inset-x-0 bottom-0 z-10 min-h-16 border-t border-slate-300 bg-white px-5 pb-[env(safe-area-inset-bottom)] text-lg font-bold text-white [background:#174A6E] disabled:opacity-50">Save pallet contents</button>
    </form>
  );
}

"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "@/components/ui/icons";
import { saveWarehouseRack, type RackInput } from "@/lib/actions/warehouse-layout";
import type { SavedWarehouseLayout } from "@/lib/db/queries/warehouse-layout";
import type { LocationMapRow } from "@/lib/db/queries/locations";
import { draftForRack, WarehouseMergeEditor } from "./WarehouseRackEditor";
import { WarehouseRackCapacityBulkEditor } from "./WarehouseRackCapacityBulkEditor";

export function LocationsEditWorkspace({ layout, rows, initialRack }: { layout: SavedWarehouseLayout; rows: LocationMapRow[]; initialRack?: string }) {
  const racks = layout.racks.filter((rack) => rack.id);
  const [selectedIds, setSelectedIds] = useState<string[]>(() => {
    const initial = racks.find((rack) => rack.rack === initialRack);
    return initial?.id ? [initial.id] : [];
  });
  const [search, setSearch] = useState("");
  const [selectedCellIds, setSelectedCellIds] = useState<string[]>([]);
  const selected = racks.filter((rack) => selectedIds.includes(rack.id!));
  const rackCells = selected.length === 1 ? layout.cells.filter((cell) => cell.rack === selected[0].rack && cell.id && cell.locationId && !cell.isDisabled) : [];
  const visible = racks.filter((rack) => {
    const term = search.trim().toLowerCase();
    return !term || `${rack.rack} ${rack.name ?? ""}`.toLowerCase().includes(term) || layout.cells.some((cell) => cell.rack === rack.rack && cell.label?.toLowerCase().includes(term));
  });
  const positionCounts = useMemo(() => new Map(racks.map((rack) => [rack.rack, layout.cells.filter((cell) => cell.rack === rack.rack && cell.locationId).length])), [layout.cells, racks]);

  function toggle(id: string) {
    setSelectedIds((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  }

  return (
    <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(15rem,18rem)_minmax(0,1fr)] lg:items-start">
      <aside className="rounded-xl border border-outline-variant bg-surface-white p-4 shadow-xs" aria-label="Select racks">
        <h2 className="font-heading text-lg font-semibold text-brand-navy">Select racks</h2>
        <label className="mt-3 block text-sm font-medium text-on-surface">Search racks or locations
          <span className="relative mt-1 block"><Search size={16} aria-hidden="true" className="absolute left-3 top-3.5 text-text-grey" /><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} className="h-11 w-full rounded-lg border border-outline-variant bg-white pl-9 pr-3 text-sm" placeholder="Rack or location" /></span>
        </label>
        <div className="mt-3 flex items-center justify-between gap-2 text-xs font-semibold text-brand-navy">
          <button type="button" onClick={() => setSelectedIds(racks.map((rack) => rack.id!))} className="min-h-9 underline">Select all</button>
          <button type="button" onClick={() => setSelectedIds([])} disabled={selectedIds.length === 0} className="min-h-9 underline disabled:opacity-50">Clear</button>
        </div>
        <p role="status" className="mt-1 text-sm font-semibold text-on-surface">{selected.length} of {racks.length} racks selected</p>
        <div className="mt-2 max-h-[32rem] space-y-1 overflow-y-auto">
          {visible.map((rack) => <label key={rack.id} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 ${selectedIds.includes(rack.id!) ? "border-brand-navy bg-blue-50" : "border-transparent hover:bg-slate-50"}`}>
            <input type="checkbox" checked={selectedIds.includes(rack.id!)} onChange={() => toggle(rack.id!)} className="h-4 w-4 accent-brand-navy" />
            <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-on-surface">{rack.name ?? `Rack ${rack.rack}`}</span><span className="block text-xs text-text-grey">{rack.rack} · {positionCounts.get(rack.rack) ?? 0} locations</span></span>
          </label>)}
          {visible.length === 0 && <p className="py-3 text-sm text-text-grey">No racks match this search.</p>}
        </div>
      </aside>
      <main className="min-w-0 rounded-xl border border-outline-variant bg-surface-white p-4 shadow-xs sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div><h2 className="font-heading text-lg font-semibold text-brand-navy">Rack configuration</h2><p className="mt-1 text-sm text-text-grey">Select one rack to edit its name and structure. Capacity changes can apply to any selection.</p></div>
          {selected.length > 0 && <button type="button" onClick={() => setSelectedIds([])} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-outline-variant px-2 text-xs font-semibold text-brand-navy"><X size={13} /> Deselect</button>}
        </div>
        {selected.length === 0 ? <p className="mt-5 rounded-lg bg-slate-50 p-4 text-sm text-text-grey">Choose a rack on the left to edit its configuration.</p> : <>
          {selected.length === 1 && <SingleRackForm key={selected[0].id} layout={layout} rack={selected[0]} />}
          {selected.length > 1 && <p className="mt-4 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-950">{selected.length} racks selected. Rack names, levels, and positions are edited one rack at a time.</p>}
          <WarehouseRackCapacityBulkEditor key={selectedIds.join(",")} layout={layout} rows={rows} selectedRackIds={selectedIds} />
          {selected.length === 1 && <details className="mt-4 rounded-lg border border-outline-variant bg-white p-3"><summary className="cursor-pointer text-sm font-semibold text-brand-navy">Merge or split rack levels</summary>
            <p className="mt-2 text-xs text-text-grey">Select adjacent levels in the same position to merge. Existing stock must be moved first.</p>
            <div className="mt-2 grid max-h-48 grid-cols-2 gap-1 overflow-y-auto sm:grid-cols-3 xl:grid-cols-4">{rackCells.map((cell) => <label key={cell.id} className="flex min-h-9 items-center gap-2 rounded border border-outline-variant px-2 text-xs"><input type="checkbox" checked={selectedCellIds.includes(cell.id!)} onChange={() => setSelectedCellIds((current) => current.includes(cell.id!) ? current.filter((id) => id !== cell.id) : [...current, cell.id!])} />{cell.label}</label>)}</div>
            <WarehouseMergeEditor key={selected[0].id} layout={layout} rows={rows} selectedCells={rackCells.filter((cell) => selectedCellIds.includes(cell.id!))} selectionSource="list" />
          </details>}
        </>}
      </main>
    </div>
  );
}

function SingleRackForm({ layout, rack }: { layout: SavedWarehouseLayout; rack: SavedWarehouseLayout["racks"][number] }) {
  const router = useRouter();
  const [draft, setDraft] = useState<RackInput>(() => draftForRack(rack, layout));
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  useEffect(() => { setDraft(draftForRack(rack, layout)); }, [rack, layout]);
  function update<K extends keyof RackInput>(key: K, value: RackInput[K]) { setDraft((current) => ({ ...current, [key]: value })); setError(""); }
  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setMessage("");
    startTransition(async () => {
      const result = await saveWarehouseRack(draft);
      if (!result.ok) { setError(result.error); return; }
      setDraft((current) => ({ ...current, expectedVersion: result.version }));
      setMessage(`Rack ${rack.rack} saved. Updated locations will appear in Table View and Map View.`);
      router.refresh();
    });
  }
  const field = (label: string, key: "levels" | "positions" | "width" | "height") => <label className="block text-sm font-medium text-on-surface">{label}<input type="number" required min={key === "levels" || key === "positions" ? 1 : 0.1} step={key === "levels" || key === "positions" ? 1 : 0.1} value={draft[key]} onChange={(event) => update(key, Number(event.target.value))} className="mt-1 h-11 w-full rounded-lg border border-outline-variant px-3" /></label>;
  return <form onSubmit={save} className="mt-4 border-t border-outline-variant pt-4">
    <h3 className="text-sm font-semibold text-on-surface">Rack {rack.rack}</h3>
    <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <label className="block text-sm font-medium text-on-surface">Rack name<input required maxLength={100} value={draft.name} onChange={(event) => update("name", event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-outline-variant px-3" /></label>
      {field("Levels", "levels")}{field("Positions", "positions")}{field("Map length", "width")}{field("Map height", "height")}
      <label className="block text-sm font-medium text-on-surface">Map rotation<select value={draft.rotationDegrees} onChange={(event) => update("rotationDegrees", Number(event.target.value) as RackInput["rotationDegrees"])} className="mt-1 h-11 w-full rounded-lg border border-outline-variant px-3"><option value={0}>0°</option><option value={90}>90°</option><option value={180}>180°</option><option value={270}>270°</option></select></label>
    </div>
    <details className="mt-3 rounded-lg border border-outline-variant p-3"><summary className="cursor-pointer text-sm font-semibold text-on-surface">Defaults for new locations</summary><p className="mt-1 text-xs text-text-grey">Existing position limits are edited below.</p><div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{([["Length (cm)", "defaultLengthCm"], ["Width (cm)", "defaultWidthCm"], ["Height (cm)", "defaultHeightCm"], ["Maximum CBM", "defaultMaxCbm"]] as const).map(([label, key]) => <label key={key} className="text-sm font-medium">{label}<input type="number" min="0.0001" step="any" value={draft[key] ?? ""} onChange={(event) => update(key, event.target.value === "" ? null : Number(event.target.value))} className="mt-1 h-11 w-full rounded-lg border border-outline-variant px-3" /></label>)}</div></details>
    {error && <p role="alert" className="mt-3 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">{error}</p>}
    {message && <p role="status" className="mt-3 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">{message}</p>}
    <div className="mt-3 flex justify-end"><button type="submit" disabled={pending} className="min-h-11 rounded-lg bg-brand-navy px-4 text-sm font-semibold text-white disabled:opacity-50">{pending ? "Saving…" : "Save rack"}</button></div>
  </form>;
}

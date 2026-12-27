"use client";

import { useDeferredValue, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { bulkConfigureWarehouseStoragePositions } from "@/lib/actions/warehouse-layout";
import type { SavedWarehouseLayout } from "@/lib/db/queries/warehouse-layout";
import type { LocationMapRow } from "@/lib/db/queries/locations";

type Scope = "all" | "racks" | "levels";
type Changes = {
  lengthCm?: number; widthCm?: number; heightCm?: number; maxCbm?: number;
  maxWeightKg?: number | null; maxPalletCount?: number; maxStackHeightCm?: number | null;
};

export function WarehouseRackCapacityBulkEditor({ layout, rows, onClose, selectedRackIds: externalRackIds }: { layout: SavedWarehouseLayout; rows: LocationMapRow[]; onClose?: () => void; selectedRackIds?: string[] }) {
  const router = useRouter();
  const [scope, setScope] = useState<Scope>(externalRackIds ? "racks" : "all");
  const [rackIds, setRackIds] = useState<string[]>(layout.racks.flatMap((rack) => rack.id ? [rack.id] : []));
  const [levelKeys, setLevelKeys] = useState<string[]>([]);
  const [onlyEmpty, setOnlyEmpty] = useState(false);
  const [replaceOverrides, setReplaceOverrides] = useState(false);
  const [recalculateCbm, setRecalculateCbm] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  // Keep controlled inputs immediate while lowering the priority of parsing and
  // rebuilding the multi-rack preview after each keystroke.
  const previewFields = useDeferredValue(fields);
  const [error, setError] = useState("");
  const [resultMessage, setResultMessage] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [isPending, startTransition] = useTransition();

  const selectedRackIds = externalRackIds ?? (scope === "all" ? layout.racks.flatMap((rack) => rack.id ? [rack.id] : []) : rackIds);
  const levels = useMemo(() => scope === "levels" ? levelKeys.flatMap((key) => {
    const [rackId, level] = key.split(":");
    return rackId && level ? [{ rackId, level: Number(level) }] : [];
  }) : [], [scope, levelKeys]);
  const parsedChanges = useMemo(() => {
    const values: Changes = {};
    for (const key of ["lengthCm", "widthCm", "heightCm", "maxCbm", "maxWeightKg", "maxPalletCount", "maxStackHeightCm"] as const) {
      const raw = previewFields[key];
      if (raw === undefined || raw === "") continue;
      if ((key === "maxWeightKg" || key === "maxStackHeightCm") && raw === "clear") {
        values[key] = null;
        continue;
      }
      const number = Number(raw);
      if (Number.isFinite(number)) values[key] = number;
    }
    return values;
  }, [previewFields]);

  const preview = useMemo(() => {
    const rowById = new Map(rows.map((row) => [row.id, row]));
    const selected = layout.cells.filter((cell) => cell.locationId && selectedRackIds.includes(layout.racks.find((rack) => rack.rack === cell.rack)?.id ?? "") &&
      (levels.length === 0 || levels.some((entry) => entry.rackId === layout.racks.find((rack) => rack.rack === cell.rack)?.id && entry.level === Number(cell.level))));
    const changesDimensions = parsedChanges.lengthCm !== undefined || parsedChanges.widthCm !== undefined || parsedChanges.heightCm !== undefined;
    const changesCbm = parsedChanges.maxCbm !== undefined || recalculateCbm;
    const hasOverride = (cell: SavedWarehouseLayout["cells"][number]) => {
      const rackId = layout.racks.find((rack) => rack.rack === cell.rack)?.id;
      const level = layout.levelDefaults.find((d) => d.rackId === rackId && d.level === Number(cell.level));
      const position = layout.capacitySettings.find((setting) => setting.locationId === cell.locationId);
      return (changesDimensions && (cell.lengthCm != null || cell.widthCm != null || cell.heightCm != null ||
          level?.lengthCm != null || level?.widthCm != null || level?.heightCm != null ||
          position?.lengthCm != null || position?.widthCm != null || position?.heightCm != null)) ||
        (changesCbm && (cell.maxCbmOverride != null || level?.maxCbm != null || position?.manualMaxCbm != null));
    };
    const isOccupied = (cell: SavedWarehouseLayout["cells"][number]) => {
      const row = cell.locationId ? rowById.get(cell.locationId) : undefined;
      return !row || row.occupiedCbm > 0 || row.totalUnits > 0 || row.totalBoxes > 0 ||
        Number(cell.activePalletCount ?? 0) > 0 || Number(cell.stagedPalletCount ?? 0) > 0;
    };
    const overridden = selected.filter(hasOverride);
    const occupied = selected.filter(isOccupied);
    const targets = selected.filter((cell) => (replaceOverrides || !hasOverride(cell)) && (!onlyEmpty || !isOccupied(cell)));
    const updated = targets.map((cell) => {
      const after = { lengthCm: parsedChanges.lengthCm ?? cell.locationLengthCm, widthCm: parsedChanges.widthCm ?? cell.locationWidthCm,
        heightCm: parsedChanges.heightCm ?? cell.locationHeightCm, maxCbm: parsedChanges.maxCbm ?? cell.locationMaxCbm,
        maxWeightKg: parsedChanges.maxWeightKg === null ? null : parsedChanges.maxWeightKg ?? cell.maxWeightKg,
        maxPalletCount: parsedChanges.maxPalletCount ?? cell.maxPalletCount,
        maxStackHeightCm: parsedChanges.maxStackHeightCm === null ? null : parsedChanges.maxStackHeightCm ?? cell.maxStackHeightCm };
      if (recalculateCbm && after.lengthCm && after.widthCm && after.heightCm) after.maxCbm = Math.round(after.lengthCm * after.widthCm * after.heightCm / 1_000_000 * 10_000) / 10_000;
      const row = cell.locationId ? rowById.get(cell.locationId) : undefined;
      const currentCbm = row && row.totalUnits > 0 && row.occupiedCbm > 0
        ? row.occupiedCbm : cell.activePalletCbm ?? 0;
      const occupiedCbm = currentCbm + (cell.stagedPalletCbm ?? 0);
      return { cell, after, row, occupiedCbm };
    });
    return { selected: selected.length, updated, skippedOverrides: replaceOverrides ? 0 : overridden.length,
      skippedOccupied: onlyEmpty ? occupied.length : 0, occupied, skipped: selected.length - targets.length };
  }, [layout, rows, selectedRackIds, levels, replaceOverrides, onlyEmpty, parsedChanges, recalculateCbm]);

  function toggle<T>(list: T[], value: T): T[] { return list.includes(value) ? list.filter((item) => item !== value) : [...list, value]; }
  function setField(name: string, value: string) { setFields((current) => ({ ...current, [name]: value })); setError(""); setConfirming(false); }
  const hasValidScope = selectedRackIds.length > 0 && (scope !== "levels" || levels.length > 0);
  const hasChanges = Object.keys(parsedChanges).length > 0;
  const overCapacity = preview.updated.filter(({ after, occupiedCbm }) => {
    const geometryCbm = after.lengthCm && after.widthCm && after.heightCm
      ? after.lengthCm * after.widthCm * after.heightCm / 1_000_000 : Infinity;
    return occupiedCbm > Math.min(after.maxCbm ?? Infinity, geometryCbm) + 0.0001;
  });

  function save() {
    setError(""); setResultMessage("");
    if (!hasValidScope || !hasChanges) { setError("Choose racks or levels and enter at least one value to change."); return; }
    startTransition(async () => {
      const result = await bulkConfigureWarehouseStoragePositions({ expectedVersion: layout.version, rackIds: selectedRackIds,
        levels, onlyEmpty, changes: parsedChanges, replaceOverrides, recalculateCbm });
      if (!result.ok) { setError(result.error); return; }
      setResultMessage(`${result.updatedCount ?? 0} Storage position${result.updatedCount === 1 ? "" : "s"} updated.${result.skippedOverrides ? ` ${result.skippedOverrides} position${result.skippedOverrides === 1 ? "" : "s"} with existing overrides were preserved.` : ""}`);
      setConfirming(false);
      setFields({});
      router.refresh();
    });
  }

  const inputClass = "mt-1 min-h-11 w-full rounded-lg border border-outline-variant bg-white px-3 text-sm text-on-surface";
  return <section className="mt-4 rounded-xl border border-brand-navy/20 bg-slate-50 p-4" aria-label="Bulk edit rack capacity">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h4 className="font-semibold text-on-surface">Bulk edit rack capacity</h4><p className="mt-1 text-sm text-text-grey">Edit configured Storage positions together. Blank fields stay unchanged; CBM changes only when entered or recalculated.</p></div>
      {onClose && <button type="button" onClick={onClose} className="min-h-11 rounded-lg border border-outline-variant bg-white px-3 text-sm font-semibold text-on-surface">Close</button>}
    </div>
    {externalRackIds && <p className="mt-2 text-sm font-semibold text-brand-navy">{externalRackIds.length} rack{externalRackIds.length === 1 ? "" : "s"} selected</p>}
    {!externalRackIds && <>
    <fieldset className="mt-3">
      <legend className="text-sm font-semibold text-on-surface">Positions to update</legend>
      <div className="mt-2 flex flex-wrap gap-4 text-sm">
        {([["all", "All racks"], ["racks", "Selected racks"], ["levels", "Selected rack levels"]] as const).map(([value, label]) => <label key={value} className="inline-flex min-h-10 items-center gap-2"><input type="radio" name="bulk-capacity-scope" checked={scope === value} onChange={() => setScope(value)} />{label}</label>)}
      </div>
    </fieldset>
    {scope !== "all" && <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {layout.racks.filter((rack) => rack.id).map((rack) => <fieldset key={rack.id} className="rounded-lg border border-outline-variant bg-white p-3">
        <label className="flex min-h-10 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={selectedRackIds.includes(rack.id!)} onChange={() => { setRackIds((current) => toggle(current, rack.id!)); setLevelKeys((current) => current.filter((key) => !key.startsWith(`${rack.id}:`))); }} />{rack.name ?? `Rack ${rack.rack}`}</label>
        {scope === "levels" && selectedRackIds.includes(rack.id!) && <div className="mt-2 grid grid-cols-4 gap-1">{Array.from({ length: rack.levels }, (_, i) => i + 1).map((level) => { const key = `${rack.id}:${level}`; return <label key={key} className="flex min-h-9 items-center gap-1 text-xs"><input type="checkbox" checked={levelKeys.includes(key)} onChange={() => setLevelKeys((current) => toggle(current, key))} />Level {level}</label>; })}</div>}
      </fieldset>)}
    </div>}
    </>}
    <label className="mt-3 flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={onlyEmpty} onChange={(event) => setOnlyEmpty(event.target.checked)} />Only update positions with no stock, active pallets, or staged placements</label>
    <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {([["lengthCm", "Length (cm)"], ["widthCm", "Width (cm)"], ["heightCm", "Height (cm)"], ["maxCbm", "Maximum CBM"], ["maxWeightKg", "Maximum weight (kg)"], ["maxPalletCount", "Maximum pallets"], ["maxStackHeightCm", "Maximum stack height (cm)"]] as const).map(([key, label]) => {
        const optionalLimit = key === "maxWeightKg" || key === "maxStackHeightCm";
        const inputId = `bulk-capacity-${key}`;
        return <div key={key} className="text-sm font-medium text-on-surface">
          <label htmlFor={inputId}>{label}</label>
          <input id={inputId} type="number" min={key === "maxPalletCount" ? "1" : "0.0001"} max={key === "maxPalletCount" ? "100" : undefined}
            step={key === "maxPalletCount" ? "1" : "any"} inputMode="decimal"
            disabled={isPending || (key === "maxCbm" && recalculateCbm)} value={fields[key] === "clear" ? "" : fields[key] ?? ""}
            onChange={(event) => setField(key, event.target.value)} placeholder={fields[key] === "clear" ? "Will be cleared" : "Keep current"} className={inputClass} />
          {optionalLimit && <button type="button" className="mt-1 min-h-9 text-xs font-semibold text-brand-navy underline"
            onClick={() => setField(key, fields[key] === "clear" ? "" : "clear")}>{fields[key] === "clear" ? "Keep existing limit" : "Clear optional limit"}</button>}
        </div>;
      })}
    </div>
    <label className="mt-3 flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={recalculateCbm} onChange={(event) => setRecalculateCbm(event.target.checked)} />Recalculate CBM from the three dimensions entered above</label>
    <label className="mt-2 flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={replaceOverrides} onChange={(event) => setReplaceOverrides(event.target.checked)} />Apply changed fields to positions with custom overrides</label>
    <p className="mt-1 text-xs text-text-grey">When override replacement is off, positions with custom cell or level values are left unchanged. No clearance setting exists in the current location model.</p>
    <div className="mt-4 rounded-lg border border-outline-variant bg-white p-3">
      <h5 className="text-sm font-semibold text-on-surface">Change preview</h5>
      <p className="mt-1 text-sm text-text-grey">{preview.updated.length} positions across {new Set(preview.updated.map(({ cell }) => cell.rack)).size} racks affected · {preview.skippedOverrides} custom overrides preserved · {preview.skippedOccupied} occupied positions excluded · {preview.selected} positions in scope</p>
      {preview.updated.length > 0 && <div className="mt-2 max-h-56 overflow-auto text-xs"><table className="w-full text-left"><thead className="sticky top-0 bg-white text-text-grey"><tr><th className="p-1">Position</th><th className="p-1">Current</th><th className="p-1">After</th></tr></thead><tbody>{preview.updated.map(({ cell, after, occupiedCbm }) => <tr key={cell.id} className="border-t border-slate-100"><td className="p-1 font-mono">{cell.label}<span className="block font-sans text-text-grey">{Number(cell.activePalletCount ?? 0)} committed · {Number(cell.stagedPalletCount ?? 0)} staged · {occupiedCbm.toFixed(2)} CBM occupied</span></td><td className="p-1">{cell.locationMaxCbm ?? "—"} CBM · {cell.locationLengthCm ?? "—"}×{cell.locationWidthCm ?? "—"}×{cell.locationHeightCm ?? "—"} cm · {cell.maxWeightKg ?? "—"} kg · {cell.maxPalletCount ?? "—"} pallets · {cell.maxStackHeightCm ?? "—"} cm stack</td><td className="p-1">{after.maxCbm ?? "—"} CBM · {after.lengthCm ?? "—"}×{after.widthCm ?? "—"}×{after.heightCm ?? "—"} cm · {after.maxWeightKg ?? "—"} kg · {after.maxPalletCount ?? "—"} pallets · {after.maxStackHeightCm ?? "—"} cm stack</td></tr>)}</tbody></table></div>}
      {onlyEmpty && preview.occupied.length > 0 && <p className="mt-2 text-xs text-amber-900">Excluded occupied positions: {preview.occupied.map((cell) => `${cell.label} (${cell.activePalletCount ?? 0} committed, ${cell.stagedPalletCount ?? 0} staged)`).join(" · ")}. The database rechecks all occupancy before save.</p>}
    </div>
    {error && <p role="alert" className="mt-3 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">{error}</p>}
    {overCapacity.length > 0 && <p role="alert" className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">{overCapacity.slice(0, 3).map(({ cell, occupiedCbm }) => `${cell.label} contains ${occupiedCbm.toFixed(4)} CBM`).join(" · ")}{overCapacity.length > 3 ? ` · ${overCapacity.length - 3} more` : ""}. Increase the proposed dimensions to fit this stock, or select only empty positions.</p>}
    {resultMessage && <p role="status" className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{resultMessage}</p>}
    {confirming && <p role="status" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">Apply the entered changes to {preview.updated.length} positions across {new Set(preview.updated.map(({ cell }) => cell.rack)).size} racks?</p>}
    <div className="mt-4 flex justify-end gap-2">{confirming && <button type="button" onClick={() => setConfirming(false)} className="min-h-11 rounded-lg border border-outline-variant px-4 text-sm font-semibold text-on-surface">Cancel</button>}<button type="button" disabled={isPending || !hasValidScope || !hasChanges || preview.updated.length === 0 || overCapacity.length > 0} onClick={confirming ? save : () => setConfirming(true)} className="min-h-11 rounded-lg bg-brand-navy px-4 text-sm font-semibold text-white disabled:opacity-50">{isPending ? "Saving…" : confirming ? "Confirm capacity changes" : "Review capacity changes"}</button></div>
  </section>;
}

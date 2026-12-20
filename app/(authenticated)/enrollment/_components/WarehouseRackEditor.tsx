"use client";


import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { archiveEmptyWarehouseRack, configureStoragePositionPhysicalLimits, configureWarehouseLocationCapacity, createWarehouseRackLocation, linkExistingLocationToMap, mergeWarehouseLevels, restoreWarehouseLocationLayoutDefaults, saveWarehouseRack, saveWarehouseRackLayout, setUnassignedWarehouseCellDisabled, splitWarehouseLocation, type RackInput } from "@/lib/actions/warehouse-layout";
import type { SavedMapCell, SavedWarehouseLayout } from "@/lib/db/queries/warehouse-layout";
import type { LocationMapRow } from "@/lib/db/queries/locations";
import type { RackLayout } from "@/lib/location-map/layout";
import { reflowWarehouseRacks, savedRackPositions, type RackMapPositions } from "@/lib/location-map/rack-reflow";
import { WarehouseRackCapacityBulkEditor } from "./WarehouseRackCapacityBulkEditor";

export function draftForRack(rack: RackLayout | undefined, layout: SavedWarehouseLayout): RackInput {
  return {
    expectedVersion: layout.version,
    id: rack?.id ?? null,
    code: rack?.rack ?? "",
    name: rack?.name ?? "",
    levels: rack?.levels ?? 4,
    positions: rack?.positions ?? 6,
    x: rack?.x ?? Math.max(24, ...layout.racks.map((item) => item.x + item.width + 48)),
    y: rack?.y ?? 150,
    width: rack?.width ?? 180,
    height: rack?.height ?? 270,
    rotationDegrees: (rack?.rotationDegrees ?? 0) as RackInput["rotationDegrees"],
    verticalPositions: rack?.verticalPositions ?? true,
    defaultLengthCm: rack?.defaultLengthCm ?? null,
    defaultWidthCm: rack?.defaultWidthCm ?? null,
    defaultHeightCm: rack?.defaultHeightCm ?? null,
    defaultMaxCbm: rack?.defaultMaxCbm ?? null,
  };
}

export function WarehouseRackEditor({ layout, rows, selectedCells, selectedLocation }: { layout: SavedWarehouseLayout; rows: LocationMapRow[]; selectedCells: SavedMapCell[]; selectedLocation?: LocationMapRow }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [draft, setDraft] = useState<RackInput | null>(null);
  const [undoStack, setUndoStack] = useState<RackInput[]>([]);
  const [redoStack, setRedoStack] = useState<RackInput[]>([]);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [showBulkCapacity, setShowBulkCapacity] = useState(false);
  const [isRearranging, setIsRearranging] = useState(false);
  const [rackPositions, setRackPositions] = useState<RackMapPositions>(() => savedRackPositions(layout.racks));
  const [positionUndoStack, setPositionUndoStack] = useState<RackMapPositions[]>([]);
  const [positionRedoStack, setPositionRedoStack] = useState<RackMapPositions[]>([]);
  const [reflowError, setReflowError] = useState("");
  const [reflowMessage, setReflowMessage] = useState("");
  const [message, setMessage] = useState("");
  const dragOrigin = useRef<{ rackId: string; pointerX: number; pointerY: number; startPositions: RackMapPositions; moved: boolean; blocked: boolean } | null>(null);
  const [emptyCellId, setEmptyCellId] = useState("");
  const emptyCells = layout.cells.filter((cell) => cell.id && !cell.locationId);
  const emptyCell = emptyCells.find((cell) => cell.id === emptyCellId);

  if (!layout.editingReady) return (
    <section id="warehouse-layout-controls" className="rounded-2xl border border-outline-variant bg-surface-white p-4 shadow-elevation-1 sm:p-5" aria-label="Warehouse layout controls">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-heading text-lg font-semibold text-on-surface">Warehouse layout</h3>
          <p className="text-sm text-text-grey">
            {layout.version === 0
              ? `The saved-layout database migration has not been applied, so layout editing is unavailable. Missing: ${layout.editingIssues.join(", ")}.`
              : `The saved-layout database update is incomplete, so layout editing is unavailable. Missing: ${layout.editingIssues.join(", ")}.`}
          </p>
        </div>
        <button type="button" disabled aria-disabled="true" className="min-h-11 cursor-not-allowed rounded-lg bg-slate-200 px-4 font-semibold text-slate-600">Edit layout</button>
      </div>
    </section>
  );

  if (!isEditing) return (
    <section id="warehouse-layout-controls" className="rounded-2xl border border-outline-variant bg-surface-white p-4 shadow-elevation-1 sm:p-5" aria-label="Warehouse layout controls">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-heading text-lg font-semibold text-on-surface">Warehouse layout</h3>
          <p className="text-sm text-text-grey">Layout version {layout.version}. Rack editing is available to location managers.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => { setRackPositions(savedRackPositions(layout.racks)); setIsEditing(true); setShowBulkCapacity(true); setMessage(""); }} className="min-h-11 rounded-lg border border-brand-navy px-4 font-semibold text-brand-navy">Bulk Edit Rack Capacity</button>
          <button type="button" onClick={() => { setRackPositions(savedRackPositions(layout.racks)); setIsEditing(true); setMessage(""); }} className="min-h-11 rounded-lg bg-brand-navy px-4 font-semibold text-white">Edit rack details</button>
        </div>
      </div>
      {message && <p role="status" className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{message}</p>}
    </section>
  );

  const update = <K extends keyof RackInput>(key: K, value: RackInput[K]) => {
    if (!draft || draft[key] === value) return;
    if (key !== "expectedVersion") {
      setUndoStack((stack) => [...stack.slice(-49), draft]);
      setRedoStack([]);
    }
    setDraft({ ...draft, [key]: value });
    setError("");
  };

  const selectDraft = (next: RackInput) => {
    setDraft(next);
    setUndoStack([]);
    setRedoStack([]);
    setError("");
    setConflict(false);
  };

  const undo = () => {
    if (!draft || undoStack.length === 0) return;
    setRedoStack((stack) => [...stack, draft]);
    setDraft(undoStack[undoStack.length - 1]);
    setUndoStack((stack) => stack.slice(0, -1));
    setError("");
  };

  const redo = () => {
    if (!draft || redoStack.length === 0) return;
    setUndoStack((stack) => [...stack, draft]);
    setDraft(redoStack[redoStack.length - 1]);
    setRedoStack((stack) => stack.slice(0, -1));
    setError("");
  };

  const reflowViewWidth = Math.max(1800, ...layout.racks.map((rack) => (rackPositions[rack.id ?? ""]?.x ?? rack.x) + rack.width + 120), ...(layout.areas ?? []).map((area) => area.x + area.width + 120));
  const reflowViewHeight = Math.max(1100, ...layout.racks.map((rack) => (rackPositions[rack.id ?? ""]?.y ?? rack.y) + rack.height + 120), ...(layout.areas ?? []).map((area) => area.y + area.height + 120));

  const pointerPosition = (svg: SVGSVGElement, clientX: number, clientY: number) => {
    const transform = svg.getScreenCTM()?.inverse();
    if (!transform) return null;
    const point = svg.createSVGPoint();
    point.x = clientX;
    point.y = clientY;
    const mapped = point.matrixTransform(transform);
    return { x: mapped.x, y: mapped.y };
  };

  const beginRearranging = () => {
    if (draft) {
      setError("Save or cancel the selected rack form before rearranging the layout.");
      return;
    }
    setRackPositions(savedRackPositions(layout.racks));
    setPositionUndoStack([]);
    setPositionRedoStack([]);
    setReflowError("");
    setReflowMessage("");
    setIsRearranging(true);
  };

  const cancelRearranging = () => {
    setRackPositions(savedRackPositions(layout.racks));
    setPositionUndoStack([]);
    setPositionRedoStack([]);
    setReflowError("");
    setReflowMessage("");
    setIsRearranging(false);
  };

  const moveDraftRack = (rackId: string, source: RackMapPositions, x: number, y: number) => {
    const result = reflowWarehouseRacks(layout.racks, layout.areas ?? [], source, rackId, { x, y });
    if (!result) {
      setReflowError("There is not enough clear space there. Drag the rack to another position.");
      return null;
    }
    setReflowError("");
    return result;
  };

  const saveRearrangement = () => {
    setReflowError("");
    startTransition(async () => {
      const result = await saveWarehouseRackLayout({
        expectedVersion: layout.version,
        positions: layout.racks.filter((rack): rack is RackLayout & { id: string } => Boolean(rack.id)).map((rack) => ({
          id: rack.id,
          x: rackPositions[rack.id]?.x ?? rack.x,
          y: rackPositions[rack.id]?.y ?? rack.y,
        })),
      });
      if (!result.ok) {
        setReflowError(result.error);
        setConflict(Boolean(result.conflict));
        return;
      }
      setIsRearranging(false);
      setPositionUndoStack([]);
      setPositionRedoStack([]);
      setConflict(false);
      setMessage("Rack arrangement saved. Review the updated map.");
      router.refresh();
    });
  };

  const moveRackByKeyboard = (rack: RackLayout & { id: string }, deltaX: number, deltaY: number) => {
    const position = rackPositions[rack.id] ?? { x: rack.x, y: rack.y };
    const next = moveDraftRack(rack.id, rackPositions, position.x + deltaX, position.y + deltaY);
    if (!next) return;
    setPositionUndoStack((stack) => [...stack.slice(-49), rackPositions]);
    setPositionRedoStack([]);
    setRackPositions(next);
    const shifted = Object.keys(next).filter((id) => id !== rack.id && (next[id]?.x !== rackPositions[id]?.x || next[id]?.y !== rackPositions[id]?.y)).length;
    setReflowMessage(shifted ? `${rack.name ?? `Rack ${rack.rack}`} moved. ${shifted} nearby rack${shifted === 1 ? "" : "s"} shifted to make space.` : `${rack.name ?? `Rack ${rack.rack}`} moved.`);
  };

  const numberField = (label: string, key: "levels" | "positions" | "width" | "height", min: number, disabled = false) => (
    <label className="block text-sm font-medium text-on-surface" key={key}>
      {label}
      <input
        type="number"
        min={min}
        step={key === "levels" || key === "positions" ? 1 : 0.1}
        required
        disabled={disabled || isPending}
        value={draft?.[key] ?? ""}
        onChange={(event) => update(key, Number(event.target.value))}
        className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3 text-on-surface disabled:bg-slate-100"
      />
    </label>
  );

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft) return;
    setError("");
    startTransition(async () => {
      const result = await saveWarehouseRack(draft);
      if (!result.ok) {
        setError(result.error);
        setConflict(Boolean(result.conflict));
        return;
      }
      setDraft(null);
      setUndoStack([]);
      setRedoStack([]);
      setConflict(false);
      setMessage("Rack saved. Review the updated map.");
      router.refresh();
    });
  };

  const changeEmptyCell = () => {
    if (!emptyCell?.id) return;
    setError(""); setMessage("");
    startTransition(async () => {
      const result = await setUnassignedWarehouseCellDisabled({ expectedVersion: layout.version, cellId: emptyCell.id!, disabled: !emptyCell.isDisabled });
      if (!result.ok) { setError(result.error); return; }
      setEmptyCellId("");
      setMessage(emptyCell.isDisabled ? "Cell enabled. It is available for a location." : "Cell disabled. It remains empty on the map.");
      router.refresh();
    });
  };

  const archiveRack = (rackId: string, name: string) => {
    setError(""); setMessage("");
    startTransition(async () => {
      const result = await archiveEmptyWarehouseRack({ expectedVersion: layout.version, rackId });
      if (!result.ok) { setError(result.error); return; }
      setDraft(null);
      setMessage(`${name} archived. Its unassigned cells are no longer shown on the map.`);
      router.refresh();
    });
  };

  return (
    <section id="warehouse-layout-controls" className="rounded-2xl border border-outline-variant bg-surface-white p-4 shadow-elevation-1 sm:p-5" aria-label="Warehouse rack editor">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-heading text-lg font-semibold text-on-surface">Rack layout</h3>
          <p className="text-sm text-text-grey">Create a rack or edit its name and map footprint. New cells start unassigned.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setShowBulkCapacity((open) => !open)} disabled={isRearranging} className="min-h-11 rounded-lg border border-brand-navy px-4 font-semibold text-brand-navy disabled:opacity-50">Bulk Edit Rack Capacity</button>
          <button type="button" onClick={beginRearranging} disabled={isPending || isRearranging} className="min-h-11 rounded-lg border border-brand-navy px-4 font-semibold text-brand-navy disabled:opacity-50">Rearrange all racks</button>
          <button type="button" onClick={() => selectDraft(draftForRack(undefined, layout))} disabled={isRearranging} className="min-h-11 rounded-lg bg-brand-navy px-4 font-semibold text-white disabled:opacity-50">Add rack</button>
        </div>
      </div>
      {showBulkCapacity && <WarehouseRackCapacityBulkEditor layout={layout} rows={rows} onClose={() => setShowBulkCapacity(false)} />}
      <div className="mt-3 flex flex-wrap gap-2" aria-label="Edit a rack">
        {layout.racks.map((rack) => (
          <div key={rack.id ?? rack.rack} className="inline-flex items-center gap-1">
            <button type="button" disabled={isRearranging} onClick={() => selectDraft(draftForRack(rack, layout))} className="min-h-11 rounded-lg border border-outline-variant px-3 text-sm text-on-surface hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-brand-navy disabled:opacity-50">
              {rack.name ?? `Rack ${rack.rack}`}
            </button>
            {rack.id && !layout.cells.some((cell) => cell.rack === rack.rack && cell.locationId) &&
              <button type="button" disabled={isPending || isRearranging} onClick={() => archiveRack(rack.id!, rack.name ?? `Rack ${rack.rack}`)} className="min-h-11 rounded-lg border border-outline-variant px-2 text-xs text-on-surface disabled:opacity-50" aria-label={`Archive empty rack ${rack.rack}`}>Archive</button>}
          </div>
        ))}
      </div>
      {isRearranging && (
        <section className="mt-4 rounded-xl border border-outline-variant bg-slate-50 p-4" aria-label="Rearrange all warehouse racks">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h4 className="font-semibold text-on-surface">Rearrange all racks</h4>
              <p className="mt-1 max-w-3xl text-sm text-text-grey">Drag any rack. Nearby racks shift into clear space. Focus a rack and use the arrow keys to move it; hold Shift for a larger step. Save applies the full arrangement together.</p>
            </div>
          </div>
          <div className="mt-3 overflow-x-auto rounded-lg">
          <svg
            viewBox={`0 0 ${reflowViewWidth} ${reflowViewHeight}`}
            role="group"
            aria-label="Warehouse map. Drag any rack to rearrange the layout."
            className="block h-auto min-h-72 w-full min-w-[800px] rounded-lg border border-outline-variant bg-white touch-none"
            style={{ aspectRatio: `${reflowViewWidth} / ${reflowViewHeight}` }}
            onPointerMove={(event) => {
              const origin = dragOrigin.current;
              if (!origin) return;
              const point = pointerPosition(event.currentTarget, event.clientX, event.clientY);
              if (!point) return;
              const start = origin.startPositions[origin.rackId];
              if (!start) return;
              const next = reflowWarehouseRacks(layout.racks, layout.areas ?? [], origin.startPositions, origin.rackId, { x: start.x + point.x - origin.pointerX, y: start.y + point.y - origin.pointerY });
              if (!next) { origin.blocked = true; return; }
              origin.blocked = false;
              origin.moved = Object.entries(next).some(([id, position]) => position.x !== origin.startPositions[id]?.x || position.y !== origin.startPositions[id]?.y);
              setRackPositions(next);
            }}
            onPointerUp={(event) => {
              const origin = dragOrigin.current;
              if (!origin) return;
              event.currentTarget.releasePointerCapture(event.pointerId);
              if (origin.blocked) setReflowError("There is not enough clear space there. Drag the rack to another position.");
              else setReflowError("");
              if (origin.moved) {
                setPositionUndoStack((stack) => [...stack.slice(-49), origin.startPositions]);
                setPositionRedoStack([]);
                const shifted = Object.keys(rackPositions).filter((id) => id !== origin.rackId && (rackPositions[id]?.x !== origin.startPositions[id]?.x || rackPositions[id]?.y !== origin.startPositions[id]?.y)).length;
                setReflowMessage(shifted ? `Rack moved. ${shifted} nearby rack${shifted === 1 ? "" : "s"} shifted to make space.` : "Rack moved.");
              }
              dragOrigin.current = null;
            }}
            onPointerCancel={() => {
              const origin = dragOrigin.current;
              if (origin?.moved) setRackPositions(origin.startPositions);
              dragOrigin.current = null;
            }}
          >
            {(layout.areas ?? []).map((area) => <rect key={area.id} x={area.x} y={area.y} width={area.width} height={area.height} rx="10" fill="#F1F5F9" stroke="#94A3B8" strokeDasharray="8 6"><title>{area.name}</title></rect>)}
            {layout.racks.map((rack) => {
              if (!rack.id) return null;
              const position = rackPositions[rack.id] ?? { x: rack.x, y: rack.y };
              const isMoving = dragOrigin.current?.rackId === rack.id;
              const moveByKey = (event: React.KeyboardEvent<SVGGElement>) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  setReflowMessage(`${rack.name ?? `Rack ${rack.rack}`} selected. Use arrow keys to move it.`);
                  return;
                }
                const amount = event.shiftKey ? 64 : 16;
                const delta: [number, number] | null = event.key === "ArrowLeft" ? [-amount, 0] : event.key === "ArrowRight" ? [amount, 0] : event.key === "ArrowUp" ? [0, -amount] : event.key === "ArrowDown" ? [0, amount] : null;
                if (!delta) return;
                event.preventDefault();
                moveRackByKeyboard(rack as RackLayout & { id: string }, delta[0], delta[1]);
              };
              return (
                <g
                  key={rack.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`${rack.name ?? `Rack ${rack.rack}`}. Use arrow keys to move; hold Shift for a larger move.`}
                  aria-roledescription="movable rack"
                  onKeyDown={moveByKey}
                  onPointerDown={(event) => {
                    if (isPending) return;
                    event.preventDefault();
                    const svg = event.currentTarget.ownerSVGElement;
                    if (!svg) return;
                    svg.setPointerCapture(event.pointerId);
                    const point = pointerPosition(svg, event.clientX, event.clientY);
                    if (!point) return;
                    dragOrigin.current = { rackId: rack.id!, pointerX: point.x, pointerY: point.y, startPositions: Object.fromEntries(Object.entries(rackPositions).map(([id, current]) => [id, { ...current }])), moved: false, blocked: false };
                  }}
                  className="cursor-grab outline-none focus-visible:[&>rect]:stroke-brand-navy focus-visible:[&>rect]:stroke-[6px]"
                >
              <rect transform={rack.rotationDegrees ? `rotate(${rack.rotationDegrees} ${position.x + rack.width / 2} ${position.y + rack.height / 2})` : undefined} x={position.x} y={position.y} width={rack.width} height={rack.height} rx="8" fill={isMoving ? "#DBEAFE" : "#E2E8F0"} stroke={isMoving ? "#1D4ED8" : "#64748B"} strokeWidth={isMoving ? 5 : 2} />
                  <text x={position.x + rack.width / 2} y={position.y + rack.height / 2} textAnchor="middle" dominantBaseline="middle" className="pointer-events-none fill-slate-700 text-[28px] font-semibold">{rack.rack}</text>
                </g>
              );
            })}
          </svg>
          </div>
          <p role="status" aria-live="polite" className="mt-2 min-h-5 text-sm text-text-grey">{reflowError || reflowMessage || "No rack positions have been changed yet."}</p>
          {conflict && <div className="mt-2 flex flex-wrap gap-3 text-sm font-semibold text-brand-navy"><span>The saved layout changed while you were rearranging it.</span><button type="button" onClick={() => { router.refresh(); setConflict(false); }} className="underline">Load the latest layout and retry</button></div>}
          <div className="mt-3 flex flex-nowrap items-center justify-between gap-2">
            <div className="flex gap-1.5">
              <button type="button" disabled={isPending || positionUndoStack.length === 0} onClick={() => { const previous = positionUndoStack.at(-1); if (!previous) return; setPositionRedoStack((stack) => [...stack, rackPositions]); setRackPositions(previous); setPositionUndoStack((stack) => stack.slice(0, -1)); setReflowError(""); }} className="min-h-10 rounded-lg border border-outline-variant bg-white px-2 text-xs font-semibold text-on-surface disabled:opacity-50 sm:px-3 sm:text-sm">Undo</button>
              <button type="button" disabled={isPending || positionRedoStack.length === 0} onClick={() => { const next = positionRedoStack.at(-1); if (!next) return; setPositionUndoStack((stack) => [...stack, rackPositions]); setRackPositions(next); setPositionRedoStack((stack) => stack.slice(0, -1)); setReflowError(""); }} className="min-h-10 rounded-lg border border-outline-variant bg-white px-2 text-xs font-semibold text-on-surface disabled:opacity-50 sm:px-3 sm:text-sm">Redo</button>
            </div>
            <div className="flex gap-1.5">
              <button type="button" disabled={isPending} onClick={cancelRearranging} className="min-h-10 rounded-lg border border-outline-variant bg-white px-2 text-xs font-semibold text-on-surface disabled:opacity-50 sm:px-3 sm:text-sm">Cancel</button>
              <button type="button" disabled={isPending || !layout.racks.some((rack) => rack.id && (rackPositions[rack.id]?.x !== rack.x || rackPositions[rack.id]?.y !== rack.y))} onClick={saveRearrangement} className="min-h-10 rounded-lg bg-brand-navy px-2 text-xs font-semibold text-white disabled:opacity-50 sm:px-3 sm:text-sm">{isPending ? "Saving…" : "Save"}</button>
            </div>
          </div>
        </section>
      )}
      <div className="mt-4 flex flex-wrap items-end gap-2 rounded-lg border border-outline-variant bg-slate-50 p-3">
        <label className="text-sm font-medium text-on-surface">Unused rack cell
          <SearchableSelect value={emptyCellId} onChange={(event) => setEmptyCellId(event.target.value)} disabled={isPending} className="mt-1 h-11 w-full min-w-56 rounded-lg border border-outline-variant bg-white px-3">
            <option value="">Choose an empty cell</option>
            {emptyCells.map((cell) => <option key={cell.id} value={cell.id!}>{cell.rack} · Level {cell.level} · Position {cell.position}{cell.isDisabled ? " · disabled" : ""}</option>)}
          </SearchableSelect>
        </label>
        <button type="button" disabled={isPending || !emptyCell} onClick={changeEmptyCell} className="min-h-11 rounded-lg border border-outline-variant bg-white px-4 font-semibold text-on-surface disabled:opacity-50">{emptyCell?.isDisabled ? "Enable cell" : "Disable cell"}</button>
      </div>
      {error && !draft && <p role="alert" className="mt-3 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">{error}</p>}
      {message && <p role="status" className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{message}</p>}
      {draft && (
        <form onSubmit={submit} className="mt-4 rounded-xl border border-outline-variant bg-slate-50 p-4">
          <h4 className="font-semibold text-on-surface">{draft.id ? `Edit rack ${draft.code}` : "New rack"}</h4>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block text-sm font-medium text-on-surface">Code
              <input required maxLength={12} pattern="[A-Za-z0-9]+" disabled={Boolean(draft.id) || isPending} value={draft.code} onChange={(event) => update("code", event.target.value.toUpperCase())} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3 text-on-surface disabled:bg-slate-100" />
            </label>
            <label className="block text-sm font-medium text-on-surface">Name
              <input required maxLength={100} disabled={isPending} value={draft.name} onChange={(event) => update("name", event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3 text-on-surface" />
            </label>
            {numberField("Levels", "levels", 1)}
            {numberField("Positions", "positions", 1)}
            {numberField("Map length", "width", 0.1)}
            {numberField("Map height", "height", 0.1)}
            <label className="block text-sm font-medium text-on-surface">Map rotation
              <SearchableSelect disabled={isPending} value={draft.rotationDegrees} onChange={(event) => update("rotationDegrees", Number(event.target.value) as RackInput["rotationDegrees"])} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3 text-on-surface">
                <option value={0}>0°</option><option value={90}>90°</option><option value={180}>180°</option><option value={270}>270°</option>
              </SearchableSelect>
            </label>
          </div>
          <div className="mt-4 grid gap-4 rounded-lg border border-outline-variant bg-white p-3 sm:grid-cols-[minmax(0,1fr)_16rem] sm:items-center">
            <RackFootprintPreview length={draft.width} height={draft.height} levels={draft.levels} positions={draft.positions} />
            <p className="text-sm text-text-grey">The preview shows rack levels and pallet positions. Map length and height change only the drawing footprint.</p>
          </div>
          <details className="mt-3 rounded-lg border border-outline-variant bg-white p-3">
            <summary className="cursor-pointer font-medium text-on-surface">New location defaults</summary>
            <p className="mt-1 text-sm text-text-grey">These defaults apply to new locations in this rack. Existing location capacities stay unchanged.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {([['Length (cm)', 'defaultLengthCm'], ['Width (cm)', 'defaultWidthCm'], ['Height (cm)', 'defaultHeightCm']] as const).map(([label, key]) => (
                <label key={key} className="text-sm font-medium text-on-surface">{label}
                  <input type="number" min="0.01" step="0.01" disabled={isPending} value={draft[key] ?? ""} onChange={(event) => update(key, event.target.value === "" ? null : Number(event.target.value))} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3" />
                </label>
              ))}
              <label className="text-sm font-medium text-on-surface">Default capacity (CBM)
                <input type="number" min="0.0001" step="0.0001" disabled={isPending} value={draft.defaultMaxCbm ?? ""} onChange={(event) => update("defaultMaxCbm", event.target.value === "" ? null : Number(event.target.value))} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3" />
              </label>
            </div>
            {draft.defaultLengthCm && draft.defaultWidthCm && draft.defaultHeightCm && <p className="mt-2 text-sm text-text-grey">Calculated capacity: {(draft.defaultLengthCm * draft.defaultWidthCm * draft.defaultHeightCm / 1000000).toFixed(4)} m³{draft.defaultMaxCbm ? ` · using the entered ${draft.defaultMaxCbm.toFixed(4)} m³ maximum` : ""}</p>}
          </details>
          {error && <p role="alert" className="mt-3 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">{error}</p>}
          {conflict && (
            <div className="mt-2 flex flex-wrap gap-3 text-sm font-semibold text-brand-navy">
              <button type="button" onClick={() => router.refresh()} className="underline">Load the latest layout while keeping this draft</button>
              {layout.version !== draft.expectedVersion && <button type="button" onClick={() => { update("expectedVersion", layout.version); setConflict(false); }} className="underline">Apply this draft to version {layout.version}</button>}
            </div>
          )}
          <div className="mt-4 flex flex-nowrap items-center justify-between gap-2">
            <div className="flex gap-1.5" aria-label="Rack draft history">
              <button type="button" disabled={isPending || undoStack.length === 0} onClick={undo} className="min-h-10 rounded-lg border border-outline-variant bg-white px-2 text-xs font-semibold text-on-surface disabled:opacity-50 sm:px-3 sm:text-sm">Undo</button>
              <button type="button" disabled={isPending || redoStack.length === 0} onClick={redo} className="min-h-10 rounded-lg border border-outline-variant bg-white px-2 text-xs font-semibold text-on-surface disabled:opacity-50 sm:px-3 sm:text-sm">Redo</button>
            </div>
            <div className="flex gap-1.5">
              <button type="button" onClick={() => { setDraft(null); setError(""); setConflict(false); }} className="min-h-10 rounded-lg border border-outline-variant px-2 text-xs font-semibold text-on-surface sm:px-3 sm:text-sm">Cancel</button>
              <button type="submit" disabled={isPending} className="min-h-10 rounded-lg bg-brand-navy px-2 text-xs font-semibold text-white disabled:opacity-50 sm:px-3 sm:text-sm">{isPending ? "Saving…" : "Save"}</button>
            </div>
          </div>
        </form>
      )}
      <WarehouseMapLinker layout={layout} rows={rows} />
      <WarehouseMergeEditor layout={layout} rows={rows} selectedCells={selectedCells} />
      {selectedLocation && <WarehouseCapacityEditor key={selectedLocation.id} layout={layout} location={selectedLocation} />}
    </section>
  );
}

function RackFootprintPreview({ length, height, levels, positions }: { length: number; height: number; levels: number; positions: number }) {
  const columns = Math.min(8, positions);
  const rows = Math.min(6, levels);
  const left = 64;
  const top = 38;
  const width = 142;
  const rackHeight = 68;
  return (
    <div className="flex items-center gap-3">
      <svg viewBox="0 0 230 132" role="img" aria-label={`Rack footprint preview. Map length ${length}, map height ${height}, ${levels} levels and ${positions} positions.`} className="h-28 w-52 shrink-0 text-brand-navy">
        <defs>
          <marker id="rack-dimension-arrow" markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto-start-reverse"><path d="M 0 0 L 6 3 L 0 6 z" fill="currentColor" /></marker>
        </defs>
        <line x1={left} y1="24" x2={left + width} y2="24" stroke="currentColor" strokeWidth="1.5" markerStart="url(#rack-dimension-arrow)" markerEnd="url(#rack-dimension-arrow)" />
        <text x={left + width / 2} y="15" textAnchor="middle" className="fill-current text-[10px] font-medium">Map length</text>
        <line x1="43" y1={top} x2="43" y2={top + rackHeight} stroke="currentColor" strokeWidth="1.5" markerStart="url(#rack-dimension-arrow)" markerEnd="url(#rack-dimension-arrow)" />
        <text x="17" y={top + rackHeight / 2} textAnchor="middle" transform={`rotate(-90 17 ${top + rackHeight / 2})`} className="fill-current text-[10px] font-medium">Map height</text>
        <rect x={left} y={top} width={width} height={rackHeight} rx="4" fill="#F8FAFC" stroke="currentColor" strokeWidth="2" />
        {Array.from({ length: rows - 1 }, (_, index) => <line key={`level-${index}`} x1={left} y1={top + rackHeight * (index + 1) / rows} x2={left + width} y2={top + rackHeight * (index + 1) / rows} stroke="#94A3B8" strokeWidth="1" />)}
        {Array.from({ length: columns - 1 }, (_, index) => <line key={`position-${index}`} x1={left + width * (index + 1) / columns} y1={top} x2={left + width * (index + 1) / columns} y2={top + rackHeight} stroke="#94A3B8" strokeWidth="1" />)}
        <text x={left + width / 2} y="124" textAnchor="middle" className="fill-slate-600 text-[10px]">{levels} levels · {positions} positions</text>
      </svg>
    </div>
  );
}

export function WarehouseCapacityEditor({ layout, location }: { layout: SavedWarehouseLayout; location: LocationMapRow }) {
  const router = useRouter();
  const settings = layout.capacitySettings.find((item) => item.locationId === location.id);
  const limits = layout.physicalLimits?.find((item) => item.locationId === location.id);
  const [length, setLength] = useState(settings?.lengthCm?.toString() ?? "");
  const [width, setWidth] = useState(settings?.widthCm?.toString() ?? "");
  const [height, setHeight] = useState(settings?.heightCm?.toString() ?? "");
  const [manual, setManual] = useState(settings?.manualMaxCbm?.toString() ?? "");
  const [maxWeight, setMaxWeight] = useState(limits?.maxWeightKg?.toString() ?? "");
  const [maxPallets, setMaxPallets] = useState(limits?.maxPalletCount?.toString() ?? "1");
  const [stackHeight, setStackHeight] = useState(limits?.maxStackHeightCm?.toString() ?? "");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [isPending, startTransition] = useTransition();
  const mapped = layout.cells.some((cell) => cell.locationId === location.id);
  const allDimensions = Boolean(length && width && height);
  const calculated = allDimensions ? Number(length) * Number(width) * Number(height) / 1000000 : null;
  const preview = manual ? Number(manual) : calculated;

  const save = (restoreDefaults: boolean) => {
    setError(""); setMessage("");
    startTransition(async () => {
      const result = await configureWarehouseLocationCapacity({
        expectedVersion: layout.version,
        locationId: location.id,
        lengthCm: restoreDefaults || !length ? null : Number(length),
        widthCm: restoreDefaults || !width ? null : Number(width),
        heightCm: restoreDefaults || !height ? null : Number(height),
        manualMaxCbm: restoreDefaults || !manual ? null : Number(manual),
        restoreDefaults,
      });
      if (!result.ok) { setError(result.error); return; }
      if (restoreDefaults) { setLength(""); setWidth(""); setHeight(""); setManual(""); }
      setMessage(restoreDefaults ? `Capacity restored for ${location.label ?? location.zone}. Review its current limit on the map.` : `Capacity saved for ${location.label ?? location.zone}. Review its availability on the map.`);
      router.refresh();
    });
  };

  const restoreLayoutDefaults = () => {
    setError(""); setMessage("");
    startTransition(async () => {
      const result = await restoreWarehouseLocationLayoutDefaults({ expectedVersion: layout.version, locationId: location.id });
      if (!result.ok) { setError(result.error); return; }
      setMessage(`Current rack and level defaults applied to ${location.label ?? location.zone}.`);
      router.refresh();
    });
  };

  const savePhysicalLimits = () => {
    setError(""); setMessage("");
    startTransition(async () => {
      const result = await configureStoragePositionPhysicalLimits({
        expectedVersion: layout.version,
        locationId: location.id,
        maxWeightKg: Number(maxWeight),
        maxPalletCount: Number(maxPallets),
        maxStackHeightCm: Number(maxPallets) > 1 ? Number(stackHeight) : null,
      });
      if (!result.ok) { setError(result.error); return; }
      setMessage(`Physical limits saved for ${location.label ?? location.zone}. Receiving will use them when checking pallet fit.`);
      router.refresh();
    });
  };

  return (
    <section className="mt-5 rounded-xl border border-outline-variant bg-slate-50 p-4" aria-label="Configure location capacity">
      <h4 className="font-semibold text-on-surface">Capacity for {location.label ?? location.zone}</h4>
      <p className="mt-1 text-sm text-text-grey">Current limit: {Number(location.maxCbmCapacity ?? 0).toFixed(4)} m³ · occupied: {location.occupiedCbm.toFixed(4)} m³. Dimensions are centimeters; calculated CBM converts them to meters before multiplication.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {([['Length (cm)', length, setLength], ['Width (cm)', width, setWidth], ['Height (cm)', height, setHeight]] as const).map(([label, value, setter]) => (
          <label key={label} className="text-sm font-medium text-on-surface">{label}
            <input type="number" min="0.01" step="0.01" value={value} onChange={(event) => setter(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3 text-on-surface" />
          </label>
        ))}
        <label className="text-sm font-medium text-on-surface">Manual maximum CBM · optional
          <input type="number" min="0.0001" step="0.0001" value={manual} onChange={(event) => setManual(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3 text-on-surface" />
        </label>
      </div>
      <p className="mt-3 text-sm text-text-grey">{calculated === null ? "Enter all three dimensions to calculate CBM, or enter a manual limit." : `Calculated from dimensions: ${calculated.toFixed(4)} m³.`} {manual && "The manual limit takes precedence."}</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <label className="text-sm font-medium text-on-surface">Maximum total weight (kg)
          <input type="number" min="0.001" step="0.001" value={maxWeight} onChange={(event) => setMaxWeight(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3" />
        </label>
        <label className="text-sm font-medium text-on-surface">Maximum pallets
          <input type="number" min="1" max="100" step="1" value={maxPallets} onChange={(event) => setMaxPallets(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3" />
        </label>
        {Number(maxPallets) > 1 && <label className="text-sm font-medium text-on-surface">Maximum stack height (cm)
          <input type="number" min="0.01" step="0.01" value={stackHeight} onChange={(event) => setStackHeight(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3" />
        </label>}
      </div>
      {preview !== null && Number.isFinite(preview) && preview < location.occupiedCbm && <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">This limit is below current stock by {(location.occupiedCbm - preview).toFixed(4)} m³. Existing stock stays; new inbound assignments must fit the remaining capacity.</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={isPending || (manual === "" && !allDimensions)} onClick={() => save(false)} className="min-h-11 rounded-lg bg-brand-navy px-4 font-semibold text-white disabled:opacity-50">{isPending ? "Saving…" : "Save capacity"}</button>
        <button type="button" disabled={isPending || !maxWeight || (Number(maxPallets) > 1 && !stackHeight)} onClick={savePhysicalLimits} className="min-h-11 rounded-lg border border-outline-variant bg-white px-4 font-semibold text-on-surface disabled:opacity-50">Save physical limits</button>
        {settings && <button type="button" disabled={isPending} onClick={() => save(true)} className="min-h-11 rounded-lg border border-outline-variant bg-white px-4 font-semibold text-on-surface disabled:opacity-50">Restore previous values</button>}
        {mapped && <button type="button" disabled={isPending} onClick={restoreLayoutDefaults} className="min-h-11 rounded-lg border border-outline-variant bg-white px-4 font-semibold text-on-surface disabled:opacity-50">Use current rack and level defaults</button>}
      </div>
      {error && <p role="alert" className="mt-3 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">{error} <button type="button" onClick={() => router.refresh()} className="underline">Refresh layout</button></p>}
      {message && <p role="status" className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{message}</p>}
    </section>
  );
}

function WarehouseMapLinker({ layout, rows }: { layout: SavedWarehouseLayout; rows: LocationMapRow[] }) {
  const router = useRouter();
  const [cellId, setCellId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [newCellId, setNewCellId] = useState("");
  const [newMaxCbm, setNewMaxCbm] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [isPending, startTransition] = useTransition();
  const unassignedCells = layout.cells.filter((cell) => cell.id && !cell.locationId && !cell.isDisabled);
  const unmappedLocations = rows.filter((row) => !row.isMapped && row.isActive && row.locationType === "storage");
  const selectedLocation = unmappedLocations.find((row) => row.id === locationId);
  const selectedCell = unassignedCells.find((cell) => cell.id === cellId);
  const newCell = unassignedCells.find((cell) => cell.id === newCellId);
  const newRack = layout.racks.find((rack) => rack.rack === newCell?.rack);
  const newLevelDefaults = layout.levelDefaults.find((entry) => entry.rackId === newRack?.id && entry.level === Number(newCell?.level));
  const inheritedDimensions = {
    length: newCell?.lengthCm ?? newLevelDefaults?.lengthCm ?? newRack?.defaultLengthCm ?? null,
    width: newCell?.widthCm ?? newLevelDefaults?.widthCm ?? newRack?.defaultWidthCm ?? null,
    height: newCell?.heightCm ?? newLevelDefaults?.heightCm ?? newRack?.defaultHeightCm ?? null,
  };
  const rawDimensionCbm = inheritedDimensions.length && inheritedDimensions.width && inheritedDimensions.height
    ? inheritedDimensions.length * inheritedDimensions.width * inheritedDimensions.height / 1_000_000
    : null;
  const dimensionCbm = rawDimensionCbm === null || rawDimensionCbm < 0.0001
    ? null
    : Math.round(rawDimensionCbm * 10_000) / 10_000;
  const inheritedCbm = newCell?.maxCbmOverride ?? newLevelDefaults?.maxCbm ?? newRack?.defaultMaxCbm ?? dimensionCbm;

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!cellId || !locationId) return;
    setError("");
    setMessage("");
    startTransition(async () => {
      const result = await linkExistingLocationToMap({ expectedVersion: layout.version, cellId, locationId });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setCellId("");
      setLocationId("");
      setMessage("Location linked to the map. Its stock and history were not changed.");
      router.refresh();
    });
  };

  const createLocation = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!newCellId || (!(Number(newMaxCbm) > 0) && inheritedCbm === null)) return;
    setError(""); setMessage("");
    startTransition(async () => {
      const result = await createWarehouseRackLocation({ expectedVersion: layout.version, cellId: newCellId, maxCbm: newMaxCbm ? Number(newMaxCbm) : inheritedCbm });
      if (!result.ok) { setError(result.error); return; }
      setNewCellId(""); setNewMaxCbm("");
      setMessage(`${result.label} created. It is ready for storage assignments.`);
      router.refresh();
    });
  };

  return (
    <section className="mt-5 rounded-xl border border-outline-variant bg-slate-50 p-4">
    <form onSubmit={submit}>
      <h4 className="font-semibold text-on-surface">Link an existing location</h4>
      <p className="mt-1 text-sm text-text-grey">Place an unmapped storage location on one empty rack cell. This changes the map link only.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium text-on-surface">Empty cell
          <SearchableSelect required disabled={isPending} value={cellId} onChange={(event) => setCellId(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3 text-on-surface">
            <option value="">Choose a cell</option>
            {unassignedCells.map((cell) => <option key={cell.id} value={cell.id ?? ""}>{cell.rack} · Level {cell.level} · Position {cell.position}</option>)}
          </SearchableSelect>
        </label>
        <label className="text-sm font-medium text-on-surface">Unmapped location
          <SearchableSelect required disabled={isPending} value={locationId} onChange={(event) => setLocationId(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3 text-on-surface">
            <option value="">Choose a location</option>
            {unmappedLocations.map((row) => <option key={row.id} value={row.id}>{row.label ?? row.zone} · {row.totalUnits} pcs · {row.id.slice(0, 8)}</option>)}
          </SearchableSelect>
        </label>
      </div>
      {selectedLocation && selectedCell && (
        <p className="mt-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
          Review: {selectedLocation.label ?? selectedLocation.zone} will appear at {selectedCell.rack} level {selectedCell.level}, position {selectedCell.position}. It currently holds {selectedLocation.totalUnits} pcs ({selectedLocation.occupiedCbm.toFixed(2)} m³). Inventory will stay on the same location ID.
        </p>
      )}
      {error && <p role="alert" className="mt-3 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">{error} <button type="button" onClick={() => router.refresh()} className="underline">Refresh layout</button></p>}
      {message && <p role="status" className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{message}</p>}
      <button type="submit" disabled={isPending || !cellId || !locationId} className="mt-3 min-h-11 rounded-lg bg-brand-navy px-4 font-semibold text-white disabled:opacity-50">{isPending ? "Linking…" : "Link location"}</button>
    </form>
    <form onSubmit={createLocation} className="mt-5 border-t border-outline-variant pt-4">
      <h4 className="font-semibold text-on-surface">Create a storage location</h4>
      <p className="mt-1 text-sm text-text-grey">An empty rack cell becomes a new location with its own ID and capacity.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium text-on-surface">Empty cell
          <SearchableSelect required disabled={isPending} value={newCellId} onChange={(event) => setNewCellId(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3 text-on-surface">
            <option value="">Choose a cell</option>
            {unassignedCells.map((cell) => <option key={cell.id} value={cell.id!}>{cell.rack} · Level {cell.level} · Position {cell.position}</option>)}
          </SearchableSelect>
        </label>
        <label className="text-sm font-medium text-on-surface">Maximum CBM
          <input type="number" min="0.0001" max="999999.9999" step="0.0001" disabled={isPending} value={newMaxCbm} placeholder={inheritedCbm === null ? "Required unless defaults are set" : `Inherits ${inheritedCbm} m³`} onChange={(event) => setNewMaxCbm(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3 text-on-surface" />
        </label>
      </div>
      {newCellId && <p className="mt-2 text-sm text-text-grey">Review: create {newCell?.label} with a {(newMaxCbm ? Number(newMaxCbm) : inheritedCbm)?.toFixed(4) ?? "—"} m³ limit{newMaxCbm && inheritedCbm !== null ? ` (inherited ${inheritedCbm.toFixed(4)} m³ overridden)` : dimensionCbm !== null && inheritedCbm === dimensionCbm ? " (calculated from inherited dimensions)" : ""}. No existing stock moves.</p>}
      <button type="submit" disabled={isPending || !newCellId || (!(Number(newMaxCbm) > 0) && inheritedCbm === null)} className="mt-3 min-h-11 rounded-lg bg-brand-navy px-4 font-semibold text-white disabled:opacity-50">{isPending ? "Creating…" : "Create location"}</button>
    </form>
    </section>
  );
}

export function WarehouseMergeEditor({ layout, rows, selectedCells, selectionSource = "map" }: { layout: SavedWarehouseLayout; rows: LocationMapRow[]; selectedCells: SavedMapCell[]; selectionSource?: "map" | "list" }) {
  const router = useRouter();
  const [maxCbm, setMaxCbm] = useState("");
  const [lengthCm, setLengthCm] = useState("");
  const [widthCm, setWidthCm] = useState("");
  const [heightCm, setHeightCm] = useState("");
  const [splitId, setSplitId] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [isPending, startTransition] = useTransition();
  const rackCodes = new Set(selectedCells.map((cell) => cell.rack));
  const byPosition = new Map<string, number[]>();
  for (const cell of selectedCells) {
    const levels = byPosition.get(cell.position) ?? [];
    levels.push(Number(cell.level));
    byPosition.set(cell.position, levels);
  }
  const canMerge = selectedCells.length >= 2 && rackCodes.size === 1 && selectedCells.every((cell) => cell.id && cell.locationId && !cell.isDisabled && !layout.merges.some((merge) => merge.locationId === cell.locationId))
    && Array.from(byPosition.values()).every((levels) => levels.length >= 2 && Math.max(...levels) - Math.min(...levels) + 1 === levels.length);
  const selectedLocationIds = new Set(selectedCells.map((cell) => cell.locationId));
  const occupiedSelected = rows.filter((row) => selectedLocationIds.has(row.id) && (row.totalUnits > 0 || row.totalBoxes > 0));
  const selectedMerge = layout.merges.find((merge) => merge.locationId === splitId);

  const merge = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canMerge || !(Number(maxCbm) > 0)) return;
    setError(""); setMessage("");
    startTransition(async () => {
      const result = await mergeWarehouseLevels({
        expectedVersion: layout.version,
        cellIds: selectedCells.map((cell) => cell.id!),
        maxCbm: Number(maxCbm),
        lengthCm: lengthCm ? Number(lengthCm) : null,
        widthCm: widthCm ? Number(widthCm) : null,
        heightCm: heightCm ? Number(heightCm) : null,
      });
      if (!result.ok) { setError(result.error); return; }
      setMessage("Selected levels merged. Review the new operational locations in Table View or Map View.");
      setMaxCbm("");
      router.refresh();
    });
  };

  const split = () => {
    if (!splitId) return;
    setError(""); setMessage("");
    startTransition(async () => {
      const result = await splitWarehouseLocation({ expectedVersion: layout.version, mergedLocationId: splitId });
      if (!result.ok) { setError(result.error); return; }
      setSplitId("");
      setMessage("Location split. The original component locations are active again.");
      router.refresh();
    });
  };

  return (
    <section className="mt-5 rounded-xl border border-outline-variant bg-slate-50 p-4" aria-label="Merge or split rack levels">
      <h4 className="font-semibold text-on-surface">Merge or split levels</h4>
      <p className="mt-1 text-sm text-text-grey">{selectionSource === "map" ? "Select adjacent levels in the same position on the map. Hold Shift to select several cells; each selected position becomes one merged location." : "Select adjacent levels in one position below. Each selected position becomes one merged location."}</p>
      <form onSubmit={merge} className="mt-3">
        <p className="text-sm text-on-surface">{selectedCells.length} cells selected across {byPosition.size} positions.</p>
        {selectedCells.length > 0 && !canMerge && <p className="mt-1 text-sm text-amber-900">Each position needs at least two adjacent, assigned levels from the same rack.</p>}
        {occupiedSelected.length > 0 && <p className="mt-2 text-sm text-amber-900">{occupiedSelected.length} selected locations contain stock. Move it before merging.</p>}
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm font-medium text-on-surface">Maximum CBM per merged location
            <input type="number" min="0.0001" step="0.0001" required value={maxCbm} onChange={(event) => setMaxCbm(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3 text-on-surface" />
          </label>
          {([['Length (cm)', lengthCm, setLengthCm], ['Width (cm)', widthCm, setWidthCm], ['Height (cm)', heightCm, setHeightCm]] as const).map(([label, value, setter]) => (
            <label key={label} className="text-sm font-medium text-on-surface">{label} · optional
              <input type="number" min="0.01" step="0.01" value={value} onChange={(event) => setter(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3 text-on-surface" />
            </label>
          ))}
        </div>
        {canMerge && <p className="mt-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">Review: {byPosition.size} new operational {byPosition.size === 1 ? "location" : "locations"} will replace {selectedCells.length} empty component locations. Each receives its own {maxCbm || "—"} m³ limit. Component IDs and history remain; no stock moves.</p>}
        <button type="submit" disabled={isPending || !canMerge || occupiedSelected.length > 0 || !(Number(maxCbm) > 0)} className="mt-3 min-h-11 rounded-lg bg-brand-navy px-4 font-semibold text-white disabled:opacity-50">{isPending ? "Saving…" : "Merge selected levels"}</button>
      </form>
      <div className="mt-5 border-t border-outline-variant pt-4">
        <label className="block text-sm font-medium text-on-surface">Active merged location
          <SearchableSelect disabled={isPending} value={splitId} onChange={(event) => setSplitId(event.target.value)} className="mt-1 h-11 w-full max-w-md rounded-lg border border-outline-variant bg-white px-3 text-on-surface">
            <option value="">Choose a merged location</option>
            {layout.merges.map((merge) => <option key={merge.locationId} value={merge.locationId}>{merge.label} · {merge.componentCount} components</option>)}
          </SearchableSelect>
        </label>
        {selectedMerge && <p className="mt-2 text-sm text-text-grey">Splitting {selectedMerge.label} will reactivate its {selectedMerge.componentCount} original locations. It must be empty and have no active claims.</p>}
        <button type="button" disabled={isPending || !splitId} onClick={split} className="mt-3 min-h-11 rounded-lg border border-outline-variant bg-white px-4 font-semibold text-on-surface disabled:opacity-50">Split location</button>
      </div>
      {error && <p role="alert" className="mt-3 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">{error} <button type="button" onClick={() => router.refresh()} className="underline">Refresh layout</button></p>}
      {message && <p role="status" className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{message}</p>}
    </section>
  );
}

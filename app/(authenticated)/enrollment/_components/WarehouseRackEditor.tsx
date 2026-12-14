"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { archiveEmptyWarehouseRack, archiveWarehouseArea, configureWarehouseLocationCapacity, configureWarehouseRackDefaults, configureWarehouseRackLevelDefaults, createWarehouseRackLocation, linkExistingLocationToMap, mergeWarehouseLevels, moveWarehouseLocationOnMap, resizeWarehouseRackGrid, restoreWarehouseLocationLayoutDefaults, saveWarehouseArea, saveWarehouseRack, setUnassignedWarehouseCellDisabled, splitWarehouseLocation, type RackInput } from "@/lib/actions/warehouse-layout";
import type { SavedMapCell, SavedWarehouseLayout } from "@/lib/db/queries/warehouse-layout";
import type { LocationMapRow } from "@/lib/db/queries/locations";
import type { RackLayout } from "@/lib/location-map/layout";

function draftForRack(rack: RackLayout | undefined, layout: SavedWarehouseLayout): RackInput {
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
  const [message, setMessage] = useState("");
  const dragOrigin = useRef<{ pointerX:number; pointerY:number; draftX:number; draftY:number; start:RackInput; moved:boolean } | null>(null);
  const [emptyCellId, setEmptyCellId] = useState("");
  const emptyCells = layout.cells.filter((cell) => cell.id && !cell.locationId);
  const emptyCell = emptyCells.find((cell) => cell.id === emptyCellId);

  if (!layout.editingReady) return (
    <section className="rounded-2xl border border-outline-variant bg-surface-white p-4 shadow-elevation-1 sm:p-5" aria-label="Warehouse layout controls">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-heading text-lg font-semibold text-on-surface">Warehouse layout</h3>
          <p className="text-sm text-text-grey">
            {layout.version === 0
              ? "The saved-layout database migration has not been applied, so layout editing is unavailable."
              : "The saved-layout database update is incomplete, so layout editing is unavailable."}
          </p>
        </div>
        <button type="button" disabled aria-disabled="true" className="min-h-11 cursor-not-allowed rounded-lg bg-slate-200 px-4 font-semibold text-slate-600">Edit layout</button>
      </div>
    </section>
  );

  if (!isEditing) return (
    <section className="rounded-2xl border border-outline-variant bg-surface-white p-4 shadow-elevation-1 sm:p-5" aria-label="Warehouse layout controls">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-heading text-lg font-semibold text-on-surface">Warehouse layout</h3>
          <p className="text-sm text-text-grey">Layout version {layout.version}. Rack editing is available to location managers.</p>
        </div>
        <button type="button" onClick={() => { setIsEditing(true); setMessage(""); }} className="min-h-11 rounded-lg bg-brand-navy px-4 font-semibold text-white">Edit layout</button>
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

  const nudgeDraft = (deltaX: number, deltaY: number) => {
    if (!draft) return;
    const next = {
      ...draft,
      x: Math.max(0, draft.x + deltaX),
      y: Math.max(0, draft.y + deltaY),
    };
    if (next.x === draft.x && next.y === draft.y) return;
    setUndoStack((stack) => [...stack.slice(-49), draft]);
    setRedoStack([]);
    setDraft(next);
    setError("");
  };

  const pointerPosition = (event: React.PointerEvent<SVGSVGElement>) => {
    const bounds=event.currentTarget.getBoundingClientRect();
    return {x:(event.clientX-bounds.left)*1800/bounds.width,y:(event.clientY-bounds.top)*1100/bounds.height};
  };

  const numberField = (label: string, key: "levels" | "positions" | "x" | "y" | "width" | "height", min: number, disabled = false) => (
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
        onKeyDown={(event) => {
          if (((key === "x" && ["ArrowLeft", "ArrowRight"].includes(event.key)) || (key === "y" && ["ArrowUp", "ArrowDown"].includes(event.key))) && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) {
            event.preventDefault();
            const delta = event.shiftKey ? 10 : 1;
            const direction = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
            update(key, Math.max(0, Number(draft?.[key] ?? 0) + direction * delta));
          }
        }}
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
      setIsEditing(false);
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
    <section className="rounded-2xl border border-outline-variant bg-surface-white p-4 shadow-elevation-1 sm:p-5" aria-label="Warehouse rack editor">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-heading text-lg font-semibold text-on-surface">Rack layout</h3>
          <p className="text-sm text-text-grey">Create a rack or edit its name and map footprint. New cells start unassigned.</p>
        </div>
        <button type="button" onClick={() => selectDraft(draftForRack(undefined, layout))} className="h-11 rounded-lg bg-brand-navy px-4 font-semibold text-white">Add rack</button>
      </div>
      <div className="mt-3 flex flex-wrap gap-2" aria-label="Edit a rack">
        {layout.racks.map((rack) => (
          <div key={rack.id ?? rack.rack} className="inline-flex items-center gap-1">
            <button type="button" onClick={() => selectDraft(draftForRack(rack, layout))} className="min-h-11 rounded-lg border border-outline-variant px-3 text-sm text-on-surface hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-brand-navy">
              {rack.name ?? `Rack ${rack.rack}`}
            </button>
            <button type="button" onClick={() => selectDraft({ ...draftForRack(rack, layout), id: null, code: "", name: `Copy of ${rack.name ?? `Rack ${rack.rack}`}`, x: Math.max(24, ...layout.racks.map((item) => item.x + item.width + 48)) })} className="min-h-11 rounded-lg border border-outline-variant px-2 text-xs text-on-surface" aria-label={`Duplicate rack ${rack.rack} configuration`}>Duplicate</button>
            {rack.id && !layout.cells.some((cell) => cell.rack === rack.rack && cell.locationId) &&
              <button type="button" disabled={isPending} onClick={() => archiveRack(rack.id!, rack.name ?? `Rack ${rack.rack}`)} className="min-h-11 rounded-lg border border-outline-variant px-2 text-xs text-on-surface disabled:opacity-50" aria-label={`Archive empty rack ${rack.rack}`}>Archive</button>}
          </div>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-end gap-2 rounded-lg border border-outline-variant bg-slate-50 p-3">
        <label className="text-sm font-medium text-on-surface">Unused rack cell
          <select value={emptyCellId} onChange={(event) => setEmptyCellId(event.target.value)} disabled={isPending} className="mt-1 h-11 w-full min-w-56 rounded-lg border border-outline-variant bg-white px-3">
            <option value="">Choose an empty cell</option>
            {emptyCells.map((cell) => <option key={cell.id} value={cell.id!}>{cell.rack} · Level {cell.level} · Position {cell.position}{cell.isDisabled ? " · disabled" : ""}</option>)}
          </select>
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
            {numberField("Levels", "levels", 1, Boolean(draft.id))}
            {numberField("Positions", "positions", 1, Boolean(draft.id))}
            {numberField("Map X", "x", 0)}
            {numberField("Map Y", "y", 0)}
            {numberField("Map width", "width", 0.1)}
            {numberField("Map height", "height", 0.1)}
            <label className="block text-sm font-medium text-on-surface">Map rotation
              <select disabled={isPending} value={draft.rotationDegrees} onChange={(event) => update("rotationDegrees", Number(event.target.value) as RackInput["rotationDegrees"])} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3 text-on-surface">
                <option value={0}>0°</option><option value={90}>90°</option><option value={180}>180°</option><option value={270}>270°</option>
              </select>
            </label>
          </div>
          <p className="mt-3 text-xs text-text-grey">Map measurements change the drawing only. Operational capacity and stock stay on their existing location records.</p>
          <p className="mt-1 text-xs text-text-grey">Keyboard: focus Map X or Map Y and use arrow keys to move the rack; hold Shift to move 10 map units.</p>
          <div className="mt-3 rounded-lg border border-outline-variant bg-white p-3" aria-label="Rack position controls">
            <p className="mb-2 text-sm font-semibold text-on-surface">Move selected rack</p>
            <div className="grid max-w-64 grid-cols-3 gap-2">
              <span aria-hidden="true" />
              <button type="button" disabled={isPending} onClick={() => nudgeDraft(0, -10)} aria-label="Move rack up 10 map units" className="min-h-11 rounded-lg border border-outline-variant font-semibold text-on-surface focus-visible:outline-2 focus-visible:outline-brand-navy disabled:opacity-50">↑</button>
              <span aria-hidden="true" />
              <button type="button" disabled={isPending} onClick={() => nudgeDraft(-10, 0)} aria-label="Move rack left 10 map units" className="min-h-11 rounded-lg border border-outline-variant font-semibold text-on-surface focus-visible:outline-2 focus-visible:outline-brand-navy disabled:opacity-50">←</button>
              <button type="button" disabled={isPending} onClick={() => nudgeDraft(0, 10)} aria-label="Move rack down 10 map units" className="min-h-11 rounded-lg border border-outline-variant font-semibold text-on-surface focus-visible:outline-2 focus-visible:outline-brand-navy disabled:opacity-50">↓</button>
              <button type="button" disabled={isPending} onClick={() => nudgeDraft(10, 0)} aria-label="Move rack right 10 map units" className="min-h-11 rounded-lg border border-outline-variant font-semibold text-on-surface focus-visible:outline-2 focus-visible:outline-brand-navy disabled:opacity-50">→</button>
            </div>
            <p className="mt-2 text-xs text-text-grey">These controls work with touch, keyboard, and assistive technology. Each move can be undone.</p>
          </div>
          <svg viewBox="0 0 1800 1100" aria-label="Drag the selected rack to reposition it" className="mt-3 h-56 w-full rounded-lg border border-outline-variant bg-white touch-none" onPointerMove={(event)=>{const origin=dragOrigin.current;if(!origin||!draft)return;const point=pointerPosition(event);const nextX=Math.max(0,origin.draftX+(point.x-origin.pointerX));const nextY=Math.max(0,origin.draftY+(point.y-origin.pointerY));if(nextX!==draft.x||nextY!==draft.y){origin.moved=true;setDraft({...draft,x:nextX,y:nextY});}}} onPointerUp={(event)=>{const origin=dragOrigin.current;if(!origin)return;event.currentTarget.releasePointerCapture(event.pointerId);if(origin.moved){setUndoStack(stack=>[...stack.slice(-49),origin.start]);setRedoStack([]);}dragOrigin.current=null;}} onPointerCancel={()=>{dragOrigin.current=null;}}>
            {layout.racks.map((rack)=>{const active=draft?.id===rack.id;const geometry=active?draft:draftForRack(rack,layout);return <g key={rack.id??rack.rack} onPointerDown={(event)=>{if(!active||!draft)return;event.preventDefault();const svg=event.currentTarget.ownerSVGElement;if(!svg)return;svg.setPointerCapture(event.pointerId);const bounds=svg.getBoundingClientRect();const point={x:(event.clientX-bounds.left)*1800/bounds.width,y:(event.clientY-bounds.top)*1100/bounds.height};dragOrigin.current={pointerX:point.x,pointerY:point.y,draftX:draft.x,draftY:draft.y,start:draft,moved:false};}} className={active?"cursor-move":""}><rect x={geometry.x} y={geometry.y} width={geometry.width} height={geometry.height} rx="8" fill={active?"#DBEAFE":"#E2E8F0"} stroke={active?"#1D4ED8":"#64748B"} strokeWidth={active?5:2}/><text x={geometry.x+geometry.width/2} y={geometry.y+geometry.height/2} textAnchor="middle" dominantBaseline="middle" className="fill-slate-700 text-[28px] font-semibold">{rack.rack}</text></g>;})}
            {draft&&!layout.racks.some(rack=>rack.id===draft.id)&&<rect x={draft.x} y={draft.y} width={draft.width} height={draft.height} rx="8" fill="#DBEAFE" stroke="#1D4ED8" strokeWidth="5"/>}
          </svg>
          <div className="mt-3 flex flex-wrap gap-2" aria-label="Rack draft history">
            <button type="button" disabled={isPending || undoStack.length === 0} onClick={undo} className="min-h-11 rounded-lg border border-outline-variant bg-white px-4 text-sm font-semibold text-on-surface disabled:opacity-50">Undo</button>
            <button type="button" disabled={isPending || redoStack.length === 0} onClick={redo} className="min-h-11 rounded-lg border border-outline-variant bg-white px-4 text-sm font-semibold text-on-surface disabled:opacity-50">Redo</button>
          </div>
          {error && <p role="alert" className="mt-3 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">{error}</p>}
          {conflict && (
            <div className="mt-2 flex flex-wrap gap-3 text-sm font-semibold text-brand-navy">
              <button type="button" onClick={() => router.refresh()} className="underline">Load the latest layout while keeping this draft</button>
              {layout.version !== draft.expectedVersion && <button type="button" onClick={() => { update("expectedVersion", layout.version); setConflict(false); }} className="underline">Apply this draft to version {layout.version}</button>}
            </div>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="submit" disabled={isPending} className="min-h-11 rounded-lg bg-brand-navy px-4 font-semibold text-white disabled:opacity-50">{isPending ? "Saving…" : "Save rack"}</button>
            <button type="button" onClick={() => { setDraft(null); setError(""); setConflict(false); }} className="min-h-11 rounded-lg border border-outline-variant px-4 font-semibold text-on-surface">Cancel</button>
            <button type="button" onClick={() => { setDraft(null); setError(""); setConflict(false); setIsEditing(false); }} className="min-h-11 px-2 text-sm font-semibold text-brand-navy underline">Done editing</button>
          </div>
        </form>
      )}
      <WarehouseMapLinker layout={layout} rows={rows} />
      <WarehouseMapMover layout={layout} rows={rows} />
      <WarehouseRackGridEditor layout={layout} />
      <WarehouseRackDefaultsEditor layout={layout} />
      <WarehouseRackLevelDefaultsEditor layout={layout} />
      <WarehouseAreaEditor layout={layout} rows={rows} />
      <WarehouseMergeEditor layout={layout} rows={rows} selectedCells={selectedCells} />
      {selectedLocation && <WarehouseCapacityEditor key={selectedLocation.id} layout={layout} location={selectedLocation} />}
    </section>
  );
}

function WarehouseAreaEditor({layout,rows}:{layout:SavedWarehouseLayout;rows:LocationMapRow[]}){
 const router=useRouter();const areas=layout.areas??[];const[editId,setEditId]=useState("");const[code,setCode]=useState("");const[name,setName]=useState("");const[type,setType]=useState<"floor"|"receiving"|"inspection"|"hold"|"staging"|"temporary"|"other">("floor");const[x,setX]=useState("1300");const[y,setY]=useState("150");const[width,setWidth]=useState("180");const[height,setHeight]=useState("120");const[locationId,setLocationId]=useState("");const[error,setError]=useState("");const[message,setMessage]=useState("");const[pending,startTransition]=useTransition();
 const current=areas.find(a=>a.id===editId);const unused=rows.filter(r=>!r.isMapped&&r.isActive&&!areas.some(a=>a.locationId===r.id));
 const choose=(id:string)=>{setEditId(id);const a=areas.find(item=>item.id===id);setCode(a?.code??"");setName(a?.name??"");setType((a?.areaType??"floor") as typeof type);setX(String(a?.x??1300));setY(String(a?.y??150));setWidth(String(a?.width??180));setHeight(String(a?.height??120));setLocationId(a?.locationId??"");setError("");};
 const submit=(e:React.FormEvent<HTMLFormElement>)=>{e.preventDefault();setError("");setMessage("");startTransition(async()=>{const result=await saveWarehouseArea({expectedVersion:layout.version,id:editId||null,code,name,areaType:type,x:Number(x),y:Number(y),width:Number(width),height:Number(height),locationId:locationId||null});if(!result.ok){setError(result.error);return;}setMessage(`${name} saved on the warehouse map.`);setEditId("");setCode("");setName("");setLocationId("");router.refresh();});};
 const archive=()=>{if(!editId)return;startTransition(async()=>{const result=await archiveWarehouseArea({expectedVersion:layout.version,id:editId});if(!result.ok){setError(result.error);return;}setMessage(`${name} archived.`);setEditId("");router.refresh();});};
 return <form onSubmit={submit} className="mt-5 rounded-xl border border-outline-variant bg-slate-50 p-4"><h4 className="font-semibold text-on-surface">Floor and service areas</h4><p className="mt-1 text-sm text-text-grey">Add a mapped area for receiving, inspection, HOLD, staging, temporary, floor, or other use. Area geometry is visual only.</p>
 {areas.length>0&&<label className="mt-3 block text-sm font-medium">Existing area<select value={editId} onChange={e=>choose(e.target.value)} className="mt-1 h-11 w-full max-w-md rounded-lg border bg-white px-3"><option value="">Create a new area</option>{areas.map(a=><option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select></label>}
 <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"><label className="text-sm font-medium">Area code<input required maxLength={20} value={code} onChange={e=>setCode(e.target.value.toUpperCase())} className="mt-1 h-11 w-full rounded-lg border bg-white px-3" /></label><label className="text-sm font-medium">Name<input required maxLength={100} value={name} onChange={e=>setName(e.target.value)} className="mt-1 h-11 w-full rounded-lg border bg-white px-3" /></label><label className="text-sm font-medium">Type<select value={type} onChange={e=>setType(e.target.value as typeof type)} className="mt-1 h-11 w-full rounded-lg border bg-white px-3">{["floor","receiving","inspection","hold","staging","temporary","other"].map(t=><option key={t} value={t}>{t}</option>)}</select></label><label className="text-sm font-medium">Location · optional<select value={locationId} onChange={e=>setLocationId(e.target.value)} className="mt-1 h-11 w-full rounded-lg border bg-white px-3"><option value="">No location link</option>{current?.locationId&&<option value={current.locationId}>{rows.find(r=>r.id===current.locationId)?.label??"Linked location"}</option>}{unused.map(r=><option key={r.id} value={r.id}>{r.label??r.zone} · {r.locationType}</option>)}</select></label>{([['Map X',x,setX],['Map Y',y,setY],['Width',width,setWidth],['Height',height,setHeight]] as const).map(([label,value,setter])=><label key={label} className="text-sm font-medium">{label}<input required type="number" min="0" step="0.1" value={value} onChange={e=>setter(e.target.value)} className="mt-1 h-11 w-full rounded-lg border bg-white px-3" /></label>)}</div>
 {error&&<p role="alert" className="mt-3 text-sm text-red-800">{error}</p>}{message&&<p role="status" className="mt-3 text-sm text-emerald-800">{message}</p>}<div className="mt-3 flex gap-2"><button type="submit" disabled={pending||!code||!name} className="min-h-11 rounded-lg bg-brand-navy px-4 font-semibold text-white disabled:opacity-50">{pending?"Saving…":editId?"Save area":"Add area"}</button>{editId&&<button type="button" disabled={pending||Boolean(current?.locationId)} onClick={archive} className="min-h-11 rounded-lg border px-4 disabled:opacity-50">Archive empty area</button>}</div>
 </form>;
}

function WarehouseRackLevelDefaultsEditor({ layout }: { layout: SavedWarehouseLayout }) {
  const router = useRouter(); const [rackId, setRackId] = useState(""); const rack=layout.racks.find((r)=>r.id===rackId);
  const [level,setLevel]=useState(""); const [length,setLength]=useState(""); const [width,setWidth]=useState(""); const [height,setHeight]=useState(""); const [maxCbm,setMaxCbm]=useState("");
  const [error,setError]=useState(""); const [message,setMessage]=useState(""); const [isPending,startTransition]=useTransition();
  const choose=(id:string,levelNo:string)=>{setRackId(id);setLevel(levelNo);const d=layout.levelDefaults.find((x)=>x.rackId===id&&x.level===Number(levelNo));setLength(d?.lengthCm?.toString()??"");setWidth(d?.widthCm?.toString()??"");setHeight(d?.heightCm?.toString()??"");setMaxCbm(d?.maxCbm?.toString()??"");setError("");};
  const submit=(event:React.FormEvent<HTMLFormElement>,restore=false)=>{event.preventDefault();if(!rack||!level)return;setError("");setMessage("");startTransition(async()=>{const result=await configureWarehouseRackLevelDefaults({expectedVersion:layout.version,rackId,level:Number(level),lengthCm:restore||!length?null:Number(length),widthCm:restore||!width?null:Number(width),heightCm:restore||!height?null:Number(height),maxCbm:restore||!maxCbm?null:Number(maxCbm),restore});if(!result.ok){setError(result.error);return;}setMessage(restore?`Level ${level} restored to rack defaults.`:`Defaults saved for level ${level}; existing position overrides remain.`);router.refresh();});};
  return <form onSubmit={(e)=>submit(e)} className="mt-5 rounded-xl border border-outline-variant bg-slate-50 p-4"><h4 className="font-semibold text-on-surface">Level defaults</h4><p className="mt-1 text-sm text-text-grey">Level settings inherit rack defaults. Position overrides remain in effect.</p>
    <div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="text-sm font-medium">Rack<select value={rackId} onChange={(e)=>choose(e.target.value,"")} className="mt-1 h-11 w-full rounded-lg border bg-white px-3"><option value="">Choose a rack</option>{layout.racks.map((r)=><option key={r.id} value={r.id}>{r.name??r.rack}</option>)}</select></label><label className="text-sm font-medium">Level<select value={level} onChange={(e)=>choose(rackId,e.target.value)} disabled={!rack} className="mt-1 h-11 w-full rounded-lg border bg-white px-3"><option value="">Choose a level</option>{Array.from({length:rack?.levels??0},(_,i)=>i+1).map((n)=><option key={n} value={n}>Level {n}</option>)}</select></label></div>
    <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{([['Length (cm)',length,setLength],['Width (cm)',width,setWidth],['Height (cm)',height,setHeight],['Maximum CBM',maxCbm,setMaxCbm]] as const).map(([label,value,setter])=><label key={label} className="text-sm font-medium">{label}<input type="number" min="0.0001" step="0.01" value={value} disabled={!level||isPending} onChange={(e)=>setter(e.target.value)} className="mt-1 h-11 w-full rounded-lg border bg-white px-3" /></label>)}</div>
    {error&&<p role="alert" className="mt-3 text-sm text-red-800">{error}</p>}{message&&<p role="status" className="mt-3 text-sm text-emerald-800">{message}</p>}
    <div className="mt-3 flex gap-2"><button type="submit" disabled={!rack||!level||isPending||((!length||!width||!height)&&!maxCbm)} className="min-h-11 rounded-lg bg-brand-navy px-4 font-semibold text-white disabled:opacity-50">Save level defaults</button>{layout.levelDefaults.some((d)=>d.rackId===rackId&&d.level===Number(level))&&<button type="button" disabled={!rack||!level||isPending} onClick={(e)=>submit(e as unknown as React.FormEvent<HTMLFormElement>,true)} className="min-h-11 rounded-lg border px-4">Restore rack defaults</button>}</div>
  </form>;
}

function WarehouseRackGridEditor({ layout }: { layout: SavedWarehouseLayout }) {
  const router = useRouter(); const [rackId, setRackId] = useState("");
  const rack = layout.racks.find((item) => item.id === rackId);
  const [levels, setLevels] = useState(""); const [positions, setPositions] = useState("");
  const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [isPending, startTransition] = useTransition();
  const choose = (id: string) => { setRackId(id); const selected = layout.racks.find((item) => item.id === id); setLevels(selected?.levels.toString() ?? ""); setPositions(selected?.positions.toString() ?? ""); setError(""); };
  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (!rack) return; setError(""); setMessage("");
    startTransition(async () => {
      const result = await resizeWarehouseRackGrid({ expectedVersion: layout.version, rackId, levels: Number(levels), positions: Number(positions) });
      if (!result.ok) { setError(result.error); return; }
      setMessage(`Grid updated for ${rack.name ?? rack.rack}. Existing mapped cells were preserved.`); router.refresh();
    });
  };
  return <form onSubmit={submit} className="mt-5 rounded-xl border border-outline-variant bg-slate-50 p-4">
    <h4 className="font-semibold text-on-surface">Rack levels and positions</h4>
    <p className="mt-1 text-sm text-text-grey">New cells are empty. Reducing the grid is allowed only when removed cells have no linked locations or active merges.</p>
    <div className="mt-3 grid gap-3 sm:grid-cols-3">
      <label className="text-sm font-medium text-on-surface">Rack<select value={rackId} onChange={(event)=>choose(event.target.value)} disabled={isPending} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3"><option value="">Choose a rack</option>{layout.racks.map((item)=><option key={item.id} value={item.id}>{item.name ?? item.rack}</option>)}</select></label>
      <label className="text-sm font-medium text-on-surface">Levels<input type="number" min="1" max="30" step="1" value={levels} disabled={!rack || isPending} onChange={(event)=>setLevels(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3" /></label>
      <label className="text-sm font-medium text-on-surface">Positions<input type="number" min="1" max="100" step="1" value={positions} disabled={!rack || isPending} onChange={(event)=>setPositions(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3" /></label>
    </div>
    {rack && (Number(levels) < rack.levels || Number(positions) < rack.positions) && <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">Cells outside this grid will be removed only if they have no linked location or active merge.</p>}
    {error && <p role="alert" className="mt-3 text-sm text-red-800">{error}</p>}{message && <p role="status" className="mt-3 text-sm text-emerald-800">{message}</p>}
    <button type="submit" disabled={!rack || isPending || (Number(levels) === rack.levels && Number(positions) === rack.positions)} className="mt-3 min-h-11 rounded-lg bg-brand-navy px-4 font-semibold text-white disabled:opacity-50">{isPending ? "Saving…" : "Save rack grid"}</button>
  </form>;
}

function WarehouseRackDefaultsEditor({ layout }: { layout: SavedWarehouseLayout }) {
  const router = useRouter();
  const [rackId, setRackId] = useState("");
  const rack = layout.racks.find((item) => item.id === rackId);
  const [length, setLength] = useState(""); const [width, setWidth] = useState(""); const [height, setHeight] = useState(""); const [maxCbm, setMaxCbm] = useState("");
  const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [isPending, startTransition] = useTransition();
  const choose = (id: string) => { setRackId(id); const selected = layout.racks.find((item) => item.id === id); setLength(selected?.defaultLengthCm?.toString() ?? ""); setWidth(selected?.defaultWidthCm?.toString() ?? ""); setHeight(selected?.defaultHeightCm?.toString() ?? ""); setMaxCbm(selected?.defaultMaxCbm?.toString() ?? ""); setError(""); };
  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (!rack) return; setError(""); setMessage("");
    startTransition(async () => {
      const result = await configureWarehouseRackDefaults({ expectedVersion: layout.version, rackId, lengthCm: length ? Number(length) : null, widthCm: width ? Number(width) : null, heightCm: height ? Number(height) : null, maxCbm: maxCbm ? Number(maxCbm) : null });
      if (!result.ok) { setError(result.error); return; }
      setMessage(`Defaults saved for ${rack.name ?? rack.rack}. They apply to new locations only.`); router.refresh();
    });
  };
  return <form onSubmit={submit} className="mt-5 rounded-xl border border-outline-variant bg-slate-50 p-4">
    <h4 className="font-semibold text-on-surface">Rack defaults</h4>
    <p className="mt-1 text-sm text-text-grey">Set default dimensions and capacity for new locations in a rack. Existing location overrides stay unchanged.</p>
    <label className="mt-3 block max-w-md text-sm font-medium text-on-surface">Rack<select value={rackId} onChange={(event) => choose(event.target.value)} disabled={isPending} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3"><option value="">Choose a rack</option>{layout.racks.map((item) => <option key={item.id} value={item.id}>{item.name ?? item.rack}</option>)}</select></label>
    <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{([['Length (cm)',length,setLength],['Width (cm)',width,setWidth],['Height (cm)',height,setHeight]] as const).map(([label,value,setter])=><label key={label} className="text-sm font-medium text-on-surface">{label}<input type="number" min="0.01" step="0.01" value={value} disabled={!rack || isPending} onChange={(event)=>setter(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3" /></label>)}<label className="text-sm font-medium text-on-surface">Default maximum CBM<input type="number" min="0.0001" step="0.0001" value={maxCbm} disabled={!rack || isPending} onChange={(event)=>setMaxCbm(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3" /></label></div>
    {error && <p role="alert" className="mt-3 text-sm text-red-800">{error}</p>}{message && <p role="status" className="mt-3 text-sm text-emerald-800">{message}</p>}
    <button type="submit" disabled={!rack || isPending || ((!length || !width || !height) && !maxCbm)} className="mt-3 min-h-11 rounded-lg bg-brand-navy px-4 font-semibold text-white disabled:opacity-50">Save rack defaults</button>
  </form>;
}

function WarehouseMapMover({ layout, rows }: { layout: SavedWarehouseLayout; rows: LocationMapRow[] }) {
  const router = useRouter();
  const [sourceCellId, setSourceCellId] = useState("");
  const [targetCellId, setTargetCellId] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [isPending, startTransition] = useTransition();
  const mergedIds = new Set(layout.merges.map((merge) => merge.locationId));
  const sources = layout.cells.filter((cell) => cell.id && cell.locationId && !mergedIds.has(cell.locationId));
  const targets = layout.cells.filter((cell) => cell.id && !cell.locationId && !cell.isDisabled);
  const source = sources.find((cell) => cell.id === sourceCellId);
  const target = targets.find((cell) => cell.id === targetCellId);
  const location = rows.find((row) => row.id === source?.locationId);

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!source || !target) return;
    setError(""); setMessage("");
    startTransition(async () => {
      const result = await moveWarehouseLocationOnMap({ expectedVersion: layout.version, sourceCellId: source.id!, targetCellId: target.id! });
      if (!result.ok) { setError(result.error); return; }
      setSourceCellId(""); setTargetCellId("");
      setMessage(`${location?.label ?? source.label} moved on the map. Its ID and inventory stayed the same.`);
      router.refresh();
    });
  };

  return (
    <form onSubmit={submit} className="mt-5 rounded-xl border border-outline-variant bg-slate-50 p-4">
      <h4 className="font-semibold text-on-surface">Move a mapped location</h4>
      <p className="mt-1 text-sm text-text-grey">Move a location link to another empty cell. Its stock stays with the same location ID.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium text-on-surface">Current cell
          <select required disabled={isPending} value={sourceCellId} onChange={(event) => setSourceCellId(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3">
            <option value="">Choose a mapped location</option>
            {sources.map((cell) => <option key={cell.id} value={cell.id!}>{cell.label} · {cell.rack} level {cell.level}, position {cell.position}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium text-on-surface">New cell
          <select required disabled={isPending} value={targetCellId} onChange={(event) => setTargetCellId(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3">
            <option value="">Choose an empty cell</option>
            {targets.map((cell) => <option key={cell.id} value={cell.id!}>{cell.rack} · Level {cell.level} · Position {cell.position}</option>)}
          </select>
        </label>
      </div>
      {source && target && <p className="mt-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">Review: {location?.label ?? source.label} will move from {source.rack} level {source.level}, position {source.position} to {target.rack} level {target.level}, position {target.position}. Its {location?.totalUnits ?? 0} pcs stay on the same location ID.</p>}
      {error && <p role="alert" className="mt-3 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">{error}</p>}
      {message && <p role="status" className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{message}</p>}
      <button type="submit" disabled={isPending || !source || !target} className="mt-3 min-h-11 rounded-lg bg-brand-navy px-4 font-semibold text-white disabled:opacity-50">{isPending ? "Moving…" : "Move location on map"}</button>
    </form>
  );
}

function WarehouseCapacityEditor({ layout, location }: { layout: SavedWarehouseLayout; location: LocationMapRow }) {
  const router = useRouter();
  const settings = layout.capacitySettings.find((item) => item.locationId === location.id);
  const [length, setLength] = useState(settings?.lengthCm?.toString() ?? "");
  const [width, setWidth] = useState(settings?.widthCm?.toString() ?? "");
  const [height, setHeight] = useState(settings?.heightCm?.toString() ?? "");
  const [manual, setManual] = useState(settings?.manualMaxCbm?.toString() ?? "");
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
      {preview !== null && Number.isFinite(preview) && preview < location.occupiedCbm && <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">This limit is below current stock by {(location.occupiedCbm - preview).toFixed(4)} m³. Existing stock stays; new inbound assignments must fit the remaining capacity.</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={isPending || (manual === "" && !allDimensions)} onClick={() => save(false)} className="min-h-11 rounded-lg bg-brand-navy px-4 font-semibold text-white disabled:opacity-50">{isPending ? "Saving…" : "Save capacity"}</button>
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
          <select required disabled={isPending} value={cellId} onChange={(event) => setCellId(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3 text-on-surface">
            <option value="">Choose a cell</option>
            {unassignedCells.map((cell) => <option key={cell.id} value={cell.id ?? ""}>{cell.rack} · Level {cell.level} · Position {cell.position}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium text-on-surface">Unmapped location
          <select required disabled={isPending} value={locationId} onChange={(event) => setLocationId(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3 text-on-surface">
            <option value="">Choose a location</option>
            {unmappedLocations.map((row) => <option key={row.id} value={row.id}>{row.label ?? row.zone} · {row.totalUnits} pcs · {row.id.slice(0, 8)}</option>)}
          </select>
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
          <select required disabled={isPending} value={newCellId} onChange={(event) => setNewCellId(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-white px-3 text-on-surface">
            <option value="">Choose a cell</option>
            {unassignedCells.map((cell) => <option key={cell.id} value={cell.id!}>{cell.rack} · Level {cell.level} · Position {cell.position}</option>)}
          </select>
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

function WarehouseMergeEditor({ layout, rows, selectedCells }: { layout: SavedWarehouseLayout; rows: LocationMapRow[]; selectedCells: SavedMapCell[] }) {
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
      setMessage("Selected levels merged. Review the new operational locations on the map.");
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
      <p className="mt-1 text-sm text-text-grey">Select adjacent levels in the same position on the map. Hold Shift to select several cells; each selected position becomes one merged location.</p>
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
          <select disabled={isPending} value={splitId} onChange={(event) => setSplitId(event.target.value)} className="mt-1 h-11 w-full max-w-md rounded-lg border border-outline-variant bg-white px-3 text-on-surface">
            <option value="">Choose a merged location</option>
            {layout.merges.map((merge) => <option key={merge.locationId} value={merge.locationId}>{merge.label} · {merge.componentCount} components</option>)}
          </select>
        </label>
        {selectedMerge && <p className="mt-2 text-sm text-text-grey">Splitting {selectedMerge.label} will reactivate its {selectedMerge.componentCount} original locations. It must be empty and have no active claims.</p>}
        <button type="button" disabled={isPending || !splitId} onClick={split} className="mt-3 min-h-11 rounded-lg border border-outline-variant bg-white px-4 font-semibold text-on-surface disabled:opacity-50">Split location</button>
      </div>
      {error && <p role="alert" className="mt-3 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">{error} <button type="button" onClick={() => router.refresh()} className="underline">Refresh layout</button></p>}
      {message && <p role="status" className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{message}</p>}
    </section>
  );
}

"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { CartonPlacement, PalletCapacityResult } from "@/lib/receiving/pallet-capacity";
import type { PalletVisualizationRow } from "./PalletVisualization";

const cardboard = ["#c99b6b", "#c29160", "#d0a477", "#b98759", "#c79a6b", "#b98e63"];
const project = (x: number, y: number, z: number): [number, number] => [(x - y) * 0.9, (x + y) * 0.38 - z * 1.1];
const polygon = (...corners: Array<[number, number, number]>) => corners.map(([x, y, z]) => project(x, y, z).join(",")).join(" ");

export function ReceivingPalletPreview({ rows, capacity, exceedsWrrQuantity = false, maxSingleLocationCbm = 0 }: { rows: PalletVisualizationRow[]; capacity: PalletCapacityResult; exceedsWrrQuantity?: boolean; maxSingleLocationCbm?: number }) {
  const [selectedItem, setSelectedItem] = useState<string | null>(null);
  const [capacityWarningOpen, setCapacityWarningOpen] = useState(false);
  const capacityWarningDialog = useRef<HTMLDialogElement>(null);
  const previouslyExceededLocationCapacity = useRef(false);
  const cartons = rows.reduce((sum, row) => sum + Math.max(0, row.cartonCount), 0);
  const units = rows.reduce((sum, row) => sum + row.quantity, 0);
  const cbm = rows.reduce((sum, row) => sum + row.cartonCount * Number(row.unitCbm ?? 0), 0);
  const exceedsSingleLocationCapacity = maxSingleLocationCbm > 0 && cbm > maxSingleLocationCbm + 1e-6;
  useEffect(() => {
    if (exceedsSingleLocationCapacity && !previouslyExceededLocationCapacity.current) setCapacityWarningOpen(true);
    previouslyExceededLocationCapacity.current = exceedsSingleLocationCapacity;
  }, [exceedsSingleLocationCapacity]);
  useEffect(() => {
    const dialog = capacityWarningDialog.current;
    if (!dialog) return;
    if (capacityWarningOpen && !dialog.open) dialog.showModal();
    if (!capacityWarningOpen && dialog.open) dialog.close();
  }, [capacityWarningOpen]);
  const colors = new Map([...new Set(rows.map((row) => row.itemCode))].map((code, index) => [code, cardboard[index % cardboard.length]]));
  const patternPrefix = useId().replace(/:/g, "");
  const cartonPatternIds = new Map([...colors.keys()].map((code, index) => [code, `${patternPrefix}-cartonKraft${index}`]));
  const placements = capacity.placements.slice().sort((a, b) => a.layer - b.layer || a.y - b.y || a.x - b.x);
  const { length, width } = capacity.footprintCm;
  // Keep fit validation based on its measured placements, but use a consistent
  // illustrative 3 × 3 grid in the preview: nine cartons on each visual layer.
  const slotLength = length / 3;
  const slotWidth = width / 3;
  const visualLayerHeights: number[] = [];
  const visualPlacements = placements.map((placement, index) => {
    const layer = Math.floor(index / 9);
    const position = index % 9;
    visualLayerHeights[layer] = Math.max(visualLayerHeights[layer] ?? 0, placement.height);
    const z = visualLayerHeights.slice(0, layer).reduce((sum, height) => sum + height, 0);
    return {
      ...placement,
      x: (position % 3) * slotLength,
      y: Math.floor(position / 3) * slotWidth,
      z,
      length: slotLength,
      width: slotWidth,
      layer,
    };
  });
  const stackHeight = visualLayerHeights.reduce((sum, height) => sum + height, 0);
  const cartonPolygon = (...corners: Array<[number, number, number]>) => corners.map((corner) => project(...corner).join(",")).join(" ");
  const extent = [project(0, 0, stackHeight), project(length, 0, stackHeight), project(0, width, stackHeight), project(length, width, stackHeight), project(0, 0, -14), project(length, width, -14)];
  const xs = extent.map(([x]) => x), ys = extent.map(([, y]) => y);
  const minX = Math.min(...xs) - 18, minY = Math.min(...ys) - 16;
  const viewWidth = Math.max(...xs) - Math.min(...xs) + 36;
  const viewHeight = Math.max(...ys) - Math.min(...ys) + 32;
  const layers = visualPlacements.length ? Math.max(...visualPlacements.map((placement) => placement.layer)) + 1 : 0;
  const incomplete = !capacity.ok && /length, width, and height are required/.test(capacity.error ?? "");
  const state = cartons === 0 ? "Empty pallet" : exceedsWrrQuantity ? "Exceeds WRR quantity" : incomplete ? "Dimensions incomplete" : capacity.ok ? "Fits on pallet" : "Exceeds pallet capacity";
  const stateClasses = cartons === 0 ? "bg-slate-100 text-slate-700" : exceedsWrrQuantity ? "bg-rose-50 text-rose-900" : incomplete ? "bg-amber-50 text-amber-900" : capacity.ok ? "bg-emerald-50 text-emerald-900" : "bg-rose-50 text-rose-900";

  return <section aria-label="Live pallet preview" className="rounded-2xl border border-outline-variant/40 bg-white p-4 shadow-elevation-1">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-heading text-body-lg font-bold text-brand-navy">Live pallet preview</h2><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${stateClasses}`}>{state}</span></div>
    <dl className="mt-3 grid grid-cols-4 gap-2 border-y border-slate-100 py-3 text-center">
      {[["Cartons", String(cartons)], ["Units", String(units)], ["CBM", cbm.toFixed(2)], ["Layers", layers ? String(layers) : "—"]].map(([name, value]) => <div key={name}><dt className="text-xs text-slate-600">{name}</dt><dd className="font-mono text-sm font-bold text-brand-navy">{value}</dd></div>)}
    </dl>
    {exceedsSingleLocationCapacity && <p role="alert" className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-medium leading-5 text-amber-950"><span className="font-bold">⚠ Storage capacity warning:</span> this pallet needs {cbm.toFixed(2)} CBM; the largest configured active Storage location holds {maxSingleLocationCbm.toFixed(2)} CBM before current stock. Plan to split its cartons across locations.</p>}
    <svg viewBox={`${minX} ${minY} ${viewWidth} ${viewHeight}`} role="img" aria-label={`${cartons} cartons on a ${length} by ${width} centimeter pallet; ${layers} layers; ${state.toLowerCase()}`} className="mx-auto mt-3 block h-auto max-h-80 w-full max-w-lg">
      <title>Isometric pallet arrangement</title>
      <defs>
        {[...colors].map(([code, color]) => <pattern key={code} id={cartonPatternIds.get(code)} width="18" height="16" patternUnits="userSpaceOnUse">
          <rect width="18" height="16" fill={color} />
          <path d="M1 4h7M11 11h6" stroke="#8f623e" strokeOpacity=".16" strokeWidth=".55" />
          <path d="M3 8h4M12 2h3M1 14h5" stroke="#f4ddbb" strokeOpacity=".32" strokeWidth=".7" />
        </pattern>)}
        <pattern id={`${patternPrefix}-cartonWrap`} width="1" height="14" patternUnits="userSpaceOnUse">
          <path d="M0 1h1M0 3h1M0 12h1" stroke="#fff7e9" strokeOpacity=".35" strokeWidth="1" />
        </pattern>
        <pattern id={`${patternPrefix}-palletWood`} width="24" height="16" patternUnits="userSpaceOnUse">
          <rect width="24" height="16" fill="#bd8c59" />
          <path d="M1 3h18M5 8h17M0 13h13" stroke="#865b37" strokeOpacity=".28" strokeWidth=".7" />
          <path d="M4 5h7M15 11h6" stroke="#e6c18f" strokeOpacity=".42" strokeWidth=".7" />
        </pattern>
      </defs>
      <ellipse cx="0" cy={project(length / 2, width / 2, -15)[1] + 8} rx={Math.max(length, width) * 0.57} ry={Math.max(length, width) * 0.23} fill="#243247" opacity=".11" />
      {/* Three pallet runners leave visible fork gaps under the deck. */}
      {[0.14, 0.5, 0.86].map((fraction) => <g key={`runner-${fraction}`}>
        <polygon points={polygon([length * fraction - 5, width * 0.08, -8], [length * fraction + 5, width * 0.08, -8], [length * fraction + 5, width * 0.92, -8], [length * fraction - 5, width * 0.92, -8])} fill={`url(#${patternPrefix}-palletWood)`} stroke="#765232" strokeWidth=".8" />
        <polygon points={polygon([length * fraction - 5, width * 0.92, -8], [length * fraction + 5, width * 0.92, -8], [length * fraction + 5, width * 0.92, -15], [length * fraction - 5, width * 0.92, -15])} fill="#805937" stroke="#765232" strokeWidth=".7" />
      </g>)}
      {/* Separate deck boards make the pallet surface and gaps readable. */}
      {Array.from({ length: 5 }, (_, index) => {
        const boardWidth = width / 5 * 0.88;
        const start = index * width / 5 + width / 5 * 0.06;
        return <g key={`deck-${index}`}>
          <polygon points={polygon([0, start, 0], [length, start, 0], [length, start + boardWidth, 0], [0, start + boardWidth, 0])} fill={`url(#${patternPrefix}-palletWood)`} stroke="#86613d" strokeWidth=".7" />
          <polygon points={polygon([0, start + boardWidth, 0], [length, start + boardWidth, 0], [length, start + boardWidth, -8], [0, start + boardWidth, -8])} fill="#9f7348" stroke="#765232" strokeWidth=".7" />
          <polygon points={polygon([length, start, 0], [length, start + boardWidth, 0], [length, start + boardWidth, -8], [length, start, -8])} fill="#805937" stroke="#765232" strokeWidth=".7" />
        </g>;
      })}
      {visualPlacements.map((box: CartonPlacement, index) => {
        const x = box.x, y = box.y, z = box.z, l = box.length, w = box.width, h = box.height;
        const dimmed = selectedItem !== null && selectedItem !== box.itemCode;
        const cartonPattern = `url(#${cartonPatternIds.get(box.itemCode) ?? "cartonKraft0"})`;
        return <g key={`${box.itemCode}-${index}`} opacity={dimmed ? 0.2 : 1} className="transition-opacity motion-reduce:transition-none">
          <polygon points={cartonPolygon([x, y + w, z], [x + l, y + w, z], [x + l, y + w, z + h], [x, y + w, z + h])} fill={cartonPattern} stroke="#76563d" strokeWidth="0.8" />
          <polygon points={cartonPolygon([x + l, y, z], [x + l, y + w, z], [x + l, y + w, z + h], [x + l, y, z + h])} fill={cartonPattern} fillOpacity="0.78" stroke="#76563d" strokeWidth="0.8" />
          <polygon points={cartonPolygon([x, y, z + h], [x + l, y, z + h], [x + l, y + w, z + h], [x, y + w, z + h])} fill={cartonPattern} fillOpacity="0.9" stroke="#76563d" strokeWidth="0.8" />
          <polygon points={cartonPolygon([x, y + w, z], [x + l, y + w, z], [x + l, y + w, z + h], [x, y + w, z + h])} fill={`url(#${patternPrefix}-cartonWrap)`} pointerEvents="none" />
          <polygon points={cartonPolygon([x + l, y, z], [x + l, y + w, z], [x + l, y + w, z + h], [x + l, y, z + h])} fill={`url(#${patternPrefix}-cartonWrap)`} fillOpacity="0.8" pointerEvents="none" />
          <line x1={project(x + l / 2, y, z + h)[0]} y1={project(x + l / 2, y, z + h)[1]} x2={project(x + l / 2, y + w, z + h)[0]} y2={project(x + l / 2, y + w, z + h)[1]} stroke="#ead3ad" strokeWidth="1.7" />
          <line x1={project(x + l / 2, y + w, z)[0]} y1={project(x + l / 2, y + w, z)[1]} x2={project(x + l / 2, y + w, z + h)[0]} y2={project(x + l / 2, y + w, z + h)[1]} stroke="#76563d" strokeOpacity=".48" strokeWidth=".65" />
        </g>;
      })}
    </svg>
    {capacity.ok && layers > 0 && <p role="status" className="mt-2 text-center text-xs font-medium text-slate-700">{layers} {layers === 1 ? "layer" : "layers"} / {stackHeight.toFixed(1)} cm illustrated stack height</p>}
    {cartons === 0 && <p className="mt-2 text-center text-sm text-slate-600">Add a WRR line to build this pallet.</p>}
    {rows.length > 1 && <div className="mt-2 flex flex-wrap gap-2" aria-label="Highlight material cartons">{[...colors].map(([code, color]) => <button key={code} type="button" aria-pressed={selectedItem === code} onClick={() => setSelectedItem(selectedItem === code ? null : code)} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-slate-200 px-3 text-xs font-semibold text-brand-navy focus-visible:ring-2 focus-visible:ring-brand-navy"><span className="size-3 rounded-full" style={{ backgroundColor: color }} />{code}</button>)}</div>}
    <p className="mt-3 text-xs text-slate-600">Pallet surface: {length} × {width} cm. Visualization only; fit validation uses measured carton dimensions.</p>
    <dialog ref={capacityWarningDialog} aria-labelledby="pallet-location-capacity-title" aria-describedby="pallet-location-capacity-description" onClose={() => setCapacityWarningOpen(false)} className="fixed inset-0 m-auto w-[min(28rem,calc(100%-2rem))] rounded-xl border border-amber-300 bg-white p-0 text-on-surface shadow-2xl backdrop:bg-slate-950/40">
      <div className="p-4 sm:p-5">
        <h2 id="pallet-location-capacity-title" className="font-heading text-lg font-bold"><span aria-hidden="true" className="mr-2 text-amber-700">⚠</span>Storage capacity warning</h2>
        <p id="pallet-location-capacity-description" className="mt-2 text-sm leading-6 text-slate-700">This pallet needs {cbm.toFixed(2)} CBM. The largest active Storage location is configured for {maxSingleLocationCbm.toFixed(2)} CBM before current stock. It cannot fit in one location at that capacity. You can continue building it, then split the cartons across locations with enough available CBM.</p>
        <div className="mt-4 flex justify-end"><button type="button" autoFocus onClick={() => capacityWarningDialog.current?.close()} className="min-h-11 rounded-lg bg-primary px-4 font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">Continue building</button></div>
      </div>
    </dialog>
  </section>;
}

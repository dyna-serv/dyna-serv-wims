"use client";

import { useState } from "react";
import type { CartonPlacement, PalletCapacityResult } from "@/lib/receiving/pallet-capacity";
import type { PalletVisualizationRow } from "./PalletVisualization";

const cardboard = ["#c99b6b", "#c29160", "#d0a477", "#b98759", "#c79a6b", "#b98e63"];
const project = (x: number, y: number, z: number): [number, number] => [(x - y) * 0.9, (x + y) * 0.38 - z * 1.1];
const polygon = (...corners: Array<[number, number, number]>) => corners.map(([x, y, z]) => project(x, y, z).join(",")).join(" ");

export function ReceivingPalletPreview({ rows, capacity, exceedsWrrQuantity = false }: { rows: PalletVisualizationRow[]; capacity: PalletCapacityResult; exceedsWrrQuantity?: boolean }) {
  const [selectedItem, setSelectedItem] = useState<string | null>(null);
  const cartons = rows.reduce((sum, row) => sum + Math.max(0, row.cartonCount), 0);
  const units = rows.reduce((sum, row) => sum + row.quantity, 0);
  const cbm = rows.reduce((sum, row) => sum + row.cartonCount * Number(row.unitCbm ?? 0), 0);
  const colors = new Map([...new Set(rows.map((row) => row.itemCode))].map((code, index) => [code, cardboard[index % cardboard.length]]));
  const cartonPatternIds = new Map([...colors.keys()].map((code, index) => [code, `cartonKraft${index}`]));
  const placements = capacity.placements.slice().sort((a, b) => a.x + a.y - b.x - b.y || a.z - b.z);
  const { length, width } = capacity.footprintCm;
  const occupiedLength = placements.length ? Math.max(...placements.map((box) => box.x + box.length)) : length;
  const occupiedWidth = placements.length ? Math.max(...placements.map((box) => box.y + box.width)) : width;
  // Keep the measured stacking arrangement, while enlarging a sparse layer in
  // the illustration so the cartons read against the pallet surface at a
  // useful size. This is display-only; capacity and fit use the real cm values.
  const displayScale = placements.length
    ? Math.min(1.7, length / occupiedLength, width / occupiedWidth)
    : 1;
  const displayOffsetX = (length - occupiedLength * displayScale) / 2;
  const displayOffsetY = (width - occupiedWidth * displayScale) / 2;
  const projectCarton = (x: number, y: number, z: number): [number, number] => project(
    displayOffsetX + x * displayScale,
    displayOffsetY + y * displayScale,
    z,
  );
  const cartonPolygon = (...corners: Array<[number, number, number]>) => corners.map(([x, y, z]) => projectCarton(x, y, z).join(",")).join(" ");
  const stackHeight = Math.max(24, capacity.stackHeightCm);
  const extent = [project(0, 0, stackHeight), project(length, 0, stackHeight), project(0, width, stackHeight), project(length, width, stackHeight), project(0, 0, -14), project(length, width, -14)];
  const xs = extent.map(([x]) => x), ys = extent.map(([, y]) => y);
  const minX = Math.min(...xs) - 18, minY = Math.min(...ys) - 16;
  const viewWidth = Math.max(...xs) - Math.min(...xs) + 36;
  const viewHeight = Math.max(...ys) - Math.min(...ys) + 32;
  const layers = capacity.ok && placements.length ? Math.max(...placements.map((box) => box.layer)) + 1 : 0;
  const incomplete = !capacity.ok && /length, width, and height are required/.test(capacity.error ?? "");
  const state = cartons === 0 ? "Empty pallet" : exceedsWrrQuantity ? "Exceeds WRR quantity" : incomplete ? "Dimensions incomplete" : capacity.ok ? "Fits on pallet" : "Exceeds pallet capacity";
  const stateClasses = cartons === 0 ? "bg-slate-100 text-slate-700" : exceedsWrrQuantity ? "bg-rose-50 text-rose-900" : incomplete ? "bg-amber-50 text-amber-900" : capacity.ok ? "bg-emerald-50 text-emerald-900" : "bg-rose-50 text-rose-900";

  return <section aria-label="Live pallet preview" className="rounded-2xl border border-outline-variant/40 bg-white p-4 shadow-elevation-1">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-heading text-body-lg font-bold text-brand-navy">Live pallet preview</h2><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${stateClasses}`}>{state}</span></div>
    <dl className="mt-3 grid grid-cols-4 gap-2 border-y border-slate-100 py-3 text-center">
      {[["Cartons", String(cartons)], ["Units", String(units)], ["CBM", cbm.toFixed(2)], ["Layers", layers ? String(layers) : "—"]].map(([name, value]) => <div key={name}><dt className="text-xs text-slate-600">{name}</dt><dd className="font-mono text-sm font-bold text-brand-navy">{value}</dd></div>)}
    </dl>
    <svg viewBox={`${minX} ${minY} ${viewWidth} ${viewHeight}`} role="img" aria-label={`${cartons} cartons on a ${length} by ${width} centimeter pallet; ${state.toLowerCase()}`} className="mx-auto mt-3 block h-auto max-h-80 w-full max-w-lg">
      <title>Isometric pallet arrangement</title>
      <defs>
        {[...colors].map(([code, color]) => <pattern key={code} id={cartonPatternIds.get(code)} width="18" height="16" patternUnits="userSpaceOnUse">
          <rect width="18" height="16" fill={color} />
          <path d="M1 4h7M11 11h6" stroke="#8f623e" strokeOpacity=".16" strokeWidth=".55" />
          <path d="M3 8h4M12 2h3M1 14h5" stroke="#f4ddbb" strokeOpacity=".32" strokeWidth=".7" />
        </pattern>)}
        <pattern id="cartonWrap" width="1" height="14" patternUnits="userSpaceOnUse">
          <path d="M0 1h1M0 3h1M0 12h1" stroke="#fff7e9" strokeOpacity=".35" strokeWidth="1" />
        </pattern>
        <pattern id="palletWood" width="24" height="16" patternUnits="userSpaceOnUse">
          <rect width="24" height="16" fill="#bd8c59" />
          <path d="M1 3h18M5 8h17M0 13h13" stroke="#865b37" strokeOpacity=".28" strokeWidth=".7" />
          <path d="M4 5h7M15 11h6" stroke="#e6c18f" strokeOpacity=".42" strokeWidth=".7" />
        </pattern>
      </defs>
      <polygon points={polygon([0, 0, -8], [length, 0, -8], [length, width, -8], [0, width, -8])} fill="#815a38" />
      <polygon points={polygon([0, width, 0], [length, width, 0], [length, width, -8], [0, width, -8])} fill="#9f7348" stroke="#765232" strokeWidth="0.8" />
      <polygon points={polygon([length, 0, 0], [length, width, 0], [length, width, -8], [length, 0, -8])} fill="#805937" stroke="#765232" strokeWidth="0.8" />
      <polygon points={polygon([0, 0, 0], [length, 0, 0], [length, width, 0], [0, width, 0])} fill="url(#palletWood)" stroke="#86613d" strokeWidth="1.2" />
      {[0.25, 0.5, 0.75].map((fraction) => <line key={fraction} x1={project(length * fraction, 0, 0)[0]} y1={project(length * fraction, 0, 0)[1]} x2={project(length * fraction, width, 0)[0]} y2={project(length * fraction, width, 0)[1]} stroke="#9a7046" strokeWidth="1" />)}
      {[0.13, 0.5, 0.87].map((fraction) => <polygon key={fraction} points={polygon([length * fraction - 7, width * 0.15, -8], [length * fraction + 7, width * 0.15, -8], [length * fraction + 7, width * 0.15, -14], [length * fraction - 7, width * 0.15, -14])} fill="#785334" />)}
      {placements.map((box: CartonPlacement, index) => {
        const x = box.x, y = box.y, z = box.z, l = box.length, w = box.width, h = box.height;
        const dimmed = selectedItem !== null && selectedItem !== box.itemCode;
        const cartonPattern = `url(#${cartonPatternIds.get(box.itemCode) ?? "cartonKraft0"})`;
        return <g key={`${box.itemCode}-${index}`} opacity={dimmed ? 0.2 : 1} className="transition-opacity motion-reduce:transition-none">
          <polygon points={cartonPolygon([x, y + w, z], [x + l, y + w, z], [x + l, y + w, z + h], [x, y + w, z + h])} fill={cartonPattern} stroke="#76563d" strokeWidth="0.8" />
          <polygon points={cartonPolygon([x + l, y, z], [x + l, y + w, z], [x + l, y + w, z + h], [x + l, y, z + h])} fill={cartonPattern} fillOpacity="0.78" stroke="#76563d" strokeWidth="0.8" />
          <polygon points={cartonPolygon([x, y, z + h], [x + l, y, z + h], [x + l, y + w, z + h], [x, y + w, z + h])} fill={cartonPattern} fillOpacity="0.9" stroke="#76563d" strokeWidth="0.8" />
          <polygon points={cartonPolygon([x, y + w, z], [x + l, y + w, z], [x + l, y + w, z + h], [x, y + w, z + h])} fill="url(#cartonWrap)" pointerEvents="none" />
          <polygon points={cartonPolygon([x + l, y, z], [x + l, y + w, z], [x + l, y + w, z + h], [x + l, y, z + h])} fill="url(#cartonWrap)" fillOpacity="0.8" pointerEvents="none" />
          <line x1={projectCarton(x + l / 2, y, z + h)[0]} y1={projectCarton(x + l / 2, y, z + h)[1]} x2={projectCarton(x + l / 2, y + w, z + h)[0]} y2={projectCarton(x + l / 2, y + w, z + h)[1]} stroke="#ead3ad" strokeWidth="1.7" />
        </g>;
      })}
    </svg>
    {cartons === 0 && <p className="mt-2 text-center text-sm text-slate-600">Add a WRR line to build this pallet.</p>}
    {rows.length > 1 && <div className="mt-2 flex flex-wrap gap-2" aria-label="Highlight material cartons">{[...colors].map(([code, color]) => <button key={code} type="button" aria-pressed={selectedItem === code} onClick={() => setSelectedItem(selectedItem === code ? null : code)} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-slate-200 px-3 text-xs font-semibold text-brand-navy focus-visible:ring-2 focus-visible:ring-brand-navy"><span className="size-3 rounded-full" style={{ backgroundColor: color }} />{code}</button>)}</div>}
    <p className="mt-3 text-xs text-slate-600">Pallet surface: {length} × {width} cm. Stacking order follows Data Management dimensions; carton size is scaled in this illustration.</p>
  </section>;
}

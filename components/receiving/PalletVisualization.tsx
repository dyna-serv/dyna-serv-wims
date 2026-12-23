"use client";

import { useId, useMemo, useState } from "react";
import type { CartonPlacement } from "@/lib/receiving/pallet-capacity";

export type PalletVisualizationRow = {
  itemCode: string;
  itemName: string;
  lotNumber: string;
  cartonCount: number;
  quantity: number;
  spq?: number;
  unitCbm?: number | string;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
};

const itemColors = ["#7289BD", "#C58B6A", "#6F9E82", "#927DA8", "#BD7E88", "#B49A59"];
const cartonColor = "#D8B487";

export function PalletVisualization({ rows, label = "Pallet contents", compact = false, placements = [] }: { rows: PalletVisualizationRow[]; label?: string; compact?: boolean; placements?: CartonPlacement[] }) {
  const [selectedItem, setSelectedItem] = useState<string | null>(null);
  const gradientId = `pallet-wood-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const totalCartons = rows.reduce((sum, row) => sum + row.cartonCount, 0);
  const totalUnits = rows.reduce((sum, row) => sum + row.quantity, 0);
  const totalCbm = rows.reduce((sum, row) => sum + row.cartonCount * Number(row.unitCbm ?? 0), 0);
  const isRepresentative = totalCartons > (compact ? 12 : 24);
  const colors = useMemo(() => {
    const result = new Map<string, string>();
    const itemCodes = [...new Set(rows.map((row) => row.itemCode))];
    itemCodes.forEach((itemCode, index) => {
      // Assign colors by the items present in this pallet so two distinct
      // items can never collide just because their codes hash alike.
      result.set(itemCode, itemCodes.length === 1 ? cartonColor : itemColors[index % itemColors.length]);
    });
    return result;
  }, [rows]);
  const legendRows = useMemo(() => {
    const byItem = new Map<string, PalletVisualizationRow>();
    rows.forEach((row) => {
      const existing = byItem.get(row.itemCode);
      if (existing) {
        existing.cartonCount += row.cartonCount;
        existing.quantity += row.quantity;
      } else {
        byItem.set(row.itemCode, { ...row });
      }
    });
    return [...byItem.values()];
  }, [rows]);
  const blocks = useMemo(() => {
    const maxBlocks = compact ? 18 : 27;
    if (!rows.length) return [];
    const counts = rows.map((row) => Math.max(0, Math.floor(row.cartonCount)));
    if (totalCartons > maxBlocks) {
      counts.fill(0);
      const positiveRows = rows
        .map((row, index) => ({ index, cartons: Math.max(0, Math.floor(row.cartonCount)) }))
        .filter((row) => row.cartons > 0);
      positiveRows.slice(0, maxBlocks).forEach(({ index }) => { counts[index] = 1; });
      let remaining = maxBlocks - counts.reduce((sum, count) => sum + count, 0);
      const allocations = positiveRows.map(({ index, cartons }) => ({ index, exact: (cartons / Math.max(1, totalCartons)) * remaining }));
      allocations.forEach(({ index, exact }) => { counts[index] += Math.floor(exact); });
      remaining = maxBlocks - counts.reduce((sum, count) => sum + count, 0);
      allocations.sort((a, b) => (b.exact - Math.floor(b.exact)) - (a.exact - Math.floor(a.exact)));
      for (let index = 0; index < allocations.length && remaining > 0; index += 1, remaining -= 1) counts[allocations[index].index] += 1;
    }
    if (placements.length === totalCartons && totalCartons <= maxBlocks) {
      return placements.map((placement, index) => ({
        itemCode: placement.itemCode,
        color: colors.get(placement.itemCode) ?? cartonColor,
        index,
        column: Math.round(placement.x),
        row: Math.round(placement.y),
        layer: placement.layer,
        placement,
      })).sort((a, b) => a.layer - b.layer || b.row - a.row || a.column - b.column);
    }
    const result: Array<{ itemCode: string; color: string; index: number; column: number; row: number; layer: number; placement?: CartonPlacement }> = [];
    rows.forEach((row, rowIndex) => {
      for (let index = 0; index < counts[rowIndex]; index += 1) {
        const palletIndex = result.length;
        result.push({ itemCode: row.itemCode, color: colors.get(row.itemCode) ?? cartonColor, index, column: palletIndex % 3, row: Math.floor(palletIndex / 3) % 3, layer: Math.floor(palletIndex / 9) });
      }
    });
    return result;
  }, [compact, colors, placements, rows, totalCartons]);

  return (
    <section aria-label={label} className="rounded-2xl border border-outline-variant/40 bg-surface-white p-4 shadow-elevation-1">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-label text-label font-bold uppercase tracking-[0.12em] text-primary">{label}</p>
          <p className="mt-1 font-body text-body-sm text-text-grey">{isRepresentative ? "Grouped representative view · quantities remain exact below" : "Exact carton view · updates as you edit the pallet"}</p>
        </div>
        <dl className="flex gap-4 text-right">
          <div><dt className="font-label text-label-xs text-text-grey">Cartons</dt><dd className="font-mono text-mono-md font-bold text-brand-navy">{totalCartons}</dd></div>
          <div><dt className="font-label text-label-xs text-text-grey">Units</dt><dd className="font-mono text-mono-md font-bold text-brand-navy">{totalUnits}</dd></div>
          <div><dt className="font-label text-label-xs text-text-grey">CBM</dt><dd className="font-mono text-mono-md font-bold text-brand-navy">{totalCbm.toFixed(2)}</dd></div>
        </dl>
      </div>

      <svg viewBox="0 0 420 260" role="img" aria-label={`${label}: ${totalCartons} cartons, ${totalUnits} units`} className={`mt-3 w-full ${compact ? "max-h-36" : "max-h-64"}`}>
        <title>{`${label}: ${totalCartons} cartons, ${totalUnits} units`}</title>
        <defs>
          <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#B98A5C" /><stop offset="1" stopColor="#875D39" /></linearGradient>
          <filter id={`${gradientId}-shadow`} x="-20%" y="-20%" width="140%" height="160%"><feGaussianBlur stdDeviation="4" /></filter>
        </defs>
        <ellipse cx="216" cy="237" rx="188" ry="15" fill="#18243D" opacity="0.11" filter={`url(#${gradientId}-shadow)`} />
        {/* Wooden pallet deck, feet, and bottom runner. */}
        <polygon points="27,194 382,194 410,178 55,178" fill="#B78A5B" stroke="#8A633E" strokeWidth="1.4" />
        <g opacity="0.45" stroke="#76512F" strokeWidth="2"><path d="M78 191 106 176M144 194 172 178M212 194 240 178M281 194 309 178M347 194 375 178" /></g>
        <polygon points="27,194 382,194 382,210 27,210" fill="#986F47" />
        <polygon points="382,194 410,178 410,194 382,210" fill="#765333" />
        <g fill="#795635"><rect x="51" y="210" width="35" height="19" /><rect x="190" y="210" width="35" height="19" /><rect x="329" y="210" width="35" height="19" /></g>
        <rect x="27" y="229" width="355" height="10" fill="#9E764D" />
        <polygon points="382,229 410,213 410,223 382,239" fill="#765333" />
        <g>
          {blocks.slice().sort((a, b) => b.row - a.row || a.column - b.column).map((block) => {
            const placement = block.placement;
            const x = placement ? 56 + placement.x * 1.62 + placement.y * 0.9 : 78 + block.column * 60 + block.row * 20;
            const y = placement ? 188 - placement.y * 0.54 - placement.z * 1.15 : 188 - block.row * 12 - block.layer * 42;
            const width = placement ? Math.max(12, placement.length * 1.9) : 50;
            const height = placement ? Math.max(12, placement.height * 1.15) : 40;
            const depth = placement ? Math.max(8, placement.width * 0.72) : 18;
            const dimmed = selectedItem !== null && selectedItem !== block.itemCode;
            return <g key={`${block.itemCode}-${block.index}`} opacity={dimmed ? 0.18 : 1} className="transition-opacity motion-reduce:transition-none">
              <polygon points={`${x + width},${y - height} ${x + width + depth},${y - height - 12} ${x + width + depth},${y - 12} ${x + width},${y}`} fill={block.color} opacity="0.68" stroke="#8D6844" strokeWidth="1.2" />
              <polygon points={`${x},${y - height} ${x + depth},${y - height - 12} ${x + width + depth},${y - height - 12} ${x + width},${y - height}`} fill={block.color} opacity="0.82" stroke="#8D6844" strokeWidth="1.2" />
              <rect x={x} y={y - height} width={width} height={height} fill={block.color} stroke="#8D6844" strokeWidth="1.2" />
              <polygon points={`${x + 19},${y - height} ${x + 27},${y - height} ${x + 27 + depth},${y - height - 12} ${x + 19 + depth},${y - height - 12}`} fill="#F4E1C3" opacity="0.82" />
              <rect x={x + 19} y={y - height} width="8" height="19" fill="#F4E1C3" opacity="0.82" />
              <rect x={x + 8} y={y - 20} width="20" height="12" rx="2" fill="#FFF9EF" opacity="0.95" />
              <path d={`M${x + 11},${y - 16}h13M${x + 11},${y - 13}h8`} stroke="#8D806E" strokeWidth="1.2" />
            </g>;
          })}
        </g>
      </svg>

      <div className="mt-2 flex flex-wrap gap-2" aria-label="Pallet item legend">
        {legendRows.map((row, index) => {
          const color = colors.get(row.itemCode) ?? itemColors[index % itemColors.length];
          const selected = selectedItem === row.itemCode;
          return <button key={`${row.itemCode}-${row.lotNumber}`} type="button" aria-pressed={selected} onClick={() => setSelectedItem(selected ? null : row.itemCode)} className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-3 py-2 text-left font-label text-label font-bold focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary ${selected ? "border-primary bg-primary/10 text-brand-navy" : "border-outline-variant/50 bg-surface-white text-on-surface"}`}><span aria-hidden="true" className="h-3 w-3 rounded-full" style={{ backgroundColor: color }} /><span>{row.itemCode}</span><span className="font-mono text-label-xs text-text-grey">{row.cartonCount} ctn</span></button>;
        })}
      </div>
      <p className="mt-3 font-body text-body-sm text-text-grey">Select an item to highlight its cartons. The layout uses Data Management carton dimensions when available.</p>
    </section>
  );
}

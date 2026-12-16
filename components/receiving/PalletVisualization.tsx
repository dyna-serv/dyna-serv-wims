"use client";

import { useId, useMemo, useState } from "react";

export type PalletVisualizationRow = {
  itemCode: string;
  itemName: string;
  lotNumber: string;
  cartonCount: number;
  quantity: number;
  spq?: number;
  unitCbm?: number | string;
};

const itemColors = ["#2F6BFF", "#E47A3B", "#22A06B", "#9B59B6", "#D94F70", "#C49A24"];

function colorForItem(itemCode: string) {
  let hash = 0;
  for (const character of itemCode) hash = (hash * 31 + character.charCodeAt(0)) | 0;
  return itemColors[(hash >>> 0) % itemColors.length];
}

export function PalletVisualization({ rows, label = "Pallet contents", compact = false }: { rows: PalletVisualizationRow[]; label?: string; compact?: boolean }) {
  const [selectedItem, setSelectedItem] = useState<string | null>(null);
  const gradientId = `pallet-wood-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const totalCartons = rows.reduce((sum, row) => sum + row.cartonCount, 0);
  const totalUnits = rows.reduce((sum, row) => sum + row.quantity, 0);
  const totalCbm = rows.reduce((sum, row) => sum + row.cartonCount * Number(row.unitCbm ?? 0), 0);
  const isRepresentative = totalCartons > (compact ? 12 : 24);
  const colors = useMemo(() => {
    const result = new Map<string, string>();
    rows.forEach((row) => {
      if (!result.has(row.itemCode)) result.set(row.itemCode, colorForItem(row.itemCode));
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
    const maxBlocks = compact ? 12 : 24;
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
    const result: Array<{ itemCode: string; color: string; index: number }> = [];
    rows.forEach((row, rowIndex) => {
      for (let index = 0; index < counts[rowIndex]; index += 1) result.push({ itemCode: row.itemCode, color: colors.get(row.itemCode) ?? itemColors[0], index });
    });
    return result;
  }, [compact, colors, rows, totalCartons]);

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

      <svg viewBox="0 0 420 210" role="img" aria-label={`${label}: ${totalCartons} cartons, ${totalUnits} units`} className={`mt-3 w-full ${compact ? "max-h-36" : "max-h-52"}`}>
        <title>{`${label}: ${totalCartons} cartons, ${totalUnits} units`}</title>
        <defs>
          <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#D7A56A" /><stop offset="1" stopColor="#956236" /></linearGradient>
          <filter id={`${gradientId}-shadow`} x="-20%" y="-20%" width="140%" height="160%"><feGaussianBlur stdDeviation="4" /></filter>
        </defs>
        <ellipse cx="212" cy="198" rx="158" ry="11" fill="#18243D" opacity="0.14" filter={`url(#${gradientId}-shadow)`} />
        <polygon points="52,170 205,190 368,158 214,140" fill={`url(#${gradientId})`} stroke="#8A5B35" strokeWidth="1.5" />
        <g opacity="0.38" stroke="#6E4729" strokeWidth="2">
          <path d="M86 164 238 183M124 157 276 177M162 149 314 169M202 143 350 163" />
        </g>
        <polygon points="52,170 52,184 205,204 205,190" fill="#704520" />
        <polygon points="205,190 368,158 368,172 205,204" fill="#986331" />
        <g fill="#704520" opacity="0.9">
          <polygon points="92,176 122,180 122,194 92,190" />
          <polygon points="180,188 210,192 210,206 180,202" />
          <polygon points="278,174 308,168 308,182 278,188" />
        </g>
        <g transform="translate(74 36)">
          {blocks.map((block, index) => {
            const column = index % 6;
            const row = Math.floor(index / 6);
            const x = column * 50 + (row % 2) * 8;
            const y = 100 - row * 31;
            const dimmed = selectedItem !== null && selectedItem !== block.itemCode;
            return <g key={`${block.itemCode}-${index}`} opacity={dimmed ? 0.18 : 1} className="transition-opacity motion-reduce:transition-none">
              <polygon points={`${x},${y} ${x + 31},${y - 7} ${x + 43},${y} ${x + 12},${y + 8}`} fill={block.color} stroke="#7A5A45" strokeWidth="0.9" />
              <polygon points={`${x},${y} ${x + 12},${y + 8} ${x + 12},${y + 32} ${x},${y + 24}`} fill={block.color} opacity="0.86" stroke="#7A5A45" strokeWidth="0.9" />
              <polygon points={`${x + 12},${y + 8} ${x + 43},${y} ${x + 43},${y + 24} ${x + 12},${y + 32}`} fill={block.color} opacity="0.68" stroke="#7A5A45" strokeWidth="0.9" />
              <path d={`M${x + 11},${y + 2}  ${x + 23},${y + 5}  ${x + 35},${y + 1}`} fill="none" stroke="#F7E5C8" strokeWidth="2" opacity="0.8" />
              <rect x={x + 25} y={y + 12} width="10" height="6" rx="1" fill="#FFF8EA" opacity="0.88" />
              <path d={`M${x + 27},${y + 14}h6M${x + 27},${y + 16}h4`} stroke="#7A5A45" strokeWidth="0.7" opacity="0.8" />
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
      <p className="mt-3 font-body text-body-sm text-text-grey">Select an item to highlight its cartons. The drawing represents composition, not recorded stacking.</p>
    </section>
  );
}

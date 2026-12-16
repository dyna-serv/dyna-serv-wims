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

function colorForItem(itemCode: string, index: number) {
  let hash = 0;
  for (const character of itemCode) hash = (hash * 31 + character.charCodeAt(0)) | 0;
  return itemColors[Math.abs(hash + index) % itemColors.length];
}

export function PalletVisualization({ rows, label = "Pallet contents", compact = false }: { rows: PalletVisualizationRow[]; label?: string; compact?: boolean }) {
  const [selectedItem, setSelectedItem] = useState<string | null>(null);
  const gradientId = `pallet-wood-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const totalCartons = rows.reduce((sum, row) => sum + row.cartonCount, 0);
  const totalUnits = rows.reduce((sum, row) => sum + row.quantity, 0);
  const totalCbm = rows.reduce((sum, row) => sum + row.cartonCount * Number(row.unitCbm ?? 0), 0);
  const colors = useMemo(() => {
    const result = new Map<string, string>();
    rows.forEach((row, index) => {
      if (!result.has(row.itemCode)) result.set(row.itemCode, colorForItem(row.itemCode, index));
    });
    return result;
  }, [rows]);
  const blocks = useMemo(() => {
    const maxBlocks = compact ? 12 : 24;
    if (!rows.length) return [];
    const counts = rows.map(() => 0);
    if (rows.length <= maxBlocks) counts.fill(1);
    const remaining = maxBlocks - counts.reduce((sum, count) => sum + count, 0);
    if (remaining > 0) {
      const allocations = rows.map((row, index) => ({ index, exact: (Math.max(0, row.cartonCount) / Math.max(1, totalCartons)) * remaining }));
      allocations.forEach(({ index, exact }) => { counts[index] += Math.floor(exact); });
      let remainder = maxBlocks - counts.reduce((sum, count) => sum + count, 0);
      allocations.sort((a, b) => (b.exact - Math.floor(b.exact)) - (a.exact - Math.floor(a.exact)));
      for (let index = 0; index < allocations.length && remainder > 0; index += 1, remainder -= 1) counts[allocations[index].index] += 1;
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
          <p className="mt-1 font-body text-body-sm text-text-grey">Representative view · quantities remain exact below</p>
        </div>
        <dl className="flex gap-4 text-right">
          <div><dt className="font-label text-label-xs text-text-grey">Cartons</dt><dd className="font-mono text-mono-md font-bold text-brand-navy">{totalCartons}</dd></div>
          <div><dt className="font-label text-label-xs text-text-grey">Units</dt><dd className="font-mono text-mono-md font-bold text-brand-navy">{totalUnits}</dd></div>
          <div><dt className="font-label text-label-xs text-text-grey">CBM</dt><dd className="font-mono text-mono-md font-bold text-brand-navy">{totalCbm.toFixed(2)}</dd></div>
        </dl>
      </div>

      <svg viewBox="0 0 420 210" role="img" aria-label={`${label}: ${totalCartons} cartons, ${totalUnits} units`} className={`mt-3 w-full ${compact ? "max-h-36" : "max-h-52"}`}>
        <title>{`${label}: ${totalCartons} cartons, ${totalUnits} units`}</title>
        <defs><linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#C99255" /><stop offset="1" stopColor="#8C5C32" /></linearGradient></defs>
        <polygon points="52,170 205,190 368,158 214,140" fill={`url(#${gradientId})`} stroke="#714522" strokeWidth="3" />
        <polygon points="52,170 52,184 205,204 205,190" fill="#704520" />
        <polygon points="205,190 368,158 368,172 205,204" fill="#986331" />
        <g transform="translate(74 36)">
          {blocks.map((block, index) => {
            const column = index % 6;
            const row = Math.floor(index / 6);
            const x = column * 50 + (row % 2) * 8;
            const y = 100 - row * 31;
            const dimmed = selectedItem !== null && selectedItem !== block.itemCode;
            return <g key={`${block.itemCode}-${index}`} opacity={dimmed ? 0.18 : 1} className="transition-opacity motion-reduce:transition-none"><polygon points={`${x},${y} ${x + 31},${y - 7} ${x + 43},${y} ${x + 12},${y + 8}`} fill={block.color} stroke="#071A63" strokeWidth="1.2" /><polygon points={`${x},${y} ${x + 12},${y + 8} ${x + 12},${y + 32} ${x},${y + 24}`} fill={block.color} opacity="0.78" stroke="#071A63" strokeWidth="1.2" /><polygon points={`${x + 12},${y + 8} ${x + 43},${y} ${x + 43},${y + 24} ${x + 12},${y + 32}`} fill={block.color} opacity="0.58" stroke="#071A63" strokeWidth="1.2" /></g>;
          })}
        </g>
      </svg>

      <div className="mt-2 flex flex-wrap gap-2" aria-label="Pallet item legend">
        {rows.map((row, index) => {
          const color = colors.get(row.itemCode) ?? itemColors[index % itemColors.length];
          const selected = selectedItem === row.itemCode;
          return <button key={`${row.itemCode}-${row.lotNumber}`} type="button" aria-pressed={selected} onClick={() => setSelectedItem(selected ? null : row.itemCode)} className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-3 py-2 text-left font-label text-label font-bold focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary ${selected ? "border-primary bg-primary/10 text-brand-navy" : "border-outline-variant/50 bg-surface-white text-on-surface"}`}><span aria-hidden="true" className="h-3 w-3 rounded-full" style={{ backgroundColor: color }} /><span>{row.itemCode}</span><span className="font-mono text-label-xs text-text-grey">{row.cartonCount} ctn</span></button>;
        })}
      </div>
      <p className="mt-3 font-body text-body-sm text-text-grey">Select an item to highlight its cartons. The drawing represents composition, not recorded stacking.</p>
    </section>
  );
}

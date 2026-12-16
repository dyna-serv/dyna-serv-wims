"use client";

import { PalletVisualization, type PalletVisualizationRow } from "./PalletVisualization";

export function PalletDistributionPreview({ source, firstCartons }: { source: PalletVisualizationRow[]; firstCartons: number[] }) {
  const first = source.map((row, index) => ({ ...row, cartonCount: firstCartons[index] ?? 0, quantity: (firstCartons[index] ?? 0) * Number(row.spq ?? 1) })).filter((row) => row.cartonCount > 0);
  const second = source.map((row, index) => ({ ...row, cartonCount: Math.max(0, row.cartonCount - (firstCartons[index] ?? 0)), quantity: Math.max(0, row.cartonCount - (firstCartons[index] ?? 0)) * Number(row.spq ?? 1) })).filter((row) => row.cartonCount > 0);

  return (
    <section aria-label="Pallet split preview" className="space-y-3 rounded-2xl border border-primary/20 bg-primary/5 p-3 sm:p-4">
      <div><h2 className="font-heading text-body-lg font-bold text-brand-navy">Before and after split</h2><p className="mt-1 font-body text-body-sm text-text-grey">The two child pallets conserve the original carton and unit totals.</p></div>
      <PalletVisualization rows={source} label="Before split · original pallet" compact />
      <div className="grid gap-3 md:grid-cols-2">
        <PalletVisualization rows={first} label="After split · first child pallet" compact />
        <PalletVisualization rows={second} label="After split · second child pallet" compact />
      </div>
    </section>
  );
}

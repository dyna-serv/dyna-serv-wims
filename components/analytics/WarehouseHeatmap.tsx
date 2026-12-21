"use client";

import React, { useMemo, useState } from "react";

export type HeatmapCell = {
  row: string; // e.g. "Aisle A"
  col: string; // e.g. "Bay 01"
  value: number; // Density count or CBM profit/cost index
  label?: string;
  meta?: string;
  status?: "fast" | "normal" | "slow" | "dead";
};

export type WarehouseHeatmapProps = {
  title: string;
  subtitle?: string;
  rows: string[];
  columns: string[];
  matrix: HeatmapCell[];
  mode?: "density" | "profitability";
  unit?: string;
  valueFormatter?: (val: number) => string;
};

export function WarehouseHeatmap({
  title,
  subtitle,
  rows,
  columns,
  matrix,
  mode = "density",
  unit = "picks",
  valueFormatter = (v) => `${v.toLocaleString()}`,
}: WarehouseHeatmapProps) {
  const [selectedCell, setSelectedCell] = useState<HeatmapCell | null>(null);
  const [focusedCell, setFocusedCell] = useState<HeatmapCell | null>(null);
  const activeCell = focusedCell ?? selectedCell;
  const cells = useMemo(() => new Map(matrix.map((cell) => [JSON.stringify([cell.row, cell.col]), cell])), [matrix]);

  // Compute min/max to normalize colors
  const values = matrix.map((c) => c.value);
  const maxVal = Math.max(...values, 1);
  const minVal = Math.min(...values, 0);

  const getCellData = (row: string, col: string) => cells.get(JSON.stringify([row, col]));

  // Color generator based on mode
  const getCellColor = (val: number) => {
    if (val === 0) return "bg-slate-100 text-slate-400";
    const ratio = Math.min(1, Math.max(0, (val - minVal) / (maxVal - minVal || 1)));

    if (mode === "profitability") {
      // High value = green/fast, Low value = red/dead
      if (ratio > 0.75) return "bg-emerald-600 text-white";
      if (ratio > 0.5) return "bg-emerald-400 text-emerald-950";
      if (ratio > 0.25) return "bg-amber-300 text-amber-950";
      return "bg-rose-500 text-white";
    }

    // Density mode: Navy blue gradient
    if (ratio > 0.75) return "bg-brand-navy text-white font-bold";
    if (ratio > 0.5) return "bg-brand-royal-blue text-white";
    if (ratio > 0.25) return "bg-blue-300 text-blue-950";
    return "bg-blue-100 text-blue-900";
  };

  return (
    <div className="w-full rounded-xl border border-outline-variant/30 bg-surface-white p-5 shadow-elevation-1">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
        <div>
          <h3 className="font-heading text-[14px] leading-5 font-semibold text-on-surface">
            {title}
          </h3>
          {subtitle && (
          <p className="mt-1 font-body text-sm text-text-grey">{subtitle}</p>
          )}
        </div>

        {/* Legend */}
        <div className="flex items-center gap-3 text-xs font-medium text-text-grey">
          <span>Low ({minVal})</span>
          <div className="flex h-3 w-28 overflow-hidden rounded">
            {mode === "profitability" ? (
              <>
                <div className="flex-1 bg-rose-500" />
                <div className="flex-1 bg-amber-300" />
                <div className="flex-1 bg-emerald-400" />
                <div className="flex-1 bg-emerald-600" />
              </>
            ) : (
              <>
                <div className="flex-1 bg-blue-100" />
                <div className="flex-1 bg-blue-300" />
                <div className="flex-1 bg-brand-royal-blue" />
                <div className="flex-1 bg-brand-navy" />
              </>
            )}
          </div>
          <span>High ({maxVal})</span>
        </div>
      </div>

      {/* 2D Grid Table */}
      {rows.length === 0 || columns.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-10 text-center font-body text-sm text-text-grey">
          No live location data is available for this analysis.
        </div>
      ) : <div className="relative overflow-x-auto">
        <table className="w-full border-collapse text-center">
          <thead>
            <tr>
              <th className="p-2 text-left font-label text-xs font-semibold text-text-grey">
                Location
              </th>
              {columns.map((col) => (
                <th
                  key={col}
                  scope="col"
                  className="p-2 font-mono text-xs font-medium text-text-grey"
                >
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row} className="border-t border-slate-100">
                <th scope="row" className="p-2 text-left font-label text-sm font-semibold text-on-surface whitespace-nowrap">
                  {row}
                </th>
                {columns.map((col) => {
                  const cell = getCellData(row, col);
                  if (!cell) return <td key={col} className="p-1 text-text-grey" aria-label="No data">—</td>;
                  const selected = selectedCell?.row === row && selectedCell?.col === col;
                  return (
                    <td key={`${row}-${col}`} className="p-1">
                      <button
                        type="button"
                        aria-label={`${row}, ${col}: ${valueFormatter(cell.value)} ${unit}`}
                        aria-pressed={selected}
                        onFocus={() => setFocusedCell(cell)}
                        onBlur={() => setFocusedCell(null)}
                        onClick={() => setSelectedCell(selected ? null : cell)}
                        className={`h-11 w-full min-w-12 rounded-lg flex items-center justify-center font-mono text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy hover:ring-2 hover:ring-brand-navy ${selected ? "ring-2 ring-brand-navy" : ""} ${getCellColor(
                          cell.value
                        )}`}
                      >
                        {valueFormatter(cell.value)}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>}

      <div className="mt-3 flex min-h-10 items-center border-t border-border pt-3 text-sm" aria-live="polite">
        {activeCell ? (
          <p className="text-brand-navy font-semibold">
            {activeCell.row} · {activeCell.col}:{" "}
            <span className="text-on-surface font-normal">
              {valueFormatter(activeCell.value)} {unit} {activeCell.meta ? `(${activeCell.meta})` : ""}
            </span>
          </p>
        ) : (
          <p className="text-text-grey">Select a location cell to view its details.</p>
        )}
      </div>
    </div>
  );
}

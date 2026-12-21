"use client";

import React from "react";
import {
  ResponsiveContainer,
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  ZAxis,
  Tooltip,
  CartesianGrid,
  ReferenceLine,
} from "recharts";

export type ScatterPlotDatum = {
  id: string;
  name: string;
  code: string;
  xTurnover: number; // Turnover Velocity
  yGrossMarginPct: number; // Gross Margin %
  volume: number; // For bubble size
  category?: string;
};

export type ScatterPlotProps = {
  data: ScatterPlotDatum[];
  title?: string;
  xLabel?: string;
  yLabel?: string;
  medianX?: number;
  medianY?: number;
  height?: number;
};

export function ScatterPlot({
  data,
  title = "Product Matrix: Stars & Dogs",
  xLabel = "Turnover Velocity (Turns / Year)",
  yLabel = "Gross Margin (%)",
  medianX = 5,
  medianY = 25,
  height = 360,
}: ScatterPlotProps) {
  return (
    <div className="w-full rounded-xl border border-outline-variant/30 bg-surface-white p-5 shadow-elevation-1">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-heading text-[14px] leading-5 font-semibold text-on-surface">
            {title}
          </h3>
          <p className="mt-1 font-body text-sm text-text-grey">
            Quadrants: Top-Right = <span className="font-semibold text-status-available">Stars</span> (High Margin, High Velocity), Top-Left = <span className="font-semibold text-brand-royal-blue">Question Marks</span>, Bottom-Right = <span className="font-semibold text-amber-600">Cash Cows</span>, Bottom-Left = <span className="font-semibold text-status-held">Dogs</span>.
          </p>
        </div>
      </div>

      {data.length === 0 ? (
        <div className="flex items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-10 text-center font-body text-sm text-text-grey">
          No live trading item data is available for this matrix.
        </div>
      ) : <div style={{ width: "100%", height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 20, right: 30, bottom: 20, left: 10 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" strokeOpacity={0.7} />
            <XAxis
              type="number"
              dataKey="xTurnover"
              name="Turnover Rate"
              tick={{ fill: "#64748B", fontSize: 12, fontFamily: "Roboto Mono, monospace" }}
              unit="x"
              label={{
                value: xLabel,
                position: "insideBottom",
                offset: -10,
                fill: "#64748B",
                fontSize: 12,
                fontFamily: "Epilogue, sans-serif",
              }}
            />
            <YAxis
              type="number"
              dataKey="yGrossMarginPct"
              name="Gross Margin"
              tick={{ fill: "#64748B", fontSize: 12, fontFamily: "Roboto Mono, monospace" }}
              unit="%"
              label={{
                value: yLabel,
                angle: -90,
                position: "insideLeft",
                fill: "#64748B",
                fontSize: 12,
                fontFamily: "Epilogue, sans-serif",
              }}
            />
            <ZAxis type="number" dataKey="volume" range={[60, 400]} name="Volume" />
            
            {/* Quadrant Dividers */}
            <ReferenceLine x={medianX} stroke="#94A3B8" strokeDasharray="4 4" />
            <ReferenceLine y={medianY} stroke="#94A3B8" strokeDasharray="4 4" />

            <Tooltip
              cursor={{ strokeDasharray: "3 3" }}
              content={({ active, payload }) => {
                if (active && payload && payload.length) {
                  const d = payload[0].payload as ScatterPlotDatum;
                  return (
                    <div className="rounded-lg border border-outline-variant/50 bg-white p-3 shadow-md font-sans text-xs">
                      <p className="font-bold text-on-surface font-mono">{d.code}</p>
                      <p className="text-text-grey">{d.name}</p>
                      <div className="mt-2 space-y-1 border-t border-slate-100 pt-1.5 font-mono">
                        <p className="text-brand-navy">Turnover: <span className="font-semibold">{d.xTurnover}x</span></p>
                        <p className="text-brand-navy">Margin: <span className="font-semibold">{d.yGrossMarginPct}%</span></p>
                        <p className="text-text-grey">Volume: {d.volume.toLocaleString()} units</p>
                      </div>
                    </div>
                  );
                }
                return null;
              }}
            />

            <Scatter
              name="Items"
              data={data}
              fill="#2E4094"
              shape="circle"
              isAnimationActive={false}
            />
          </ScatterChart>
        </ResponsiveContainer>
      </div>}
      {data.length > 0 && <details className="mt-3 border-t border-border pt-3 text-sm text-text-grey">
        <summary className="cursor-pointer font-semibold text-brand-navy">View item data</summary>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left">
            <caption className="sr-only">{title}</caption>
            <thead><tr><th scope="col">Item</th><th scope="col" className="text-right">Turnover</th><th scope="col" className="text-right">Margin</th><th scope="col" className="text-right">Volume</th></tr></thead>
            <tbody>{data.map((item) => <tr key={item.id} className="border-t border-border">
              <th scope="row" className="py-2 pr-3 font-medium text-on-surface">{item.code} · {item.name}</th>
              <td className="text-right tabular-nums">{item.xTurnover}×</td>
              <td className="text-right tabular-nums">{item.yGrossMarginPct}%</td>
              <td className="text-right tabular-nums">{item.volume.toLocaleString()}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </details>}
    </div>
  );
}

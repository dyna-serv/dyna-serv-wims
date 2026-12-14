"use client";

import React from "react";
import {
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import type { LocationOccupancyDatum } from "./types";

interface LocationOccupancyChartProps {
  initialData?: LocationOccupancyDatum[];
  format?: "bar" | "donut";
  title?: string;
}

export function LocationOccupancyChart({ initialData, format = "donut", title = "Warehouse Occupancy" }: LocationOccupancyChartProps) {
  const defaultOccupancy: LocationOccupancyDatum[] = [];

  const data = initialData && initialData.length > 0 ? initialData : defaultOccupancy;
  const chartData = data.map((entry) => ({
    ...entry,
    chartValue: entry.chartValue ?? entry.value,
  }));
  const totalCbmUsed = data.reduce((sum, d) => sum + d.cbmUsed, 0);
  const totalCbmCapacity = data.reduce((sum, d) => sum + (d.cbmTotal || 0), 0);
  const overallPct = totalCbmCapacity > 0 ? Math.round((totalCbmUsed / totalCbmCapacity) * 100) : 0;
  const overallPctLabel = overallPct === 0 && totalCbmUsed > 0 ? "<1" : overallPct.toString();

  return (
    <div className="flex h-full min-w-0 flex-col rounded-2xl border border-border bg-surface-white p-4 shadow-elevation-1">
      {/* Header */}
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-3">
          <div>
            <h2 className="font-body text-[16px] leading-5 font-semibold text-on-surface">
              {title}
            </h2>
            <p className="mt-1 font-body text-[14px] leading-5 text-text-grey">
              Storage allocation by warehouse zone
            </p>
          </div>
          <span className="w-max max-w-full whitespace-nowrap rounded-full border border-border bg-background px-3 py-1 font-body text-[12px] leading-4 font-semibold tabular-nums text-brand-navy">
            {totalCbmUsed.toLocaleString()} / {totalCbmCapacity.toLocaleString()} m³
          </span>
        </div>

        {/* Donut Chart with Center Metric */}
        <div className="relative mt-2 flex min-h-44 w-full flex-1 items-center justify-center">
          {data.length === 0 ? (
            <div className="flex h-full min-h-44 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 text-center font-body text-sm text-text-grey">
              No live location capacity data is available.
            </div>
          ) : (
          <ResponsiveContainer width="100%" height="100%">
            {format === "bar" ? <BarChart data={chartData} margin={{ top: 8, right: 12, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
              <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: "var(--color-text-grey)", fontSize: 12, fontFamily: "Inter, Arial, sans-serif" }} />
              <YAxis axisLine={false} tickLine={false} tick={{ fill: "var(--color-text-grey)", fontSize: 12, fontFamily: "Inter, Arial, sans-serif" }} />
              <Tooltip />
              <Bar dataKey="chartValue" name="Allocated capacity" fill="var(--color-primary)" radius={[4, 4, 0, 0]} />
            </BarChart> : <PieChart>
              <Pie
                data={chartData}
                cx="50%"
                cy="50%"
                innerRadius={50}
                outerRadius={70}
                paddingAngle={3}
                dataKey="chartValue"
              >
                {data.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={entry.color} stroke="#FFFFFF" strokeWidth={2} />
                ))}
              </Pie>
              <Tooltip
                content={({ active, payload }) => {
                  if (active && payload && payload.length) {
                    const d = payload[0].payload;
                    const occupancyPct = d.cbmTotal > 0
                      ? ((d.cbmUsed / d.cbmTotal) * 100).toFixed(2)
                      : "0.00";
                    return (
                      <div className="rounded-xl border border-border bg-surface-white p-3 shadow-elevation-2 font-body text-[14px] leading-5">
                        <p className="font-bold text-slate-900 mb-1">{d.name}</p>
                        <div className="space-y-0.5">
                          <p className="text-brand-navy font-bold">{occupancyPct}% of capacity</p>
                          <p className="text-text-grey">{d.cbmUsed} m³ allocated</p>
                        </div>
                      </div>
                    );
                  }
                  return null;
                }}
              />
            </PieChart>}
          </ResponsiveContainer>
          )}

          {/* Center Metric — only overlay the donut when chart data exists. */}
          {format === "donut" && data.length > 0 && (
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="font-body text-[24px] leading-7 font-semibold tabular-nums text-brand-navy">
                {overallPctLabel}%
              </span>
                <span className="mt-1 text-[12px] leading-4 font-label font-semibold uppercase text-text-grey">
                UTILIZED
              </span>
            </div>
          )}
        </div>
      </div>

    </div>
  );
}

"use client";

import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "@/components/analytics/chart-primitives";
import type { LocationOccupancyDatum } from "./types";

interface LocationOccupancyChartProps {
  initialData?: LocationOccupancyDatum[];
  format?: "bar" | "donut";
  title?: string;
}

export function LocationOccupancyChart({ initialData = [], format = "donut", title = "Warehouse Occupancy" }: LocationOccupancyChartProps) {
  const totalUsed = initialData.reduce((sum, zone) => sum + zone.cbmUsed, 0);
  const totalCapacity = initialData.reduce((sum, zone) => sum + zone.cbmTotal, 0);
  const percentage = totalCapacity > 0 ? (totalUsed / totalCapacity) * 100 : null;
  const percentageLabel = percentage === null ? "—" : percentage > 0 && percentage < 1 ? "<1%" : `${Math.round(percentage)}%`;
  const sorted = [...initialData].sort((a, b) => b.cbmUsed - a.cbmUsed || a.name.localeCompare(b.name));
  const positive = sorted.filter((zone) => zone.cbmUsed > 0);
  const top = positive.slice(0, 5);
  // The ring represents capacity. Zone volumes are listed separately so a
  // nearly empty warehouse never appears full.
  const slices = totalCapacity > 0 ? [
    { name: "Allocated", volume: totalUsed, color: "var(--color-brand-navy)" },
    { name: "Available", volume: Math.max(0, totalCapacity - totalUsed), color: "var(--color-surface-light-grey)" },
  ].filter((slice) => slice.volume > 0) : [];
  const number = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 2 });

  return <section className="flex h-full min-w-0 flex-col rounded-xl border border-border bg-surface-white p-4 shadow-elevation-1">
    <div className="flex min-w-0 flex-wrap items-start justify-between gap-2 border-b border-border pb-3">
      <div className="min-w-0">
        <h2 className="text-[16px] font-semibold leading-5 text-on-surface">{title}</h2>
        <p className="mt-1 text-[14px] leading-5 text-text-grey">Storage allocation by warehouse zone</p>
      </div>
      <span className="rounded-full bg-surface-light-grey px-3 py-1 text-[12px] font-semibold tabular-nums text-brand-navy">
        {number(totalUsed)} / {number(totalCapacity)} m³
      </span>
    </div>
    {!initialData.length ? <p role="status" className="mt-4 flex min-h-36 flex-1 items-center justify-center rounded-lg bg-surface-light-grey px-4 text-center text-[14px] leading-5 text-text-grey">No live location capacity data is available.</p> :
      format === "bar" ? <div className="mt-3 h-[clamp(9rem,24vh,14rem)] min-h-36 min-w-0 flex-1">
        {positive.length ? <ResponsiveContainer width="100%" height="100%">
          <BarChart data={top} layout="vertical" margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid horizontal={false} stroke="var(--color-border)" />
            <XAxis type="number" tick={{ fontSize: 12 }} axisLine={false} tickLine={false} />
            <YAxis type="category" dataKey="name" width={76} tick={{ fontSize: 12 }} axisLine={false} tickLine={false} />
            <Tooltip formatter={(value) => [`${number(Number(value))} m³`, "Allocated volume"]} />
            <Bar isAnimationActive={false} dataKey="cbmUsed" fill="var(--color-primary)" radius={[0, 4, 4, 0]} maxBarSize={22} />
          </BarChart>
        </ResponsiveContainer> : <p className="py-8 text-center text-[14px] text-text-grey">No allocated volume in these zones.</p>}
      </div> : <div className="mt-3 flex min-w-0 flex-1 flex-wrap items-center gap-4">
        <div className="relative h-32 w-32 shrink-0">
          {slices.length ? <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie isAnimationActive={false} data={slices} dataKey="volume" nameKey="name" cx="50%" cy="50%" innerRadius={39} outerRadius={56}>
                {slices.map((slice) => <Cell key={slice.name} fill={slice.color} />)}
              </Pie>
              <Tooltip formatter={(value, name) => [`${number(Number(value))} m³`, String(name)]} />
            </PieChart>
          </ResponsiveContainer> : <div className="absolute inset-4 rounded-full border-[18px] border-surface-light-grey" />}
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-[20px] font-semibold leading-6 tabular-nums text-brand-navy">{percentageLabel}</span>
            <span className="text-[12px] font-medium text-text-grey">Utilized</span>
          </div>
        </div>
        <div className="min-w-0 flex-1 basis-36">
          <p className="mb-2 text-[12px] font-semibold leading-4 text-text-grey">Largest zone allocations</p>
          {top.length ? <ul aria-label="Largest zone allocations" className="space-y-1.5 text-[12px] leading-4 text-text-grey">
            {top.map((zone) => <li key={zone.name}>
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 break-words">{zone.name}</span>
                <span className="shrink-0 tabular-nums">{number(zone.cbmUsed)} m³</span>
              </div>
              <div aria-hidden="true" className="mt-1 h-1.5 rounded-full bg-surface-light-grey">
                <div className="h-full rounded-full bg-primary" style={{ width: `${(zone.cbmUsed / top[0].cbmUsed) * 100}%` }} />
              </div>
            </li>)}
          </ul> : <p className="text-[12px] text-text-grey">No allocated volume in these zones.</p>}
        </div>
      </div>}
    {initialData.length > 0 && <details className="mt-3 border-t border-border pt-2 text-[12px] text-text-grey">
      <summary className="cursor-pointer font-semibold text-brand-navy">All zones ({initialData.length})</summary>
      <ul className="mt-2 space-y-1">
        {sorted.map((zone) => <li key={zone.name} className="flex flex-wrap justify-between gap-2"><span>{zone.name}</span><span className="tabular-nums">{number(zone.cbmUsed)} / {number(zone.cbmTotal)} m³</span></li>)}
      </ul>
    </details>}
  </section>;
}

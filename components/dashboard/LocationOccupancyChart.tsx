"use client";

import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "@/components/analytics/chart-primitives";
import { ChartFrame } from "@/components/analytics/ChartFrame";
import { ChartState } from "@/components/analytics/ChartState";
import type { LocationOccupancyDatum } from "./types";

interface LocationOccupancyChartProps {
  initialData?: LocationOccupancyDatum[];
  format?: "bar" | "donut";
  title?: string;
  showCapacityProgress?: boolean;
}

export function LocationOccupancyChart({ initialData, format = "donut", title = "Warehouse Occupancy", showCapacityProgress = false }: LocationOccupancyChartProps) {
  const data = initialData ?? [];
  const totalUsed = data.reduce((sum, zone) => sum + zone.cbmUsed, 0);
  const totalCapacity = data.reduce((sum, zone) => sum + zone.cbmTotal, 0);
  const percentage = totalCapacity > 0 ? (totalUsed / totalCapacity) * 100 : null;
  const percentageLabel = percentage === null ? "—" : percentage > 0 && percentage < 1 ? "<1%" : `${Math.round(percentage)}%`;
  const sorted = [...data].sort((a, b) => b.cbmUsed - a.cbmUsed || a.name.localeCompare(b.name));
  const positive = sorted.filter((zone) => zone.cbmUsed > 0);
  const top = positive.slice(0, 5);
  // The ring represents capacity. Zone volumes are listed separately so a
  // nearly empty warehouse never appears full.
  const slices = totalCapacity > 0 ? [
    { name: showCapacityProgress ? "Used" : "Allocated", volume: showCapacityProgress ? Math.min(totalUsed, totalCapacity) : totalUsed, color: "var(--color-brand-navy)" },
    { name: "Available", volume: Math.max(0, totalCapacity - totalUsed), color: "var(--color-surface-light-grey)" },
  ].filter((slice) => slice.volume > 0) : [];
  const number = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 2 });
  const unit = showCapacityProgress ? "CBM" : "m³";
  const zoneCapacityLabel = (zone: LocationOccupancyDatum) => zone.cbmTotal > 0
    ? `${number(zone.cbmUsed)} / ${number(zone.cbmTotal)} ${unit}`
    : `${number(zone.cbmUsed)} ${unit} used · capacity not configured`;
  const zoneLocationLabel = (zone: LocationOccupancyDatum) => zone.configuredLocationCount
    ? `${zone.configuredLocationCount} configured · avg ${zone.averageLocationCapacityCbm?.toFixed(4)} CBM per location${zone.unconfiguredLocationCount ? ` · ${zone.unconfiguredLocationCount} without capacity` : ""}`
    : `${zone.unconfiguredLocationCount ?? 0} locations · capacity not configured`;

  return <ChartFrame title={title} description={showCapacityProgress ? "Zone totals add the configured CBM from each location. Average location capacity is shown for each zone." : "Allocated and remaining warehouse capacity by zone, shown in cubic meters."} action={
      <span className="rounded-full bg-surface-light-grey px-3 py-1 text-[12px] font-semibold tabular-nums text-brand-navy">
        {number(totalUsed)} / {number(totalCapacity)} {unit}
      </span>
    }>
    {initialData === undefined ? <ChartState kind="unavailable" title="Location capacity is unavailable" description="Refresh the dashboard to try again." /> : !data.length ? <ChartState kind="empty" title="No warehouse locations available" description="Add or activate warehouse locations to view capacity." /> : showCapacityProgress && totalCapacity <= 0 ? <ChartState kind="empty" title="No storage capacity configured" description="Add capacity to active storage locations to view warehouse utilization." /> :
      format === "bar" ? <div className="mt-3 h-[clamp(9rem,24vh,14rem)] min-h-36 min-w-0 flex-1">
        {positive.length ? <ResponsiveContainer width="100%" height="100%">
          <BarChart data={top} layout="vertical" margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid horizontal={false} stroke="var(--color-border)" />
            <XAxis type="number" tick={{ fontSize: 12 }} axisLine={false} tickLine={false} />
            <YAxis type="category" dataKey="name" width={76} tick={{ fontSize: 12 }} axisLine={false} tickLine={false} />
            <Tooltip formatter={(value) => [`${number(Number(value))} ${unit}`, "Allocated volume"]} />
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
            <Tooltip formatter={(value, name) => [`${number(Number(value))} ${unit}`, String(name)]} />
            </PieChart>
          </ResponsiveContainer> : <div className="absolute inset-4 rounded-full border-[18px] border-surface-light-grey" />}
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-[20px] font-semibold leading-6 tabular-nums text-brand-navy">{percentageLabel}</span>
            <span className="text-[12px] font-medium text-text-grey">Utilized</span>
          </div>
        </div>
        <div className="min-w-0 flex-1 basis-36">
          <p className="mb-2 text-[12px] font-semibold leading-4 text-text-grey">{showCapacityProgress ? "Rack capacity used" : "Largest zone allocations"}</p>
          {top.length ? <ul aria-label="Largest zone allocations" className="space-y-1.5 text-[12px] leading-4 text-text-grey">
            {top.map((zone) => <li key={zone.name}>
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 break-words">{zone.name}</span>
                <span className="shrink-0 tabular-nums">{showCapacityProgress ? zoneCapacityLabel(zone) : `${number(zone.cbmUsed)} m³`}</span>
              </div>
              {showCapacityProgress && <p className="mt-0.5 text-[11px] leading-4 text-text-secondary">{zoneLocationLabel(zone)}</p>}
              <div
                className="mt-1 h-1.5 rounded-full bg-surface-light-grey"
                role={showCapacityProgress && zone.cbmTotal > 0 ? "progressbar" : undefined}
                aria-label={showCapacityProgress && zone.cbmTotal > 0 ? `${zone.name} capacity used` : undefined}
                aria-valuemin={showCapacityProgress && zone.cbmTotal > 0 ? 0 : undefined}
                aria-valuemax={showCapacityProgress && zone.cbmTotal > 0 ? 100 : undefined}
                aria-valuenow={showCapacityProgress && zone.cbmTotal > 0 ? Math.min(100, Math.round((zone.cbmUsed / zone.cbmTotal) * 100)) : undefined}
                aria-valuetext={showCapacityProgress && zone.cbmTotal > 0 ? `${number(zone.cbmUsed)} of ${number(zone.cbmTotal)} CBM` : undefined}
                aria-hidden={!showCapacityProgress || zone.cbmTotal <= 0 ? true : undefined}
              >
                <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, showCapacityProgress ? (zone.cbmTotal > 0 ? (zone.cbmUsed / zone.cbmTotal) * 100 : 0) : (zone.cbmUsed / Math.max(top[0].cbmUsed, 1)) * 100)}%` }} />
              </div>
            </li>)}
          </ul> : <p className="text-[12px] text-text-grey">No allocated volume in these zones.</p>}
        </div>
      </div>}
    {showCapacityProgress && data.length > 0 && totalCapacity > 0 && <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] leading-4 text-text-secondary" aria-label="Warehouse capacity chart legend">
      <span className="flex items-center gap-1.5"><i aria-hidden="true" className="h-2.5 w-2.5 rounded-sm bg-brand-navy" />Used {number(totalUsed)} {unit}</span>
      <span className="flex items-center gap-1.5"><i aria-hidden="true" className="h-2.5 w-2.5 rounded-sm bg-surface-light-grey ring-1 ring-border" />Available {number(Math.max(0, totalCapacity - totalUsed))} {unit}</span>
    </div>}
    {data.length > 0 && <details className="mt-3 border-t border-border pt-2 text-[12px] text-text-grey">
      <summary className="cursor-pointer font-semibold text-brand-navy">{showCapacityProgress ? `All racks (${data.length})` : `All zones (${data.length})`}</summary>
      {showCapacityProgress ? <ul className="mt-2 space-y-2">
        {sorted.map((zone) => {
          const zonePct = zone.cbmTotal > 0 ? Math.min(100, Math.round((zone.cbmUsed / zone.cbmTotal) * 100)) : 0;
          return <li key={zone.name}>
            <div className="flex flex-wrap justify-between gap-2"><span>{zone.name}</span><span className="tabular-nums">{zoneCapacityLabel(zone)}</span></div>
            <p className="mt-0.5 text-[11px] leading-4 text-text-secondary">{zoneLocationLabel(zone)}</p>
          {zone.cbmTotal > 0 ? <div className="mt-1 h-1.5 rounded-full bg-surface-light-grey" role="progressbar" aria-label={`${zone.name} capacity used`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={zonePct} aria-valuetext={`${number(zone.cbmUsed)} of ${number(zone.cbmTotal)} CBM`}>
              <div className="h-full rounded-full bg-primary" style={{ width: `${zonePct}%` }} />
            </div> : null}
          </li>;
        })}
      </ul> : <ul className="mt-2 space-y-1">
        {sorted.map((zone) => <li key={zone.name} className="flex flex-wrap justify-between gap-2"><span>{zone.name}</span><span className="tabular-nums">{number(zone.cbmUsed)} / {number(zone.cbmTotal)} m³</span></li>)}
      </ul>}
    </details>}
  </ChartFrame>;
}

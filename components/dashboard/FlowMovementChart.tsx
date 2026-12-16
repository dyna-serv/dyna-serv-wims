"use client";

import { useState } from "react";
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "@/components/analytics/chart-primitives";
import type { FlowTypeFilter, MonthlyFlowDatum } from "./types";

interface FlowMovementChartProps {
  initialData?: Record<string, MonthlyFlowDatum[]>;
  format?: "bar" | "line" | "area";
  title?: string;
}

const flowTabs: Array<{ key: FlowTypeFilter; label: string }> = [
  { key: "all", label: "All Flows" },
  { key: "vmi", label: "VMI" },
  { key: "trading", label: "Trading" },
  { key: "supplies", label: "Supplies" },
];
const tick = { fill: "var(--color-text-grey)", fontSize: 12 };
const margin = { top: 12, right: 16, left: 0, bottom: 0 };

export function FlowMovementChart({ initialData, format = "line", title = "Monthly Flow Movement" }: FlowMovementChartProps) {
  const [activeFlow, setActiveFlow] = useState<FlowTypeFilter>("all");
  const data = initialData?.[activeFlow] ?? [];
  const totals = data.reduce(
    (sum, row) => ({ inbound: sum.inbound + row.inbound, outbound: sum.outbound + row.outbound }),
    { inbound: 0, outbound: 0 },
  );
  const number = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 1 });
  // A single period has no line segment. Columns make its values visible.
  const displayFormat = data.length === 1 ? "bar" : format;
  const axes = <>
    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
    <XAxis dataKey="month" axisLine={false} tickLine={false} tick={tick} minTickGap={20} />
    <YAxis domain={[0, "auto"]} axisLine={false} tickLine={false} tick={tick} width={48} />
    <Tooltip contentStyle={{ borderRadius: 8, border: "1px solid var(--color-border)", fontSize: 14 }} />
  </>;

  return <section className="flex h-full min-w-0 flex-col rounded-xl border border-border bg-surface-white p-4 shadow-elevation-1">
    <div className="flex min-w-0 flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
      <div className="min-w-0">
        <h2 className="text-[16px] font-semibold leading-5 text-on-surface">{title}</h2>
        <p className="mt-1 text-[14px] leading-5 text-text-grey">Inbound and outbound volumes from the live movement ledger</p>
      </div>
      <div role="group" aria-label="Inventory model" className="flex max-w-full flex-wrap gap-1 rounded-xl bg-surface-light-grey p-1">
        {flowTabs.map(({ key, label }) => <button key={key} type="button" aria-pressed={activeFlow === key}
          onClick={() => setActiveFlow(key)}
          className={`min-h-11 rounded-lg px-3 text-[14px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary sm:min-h-9 ${activeFlow === key ? "bg-surface-white text-brand-navy" : "text-text-grey hover:text-on-surface"}`}>
          {label}
        </button>)}
      </div>
    </div>
    <ul className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2" aria-label="Chart series totals for selected periods">
      {([
        ["Inbound Receiving", totals.inbound, "bg-brand-navy"],
        ["Outbound Dispatch", totals.outbound, "bg-primary"],
      ] as const).map(([label, value, color]) => <li key={label} className="min-w-0">
        <p className="flex items-center gap-2 text-[14px] leading-5 text-text-grey">
          <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-sm ${color}`} />
          {label}
        </p>
        <p className="mt-1 text-[24px] font-semibold leading-8 tabular-nums text-brand-navy">{data.length ? number.format(value) : "—"}</p>
      </li>)}
    </ul>
    <div className="mt-3 h-[clamp(9rem,24vh,14rem)] min-h-36 min-w-0 flex-1">
      {!data.length ? <p role="status" className="flex h-full min-h-36 items-center justify-center rounded-lg bg-surface-light-grey px-4 text-center text-[14px] leading-5 text-text-grey">No live movement data is available for this period.</p> :
        <ResponsiveContainer width="100%" height="100%">
          {displayFormat === "line" ? <LineChart data={data} margin={margin}>
            {axes}
            <Line isAnimationActive={false} type="linear" dataKey="inbound" name="Inbound Receiving" stroke="var(--color-brand-navy)" strokeWidth={2.5} dot={{ r: 3 }} />
            <Line isAnimationActive={false} type="linear" dataKey="outbound" name="Outbound Dispatch" stroke="var(--color-primary)" strokeWidth={2.5} strokeDasharray="5 3" dot={{ r: 3 }} />
          </LineChart> : displayFormat === "area" ? <AreaChart data={data} margin={margin}>
            {axes}
            <Area isAnimationActive={false} type="linear" dataKey="inbound" name="Inbound Receiving" stroke="var(--color-brand-navy)" fill="var(--color-brand-navy)" fillOpacity={0.16} strokeWidth={2.5} />
            <Area isAnimationActive={false} type="linear" dataKey="outbound" name="Outbound Dispatch" stroke="var(--color-primary)" fill="var(--color-primary)" fillOpacity={0.14} strokeWidth={2.5} />
          </AreaChart> : <BarChart data={data} margin={margin}>
            {axes}
            <Bar isAnimationActive={false} dataKey="inbound" name="Inbound Receiving" fill="var(--color-brand-navy)" radius={[4, 4, 0, 0]} maxBarSize={32} />
            <Bar isAnimationActive={false} dataKey="outbound" name="Outbound Dispatch" fill="var(--color-primary)" radius={[4, 4, 0, 0]} maxBarSize={32} />
          </BarChart>}
        </ResponsiveContainer>}
    </div>
    {data.length > 0 && <table className="sr-only"><caption>{title}</caption><thead><tr><th>Month</th><th>Inbound Receiving</th><th>Outbound Dispatch</th></tr></thead>
      <tbody>{data.map((row) => <tr key={row.month}><td>{row.month}</td><td>{row.inbound}</td><td>{row.outbound}</td></tr>)}</tbody></table>}
  </section>;
}

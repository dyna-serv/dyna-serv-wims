"use client";

import { useState } from "react";
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, Line, LineChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "@/components/analytics/chart-primitives";
import { ChartFrame } from "@/components/analytics/ChartFrame";
import { ChartState } from "@/components/analytics/ChartState";
import type { FlowTypeFilter, MonthlyFlowDatum } from "./types";
import { useReducedMotion } from "@/components/analytics/useReducedMotion";
import type { MovementPeriodComparison, PeriodComparison } from "@/components/analytics/types";

interface FlowMovementChartProps {
  initialData?: Record<string, MonthlyFlowDatum[]>;
  format?: "bar" | "line" | "area";
  title?: string;
  comparison?: MovementPeriodComparison;
}

const flowTabs: Array<{ key: FlowTypeFilter; label: string }> = [
  { key: "all", label: "All Flows" },
  { key: "vmi", label: "VMI" },
  { key: "trading", label: "Trading" },
  { key: "supplies", label: "Supplies" },
];
const tick = { fill: "var(--color-text-grey)", fontSize: 12 };
const margin = { top: 12, right: 16, left: 0, bottom: 0 };

export function FlowMovementChart({ initialData, format = "line", title = "Monthly Flow Movement", comparison }: FlowMovementChartProps) {
  const [activeFlow, setActiveFlow] = useState<FlowTypeFilter>("all");
  const reducedMotion = useReducedMotion();
  const data = initialData?.[activeFlow] ?? [];
  const periodComparison = comparison?.[activeFlow];
  const totals = data.reduce(
    (sum, row) => ({ inbound: sum.inbound + row.inbound, outbound: sum.outbound + row.outbound }),
    { inbound: 0, outbound: 0 },
  );
  const number = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 1 });
  const comparisonCopy = (value: PeriodComparison) => {
    if (value.current === 0 && value.previous === 0) return "No movement in either period";
    if (value.percentChange === null) return "No activity in the previous 7 days";
    const sign = value.percentChange > 0 ? "+" : value.percentChange < 0 ? "−" : "";
    return `${sign}${number.format(Math.abs(value.percentChange))}% vs previous 7 days`;
  };
  const comparisonClass = (value: PeriodComparison) => value.percentChange === null || value.percentChange === 0
    ? "text-text-grey"
    : value.percentChange > 0 ? "text-status-available" : "text-status-held";
  // A single period has no line segment. Columns make its values visible.
  const displayFormat = data.length === 1 ? "bar" : format;
  const axes = <>
    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
    <XAxis dataKey="month" axisLine={false} tickLine={false} tick={tick} minTickGap={20} />
    <YAxis domain={[0, "auto"]} axisLine={false} tickLine={false} tick={tick} width={48} />
    <Tooltip contentStyle={{ borderRadius: 8, border: "1px solid var(--color-border)", fontSize: 14 }} />
  </>;

  return <ChartFrame title={title} description="Inbound and outbound movement quantities from the live ledger, grouped by month." action={
      <div role="group" aria-label="Inventory model" className="flex max-w-full flex-wrap gap-1 rounded-xl bg-surface-light-grey p-1">
        {flowTabs.map(({ key, label }) => <button key={key} type="button" aria-pressed={activeFlow === key}
          onClick={() => setActiveFlow(key)}
          className={`min-h-11 rounded-lg px-3 text-[14px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${activeFlow === key ? "bg-surface-white text-brand-navy" : "text-text-grey hover:text-on-surface"}`}>
          {label}
        </button>)}
      </div>
    }>
    {periodComparison && <dl className="mt-3 grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[2fr_1fr_1fr]" aria-label="Movement compared with the previous seven days">
      <div className="min-w-0 rounded-lg bg-surface-light-grey px-3 py-3">
        <dt className="text-[14px] leading-5 font-medium text-text-grey">Total moved · last 7 days</dt>
        <dd className="mt-1 text-[32px] leading-9 font-semibold tabular-nums text-brand-navy">{number.format(periodComparison.total.current)}</dd>
        <dd className={`mt-1 text-[14px] leading-5 font-semibold ${comparisonClass(periodComparison.total)}`}>{comparisonCopy(periodComparison.total)}</dd>
      </div>
      {([['Inbound receiving', periodComparison.inbound, totals.inbound, 'bg-brand-navy'], ['Outbound dispatch', periodComparison.outbound, totals.outbound, 'bg-primary']] as const).map(([label, summary, chartValue, color]) => <div key={label} className="min-w-0 rounded-lg border border-border bg-surface-white px-3 py-3">
        <dt className="flex items-center gap-2 text-[14px] leading-5 font-medium text-text-grey"><span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-sm ${color}`} />{label} · 7 days</dt>
        <dd className="mt-1 text-[20px] leading-6 font-semibold tabular-nums text-on-surface">{number.format(summary.current)}</dd>
        <dd className={`mt-1 text-[12px] leading-4 font-medium ${comparisonClass(summary)}`}>{comparisonCopy(summary)}</dd>
        <dd className="sr-only">Selected chart range: {number.format(chartValue)}</dd>
      </div>)}
    </dl>}
    <div className="mt-3 h-[clamp(9rem,24vh,14rem)] min-h-36 min-w-0 flex-1">
      {initialData === undefined ? <ChartState kind="unavailable" title="Movement data is unavailable" description="Refresh the dashboard to try again." /> : !data.length ? <ChartState kind="empty" title="No movement data for this period" description="No movements match the selected inventory model and period." /> :
        <ResponsiveContainer width="100%" height="100%">
          {displayFormat === "line" ? <LineChart data={data} margin={margin}>
            {axes}
            <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
            <Line isAnimationActive={!reducedMotion} animationDuration={400} type="linear" dataKey="inbound" name="Inbound Receiving" stroke="var(--color-brand-navy)" strokeWidth={2.5} dot={{ r: 3 }} />
            <Line isAnimationActive={!reducedMotion} animationDuration={400} type="linear" dataKey="outbound" name="Outbound Dispatch" stroke="var(--color-primary)" strokeWidth={2.5} strokeDasharray="5 3" dot={{ r: 3 }} />
          </LineChart> : displayFormat === "area" ? <AreaChart data={data} margin={margin}>
            {axes}
            <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
            <Area isAnimationActive={!reducedMotion} animationDuration={400} type="linear" dataKey="inbound" name="Inbound Receiving" stroke="var(--color-brand-navy)" fill="var(--color-brand-navy)" fillOpacity={0.16} strokeWidth={2.5} />
            <Area isAnimationActive={!reducedMotion} animationDuration={400} type="linear" dataKey="outbound" name="Outbound Dispatch" stroke="var(--color-primary)" fill="var(--color-primary)" fillOpacity={0.14} strokeWidth={2.5} />
          </AreaChart> : <BarChart data={data} margin={margin}>
            {axes}
            <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
            <Bar isAnimationActive={!reducedMotion} animationDuration={400} dataKey="inbound" name="Inbound Receiving" fill="var(--color-brand-navy)" radius={[4, 4, 0, 0]} maxBarSize={32} />
            <Bar isAnimationActive={!reducedMotion} animationDuration={400} dataKey="outbound" name="Outbound Dispatch" fill="var(--color-primary)" radius={[4, 4, 0, 0]} maxBarSize={32} />
          </BarChart>}
        </ResponsiveContainer>}
    </div>
    {data.length > 0 && <table className="sr-only"><caption>{title}</caption><thead><tr><th>Month</th><th>Inbound Receiving</th><th>Outbound Dispatch</th></tr></thead>
      <tbody>{data.map((row) => <tr key={row.month}><td>{row.month}</td><td>{row.inbound}</td><td>{row.outbound}</td></tr>)}</tbody></table>}
  </ChartFrame>;
}

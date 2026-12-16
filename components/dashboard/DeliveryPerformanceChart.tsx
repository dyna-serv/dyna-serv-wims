"use client";

import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { DeliveryPerformanceDatum, DeliveryPerformanceMiniMetrics } from "./types";

interface Props {
  title?: string;
  unavailable?: boolean;
  initialData?: { chartData: DeliveryPerformanceDatum[]; miniMetrics: DeliveryPerformanceMiniMetrics };
}

export function DeliveryPerformanceChart({ initialData, unavailable = false, title = "Delivery Conformance" }: Props) {
  const data = initialData?.chartData ?? [];
  const target = initialData?.miniMetrics.slaTargetPct ?? 98;
  const latest = data.at(-1);
  return <section className="flex h-full min-w-0 flex-col rounded-xl border border-border bg-surface-white p-4 shadow-elevation-1">
    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-3">
      <div>
        <h2 className="text-[16px] leading-5 font-semibold text-on-surface">{title}</h2>
        <p className="mt-1 text-[14px] leading-5 text-text-grey">Dispatched pick lists with a recorded receipt, grouped by creation date</p>
      </div>
      <span className="text-[20px] font-semibold leading-6 tabular-nums text-brand-navy">{latest ? `${latest.conformanceRate}%` : "—"}</span>
    </div>
    {unavailable || !data.length ? <p role="status" className="mt-4 flex min-h-36 flex-1 items-center justify-center rounded-lg bg-surface-light-grey px-4 text-center text-[14px] leading-5 text-text-grey">
      {unavailable ? "Delivery conformance is unavailable. Refresh the dashboard to try again." : "No dispatched pick lists match this period."}
    </p> : <>
      <div className="mt-4 h-[clamp(9rem,24vh,14rem)] min-h-36 min-w-0 flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 12, right: 16, left: -16, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--color-border)" />
            <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fontSize: 12 }} />
            <YAxis domain={[0, 100]} axisLine={false} tickLine={false} tick={{ fontSize: 12 }} tickFormatter={(value) => `${value}%`} />
            <Tooltip formatter={(value) => `${value}%`} />
            <ReferenceLine y={target} stroke="var(--color-text-grey)" strokeDasharray="4 4" />
            <Line isAnimationActive={false} type="monotone" dataKey="conformanceRate" name="Receipt conformance" stroke="var(--color-brand-navy)" strokeWidth={2.5} dot={{ r: 3 }} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-2 text-[12px] leading-4 text-text-grey">Receipt conformance · Target {target}%</p>
      <table className="sr-only"><caption>{title}</caption><thead><tr><th>Month</th><th>Receipt conformance</th></tr></thead><tbody>{data.map((row) => <tr key={row.month}><td>{row.month}</td><td>{row.conformanceRate}%</td></tr>)}</tbody></table>
    </>}
  </section>;
}

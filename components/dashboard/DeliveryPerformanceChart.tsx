"use client";

import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChartFrame } from "@/components/analytics/ChartFrame";
import { ChartState } from "@/components/analytics/ChartState";
import type { DeliveryPerformanceDatum, DeliveryPerformanceMiniMetrics } from "./types";

interface Props {
  title?: string;
  unavailable?: boolean;
  initialData?: { chartData: DeliveryPerformanceDatum[]; miniMetrics: DeliveryPerformanceMiniMetrics };
}

export function DeliveryPerformanceChart({ initialData, unavailable = false, title = "Receipt Conformance" }: Props) {
  const data = initialData?.chartData ?? [];
  const target = initialData?.miniMetrics.slaTargetPct ?? 98;
  const latest = data.at(-1);
  return <ChartFrame title={title} description="Share of dispatched pick lists with a recorded receipt, grouped by creation date. This does not measure delivery timing." action={
      <span className="text-[20px] font-semibold leading-6 tabular-nums text-brand-navy">{latest ? `${latest.conformanceRate}%` : "—"}</span>
    } legend={<ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-text-secondary">
      <li className="flex items-center gap-2"><span className="h-0.5 w-5 bg-brand-navy" aria-hidden="true" />Receipt conformance</li>
      <li className="flex items-center gap-2"><span className="w-5 border-t border-dashed border-text-secondary" aria-hidden="true" />Reference target {target}%</li>
    </ul>} className="flex h-full flex-col">
    {unavailable ? <ChartState kind="unavailable" title="Receipt conformance is unavailable" description="Refresh the dashboard to try again." /> : !data.length ? <ChartState kind="empty" title="No receipt activity for this period" description="No dispatched pick lists match the selected period." /> : <>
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
      <table className="sr-only"><caption>{title}</caption><thead><tr><th>Month</th><th>Receipt conformance</th></tr></thead><tbody>{data.map((row) => <tr key={row.month}><td>{row.month}</td><td>{row.conformanceRate}%</td></tr>)}</tbody></table>
    </>}
  </ChartFrame>;
}

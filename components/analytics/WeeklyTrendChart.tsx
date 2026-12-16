"use client";

import {
  Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "@/components/analytics/chart-primitives";

export type WeeklyTrendDatum = { period: string; qty: number; cbm: number };

export function WeeklyTrendChart({ data, format = "line" }: { data: WeeklyTrendDatum[]; format?: "line" | "bar" }) {
  const tick = { fill: "var(--color-text-grey)", fontSize: 12 };
  const axes = <>
    <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
    <XAxis dataKey="period" axisLine={false} tickLine={false} tick={tick} minTickGap={20} />
    <YAxis yAxisId="qty" axisLine={false} tickLine={false} tick={tick} width={48} />
    <YAxis yAxisId="cbm" orientation="right" axisLine={false} tickLine={false} tick={tick} width={48} />
    <Tooltip contentStyle={{ borderRadius: 8, border: "1px solid var(--color-border)", fontSize: 14 }} />
  </>;
  if (!data.length) return <p role="status" className="mt-4 flex min-h-36 flex-1 items-center justify-center rounded-lg bg-surface-light-grey px-4 py-3 text-center text-[14px] leading-5 text-text-grey">No weekly movement data is available for this view.</p>;

  return <div className="mt-3 min-w-0">
    <ul aria-label="Chart series" className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] font-semibold text-text-grey">
      <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-brand-navy" />Outgoing quantity</li>
      <li className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-primary" />CBM</li>
    </ul>
    <div className="h-[clamp(9rem,24vh,14rem)] min-h-36 min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        {format === "bar" || data.length === 1 ? <BarChart data={data} margin={{ top: 10, right: 0, left: 0, bottom: 0 }}>
          {axes}
          <Bar isAnimationActive={false} yAxisId="qty" dataKey="qty" name="Outgoing quantity" fill="var(--color-brand-navy)" radius={[4, 4, 0, 0]} maxBarSize={28} />
          <Bar isAnimationActive={false} yAxisId="cbm" dataKey="cbm" name="CBM" fill="var(--color-primary)" radius={[4, 4, 0, 0]} maxBarSize={28} />
        </BarChart> : <LineChart data={data} margin={{ top: 10, right: 0, left: 0, bottom: 0 }}>
          {axes}
          <Line isAnimationActive={false} yAxisId="qty" type="linear" dataKey="qty" name="Outgoing quantity" stroke="var(--color-brand-navy)" strokeWidth={2.5} dot={{ r: 3 }} />
          <Line isAnimationActive={false} yAxisId="cbm" type="linear" dataKey="cbm" name="CBM" stroke="var(--color-primary)" strokeWidth={2.5} dot={{ r: 3 }} />
        </LineChart>}
      </ResponsiveContainer>
    </div>
    <table className="sr-only"><caption>Weekly outgoing trend</caption><thead><tr><th>Period</th><th>Outgoing quantity</th><th>CBM</th></tr></thead>
      <tbody>{data.map((row) => <tr key={row.period}><td>{row.period}</td><td>{row.qty}</td><td>{row.cbm}</td></tr>)}</tbody></table>
  </div>;
}

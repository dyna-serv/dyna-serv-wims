"use client";

import { useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { MovementThroughputDatum } from "./types";
import { useReportThroughputFormat } from "./ReportWorkspace";

export function ThroughputSection({ initialData }: { initialData?: MovementThroughputDatum[] }) {
  const savedFormat = useReportThroughputFormat();
  return <ThroughputChart key={savedFormat} initialData={initialData} initialFormat={savedFormat} />;
}

function ThroughputChart({ initialData, initialFormat }: { initialData?: MovementThroughputDatum[]; initialFormat: "line" | "bar" }) {
  const [format, setFormat] = useState(initialFormat);
  const data = initialData ?? [];
  const inbound = data.reduce((sum, row) => sum + row.inboundQty, 0);
  const outbound = data.reduce((sum, row) => sum + row.outboundQty, 0);
  const useBars = format === "bar" || data.length === 1;
  return <section className="flex h-full min-w-0 flex-col rounded-xl border border-border bg-surface-white p-4">
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
      <div className="min-w-0">
        <h2 className="text-[16px] leading-5 font-semibold text-on-surface">Movement throughput</h2>
        <p className="mt-1 text-[14px] leading-5 text-text-grey">Inbound receiving and outbound dispatch quantities</p>
      </div>
      <div className="flex gap-1 rounded-lg bg-surface-light-grey p-1" role="group" aria-label="Chart format">
        {(["line", "bar"] as const).map((option) => <button key={option} type="button" aria-pressed={format === option} onClick={() => setFormat(option)} className={`min-h-10 rounded-md px-3 text-[14px] font-semibold focus-visible:outline-2 focus-visible:outline-primary ${format === option ? "bg-surface-white text-brand-navy shadow-xs" : "text-text-grey"}`}>{option === "line" ? "Line" : "Bar"}</button>)}
      </div>
    </div>
    {initialData === undefined ? <p role="status" className="mt-4 rounded-lg bg-surface-light-grey p-4 text-[14px] text-text-grey">Movement data is unavailable. Refresh the page to try again.</p> : !data.length ? <p role="status" className="mt-4 rounded-lg bg-surface-light-grey p-4 text-[14px] text-text-grey">No movements match the selected period. Try another date range.</p> : <>
      <dl className="mt-4 grid grid-cols-2 gap-3">
        {([{ label: "Inbound receiving", value: inbound, color: "bg-brand-navy" }, { label: "Outbound dispatch", value: outbound, color: "bg-primary" }]).map((metric) => <div key={metric.label} className="min-w-0 rounded-lg bg-surface-light-grey px-3 py-2">
          <dt className="flex items-center gap-2 text-[14px] text-text-grey"><span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-sm ${metric.color}`} />{metric.label}</dt>
          <dd className="mt-1 text-[22px] font-semibold tabular-nums text-on-surface">{metric.value.toLocaleString()}</dd>
        </div>)}
      </dl>
      <div className="mt-4 min-w-0"><ResponsiveContainer width="100%" height={256}>
        <ComposedChart data={data} margin={{ top: 12, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
          <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "var(--color-text-grey)" }} minTickGap={20} />
          <YAxis axisLine={false} tickLine={false} width={50} tick={{ fontSize: 12, fill: "var(--color-text-grey)" }} />
          <Tooltip contentStyle={{ borderRadius: 8, border: "1px solid var(--color-border)", fontSize: 14 }} />
          {useBars ? <>
            <Bar isAnimationActive={false} dataKey="inboundQty" name="Inbound receiving" fill="var(--color-brand-navy)" radius={[4, 4, 0, 0]} maxBarSize={32} />
            <Bar isAnimationActive={false} dataKey="outboundQty" name="Outbound dispatch" fill="var(--color-primary)" radius={[4, 4, 0, 0]} maxBarSize={32} />
          </> : <>
            <Line isAnimationActive={false} type="linear" dataKey="inboundQty" name="Inbound receiving" stroke="var(--color-brand-navy)" strokeWidth={2.5} dot={{ r: 3 }} />
            <Line isAnimationActive={false} type="linear" dataKey="outboundQty" name="Outbound dispatch" stroke="var(--color-primary)" strokeWidth={2.5} dot={{ r: 3 }} />
          </>}
        </ComposedChart>
      </ResponsiveContainer></div>
      {data.length === 1 && format === "line" && <p className="text-[12px] text-text-grey">A single period is shown as columns.</p>}
      <details className="mt-3 text-[14px] text-text-grey">
        <summary className="cursor-pointer font-semibold text-brand-navy">View movement data</summary>
        <div className="overflow-x-auto"><table className="mt-2 w-full text-left">
          <caption className="sr-only">Movement throughput</caption>
          <thead><tr><th scope="col">Period</th><th scope="col">Inbound</th><th scope="col">Outbound</th></tr></thead>
          <tbody>{data.map((row) => <tr key={row.label} className="border-t border-border"><th scope="row" className="py-2">{row.label}</th><td>{row.inboundQty.toLocaleString()}</td><td>{row.outboundQty.toLocaleString()}</td></tr>)}</tbody>
        </table></div>
      </details>
    </>}
  </section>;
}

"use client";

import { useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import {
  ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis,
  Tooltip, Legend, CartesianGrid, ReferenceLine,
} from "recharts";
import type { TradingMarginRow, TradingCategoryPerformance } from "./types";
import { DataTable } from "@/components/tables/DataTable";

interface TradingMarginSectionProps {
  initialData?: {
    marginHistory: TradingMarginRow[];
    categoryBreakdown: TradingCategoryPerformance[];
  };
}

const currency = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", maximumFractionDigits: 2,
});

export function TradingMarginSection({ initialData }: TradingMarginSectionProps) {
  const marginData = initialData?.marginHistory ?? [];
  const categoryData = initialData?.categoryBreakdown ?? [];
  const latest = marginData[marginData.length - 1];
  const previous = marginData[marginData.length - 2];
  const columns = useMemo<ColumnDef<TradingCategoryPerformance>[]>(() => [
    {
      accessorKey: "category",
      header: "Category",
      cell: ({ row }) => <div className="min-w-0">
        <span className="block text-[14px] font-semibold text-on-surface">{row.original.category}</span>
        <span className="block text-[12px] text-text-grey">{row.original.unitsSold.toLocaleString()} units sold</span>
      </div>,
    },
    {
      accessorKey: "grossRevenue",
      header: "Revenue",
      cell: ({ row }) => <span className="text-[14px] tabular-nums">{currency.format(row.original.grossRevenue)}</span>,
    },
    {
      accessorKey: "marginPct",
      header: "Margin",
      cell: ({ row }) => <span className="text-[14px] font-semibold tabular-nums text-brand-navy">{row.original.marginPct}%</span>,
    },
  ], []);

  if (!initialData) return <p role="status" className="rounded-xl border border-border bg-surface-white p-4 text-[14px] text-text-grey">Trading margin data is unavailable. Refresh the page to try again.</p>;

  return <section className="@container min-w-0">
    <div className="grid min-w-0 grid-cols-1 items-stretch gap-4 @min-[1050px]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
      <div className="flex min-w-0 flex-col rounded-xl border border-border bg-surface-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-3">
          <div>
            <h2 className="text-[14px] font-semibold leading-5 text-on-surface">Trading revenue and margin</h2>
            <p className="mt-1 text-[14px] leading-5 text-text-grey">Revenue and cost of goods sold in USD, with realized margin</p>
          </div>
          {latest && <div className="min-w-44 rounded-lg bg-surface-light-grey px-3 py-2">
            <span className="block text-[12px] leading-4 text-text-grey">{latest.period} realized margin</span>
            <span className="block text-[24px] leading-7 font-semibold tabular-nums text-brand-navy">{latest.marginPct}%</span>
            {previous ? <span className={`mt-1 block text-[12px] leading-4 font-semibold ${latest.marginPct >= previous.marginPct ? "text-status-available" : "text-status-held"}`}>
              {latest.marginPct === previous.marginPct ? "No change" : `${latest.marginPct > previous.marginPct ? "↑" : "↓"} ${Math.abs(latest.marginPct - previous.marginPct).toLocaleString(undefined, { maximumFractionDigits: 1 })} percentage points`} vs {previous.period}
            </span> : <span className="mt-1 block text-[12px] leading-4 text-text-grey">No prior-period comparison</span>}
            <span className={`mt-1 block text-[12px] leading-4 font-medium ${latest.marginPct >= latest.targetMarginPct ? "text-status-available" : "text-status-held"}`}>
              {latest.marginPct >= latest.targetMarginPct ? "At or above" : "Below"} target of {latest.targetMarginPct}%
            </span>
          </div>}
        </div>
        {marginData.length ? <>
          <div className="mt-4 min-w-0">
            <ResponsiveContainer width="100%" height={256}>
              <ComposedChart data={marginData} margin={{ top: 12, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--color-border)" strokeDasharray="3 3" />
                <XAxis dataKey="period" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "var(--color-text-grey)" }} minTickGap={20} />
                <YAxis yAxisId="amount" width={62} axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "var(--color-text-grey)" }} tickFormatter={(value: number) => new Intl.NumberFormat("en-US", { notation: "compact", style: "currency", currency: "USD", maximumFractionDigits: 1 }).format(value)} />
                <YAxis yAxisId="percent" orientation="right" width={44} domain={["auto", "auto"]} axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: "var(--color-text-grey)" }} tickFormatter={(value: number) => value + "%"} />
                <Tooltip formatter={(value, name) => [name === "Realized margin" ? value + "%" : currency.format(Number(value)), name]} contentStyle={{ borderRadius: 8, border: "1px solid var(--color-border)", fontSize: 14 }} />
                <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
                {latest && marginData.every((row) => row.targetMarginPct === latest.targetMarginPct) && <ReferenceLine yAxisId="percent" y={latest.targetMarginPct} stroke="#b45309" strokeDasharray="4 4" ifOverflow="extendDomain" />}
                <Bar isAnimationActive={false} yAxisId="amount" dataKey="grossRevenue" name="Revenue" fill="var(--color-brand-navy)" radius={[4, 4, 0, 0]} maxBarSize={28} />
                <Bar isAnimationActive={false} yAxisId="amount" dataKey="cogs" name="COGS" fill="#94a3b8" radius={[4, 4, 0, 0]} maxBarSize={28} />
                <Line isAnimationActive={false} yAxisId="percent" type="linear" dataKey="marginPct" name="Realized margin" stroke="var(--color-primary)" strokeWidth={2.5} dot={{ r: 3 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <details className="mt-3 text-[14px] text-text-grey">
            <summary className="cursor-pointer font-semibold text-brand-navy">View chart data</summary>
            <div className="overflow-x-auto">
              <table className="mt-2 w-full text-left">
                <caption className="sr-only">Trading margin history</caption>
                <thead><tr><th scope="col">Period</th><th scope="col">Revenue</th><th scope="col">COGS</th><th scope="col">Margin</th></tr></thead>
                <tbody>{marginData.map((row) => <tr key={row.period} className="border-t border-border">
                  <th scope="row" className="py-2">{row.period}</th><td>{currency.format(row.grossRevenue)}</td><td>{currency.format(row.cogs)}</td><td>{row.marginPct}%</td>
                </tr>)}</tbody>
              </table>
            </div>
          </details>
          {latest && marginData.every((row) => row.targetMarginPct === latest.targetMarginPct) && <p className="mt-2 text-[12px] text-text-grey">Dashed line shows the {latest.targetMarginPct}% margin target.</p>}
        </> : <p role="status" className="mt-4 rounded-lg bg-surface-light-grey p-4 text-[14px] text-text-grey">No trading margin history is available.</p>}
      </div>
      <div className="min-w-0 rounded-xl border border-border bg-surface-white p-4">
        <h2 className="text-[14px] font-semibold leading-5 text-on-surface">Product line margins</h2>
        <p className="mt-1 border-b border-border pb-3 text-[14px] leading-5 text-text-grey">Revenue and realized margin by category</p>
        <div className="mt-3 min-w-0">
          <DataTable columns={columns} data={categoryData} enableGlobalSearch={false} initialPageSize={5} stickyColumnIds={["category"]} emptyMessage="No category margin data is available." />
        </div>
      </div>
    </div>
  </section>;
}

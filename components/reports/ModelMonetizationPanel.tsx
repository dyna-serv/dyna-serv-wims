"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ModelMonetizationReport } from "@/lib/analytics/queries/monetization";
import type { ReportRange } from "@/lib/reports/filters";
import { useReducedMotion } from "@/components/analytics/useReducedMotion";

function comparison(current: number, previous: number | null) {
  if (previous === null) return { text: "Previous-period comparison unavailable", tone: "text-text-grey" };
  if (previous === 0) return {
    text: current === 0 ? "No activity in either period" : "No activity in the previous period",
    tone: "text-text-grey",
  };
  const pct = ((current - previous) / previous) * 100;
  if (Math.abs(pct) < 0.05) return { text: "No change vs previous period", tone: "text-text-grey" };
  const direction = pct > 0 ? "increase" : "decrease";
  return {
    text: `${direction === "increase" ? "↑" : "↓"} ${Math.abs(pct).toLocaleString(undefined, { maximumFractionDigits: 1 })}% vs previous period`,
    tone: pct > 0 ? "text-status-available" : "text-status-held",
  };
}

function MetricCard({ label, value, current, previous, hero = false }: { label: string; value: string; current: number; previous: number | null; hero?: boolean }) {
  const trend = comparison(current, previous);
  return <div className="min-w-0 rounded-lg border border-border bg-surface-white p-3">
    <dt className="text-[14px] leading-5 font-medium text-text-grey">{label}</dt>
    <dd className={`mt-1 font-semibold tabular-nums text-on-surface ${hero ? "text-[32px] leading-9" : "text-[24px] leading-7"}`}>{value}</dd>
    <dd className={`mt-1 text-[12px] leading-4 font-medium ${trend.tone}`}>{trend.text}</dd>
  </div>;
}

export function ModelMonetizationPanel({ report, range }: { report?: ModelMonetizationReport; range: ReportRange }) {
  const router = useRouter();
  const reducedMotion = useReducedMotion();
  const [model, setModel] = useState<"vmi" | "trading">(range.flow === "trading" ? "trading" : "vmi");
  const month = Number(range.to.slice(5, 7)) - 1;
  const year = range.to.slice(0, 4);
  const billingHref = `/billing-pricing?section=ledger&subtab=${model}&month=${month}&year=${year}`;
  const currency = model === "vmi" ? report?.vmi.currency ?? "USD" : report?.trading.currency ?? "USD";
  const formatMoney = (value: number) => new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 0 }).format(value);
  if (!report) return <section aria-labelledby="model-monetization-title" className="rounded-xl border border-border bg-surface-white p-4"><h2 id="model-monetization-title" className="font-heading text-[14px] leading-5 font-semibold text-on-surface">Inventory value and monetization</h2><p role="status" className="mt-3 text-[14px] text-text-grey">Financial ledger data is unavailable. Refresh the page to try again.</p></section>;

  const data = model === "vmi"
    ? report.vmi.daily.map((row) => ({ date: row.date.slice(5), [`Storage charges (${currency})`]: row.charges }))
    : report.trading.daily.map((row) => ({ date: row.date.slice(5), [`Sales revenue (${currency})`]: row.revenue, [`Cost of goods sold (${currency})`]: row.cogs, [`Gross margin (${currency})`]: row.margin }));

  return <section aria-labelledby="model-monetization-title" className="space-y-4 rounded-xl border border-border bg-surface-white p-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 id="model-monetization-title" className="font-heading text-[14px] leading-5 font-semibold text-on-surface">Inventory value and monetization</h2>
        <p className="text-[14px] leading-5 text-text-grey">{range.from} to {range.to} · {currency} · compared with the preceding {Math.ceil((Date.parse(range.to) - Date.parse(range.from)) / 86_400_000) + 1}-day period</p>
      </div>
      <label className="flex items-center gap-2 text-[14px] font-semibold text-on-surface">Inventory Model
        <select className="min-h-11 rounded-lg border border-border bg-surface-white px-3" value={model} onChange={(event) => {
          const next = event.target.value as "vmi" | "trading";
          setModel(next);
          const url = new URL(window.location.href);
          url.searchParams.set("flow", next);
          router.replace(`${url.pathname}?${url.searchParams.toString()}`, { scroll: false });
        }}>
          <option value="vmi">VMI warehousing</option><option value="trading">Trading</option>
        </select>
      </label>
    </div>

    {model === "vmi" ? <>
      <dl className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-12">
        <div className="lg:col-span-8"><MetricCard hero label={`Storage charges (${currency})`} value={formatMoney(report.vmi.storageCharges)} current={report.vmi.storageCharges} previous={report.comparison.vmi.storageCharges} /></div>
        <div className="lg:col-span-4"><MetricCard label="Billed CBM-days" value={report.vmi.billedCbmDays.toLocaleString()} current={report.vmi.billedCbmDays} previous={report.comparison.vmi.billedCbmDays} /></div>
      </dl>
      <p className="text-[14px] leading-5 text-text-grey">These are warehousing charges for customer-owned stock, sourced from the VMI daily billing ledger. Billing status is shown in Billing &amp; Pricing.</p>
    </> : <>
      <dl className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-12">
        <div className="lg:col-span-8"><MetricCard hero label={`Sales revenue (${currency})`} value={formatMoney(report.trading.salesRevenue)} current={report.trading.salesRevenue} previous={report.comparison.trading.salesRevenue} /></div>
        <div className="grid min-w-0 gap-3 lg:col-span-4"><MetricCard label={`Cost of goods sold (${currency})`} value={formatMoney(report.trading.cogs)} current={report.trading.cogs} previous={report.comparison.trading.cogs} /><MetricCard label={`Realized gross margin (${currency})`} value={formatMoney(report.trading.grossMargin)} current={report.trading.grossMargin} previous={report.comparison.trading.grossMargin} /></div>
      </dl>
      <section aria-labelledby="trading-stock-snapshot-title" className="rounded-lg bg-surface-light-grey p-3">
        <h3 id="trading-stock-snapshot-title" className="text-[14px] leading-5 font-semibold text-on-surface">Current trading stock snapshot · as of {report.snapshotAsOf}</h3>
        <p className="mt-1 text-[12px] leading-4 text-text-grey">Current remaining lot balances at cost basis. These snapshot values are separate from period sales and margin.</p>
        <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div><dt className="text-[12px] leading-4 text-text-grey">Owned stock at cost</dt><dd className="mt-1 text-[16px] leading-5 font-semibold tabular-nums text-on-surface">{formatMoney(report.trading.ownedStockCost)}</dd></div>
          <div><dt className="text-[12px] leading-4 text-text-grey">Received 90+ days ago at cost</dt><dd className="mt-1 text-[16px] leading-5 font-semibold tabular-nums text-on-surface">{formatMoney(report.trading.agedStockCost)}</dd></div>
          <div><dt className="text-[12px] leading-4 text-text-grey">Current stock with no recorded sale in this period</dt><dd className="mt-1 text-[16px] leading-5 font-semibold tabular-nums text-on-surface">{formatMoney(report.trading.noSalesInPeriodCost)}</dd></div>
        </dl>
      </section>
    </>}

    {data.length > 0 ? <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-12">
      <div role="img" aria-label={`Daily ${model === "vmi" ? "VMI storage charges" : "Trading revenue, COGS, and margin"} in ${currency}`} className="h-72 min-w-0 rounded-lg bg-surface-light-grey p-3 lg:col-span-8">
        <ResponsiveContainer width="100%" height="100%"><LineChart data={data} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
          <XAxis dataKey="date" tick={{ fill: "var(--color-text-grey)", fontSize: 12 }} axisLine={false} tickLine={false} minTickGap={18} />
          <YAxis tick={{ fill: "var(--color-text-grey)", fontSize: 12 }} axisLine={false} tickLine={false} width={54} />
          <Tooltip contentStyle={{ borderRadius: 8, border: "1px solid var(--color-border)", fontSize: 14 }} />
          <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
          {model === "vmi" ? <Line isAnimationActive={!reducedMotion} animationDuration={400} type="monotone" dataKey={`Storage charges (${currency})`} stroke="var(--color-brand-navy)" strokeWidth={2.5} dot={false} activeDot={{ r: 5 }} /> : <>
            <Line isAnimationActive={!reducedMotion} animationDuration={400} type="monotone" dataKey={`Sales revenue (${currency})`} stroke="var(--color-brand-navy)" strokeWidth={2.5} dot={false} activeDot={{ r: 5 }} />
            <Line isAnimationActive={!reducedMotion} animationDuration={400} type="monotone" dataKey={`Cost of goods sold (${currency})`} stroke="var(--color-primary)" strokeWidth={2} strokeDasharray="5 3" dot={false} activeDot={{ r: 5 }} />
            <Line isAnimationActive={!reducedMotion} animationDuration={400} type="monotone" dataKey={`Gross margin (${currency})`} stroke="var(--color-status-available)" strokeWidth={2} dot={false} activeDot={{ r: 5 }} />
          </>}
        </LineChart></ResponsiveContainer>
      </div>
      <div className="min-w-0 rounded-lg border border-border p-3 lg:col-span-4">
        <h3 className="text-[14px] leading-5 font-semibold text-on-surface">Period details</h3>
        <p className="mt-2 text-[14px] leading-5 text-text-grey">{model === "vmi" ? "CBM-days and accrued charges come from dated VMI billing ledger entries." : "Sales and cost use immutable Trading invoice-line snapshots linked to dispatched pick lists."}</p>
        <p className="mt-3 text-[12px] leading-4 text-text-grey">Source period: {range.from} to {range.to}<br />Currency: {currency}</p>
      </div>
    </div> : <p role="status" className="rounded-lg border border-dashed border-border p-4 text-[14px] text-text-grey">No ledger entries are available for this model and period.</p>}
    <a className="inline-flex min-h-11 items-center rounded-lg border border-brand-navy px-4 font-semibold text-brand-navy focus-visible:outline-2 focus-visible:outline-brand-navy" href={billingHref}>Open {model === "vmi" ? "VMI" : "Trading"} billing ledger</a>
  </section>;
}

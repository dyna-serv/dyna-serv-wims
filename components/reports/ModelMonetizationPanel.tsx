"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ModelMonetizationReport } from "@/lib/analytics/queries/monetization";
import type { ReportRange } from "@/lib/reports/filters";

export function ModelMonetizationPanel({ report, range }: { report?: ModelMonetizationReport; range: ReportRange }) {
  const router = useRouter();
  const [model, setModel] = useState<"vmi" | "trading">(range.flow === "trading" ? "trading" : "vmi");
  const month = Number(range.to.slice(5, 7)) - 1;
  const year = range.to.slice(0, 4);
  const billingHref = `/billing-pricing?section=ledger&subtab=${model}&month=${month}&year=${year}`;
  const currency = model === "vmi" ? report?.vmi.currency ?? "USD" : report?.trading.currency ?? "USD";
  const formatMoney = (value: number) => new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 0 }).format(value);
  if (!report) return <section aria-labelledby="model-monetization-title" className="rounded-xl border border-border bg-surface-white p-4"><h2 id="model-monetization-title" className="font-heading text-headline-md font-semibold text-on-surface">Inventory value &amp; monetization</h2><p role="status" className="mt-3 text-[14px] text-text-grey">Financial ledger data is unavailable. Refresh the page to try again.</p></section>;
  const data = model === "vmi" ? report.vmi.daily.map((r) => ({ date: r.date.slice(5), [`Storage charges (${currency})`]: r.charges })) : report.trading.daily.map((r) => ({ date: r.date.slice(5), [`Sales revenue (${currency})`]: r.revenue, [`Cost of goods sold (${currency})`]: r.cogs, [`Gross margin (${currency})`]: r.margin }));
  return <section aria-labelledby="model-monetization-title" className="space-y-4 rounded-xl border border-border bg-surface-white p-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 id="model-monetization-title" className="font-heading text-headline-md font-semibold text-on-surface">Inventory value &amp; monetization</h2><p className="text-[14px] text-text-grey">{range.from} to {range.to} · {currency} · VMI charges use daily billing ledger; Trading stock uses cost basis.</p></div>
      <label className="flex items-center gap-2 text-[14px] font-semibold text-on-surface">Inventory Model<select className="min-h-11 rounded-lg border border-border bg-surface-white px-3" value={model} onChange={(e) => { const next = e.target.value as "vmi" | "trading"; setModel(next); const url = new URL(window.location.href); url.searchParams.set("flow", next); router.replace(`${url.pathname}?${url.searchParams.toString()}`, { scroll: false }); }}><option value="vmi">VMI warehousing</option><option value="trading">Trading</option></select></label>
    </div>
    {model === "vmi" ? <>
      <dl className="grid gap-3 sm:grid-cols-2"><div className="rounded-lg bg-surface-light-grey p-3"><dt className="text-[14px] text-text-grey">Billable CBM-days</dt><dd className="font-mono text-xl font-semibold text-brand-navy">{report.vmi.billedCbmDays.toLocaleString()}</dd></div><div className="rounded-lg bg-surface-light-grey p-3"><dt className="text-[14px] text-text-grey">Storage charges accrued</dt><dd className="font-mono text-xl font-semibold text-brand-navy">{formatMoney(report.vmi.storageCharges)}</dd></div></dl>
      <p className="text-[14px] text-text-grey">These are warehousing charges for customer-owned stock, not the value of stock owned by Dyna-Serv. Billing status is shown in Billing &amp; Pricing.</p>
    </> : <>
      <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{[["Sales revenue", report.trading.salesRevenue], ["Cost of goods sold", report.trading.cogs], ["Realized gross margin", report.trading.grossMargin], ["Current stock at cost", report.trading.ownedStockCost], ["Stock received 90+ days ago at cost", report.trading.agedStockCost], ["Current lots with no recorded sale in period", report.trading.noSalesInPeriodCost]].map(([label, value]) => <div key={String(label)} className="rounded-lg bg-surface-light-grey p-3"><dt className="text-[14px] text-text-grey">{label}</dt><dd className="font-mono text-xl font-semibold text-brand-navy">{formatMoney(Number(value))}</dd></div>)}</dl>
      <p className="text-[14px] text-text-grey">“No recorded sale in period” means no linked dispatched Trading sale was found for the current lot during these dates. It is not an all-time unsold claim. Cost basis uses lot unit cost, then item buying price where available.</p>
    </>}
    {data.length > 0 ? <div role="img" aria-label={`Daily ${model === "vmi" ? "VMI storage charges" : "Trading revenue, COGS, and margin"} in ${currency}`} className="h-64 min-w-0"><ResponsiveContainer width="100%" height="100%"><BarChart data={data}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="date" /><YAxis /><Tooltip /><Legend />{model === "vmi" ? <Bar dataKey={`Storage charges (${currency})`} fill="#0A2FAE" /> : <><Bar dataKey={`Sales revenue (${currency})`} fill="#0A2FAE" /><Bar dataKey={`Cost of goods sold (${currency})`} fill="#5A6787" /><Bar dataKey={`Gross margin (${currency})`} fill="#D40007" /></>}</BarChart></ResponsiveContainer></div> : <p role="status" className="rounded-lg border border-dashed border-border p-4 text-[14px] text-text-grey">No ledger entries are available for this model and period.</p>}
    <a className="inline-flex min-h-11 items-center rounded-lg border border-brand-navy px-4 font-semibold text-brand-navy focus-visible:outline-2 focus-visible:outline-brand-navy" href={billingHref}>Open {model === "vmi" ? "VMI" : "Trading"} billing ledger</a>
  </section>;
}

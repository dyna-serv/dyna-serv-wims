"use client";

import type { PeriodComparison } from "@/components/analytics/types";

export function ReportKpis({ comparison }: { comparison?: PeriodComparison }) {
  if (!comparison) return <p role="status" className="rounded-xl border border-border bg-surface-white p-4 text-[14px] text-text-grey">Movement comparison is unavailable. Refresh the page to try again.</p>;
  const comparisonText = comparison.percentChange === null
    ? comparison.current === 0 && comparison.previous === 0
      ? "No movement in either period"
      : "No movement in the previous period"
    : `${comparison.percentChange > 0 ? "+" : comparison.percentChange < 0 ? "−" : ""}${Math.abs(comparison.percentChange).toLocaleString(undefined, { maximumFractionDigits: 1 })}% vs previous period`;
  const comparisonTone = comparison.percentChange === null || comparison.percentChange === 0
    ? "text-text-grey"
    : comparison.percentChange > 0 ? "text-status-available" : "text-status-held";
  return <section aria-labelledby="report-movement-kpi-title" className="grid min-w-0 grid-cols-1 gap-3 rounded-xl border border-border bg-surface-white p-4 lg:grid-cols-12">
    <div className="min-w-0 rounded-lg bg-surface-light-grey p-4 lg:col-span-8">
      <h2 id="report-movement-kpi-title" className="text-[14px] leading-5 font-semibold text-on-surface">Total movement</h2>
      <p className="mt-1 text-[14px] leading-5 text-text-grey">Inbound and outbound operational units · {comparison.currentLabel}</p>
      <p className="mt-2 text-[36px] leading-10 font-semibold tabular-nums text-brand-navy">{comparison.current.toLocaleString()}</p>
      <p className={`mt-1 text-[14px] leading-5 font-semibold ${comparisonTone}`}>{comparisonText}</p>
    </div>
    <div className="flex min-w-0 flex-col justify-center rounded-lg border border-border p-4 lg:col-span-4">
      <p className="text-[14px] leading-5 font-semibold text-text-grey">Previous period</p>
      <p className="mt-1 text-[24px] leading-7 font-semibold tabular-nums text-on-surface">{comparison.previous.toLocaleString()}</p>
      <p className="mt-1 text-[12px] leading-4 text-text-grey">{comparison.previousLabel}</p>
    </div>
  </section>;
}

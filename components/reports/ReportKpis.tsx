"use client";

export interface ReportKpisProps {
  canReadFinancial?: boolean;
  kpis?: {
    valuationTotal?: number;
    vmiAccruedStorage?: number;
    tradingGrossRevenue?: number;
    tradingMarginPct?: number;
    tradingCogs?: number;
    otifRatePct?: number;
    activeLotsCount: number;
  };
}

export function ReportKpis({ kpis, canReadFinancial = false }: ReportKpisProps) {
  if (!kpis) return <p role="status" className="rounded-xl border border-border bg-surface-white p-4 text-[14px] text-text-grey">Report summaries are unavailable. Refresh the page to try again.</p>;
  const metrics = [
    { label: "Active lots", value: kpis.activeLotsCount.toLocaleString(), detail: "Lots currently in stock or inspection" },
    ...(canReadFinancial && kpis.valuationTotal !== undefined ? [{ label: "Inventory valuation", value: kpis.valuationTotal.toLocaleString(undefined, { maximumFractionDigits: 2 }), detail: "Current inventory value" }] : []),
    ...(canReadFinancial && kpis.vmiAccruedStorage !== undefined ? [{ label: "VMI storage accrual", value: `$${kpis.vmiAccruedStorage.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, detail: "Month to date" }] : []),
    ...(canReadFinancial && kpis.tradingMarginPct !== undefined ? [{ label: "Trading margin", value: `${kpis.tradingMarginPct}%`, detail: "Realized margin" }] : []),
  ];
  return <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
    {metrics.map((metric) => <div key={metric.label} className="flex min-h-32 min-w-0 flex-col justify-between rounded-xl border border-border bg-surface-white p-4">
      <p className="text-[14px] leading-5 font-semibold text-text-grey">{metric.label}</p>
      <p className="text-[24px] leading-7 font-semibold tabular-nums text-brand-navy">{metric.value}</p>
      <p className="text-[14px] leading-5 text-text-grey">{metric.detail}</p>
    </div>)}
  </div>;
}

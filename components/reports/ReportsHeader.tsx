"use client";


import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { FilterDateInput } from "@/components/ui/FilterDateInput";
import type { ReportFlow, ReportInterval, ReportRange } from "@/lib/reports/filters";
import { parseSavedReportRange, reportFilterStorageKey, reportRangeFromParams } from "@/lib/reports/filters";

const presets = [
  { label: "Today", days: 1 },
  { label: "7 days", days: 7 },
  { label: "30 days", days: 30 },
  { label: "90 days", days: 90 },
] as const;

function presetDates(days: number) {
  const to = reportRangeFromParams({}).to;
  const start = new Date(`${to}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - days + 1);
  return { from: start.toISOString().slice(0, 10), to };
}

interface Props {
  range: ReportRange;
  accountId: string;
  onApplyRange: (range: ReportRange) => void;
  canExport: boolean;
  canReadFinancial: boolean;
  /** @deprecated Custom report generation is currently unavailable. */
  onOpenReportBuilder?: () => void;
  onQuickGeneratePdf: () => void;
  onExportRawData: (format: "csv" | "xlsx") => void;
}

export function ReportsHeader({ range, accountId, onApplyRange, canExport, canReadFinancial, onQuickGeneratePdf, onExportRawData }: Props) {
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(range.to);
  const [interval, setInterval] = useState<ReportInterval>(range.interval);
  const [flow, setFlow] = useState<ReportFlow>(range.flow);
  const [error, setError] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  useEffect(() => {
    if (!accountId) return;
    const params = new URLSearchParams(window.location.search);
    if (["from", "to", "interval", "flow"].some((key) => params.has(key))) return;
    try {
      const raw = window.localStorage.getItem(reportFilterStorageKey(accountId));
      const saved = raw ? parseSavedReportRange(JSON.parse(raw)) : null;
      if (saved) onApplyRange(saved);
    } catch { /* Storage is optional. */ }
  }, [accountId, onApplyRange]);
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-3">
    <h1 className="font-heading text-page-title font-bold text-heading">Reports and analytics</h1>
    <div className="flex flex-wrap items-center gap-2">
      {canExport && <>
        <div className="relative">
          <Button variant="outline" onClick={() => setExportOpen(!exportOpen)} aria-expanded={exportOpen}>Export transactions</Button>
          {exportOpen && <div className="absolute right-0 z-20 mt-2 w-40 rounded-xl border border-border bg-surface-white p-2 shadow-elevation-2">
            {(["csv", "xlsx"] as const).map((format) => <button key={format} type="button" className="block min-h-11 w-full rounded-lg px-3 text-left text-[14px] hover:bg-surface-light-grey" onClick={() => { setExportOpen(false); onExportRawData(format); }}>{format.toUpperCase()}</button>)}
          </div>}
        </div>
        {canReadFinancial && <Button variant="outline" onClick={onQuickGeneratePdf}>Inventory PDF</Button>}
      </>}
    </div>
    </div>
    <form className="grid min-w-0 grid-cols-1 gap-3 rounded-xl border border-border bg-surface-white p-4" onSubmit={(event) => {
      event.preventDefault();
      const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
      if (!Number.isFinite(days) || days < 0 || days > 365) { setError("Choose a valid date range of up to 366 days."); return; }
      const next = { from, to, interval, flow };
      if (accountId) {
        try { window.localStorage.setItem(reportFilterStorageKey(accountId), JSON.stringify(next)); } catch { /* URL filters still work. */ }
      }
      setError(""); onApplyRange(next);
    }}>
      <div className="w-full">
        <h2 className="text-[16px] leading-5 font-semibold text-on-surface">Reporting period and inventory model</h2>
        <p className="mt-1 text-[14px] text-text-grey">Choose the records included in movement and receipt-conformance summaries.</p>
      </div>
      <div role="group" aria-label="Quick date ranges" className="flex w-full flex-wrap gap-2">
        {presets.map((preset) => {
          const dates = presetDates(preset.days);
          const selected = range.from === dates.from && range.to === dates.to;
          return <button key={preset.label} type="button" aria-pressed={selected} onClick={() => {
            const next = { ...dates, interval, flow };
            if (accountId) {
              try { window.localStorage.setItem(reportFilterStorageKey(accountId), JSON.stringify(next)); } catch { /* URL filters still work. */ }
            }
            setFrom(dates.from); setTo(dates.to); setError(""); onApplyRange(next);
          }} className={`min-h-11 rounded-lg border px-3 text-[14px] font-semibold focus-visible:outline-2 focus-visible:outline-brand-navy ${selected ? "border-brand-navy bg-brand-navy text-white" : "border-border bg-surface-white text-on-surface hover:bg-surface-light-grey"}`}>{preset.label}</button>;
        })}
      </div>
      <div className="grid min-w-0 grid-cols-1 items-end gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.05fr)_minmax(0,1.2fr)_auto]">
        <FilterDateInput id="reports-from" name="from" label="From" required value={from} onChange={(event) => setFrom(event.target.value)} className="w-full" />
        <FilterDateInput id="reports-to" name="to" label="To" required value={to} onChange={(event) => setTo(event.target.value)} className="w-full" />
        <label className="flex min-w-0 flex-col gap-1 text-[14px] text-text-grey">Group by<SearchableSelect value={interval} onChange={(event) => setInterval(event.target.value as ReportInterval)} className="min-h-11 w-full min-w-0 rounded-lg border border-border bg-surface-white px-3 text-on-surface"><option value="daily">Day</option><option value="weekly">Week</option><option value="monthly">Month</option></SearchableSelect></label>
        <label className="flex min-w-0 flex-col gap-1 text-[14px] text-text-grey">Inventory model<SearchableSelect value={flow} onChange={(event) => setFlow(event.target.value as ReportFlow)} className="min-h-11 w-full min-w-0 rounded-lg border border-border bg-surface-white px-3 text-on-surface"><option value="all">All models</option><option value="vmi">VMI</option><option value="trading">Trading</option><option value="supplies">Supplies</option></SearchableSelect></label>
        <Button type="submit" variant="outline" className="w-full sm:col-span-2 xl:col-span-1 xl:w-auto">Apply filters</Button>
      </div>
      {error && <p role="alert" className="text-[14px] text-status-held">{error}</p>}
    </form>
  </div>;
}

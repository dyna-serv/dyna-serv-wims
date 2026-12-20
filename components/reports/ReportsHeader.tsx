"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { FilterDateInput } from "@/components/ui/FilterDateInput";
import { ChevronDown, SlidersHorizontal } from "@/components/ui/icons";
import { Dropdown, DropdownPopover, DropdownTrigger } from "@/components/ui/boardui/Dropdown";
import { Modal, ModalBody, ModalFooter } from "@/components/ui/Modal";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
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
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [isCompact, setIsCompact] = useState(false);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 767px)");
    const update = () => setIsCompact(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    setFrom(range.from);
    setTo(range.to);
    setInterval(range.interval);
    setFlow(range.flow);
  }, [range.from, range.to, range.interval, range.flow]);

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

  const defaultRange = presetDates(30);
  const activeFilterCount = Number(range.from !== defaultRange.from || range.to !== defaultRange.to)
    + Number(range.interval !== "daily")
    + Number(range.flow !== "all");

  const cancelFilterDraft = () => {
    setFrom(range.from);
    setTo(range.to);
    setInterval(range.interval);
    setFlow(range.flow);
    setError("");
    setFiltersOpen(false);
  };

  const applyFilters = () => {
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
    if (!Number.isFinite(days) || days < 0 || days > 365) {
      setError("Choose a valid date range of up to 366 days.");
      return;
    }
    const next = { from, to, interval, flow };
    if (accountId) {
      try { window.localStorage.setItem(reportFilterStorageKey(accountId), JSON.stringify(next)); } catch { /* URL filters still work. */ }
    }
    setError("");
    onApplyRange(next);
    setFiltersOpen(false);
  };

  const filterFields = (
    <div className="grid min-w-0 grid-cols-1 items-end gap-3 sm:grid-cols-2">
      <FilterDateInput id="reports-from" name="from" label="From" required value={from} onChange={(event) => setFrom(event.target.value)} className="w-full" />
      <FilterDateInput id="reports-to" name="to" label="To" required value={to} onChange={(event) => setTo(event.target.value)} className="w-full" />
      <label className="flex min-w-0 flex-col gap-1 text-sm font-medium text-text-secondary">
        Group by
        <SearchableSelect value={interval} onChange={(event) => setInterval(event.target.value as ReportInterval)} className="h-11 w-full min-w-0 rounded-lg border border-border bg-surface-white px-3 py-0 leading-5 text-text-primary">
          <option value="daily">Day</option><option value="weekly">Week</option><option value="monthly">Month</option>
        </SearchableSelect>
      </label>
      <label className="flex min-w-0 flex-col gap-1 text-sm font-medium text-text-secondary">
        Inventory model
        <SearchableSelect value={flow} onChange={(event) => setFlow(event.target.value as ReportFlow)} className="h-11 w-full min-w-0 rounded-lg border border-border bg-surface-white px-3 py-0 leading-5 text-text-primary">
          <option value="all">All models</option><option value="vmi">VMI</option><option value="trading">Trading</option><option value="supplies">Supplies</option>
        </SearchableSelect>
      </label>
    </div>
  );

  const filterError = error ? <p role="alert" className="text-sm text-status-held">{error}</p> : null;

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

    <section className="rounded-xl border border-border bg-surface-white p-4" aria-labelledby="reports-filter-title">
      <div className="mb-3">
        <h2 id="reports-filter-title" className="text-base font-semibold leading-5 text-on-surface">Reporting period and inventory model</h2>
        <p className="mt-1 text-sm text-text-grey">Choose the records included in movement and receipt-conformance summaries.</p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Quick date ranges" className="flex min-w-0 flex-wrap gap-2">
          {presets.map((preset) => {
            const dates = presetDates(preset.days);
            const selected = range.from === dates.from && range.to === dates.to;
            return <button key={preset.label} type="button" aria-pressed={selected} onClick={() => {
              const next = { ...dates, interval, flow };
              if (accountId) {
                try { window.localStorage.setItem(reportFilterStorageKey(accountId), JSON.stringify(next)); } catch { /* URL filters still work. */ }
              }
              setFrom(dates.from);
              setTo(dates.to);
              setError("");
              setFiltersOpen(false);
              onApplyRange(next);
            }} className={`min-h-11 rounded-lg border px-3 text-[14px] font-semibold focus-visible:outline-2 focus-visible:outline-brand-navy ${selected ? "border-brand-navy bg-brand-navy text-white" : "border-border bg-surface-white text-on-surface hover:bg-surface-light-grey"}`}>{preset.label}</button>;
          })}
        </div>

        {!isCompact ? (
          <Dropdown isOpen={filtersOpen} onOpenChange={setFiltersOpen}>
            <DropdownTrigger type="button" aria-expanded={filtersOpen} className="inline-flex h-11 items-center gap-2 rounded-lg border border-border bg-surface-white px-3 text-sm font-semibold text-text-primary hover:bg-surface-light-grey focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy">
              <SlidersHorizontal size={17} aria-hidden="true" />
              Filters{activeFilterCount > 0 ? <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-brand-navy px-1.5 text-xs text-white">{activeFilterCount}</span> : null}
              <ChevronDown size={16} aria-hidden="true" />
            </DropdownTrigger>
            <DropdownPopover aria-label="Report filters" placement="bottom end" className="!w-[min(44rem,calc(100vw-2rem))]" dialogClassName="gap-3 p-4">
              {filterFields}
              {filterError}
              <div className="flex items-center justify-end gap-2 border-t border-border/70 pt-3">
                <Button type="button" variant="ghost" onClick={cancelFilterDraft}>Cancel</Button>
                <Button type="button" variant="primary" onClick={applyFilters}>Apply filters</Button>
              </div>
            </DropdownPopover>
          </Dropdown>
        ) : (
          <Button type="button" variant="outline" onClick={() => setFiltersOpen(true)} aria-expanded={filtersOpen} aria-haspopup="dialog" leftIcon={<SlidersHorizontal size={17} aria-hidden="true" />} rightIcon={<ChevronDown size={16} aria-hidden="true" />}>
            Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
          </Button>
        )}
      </div>
    </section>

    {isCompact && <Modal isOpen={filtersOpen} onClose={() => setFiltersOpen(false)} title="Report filters" description="Set the reporting period, grouping, and inventory model." surface="office" size="full" className="!top-auto !bottom-0 !h-[min(88dvh,48rem)] !max-h-[88dvh] !w-full !translate-y-0 !rounded-b-none">
      <ModalBody className="space-y-4 !p-4">{filterFields}{filterError}</ModalBody>
      <ModalFooter className="gap-2 !p-4">
        <Button type="button" variant="ghost" onClick={cancelFilterDraft}>Cancel</Button>
        <Button type="button" variant="primary" onClick={applyFilters}>Apply filters</Button>
      </ModalFooter>
    </Modal>}
  </div>;
}

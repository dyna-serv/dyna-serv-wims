"use client";

import React, { useState } from "react";
import {
  RefreshCw,
  FileDown,
  Settings2,
  AlertTriangle,
  Filter,
  CalendarDays,
  ChevronDown,
} from "@/components/ui/icons";
import { Modal, ModalBody, ModalFooter } from "./DashboardModal";

export type DateHorizon = "Today" | "7D" | "30D MTD" | "90D QTD" | "Custom";

interface DashboardHeaderProps {
  dateHorizon: DateHorizon;
  onDateHorizonChange: (horizon: DateHorizon) => void;
  onRefresh?: () => Promise<void> | void;
  onGenerateReport?: () => Promise<void> | void;
  canCustomize?: boolean;
  onEdit?: () => void;
  showDateHorizon?: boolean;
  compact?: boolean;
  dataUnavailable?: boolean;
}

export function DashboardHeader({
  dateHorizon,
  onDateHorizonChange,
  onRefresh,
  onGenerateReport,
  canCustomize = false,
  onEdit,
  showDateHorizon = true,
  compact = false,
  dataUnavailable = false,
}: DashboardHeaderProps) {
  const [isSyncing, setIsSyncing] = useState(false);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const presets: DateHorizon[] = ["Today", "7D", "30D MTD", "90D QTD", "Custom"];

  const handleManualSync = async () => {
    setIsSyncing(true);
    try {
      if (onRefresh) {
        await onRefresh();
      }
    } finally {
      setTimeout(() => setIsSyncing(false), 400);
    }
  };

  const handleReportClick = async () => {
    setIsGeneratingPdf(true);
    try {
      if (onGenerateReport) {
        await onGenerateReport();
      }
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  return (
    <header data-dashboard-surface="header" className={compact ? "grid min-w-0 gap-3" : "grid min-w-0 gap-3 rounded-xl border border-border bg-surface p-4 sm:p-5 xl:grid-cols-[minmax(0,1fr)_auto] xl:items-center"}>
      <div className="min-w-0">
        <h1 className="font-heading text-[18px] leading-6 font-semibold text-heading">Warehouse overview</h1>
        <p className="mt-1 font-body text-base leading-6 text-text-grey">Current operations</p>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2 xl:justify-end">
        {showDateHorizon && <button type="button" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(true)} className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg border border-border bg-surface px-3 font-label text-[14px] font-semibold text-on-surface transition-colors hover:bg-surface-light-grey focus-visible:outline-2 focus-visible:outline-primary"><Filter size={16} aria-hidden="true" />Chart date range <span className="font-normal text-text-grey">{dateHorizon}</span></button>}

        {dataUnavailable && <details className="min-w-0 max-w-full">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl border border-status-pending/40 bg-status-pending/10 px-3 font-label text-[14px] font-semibold leading-5 text-on-surface focus-visible:outline-2 focus-visible:outline-brand-navy [&::-webkit-details-marker]:hidden">
              <AlertTriangle size={16} className="shrink-0 text-status-pending" aria-hidden="true" />
              <span>Data unavailable</span>
            </summary>
            <p className="mt-2 max-w-sm rounded-lg border border-border bg-surface-white p-3 font-body text-[14px] leading-5 text-on-surface">
              Some live dashboard data is unavailable. Affected values are withheld until the data source responds. Refresh the dashboard to try again.
            </p>
            <span className="sr-only" role="status">Some live dashboard data is unavailable.</span>
          </details>}

        <details className="group relative z-30">
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg bg-brand-navy px-3.5 font-label text-[14px] font-semibold text-white transition-colors hover:bg-brand-navy/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
            <Settings2 size={16} aria-hidden="true" />Actions <ChevronDown size={15} aria-hidden="true" className="transition-transform group-open:rotate-180" />
          </summary>
          <div className="absolute right-0 top-full mt-2 flex w-56 flex-col rounded-xl border border-border bg-surface p-2 shadow-elevation-2">
            <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); void handleManualSync(); }} disabled={isSyncing} className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-left font-label text-[14px] font-semibold text-on-surface hover:bg-surface-light-grey focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-60">
              <RefreshCw size={16} aria-hidden="true" className={isSyncing ? "animate-spin" : ""} />Refresh
            </button>
            {canCustomize && onEdit && <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); onEdit(); }} className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-left font-label text-[14px] font-semibold text-on-surface hover:bg-surface-light-grey focus-visible:outline-2 focus-visible:outline-primary">
              <Settings2 size={16} aria-hidden="true" />Edit dashboard
            </button>}
            <button type="button" onClick={(event) => { event.currentTarget.closest("details")?.removeAttribute("open"); void handleReportClick(); }} disabled={isGeneratingPdf} className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-left font-label text-[14px] font-semibold text-on-surface hover:bg-surface-light-grey focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-60">
              {isGeneratingPdf ? <RefreshCw size={16} className="animate-spin" aria-hidden="true" /> : <FileDown size={16} aria-hidden="true" />}
              {isGeneratingPdf ? "Generating report…" : "Export report (PDF)"}
            </button>
          </div>
        </details>
      </div>
      <Modal isOpen={showDateHorizon && filtersOpen} onClose={() => setFiltersOpen(false)} title="Chart date range" size="sm">
        <ModalBody><div role="group" aria-label="Dashboard date range" className="grid grid-cols-1 gap-2 sm:grid-cols-2">{presets.map((preset) => <button key={preset} type="button" aria-pressed={dateHorizon === preset} onClick={() => onDateHorizonChange(preset)} className={`min-h-11 rounded-lg border px-3 text-left font-body text-[14px] font-semibold ${dateHorizon === preset ? "border-primary bg-primary text-white" : "border-border bg-surface text-on-surface hover:bg-surface-light-grey"}`}><CalendarDays size={16} className="mr-2 inline" aria-hidden="true" />{preset}</button>)}</div></ModalBody>
        <ModalFooter><button type="button" onClick={() => setFiltersOpen(false)} className="min-h-11 rounded-lg bg-primary px-4 font-semibold text-white">Done</button></ModalFooter>
      </Modal>
    </header>
  );
}

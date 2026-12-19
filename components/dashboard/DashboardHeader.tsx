"use client";

import React, { useState } from "react";
import {
  RefreshCw,
  FileDown,
  Settings2,
  AlertTriangle,
} from "@/components/ui/icons";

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
    <header className={compact ? "min-w-0" : "min-w-0 rounded-xl border border-border bg-surface p-3"}>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {/* Global Toolbar Controls */}
        <div className={compact ? "flex min-w-0 flex-wrap items-center gap-2" : "flex w-full min-w-0 flex-wrap items-center gap-2"}>
          {/* Date Horizon Switcher */}
          {showDateHorizon && <div className="flex min-h-11 min-w-0 w-full items-center gap-1 overflow-x-auto rounded-lg bg-surface-light-grey p-1 font-label text-[14px] leading-5 font-semibold sm:w-auto">
            {presets.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => onDateHorizonChange(preset)}
                aria-pressed={dateHorizon === preset}
                className={`flex min-h-9 shrink-0 items-center whitespace-nowrap rounded-lg px-3 transition-all ${
                  dateHorizon === preset
                    ? "bg-brand-navy text-white shadow-xs font-semibold"
                    : "text-text-grey hover:text-on-surface hover:bg-surface/60"
                }`}
              >
                {preset}
              </button>
            ))}
          </div>}

          {/* Refresh Button */}
          <button
            type="button"
            onClick={handleManualSync}
            disabled={isSyncing}
            className="inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border border-border bg-surface px-3 font-label text-[14px] leading-5 font-semibold text-text-grey transition-colors hover:bg-surface-light-grey hover:text-on-surface focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary"
            title="Refresh dashboard data"
          >
            <RefreshCw size={16} className={isSyncing ? "animate-spin text-brand-navy" : ""} />
            <span>Refresh</span>
          </button>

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

          {canCustomize && onEdit && (
            <button
              type="button"
              onClick={onEdit}
              className="inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border border-brand-navy bg-surface px-3.5 font-label text-[14px] leading-5 font-semibold text-brand-navy transition-colors hover:bg-surface-light-grey focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy"
            >
              <Settings2 size={16} aria-hidden="true" />
              <span>Edit Dashboard</span>
            </button>
          )}

          {/* Primary Action: Export / Generate Report */}
          <button
            type="button"
            onClick={handleReportClick}
            disabled={isGeneratingPdf}
            className="inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl bg-brand-navy px-3.5 font-label text-[14px] leading-5 font-semibold text-white shadow-xs transition-all hover:bg-brand-navy/90 active:scale-98 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy cursor-pointer"
          >
            {isGeneratingPdf ? (
              <>
                <RefreshCw size={16} className="animate-spin" />
                <span>Generating...</span>
              </>
            ) : (
              <>
                <FileDown size={16} />
                <span>Export Report (PDF)</span>
              </>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}

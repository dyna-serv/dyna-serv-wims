"use client";

import React, { useState } from "react";
import {
  FileText,
  Play,
  Clock,
} from "@/components/ui/icons";
import type { PreBuiltTemplate, ReportFormat } from "./types";

interface TemplateCardGridProps {
  canReadFinancial?: boolean;
  onRunTemplate: (template: PreBuiltTemplate, format: ReportFormat) => void;
  onScheduleTemplate: (template: PreBuiltTemplate) => void;
}

const DEFAULT_TEMPLATES: PreBuiltTemplate[] = [
  {
    id: "tpl-01",
    title: "Master Inventory Valuation & Balance Sheet",
    description: "Executive valuation summary of all active VMI and Trading item lots with aging tier breakdown.",
    category: "Financial",
    lastRunDate: "No run recorded",
    scheduleFrequency: "Daily at 08:00 AM",
    // This is the only prebuilt report with a live PDF renderer. Keep the
    // picker truthful until the other report artifact routes are implemented.
    supportedFormats: ["PDF"],
    recordCount: 0,
    estimatedGenerationSec: 2,
  },
  {
    id: "tpl-02",
    title: "VMI Storage & CBM Reconciliation Statement",
    description: "Monthly customer billable CBM logs, dwell days, and accrued storage charges ready for invoicing.",
    category: "Settlement",
    lastRunDate: "No run recorded",
    scheduleFrequency: "Monthly on 1st",
    supportedFormats: [],
    recordCount: 0,
    estimatedGenerationSec: 3,
  },
  {
    id: "tpl-03",
    title: "Warehouse Throughput & Movement Audit",
    description: "Detailed inbound receipts, outbound picks, and internal transfer transactions with badge operator signatures.",
    category: "Operations",
    lastRunDate: "No run recorded",
    scheduleFrequency: "Weekly on Monday",
    supportedFormats: [],
    recordCount: 0,
    estimatedGenerationSec: 4,
  },
  {
    id: "tpl-04",
    title: "Delivery OTIF & Carrier SLA Performance",
    description: "On-time in-full delivery metrics, lead time distributions, and carrier damage claim rates.",
    category: "Operations",
    lastRunDate: "No run recorded",
    scheduleFrequency: "Weekly on Friday",
    supportedFormats: [],
    recordCount: 0,
    estimatedGenerationSec: 2,
  },
  {
    id: "tpl-05",
    title: "Trading Revenue & Realized Margin Report",
    description: "Consolidated sales revenue vs. cost of goods sold (COGS) with product line margin percentages.",
    category: "Financial",
    lastRunDate: "No run recorded",
    scheduleFrequency: "Monthly on End",
    supportedFormats: [],
    recordCount: 0,
    estimatedGenerationSec: 3,
  },
];

export function TemplateCardGrid({
  canReadFinancial = false,
  onRunTemplate,
  onScheduleTemplate,
}: TemplateCardGridProps) {
  const templates: PreBuiltTemplate[] = DEFAULT_TEMPLATES.filter(
    (template) => template.supportedFormats.length > 0 &&
      (canReadFinancial || (template.category !== "Financial" && template.category !== "Settlement")),
  );
  const [selectedFormats, setSelectedFormats] = useState<Record<string, ReportFormat>>({
    "tpl-01": "PDF",
    "tpl-02": "PDF",
    "tpl-03": "CSV",
    "tpl-04": "PDF",
    "tpl-05": "PDF",
  });

  const handleFormatChange = (templateId: string, format: ReportFormat) => {
    setSelectedFormats((prev) => ({ ...prev, [templateId]: format }));
  };

  return (
    <div className="@container space-y-4">
      <div>
        <h3 className="flex items-center gap-2 font-heading text-headline-sm font-bold text-brand-navy dark:text-zinc-100">
          <FileText size={18} className="text-brand-navy dark:text-blue-400" aria-hidden="true" />
          Pre-Built Report Templates &amp; Quick Runners
        </h3>
        <p className="mt-0.5 font-body text-body-sm text-text-grey">
          One-tap report execution and automated cron schedules for instant operational audit exports.
        </p>
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-4 @5xl:grid-cols-2 @7xl:grid-cols-3">
        {templates.map((tpl) => {
          const activeFormat = selectedFormats[tpl.id] ?? tpl.supportedFormats[0];

          return (
            <article
              key={tpl.id}
              className="flex min-w-0 flex-col justify-between rounded-2xl border border-outline-variant/30 bg-surface-white p-4 shadow-elevation-1 transition-shadow hover:shadow-md"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`rounded-full border px-2.5 py-1 font-mono text-[10px] font-bold ${
                      tpl.category === "Financial"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : tpl.category === "Settlement"
                        ? "border-blue-200 bg-blue-50 text-blue-800"
                        : "border-purple-200 bg-purple-50 text-purple-800"
                    }`}
                  >
                    {tpl.category}
                  </span>

                  <span className="flex items-center gap-1 font-mono text-[10px] text-text-grey">
                    <Clock size={12} aria-hidden="true" />
                    {tpl.estimatedGenerationSec}s run · {tpl.recordCount.toLocaleString()} rows
                  </span>
                </div>

                <h4 className="mt-2.5 font-heading text-body-md font-bold text-brand-navy">
                  {tpl.title}
                </h4>

                <p className="mt-1 line-clamp-2 font-body text-body-sm text-text-grey">
                  {tpl.description}
                </p>

                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-outline-variant/30 bg-background p-3 font-mono text-[11px] text-text-grey">
                  <div>
                    <span className="block text-[10px] uppercase text-text-grey">Records:</span>
                    <span className="font-bold text-on-surface">{tpl.recordCount.toLocaleString()}</span>
                  </div>
                  <div className="border-l border-outline-variant pl-4">
                    <span className="block text-[10px] uppercase text-text-grey">Schedule:</span>
                    <span className="font-semibold text-on-surface">{tpl.scheduleFrequency}</span>
                  </div>
                </div>
              </div>

              <div className="mt-4 flex flex-col flex-wrap gap-3 border-t border-outline-variant/30 pt-3 @md:flex-row @md:items-center @md:justify-between">
                <div role="group" aria-label={`Export format for ${tpl.title}`} className="flex flex-wrap items-center gap-1">
                  {tpl.supportedFormats.map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      aria-pressed={activeFormat === fmt}
                      onClick={() => handleFormatChange(tpl.id, fmt)}
                      className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg px-2.5 font-mono text-[10px] font-bold transition-colors active:scale-95 focus-visible:outline-2 focus-visible:outline-brand-navy focus-visible:outline-offset-2 ${
                        activeFormat === fmt
                          ? "bg-brand-navy text-white"
                          : "bg-background text-text-secondary hover:bg-outline-variant/30"
                      }`}
                    >
                      {fmt}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onScheduleTemplate(tpl)}
                    className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-outline-variant bg-surface-white px-3 font-label text-label font-bold text-brand-navy transition-colors hover:bg-background active:scale-95 focus-visible:outline-2 focus-visible:outline-brand-navy focus-visible:outline-offset-2"
                  >
                    <Clock size={14} aria-hidden="true" />
                    <span>Schedule</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRunTemplate(tpl, activeFormat)}
                    className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-brand-navy px-3 font-label text-label font-bold text-white transition-colors hover:bg-brand-navy/90 active:scale-95 focus-visible:outline-2 focus-visible:outline-brand-navy focus-visible:outline-offset-2"
                  >
                    <Play size={14} fill="currentColor" aria-hidden="true" />
                    <span>Run</span>
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

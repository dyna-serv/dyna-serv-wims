"use client";

import React, { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import type {
  VmiBillingRow,
  ReportArchiveItem,
  PreBuiltTemplate,
  ReportFormat,
  ReportCategory,
  TradingMarginRow,
  TradingCategoryPerformance,
  MovementThroughputDatum,
  DeliverySlaDatum,
  CustomReportPreviewRow,
} from "./types";
import type { HeatmapCellDatum } from "@/components/dashboard/types";
import { ReportsHeader } from "./ReportsHeader";
import { ReportKpis } from "./ReportKpis";
import type { PeriodComparison } from "@/components/analytics/types";
import { VmiBillingTable } from "./VmiBillingTable";
import { TradingMarginSection } from "./TradingMarginSection";
import { ThroughputSection } from "./ThroughputSection";
import { DeliveryPerformanceReport } from "./DeliveryPerformanceReport";
import { MonthlyHeatmap } from "@/components/dashboard/MonthlyHeatmap";
import { TemplateCardGrid } from "./TemplateCardGrid";
import { ReportArchiveTable } from "./ReportArchiveTable";
import { VmiAuditModal } from "./VmiAuditModal";
import { toast, Toaster } from "@/components/ui/boardui/Toast";
import { exportRawTransactionsCsvAction } from "@/lib/actions/reports";
import type { DocumentTemplate } from "@/lib/documents/document-template";
import { ReportWorkspace } from "./ReportWorkspace";
import { reportRangeFromParams, type ReportRange } from "@/lib/reports/filters";
import { ModelMonetizationPanel } from "@/components/reports/ModelMonetizationPanel";
import type { ModelMonetizationReport } from "@/lib/analytics/queries/monetization";

export interface WarehouseReportsHubProps {
  /** @deprecated Retained for callers during migration to the period-comparison KPI. */
  kpis?: { valuationTotal?: number; vmiAccruedStorage?: number; tradingGrossRevenue?: number; tradingMarginPct?: number; tradingCogs?: number; otifRatePct?: number; activeLotsCount: number };
  movementComparison?: PeriodComparison;
  vmiBillingRows?: VmiBillingRow[];
  tradingMargin?: {
    marginHistory: TradingMarginRow[];
    categoryBreakdown: TradingCategoryPerformance[];
  };
  throughput?: MovementThroughputDatum[];
  deliverySla?: DeliverySlaDatum[];
  archiveItems?: ReportArchiveItem[];
  heatmap?: HeatmapCellDatum[][];
  heatmapMonth?: { year: number; month: number };
  canReadFinancial?: boolean;
  canExport?: boolean;
  accountId?: string;
  reportRange?: ReportRange;
  monetization?: ModelMonetizationReport;
  documentTemplate?: DocumentTemplate;
}

export function WarehouseReportsHub({
  movementComparison,
  vmiBillingRows,
  tradingMargin,
  throughput,
  deliverySla,
  archiveItems,
  heatmap,
  heatmapMonth,
  canReadFinancial = false,
  canExport = false,
  accountId = "",
  reportRange = reportRangeFromParams({}),
  monetization,
}: WarehouseReportsHubProps) {
  const router = useRouter();
  const applyRange = useCallback((range: ReportRange) => {
    const url = new URL(window.location.href);
    url.searchParams.set("from", range.from);
    url.searchParams.set("to", range.to);
    url.searchParams.set("interval", range.interval);
    url.searchParams.set("flow", range.flow);
    router.replace(`${url.pathname}?${url.searchParams.toString()}`, { scroll: false });
  }, [router]);
  const activeThroughput = throughput;
  const activeTradingMargin = tradingMargin;
  const activeDeliverySla = deliverySla;

  const activeVmiBillingRows = vmiBillingRows;

  // Modal States
  const [isAuditModalOpen, setIsAuditModalOpen] = useState(false);
  const [auditRow, setAuditRow] = useState<VmiBillingRow | null>(null);

  const isReportOverlayOpen = isAuditModalOpen;

  // BoardUI slice 9: these used to be two pieces of local state plus inline
  // banner markup, with a copy of the same markup in OperationsDashboard that
  // had already drifted. They are the shared toast region now; this screen is
  // an office surface, which is the only kind that raises a toast.
  const showToast = (msg: string) => toast.success(msg);
  const showError = (msg: string) => toast.error(msg);

  // Download the generated file in this tab so authorization and server errors
  // are handled here instead of opening a blank tab with an invisible failure.
  const handleGeneratePdf = async (templateId = "tpl-01") => {
    try {
      const endpoint = templateId === "tpl-01"
        ? "/api/dashboard/inventory-pdf"
        : `/api/reports/templates/${templateId}?${new URLSearchParams({
            from: reportRange.from,
            to: reportRange.to,
            interval: reportRange.interval,
            flow: reportRange.flow,
          }).toString()}`;
      const response = await fetch(endpoint);
      if (!response.ok) {
        showError(response.status === 401 || response.status === 403
          ? "You do not have access to generate this report PDF. Contact an administrator if you need access."
          : "The report PDF could not be generated. Try again.");
        return;
      }
      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.toLowerCase().includes("application/pdf")) {
        showError("The report PDF could not be generated. Try again.");
        return;
      }
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      const disposition = response.headers.get("content-disposition") ?? "";
      const filename = disposition.match(/filename="?([^";]+)"?/i)?.[1];
      link.download = filename ?? `wms-report-${templateId}-${new Date().toISOString().slice(0, 10)}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      showToast("The report PDF download has started. Check your downloads.");
    } catch (error) {
      console.error("Unable to generate report PDF:", error);
      showError("The report PDF could not be generated. Check your connection and try again.");
    }
  };

  const handleQuickGeneratePdf = () => handleGeneratePdf("tpl-01");

  const handleAuditDwellTime = (row: VmiBillingRow) => {
    setAuditRow(row);
    setIsAuditModalOpen(true);
  };

  const handleRunTemplate = (template: PreBuiltTemplate, format: ReportFormat) => {
    const financialTemplate = template.category === "Financial" || template.category === "Settlement";
    if (format === "PDF" && canExport && (!financialTemplate || canReadFinancial)) {
      void handleGeneratePdf(template.id);
    } else {
      showError(!canExport
        ? "You do not have access to export reports. Contact an administrator if you need access."
        : "You do not have access to this financial report.");
    }
  };

  const handleScheduleTemplate = (template: PreBuiltTemplate) => {
    showError(`Scheduling for "${template.title}" is not available until the report job contract is connected.`);
  };

  const handleDownloadReport = (item: ReportArchiveItem) => {
    if (!item.downloadUrl) {
      showError(`The archived artifact for ${item.reportName} is not available.`);
      return;
    }
    const link = document.createElement("a");
    link.href = item.downloadUrl;
    link.download = item.reportName;
    link.target = "_blank";
    link.rel = "noreferrer";
    document.body.appendChild(link);
    link.click();
    link.remove();
    // Started, not finished: the guide's pending row, not its success row.
    toast.info(`Download started for ${item.reportName}. It will finish in your browser.`);
  };

  const handleShareReport = async (item: ReportArchiveItem) => {
    if (!item.downloadUrl) {
      showError(`The archived artifact for ${item.reportName} is not available to share.`);
      return;
    }
    try {
      await navigator.clipboard.writeText(new URL(item.downloadUrl, window.location.origin).toString());
    showToast(`Secure link for ${item.reportName} copied. Paste it where you need it.`);
    } catch {
      showError("The secure link could not be copied. Please use Download instead.");
    }
  };

  const handlePreviewReport = (item: ReportArchiveItem) => {
    if (!item.downloadUrl) {
      showError(`The archived artifact for ${item.reportName} is not available.`);
      return;
    }
    window.open(item.downloadUrl, "_blank", "noopener,noreferrer");
  };

  // Live Raw Ledger Export Action
  const handleExportRawData = async (format: "csv" | "xlsx") => {
    try {
      const res = await exportRawTransactionsCsvAction(format);
      if (res.success && (res.csvContent || res.fileContentBase64)) {
        const fileContentBase64 = res.fileContentBase64;
        const blob = fileContentBase64
          ? new Blob([
              Uint8Array.from(atob(fileContentBase64), (character) => character.charCodeAt(0)),
            ], { type: res.mimeType })
          : new Blob([res.csvContent ?? ""], { type: res.mimeType || "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.setAttribute("href", url);
        link.setAttribute("download", res.filename || "dyna-serv-ledger.csv");
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        showToast(res.message);
      } else {
        showError(res.message || "Failed to export raw transactions.");
      }
    } catch (err) {
      console.error(err);
      showError("Error exporting raw transaction data.");
    }
  };

  return (
    <div className="space-y-5">
      {/* ── 1. Global Header & Control Toolbar ────────────────────────────── */}
      <ReportsHeader
        key={`${reportRange.from}-${reportRange.to}-${reportRange.interval}-${reportRange.flow}`}
        range={reportRange}
        accountId={accountId}
        onApplyRange={applyRange}
        canExport={canExport}
        canReadFinancial={canReadFinancial}
        onQuickGeneratePdf={handleQuickGeneratePdf}
        onExportRawData={handleExportRawData}
      />

      <Toaster />

      {!isReportOverlayOpen && <ReportWorkspace
        accountId={accountId}
        canReadFinancial={canReadFinancial}
        panels={{
          overview: <ReportKpis comparison={movementComparison} />,
          throughput: <ThroughputSection initialData={activeThroughput} />,
          conformance: <DeliveryPerformanceReport initialData={activeDeliverySla} />,
          heatmap: <MonthlyHeatmap initialGrid={heatmap} selectedMonth={heatmapMonth} />,
          ...(canReadFinancial ? { monetization: <ModelMonetizationPanel report={monetization} range={reportRange} /> } : {}),
          ...(canReadFinancial ? {
            vmi: <VmiBillingTable initialData={activeVmiBillingRows} onAuditDwellTime={handleAuditDwellTime} />,
            trading: <TradingMarginSection initialData={activeTradingMargin} />,
          } : {}),
          archive: <section className="space-y-4">
            <TemplateCardGrid canReadFinancial={canReadFinancial} onRunTemplate={handleRunTemplate} onScheduleTemplate={handleScheduleTemplate} />
            {archiveItems === undefined ? <p role="status" className="rounded-xl border border-border bg-surface-white p-4 text-[14px] text-text-grey">The report archive is unavailable. Refresh the page to try again.</p> : <ReportArchiveTable initialData={archiveItems} onDownloadReport={handleDownloadReport} onShareReport={handleShareReport} onPreviewReport={handlePreviewReport} />}
          </section>,
        }}
      />}

      {/* ── 10. VMI Daily CBM & Dwell Time Audit Modal ────────────────────── */}
      <VmiAuditModal
        isOpen={isAuditModalOpen}
        onClose={() => setIsAuditModalOpen(false)}
        row={auditRow}
      />
    </div>
  );
}

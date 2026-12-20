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
import { ReportKpis, type ReportKpisProps } from "./ReportKpis";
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

export interface WarehouseReportsHubProps {
  kpis?: ReportKpisProps["kpis"];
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
  documentTemplate?: DocumentTemplate;
}

export function WarehouseReportsHub({
  kpis,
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
  const activeKpis = kpis;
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
  const handleQuickGeneratePdf = async () => {
    try {
      const response = await fetch("/api/dashboard/inventory-pdf");
      if (!response.ok) {
        showError(response.status === 401 || response.status === 403
          ? "You do not have access to generate this inventory PDF. Contact an administrator if you need access."
          : "The inventory PDF could not be generated. Try again.");
        return;
      }
      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.toLowerCase().includes("application/pdf")) {
        showError("The inventory PDF could not be generated. Try again.");
        return;
      }
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `wms-operations-inventory-report-${new Date().toISOString().slice(0, 10)}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      showToast("The inventory PDF download has started. Check your downloads.");
    } catch (error) {
      console.error("Unable to generate inventory PDF:", error);
      showError("The inventory PDF could not be generated. Check your connection and try again.");
    }
  };

  const handleAuditDwellTime = (row: VmiBillingRow) => {
    setAuditRow(row);
    setIsAuditModalOpen(true);
  };

  const handleRunTemplate = (template: PreBuiltTemplate, format: ReportFormat) => {
    if (template.id === "tpl-01" && format === "PDF" && canReadFinancial && canExport) {
      void handleQuickGeneratePdf();
    } else {
      showError(`${format} export for this template is unavailable. Use the transaction export or an available report panel.`);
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
          overview: <ReportKpis kpis={activeKpis} canReadFinancial={canReadFinancial} />,
          throughput: <ThroughputSection initialData={activeThroughput} />,
          conformance: <DeliveryPerformanceReport initialData={activeDeliverySla} />,
          heatmap: <MonthlyHeatmap initialGrid={heatmap} selectedMonth={heatmapMonth} />,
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

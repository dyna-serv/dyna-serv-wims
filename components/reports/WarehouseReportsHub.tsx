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
import { CustomReportBuilderModal } from "./CustomReportBuilderModal";
import { VmiAuditModal } from "./VmiAuditModal";
import { toast, Toaster } from "@/components/ui/boardui/Toast";
import { exportRawTransactionsCsvAction, generateCustomReportAction } from "@/lib/actions/reports";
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
  const customReportPreviewData = React.useMemo<Record<string, CustomReportPreviewRow[]>>(
    () => ({
      "Consignor / Vendor Organization": (activeVmiBillingRows ?? []).map((row) => ({
        name: row.clientName,
        flow: "VMI",
        cbm: row.occupiedCbm,
        valuation: null,
        marginPct: null,
        volumeQty: null,
        otifPct: null,
        dwellDays: row.unbilledDays,
        accrualUsd: row.mtdAccruedStorage,
      })),
    }),
    [activeVmiBillingRows]
  );

  // Modal States
  const [isAuditModalOpen, setIsAuditModalOpen] = useState(false);
  const [auditRow, setAuditRow] = useState<VmiBillingRow | null>(null);

  const [isBuilderOpen, setIsBuilderOpen] = useState(false);
  const isReportOverlayOpen = isBuilderOpen || isAuditModalOpen;

  // BoardUI slice 9: these used to be two pieces of local state plus inline
  // banner markup, with a copy of the same markup in OperationsDashboard that
  // had already drifted. They are the shared toast region now; this screen is
  // an office surface, which is the only kind that raises a toast.
  const showToast = (msg: string) => toast.success(msg);
  const showError = (msg: string) => toast.error(msg);

  // Quick PDF Generator
  const handleQuickGeneratePdf = () => {
    window.open("/api/dashboard/inventory-pdf", "_blank", "noopener,noreferrer");
  };

  const handleAuditDwellTime = (row: VmiBillingRow) => {
    setAuditRow(row);
    setIsAuditModalOpen(true);
  };

  const handleRunTemplate = (template: PreBuiltTemplate, format: ReportFormat) => {
    if (template.id === "tpl-01" && format === "PDF" && canReadFinancial && canExport) {
      handleQuickGeneratePdf();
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

  const handleCustomBuildComplete = async (config: {
    title: string;
    category: ReportCategory;
    format: ReportFormat;
    metrics: string[];
    dimensions: string[];
  }) => {
    try {
      const res = await generateCustomReportAction(config);
      if (res.success) {
        showToast(res.message);
      } else {
        showError(res.message);
      }
    } catch (err) {
      console.error(err);
      showError("Failed to build custom report.");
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
        onOpenReportBuilder={() => setIsBuilderOpen(true)}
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

      {/* ── 9. Interactive Custom Report Builder Modal ────────────────────── */}
      <CustomReportBuilderModal
        isOpen={isBuilderOpen}
        onClose={() => setIsBuilderOpen(false)}
        onBuildComplete={handleCustomBuildComplete}
        previewData={customReportPreviewData}
      />

      {/* ── 10. VMI Daily CBM & Dwell Time Audit Modal ────────────────────── */}
      <VmiAuditModal
        isOpen={isAuditModalOpen}
        onClose={() => setIsAuditModalOpen(false)}
        row={auditRow}
      />
    </div>
  );
}

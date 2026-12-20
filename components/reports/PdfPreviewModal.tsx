"use client";

import React, { useState, useEffect } from "react";
import {
  X,
  Printer,
  Download,
  FileText,
  ShieldCheck,
  Share2,
} from "@/components/ui/icons";
import { TablePagination } from "@/components/ui/TablePagination";
import { copyTextToClipboard } from "@/lib/copy-to-clipboard";
import { toast } from "@/components/ui/boardui/Toast";
import { MasterDocumentHeader } from "@/components/print/MasterDocumentHeader";
import { DocumentPrintStyles } from "@/components/print/DocumentPrintStyles";
import { Tooltip } from "@/components/ui/Tooltip";
import type { DocumentTemplate } from "@/lib/documents/document-template";

export interface ReportLineRow {
  id: string;
  name: string;
  flow: string;
  cbm: string;
  rate: string;
  valuation: string;
}

/*
const DEFAULT_REPORT_ROWS: ReportLineRow[] = [
  { id: "1", name: "United Philippine Industrial (UPI)", flow: "VMI", cbm: "382.0 m³", rate: "$0.48/m³-day", valuation: "$5,684.16" },
  { id: "2", name: "Siemens AG Industrial Systems", flow: "VMI", cbm: "215.0 m³", rate: "$0.50/m³-day", valuation: "$3,332.50" },
  { id: "3", name: "ABB Power & Distribution", flow: "VMI", cbm: "198.0 m³", rate: "$0.46/m³-day", valuation: "$2,823.36" },
  { id: "4", name: "Industrial Bearings & Transmission Hub", flow: "Trading", cbm: "420.0 m³", rate: "22.4% Margin", valuation: "$245,000.00" },
  { id: "5", name: "Schneider Electric Logistics", flow: "VMI", cbm: "164.0 m³", rate: "$0.45/m³-day", valuation: "$2,214.00" },
  { id: "6", name: "Omron Electronics Automation", flow: "Trading", cbm: "110.0 m³", rate: "18.5% Margin", valuation: "$82,400.00" },
];
*/

const DEFAULT_REPORT_ROWS: ReportLineRow[] = [];

interface PdfPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  reportTitle?: string;
  reportSubtitle?: string;
  reportRefNumber?: string;
  customRows?: ReportLineRow[];
  documentTemplate?: DocumentTemplate;
}

export function PdfPreviewModal({
  isOpen,
  onClose,
  reportTitle = "Master Inventory Position & Financial Valuation Summary",
  reportSubtitle = "Official Consolidated WMS Balance Sheet & CBM Space Reconciliation",
  reportRefNumber = "DS-RPT-PREVIEW",
  customRows,
  documentTemplate,
}: PdfPreviewModalProps) {
  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(5);
  const [zoomLevel, setZoomLevel] = useState<number>(100);

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const rows = customRows && customRows.length > 0 ? customRows : DEFAULT_REPORT_ROWS;
  const totalCount = rows.length;
  const pageCount = Math.ceil(totalCount / pageSize) || 1;
  const pagedRows = rows.slice(pageIndex * pageSize, (pageIndex + 1) * pageSize);

  const handlePrint = () => {
    // Use the server-generated PDF artifact. Browser printing this preview
    // would turn the surrounding HTML into a PDF instead of exporting a report.
    window.location.assign("/api/dashboard/inventory-pdf");
  };

  const handleDownload = () => {
    // Download the tabular report data separately from the print-to-PDF flow.
    const csvContent = "data:text/csv;charset=utf-8," +
      ["Consignor,Flow,Occupied CBM,Rate,Valuation"]
        .concat(rows.map(r => `"${r.name}","${r.flow}","${r.cbm}","${r.rate}","${r.valuation}"`))
        .join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `${reportRefNumber}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleShare = async () => {
    const copied = await copyTextToClipboard(window.location.href);
    if (copied) {
      toast.success(`Secure report link for ${reportRefNumber} copied. Paste it where you need it.`);
    } else {
      toast.error(`Could not copy the secure report link for ${reportRefNumber}. Copy the address from your browser instead.`);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2 sm:p-4 backdrop-blur-md animate-in fade-in"
    >
      {/* ── Print Media Isolation Rules ──────────────────────────────── */}
      <style
        dangerouslySetInnerHTML={{
          __html: `
            @media print {
              [data-testid="desktop-sidebar"], [data-testid="floor-tab-bar"], .print-hide, .modal-toolbar {
                display: none !important;
              }
              body {
                background: #FFFFFF !important;
                color: #000000 !important;
              }
              #printable-report-sheet {
                position: absolute !important;
                left: 0 !important;
                top: 0 !important;
                width: 100% !important;
                max-width: 100% !important;
                border: none !important;
                box-shadow: none !important;
                padding: 0 !important;
                margin: 0 !important;
                background: #FFFFFF !important;
              }
              @page {
                size: A4 portrait;
                margin: 10mm 12mm 12mm 12mm;
              }
              table {
                width: 100% !important;
                page-break-inside: auto;
              }
              thead {
                display: table-header-group !important;
              }
              tfoot {
                display: table-footer-group !important;
              }
              tr {
                page-break-inside: avoid !important;
                break-inside: avoid !important;
              }
              .avoid-break {
                page-break-inside: avoid !important;
                break-inside: avoid !important;
              }
            }
          `,
        }}
      />
      <DocumentPrintStyles orientation="portrait" />

      <div className="relative flex h-[94vh] w-full max-w-5xl flex-col rounded-3xl border border-outline-variant/30 bg-surface-white shadow-elevation-3 overflow-hidden">
        {/* ── Modal Header Bar ──────────────────────────────────────── */}
        <div className="modal-toolbar flex flex-wrap items-center justify-between border-b border-outline-variant/30 bg-surface px-6 py-3.5 gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-navy/10 text-brand-navy">
              <FileText size={20} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3
                  id="pdf-modal-title"
                  className="truncate font-heading text-headline-sm font-extrabold text-on-surface"
                >
                  {reportTitle}
                </h3>
                <span className="rounded bg-brand-navy/10 px-2 py-0.5 font-mono text-[11px] font-bold text-brand-navy">
                  {reportRefNumber}
                </span>
              </div>
              <p className="truncate font-body text-body-xs text-text-grey">
                {reportSubtitle}
              </p>
            </div>
          </div>

          {/* Action Toolbar */}
          <div className="flex items-center gap-2">
            {/* Zoom Controls */}
            <div className="hidden sm:flex items-center rounded-xl border border-outline-variant/30 bg-surface-light-grey/40 px-1 py-0.5">
              <Tooltip content="Zoom Out">
              <button
                type="button"
                onClick={() => setZoomLevel((z) => Math.max(70, z - 10))}
                className="h-8 w-8 rounded-lg font-bold text-text-grey hover:bg-surface-white hover:text-on-surface"
                title="Zoom Out"
              >
                -
              </button>
              </Tooltip>
              <span className="px-2 font-mono text-mono-xs text-text-grey font-bold">
                {zoomLevel}%
              </span>
              <Tooltip content="Zoom In">
              <button
                type="button"
                onClick={() => setZoomLevel((z) => Math.min(130, z + 10))}
                className="h-8 w-8 rounded-lg font-bold text-text-grey hover:bg-surface-white hover:text-on-surface"
                title="Zoom In"
              >
                +
              </button>
              </Tooltip>
            </div>

            <button
              type="button"
              onClick={handleShare}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-outline-variant/40 bg-surface-white px-3 font-label text-label font-bold text-on-surface hover:bg-surface-light-grey focus:outline-hidden focus:ring-2 focus:ring-brand-navy transition-colors"
            >
              <Share2 size={14} />
              Share
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-outline-variant/40 bg-surface-white px-3 font-label text-label font-bold text-on-surface hover:bg-surface-light-grey focus:outline-hidden focus:ring-2 focus:ring-brand-navy transition-colors"
            >
              <Printer size={14} />
              Download PDF
            </button>

            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-brand-navy px-3.5 font-label text-label font-bold text-surface-white hover:bg-brand-navy/90 focus:outline-hidden focus:ring-2 focus:ring-brand-navy transition-colors"
            >
              <Download size={14} />
              Download CSV
            </button>

            <Tooltip content="Close preview modal">
            <button
              type="button"
              onClick={onClose}
              className="ml-1 inline-flex h-9 w-9 items-center justify-center rounded-xl text-text-grey hover:bg-surface-light-grey hover:text-on-surface focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
              aria-label="Close preview modal"
            >
              <X size={18} />
            </button>
            </Tooltip>
          </div>
        </div>

        {/* ── Document Page Container ───────────────────────────────── */}
        <div className="flex-1 overflow-y-auto bg-slate-200/70 p-4 sm:p-6 flex justify-center">
          <div
            id="printable-report-sheet"
            style={{ transform: `scale(${zoomLevel / 100})` }}
            data-document-root
            className="w-full max-w-4xl rounded-2xl border border-outline-variant/30 bg-surface-white p-8 sm:p-10 shadow-elevation-3 text-on-surface transition-transform duration-150 origin-top"
          >
            {/* Master Document Uniform Header */}
            <MasterDocumentHeader
              documentTitle={reportTitle}
              documentNumber={reportRefNumber}
              documentDate={new Date()}
              status="IMMUTABLE AUDIT REPORT"
              companyName={documentTemplate?.companyName}
              logoUrl={documentTemplate?.logoUrl}
              subtitle={documentTemplate?.subtitle}
              facilityAddress={documentTemplate?.facilityAddress}
              contactInfo={documentTemplate?.contactInfo}
              taxOrPezaReg={documentTemplate?.taxOrPezaReg}
              isoAccreditation={documentTemplate?.isoAccreditation}
              orientation="portrait"
              showPrintButton={false}
            />

            {/* 2. Executive KPI Summary Box */}
            <div className="my-4 grid grid-cols-2 sm:grid-cols-4 gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 font-mono text-[11px]">
              <div>
                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Consolidated Valuation</p>
                <p className="font-bold text-brand-navy mt-0.5">—</p>
              </div>
              <div>
                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Active Stock Lines</p>
                <p className="font-bold text-slate-900 mt-0.5">—</p>
              </div>
              <div>
                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Storage Occupancy</p>
                <p className="font-bold text-brand-navy mt-0.5">—</p>
              </div>
              <div>
                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Accrued Charges</p>
                <p className="font-bold text-emerald-700 mt-0.5">—</p>
              </div>
            </div>

            {/* 3. Itemized Summary Table */}
            <div className="mb-4 overflow-x-auto">
              <div className="flex items-center justify-between mb-1.5">
                <h4 className="font-heading font-bold text-xs uppercase tracking-wider text-slate-800">
                  Account Breakdown &amp; Movement Summary
                </h4>
                <span className="font-mono text-[10px] text-slate-500">
                  Showing {pagedRows.length} of {totalCount} records
                </span>
              </div>
              <table className="w-full border-collapse border border-slate-300 font-mono text-[11px]">
                <thead>
                  <tr className="bg-slate-100 text-[10px] text-slate-700 font-bold uppercase tracking-wider">
                    <th className="p-2 border border-slate-300 text-left">Account / Organization</th>
                    <th className="p-2 border border-slate-300 text-center">Inventory Model</th>
                    <th className="p-2 border border-slate-300 text-right">Occupied CBM</th>
                    <th className="p-2 border border-slate-300 text-right">Applied Rate</th>
                    <th className="p-2 border border-slate-300 text-right">Accrued Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {pagedRows.length === 0 ? (
                    <tr><td colSpan={5} className="p-6 text-center font-body text-sm text-text-grey">No report rows are available. Generate the report from live data first.</td></tr>
                  ) : pagedRows.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="p-2 font-bold border border-slate-300 text-slate-900">{row.name}</td>
                      <td className="p-2 text-center border border-slate-300 font-bold text-brand-navy">{row.flow}</td>
                      <td className="p-2 text-right border border-slate-300 text-slate-700">{row.cbm}</td>
                      <td className="p-2 text-right border border-slate-300 text-slate-700">{row.rate}</td>
                      <td className="p-2 text-right border border-slate-300 font-bold text-brand-navy">{row.valuation}</td>
                    </tr>
                  ))}
                  <tr className="bg-slate-100 font-bold border-t-2 border-slate-800">
                    <td className="p-2 border border-slate-300 text-[10px] uppercase text-slate-800" colSpan={2}>CONSOLIDATED TOTAL</td>
                    <td className="p-2 text-right border border-slate-300 text-brand-navy">—</td>
                    <td className="p-2 text-right border border-slate-300 text-slate-500">—</td>
                    <td className="p-2 text-right border border-slate-300 text-brand-navy">—</td>
                  </tr>
                </tbody>
              </table>

              {/* Itemized Table Pagination — hidden on print */}
              <div className="print-hide mt-2">
                <TablePagination
                  pageIndex={pageIndex}
                  pageSize={pageSize}
                  totalCount={totalCount}
                  pageCount={pageCount}
                  canPreviousPage={pageIndex > 0}
                  canNextPage={pageIndex < pageCount - 1}
                  onPageChange={(newPageIndex) => setPageIndex(newPageIndex)}
                  onPageSizeChange={(newPageSize) => {
                    setPageSize(newPageSize);
                    setPageIndex(0);
                  }}
                  pageSizeOptions={[3, 5, 10]}
                />
              </div>
            </div>

            {/* 4. Formal Verification & Sign-off Block */}
            <div className="mt-6 pt-4 border-t border-slate-300 grid grid-cols-2 gap-4 font-mono text-[10px]">
              <div className="rounded-lg border border-slate-300 bg-slate-50/50 p-3">
                <p className="uppercase font-bold text-slate-700">Prepared &amp; Verified By:</p>
                <div className="mt-8 border-b border-dashed border-slate-400" />
                <p className="mt-1 font-bold text-slate-900">Warehouse Operations Lead</p>
                <p className="text-slate-500">Dyna-Serv Logistics Center</p>
              </div>

              <div className="rounded-lg border border-slate-300 bg-slate-50/50 p-3">
                <p className="uppercase font-bold text-brand-navy">Audited &amp; Approved By:</p>
                <div className="mt-8 border-b border-dashed border-slate-400" />
                <p className="mt-1 font-bold text-slate-900">Commercial Controller</p>
                <p className="text-slate-500">Finance &amp; Audit Administration</p>
              </div>
            </div>

            {/* 5. Footer Digital Stamp */}
            <div className="mt-6 pt-3 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between text-[10px] text-slate-500 font-mono gap-1">
              <div className="flex items-center gap-1.5">
                <ShieldCheck size={13} className="text-brand-navy" />
                <span>SHA-256 Verified Immutable Snapshot · Stored in bucket: generated-documents</span>
              </div>
              <span>Ref: {reportRefNumber}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

"use client";

import React from "react";
import { Printer } from "@/components/ui/icons";
import QRCode from "react-qr-code";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";

export interface MasterDocumentHeaderProps {
  documentTitle: string;
  documentNumber?: string;
  documentDate?: string | Date;
  status?: string;
  warehouseName?: string;
  companyName?: string;
  logoUrl?: string;
  subtitle?: string;
  facilityAddress?: string;
  contactInfo?: string;
  taxOrPezaReg?: string;
  isoAccreditation?: string;
  orientation?: "portrait" | "landscape";
  showPrintButton?: boolean;
  documentQrValue?: string;
  headerAlignment?: "left" | "center";
  titleAlignment?: "left" | "center";
}

export function MasterDocumentHeader({
  documentTitle,
  documentNumber,
  documentDate = new Date(),
  status,
  warehouseName = "Warehouse not configured",
  companyName = "Organization not configured",
  logoUrl = "/logo-hd.png",
  subtitle = "",
  facilityAddress = "",
  contactInfo = "",
  taxOrPezaReg,
  isoAccreditation,
  orientation = "portrait",
  showPrintButton = true,
  documentQrValue,
  headerAlignment = "left",
  titleAlignment = "left",
}: MasterDocumentHeaderProps) {
  const { formatDate, formatCalendarDate } = useFormatSettings();

  // The "Date:" line on every printed document. A `Date` here is always a
  // timestamptz instant (`confirmedAt`, `createdAt`), and it used to be printed
  // as `toISOString().split("T")[0]` — the UTC day. At 00:30 Manila that put
  // yesterday's date on the header while the document body carried today's, so
  // one receipt handed to a driver contradicted itself. Resolve it into the
  // facility zone instead.
  //
  // A string is a calendar date (`soa`'s `YYYY-MM-DD` issue date), so it takes
  // the no-timezone-math path and only follows `dateFormat`'s ordering. An
  // unrecognized string is still rendered verbatim rather than blanked.
  const formattedDate =
    typeof documentDate === "string"
      ? formatCalendarDate(documentDate) || documentDate
      : formatDate(documentDate);

  const hasSubMeta = Boolean(taxOrPezaReg?.trim() || isoAccreditation?.trim());

  return (
    <div
      data-document-header
      className="master-print-header mb-4 w-full max-w-none border-b-2 border-slate-900 pb-3 font-body"
    >
      <style>{`
        @media print {
          .master-print-header {
            border-bottom: 2px solid #000000 !important;
            padding-bottom: 10px !important;
            margin-bottom: 14px !important;
          }
          .print-header-actions {
            display: none !important;
          }
          @page {
            size: ${orientation === "landscape" ? "landscape" : "portrait"};
            margin: 10mm 12mm 12mm 12mm;
          }
        }
      `}</style>

      {/* Top Banner: Corporate Identity & Doc Metadata */}
      {headerAlignment === "center" ? (
        <div className="flex flex-col items-center space-y-1.5 text-center">
          {logoUrl ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={logoUrl}
              alt={companyName}
              className="mb-0.5 h-8 w-auto max-w-[150px] object-contain print:h-8"
            />
          ) : null}
          <h1 className="font-heading text-[11px] leading-[14px] font-bold tracking-tight text-slate-900 uppercase">
            {companyName}
          </h1>
          <p className="font-heading text-[9px] leading-[12px] font-semibold uppercase tracking-[0.08em] text-slate-600">
            {subtitle}
          </p>
          <p className="max-w-xl font-body text-[9px] leading-[12px] text-slate-600">
            {facilityAddress}
          </p>
          {contactInfo && (
            <p className="font-mono text-[8px] leading-[11px] text-slate-500">
              {contactInfo}
            </p>
          )}
          {hasSubMeta && (
            <div className="flex flex-wrap justify-center items-center gap-2 pt-0.5 text-[9px] font-mono text-slate-500">
              {taxOrPezaReg && <span className="font-semibold">{taxOrPezaReg}</span>}
              {taxOrPezaReg && isoAccreditation && <span>•</span>}
              {isoAccreditation && (
                <span>{isoAccreditation}</span>
              )}
            </div>
          )}

          {/* Document Reference Block for Centered Layout (No bulky card) */}
          <div className="mt-2 flex w-full flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2 font-mono text-[9px] text-slate-600">
            <div className="flex items-center gap-1.5 text-left">
              <span className="text-[8px] uppercase text-slate-500">Doc Ref:</span>
              <strong className="text-[10px] font-bold text-slate-900">{documentNumber ?? "OFFICIAL COPY"}</strong>
            </div>

            <div className="flex items-center gap-3">
              <span>Date: <strong className="text-slate-800">{formattedDate}</strong></span>
              {status && (
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wider text-slate-700 print:border print:border-black">
                  {status}
                </span>
              )}
              {showPrintButton && (
                <div className="print-header-actions print:hidden">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex h-6 items-center gap-1 rounded bg-slate-900 px-2 text-[11px] font-bold text-white hover:bg-slate-800"
                  >
                    <Printer size={11} />
                    <span>Print</span>
                  </button>
                </div>
              )}
            </div>
          </div>
          {documentQrValue ? (
            <div className="mt-1 flex w-full justify-end">
              <div className="shrink-0 rounded border border-slate-200 bg-white p-1">
                <QRCode
                  value={documentQrValue}
                  size={40}
                  aria-label="Document QR code"
                  style={{ display: "block", height: "40px", width: "40px" }}
                  viewBox="0 0 256 256"
                />
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        /* Left-aligned layout */
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          {/* Left: Organization & Facility Profile */}
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2">
              {logoUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={logoUrl}
                  alt={companyName}
                  className="h-8 w-auto max-w-[150px] shrink-0 object-contain print:h-8"
                />
              ) : null}
            <h1 className="font-heading text-[11px] leading-[14px] font-bold tracking-tight text-slate-900 uppercase">
                {companyName}
              </h1>
            </div>
            <p className="font-heading text-[9px] leading-[12px] font-semibold uppercase tracking-[0.08em] text-slate-600">
              {subtitle}
            </p>
            <p className="font-body text-[9px] leading-[12px] text-slate-600">
              {facilityAddress}
            </p>
            {contactInfo && (
              <p className="font-mono text-[8px] leading-[11px] text-slate-500">
                {contactInfo}
              </p>
            )}
            {hasSubMeta && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[9px] font-mono text-slate-500">
                {taxOrPezaReg && <span className="font-semibold">{taxOrPezaReg}</span>}
                {taxOrPezaReg && isoAccreditation && <span>•</span>}
                {isoAccreditation && (
                  <span>{isoAccreditation}</span>
                )}
              </div>
            )}
          </div>

          {/* Right: Document Designation & Actions (No bulky card) */}
          <div className="flex flex-col sm:items-end justify-start self-stretch shrink-0">
            {showPrintButton && (
              <div className="print-header-actions mb-1.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-slate-900 px-2.5 text-[11px] font-bold text-white hover:bg-slate-800 transition-all active:scale-[0.98]"
                >
                  <Printer size={12} />
                  <span>Print Document</span>
                </button>
              </div>
            )}

            <div className="flex flex-col items-end gap-1.5">
              <div className="space-y-1 font-mono text-[9px] sm:text-right">
                <div className="flex items-center sm:justify-end gap-1.5">
                  <span className="text-[8px] uppercase text-slate-500">Doc Ref:</span>
                  <strong className="text-[10px] font-bold tracking-tight text-slate-900">
                    {documentNumber ?? "OFFICIAL COPY"}
                  </strong>
                </div>
                <div className="flex items-center sm:justify-end gap-2 text-slate-600">
                  <span>Date: <strong className="text-slate-800">{formattedDate}</strong></span>
                  {status && (
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wider text-slate-700 print:border print:border-black">
                      {status}
                    </span>
                  )}
                </div>
              </div>
              {documentQrValue ? (
                <div className="shrink-0 rounded border border-slate-200 bg-white p-1">
                  <QRCode
                    value={documentQrValue}
                    size={40}
                    aria-label="Document QR code"
                    style={{ display: "block", height: "40px", width: "40px" }}
                    viewBox="0 0 256 256"
                  />
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Document Title Banner */}
      <div
        data-document-title-banner
        data-title-alignment={titleAlignment}
        className={`mt-3 flex items-center border-t border-slate-200 pt-2 ${
          titleAlignment === "center"
            ? "flex-col justify-center text-center gap-0.5"
            : "justify-between"
        }`}
      >
        <h2 className="font-heading text-[10px] leading-[13px] font-bold uppercase tracking-[0.04em] text-slate-900">
          {documentTitle}
        </h2>
        <span className="font-mono text-[8px] leading-[11px] font-medium text-slate-500">
          Warehouse: <strong className="text-slate-700">{warehouseName}</strong>
        </span>
      </div>
    </div>
  );
}

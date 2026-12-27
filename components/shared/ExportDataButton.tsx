"use client";

import React, { useState, useRef, useEffect } from "react";
import { Download, FileSpreadsheet, FileText, ChevronDown } from "@/components/ui/icons";
import * as XLSX from "xlsx";

export interface ExportColumnDef<T> {
  header: string;
  key?: keyof T | string;
  format?: (row: T) => string | number | boolean | null | undefined;
}

interface ExportDataButtonProps<T> {
  data: T[];
  /** Server export containing the complete dataset, independent of the current page. */
  downloadUrl?: string;
  filename: string;
  columns?: ExportColumnDef<T>[];
  sheetName?: string;
  buttonLabel?: string;
}

export function ExportDataButton<T extends object>({
  data,
  downloadUrl,
  filename,
  columns,
  sheetName = "Sheet1",
  buttonLabel = "Export",
}: ExportDataButtonProps<T>) {
  const [isOpen, setIsOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  function formatDataForExport(): Record<string, unknown>[] {
    if (!data || data.length === 0) return [];

    if (!columns || columns.length === 0) {
      // Direct raw data cleanup (strip complex objects/react nodes)
      return data.map((row) => {
        const clean: Record<string, unknown> = {};
        for (const [key, val] of Object.entries(row)) {
          if (val instanceof Date) {
            clean[key] = val.toISOString().split("T")[0];
          } else if (typeof val === "object" && val !== null) {
            clean[key] = JSON.stringify(val);
          } else {
            clean[key] = val;
          }
        }
        return clean;
      });
    }

    return data.map((row) => {
      const formattedRow: Record<string, unknown> = {};
      for (const col of columns) {
        if (col.format) {
          formattedRow[col.header] = col.format(row) ?? "";
        } else if (col.key) {
          const val: unknown = row[col.key as keyof T];
          if (val instanceof Date) {
            formattedRow[col.header] = val.toISOString().split("T")[0];
          } else if (typeof val === "object" && val !== null) {
            formattedRow[col.header] = Array.isArray(val) ? val.join(", ") : JSON.stringify(val);
          } else {
            formattedRow[col.header] = val ?? "";
          }
        }
      }
      return formattedRow;
    });
  }

  async function fetchFullExport(): Promise<string> {
    const response = await fetch(downloadUrl!, { cache: "no-store" });
    if (!response.ok) throw new Error("Export request failed");
    return response.text();
  }

  async function handleExportExcel() {
    setExportError(false);
    setIsExporting(true);
    try {
      if (downloadUrl) {
        const csv = await fetchFullExport();
        const wb = XLSX.read(csv, { type: "string" });
        XLSX.writeFile(wb, `${filename}.xlsx`, { bookType: "xlsx" });
        return;
      }
      const exportRows = formatDataForExport();
      const ws = XLSX.utils.json_to_sheet(exportRows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, sheetName);
      XLSX.writeFile(wb, `${filename}.xlsx`, { bookType: "xlsx" });
    } catch (err) {
      console.error("Failed to export Excel file:", err);
      setExportError(true);
    } finally {
      setIsOpen(false);
      setIsExporting(false);
    }
  }

  async function handleExportCsv() {
    setExportError(false);
    setIsExporting(true);
    try {
      if (downloadUrl) {
        const csv = await fetchFullExport();
        const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = `${filename}.csv`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return;
      }
      const exportRows = formatDataForExport();
      const ws = XLSX.utils.json_to_sheet(exportRows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, sheetName);
      XLSX.writeFile(wb, `${filename}.csv`, { bookType: "csv" });
    } catch (err) {
      console.error("Failed to export CSV file:", err);
      setExportError(true);
    } finally {
      setIsOpen(false);
      setIsExporting(false);
    }
  }

  return (
    <div className="relative inline-block text-left" ref={dropdownRef}>
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        disabled={isExporting || (!downloadUrl && data.length === 0)}
        aria-haspopup="true"
        aria-expanded={isOpen}
        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-surface-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 hover:text-brand-navy focus:outline-hidden focus:ring-2 focus:ring-brand-navy disabled:cursor-not-allowed disabled:opacity-50 transition-all"
      >
        <Download size={14} className="text-slate-500" />
        <span>{isExporting ? "Exporting..." : buttonLabel}</span>
        <ChevronDown size={13} className={`text-slate-400 transition-transform ${isOpen ? "rotate-180" : ""}`} />
      </button>

      {exportError && <p role="alert" className="mt-1 text-xs text-red-700">Export could not be downloaded. Try again.</p>}
      {isOpen && (
        <div className="absolute right-0 z-50 mt-1.5 w-48 origin-top-right rounded-xl border border-slate-200 bg-white py-1.5 shadow-elevation-2 animate-in fade-in zoom-in-95">
          <div className="px-3 py-1 border-b border-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            {downloadUrl ? "Export all records" : `Export ${data.length} records`}
          </div>
          <button
            type="button"
            onClick={handleExportExcel}
            className="flex w-full items-center gap-2.5 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-brand-navy text-left transition-colors"
          >
            <FileSpreadsheet size={15} className="text-emerald-600 shrink-0" />
            <span>Excel Spreadsheet (.xlsx)</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="flex w-full items-center gap-2.5 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-brand-navy text-left transition-colors"
          >
            <FileText size={15} className="text-blue-600 shrink-0" />
            <span>CSV Document (.csv)</span>
          </button>
        </div>
      )}
    </div>
  );
}

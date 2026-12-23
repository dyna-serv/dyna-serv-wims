"use client";

import { useId, useState, type DragEvent } from "react";
import { AlertTriangle, FileSpreadsheet } from "@/components/ui/icons";
import type { WrrItemOption } from "@/lib/db/queries/items";
import type { CiplParseResult } from "@/lib/parsers/cipl-parser";
import { uploadAndParseCiplDocument } from "@/lib/actions/receiving";
import { filterReceivingItemOptions } from "@/lib/receiving/item-selection";
import { mapCiplParseToDraftLines, type CiplDraftLine } from "@/lib/receiving/cipl-draft-lines";

export function InlineCiplUpload({
  wrrId, vendorPartyId, itemOptions, onApply,
}: {
  wrrId: string;
  vendorPartyId: string;
  itemOptions: WrrItemOption[];
  onApply: (header: CiplParseResult["header"], lines: CiplDraftLine[], filePath: string | null) => void;
}) {
  const inputId = useId();
  const [loading, setLoading] = useState(false);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const organizationItems = filterReceivingItemOptions(itemOptions, vendorPartyId);

  async function parseFile(file: File) {
    if (!vendorPartyId || loading) return;
    setLoading(true);
    setError("");
    setWarning("");
    setFileName(file.name);
    const formData = new FormData();
    formData.set("file", file);
    try {
      const parsed = await uploadAndParseCiplDocument(wrrId, formData);
      if (!parsed.ok || !parsed.parseResult) {
        setError(parsed.error || "The CIPL could not be read. Select another file or enter the lines manually.");
        return;
      }
      if (!parsed.parseResult.rows.length) {
        setError("No shipment lines were detected. Check that the file has item and quantity columns, then try again or enter the lines manually.");
        return;
      }
      const lines = mapCiplParseToDraftLines(parsed.parseResult, organizationItems);
      onApply(parsed.parseResult.header, lines, parsed.path ?? null);
      if (parsed.parseResult.warnings.length) setWarning(parsed.parseResult.warnings.join(" "));
    } catch {
      setError("The CIPL could not be processed. Check your connection and select the file again.");
    } finally {
      setLoading(false);
    }
  }

  function dropFile(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    const file = event.dataTransfer.files?.[0];
    if (file) void parseFile(file);
  }

  return <div
    onDragOver={(event) => event.preventDefault()}
    onDragEnter={(event) => { event.preventDefault(); if (!loading && vendorPartyId) setDragOver(true); }}
    onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragOver(false); }}
    onDrop={(event) => { setDragOver(false); dropFile(event); }}
    className={`flex flex-col gap-3 rounded-xl border-2 bg-linear-to-r from-blue-50/90 via-indigo-50/50 to-surface-white p-4 transition-colors sm:flex-row sm:items-center sm:justify-between sm:p-5 ${dragOver ? "border-brand-navy bg-brand-navy/5" : "border-blue-200/80"}`}
  >
    <div className="flex min-w-0 items-start gap-3">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-navy text-white"><FileSpreadsheet className="h-5 w-5" aria-hidden="true" /></div>
      <div className="min-w-0">
        <h2 className="font-heading text-title-sm font-bold text-brand-navy">Auto-Parse Commercial Invoice / Packing List</h2>
        <p className="mt-1 text-sm text-text-secondary">Drop an Excel, CSV, or PDF here, or choose a file. Detected header details and shipment lines fill the WRR below for review.</p>
        {loading && <p role="status" aria-live="polite" className="mt-2 text-sm font-semibold text-brand-navy">Parsing {fileName} and filling the WRR draft…</p>}
        {error && <p role="alert" className="mt-2 flex items-start gap-2 text-sm font-medium text-red-800"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{error}</p>}
        {warning && <p role="status" className="mt-2 text-sm text-amber-900">{warning}</p>}
      </div>
    </div>
    <label htmlFor={inputId} className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl bg-brand-navy px-5 text-sm font-bold text-white shadow-xs hover:bg-brand-navy/90 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary ${loading || !vendorPartyId ? "pointer-events-none opacity-50" : ""}`}>
      <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
      {loading ? "Parsing file…" : "Upload and fill WRR"}
      <input id={inputId} type="file" accept=".xlsx,.xls,.csv,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" className="sr-only" disabled={loading || !vendorPartyId} onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        if (file) void parseFile(file);
        event.currentTarget.value = "";
      }} />
    </label>
  </div>;
}

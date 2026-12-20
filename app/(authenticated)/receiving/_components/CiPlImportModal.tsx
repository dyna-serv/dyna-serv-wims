"use client";

import { SearchableSelect } from "@/components/ui/SearchableSelect";

import { useId, useState, type InputHTMLAttributes } from "react";
import { Upload, AlertTriangle, Check } from "@/components/ui/icons";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import type { WrrItemOption } from "@/lib/db/queries/items";
import type { CiplParseResult } from "@/lib/parsers/cipl-parser";
import { isCartonUom } from "@/lib/parsers/cipl-parser";
import { isAutomaticIdentity, matchItemAgainstCatalog } from "@/lib/parsers/item-matcher";
import { uploadAndParseCiplDocument } from "@/lib/actions/receiving";
import { filterReceivingItemOptions } from "@/lib/receiving/item-selection";
import { DataTable } from "@/components/tables/DataTable";
import type { ColumnDef } from "@tanstack/react-table";
import { CiplItemPicker } from "./CiplItemPicker";
import { refreshCiplItemOptions } from "@/lib/actions/cipl-item-options";
import { decideImportItemSuggestion, suggestCiplItemMatches, type ImportMatchSuggestion } from "@/lib/actions/import-ai-suggestions";

export interface ImportedCiplLine {
  itemId: string;
  sourceItemCode?: string;
  customerItemCode: string;
  description?: string;
  lotNumber: string;
  mfgDate: string;
  expiryDate: string;
  /** Always a base-unit total, resolved from the reviewed quantity and unit. */
  expectedQty: string;
  /** Cartons, when the reviewed quantity resolves to a whole carton count. */
  packageCount?: string;
  unitCbm?: string;
  uom: string;
  remarks: string;
  disposition: "store" | "inspect";
}

type QuantityUnit = "boxes" | "units";

interface EditedRow {
  itemId: string;
  sourceItemCode: string;
  itemCodeDisplay: string;
  customerItemCode: string;
  description: string;
  lotNumber: string;
  mfgDate: string;
  expiryDate: string;
  /** The quantity as written on the document, counted in `quantityUnit`. */
  quantity: string;
  quantityUnit: QuantityUnit;
  spq: string;
  unitCbm: string;
  uom: string;
  remarks: string;
  disposition: "store" | "inspect";
  /** Set when the document's own quantity, carton count and SPQ disagree. */
  documentConflict: string | null;
  matchScore: number;
  matchReason: string;
  matchConfidence: "high" | "medium" | "low" | "none";
  suggestedItems: { id: string; code: string; name: string; score: number; reason: string }[];
}

function distinctCustomerCode(item: WrrItemOption, sourceCode?: string): string {
  const code = item.customerItemCode?.trim() ?? "";
  const sameAs = [item.code, item.supplierItemCode, item.dsgcItemNumber, sourceCode]
    .some((candidate) => candidate?.trim().toLowerCase() === code.toLowerCase());
  return sameAs ? "" : code;
}

/**
 * Resolves a reviewed row to the base-unit total the WRR stores, plus the
 * carton count where the quantity divides evenly.
 *
 * A CIPL quantity column may count cartons or base units and the document's
 * UOM is the only hint, so the unit is an explicit operator choice here rather
 * than an assumption — the WRR line stores total units, and getting this wrong
 * silently receives a carton count as a piece count.
 */
function resolveQuantity(row: Pick<EditedRow, "quantity" | "quantityUnit" | "spq">): {
  totalUnits?: number;
  cartons?: number;
} {
  const quantity = Number(row.quantity);
  const spq = Number(row.spq);
  const spqIsUsable = Number.isInteger(spq) && spq > 0;

  if (!Number.isInteger(quantity) || quantity <= 0) return {};

  if (row.quantityUnit === "boxes") {
    return spqIsUsable ? { totalUnits: quantity * spq, cartons: quantity } : {};
  }

  return {
    totalUnits: quantity,
    cartons: spqIsUsable && quantity % spq === 0 ? quantity / spq : undefined,
  };
}

interface CiPlImportModalProps {
  wrrId: string;
  vendorPartyId: string;
  itemOptions: WrrItemOption[];
  onCatalogRefresh?: (items: WrrItemOption[]) => void;
  onClose: () => void;
  onApply: (
    header: CiplParseResult["header"],
    lines: ImportedCiplLine[],
    /**
     * Storage path of the uploaded CIPL object, so the WRR this import
     * populates records the document it was parsed from. Null when the object
     * could not be stored — the lines still apply; only the link is missing.
     */
    ciplFilePath: string | null,
  ) => void;
}

export function CiPlImportModal({ wrrId, vendorPartyId, itemOptions, onCatalogRefresh, onClose, onApply }: CiPlImportModalProps) {
  const [refreshedItems, setRefreshedItems] = useState<WrrItemOption[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshMessage, setRefreshMessage] = useState("");
  const organizationItems = filterReceivingItemOptions(refreshedItems ?? itemOptions, vendorPartyId);
  const fieldId = useId();
  const [loading, setLoading] = useState(false);
  const [selectedFileName, setSelectedFileName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [parseResult, setParseResult] = useState<CiplParseResult | null>(null);
  const [editedHeader, setEditedHeader] = useState<{
    ciplReference: string;
    invoiceDate: string;
    ipNumber: string;
    mawbMbl: string;
  }>({
    ciplReference: "",
    invoiceDate: "",
    ipNumber: "",
    mawbMbl: "",
  });
  const [editedRows, setEditedRows] = useState<EditedRow[]>([]);
  const [aiSuggestions, setAiSuggestions] = useState<ImportMatchSuggestion[]>([]);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiMessage, setAiMessage] = useState("");
  // The uploaded object's Storage path, carried to the WRR form so the created
  // document links back to the file it was parsed from instead of leaving the
  // object unreferenced in the private bucket.
  const [ciplFilePath, setCiplFilePath] = useState<string | null>(null);

  async function refreshItems() {
    setRefreshing(true);
    setRefreshMessage("");
    try {
      const result = await refreshCiplItemOptions(vendorPartyId);
      if (!result.ok) {
        setRefreshMessage("The item catalog could not be refreshed. Check your access or connection and try again.");
        return;
      }
      setRefreshedItems(result.items);
      onCatalogRefresh?.(result.items);
      setRefreshMessage("The organization’s item catalog was refreshed. Search for the enrolled item.");
    } catch {
      setRefreshMessage("The item catalog could not be refreshed. Check your connection and try again.");
    } finally {
      setRefreshing(false);
    }
  }

  async function handleFileSelect(selectedFile: File) {
    setLoading(true);
    setError(null);
    setSelectedFileName(selectedFile.name);

    const formData = new FormData();
    formData.set("file", selectedFile);

    let res: Awaited<ReturnType<typeof uploadAndParseCiplDocument>>;
    try {
      res = await uploadAndParseCiplDocument(wrrId, formData);
    } catch {
      setError("The CIPL could not be processed. Check your connection and select the file again.");
      setLoading(false);
      return;
    }
    setLoading(false);

    if (!res.ok || !res.parseResult) {
      setError(res.error || "Failed to process document.");
      return;
    }

    setParseResult(res.parseResult);
    setCiplFilePath(res.path ?? null);
    setEditedHeader({
      ciplReference: res.parseResult.header.ciplReference || "",
      invoiceDate: res.parseResult.header.invoiceDate || "",
      ipNumber: res.parseResult.header.ipNumber || "",
      mawbMbl: res.parseResult.header.mawbMbl || "",
    });

    // Map extracted rows to form lines using multi-tier fuzzy matching engine
    const mapped: EditedRow[] = res.parseResult.rows.map((row) => {
      const matchRes = matchItemAgainstCatalog(
        {
          itemCode: row.itemCode,
          customerItemCode: row.customerItemCode,
          description: row.description,
        },
        organizationItems
      );

      const best = matchRes.bestMatch;
      const matchedItem = best?.item;
      // A fuzzy or description match is a suggestion, never an automatic
      // identity — the same rule DraImportReview applies, now shared so the
      // two review surfaces cannot drift apart again.
      const autoPopulate = isAutomaticIdentity(matchRes);

      // A carton UOM means the document's quantity column counts cartons.
      // Where the document gave only a carton count, that is the quantity.
      const cartonUom = isCartonUom(row.uom);
      const quantityUnit: QuantityUnit =
        cartonUom || (row.expectedQty === undefined && row.packageCount !== undefined) ? "boxes" : "units";
      const documentQuantity = row.expectedQty ?? row.packageCount;

      // The enrolled pack size is authoritative once an item is known; the
      // document's own SPQ only fills the gap for an unresolved row.
      const spq = autoPopulate && matchedItem ? matchedItem.spq : row.spq;
      const documentConflict =
        row.spq !== undefined && matchedItem && autoPopulate && row.spq !== matchedItem.spq
          ? `Document SPQ ${row.spq} differs from the enrolled ${matchedItem.spq}.`
          : !cartonUom && row.expectedQty !== undefined && row.packageCount !== undefined && row.spq !== undefined
              && row.expectedQty !== row.packageCount * row.spq
            ? `Document quantity ${row.expectedQty} is not ${row.packageCount} × ${row.spq}.`
            : null;

      return {
        itemId: autoPopulate && matchedItem ? matchedItem.id : "",
        sourceItemCode: row.itemCode || "",
        itemCodeDisplay: row.itemCode || (matchedItem ? matchedItem.code : ""),
        customerItemCode: row.customerItemCode || (autoPopulate && matchedItem ? distinctCustomerCode(matchedItem, row.itemCode) : ""),
        description: row.description || (autoPopulate && matchedItem ? matchedItem.name : ""),
        lotNumber: row.lotNumber || "",
        mfgDate: row.mfgDate || "",
        expiryDate: row.expiryDate || "",
        quantity: documentQuantity !== undefined ? String(documentQuantity) : "",
        quantityUnit,
        spq: spq !== undefined ? String(spq) : "",
        unitCbm: row.cbm ? String(row.cbm) : (matchedItem ? matchedItem.volumeCbm : "0.001"),
        uom: row.uom || (matchedItem ? matchedItem.uom : ""),
        remarks: row.remarks || "",
        disposition: "store",
        documentConflict,
        matchScore: best ? best.score : 0,
        matchReason: best ? best.matchReason : "No catalog match found",
        matchConfidence: matchRes.confidenceLevel,
        suggestedItems: matchRes.candidates.map((c) => ({
          id: c.item.id,
          code: c.item.code,
          name: c.item.name ?? "",
          score: c.score,
          reason: c.matchReason,
        })),
      };
    });

    setEditedRows(mapped);
  }

  function handleRowChange(index: number, field: string, value: string) {
    setEditedRows((prev) => {
      const copy = [...prev];
      if (field === "itemId") {
        const item = organizationItems.find((i) => i.id === value);
        copy[index] = {
          ...copy[index],
          itemId: value,
          itemCodeDisplay: item ? item.code : copy[index].itemCodeDisplay,
          description: copy[index].description || (item ? item.name : ""),
          customerItemCode: copy[index].customerItemCode || (item ? distinctCustomerCode(item, copy[index].sourceItemCode) : ""),
          unitCbm: item ? item.volumeCbm : copy[index].unitCbm,
          uom: copy[index].uom || (item ? item.uom : ""),
          // The enrolled pack size is authoritative — selecting an item adopts
          // it, so a boxes quantity resolves against the SPQ receiving will use.
          spq: item ? String(item.spq) : copy[index].spq,
          matchConfidence: value ? "high" : "none",
          matchScore: value ? 100 : 0,
          matchReason: value ? "Manually selected by operator" : "Unmapped",
        };
      } else {
        copy[index] = { ...copy[index], [field]: value };
      }
      return copy;
    });
  }

  async function requestAiMatches() {
    const rows = editedRows.flatMap((row, index) => row.itemId ? [] : [{
      sourceRow: index + 1,
      itemCode: row.sourceItemCode,
      customerItemCode: row.customerItemCode,
      description: row.description,
    }]);
    if (!rows.length) {
      setAiMessage("All CIPL rows already have a selected item. Review the selections before applying.");
      return;
    }
    setAiBusy(true);
    setAiMessage("");
    try {
      const response = await suggestCiplItemMatches(wrrId, rows);
      if (!response.ok) {
        setAiMessage(response.error);
        return;
      }
      setAiSuggestions(response.suggestions);
      setAiMessage(response.suggestions.length ? `AI returned ${response.suggestions.length} item suggestion(s). Review and accept each one you want to use.` : "AI did not find a supported item suggestion. Continue with manual item selection.");
    } catch {
      setAiMessage("AI suggestions are unavailable. Continue with manual item selection.");
    } finally {
      setAiBusy(false);
    }
  }

  async function decideAiMatch(suggestion: ImportMatchSuggestion, decision: "accepted" | "rejected") {
    try {
      const result = await decideImportItemSuggestion({ suggestionId: suggestion.id, decision });
      if (!result.ok) {
        setAiMessage(result.error);
        return;
      }
      if (decision === "accepted" && result.candidateId === suggestion.candidateId) {
        handleRowChange(suggestion.sourceRow - 1, "itemId", suggestion.candidateId);
      }
      setAiSuggestions((current) => current.filter((row) => row.id !== suggestion.id));
      setAiMessage(decision === "accepted" ? "Suggestion accepted. Verify the item and document details before applying the CIPL lines." : "Suggestion rejected. Continue with manual item selection.");
    } catch {
      setAiMessage("The suggestion decision could not be saved. Try again or select the item manually.");
    }
  }

  // A source CIPL code is preserved as evidence, but it cannot stand in for
  // an enrolled organization-owned item on a WRR line.
  const rowsWithIdentity = editedRows.filter((r) => Boolean(r.itemId));
  const unmappedRows = editedRows.filter((r) => !r.itemId);
  const unresolvedRows = editedRows.filter((r) => resolveQuantity(r).totalUnits === undefined && !(r.quantityUnit === "boxes" && Number.isInteger(Number(r.quantity)) && Number(r.quantity) > 0));
  const canApply = rowsWithIdentity.length === editedRows.length && editedRows.length > 0 && unresolvedRows.length === 0;

  const reviewData = editedRows.map((row, rowIndex) => ({ ...row, rowIndex }));
  type ReviewRow = (typeof reviewData)[number];
  const reviewColumns: ColumnDef<ReviewRow>[] = [
    { id: "status", header: "Status", accessorFn: (row) => `${row.matchConfidence} ${row.matchScore} ${row.matchReason} ${row.documentConflict ?? ""}`, cell: ({ row }) => <div>{row.original.itemId ? <span className="font-semibold text-emerald-700">{row.original.matchConfidence === "high" ? row.original.matchScore === 100 ? "Exact" : "Auto-Matched" : row.original.matchConfidence === "medium" ? "Suggested" : "Mapped"} ({row.original.matchScore}%)</span> : <span className="font-semibold text-rose-700">Unmapped</span>}{row.original.documentConflict && <p className="mt-1 text-amber-700">{row.original.documentConflict} Check the quantity before applying.</p>}</div> },
    { id: "item", header: "Item Code (Master Data)", accessorFn: (row) => row.itemCodeDisplay, cell: ({ row }) => <CiplItemPicker options={organizationItems} value={row.original.itemId} organizationId={vendorPartyId} sourceCode={row.original.itemCodeDisplay} rowNumber={row.original.rowIndex + 1} onChange={(value) => handleRowChange(row.original.rowIndex, "itemId", value)} /> },
    ...(["customerItemCode", "description", "mfgDate", "unitCbm"] as const).map((field) => ({ id: field, header: field === "customerItemCode" ? "Cust Part #" : field === "description" ? "Item Description" : field === "mfgDate" ? "MFD" : "Unit CBM", accessorFn: (row: ReviewRow) => row[field], cell: ({ row }: { row: { original: ReviewRow } }) => <input aria-label={field} value={row.original[field]} onChange={(event) => handleRowChange(row.original.rowIndex, field, event.target.value)} placeholder={field === "mfgDate" ? "YYYY-MM-DD" : field === "unitCbm" ? "CBM" : field === "description" ? "Description" : "Cust P/N"} className="min-h-11 w-full min-w-[7rem] rounded border border-outline-variant/50 px-2 py-1" /> })),
    { id: "quantity", header: "Qty on Doc", accessorFn: (row) => row.quantity, cell: ({ row }) => <input type="number" min="1" step="1" value={row.original.quantity} onChange={(event) => handleRowChange(row.original.rowIndex, "quantity", event.target.value)} aria-label={`Quantity on document for row ${row.original.rowIndex + 1}`} className="min-h-11 w-24 rounded border border-outline-variant/50 px-2 py-1 text-right" /> },
    { id: "quantityUnit", header: "Counted In", accessorFn: (row) => row.quantityUnit, cell: ({ row }) => <SearchableSelect value={row.original.quantityUnit} onChange={(event) => handleRowChange(row.original.rowIndex, "quantityUnit", event.target.value)} aria-label={`Quantity unit for row ${row.original.rowIndex + 1}`} className="min-h-11 rounded border border-outline-variant/50 bg-surface-white px-2"><option value="units">Base units</option><option value="boxes">Cartons</option></SearchableSelect> },
    { id: "spq", header: "SPQ", accessorFn: (row) => row.spq, cell: ({ row }) => <input type="number" min="1" step="1" value={row.original.spq} onChange={(event) => handleRowChange(row.original.rowIndex, "spq", event.target.value)} aria-label={`Units per carton for row ${row.original.rowIndex + 1}`} className="min-h-11 w-20 rounded border border-outline-variant/50 px-2 text-right" /> },
    { id: "resolved", header: "Resolves To", accessorFn: (row) => resolveQuantity(row).totalUnits ?? "Unresolved", cell: ({ row }) => { const { totalUnits, cartons } = resolveQuantity(row.original); return totalUnits === undefined ? <span className="text-amber-700">{row.original.quantityUnit === "boxes" ? "Enter a carton quantity and SPQ" : "Enter a whole base-unit quantity"}</span> : <span className="block min-w-[8rem] font-mono">{totalUnits.toLocaleString()} units<br /><small className="text-text-grey">{cartons !== undefined ? `${cartons.toLocaleString()} cartons` : "Not a whole carton count"}</small></span>; } },
    { id: "uom", header: "UOM", accessorFn: (row) => row.uom, cell: ({ row }) => <input value={row.original.uom} onChange={(event) => handleRowChange(row.original.rowIndex, "uom", event.target.value)} aria-label="Unit of measure" className="min-h-11 w-16 rounded border border-outline-variant/50 px-2 uppercase" /> },
  ];

  function handleApply() {
    if (!parseResult || !canApply) return;
    onApply(
      {
        ...parseResult.header,
        ciplReference: editedHeader.ciplReference || parseResult.header.ciplReference,
        invoiceDate: editedHeader.invoiceDate || parseResult.header.invoiceDate,
        ipNumber: editedHeader.ipNumber || parseResult.header.ipNumber,
        mawbMbl: editedHeader.mawbMbl || parseResult.header.mawbMbl,
      },
      editedRows.map((r) => {
        const { totalUnits, cartons } = resolveQuantity(r);
        return {
          itemId: r.itemId,
          sourceItemCode: r.sourceItemCode,
          customerItemCode: r.customerItemCode,
          description: r.description,
          lotNumber: r.lotNumber,
          mfgDate: r.mfgDate,
          expiryDate: r.expiryDate,
          expectedQty: totalUnits !== undefined ? String(totalUnits) : "",
          packageCount: cartons !== undefined ? String(cartons) : undefined,
          unitCbm: r.unitCbm,
          uom: r.uom,
          remarks: r.remarks,
          disposition: r.disposition,
        };
      }),
      ciplFilePath,
    );
    onClose();
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Import CIPL Document"
      description="Upload an Excel or PDF Commercial Invoice and Packing List."
      size="xl"
      className="max-h-[92dvh] max-w-6xl"
    >

        {/* Modal Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {!parseResult ? (
            <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-outline-variant p-8 text-center bg-surface-variant/20">
              <Upload className="mb-4 h-12 w-12 text-brand-navy/60" />
              <h3 className="font-heading text-title-sm font-semibold text-on-surface">Choose CIPL File to Upload</h3>
              <p className="mt-1 font-body text-body-xs text-text-grey">Supports Excel (.xlsx, .xls, .csv) and PDF documents up to 10MB</p>
              
              <label className="mt-4 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-brand-navy px-5 py-2.5 font-label text-label-md text-surface-white hover:opacity-90 transition-opacity focus-within:ring-2 focus-within:ring-primary focus-within:ring-offset-2">
                Select file
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFileSelect(f);
                  }}
                  disabled={loading}
                />
              </label>

              {loading && (
                <div role="status" aria-live="polite" aria-busy="true" className="mt-4 w-full max-w-sm space-y-2">
                  <p className="font-body text-body-sm text-text-primary">Parsing {selectedFileName}…</p>
                  <div aria-hidden="true" className="space-y-2">
                    <Skeleton className="h-4 w-3/4 motion-reduce:animate-none" />
                    <Skeleton className="h-4 w-full motion-reduce:animate-none" />
                    <Skeleton className="h-4 w-5/6 motion-reduce:animate-none" />
                  </div>
                </div>
              )}

              {error && (
                <div role="alert" className="mt-4 flex items-center gap-2 rounded-lg bg-status-alert/10 p-3 text-status-alert font-body text-body-xs">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-6">
              {/* Header metadata summary & edit cards */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 rounded-xl border border-brand-navy/10 bg-brand-navy/5 p-4">
                <div>
                  <label htmlFor={`${fieldId}-cipl`} className="block font-label text-label-sm uppercase font-bold text-text-grey">Detected CIPL Ref:</label>
                  <input
                    id={`${fieldId}-cipl`}
                    type="text"
                    value={editedHeader.ciplReference}
                    onChange={(e) => setEditedHeader((prev) => ({ ...prev, ciplReference: e.target.value }))}
                    placeholder="Invoice #"
                    className="mt-1 min-h-11 w-full rounded border border-outline-variant/40 bg-surface-white px-2.5 py-1 font-mono text-body-sm font-bold text-brand-navy focus-visible:ring-2 focus-visible:ring-primary"
                  />
                </div>
                <div>
                  <label htmlFor={`${fieldId}-date`} className="block font-label text-label-sm uppercase font-bold text-text-grey">Invoice Date:</label>
                  <input
                    id={`${fieldId}-date`}
                    type="text"
                    value={editedHeader.invoiceDate}
                    onChange={(e) => setEditedHeader((prev) => ({ ...prev, invoiceDate: e.target.value }))}
                    placeholder="YYYY-MM-DD"
                    className="mt-1 min-h-11 w-full rounded border border-outline-variant/40 bg-surface-white px-2.5 py-1 font-mono text-body-sm text-on-surface focus-visible:ring-2 focus-visible:ring-primary"
                  />
                </div>
                <div>
                  <label htmlFor={`${fieldId}-ip`} className="block font-label text-label-sm uppercase font-bold text-text-grey">Import Permit (IP #):</label>
                  <input
                    id={`${fieldId}-ip`}
                    type="text"
                    value={editedHeader.ipNumber}
                    onChange={(e) => setEditedHeader((prev) => ({ ...prev, ipNumber: e.target.value }))}
                    placeholder="IP Number"
                    className="mt-1 min-h-11 w-full rounded border border-outline-variant/40 bg-surface-white px-2.5 py-1 font-mono text-body-sm text-on-surface focus-visible:ring-2 focus-visible:ring-primary"
                  />
                </div>
                <div>
                  <label htmlFor={`${fieldId}-waybill`} className="block font-label text-label-sm uppercase font-bold text-text-grey">MAWB / MBL #:</label>
                  <input
                    id={`${fieldId}-waybill`}
                    type="text"
                    value={editedHeader.mawbMbl}
                    onChange={(e) => setEditedHeader((prev) => ({ ...prev, mawbMbl: e.target.value }))}
                    placeholder="Waybill / BL #"
                    className="mt-1 min-h-11 w-full rounded border border-outline-variant/40 bg-surface-white px-2.5 py-1 font-mono text-body-sm text-on-surface focus-visible:ring-2 focus-visible:ring-primary"
                  />
                </div>
              </div>

              {parseResult.warnings.length > 0 && (
                <div className="rounded-lg bg-amber-500/10 p-3 border border-amber-500/20 text-amber-800 font-body text-body-xs">
                  {parseResult.warnings.map((w, idx) => (
                    <p key={idx}>• {w}</p>
                  ))}
                </div>
              )}

              {editedRows.length === 0 ? (
                <div role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-on-surface">
                  <p className="font-semibold">No line items were found in this document.</p>
                  <p className="mt-1 text-text-grey">Check the detected header and upload a clearer CIPL file, or close this window and enter the expected lines manually.</p>
                </div>
              ) : unmappedRows.length > 0 ? (
                <div role="status" aria-live="polite" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-on-surface">
                  <p className="font-semibold">{unmappedRows.length} {unmappedRows.length === 1 ? "line needs" : "lines need"} an item mapping.</p>
                  <p className="mt-1 text-text-grey">For each row marked Unmapped, choose an enrolled item in the Master item field. You can also request item suggestions or refresh the organization’s item catalog.</p>
                </div>
              ) : null}

              <section className="rounded-lg border border-outline-variant/40 bg-surface-variant/20 p-3" aria-label="AI item suggestions">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div><p className="font-label text-label-sm font-bold text-on-surface">AI item suggestions</p><p className="mt-1 font-body text-body-sm text-text-grey">Suggestions use this WRR’s authorized item catalog. Review each match before using it.</p></div>
                  <button type="button" onClick={requestAiMatches} disabled={aiBusy || loading || editedRows.length === 0} className="min-h-11 rounded-lg border border-brand-navy px-4 font-label text-label-sm font-semibold text-brand-navy disabled:opacity-50">{aiBusy ? "Reviewing rows…" : "Suggest item matches"}</button>
                </div>
                {aiMessage && <p role="status" className="mt-3 font-body text-body-sm text-on-surface">{aiMessage}</p>}
                {aiSuggestions.length > 0 && <ul className="mt-3 space-y-2">{aiSuggestions.map((suggestion) => <li key={suggestion.id} className="rounded-md border border-outline-variant/40 bg-surface-white p-3">
                  <p className="font-body text-body-sm text-on-surface">Row {suggestion.sourceRow}: <strong>{suggestion.candidateCode} · {suggestion.candidateName}</strong> ({suggestion.confidence} confidence)</p>
                  <p className="mt-1 font-body text-body-sm text-text-grey">{suggestion.explanation}</p>
                  <div className="mt-2 flex gap-2"><button type="button" onClick={() => void decideAiMatch(suggestion, "accepted")} className="min-h-11 rounded-md bg-brand-navy px-4 font-label text-label-sm font-semibold text-white">Accept suggestion</button><button type="button" onClick={() => void decideAiMatch(suggestion, "rejected")} className="min-h-11 rounded-md border border-outline-variant px-4 font-label text-label-sm font-semibold text-on-surface">Reject</button></div>
                </li>)}</ul>}
              </section>

              {unresolvedRows.length > 0 && (
                <div role="status" className="rounded-lg border border-amber-500/20 bg-amber-500/10 p-3 font-body text-body-xs text-amber-800">
                  <p className="font-semibold">{unresolvedRows.length} {unresolvedRows.length === 1 ? "line has" : "lines have"} an unresolved quantity.</p>
                  <p className="mt-1">Enter a whole quantity. If it is counted in cartons, also enter the units per carton (SPQ) for each affected row.</p>
                </div>
              )}

              {/* Table preview */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                  <span className="text-[11px] text-text-grey font-mono">Review each extracted row, then resolve any Unmapped items below.</span>
                  <button type="button" disabled={refreshing} onClick={refreshItems} className="min-h-11 rounded-lg border border-outline-variant/50 px-3 font-label text-label-sm font-semibold text-brand-navy disabled:opacity-50">
                    {refreshing ? "Refreshing items…" : "Refresh item catalog"}
                  </button>
                </div>
                {refreshMessage && <p role="status" className="mb-3 text-body-sm text-on-surface">{refreshMessage}</p>}
                <DataTable
                  columns={reviewColumns}
                  data={reviewData}
                  title="Extracted line items"
                  enableGlobalSearch={false}
                  enablePagination={false}
                  stickyColumnIds={["item"]}
                  tableBreakpoint="md"
                  emptyMessage="No extracted line items are available."
                  renderMobileCard={({ row }) => {
                    const item = row.original;
                    const fieldInput = (label: string, field: "customerItemCode" | "description" | "mfgDate" | "unitCbm" | "quantity" | "spq" | "uom", props: InputHTMLAttributes<HTMLInputElement> = {}) => <label className="grid gap-1 text-xs font-semibold text-text-grey">{label}<input {...props} value={item[field]} onChange={(event) => handleRowChange(item.rowIndex, field, event.target.value)} className="min-h-11 w-full rounded-lg border border-outline-variant/50 bg-surface-white px-3 text-sm text-on-surface" /></label>;
                    const resolved = resolveQuantity(item);
                    return <article className="grid gap-3 rounded-xl border border-outline-variant/40 bg-surface-white p-4">
                      <div><p className="font-mono font-bold text-brand-navy">{item.itemCodeDisplay || "Extracted item"}</p><p className="text-xs text-text-grey">{item.matchConfidence === "high" ? `Auto-matched (${item.matchScore}%)` : item.itemId ? `Suggested (${item.matchScore}%)` : "Unmapped"}</p>{item.documentConflict && <p className="mt-1 text-xs text-amber-700">{item.documentConflict} Check the quantity before applying.</p>}</div>
                      <div className="grid gap-1 text-xs font-semibold text-text-grey"><span>Master item</span><CiplItemPicker options={organizationItems} value={item.itemId} organizationId={vendorPartyId} sourceCode={item.itemCodeDisplay} rowNumber={item.rowIndex + 1} onChange={(value) => handleRowChange(item.rowIndex, "itemId", value)} /></div>
                      {fieldInput("Customer part number", "customerItemCode", { placeholder: "Cust P/N" })}{fieldInput("Item description", "description", { placeholder: "Description" })}{fieldInput("Manufacture date", "mfgDate", { placeholder: "YYYY-MM-DD" })}{fieldInput("Unit CBM", "unitCbm", { placeholder: "CBM" })}
                      <div className="grid grid-cols-2 gap-3">{fieldInput("Document quantity", "quantity", { type: "number", min: 1, step: 1 })}<label className="grid gap-1 text-xs font-semibold text-text-grey">Counted in<SearchableSelect value={item.quantityUnit} onChange={(event) => handleRowChange(item.rowIndex, "quantityUnit", event.target.value)} className="min-h-11 rounded-lg border border-outline-variant/50 bg-white px-3 text-sm"><option value="units">Base units</option><option value="boxes">Cartons</option></SearchableSelect></label>{fieldInput("Units per carton (SPQ)", "spq", { type: "number", min: 1, step: 1 })}</div>
                      <p className="text-xs text-text-grey">{resolved.totalUnits === undefined ? "Quantity is unresolved. Check quantity and SPQ." : `${resolved.totalUnits.toLocaleString()} units${resolved.cartons !== undefined ? ` · ${resolved.cartons.toLocaleString()} cartons` : " · Not a whole carton count"}`}</p>
                      <div className="grid grid-cols-2 gap-3">{fieldInput("UOM", "uom")}</div>
                    </article>;
                  }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        {parseResult && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant/30 bg-surface-variant/10 px-6 py-4">
            <button
              onClick={() => {
                setParseResult(null);
                setCiplFilePath(null);
              }}
              className="min-h-11 rounded-lg px-4 py-2 font-label text-label-sm text-text-grey hover:bg-surface-variant focus-visible:ring-2 focus-visible:ring-primary"
            >
              Upload Different File
            </button>
            <div className="flex items-center gap-3">
              <button onClick={onClose} className="min-h-11 rounded-lg px-4 py-2 font-label text-label-sm text-text-grey hover:bg-surface-variant focus-visible:ring-2 focus-visible:ring-primary">
                Cancel
              </button>
              <button
                onClick={handleApply}
                disabled={!canApply}
                aria-describedby={`${fieldId}-apply-help`}
                title={!editedRows.length ? "No extracted lines to apply" : unmappedRows.length ? "Map every line to an enrolled item first" : unresolvedRows.length ? "Resolve each line quantity first" : undefined}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-navy px-5 py-2 font-label text-label-sm text-surface-white hover:opacity-90 focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50"
              >
                <Check className="h-4 w-4" />
                Apply Lines to WRR Form
              </button>
            </div>
            {!canApply && <p id={`${fieldId}-apply-help`} role="status" className="w-full text-right text-xs text-text-grey">
              {!editedRows.length ? "No lines were extracted. Upload another file or enter lines manually." : unmappedRows.length ? `Map all ${unmappedRows.length} unmapped ${unmappedRows.length === 1 ? "line" : "lines"} to an enrolled item to continue.` : `Resolve ${unresolvedRows.length} ${unresolvedRows.length === 1 ? "line’s" : "lines’"} quantity to continue.`}
            </p>}
          </div>
        )}
    </Modal>
  );
}

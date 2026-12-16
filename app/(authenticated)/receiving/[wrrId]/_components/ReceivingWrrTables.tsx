"use client";

import { useEffect, useRef, useState } from "react";
import { DataTable } from "@/components/tables/DataTable";
import type { ColumnDef } from "@tanstack/react-table";
import { WRRUnitLabelGenerator } from "@/components/barcode/WRRUnitLabelGenerator";
import { boxesToPieces } from "@/lib/inventory/quantities";
import type { WrrItemRow } from "@/lib/db/queries/receiving";
import { AutosuggestSearchInput, type SearchSuggestion } from "@/components/ui/AutosuggestSearchInput";

/** Client-owned table configuration: TanStack column callbacks must not cross
 * the Server Component boundary as props. */
export function ReceivingShipmentTable({
  items,
  wrrNumber,
  wrrStatus,
}: {
  items: WrrItemRow[];
  wrrNumber: string;
  wrrStatus: string;
}) {
  const sectionRef = useRef<HTMLDivElement>(null);
  const highlightTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null);
  const suggestions: SearchSuggestion[] = items.map((item) => ({
    id: item.id,
    label: [item.itemCode ?? "Unknown item", `Lot ${item.lotNumber}`, item.customerItemCode, item.supplierItemCode]
      .filter(Boolean)
      .join(" · "),
    description: `${item.expectedQty.toLocaleString()} ${item.uom || "PCS"} expected · ${item.cartonCount} cartons`,
  }));

  const jumpToLine = (suggestion: SearchSuggestion) => {
    const matches = sectionRef.current?.querySelectorAll<HTMLElement>("[data-shipment-line]");
    const target = matches
      ? Array.from(matches).find((element) => element.dataset.shipmentLine === suggestion.id && element.getClientRects().length > 0)
      : undefined;
    target?.scrollIntoView({ behavior: "smooth", block: "center" });
    setSelectedLineId(suggestion.id);
    if (highlightTimeoutRef.current) clearTimeout(highlightTimeoutRef.current);
    highlightTimeoutRef.current = setTimeout(() => {
      setSelectedLineId(null);
      highlightTimeoutRef.current = null;
    }, 2400);
  };

  useEffect(() => () => {
    if (highlightTimeoutRef.current) clearTimeout(highlightTimeoutRef.current);
  }, []);

  const columns: ColumnDef<WrrItemRow>[] = [
    { accessorKey: "lotNumber", header: "Lot Number", cell: ({ getValue }) => <span className="font-mono font-bold">{String(getValue())}</span> },
    { id: "item", header: "Item Code & SPQ", accessorFn: (item) => `${item.itemCode ?? "—"} SPQ ${Number(item.spq) || 1}`, cell: ({ row }) => <div data-shipment-line={row.original.id} className={selectedLineId === row.original.id ? "rounded-lg bg-status-pending/20 outline outline-2 outline-status-pending" : "rounded-lg"}><span className="block font-mono font-bold text-brand-navy">Dyna-Serv: {row.original.itemCode ?? "—"}</span><span className="mt-0.5 block text-text-grey">Supplier: {row.original.supplierItemCode ?? "—"}</span><span className="mt-1 inline-block rounded bg-surface-light-grey px-1.5 py-0.5 font-label text-label-xs font-bold text-text-grey">SPQ: {Number(row.original.spq) || 1} {row.original.uom || "PCS"}/Carton</span></div> },
    { accessorKey: "customerItemCode", header: "Customer Code", cell: ({ getValue }) => String(getValue() ?? "—") },
    { accessorKey: "manufactureDate", header: "Mfg. Date", cell: ({ getValue }) => String(getValue() ?? "—") },
    { accessorKey: "expiryDate", header: "Expiry Date", cell: ({ getValue }) => String(getValue() ?? "—") },
    { id: "expected", header: "Expected Qty (Units)", accessorFn: (item) => `${item.expectedQty.toLocaleString()} ${item.uom || "PCS"} (${item.cartonCount} cartons)`, meta: { align: "right" } },
    { id: "received", header: "Received Qty (Units)", accessorFn: (item) => `${boxesToPieces(item.scannedQty, Number(item.spq) || 1).toLocaleString()} ${item.uom || "PCS"} (${item.scannedQty} cartons)`, meta: { align: "right" }, cell: ({ row }) => { const item = row.original; const short = item.scannedQty < item.cartonCount && wrrStatus === "confirmed"; return <span className={`font-mono font-bold ${short ? "text-status-held" : ""}`}>{boxesToPieces(item.scannedQty, Number(item.spq) || 1).toLocaleString()} {item.uom || "PCS"}<small className="block font-normal text-text-grey">({item.scannedQty} cartons)</small></span>; } },
    { accessorKey: "remarks", header: "Remarks", cell: ({ getValue }) => <span className="block max-w-56 truncate">{String(getValue() ?? "—")}</span> },
    { id: "labels", header: "Labels", enableSorting: false, cell: ({ row }) => { const item = row.original; return <WRRUnitLabelGenerator wrrItemId={item.id} wrrNumber={wrrNumber} itemCode={item.itemCode ?? item.lotNumber} lotNumber={item.lotNumber} cartonCount={item.cartonCount} spq={Number(item.spq) || 1} uom={item.uom || "units"} />; } },
  ];

  return (
    <div ref={sectionRef}>
      {items.length > 0 && (
        <div className="border-b border-outline-variant/30 px-4 py-3 sm:px-6">
          <AutosuggestSearchInput
            aria-label="Search incoming shipment lines"
            placeholder="Search item code, lot, or customer code"
            suggestions={suggestions}
            onSuggestionSelect={jumpToLine}
            suggestionsLabel="Incoming shipment line suggestions"
            emptySuggestionsText="No matching shipment lines."
            containerClassName="w-full sm:max-w-xl"
            inputClassName="h-11 w-full rounded-xl border border-outline-variant bg-surface-white pl-10 pr-10 font-body text-base text-on-surface placeholder:text-text-grey focus:border-brand-navy focus:outline-hidden focus:ring-2 focus:ring-brand-navy/20"
          />
        </div>
      )}
      <DataTable
      columns={columns}
      data={items}
      title="Incoming shipment details"
      enableGlobalSearch={false}
      enablePagination={false}
      stickyColumnIds={["lotNumber"]}
      tableBreakpoint="md"
      emptyMessage="No line items on this WRR."
      renderMobileCard={({ row }) => {
        const item = row.original;
        const spq = Number(item.spq) || 1;
        const isShortage = item.scannedQty < item.cartonCount && wrrStatus === "confirmed";
        return <article data-shipment-line={item.id} className={`rounded-xl border border-outline-variant/40 bg-surface-white p-4 transition-colors ${selectedLineId === item.id ? "bg-status-pending/20 outline outline-2 outline-status-pending" : ""}`}>
          <header className="flex items-center justify-between gap-3"><div><h3 className="font-mono font-bold text-brand-navy">{item.itemCode ?? "Unknown item"}</h3><p className="font-mono text-xs text-text-grey">Lot {item.lotNumber}</p></div><span className="rounded-full bg-surface-light-grey px-2 py-1 font-label text-xs font-bold">SPQ {spq}</span></header>
          <dl className="mt-3 grid grid-cols-2 gap-3 text-sm"><div><dt className="text-text-grey">Customer code</dt><dd>{item.customerItemCode ?? "—"}</dd></div><div><dt className="text-text-grey">Mfg. date</dt><dd>{item.manufactureDate ?? "—"}</dd></div><div><dt className="text-text-grey">Expiry date</dt><dd>{item.expiryDate ?? "—"}</dd></div><div><dt className="text-text-grey">Expected</dt><dd>{item.expectedQty.toLocaleString()} {item.uom || "PCS"} ({item.cartonCount} cartons)</dd></div><div className="col-span-2"><dt className="text-text-grey">Received</dt><dd className={isShortage ? "font-bold text-status-held" : ""}>{boxesToPieces(item.scannedQty, spq).toLocaleString()} {item.uom || "PCS"} ({item.scannedQty} cartons)</dd></div><div className="col-span-2"><dt className="text-text-grey">Remarks</dt><dd>{item.remarks ?? "—"}</dd></div></dl>
          <div className="mt-3 border-t border-border pt-3"><WRRUnitLabelGenerator wrrItemId={item.id} wrrNumber={wrrNumber} itemCode={item.itemCode ?? item.lotNumber} lotNumber={item.lotNumber} cartonCount={item.cartonCount} spq={spq} uom={item.uom || "units"} /></div>
        </article>;
      }}
      />
    </div>
  );
}

export function ReceivingShortageTable({ items }: { items: WrrItemRow[] }) {
  const columns: ColumnDef<WrrItemRow>[] = [
    { id: "item", header: "Item / Lot", accessorFn: (item) => `${item.itemCode ?? "—"} Lot ${item.lotNumber}`, cell: ({ row }) => <div><span className="block font-mono font-bold">{row.original.itemCode ?? "—"}</span><span className="block text-text-grey">Lot {row.original.lotNumber}</span></div> },
    { id: "expected", header: "Expected", accessorFn: (item) => `${item.expectedQty.toLocaleString()} ${item.uom || "PCS"} (${item.cartonCount} cartons)`, meta: { align: "right" } },
    { id: "posted", header: "Posted", accessorFn: (item) => `${boxesToPieces(item.scannedQty, Number(item.spq) || 1).toLocaleString()} ${item.uom || "PCS"} (${item.scannedQty} cartons)`, meta: { align: "right" } },
    { id: "missing", header: "Missing", accessorFn: (item) => { const cartons = Math.max(0, item.cartonCount - item.scannedQty); return `${boxesToPieces(cartons, Number(item.spq) || 1).toLocaleString()} ${item.uom || "PCS"} (${cartons} cartons)`; }, meta: { align: "right" }, cell: ({ getValue }) => <span className="font-mono font-bold text-status-held">{String(getValue())}</span> },
  ];

  return (
    <DataTable
      columns={columns}
      data={items}
      title="Shortage by item and lot"
      enableGlobalSearch={false}
      enablePagination={false}
      stickyColumnIds={["item"]}
      tableBreakpoint="md"
      emptyMessage="No delivery shortages are recorded."
    />
  );
}

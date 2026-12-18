"use client";

import { useState, useMemo, useCallback } from "react";
import type { ReactNode } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { FileText, Eye, Download, Share2, Package } from "@/components/ui/icons";
import type { WrrArchiveRow } from "@/lib/db/queries/documents";
import { DocumentPreviewModal, type PreviewDocData } from "./DocumentPreviewModal";
import { DataTable } from "@/components/tables/DataTable";
import { copyTextToClipboard } from "@/lib/copy-to-clipboard";
import { toast } from "@/components/ui/boardui/Toast";
import { useDocumentsArchiveSearch } from "./DocumentsFilterBar";

interface WrrDocumentsTableProps {
  rows: WrrArchiveRow[];
  filters?: ReactNode;
}

export function WrrDocumentsTable({ rows, filters }: WrrDocumentsTableProps) {
  const { searchValue, onSearchValueChange } = useDocumentsArchiveSearch();
  const [previewDoc, setPreviewDoc] = useState<PreviewDocData | null>(null);
  const handleShare = useCallback(async (r: WrrArchiveRow) => {
    if (typeof window !== "undefined" && typeof navigator !== "undefined") {
      const copied = await copyTextToClipboard(`${window.location.origin}/receiving/${r.id}/print`);
      if (copied) {
        toast.success(`WRR ${r.wrrNumber} link copied. Paste it where you need it.`);
      } else {
        toast.error(`Could not copy the WRR ${r.wrrNumber} link. Open the document and copy its address instead.`);
      }
    }
  }, []);

  const handleDownload = useCallback((r: WrrArchiveRow) => {
    if (typeof window !== "undefined") {
      window.open(`/receiving/${r.id}/print`, "_blank");
    }
  }, []);

  const columns = useMemo<ColumnDef<WrrArchiveRow, unknown>[]>(() => [
    {
      accessorKey: "wrrNumber",
      header: "WRR #",
      cell: ({ row }) => <div><div className="font-mono text-mono-md font-bold text-on-surface">{row.original.wrrNumber}</div>{row.original.commercialInvoiceNo && <div className="font-mono text-mono-sm text-text-grey">CIPL: {row.original.commercialInvoiceNo}</div>}</div>,
    },
    { accessorKey: "createdAt", header: "Date", cell: ({ row }) => { const date = new Date(row.original.createdAt); return <time className="font-mono text-mono-md text-text-grey" dateTime={date.toISOString()}>{date.toISOString().slice(0, 10)}</time>; } },
    { id: "organization", accessorFn: (row) => row.vendorPartyName, header: "Organization", cell: ({ row }) => <div><div className="font-body text-body-md font-medium text-on-surface">{row.original.vendorPartyName}</div><div className="font-mono text-mono-sm text-text-grey">{row.original.vendorPartyCode}</div></div> },
    { accessorKey: "flowType", header: "Inventory Model", cell: ({ row }) => <span className="inline-flex rounded-md bg-brand-navy/10 px-2 py-1 font-label text-label uppercase text-brand-navy">{row.original.flowType}</span> },
    { accessorKey: "totalQuantity", header: "Items / Qty", meta: { align: "right" }, cell: ({ row }) => <span className="font-mono text-mono-md text-on-surface">{row.original.itemCount} items / {row.original.totalQuantity.toLocaleString()} pcs</span> },
    {
      id: "actions", header: "Actions", enableSorting: false, meta: { align: "right" },
      cell: ({ row }) => {
        const record = row.original;
        const openPreview = (type: "wrr" | "inbound_receipt") => setPreviewDoc({
          id: record.id,
          documentNumber: type === "wrr" ? record.wrrNumber : `IGR-${record.wrrNumber.replace(/^WRR-/, "")}`,
          title: type === "wrr" ? "Warehouse Receiving Report (WRR)" : "Inbound Goods Turnover Receipt",
          documentType: type,
          status: record.status,
          generatedAt: record.confirmedAt ?? record.createdAt,
          organizationName: record.vendorPartyName,
          actorName: record.stagedByUserName,
          previewUrl: type === "wrr" ? `/receiving/${record.id}/print` : `/receiving/${record.id}/receipt`,
          downloadUrl: type === "wrr" ? `/receiving/${record.id}/print` : `/receiving/${record.id}/receipt`,
        });
        return <div className="flex flex-wrap items-center justify-end gap-2">
          <button type="button" onClick={() => openPreview("wrr")} aria-label={`Preview WRR ${record.wrrNumber}`} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 font-label text-label font-bold text-brand-navy hover:bg-background focus-visible:outline-2 focus-visible:outline-brand-royal-blue"><Eye size={14} /> WRR</button>
          <button type="button" onClick={() => openPreview("inbound_receipt")} aria-label={`Preview receipt for ${record.wrrNumber}`} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-outline-variant/40 bg-surface-white px-3 font-label text-label font-bold text-on-surface hover:bg-surface-light-grey focus-visible:outline-2 focus-visible:outline-brand-royal-blue"><FileText size={14} /> Receipt</button>
          <button type="button" onClick={() => handleShare(record)} aria-label={`Share WRR ${record.wrrNumber}`} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-outline-variant/40 bg-surface-white px-3 text-text-grey hover:bg-surface-light-grey hover:text-on-surface focus-visible:outline-2 focus-visible:outline-brand-royal-blue"><Share2 size={14} /><span className="sm:hidden">Share</span></button>
          <button type="button" onClick={() => handleDownload(record)} aria-label={`Open WRR ${record.wrrNumber}`} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-brand-navy px-3 text-surface-white hover:bg-brand-navy/90 focus-visible:outline-2 focus-visible:outline-brand-royal-blue"><Download size={14} /><span className="sm:hidden">Open</span></button>
        </div>;
      },
    },
  ], [handleDownload, handleShare]);

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-outline-variant/60 bg-surface-white p-10 text-center">
        <div className="mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl border border-brand-navy/20 bg-brand-navy/10 text-brand-navy">
          <Package size={24} aria-hidden="true" />
        </div>
        <h3 className="font-heading text-title-sm font-bold text-on-surface">No Warehouse Receiving Reports</h3>
        <p className="mt-1 max-w-md font-body text-body-sm text-text-grey">
          No inbound receiving reports match your search query or filter selection. Adjust your filters or check back after receiving new shipments.
        </p>
      </div>
    );
  }

  return (
    <>
      <DataTable
        columns={columns}
        data={rows}
        headerContent={filters}
        searchValue={searchValue}
        onSearchValueChange={onSearchValueChange}
        title="Warehouse Receiving Reports"
        subtitle="Confirmed receiving records and their generated documents."
        enableGlobalSearch={false}
        initialPageSize={10}
        initialSorting={[{ id: "createdAt", desc: true }]}
        stickyColumnIds={["wrrNumber"]}
        emptyMessage="No warehouse receiving reports are available."
      />
      <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />
    </>
  );
}

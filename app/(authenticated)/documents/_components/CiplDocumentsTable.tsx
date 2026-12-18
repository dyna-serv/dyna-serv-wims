"use client";

import { useState, useMemo, useCallback } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { FileText, Eye, Download, Share2, Paperclip } from "@/components/ui/icons";
import type { CiplArchiveRow } from "@/lib/db/queries/documents";
import { DocumentPreviewModal, type PreviewDocData } from "./DocumentPreviewModal";
import { DataTable } from "@/components/tables/DataTable";
import { copyTextToClipboard } from "@/lib/copy-to-clipboard";
import { toast } from "@/components/ui/boardui/Toast";
import { useDocumentsArchiveSearch } from "./DocumentsFilterBar";

interface CiplDocumentsTableProps {
  rows: CiplArchiveRow[];
  filters?: ReactNode;
}

export function CiplDocumentsTable({ rows, filters }: CiplDocumentsTableProps) {
  const { searchValue, onSearchValueChange } = useDocumentsArchiveSearch();
  const [previewDoc, setPreviewDoc] = useState<PreviewDocData | null>(null);

  // `ciplFileUrl` holds a private Storage object path
  // (`cipl/{wrr_id}/{upload_uuid}/{file}`, specs/04 §10.2), not a URL. It is
  // only readable through a signed URL, which the WRR detail page mints behind
  // its own `receiving.view` gate (getCiplSignedUrl). So every action here
  // routes to that page rather than putting the raw path in an href — which
  // would be a broken same-origin link and would publish the object path.
  const handleShare = useCallback(async (row: CiplArchiveRow) => {
    const url = typeof window !== "undefined" ? `${window.location.origin}/receiving/${row.id}` : "";
    if (url && typeof navigator !== "undefined") {
      const documentNumber = row.commercialInvoiceNo || row.wrrNumber;
      const copied = await copyTextToClipboard(url);
      if (copied) {
        toast.success(`CIPL ${documentNumber} link copied. Paste it where you need it.`);
      } else {
        toast.error(`Could not copy the CIPL ${documentNumber} link. Open the document and copy its address instead.`);
      }
    }
  }, []);

  const handleDownload = useCallback((row: CiplArchiveRow) => {
    if (typeof window !== "undefined") {
      window.open(`/receiving/${row.id}`, "_blank", "noopener,noreferrer");
    }
  }, []);

  const columns = useMemo<ColumnDef<CiplArchiveRow, unknown>[]>(() => [
    {
      id: "invoiceNumber",
      accessorFn: (row) => row.commercialInvoiceNo || "CIPL / Invoice",
      header: "Invoice / CI/PL #",
      cell: ({ row }) => (
        <div>
          <div className="flex items-center gap-1.5 font-mono text-mono-md font-bold text-on-surface"><FileText size={15} className="text-brand-navy shrink-0" /><span>{row.original.commercialInvoiceNo || "CIPL / Invoice"}</span></div>
          {row.original.ciplFileUrl && <span className="inline-flex items-center gap-1 font-body text-[11px] text-brand-navy font-semibold"><Paperclip size={11} /> Uploaded Document</span>}
        </div>
      ),
    },
    { accessorKey: "wrrNumber", header: "WRR Ref", cell: ({ row }) => <Link href={`/receiving/${row.original.id}`} className="font-mono text-mono-sm font-bold text-brand-navy hover:underline">{row.original.wrrNumber}</Link> },
    { accessorKey: "createdAt", header: "Date", cell: ({ row }) => <time className="font-mono text-mono-md text-text-grey" dateTime={new Date(row.original.createdAt).toISOString()}>{new Date(row.original.createdAt).toISOString().slice(0, 10)}</time> },
    { id: "vendor", accessorFn: (row) => row.vendorPartyName, header: "Organization", cell: ({ row }) => <div><div className="font-body text-body-md font-medium text-on-surface">{row.original.vendorPartyName}</div><div className="font-mono text-mono-sm text-text-grey">{row.original.vendorPartyCode}</div></div> },
    { accessorKey: "flowType", header: "Inventory Model", cell: ({ row }) => <span className="inline-flex rounded-md bg-brand-navy/10 px-2 py-1 font-label text-label uppercase text-brand-navy">{row.original.flowType}</span> },
    { accessorKey: "totalQuantity", header: "Items / Qty", meta: { align: "right" }, cell: ({ row }) => <span className="font-mono text-mono-md text-on-surface">{row.original.itemCount} items / {row.original.totalQuantity.toLocaleString()} pcs</span> },
    {
      id: "actions",
      header: "Actions",
      enableSorting: false,
      meta: { align: "right" },
      cell: ({ row }) => {
        const record = row.original;
        const documentNumber = record.commercialInvoiceNo || "CIPL / Invoice";
        return (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button type="button" onClick={() => setPreviewDoc({ id: record.id, documentNumber, title: `Imported CI/PL Supplier Document — ${documentNumber}`, documentType: "cipl", status: record.status, organizationName: record.vendorPartyName, previewUrl: null, downloadUrl: null, snapshotHash: null, generatedAt: record.confirmedAt ?? record.createdAt, actorName: null })} title="Preview Imported CIPL" className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 font-label text-label font-bold text-brand-navy hover:bg-background focus-visible:outline-2 focus-visible:outline-brand-royal-blue"><Eye size={14} /> Preview</button>
            <button type="button" onClick={() => handleShare(record)} aria-label={`Copy link for CIPL ${documentNumber}`} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-outline-variant/40 bg-surface-white px-3 text-text-grey hover:bg-surface-light-grey hover:text-on-surface focus-visible:outline-2 focus-visible:outline-brand-royal-blue"><Share2 size={14} /><span className="sm:hidden">Share</span></button>
            <button type="button" onClick={() => handleDownload(record)} aria-label={`Open CIPL ${documentNumber}`} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-brand-navy px-3 text-surface-white hover:bg-brand-navy/90 focus-visible:outline-2 focus-visible:outline-brand-royal-blue"><Download size={14} /><span className="sm:hidden">Open</span></button>
          </div>
        );
      },
    },
  ], [handleDownload, handleShare]);

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-outline-variant/60 bg-surface-white p-10 text-center">
        <div className="mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl border border-brand-navy/20 bg-brand-navy/10 text-brand-navy">
          <Paperclip size={24} aria-hidden="true" />
        </div>
        <h3 className="font-heading text-title-sm font-bold text-on-surface">No Supplier CI/PL Documents</h3>
        <p className="mt-1 max-w-md font-body text-body-sm text-text-grey">
          No imported commercial invoices or packing lists match your search. Uploaded supplier files will appear here automatically once attached during receiving.
        </p>
      </div>
    );
  }

  return (
    <>
      <DataTable
        headerContent={filters}
        searchValue={searchValue}
        onSearchValueChange={onSearchValueChange}
        columns={columns}
        data={rows}
        title="Supplier CI/PL Documents"
        subtitle="Uploaded commercial invoices and packing lists linked to receiving records."
        enableGlobalSearch={false}
        initialPageSize={10}
        stickyColumnIds={["invoiceNumber"]}
        emptyMessage="No supplier CI/PL documents are available."
      />
      {previewDoc && (
        <DocumentPreviewModal
          doc={previewDoc}
          onClose={() => setPreviewDoc(null)}
        />
      )}
    </>
  );
}

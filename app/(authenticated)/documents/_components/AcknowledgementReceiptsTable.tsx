"use client";

import { useState, useMemo, useCallback } from "react";
import type { ReactNode } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Eye, Download, Share2, CheckCircle2, Info, Paperclip } from "@/components/ui/icons";
import type { AcknowledgementReceiptArchiveRow } from "@/lib/db/queries/documents";
import { DocumentPreviewModal, type PreviewDocData } from "./DocumentPreviewModal";
import { DocumentReprintDialog } from "./DocumentReprintDialog";
import { DataTable } from "@/components/tables/DataTable";
import { copyTextToClipboard } from "@/lib/copy-to-clipboard";
import { toast } from "@/components/ui/boardui/Toast";
import { useDocumentsArchiveSearch } from "./DocumentsFilterBar";

interface AcknowledgementReceiptsTableProps {
  rows: AcknowledgementReceiptArchiveRow[];
  filters?: ReactNode;
}

export function AcknowledgementReceiptsTable({ rows, filters }: AcknowledgementReceiptsTableProps) {
  const { searchValue, onSearchValueChange } = useDocumentsArchiveSearch();
  const [previewDoc, setPreviewDoc] = useState<PreviewDocData | null>(null);
  const [reprintTarget, setReprintTarget] = useState<{ id: string; number: string } | null>(null);
  const handleShare = useCallback(async (r: AcknowledgementReceiptArchiveRow) => {
    if (typeof window !== "undefined" && typeof navigator !== "undefined") {
      const copied = await copyTextToClipboard(`${window.location.origin}/pick-lists/${r.pickListId}/receipt`);
      if (copied) {
        toast.success(`Acknowledgement Receipt ${r.documentNumber} link copied. Paste it where you need it.`);
      } else {
        toast.error(`Could not copy the Acknowledgement Receipt ${r.documentNumber} link. Open the receipt and copy its address instead.`);
      }
    }
  }, []);

  const handleDownload = useCallback((r: AcknowledgementReceiptArchiveRow) => {
    if (typeof window !== "undefined") {
      window.open(`/pick-lists/${r.pickListId}/receipt`, "_blank");
    }
  }, []);

  const columns = useMemo<ColumnDef<AcknowledgementReceiptArchiveRow, unknown>[]>(() => [
    { accessorKey: "documentNumber", header: "Doc #", cell: ({ row }) => <div><div className="font-mono text-mono-md font-bold text-on-surface">{row.original.documentNumber}</div><div className="font-mono text-mono-sm text-text-grey">PL: {row.original.pickListNumber}</div></div> },
    { accessorKey: "createdAt", header: "Date", cell: ({ row }) => { const date = new Date(row.original.createdAt); return <time className="font-mono text-mono-md text-text-grey" dateTime={date.toISOString()}>{date.toISOString().slice(0, 10)}</time>; } },
    { id: "customer", accessorFn: (row) => row.customerPartyName, header: "Organization", cell: ({ row }) => <div><div className="font-body text-body-md font-medium text-on-surface">{row.original.customerPartyName}</div><div className="font-mono text-mono-sm text-text-grey">{row.original.customerPartyCode}</div></div> },
    { accessorKey: "flowType", header: "Inventory Model", cell: ({ row }) => <span className="inline-flex rounded-md bg-brand-navy/10 px-2 py-1 font-label text-label uppercase text-brand-navy">{row.original.flowType}</span> },
    { accessorKey: "packageCount", header: "Qty / Total", meta: { align: "right" }, cell: ({ row }) => <div><div className="font-mono text-mono-md text-on-surface font-bold">{row.original.packageCount.toLocaleString()} ctns</div><div className="font-mono text-mono-sm text-text-grey">{row.original.totalQuantity.toLocaleString()} pcs total</div></div> },
    {
      id: "actions", header: "Actions", enableSorting: false, meta: { align: "right" },
      cell: ({ row }) => {
        const record = row.original;
        return <div className="flex flex-wrap items-center justify-end gap-2">
          <button type="button" onClick={() => setPreviewDoc({ id: record.id, documentNumber: record.documentNumber, title: "Delivery Receipt & Acknowledgement Receipt (DR / AR)", documentType: "acknowledgement_receipt", status: record.status, snapshotHash: record.snapshotHash, generatedAt: record.generatedAt ?? record.createdAt, organizationName: record.customerPartyName, actorName: record.dispatchedByName, previewUrl: `/pick-lists/${record.pickListId}/receipt`, downloadUrl: `/pick-lists/${record.pickListId}/receipt` })} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 font-label text-label font-bold text-brand-navy hover:bg-background focus-visible:outline-2 focus-visible:outline-brand-royal-blue"><Eye size={14} /> Preview</button>
          {record.deliveryReceiptPath && <button type="button" onClick={() => setPreviewDoc({ id: record.id, documentNumber: `POD-${record.documentNumber.replace(/^AR-/, "")}`, title: "Signed Proof of Delivery (POD)", documentType: "acknowledgement_receipt", status: record.status, snapshotHash: record.snapshotHash, generatedAt: record.generatedAt ?? record.createdAt, organizationName: record.customerPartyName, actorName: record.dispatchedByName, previewUrl: record.deliveryReceiptPath, downloadUrl: record.deliveryReceiptPath })} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-outline-variant/40 bg-surface-white px-3 font-label text-label font-bold text-on-surface hover:bg-surface-light-grey focus-visible:outline-2 focus-visible:outline-brand-royal-blue"><Paperclip size={14} /> POD</button>}
          <button type="button" onClick={() => handleShare(record)} aria-label={`Share acknowledgement receipt ${record.documentNumber}`} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-outline-variant/40 bg-surface-white px-3 text-text-grey hover:bg-surface-light-grey hover:text-on-surface focus-visible:outline-2 focus-visible:outline-brand-royal-blue"><Share2 size={14} /><span className="sm:hidden">Share</span></button>
          <button type="button" onClick={() => handleDownload(record)} aria-label={`Open acknowledgement receipt ${record.documentNumber}`} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-brand-navy px-3 text-surface-white hover:bg-brand-navy/90 focus-visible:outline-2 focus-visible:outline-brand-royal-blue"><Download size={14} /><span className="sm:hidden">Open</span></button>
        </div>;
      },
    },
  ], [handleDownload, handleShare]);

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-outline-variant/60 bg-surface-white p-10 text-center">
        <div className="mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl border border-brand-navy/20 bg-brand-navy/10 text-brand-navy">
          <CheckCircle2 size={24} aria-hidden="true" />
        </div>
        <h3 className="font-heading text-title-sm font-bold text-on-surface">No Delivery Receipts or ARs</h3>
        <p className="mt-1 max-w-md font-body text-body-sm text-text-grey">
          No signed acknowledgement receipts or proof of delivery records match your filters. Dispatched releases will appear here automatically.
        </p>
      </div>
    );
  }

  return (
    <>
      {/* VMI Disclaimer Banner */}
      <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-status-pending/30 bg-status-pending/10 p-4">
        <Info className="mt-0.5 shrink-0 text-status-pending" size={18} />
        <p className="font-body text-body-sm text-on-surface">
          <strong>Pricing Notice:</strong> Trading delivery receipt prices are finalized financial amounts. VMI prices shown are per-release reference values only; authoritative billing is the period VMI Statement of Account.
        </p>
      </div>

      <DataTable
        headerContent={filters}
        searchValue={searchValue}
        onSearchValueChange={onSearchValueChange}
        columns={columns}
        data={rows}
        title="Delivery Receipts and Acknowledgement Receipts"
        subtitle="Signed dispatch documents and proof-of-delivery records."
        enableGlobalSearch={false}
        initialPageSize={10}
        initialSorting={[{ id: "createdAt", desc: true }]}
        stickyColumnIds={["documentNumber"]}
        emptyMessage="No acknowledgement receipts are available."
      />
      <DocumentPreviewModal
        doc={previewDoc}
        onClose={() => setPreviewDoc(null)}
        onReprint={(doc) => setReprintTarget({ id: doc.id, number: doc.documentNumber })}
      />

      {reprintTarget && (
        <DocumentReprintDialog
          documentId={reprintTarget.id}
          documentNumber={reprintTarget.number}
          onClose={() => setReprintTarget(null)}
          onSuccess={(res) => {
            setReprintTarget(null);
            toast.success(`Reprint authorized for ${res.documentNumber}. Watermark: ${res.watermarkText}`);
          }}
        />
      )}
    </>
  );
}

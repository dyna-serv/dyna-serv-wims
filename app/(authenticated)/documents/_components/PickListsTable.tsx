"use client";

import { useState, useMemo, useCallback } from "react";
import type { ReactNode } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Eye, Download, Share2, Package, FileText, Paperclip } from "@/components/ui/icons";
import type { PickListArchiveRow } from "@/lib/db/queries/documents";
import { DocumentPreviewModal, type PreviewDocData } from "./DocumentPreviewModal";
import { DocumentReprintDialog } from "./DocumentReprintDialog";
import { DataTable } from "@/components/tables/DataTable";
import { copyTextToClipboard } from "@/lib/copy-to-clipboard";
import { toast } from "@/components/ui/boardui/Toast";
import { useDocumentsArchiveSearch } from "./DocumentsFilterBar";

interface PickListsTableProps {
  rows: PickListArchiveRow[];
  filters?: ReactNode;
}

export function PickListsTable({ rows, filters }: PickListsTableProps) {
  const { searchValue, onSearchValueChange } = useDocumentsArchiveSearch();
  const [previewDoc, setPreviewDoc] = useState<PreviewDocData | null>(null);
  const [reprintTarget, setReprintTarget] = useState<{ id: string; number: string } | null>(null);
  const handleShare = useCallback(async (r: PickListArchiveRow) => {
    if (typeof window !== "undefined" && typeof navigator !== "undefined") {
      const copied = await copyTextToClipboard(`${window.location.origin}/pick-lists/${r.pickListId}/print`);
      if (copied) {
        toast.success(`Pick List ${r.documentNumber} link copied. Paste it where you need it.`);
      } else {
        toast.error(`Could not copy the Pick List ${r.documentNumber} link. Open the document and copy its address instead.`);
      }
    }
  }, []);

  const handleDownload = useCallback((r: PickListArchiveRow) => {
    if (typeof window !== "undefined") {
      window.open(`/pick-lists/${r.pickListId}/print`, "_blank");
    }
  }, []);

  const columns = useMemo<ColumnDef<PickListArchiveRow, unknown>[]>(() => [
    { accessorKey: "documentNumber", header: "Doc #", cell: ({ row }) => <div><div className="font-mono text-mono-md font-bold text-on-surface">{row.original.documentNumber}</div><div className="font-mono text-mono-sm text-text-grey">Ref: {row.original.pickListNumber}</div></div> },
    { accessorKey: "createdAt", header: "Date", cell: ({ row }) => { const date = new Date(row.original.createdAt); return <time className="font-mono text-mono-md text-text-grey" dateTime={date.toISOString()}>{date.toISOString().slice(0, 10)}</time>; } },
    { id: "customer", accessorFn: (row) => row.customerPartyName, header: "Organization", cell: ({ row }) => <div><div className="font-body text-body-md font-medium text-on-surface">{row.original.customerPartyName}</div><div className="font-mono text-mono-sm text-text-grey">{row.original.customerPartyCode}</div></div> },
    { accessorKey: "flowType", header: "Inventory Model", cell: ({ row }) => <span className="inline-flex rounded-md bg-brand-navy/10 px-2 py-1 font-label text-label uppercase text-brand-navy">{row.original.flowType}</span> },
    { accessorKey: "packageCount", header: "Qty / Total", meta: { align: "right" }, cell: ({ row }) => <div><div className="font-mono text-mono-md font-bold text-on-surface">{row.original.packageCount.toLocaleString()} ctns</div><div className="font-mono text-mono-sm text-text-grey">{row.original.totalQuantity.toLocaleString()} pcs total</div></div> },
    {
      id: "actions", header: "Actions", enableSorting: false, meta: { align: "right" },
      cell: ({ row }) => {
        const record = row.original;
        const openPreview = (deliveryReceipt: boolean) => setPreviewDoc({ id: record.pickListId, documentNumber: deliveryReceipt ? `DRA-${record.documentNumber.replace(/^PL-/, "")}` : record.documentNumber, title: deliveryReceipt ? "Delivery Receipt & Acknowledgement Receipt (DR / AR)" : "Pick List Work Order", documentType: deliveryReceipt ? "acknowledgement_receipt" : "pick_list", status: record.status, snapshotHash: record.snapshotHash, generatedAt: record.generatedAt ?? record.createdAt, organizationName: record.customerPartyName, actorName: record.createdByName, previewUrl: deliveryReceipt ? record.deliveryReceiptPath ?? `/pick-lists/${record.pickListId}/receipt` : `/pick-lists/${record.pickListId}/print`, downloadUrl: deliveryReceipt ? record.deliveryReceiptPath ?? `/pick-lists/${record.pickListId}/receipt` : `/pick-lists/${record.pickListId}/print` });
        return <div className="flex flex-wrap items-center justify-end gap-2">
          <button type="button" onClick={() => openPreview(false)} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 font-label text-label font-bold text-brand-navy hover:bg-background focus-visible:outline-2 focus-visible:outline-brand-royal-blue"><Eye size={14} /> {record.deliveryReceiptPath ? "PL" : "Preview"}</button>
          {record.deliveryReceiptPath && <button type="button" onClick={() => openPreview(true)} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-outline-variant/40 bg-surface-white px-3 font-label text-label font-bold text-on-surface hover:bg-surface-light-grey focus-visible:outline-2 focus-visible:outline-brand-royal-blue"><Paperclip size={14} /> DRA</button>}
          <button type="button" onClick={() => handleShare(record)} aria-label={`Share Pick List ${record.documentNumber}`} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-outline-variant/40 bg-surface-white px-3 text-text-grey hover:bg-surface-light-grey focus-visible:outline-2 focus-visible:outline-brand-royal-blue"><Share2 size={14} /><span className="sm:hidden">Share</span></button>
          <button type="button" onClick={() => handleDownload(record)} aria-label={`Open Pick List ${record.documentNumber}`} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-brand-navy px-3 text-surface-white hover:bg-brand-navy/90 focus-visible:outline-2 focus-visible:outline-brand-royal-blue"><Download size={14} /><span className="sm:hidden">Open</span></button>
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
        <h3 className="font-heading text-title-sm font-bold text-on-surface">No Pick Lists or DRA Documents</h3>
        <p className="mt-1 max-w-md font-body text-body-sm text-text-grey">
          No outbound pick lists or delivery receipts match your active filters. Generate new pick lists in Outgoing Withdrawal to view them here.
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
        title="Pick Lists and Delivery Receipts"
        subtitle="Outbound work orders and their generated acknowledgement documents."
        enableGlobalSearch={false}
        initialPageSize={10}
        initialSorting={[{ id: "createdAt", desc: true }]}
        stickyColumnIds={["documentNumber"]}
        emptyMessage="No pick list documents are available."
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

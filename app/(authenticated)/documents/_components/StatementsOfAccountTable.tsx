"use client";

import { useState, useMemo, useCallback } from "react";
import type { ReactNode } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Lock, FileText, Download, Share2, Eye } from "@/components/ui/icons";
import type { StatementOfAccountArchiveRow } from "@/lib/db/queries/documents";
import { DocumentPreviewModal, type PreviewDocData } from "./DocumentPreviewModal";
import { DataTable } from "@/components/tables/DataTable";
import { copyTextToClipboard } from "@/lib/copy-to-clipboard";
import { toast } from "@/components/ui/boardui/Toast";
import { useDocumentsArchiveSearch } from "./DocumentsFilterBar";

interface StatementsOfAccountTableProps {
  rows: StatementOfAccountArchiveRow[];
  canReadFinancial: boolean;
  filters?: ReactNode;
}

export function StatementsOfAccountTable({
  rows,
  canReadFinancial,
  filters,
}: StatementsOfAccountTableProps) {
  const { searchValue, onSearchValueChange } = useDocumentsArchiveSearch();
  const [previewDoc, setPreviewDoc] = useState<PreviewDocData | null>(null);
  const handleShare = useCallback(async (r: StatementOfAccountArchiveRow) => {
    if (typeof window !== "undefined" && typeof navigator !== "undefined") {
      const copied = await copyTextToClipboard(`${window.location.origin}/billing-pricing/soa/${r.partyId}?partyId=${r.partyId}`);
      if (copied) {
        toast.success(`Statement of Account ${r.periodNumber} link copied. Paste it where you need it.`);
      } else {
        toast.error(`Could not copy the Statement of Account ${r.periodNumber} link. Open the statement and copy its address instead.`);
      }
    }
  }, []);

  const handleDownload = useCallback((r: StatementOfAccountArchiveRow) => {
    if (typeof window !== "undefined") {
      window.open(`/billing-pricing/soa/${r.partyId}?partyId=${r.partyId}`, "_blank");
    }
  }, []);

  const columns = useMemo<ColumnDef<StatementOfAccountArchiveRow, unknown>[]>(() => [
    { accessorKey: "periodNumber", header: "SOA Period #", cell: ({ row }) => <div><div className="font-mono text-mono-md font-bold text-on-surface">{row.original.periodNumber}</div><div className="font-mono text-mono-sm text-text-grey">FX: ₱{row.original.lockedExchangeRatePhp.toFixed(2)}</div></div> },
    { accessorKey: "periodStartDate", header: "Date Range", cell: ({ row }) => <span className="font-mono text-mono-sm text-text-grey">{row.original.periodStartDate} to {row.original.periodEndDate}</span> },
    { id: "organization", accessorFn: (row) => row.partyName, header: "Organization", cell: ({ row }) => <div><div className="font-body text-body-md font-medium text-on-surface">{row.original.partyName}</div><div className="font-mono text-mono-sm text-text-grey">{row.original.partyCode}</div></div> },
    { accessorKey: "storageChargeUsd", header: "Storage (USD)", meta: { align: "right" }, cell: ({ row }) => <span className="font-mono text-mono-md text-on-surface">${row.original.storageChargeUsd.toLocaleString(undefined, { minimumFractionDigits: 2 })}</span> },
    { accessorKey: "billingStatementTotalUsd", header: "Total (USD / PHP)", meta: { align: "right" }, cell: ({ row }) => { const r = row.original; const php = r.billingStatementTotalUsd * r.lockedExchangeRatePhp; return <div><div className="font-mono text-mono-md font-bold text-on-surface">${r.billingStatementTotalUsd.toLocaleString(undefined, { minimumFractionDigits: 2 })}</div><div className="font-mono text-mono-sm text-text-grey">≈ ₱{php.toLocaleString(undefined, { minimumFractionDigits: 2 })}</div></div>; } },
    { id: "actions", header: "Actions", enableSorting: false, meta: { align: "right" }, cell: ({ row }) => { const r = row.original; return <div className="flex flex-wrap items-center justify-end gap-2"><button type="button" onClick={() => setPreviewDoc({ id: r.id, documentNumber: r.periodNumber, title: "Statement of Account (SOA Package)", documentType: "soa", status: r.status, organizationName: r.partyName, actorName: r.closedByUserName, generatedAt: r.closedAt ?? r.createdAt, previewUrl: `/billing-pricing/soa/${r.partyId}?partyId=${r.partyId}`, downloadUrl: `/billing-pricing/soa/${r.partyId}?partyId=${r.partyId}` })} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-surface px-3 font-label text-label font-bold text-brand-navy hover:bg-background focus-visible:outline-2 focus-visible:outline-brand-royal-blue"><Eye size={14} /> Preview</button><button type="button" onClick={() => handleShare(r)} aria-label={`Share SOA ${r.periodNumber}`} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-outline-variant/40 bg-surface-white px-3 text-text-grey hover:bg-surface-light-grey focus-visible:outline-2 focus-visible:outline-brand-royal-blue"><Share2 size={14} /><span className="sm:hidden">Share</span></button><button type="button" onClick={() => handleDownload(r)} aria-label={`Open SOA ${r.periodNumber}`} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-brand-navy px-3 text-surface-white hover:bg-brand-navy/90 focus-visible:outline-2 focus-visible:outline-brand-royal-blue"><Download size={14} /><span className="sm:hidden">Open</span></button></div>; } },
  ], [handleDownload, handleShare]);

  if (!canReadFinancial) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-status-held/30 bg-status-held/10 px-6 py-12 text-center shadow-elevation-1">
        <Lock size={44} className="text-status-held" aria-hidden="true" />
        <h3 className="font-heading text-headline-sm font-bold text-status-held">
          Financial Access Clearance Required
        </h3>
        <p className="max-w-md font-body text-body-md text-on-surface">
          Viewing Statements of Account and commercial billing summaries requires the{" "}
          <span className="font-mono text-mono-md font-bold">reporting.financial_read</span> capability.
        </p>
        <p className="font-body text-body-sm text-text-grey">
          Please contact a warehouse supervisor or system administrator to request access.
        </p>
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-outline-variant/60 bg-surface-white p-10 text-center">
        <div className="mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl border border-brand-navy/20 bg-brand-navy/10 text-brand-navy">
          <FileText size={24} aria-hidden="true" />
        </div>
        <h3 className="font-heading text-title-sm font-bold text-on-surface">No Statements of Account</h3>
        <p className="mt-1 max-w-md font-body text-body-sm text-text-grey">
          No monthly or periodic billing statements match the active filters. Generated statements from Billing &amp; Pricing will populate here.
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
        title="Statements of Account"
        subtitle="Financial statements for organizations with approved financial access."
        enableGlobalSearch={false}
        initialPageSize={10}
        initialSorting={[{ id: "periodStartDate", desc: true }]}
        stickyColumnIds={["periodNumber"]}
        emptyMessage="No Statements of Account are available."
      />
      <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />
    </>
  );
}

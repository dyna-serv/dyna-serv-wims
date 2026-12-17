"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";
import {
  Boxes,
  CheckCircle2,
  FileText,
  ArrowRight,
  Search,
  Building2,
  Sparkles,
  ExternalLink,
} from "@/components/ui/icons";
import type { PickListRow } from "@/lib/db/queries/withdrawals";
import { DataTable } from "@/components/tables/DataTable";
import { MobileDataCard } from "@/components/ui/MobileDataCard";

const FLOW_LABELS: Record<string, { label: string; style: string }> = {
  vmi: {
    label: "VMI",
    style: "bg-purple-100 text-purple-900 border-purple-200",
  },
  trading: {
    label: "Trading",
    style: "bg-blue-100 text-blue-900 border-blue-200",
  },
  supplies: {
    label: "Supplies",
    style: "bg-slate-100 text-slate-900 border-slate-200",
  },
};

interface ToPickQueueProps {
  rows: PickListRow[];
  isDeleted?: boolean;
}

export function ToPickQueue({ rows, isDeleted = false }: ToPickQueueProps) {
  const { formatDateTime } = useFormatSettings();
  const [searchQuery, setSearchQuery] = useState("");

  const filteredRows = useMemo(() => {
    if (!searchQuery.trim()) return rows;
    const q = searchQuery.toLowerCase().trim();
    return rows.filter((row) => {
      const plMatch = (row.pickListNumber ?? "").toLowerCase().includes(q);
      const partyMatch = (row.endCustomerPartyName ?? row.customerPartyName ?? "").toLowerCase().includes(q) ||
        (row.customerPartyId ?? "").toLowerCase().includes(q);
      const flowMatch = (row.flowType ?? "").toLowerCase().includes(q);
      return plMatch || partyMatch || flowMatch;
    });
  }, [rows, searchQuery]);

  const deletedColumns: ColumnDef<PickListRow, unknown>[] = [
    { accessorKey: "pickListNumber", header: "Pick List #", cell: ({ getValue }) => <span className="font-mono font-bold text-brand-navy">{String(getValue() || "Not assigned")}</span> },
    { accessorKey: "flowType", header: "Inventory Model", cell: ({ getValue }) => <span className="inline-flex rounded-full bg-surface-light-grey px-2.5 py-1 font-label text-label-xs font-bold text-text-grey uppercase">{String(getValue() || "Not recorded")}</span> },
    { id: "recipient", header: "Recipient", accessorFn: (row) => row.endCustomerPartyName || row.endCustomerPartyId || "Not assigned" },
    { accessorKey: "deletedAt", header: "Deleted At", cell: ({ getValue }) => { const value = getValue(); return value ? formatDateTime(value as Date | string) : "Not recorded"; } },
    { id: "actions", header: "Action", cell: ({ row }) => <Link href={`/pick-lists/${row.original.id}/print`} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-outline-variant/60 bg-surface-white px-3 font-label text-label-xs font-bold text-on-surface hover:bg-surface-light-grey"><FileText size={14} aria-hidden="true" /> View PDF</Link> },
  ];

  const activeColumns: ColumnDef<PickListRow, unknown>[] = [
    { accessorKey: "pickListNumber", header: "Pick List #", cell: ({ row }) => <Link href={`/pick-lists/${row.original.id}/pick`} className="inline-flex items-center gap-1.5 font-mono font-bold text-brand-navy hover:text-primary"><span>{row.original.pickListNumber}</span><ExternalLink size={14} aria-hidden="true" /></Link> },
    { accessorKey: "flowType", header: "Inventory Model", cell: ({ row }) => { const flowConfig = FLOW_LABELS[row.original.flowType] ?? { label: row.original.flowType.toUpperCase(), style: "bg-surface-light-grey text-text-grey border-outline-variant/40" }; return <span className={`inline-flex items-center rounded-full border px-2.5 py-1 font-label text-label-xs font-bold uppercase ${flowConfig.style}`}>{flowConfig.label}</span>; } },
    { id: "endCustomer", header: "End Customer", accessorFn: (row) => row.endCustomerPartyName || row.endCustomerPartyId || "Not assigned", cell: ({ row }) => <span className="inline-flex items-center gap-2 font-body text-body-md font-semibold text-on-surface"><Building2 size={15} aria-hidden="true" />{row.original.endCustomerPartyName || row.original.endCustomerPartyId}</span> },
    { accessorKey: "createdAt", header: "Allocated At", cell: ({ getValue }) => { const value = getValue(); return value ? <time dateTime={new Date(value as string | Date).toISOString()}>{formatDateTime(value as Date | string)}</time> : "Not recorded"; } },
    { id: "status", header: "Status", accessorFn: () => "Ready to Pick", cell: () => <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/20 bg-amber-50 px-2.5 py-1 font-label text-label-xs font-bold uppercase text-amber-900"><span className="h-1.5 w-1.5 rounded-full bg-amber-500" />Ready to Pick</span> },
    { id: "actions", header: "Actions", meta: { align: "right" }, cell: ({ row }) => <div className="flex flex-wrap items-center justify-end gap-2"><Link href={`/pick-lists/${row.original.id}/print`} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-outline-variant/60 bg-surface-white px-3 font-label text-label-xs font-bold text-on-surface hover:bg-surface-light-grey"><FileText size={14} aria-hidden="true" /> PDF</Link><Link href={`/pick-lists/${row.original.id}/pick`} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-brand-navy px-3.5 font-label text-label-xs font-bold text-surface-white hover:bg-brand-navy/90"><span>Review &amp; Approve</span><ArrowRight size={14} aria-hidden="true" /></Link></div> },
  ];

  function handleScrollToDraft() {
    const el = document.getElementById("draft-generator") || document.querySelector("form");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  if (isDeleted) {
    return (
      <section
        aria-labelledby="deleted-pick-lists-heading"
        className="overflow-hidden rounded-2xl border border-outline-variant/40 bg-surface-white shadow-elevation-2"
      >
        <div className="border-b border-outline-variant/30 px-5 py-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="deleted-pick-lists-heading" className="font-heading text-title-lg font-bold text-on-surface">
                Deleted Pick Lists
              </h2>
              <p className="mt-1 font-body text-body-sm text-text-grey">
                Soft-deleted pick lists remain available for audit and compliance records.
              </p>
            </div>
            <span className="rounded-full bg-surface-light-grey px-3 py-1 font-label text-label-xs font-bold text-text-grey">
              {rows.length} archived
            </span>
          </div>
        </div>

        {rows.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="font-body text-body-md text-text-grey">No deleted pick lists found.</p>
          </div>
        ) : (<>
          <DataTable
            columns={deletedColumns}
            data={rows}
            showHeader={false}
            enableGlobalSearch={false}
            enablePagination={false}
            tableBreakpoint="md"
            stickyColumnIds={["pickListNumber"]}
            emptyMessage="No deleted pick lists found."
            renderMobileCard={({ row }) => {
              const item = row.original;
              return <MobileDataCard title={item.pickListNumber} subtitle={item.endCustomerPartyName || item.endCustomerPartyId} badge={<span className="rounded-full bg-surface-light-grey px-2 py-1 font-label text-xs font-bold uppercase text-text-secondary">{item.flowType}</span>} fields={[{ label: "Deleted", value: item.deletedAt ? formatDateTime(item.deletedAt) : "Not recorded" }]} actions={<Link href={`/pick-lists/${item.id}/print`} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-outline-variant/60 px-4 font-label text-sm font-bold text-on-surface"><FileText size={15} /> View PDF</Link>} />;
            }}
          />
        </>)}
      </section>
    );
  }

  return (
    <section
      aria-labelledby="to-pick-heading"
      className="overflow-hidden rounded-2xl border border-outline-variant/40 bg-surface-white shadow-elevation-2"
    >
      {/* Header Bar */}
      <div className="border-b border-outline-variant/30 bg-linear-to-r from-surface-white via-surface-white to-[#F6F9FF] px-5 py-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-navy/10 text-brand-navy">
              <Boxes size={22} className="stroke-[2.2]" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h2 id="to-pick-heading" className="font-heading text-headline-sm font-bold text-on-surface">
                  To Pick Queue
                </h2>
                {rows.length > 0 ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-50 px-3 py-0.5 font-label text-label-xs font-bold uppercase tracking-wider text-amber-900 shadow-xs">
                    <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
                    {rows.length} {rows.length === 1 ? "List" : "Lists"} Waiting
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full border border-status-available/20 bg-status-available/10 px-3 py-0.5 font-label text-label-xs font-bold uppercase tracking-wider text-emerald-800">
                    <CheckCircle2 size={12} />
                    0 Pending
                  </span>
                )}
              </div>
              <p className="mt-0.5 font-body text-body-sm text-text-grey">
                Review the reserved stock, then approve it before it moves to Dispatch. Corrections require a new draft.
              </p>
            </div>
          </div>

          {rows.length > 0 && (
            <div className="w-full sm:w-auto min-w-[220px]">
              <div className="relative">
                <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-grey/60" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter pick lists..."
                  className="h-10 w-full rounded-xl border border-outline-variant/60 bg-surface-white pl-9 pr-3 font-body text-body-sm text-on-surface placeholder:text-text-grey/60 focus:border-brand-navy focus:outline-hidden focus:ring-2 focus:ring-brand-navy/20"
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Main Content */}
      {rows.length === 0 ? (
        /* Empty State */
        <div className="px-6 py-12 sm:py-16 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[#EEF3FF] text-brand-navy">
            <Boxes size={32} className="stroke-[1.8]" />
          </div>
          <h3 className="mt-4 font-heading text-title-md font-bold text-on-surface">
            No pick lists waiting for physical picking
          </h3>
          <p className="mx-auto mt-2 max-w-lg font-body text-body-sm text-text-grey">
            Allocated pick lists will appear here ready for warehouse staff to pull boxes from storage locations.
          </p>

          {/* 3-Step Workflow Guide */}
          <div className="mx-auto mt-8 grid max-w-2xl grid-cols-1 gap-3 text-left sm:grid-cols-3">
            <div className="rounded-xl border border-outline-variant/40 bg-surface-light-grey/40 p-3.5 transition-all hover:bg-surface-light-grey/70">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-navy font-mono text-[11px] font-bold text-surface-white">
                1
              </span>
              <h4 className="mt-2 font-label text-label-sm font-bold text-on-surface">
                Allocate Stock
              </h4>
              <p className="mt-1 font-body text-body-xs text-text-grey">
                Select items in the Multi-Item Draft builder above or import a DRA/WRF.
              </p>
            </div>

            <div className="rounded-xl border border-outline-variant/40 bg-surface-light-grey/40 p-3.5 transition-all hover:bg-surface-light-grey/70">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-navy font-mono text-[11px] font-bold text-surface-white">
                2
              </span>
              <h4 className="mt-2 font-label text-label-sm font-bold text-on-surface">
                Physical Pick
              </h4>
              <p className="mt-1 font-body text-body-xs text-text-grey">
                Pull cartons from warehouse racks using the generated Pick List PDF.
              </p>
            </div>

            <div className="rounded-xl border border-outline-variant/40 bg-surface-light-grey/40 p-3.5 transition-all hover:bg-surface-light-grey/70">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-navy font-mono text-[11px] font-bold text-surface-white">
                3
              </span>
              <h4 className="mt-2 font-label text-label-sm font-bold text-on-surface">
                Dispatch Scan
              </h4>
              <p className="mt-1 font-body text-body-xs text-text-grey">
                Approve the list to open the FIFO pick checklist. Scan each outbound Pallet ID during dispatch verification.
              </p>
            </div>
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleScrollToDraft}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 font-label text-label font-bold text-surface-white shadow-xs hover:bg-primary/90 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy transition-all active:scale-[0.98]"
            >
              <Sparkles size={16} />
              <span>Create Pick List Draft</span>
            </button>
            <Link
              href="/outgoing"
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-outline-variant/60 bg-surface-white px-5 font-label text-label font-bold text-on-surface hover:bg-surface-light-grey focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy transition-all"
            >
              <span>Go to Outgoing</span>
              <ArrowRight size={15} />
            </Link>
          </div>
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <p className="font-body text-body-md text-text-grey">
            No pick lists match your filter &ldquo;{searchQuery}&rdquo;.
          </p>
          <button
            type="button"
            onClick={() => setSearchQuery("")}
            className="mt-3 font-label text-label-xs font-bold text-brand-navy underline"
          >
            Clear filter
          </button>
        </div>
      ) : (
        /* Data Table / Cards */
        <>
          <DataTable
            columns={activeColumns}
            data={filteredRows}
            showHeader={false}
            enableGlobalSearch={false}
            enablePagination={false}
            tableBreakpoint="md"
            stickyColumnIds={["pickListNumber"]}
            emptyMessage="No pick lists are waiting to be picked."
            renderMobileCard={({ row }) => {
              const item = row.original;
              const flowConfig = FLOW_LABELS[item.flowType] ?? { label: item.flowType.toUpperCase(), style: "bg-surface-light-grey text-text-grey border-outline-variant/40" };
              return <MobileDataCard title={item.pickListNumber} subtitle={<span className="flex items-center gap-1.5"><Building2 size={15} aria-hidden="true" />{item.endCustomerPartyName || item.endCustomerPartyId}</span>} badge={<span className={`rounded-full border px-2 py-1 font-label text-xs font-bold uppercase ${flowConfig.style}`}>{flowConfig.label}</span>} fields={[{ label: "Allocated At", value: item.createdAt ? formatDateTime(item.createdAt) : "Not recorded" }, { label: "Status", value: "Ready to Pick" }]} actions={<><Link href={`/pick-lists/${item.id}/print`} className="inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-outline-variant/60 px-4 font-label text-sm font-bold text-on-surface"><FileText size={15} /> PDF</Link><Link href={`/pick-lists/${item.id}/pick`} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-brand-navy px-4 font-label text-sm font-bold text-white">Review &amp; Approve <ArrowRight size={15} /></Link></>} />;
            }}
          />
          {/* Table Footer Guidance */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant/30 bg-surface-light-grey/30 px-5 py-3.5 sm:px-6">
            <p className="font-body text-body-xs text-text-grey">
              These allocated lists are reserved and waiting for physical warehouse picking. After picking, proceed to{" "}
              <Link href="/outgoing" className="font-label font-bold text-brand-navy hover:underline">
                Dispatch Queue
              </Link>{" "}
              to scan outbound Pallet IDs and finalize the delivery receipt.
            </p>
            <span className="font-mono text-mono-xs font-semibold text-text-grey">
              Showing {filteredRows.length} of {rows.length} lists
            </span>
          </div>
        </>
      )}
    </section>
  );
}

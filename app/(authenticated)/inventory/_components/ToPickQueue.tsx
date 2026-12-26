"use client";

import { useState, useMemo, type ReactNode } from "react";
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

const PICK_STATUS_LABELS: Record<string, string> = {
  allocated: "Pending Picking Approval",
  for_picking: "For Picking",
  pending_dispatch_approval: "Pending Dispatch Approval",
};

interface ToPickQueueProps {
  rows: PickListRow[];
  view?: "open" | "archived" | "deleted";
  createAction?: ReactNode;
}

export function ToPickQueue({ rows, view = "open", createAction }: ToPickQueueProps) {
  const isDeleted = view === "deleted";
  const isArchived = view === "archived";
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
    { accessorKey: "status", header: "Status", cell: ({ getValue }) => String(getValue() || "Not recorded").replaceAll("_", " ") },
    ...(isDeleted ? [{ accessorKey: "deletedAt", header: "Deleted At", cell: ({ getValue }: { getValue: () => unknown }) => { const value = getValue(); return value ? formatDateTime(value as Date | string) : "Not recorded"; } } as ColumnDef<PickListRow, unknown>] : []),
    { id: "actions", header: "Action", cell: ({ row }) => <Link href={isArchived ? `/pick-lists/${row.original.id}/dispatch` : `/pick-lists/${row.original.id}/print`} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-outline-variant/60 bg-surface-white px-3 font-label text-label-xs font-bold text-on-surface hover:bg-surface-light-grey">{isArchived ? "View more" : <><FileText size={14} aria-hidden="true" /> View PDF</>}</Link> },
  ];

  const activeColumns: ColumnDef<PickListRow, unknown>[] = [
    { accessorKey: "pickListNumber", header: "Pick List #", cell: ({ row }) => <Link href={`/pick-lists/${row.original.id}/pick`} className="inline-flex items-center gap-1.5 font-mono font-bold text-brand-navy hover:text-primary"><span>{row.original.pickListNumber}</span><ExternalLink size={14} aria-hidden="true" /></Link> },
    { accessorKey: "flowType", header: "Inventory Model", cell: ({ row }) => { const flowConfig = FLOW_LABELS[row.original.flowType] ?? { label: row.original.flowType.toUpperCase(), style: "bg-surface-light-grey text-text-grey border-outline-variant/40" }; return <span className={`inline-flex items-center rounded-full border px-2.5 py-1 font-label text-label-xs font-bold uppercase ${flowConfig.style}`}>{flowConfig.label}</span>; } },
    { id: "endCustomer", header: "End Customer", accessorFn: (row) => row.endCustomerPartyName || row.endCustomerPartyId || "Not assigned", cell: ({ row }) => <span className="inline-flex items-center gap-2 font-body text-body-md font-semibold text-on-surface"><Building2 size={15} aria-hidden="true" />{row.original.endCustomerPartyName || row.original.endCustomerPartyId}</span> },
    { accessorKey: "createdAt", header: "Allocated At", cell: ({ getValue }) => { const value = getValue(); return value ? <time dateTime={new Date(value as string | Date).toISOString()}>{formatDateTime(value as Date | string)}</time> : "Not recorded"; } },
    { id: "status", header: "Status", cell: ({ row }) => <span className="inline-flex items-center rounded-full border border-outline-variant/40 bg-surface-light-grey px-2.5 py-1 font-label text-label-xs font-bold text-on-surface">{PICK_STATUS_LABELS[row.original.status] ?? row.original.status.replaceAll("_", " ")}</span> },
    { id: "actions", header: "Actions", meta: { align: "right" }, cell: ({ row }) => { const picking = row.original.status === "for_picking" || row.original.status === "pending_dispatch_approval"; return <div className="flex flex-wrap items-center justify-end gap-2"><Link href={`/pick-lists/${row.original.id}/print`} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-outline-variant/60 bg-surface-white px-3 font-label text-label-xs font-bold text-on-surface hover:bg-surface-light-grey"><FileText size={14} aria-hidden="true" /> PDF</Link><Link href={picking ? `/pick-lists/${row.original.id}/pick/pallets` : `/pick-lists/${row.original.id}/pick`} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-brand-navy px-3.5 font-label text-label-xs font-bold text-surface-white hover:bg-brand-navy/90"><span>{row.original.status === "allocated" ? "Request Picking Approval" : row.original.status === "for_picking" ? "Continue Picking" : "Review Pending Approval"}</span><ArrowRight size={14} aria-hidden="true" /></Link></div>; } },
  ];

  if (isDeleted || isArchived) {
    return (
      <section
        aria-labelledby="archived-pick-lists-heading"
        className="overflow-hidden rounded-2xl border border-outline-variant/40 bg-surface-white shadow-elevation-2"
      >
        <div className="border-b border-outline-variant/30 px-5 py-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="archived-pick-lists-heading" className="font-heading text-title-lg font-bold text-on-surface">
                {isDeleted ? "Deleted Pick Lists" : "Archived Pick Lists"}
              </h2>
              <p className="mt-1 font-body text-body-sm text-text-grey">
                {isDeleted ? "Deleted pick lists remain available for audit and compliance records." : "Successfully dispatched Pick Lists remain available here for review."}
              </p>
            </div>
            <span className="rounded-full bg-surface-light-grey px-3 py-1 font-label text-label-xs font-bold text-text-grey">
              {rows.length} {isDeleted ? "deleted" : "archived"}
            </span>
          </div>
        </div>

        {rows.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="font-body text-body-md text-text-grey">{isDeleted ? "No deleted pick lists found." : "No archived pick lists found."}</p>
          </div>
        ) : (<>
          <DataTable
            columns={deletedColumns}
            data={rows}
            showHeader={false}
            enableGlobalSearch={false}
            initialPageSize={10}
            tableBreakpoint="md"
            stickyColumnIds={["pickListNumber"]}
            emptyMessage={isDeleted ? "No deleted pick lists found." : "No archived pick lists found."}
            renderMobileCard={({ row }) => {
              const item = row.original;
              return <MobileDataCard title={item.pickListNumber} subtitle={item.endCustomerPartyName || item.endCustomerPartyId} badge={<span className="rounded-full bg-surface-light-grey px-2 py-1 font-label text-xs font-bold uppercase text-text-secondary">{item.flowType}</span>} fields={[{ label: isDeleted ? "Deleted" : "Status", value: isDeleted ? (item.deletedAt ? formatDateTime(item.deletedAt) : "Not recorded") : item.status.replaceAll("_", " ") }]} actions={<Link href={isArchived ? `/pick-lists/${item.id}/dispatch` : `/pick-lists/${item.id}/print`} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-outline-variant/60 px-4 font-label text-sm font-bold text-on-surface">{isArchived ? "View more" : <><FileText size={15} /> View PDF</>}</Link>} />;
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
      <div className="border-b border-outline-variant/30 bg-linear-to-r from-surface-white via-surface-white to-[#F6F9FF] px-5 py-3 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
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
                Review the request, complete physical picking, and submit actual quantities for dispatch approval.
              </p>
            </div>
          </div>

          <div className="flex w-full flex-col items-stretch gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
            {!isDeleted && createAction && <div className="w-full sm:w-auto">{createAction}</div>}
            {rows.length > 0 && (
            <div className="w-full sm:min-w-[220px] sm:w-auto">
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
      </div>

      {/* Main Content */}
      {rows.length === 0 ? (
        <div role="status" className="flex items-center justify-center gap-3 px-5 py-4 text-center sm:px-6">
          {!isDeleted && <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EEF3FF] text-brand-navy">
            <Boxes size={19} className="stroke-[1.8]" aria-hidden="true" />
          </div>}
          <p className="font-heading text-body-md font-semibold text-on-surface">
            {isDeleted ? "No deleted pick lists found." : isArchived ? "No archived pick lists found." : "No pick lists yet."}
          </p>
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
            initialPageSize={10}
            tableBreakpoint="md"
            stickyColumnIds={["pickListNumber"]}
            emptyMessage="No pick lists are waiting to be picked."
            renderMobileCard={({ row }) => {
              const item = row.original;
              const flowConfig = FLOW_LABELS[item.flowType] ?? { label: item.flowType.toUpperCase(), style: "bg-surface-light-grey text-text-grey border-outline-variant/40" };
              const picking = item.status === "for_picking" || item.status === "pending_dispatch_approval";
              return <MobileDataCard title={item.pickListNumber} subtitle={<span className="flex items-center gap-1.5"><Building2 size={15} aria-hidden="true" />{item.endCustomerPartyName || item.endCustomerPartyId}</span>} badge={<span className={`rounded-full border px-2 py-1 font-label text-xs font-bold uppercase ${flowConfig.style}`}>{flowConfig.label}</span>} fields={[{ label: "Allocated At", value: item.createdAt ? formatDateTime(item.createdAt) : "Not recorded" }, { label: "Status", value: PICK_STATUS_LABELS[item.status] ?? item.status.replaceAll("_", " ") }]} actions={<><Link href={`/pick-lists/${item.id}/print`} className="inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-outline-variant/60 px-4 font-label text-sm font-bold text-on-surface"><FileText size={15} /> PDF</Link><Link href={picking ? `/pick-lists/${item.id}/pick/pallets` : `/pick-lists/${item.id}/pick`} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-brand-navy px-4 font-label text-sm font-bold text-white">{item.status === "allocated" ? "Request Picking Approval" : item.status === "for_picking" ? "Continue Picking" : "Review Pending Approval"} <ArrowRight size={15} /></Link></>} />;
            }}
          />
          {/* Table Footer Guidance */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline-variant/30 bg-surface-light-grey/30 px-5 py-2.5 sm:px-6">
            <p className="font-body text-body-xs text-text-grey">
              The queue keeps lists available through picking and Supervisor dispatch approval. Only approved dispatch work enters the Dispatch Queue.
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

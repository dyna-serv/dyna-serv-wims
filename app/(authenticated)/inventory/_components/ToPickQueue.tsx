"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";
import {
  Boxes,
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
}

export function ToPickQueue({ rows, view = "open" }: ToPickQueueProps) {
  const isDeleted = view === "deleted";
  const isArchived = view === "archived";
  const { formatDateTime } = useFormatSettings();
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [flowFilter, setFlowFilter] = useState("");

  const filteredRows = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return rows.filter((row) => {
      const plMatch = (row.pickListNumber ?? "").toLowerCase().includes(q);
      const partyMatch = (row.endCustomerPartyName ?? row.customerPartyName ?? "").toLowerCase().includes(q) ||
        (row.customerPartyId ?? "").toLowerCase().includes(q);
      const flowMatch = (row.flowType ?? "").toLowerCase().includes(q);
      const searchMatch = !q || plMatch || partyMatch || flowMatch;
      return searchMatch && (!statusFilter || row.status === statusFilter) && (!flowFilter || row.flowType === flowFilter);
    });
  }, [rows, searchQuery, statusFilter, flowFilter]);

  const toolbar = (
    <div className="flex flex-wrap items-center gap-2 border-b border-outline-variant/30 px-3 py-2 sm:px-4">
      <label className="relative min-w-[180px] flex-1">
        <span className="sr-only">Search pick lists</span>
        <Search size={14} aria-hidden="true" className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-grey/70" />
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search pick lists…"
          className="h-9 w-full rounded-md border border-outline-variant/50 bg-surface-white pl-8 pr-2.5 font-body text-body-sm text-on-surface placeholder:text-text-grey/60 focus:border-brand-navy focus:outline-hidden focus:ring-2 focus:ring-brand-navy/20"
        />
      </label>
      <label>
        <span className="sr-only">Filter by status</span>
        <select aria-label="Filter by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-9 max-w-full rounded-md border border-outline-variant/50 bg-surface-white px-2.5 font-body text-body-sm text-on-surface focus:border-brand-navy focus:outline-hidden focus:ring-2 focus:ring-brand-navy/20">
          <option value="">All statuses</option>
          {[...new Set(rows.map((row) => row.status))].sort().map((status) => <option key={status} value={status}>{PICK_STATUS_LABELS[status] ?? status.replaceAll("_", " ")}</option>)}
        </select>
      </label>
      <label>
        <span className="sr-only">Filter by inventory model</span>
        <select aria-label="Filter by inventory model" value={flowFilter} onChange={(e) => setFlowFilter(e.target.value)} className="h-9 max-w-full rounded-md border border-outline-variant/50 bg-surface-white px-2.5 font-body text-body-sm text-on-surface focus:border-brand-navy focus:outline-hidden focus:ring-2 focus:ring-brand-navy/20">
          <option value="">All models</option>
          {Object.entries(FLOW_LABELS).map(([value, flow]) => <option key={value} value={value}>{flow.label}</option>)}
        </select>
      </label>
      {(searchQuery || statusFilter || flowFilter) && (
        <button type="button" onClick={() => { setSearchQuery(""); setStatusFilter(""); setFlowFilter(""); }} className="inline-flex h-9 items-center rounded-md px-2 font-label text-label-xs font-semibold text-brand-navy hover:bg-surface-light-grey focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">
          Clear filters
        </button>
      )}
    </div>
  );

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
        aria-label={isDeleted ? "Deleted pick lists" : "Archived pick lists"}
        className="overflow-hidden rounded-lg border border-outline-variant/40 bg-surface-white"
      >
        {toolbar}

        {rows.length === 0 ? (
          <div className="px-4 py-8 text-center">
            <p className="font-body text-body-sm text-text-grey">{isDeleted ? "No deleted pick lists found." : "No archived pick lists found."}</p>
          </div>
        ) : (<>
          <DataTable
            columns={deletedColumns}
            data={filteredRows}
            showHeader={false}
            enableGlobalSearch={false}
            initialPageSize={10}
            tableBreakpoint="md"
            stickyColumnIds={["pickListNumber"]}
            emptyMessage="No pick lists match the current search and filters."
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
      aria-label="Open pick list queue"
      className="overflow-hidden rounded-lg border border-outline-variant/40 bg-surface-white"
    >
      {toolbar}

      {/* Main Content */}
      {rows.length === 0 ? (
        <div role="status" className="flex items-center justify-center gap-2 px-4 py-6 text-center">
          {!isDeleted && <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EEF3FF] text-brand-navy">
            <Boxes size={17} className="stroke-[1.8]" aria-hidden="true" />
          </div>}
          <p className="font-body text-body-sm font-semibold text-on-surface">
            {isDeleted ? "No deleted pick lists found." : isArchived ? "No archived pick lists found." : "No pick lists yet."}
          </p>
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="px-4 py-8 text-center">
          <p className="font-body text-body-sm text-text-grey">No pick lists match the current search and filters.</p>
          <button
            type="button"
            onClick={() => { setSearchQuery(""); setStatusFilter(""); setFlowFilter(""); }}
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
          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-outline-variant/30 bg-surface-light-grey/20 px-4 py-2">
            <span className="font-mono text-mono-xs font-semibold text-text-grey">
              Showing {filteredRows.length} of {rows.length} lists
            </span>
          </div>
        </>
      )}
    </section>
  );
}

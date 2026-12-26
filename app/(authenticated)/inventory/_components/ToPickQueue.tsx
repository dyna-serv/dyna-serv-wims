"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";
import {
  Boxes,
  FileText,
  Search,
  Building2,
  Pencil,
  Trash2,
} from "@/components/ui/icons";
import type { PickListRow } from "@/lib/db/queries/withdrawals";
import { DataTable } from "@/components/tables/DataTable";
import { MobileDataCard } from "@/components/ui/MobileDataCard";
import { deleteUnsubmittedPickListFromInventory } from "../actions";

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
  canManageDrafts?: boolean;
}

export function ToPickQueue({ rows, view = "open", canManageDrafts = false }: ToPickQueueProps) {
  const isDeleted = view === "deleted";
  const isArchived = view === "archived";
  const { preferences, formatTime, formatDateTime } = useFormatSettings();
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

  const dateCell = (value: Date | string | null | undefined) => value ? (
    <time dateTime={(value instanceof Date ? value : new Date(value)).toISOString()} className="flex flex-col whitespace-nowrap font-mono text-body-xs tabular-nums leading-4">
      <span>{new Intl.DateTimeFormat("en-US", { timeZone: preferences.timezone, month: "2-digit", day: "2-digit", year: "2-digit" }).format(value instanceof Date ? value : new Date(value))}</span>
      <span className="text-text-grey">{formatTime(value)}</span>
    </time>
  ) : <span className="text-text-grey">Not recorded</span>;

  const actionsCell = (row: PickListRow) => {
    const canChange = canManageDrafts && !isArchived && !isDeleted && row.status === "allocated" && !row.hasApproval && !row.deletedAt;
    return <div className="flex flex-wrap items-center justify-end gap-1" onClick={(event) => event.stopPropagation()}>
      <Link aria-label={`PDF for ${row.pickListNumber}`} href={`/pick-lists/${row.id}/print`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 rounded-md border border-outline-variant/50 px-2 font-label text-label-xs font-semibold text-on-surface hover:bg-surface-light-grey"><FileText size={12} aria-hidden="true" />PDF</Link>
      {canChange && <Link aria-label={`Edit ${row.pickListNumber}`} href={`/pick-lists/${row.id}/edit`} className="inline-flex min-h-11 items-center gap-1 rounded-md border border-outline-variant/50 px-2 font-label text-label-xs font-semibold text-on-surface hover:bg-surface-light-grey"><Pencil size={12} aria-hidden="true" />Edit</Link>}
      {canChange && <form action={deleteUnsubmittedPickListFromInventory} onSubmit={(event) => { if (!window.confirm(`Delete ${row.pickListNumber} and release its reserved stock?`)) event.preventDefault(); }}><input type="hidden" name="pickListId" value={row.id} /><button aria-label={`Delete ${row.pickListNumber}`} type="submit" className="inline-flex min-h-11 items-center gap-1 rounded-md border border-status-held/40 px-2 font-label text-label-xs font-semibold text-status-held hover:bg-status-held/5"><Trash2 size={12} aria-hidden="true" />Delete</button></form>}
    </div>;
  };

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
    { accessorKey: "createdAt", header: "Date / time", size: 125, cell: ({ getValue }) => dateCell(getValue() as Date | string) },
    { accessorKey: "pickListNumber", header: "Pick List #", size: 170, cell: ({ getValue }) => <span className="font-mono text-body-sm font-semibold text-brand-navy">{String(getValue() || "Not assigned")}</span> },
    { accessorKey: "flowType", header: "Inventory Model", size: 125, cell: ({ getValue }) => <span className="inline-flex rounded-full bg-surface-light-grey px-2 py-0.5 font-label text-label-xs font-bold text-text-grey uppercase">{String(getValue() || "Not recorded")}</span> },
    { id: "recipient", header: "End Customer", size: 155, accessorFn: (row) => row.endCustomerPartyName || row.endCustomerPartyId || "Not assigned" },
    { accessorKey: "status", header: "Status", size: 175, cell: ({ getValue }) => String(getValue() || "Not recorded").replaceAll("_", " ") },
    ...(isDeleted ? [{ accessorKey: "deletedAt", header: "Deleted At", cell: ({ getValue }: { getValue: () => unknown }) => { const value = getValue(); return value ? formatDateTime(value as Date | string) : "Not recorded"; } } as ColumnDef<PickListRow, unknown>] : []),
    { id: "actions", header: "Actions", size: 125, enableSorting: false, cell: ({ row }) => actionsCell(row.original) },
  ];

  const activeColumns: ColumnDef<PickListRow, unknown>[] = [
    { accessorKey: "createdAt", header: "Date / time", size: 125, cell: ({ getValue }) => dateCell(getValue() as Date | string) },
    { accessorKey: "pickListNumber", header: "Pick List #", size: 170, cell: ({ getValue }) => <span className="font-mono text-body-sm font-semibold text-brand-navy">{String(getValue() || "Not assigned")}</span> },
    { accessorKey: "flowType", header: "Inventory Model", size: 125, cell: ({ row }) => { const flowConfig = FLOW_LABELS[row.original.flowType] ?? { label: row.original.flowType.toUpperCase(), style: "bg-surface-light-grey text-text-grey border-outline-variant/40" }; return <span className={`inline-flex items-center rounded-full border px-2 py-0.5 font-label text-label-xs font-bold uppercase ${flowConfig.style}`}>{flowConfig.label}</span>; } },
    { id: "endCustomer", header: "End Customer", size: 155, accessorFn: (row) => row.endCustomerPartyName || row.endCustomerPartyId || "Not assigned", cell: ({ row }) => <span className="inline-flex items-center gap-1.5 font-body text-body-sm font-semibold text-on-surface"><Building2 size={13} aria-hidden="true" />{row.original.endCustomerPartyName || row.original.endCustomerPartyId}</span> },
    { id: "status", header: "Status", size: 180, cell: ({ row }) => <span className="inline-flex items-center rounded-full border border-outline-variant/40 bg-surface-light-grey px-2 py-0.5 font-label text-label-xs font-bold text-on-surface">{PICK_STATUS_LABELS[row.original.status] ?? row.original.status.replaceAll("_", " ")}</span> },
    { id: "actions", header: "Actions", size: 185, meta: { align: "right" }, cell: ({ row }) => actionsCell(row.original) },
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
            showRowSummary={false}
            enableGlobalSearch={false}
            initialPageSize={10}
            tableBreakpoint="md"
            stickyColumnIds={["createdAt"]}
            emptyMessage="No pick lists match the current search and filters."
            renderMobileCard={({ row }) => {
              const item = row.original;
              return <MobileDataCard title={item.pickListNumber} subtitle={item.endCustomerPartyName || item.endCustomerPartyId} badge={<span className="rounded-full bg-surface-light-grey px-2 py-1 font-label text-label-xs font-bold uppercase text-text-secondary">{item.flowType}</span>} fields={[{ label: "Date / time", value: item.createdAt ? formatDateTime(item.createdAt) : "Not recorded" }, { label: isDeleted ? "Deleted" : "Status", value: isDeleted ? (item.deletedAt ? formatDateTime(item.deletedAt) : "Not recorded") : item.status.replaceAll("_", " ") }]} actions={actionsCell(item)} />;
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
            showRowSummary={false}
            enableGlobalSearch={false}
            initialPageSize={10}
            tableBreakpoint="md"
            stickyColumnIds={["createdAt"]}
            emptyMessage="No pick lists are waiting to be picked."
            renderMobileCard={({ row }) => {
              const item = row.original;
              const flowConfig = FLOW_LABELS[item.flowType] ?? { label: item.flowType.toUpperCase(), style: "bg-surface-light-grey text-text-grey border-outline-variant/40" };
              return <MobileDataCard title={item.pickListNumber} subtitle={<span className="flex items-center gap-1.5"><Building2 size={13} aria-hidden="true" />{item.endCustomerPartyName || item.endCustomerPartyId}</span>} badge={<span className={`rounded-full border px-2 py-0.5 font-label text-label-xs font-bold uppercase ${flowConfig.style}`}>{flowConfig.label}</span>} fields={[{ label: "Date / time", value: item.createdAt ? formatDateTime(item.createdAt) : "Not recorded" }, { label: "Status", value: PICK_STATUS_LABELS[item.status] ?? item.status.replaceAll("_", " ") }]} actions={actionsCell(item)} />;
            }}
          />
        </>
      )}
    </section>
  );
}

"use client";

import { useMemo } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { ColumnDef, PaginationState, Row, SortingState } from "@tanstack/react-table";
import { DataTable } from "@/components/tables/DataTable";
import type { PickListRow } from "@/lib/db/queries/withdrawals";
import { useEnrollmentTableSearch } from "@/components/tables/useEnrollmentTableSearch";
import { FileText, Pencil, Trash2 } from "@/components/ui/icons";
import { deletePickList } from "../_actions";

const STATUS_CLASSES: Record<string, string> = {
  allocated: "bg-status-pending/15 text-status-pending",
  for_picking: "bg-brand-navy/15 text-brand-navy",
  pending_dispatch_approval: "bg-status-pending/15 text-status-pending",
  for_dispatch: "bg-status-available/15 text-status-available",
  picked: "bg-brand-navy/15 text-brand-navy",
  dispatched: "bg-status-available/15 text-status-available",
  rejected: "bg-status-held/10 text-status-held",
  needs_revision: "bg-status-pending/15 text-status-pending",
};

const FLOW_LABELS: Record<string, string> = {
  vmi: "VMI",
  trading: "Trading",
  supplies: "Supplies",
};

function statusLabel(status: string) {
  const labels: Record<string, string> = {
    allocated: "Pending Picking Approval",
    for_picking: "For Picking",
    pending_dispatch_approval: "Pending Dispatch Approval",
    for_dispatch: "For Dispatch",
    dispatched: "Dispatched",
    rejected: "Rejected",
    needs_revision: "Needs Revision",
  };
  if (labels[status]) return labels[status];
  return status.replace(/_/g, " ").toUpperCase();
}

function shortDate(date: Date | string) {
  return new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", month: "2-digit", day: "2-digit", year: "2-digit" }).format(new Date(date));
}

function shortTime(date: Date | string) {
  return new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" }).format(new Date(date));
}

function PickListActions({ item, canExecute }: { item: PickListRow; canExecute: boolean }) {
  const canChange = canExecute && item.status === "allocated" && !item.hasApproval && !item.deletedAt;
  const needsCorrection = canExecute && item.status === "needs_revision" && !item.deletedAt;
  return <div className="flex flex-wrap items-center gap-1" onClick={(event) => event.stopPropagation()}>
    <Link aria-label={`Download PDF for ${item.pickListNumber}`} href={`/pick-lists/${item.id}/print`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-8 items-center gap-1 rounded-md border border-outline-variant/50 px-2 font-label text-[11px] font-semibold text-brand-navy"><FileText size={12} aria-hidden="true" />PDF</Link>
    {canChange && <Link aria-label={`Edit ${item.pickListNumber}`} href={`/pick-lists/${item.id}/edit`} className="inline-flex min-h-8 items-center gap-1 rounded-md border border-outline-variant/50 px-2 font-label text-[11px] font-semibold text-brand-navy"><Pencil size={12} aria-hidden="true" />Edit</Link>}
    {canChange && <form action={deletePickList} onSubmit={(event) => { if (!window.confirm(`Delete ${item.pickListNumber} and release its reserved stock?`)) event.preventDefault(); }}><input type="hidden" name="pickListId" value={item.id} /><button aria-label={`Delete ${item.pickListNumber}`} type="submit" className="inline-flex min-h-8 items-center gap-1 rounded-md border border-status-held/40 px-2 font-label text-[11px] font-semibold text-status-held"><Trash2 size={12} aria-hidden="true" />Delete</button></form>}
    {needsCorrection && <Link aria-label={`Correct picking for ${item.pickListNumber}`} href={`/pick-lists/${item.id}/pick/pallets`} className="inline-flex min-h-8 items-center rounded-md bg-brand-navy px-2 font-label text-[11px] font-semibold text-white">Correct picking</Link>}
  </div>;
}

function PickListCard({
  row,
  canExecute,
}: {
  row: Row<PickListRow>;
  canExecute: boolean;
}) {
  const item = row.original;
  const recipient = item.endCustomerPartyName ?? item.endCustomerPartyId ?? "Not assigned";
  const router = useRouter();

  return (
    <article className="space-y-2 rounded-xl border border-outline-variant/30 bg-surface-white p-3 cursor-pointer focus-visible:outline-2 focus-visible:outline-brand-navy" role="button" tabIndex={0} aria-label={`View details for ${item.pickListNumber}`} onClick={(event) => { if (!(event.target as HTMLElement).closest("a, button, form")) router.push(`/pick-lists/${item.id}/details`); }} onKeyDown={(event) => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); router.push(`/pick-lists/${item.id}/details`); } }}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-label-xs leading-4 text-text-grey">{shortDate(item.createdAt)} · {shortTime(item.createdAt)}</p>
          <h3 className="break-words font-mono text-body-sm font-bold text-on-surface">{item.pickListNumber}</h3>
        </div>
        <span className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 font-label text-label-xs ${STATUS_CLASSES[item.status] ?? "bg-status-neutral/15 text-status-neutral"}`}>
          {statusLabel(item.status)}
        </span>
      </div>
      <p className="mt-1 truncate text-body-xs text-text-grey">{FLOW_LABELS[item.flowType] ?? item.flowType} · {recipient}</p>
      <PickListActions item={item} canExecute={canExecute} />
    </article>
  );
}

interface Props {
  rows: PickListRow[];
  total: number;
  isDeleted: boolean;
  isArchived?: boolean;
  canExecute?: boolean;
}

export function PickListsFilterableTable({ rows, total, isDeleted, isArchived = false, canExecute = false, search = "", pageIndex = 0, pageSize = 10, sorting = [{ id: "createdAt", desc: false }] }: Props & {
  search?: string; pageIndex?: number; pageSize?: number; sorting?: SortingState;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const tableSearch = useEnrollmentTableSearch(search);
  const updateQuery = (updates: Record<string, string | null>) => {
    const params = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(updates)) {
      if (value === null || value === "") params.delete(key);
      else params.set(key, value);
    }
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  };
  const columns = useMemo<ColumnDef<PickListRow, unknown>[]>(() => [
    { accessorKey: "createdAt", id: "date", header: "Date / time", size: 135,
      cell: (info) => <time className="flex flex-col font-mono text-body-xs tabular-nums leading-4" dateTime={new Date(info.getValue() as Date).toISOString()}><span>{shortDate(info.getValue() as Date)}</span><span className="text-text-grey">{shortTime(info.getValue() as Date)}</span></time> },
    {
      accessorKey: "pickListNumber",
      header: "Pick List #",
      size: 175,
      meta: { filterVariant: "text", filterLabel: "Pick List #" },
      cell: (info) => <span className="font-mono text-body-sm font-semibold text-on-surface">{String(info.getValue())}</span>,
    },
    {
      accessorKey: "status",
      header: "Status",
      size: 185,
      meta: {
        filterVariant: "multi-select",
        filterLabel: "Status",
        filterOptions: [
          { value: "allocated", label: "Pending Picking Approval" },
          { value: "for_picking", label: "For Picking" },
          { value: "pending_dispatch_approval", label: "Pending Dispatch Approval" },
          { value: "for_dispatch", label: "For Dispatch" },
          { value: "dispatched", label: "Dispatched" },
          { value: "rejected", label: "Rejected" },
          { value: "needs_revision", label: "Needs Revision" },
        ],
      },
      cell: (info) => {
        const status = String(info.getValue());
        return <span className={`inline-flex items-center rounded-full px-2 py-0.5 font-label text-label-xs ${STATUS_CLASSES[status] ?? "bg-status-neutral/15 text-status-neutral"}`}>{statusLabel(status)}</span>;
      },
    },
    {
      accessorKey: "flowType",
      header: "Inventory Model",
      size: 135,
      meta: {
        filterVariant: "multi-select",
        filterLabel: "Inventory Model",
        filterOptions: [
          { value: "vmi", label: "VMI" },
          { value: "trading", label: "Trading" },
          { value: "supplies", label: "Supplies" },
        ],
      },
      cell: (info) => <span>{FLOW_LABELS[String(info.getValue())] ?? String(info.getValue())}</span>,
    },
    {
      id: "recipient",
      accessorFn: (row) => row.endCustomerPartyName ?? row.endCustomerPartyId ?? "Not assigned",
      header: "Recipient",
      size: 160,
      meta: { filterVariant: "text", filterLabel: "Recipient" },
      cell: (info) => <span className="break-words">{String(info.getValue())}</span>,
    },
    { id: "actions", header: "Actions", size: 175, enableSorting: false, cell: ({ row }) => <PickListActions item={row.original} canExecute={canExecute} /> },
  ], [canExecute]);

  return (
    <DataTable
      columns={columns}
      data={rows}
      sourceTotalCount={total}
      searchValue={tableSearch.searchValue}
      onSearchValueChange={tableSearch.onSearchValueChange}
      pageSizeOptions={[10, 25, 50, 100]}
      serverPagination={{ pageIndex, pageSize, totalCount: total, onChange: (next: PaginationState) => updateQuery({ page: String(next.pageIndex + 1), pageSize: String(next.pageSize) }) }}
      serverSorting={{ value: sorting, onChange: (next: SortingState) => updateQuery({ sort: next[0]?.id ?? "createdAt", direction: next[0]?.desc ? "desc" : "asc", page: "1" }) }}
      showRowSummary={false}
      title={isDeleted ? "Deleted Pick Lists" : isArchived ? "Archived Pick Lists" : "Open Pick Lists"}
      subtitle="Review pick list status, recipient, inventory model, and created date."
      searchLabel="Search pick lists"
      searchPlaceholder="Search by pick list, recipient, model, or status…"
      initialSorting={[{ id: "date", desc: true }]}
      initialPageSize={10}
      tableBreakpoint="md"
      stickyColumnIds={["date"]}
      onRowClick={(row) => router.push(`/pick-lists/${row.original.id}/details`)}
      emptyMessage={isDeleted ? "No deleted pick lists are available." : isArchived ? "No completed, rejected, or inactive pick lists are archived yet." : "No pick lists are available."}
      renderMobileCard={({ row }) => (
        <PickListCard row={row} canExecute={canExecute} />
      )}
    />
  );
}

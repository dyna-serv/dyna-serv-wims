"use client";

import { useMemo } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { ColumnDef, ColumnFiltersState, PaginationState, Row, SortingState } from "@tanstack/react-table";
import { DataTable } from "@/components/tables/DataTable";
import type { PickListRow } from "@/lib/db/queries/withdrawals";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";
import { useEnrollmentTableSearch } from "@/components/tables/useEnrollmentTableSearch";

const STATUS_CLASSES: Record<string, string> = {
  allocated: "bg-status-pending/15 text-status-pending",
  for_picking: "bg-brand-navy/15 text-brand-navy",
  pending_dispatch_approval: "bg-status-pending/15 text-status-pending",
  for_dispatch: "bg-status-available/15 text-status-available",
  picked: "bg-brand-navy/15 text-brand-navy",
  dispatched: "bg-status-available/15 text-status-available",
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
  };
  if (labels[status]) return labels[status];
  return status.replace(/_/g, " ").toUpperCase();
}

function PickListCard({
  row,
  formatDate,
}: {
  row: Row<PickListRow>;
  formatDate: (date: Date | string) => string;
}) {
  const item = row.original;
  const recipient = item.endCustomerPartyName ?? item.endCustomerPartyId ?? "Not assigned";

  return (
    <Link href={`/pick-lists/${item.id}/details`} className="block rounded-xl border border-outline-variant/30 bg-surface-white p-4 shadow-elevation-1 hover:border-brand-navy focus-visible:outline-2 focus-visible:outline-brand-navy">
    <article className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="break-words font-mono text-mono-md font-bold text-on-surface">{item.pickListNumber}</h3>
          <p className="mt-1 font-body text-body-md text-text-grey">{FLOW_LABELS[item.flowType] ?? item.flowType}</p>
        </div>
        <span className={`inline-flex shrink-0 items-center rounded-full px-2 py-1 font-label text-label ${STATUS_CLASSES[item.status] ?? "bg-status-neutral/15 text-status-neutral"}`}>
          {statusLabel(item.status)}
        </span>
      </div>
      <dl className="grid grid-cols-1 gap-3 border-y border-outline-variant/30 py-3 sm:grid-cols-2">
        <div className="min-w-0">
          <dt className="font-label text-label uppercase tracking-wide text-text-grey">Recipient</dt>
          <dd className="mt-1 break-words font-body text-body-md text-on-surface">{recipient}</dd>
        </div>
        <div>
          <dt className="font-label text-label uppercase tracking-wide text-text-grey">Created</dt>
          <dd className="mt-1 font-body text-body-md text-on-surface">{formatDate(item.createdAt)}</dd>
        </div>
      </dl>
    </article>
    </Link>
  );
}

interface Props {
  rows: PickListRow[];
  total: number;
  isDeleted: boolean;
  isArchived?: boolean;
}

export function PickListsFilterableTable({ rows, total, isDeleted, isArchived = false, search = "", pageIndex = 0, pageSize = 10, sorting = [{ id: "createdAt", desc: false }], filters = [] }: Props & {
  search?: string; pageIndex?: number; pageSize?: number; sorting?: SortingState; filters?: ColumnFiltersState;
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
  const { formatDate, formatDateTime } = useFormatSettings();

  const columns = useMemo<ColumnDef<PickListRow, unknown>[]>(() => [
    {
      accessorKey: "pickListNumber",
      header: "Pick List",
      meta: { filterVariant: "text", filterLabel: "Pick List" },
      cell: (info) => <span className="font-mono font-bold text-on-surface">{String(info.getValue())}</span>,
    },
    {
      accessorKey: "status",
      header: "Status",
      meta: {
        filterVariant: "multi-select",
        filterLabel: "Status",
        filterOptions: [
          { value: "allocated", label: "Pending Picking Approval" },
          { value: "for_picking", label: "For Picking" },
          { value: "pending_dispatch_approval", label: "Pending Dispatch Approval" },
          { value: "for_dispatch", label: "For Dispatch" },
          { value: "dispatched", label: "Dispatched" },
        ],
      },
      cell: (info) => {
        const status = String(info.getValue());
        return <span className={`inline-flex items-center rounded-full px-2 py-1 font-label text-label ${STATUS_CLASSES[status] ?? "bg-status-neutral/15 text-status-neutral"}`}>{statusLabel(status)}</span>;
      },
    },
    {
      accessorKey: "flowType",
      header: "Inventory Model",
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
      meta: { filterVariant: "text", filterLabel: "Recipient" },
      cell: (info) => <span className="break-words">{String(info.getValue())}</span>,
    },
    {
      accessorKey: "createdAt",
      header: "Created",
      cell: (info) => <time dateTime={new Date(info.getValue() as string | Date).toISOString()}>{formatDateTime(info.getValue() as string | Date)}</time>,
    },
  ], [formatDateTime]);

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
      serverFiltering={{
        value: filters,
        onChange: (next: ColumnFiltersState) => updateQuery({ filters: next.length ? JSON.stringify(next) : null, page: "1" }),
        onClearAll: () => updateQuery({ filters: null, search: null, page: "1" }),
      }}
      showRowSummary={false}
      title={isDeleted ? "Deleted Pick Lists" : isArchived ? "Archived Pick Lists" : "Open Pick Lists"}
      subtitle="Review pick list status, recipient, inventory model, and created date."
      searchLabel="Search pick lists"
      searchPlaceholder="Search by pick list, recipient, model, or status…"
      initialSorting={[{ id: "createdAt", desc: true }]}
      initialPageSize={10}
      tableBreakpoint="md"
      stickyColumnIds={["pickListNumber"]}
      onRowClick={(row) => router.push(`/pick-lists/${row.original.id}/details`)}
      emptyMessage={isDeleted ? "No deleted pick lists are available." : isArchived ? "No completed or inactive pick lists are archived yet." : "No pick lists are available."}
      renderMobileCard={({ row }) => (
        <PickListCard row={row} formatDate={formatDate} />
      )}
    />
  );
}

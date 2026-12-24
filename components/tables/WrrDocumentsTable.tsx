"use client";

import React, { useMemo } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { ColumnDef, ColumnFiltersState, PaginationState, SortingState } from "@tanstack/react-table";
import { FileText } from "@/components/ui/icons";
import { DataTable } from "./DataTable";
import type { WrrDocumentRow } from "@/lib/db/queries/receiving";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";
import { useEnrollmentTableSearch } from "./useEnrollmentTableSearch";

const FLOW_LABELS: Record<string, string> = {
  vmi: "VMI",
  trading: "Trading",
  supplies: "Supplies",
};

const STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  staged_pending_arrival: "Staged / Pending Arrival",
  receiving_in_progress: "Receiving in Progress",
  confirmed: "Confirmed",
  cancelled: "cancelled",
};

export function WrrDocumentsTable({
  data,
  total,
  pageIndex = 0,
  pageSize = 20,
  search = "",
  sorting = [{ id: "createdAt", desc: true }],
  filters = [],
}: {
  data: WrrDocumentRow[];
  canCreate?: boolean;
  total: number;
  pageIndex?: number;
  pageSize?: number;
  search?: string;
  sorting?: SortingState;
  filters?: ColumnFiltersState;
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
  const { formatDate } = useFormatSettings();
  const columns = useMemo<ColumnDef<WrrDocumentRow, unknown>[]>(() => [
    // 1. WRR NUMBER
    {
      accessorKey: "wrrNumber",
      header: "WRR Number",
      meta: {
        filterVariant: "text",
        filterLabel: "WRR #",
      },
      cell: (info) => {
        const row = info.row.original;
        return (
          <Link
            href={`/receiving/${row.id}`}
            className="font-mono font-bold text-slate-900 flex items-center gap-2 hover:text-brand-navy hover:underline group"
          >
            <FileText size={15} className="text-slate-400 group-hover:text-brand-navy transition-colors shrink-0" />
            <span>{String(info.getValue())}</span>
          </Link>
        );
      },
    },

    // 2. INVENTORY MODEL
    {
      accessorKey: "flowType",
      header: "Inventory Model",
      meta: {
        filterVariant: "multi-select",
        filterLabel: "Inventory Model",
        filterOptions: [
          { label: "VMI", value: "vmi" },
          { label: "Trading", value: "trading" },
          { label: "Supplies", value: "supplies" },
        ],
      },
      cell: (info) => {
        const flow = String(info.getValue()).toLowerCase();
        return (
          <span className="inline-block rounded-full bg-[#EBF3FE] text-[#1A73E8] border border-[#CBE2FD] px-3 py-0.5 text-xs font-bold uppercase tracking-wider">
            {FLOW_LABELS[flow] ?? flow.toUpperCase()}
          </span>
        );
      },
    },

    // 3. STATUS
    {
      accessorKey: "status",
      header: "Status",
      meta: {
        filterVariant: "status-pill",
        filterLabel: "Status",
        filterOptions: [
          { label: "Staged / Pending Arrival", value: "staged_pending_arrival" },
          { label: "Receiving in Progress", value: "receiving_in_progress" },
          { label: "Confirmed", value: "confirmed" },
          { label: "Cancelled", value: "cancelled" },
        ],
      },
      cell: (info) => {
        const st = String(info.getValue());
        const isConfirmed = st === "confirmed";
        const isInProgress = st === "receiving_in_progress";
        const isStaged = st === "staged_pending_arrival";

        const badgeClass = isConfirmed
          ? "bg-[#E8F8F0] text-[#1E8E5A] border-[#C6EFDC]"
          : isInProgress
          ? "bg-[#EBF3FE] text-[#1A73E8] border-[#CBE2FD]"
          : isStaged
          ? "bg-[#FEF6E7] text-[#B76E00] border-[#FDE6B8]"
          : "bg-[#F1F3F4] text-[#5F6368] border-[#DADCE0]";

        const dotClass = isConfirmed
          ? "bg-[#1E8E5A]"
          : isInProgress
          ? "bg-[#1A73E8]"
          : isStaged
          ? "bg-[#B76E00]"
          : "bg-[#5F6368]";

        return (
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-0.5 text-xs font-semibold border ${badgeClass}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
            {STATUS_LABELS[st] ?? st}
          </span>
        );
      },
    },

    // 4. ORGANIZATION
    {
      accessorKey: "vendorPartyName",
      header: "Organization",
      meta: {
        filterVariant: "text",
        filterLabel: "Organization",
      },
      cell: (info) => (
        <span className="text-slate-800 font-medium text-sm">{String(info.getValue() || "—")}</span>
      ),
    },

    // 6. CREATED DATE
    {
      accessorKey: "createdAt",
      header: "Created Date",
      meta: {
        filterVariant: "date-range",
        filterLabel: "Created Date",
      },
      cell: (info) => {
        const val = info.getValue();
        if (!val) return <span className="text-slate-400">—</span>;
        const d = new Date(val as string | Date);
        return (
          <span className="font-mono text-slate-700 text-sm font-medium">
            {formatDate(d)}
          </span>
        );
      },
    },
  ], [formatDate]);

  return (
    <DataTable
      columns={columns}
      data={data}
      stickyColumnIds={["wrrNumber"]}
      title="Search WRRs"
      searchLabel="Search WRRs by number, organization, model, or status"
      searchPlaceholder="Search WRR or organization…"
      searchValue={tableSearch.searchValue}
      onSearchValueChange={tableSearch.onSearchValueChange}
      showHeader
      headerToolbarPlacement="below-title"
      initialSorting={[{ id: "createdAt", desc: true }]}
      pageSizeOptions={[10, 25, 50, 100]}
      serverPagination={{ pageIndex, pageSize, totalCount: total, onChange: (next: PaginationState) => updateQuery({ page: String(next.pageIndex + 1), pageSize: String(next.pageSize) }) }}
      serverSorting={{ value: sorting, onChange: (next: SortingState) => updateQuery({ sort: next[0]?.id ?? "createdAt", direction: next[0]?.desc ? "desc" : "asc", page: "1" }) }}
      serverFiltering={{
        value: filters,
        onChange: (next: ColumnFiltersState) => updateQuery({ filters: next.length ? JSON.stringify(next) : null, page: "1" }),
        onClearAll: () => updateQuery({ filters: null, search: null, page: "1" }),
      }}
      showRowSummary={false}
      emptyMessage="No WRR documents found."
    />
  );
}

"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { FileSpreadsheet } from "@/components/ui/icons";
import { DataTable } from "@/components/tables/DataTable";
import { FilterDateInput } from "@/components/ui/FilterDateInput";
import { FilterPopover } from "@/components/ui/FilterPopover";
import type { IncomingLedgerFilters, IncomingLedgerRow } from "@/lib/db/queries/receiving";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";

type FilterState = Pick<IncomingLedgerFilters, "q" | "from" | "to" | "flow">;

export function WrrLedgerFilterableTable({
  rows,
  total,
  filters,
}: {
  rows: IncomingLedgerRow[];
  total: number;
  filters: FilterState;
}) {
  const router = useRouter();
  const [filterState, setFilterState] = useState<FilterState>(filters);
  const filterStateRef = useRef(filterState);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    filterStateRef.current = filters;
    setFilterState(filters);
  }, [filters.q, filters.from, filters.to, filters.flow]);

  useEffect(() => () => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
  }, []);

  const updateQuery = useCallback((next: FilterState) => {
    const params = new URLSearchParams({ tab: "ledger" });
    if (next.q?.trim()) params.set("q", next.q.trim());
    if (next.from) params.set("from", next.from);
    if (next.to) params.set("to", next.to);
    if (next.flow) params.set("flow", next.flow);
    router.replace(`/receiving?${params.toString()}`, { scroll: false });
  }, [router]);

  const updateFilter = useCallback((change: Partial<FilterState>, debounceSearch = false) => {
    const next = { ...filterStateRef.current, ...change };
    filterStateRef.current = next;
    setFilterState(next);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    if (debounceSearch) {
      searchTimer.current = setTimeout(() => updateQuery(next), 300);
    } else {
      updateQuery(next);
    }
  }, [updateQuery]);

  const { formatDateMedium, formatTime } = useFormatSettings();
  const columns = useMemo<ColumnDef<IncomingLedgerRow, unknown>[]>(() => [
    { accessorKey: "itemCode", header: "Item", cell: ({ row }) => <div className="min-w-36"><div className="font-semibold text-on-surface">{row.original.itemCode} · {row.original.itemName}</div><div className="font-mono text-xs text-text-grey">Lot {row.original.lotNumber}</div></div> },
    { accessorKey: "createdAt", header: "Date / time", enableColumnFilter: false, cell: ({ getValue }) => { const date = new Date(getValue() as Date); return <div className="whitespace-nowrap"><div className="font-medium">{formatDateMedium(date)}</div><div className="text-xs text-text-grey">{formatTime(date)}</div></div>; } },
    { accessorKey: "movementType", header: "Movement", cell: ({ getValue }) => String(getValue()) === "putaway" ? "Putaway" : "Receiving" },
    { accessorKey: "qty", header: "Quantity", cell: ({ row }) => <span className="font-mono">{row.original.qty} {row.original.uom ?? ""}</span> },
    { accessorKey: "locationLabel", header: "To location", cell: ({ getValue }) => String(getValue() ?? "—") },
    { accessorKey: "wrrNumber", header: "WRR", cell: ({ row }) => row.original.wrrNumber && row.original.wrrId ? <Link className="inline-flex items-center font-mono font-semibold text-brand-navy hover:underline" href={`/receiving/${row.original.wrrId}`}>{row.original.wrrNumber}</Link> : row.original.wrrNumber ?? "—" },
    { accessorKey: "organizationName", header: "Organization", cell: ({ row }) => <span>{row.original.organizationName ?? "—"}{row.original.organizationCode ? ` (${row.original.organizationCode})` : ""}</span> },
    { accessorKey: "conformance", header: "Conformance", cell: ({ getValue }) => String(getValue() ?? "—").replaceAll("_", " ") },
    { accessorKey: "performedByName", header: "Performed by", cell: ({ getValue }) => String(getValue() ?? "—") },
    { accessorKey: "ciplReference", header: "CIPL reference", cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue() ?? "—")}</span> },
    { accessorKey: "transactionNumber", header: "Transaction #", cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
  ], [formatDateMedium, formatTime]);

  const additionalFilterFields = (
    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
      <FilterDateInput label="From" name="from" value={filterState.from ?? ""} onChange={(event) => updateFilter({ from: event.target.value })} />
      <FilterDateInput label="To" name="to" value={filterState.to ?? ""} onChange={(event) => updateFilter({ to: event.target.value })} />
      <label className="grid min-w-0 gap-1 font-label text-xs font-bold uppercase tracking-[0.08em] text-text-secondary sm:col-span-2">
        Inventory model
        <select
          name="flow"
          aria-label="Inventory model"
          value={filterState.flow ?? ""}
          onChange={(event) => updateFilter({ flow: (event.target.value || undefined) as FilterState["flow"] })}
          className="h-11 min-w-0 rounded-lg border border-border bg-surface px-3 font-body text-base font-normal normal-case tracking-normal text-text-primary focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20"
        >
          <option value="">All models</option>
          <option value="vmi">VMI</option>
          <option value="trading">Trading</option>
          <option value="supplies">Supplies</option>
        </select>
      </label>
    </div>
  );
  const clearAdditionalFilters = () => updateFilter({ from: undefined, to: undefined, flow: undefined });
  const additionalFilterCount = [filterState.from, filterState.to, filterState.flow].filter(Boolean).length;

  return (
    <DataTable
      columns={columns}
      data={rows}
      stickyColumnIds={["itemCode"]}
      title="Incoming Transaction Ledger"
      subtitle={`Read-only committed receiving and putaway movements. Showing ${rows.length} of ${total} matching transactions.`}
      icon={<FileSpreadsheet size={18} />}
      searchLabel="Search item, WRR, CIPL, lot, or organization"
      searchPlaceholder="Search item, WRR, CIPL, lot, or organization"
      searchMaxLength={100}
      searchValue={filterState.q ?? ""}
      onSearchValueChange={(q) => updateFilter({ q }, true)}
      sourceTotalCount={total}
      headerContent={
        <div className="hidden lg:block">
          <FilterPopover activeCount={additionalFilterCount} onClear={clearAdditionalFilters}>
            {additionalFilterFields}
          </FilterPopover>
        </div>
      }
      compactFilterContent={additionalFilterFields}
      compactFilterActiveCount={additionalFilterCount}
      onClearCompactFilters={clearAdditionalFilters}
      initialSorting={[{ id: "createdAt", desc: true }]}
      enableGlobalSearch
      emptyMessage="No incoming transactions found for these filters."
    />
  );
}

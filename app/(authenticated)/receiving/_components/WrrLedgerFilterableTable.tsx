"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ColumnDef, PaginationState, SortingState } from "@tanstack/react-table";
import { FileSpreadsheet } from "@/components/ui/icons";
import { DataTable } from "@/components/tables/DataTable";
import { FilterDateInput } from "@/components/ui/FilterDateInput";
import { FilterPopover } from "@/components/ui/FilterPopover";
import type { IncomingLedgerFilters, IncomingLedgerRow } from "@/lib/db/queries/receiving";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";
import { updateReceivedLotIpNumber } from "@/lib/actions/receiving-ip-number";

function LotIpEditor({ row }: { row: IncomingLedgerRow }) {
  const [open, setOpen] = useState(false);
  const [currentValue, setCurrentValue] = useState(row.ipNumber ?? "");
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  useEffect(() => setCurrentValue(row.ipNumber ?? ""), [row.ipNumber]);
  return <>
    <div className="flex items-center gap-2"><span className="font-mono">{currentValue || "Not assigned"}</span><button type="button" onClick={() => { setMessage(""); setOpen(true); }} className="inline-flex min-h-10 items-center rounded-lg border border-outline-variant px-3 font-label text-label-xs font-bold text-brand-navy">{currentValue ? "Edit" : "Add IP"}</button></div>
    {open && <div className="fixed inset-0 z-[100] grid place-items-center bg-black/45 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !pending) setOpen(false); }}><form role="dialog" aria-modal="true" aria-labelledby={`ip-title-${row.lotId}`} onSubmit={(event) => { event.preventDefault(); const value = String(new FormData(event.currentTarget).get("ipNumber") ?? ""); startTransition(async () => { const result = await updateReceivedLotIpNumber({ lotId: row.lotId, expectedCurrent: currentValue || null, value }); if (!result.ok) setMessage(result.error); else { setCurrentValue(result.value ?? ""); setOpen(false); } }); }} className="w-full max-w-lg space-y-4 rounded-2xl border border-outline-variant bg-surface-white p-5 shadow-elevation-3 sm:p-6">
      <header><h2 id={`ip-title-${row.lotId}`} className="font-heading text-title-md font-bold text-on-surface">Update IP Number</h2><p className="mt-1 font-body text-body-sm text-text-grey">Add the permit when it becomes available. This changes the lot reference only.</p></header>
      <dl className="grid grid-cols-2 gap-2 rounded-xl bg-background p-3 font-body text-body-sm"><div><dt className="text-text-grey">Item</dt><dd className="font-semibold text-on-surface">{row.itemCode} · {row.itemName}</dd></div><div><dt className="text-text-grey">Lot</dt><dd className="font-mono font-semibold text-on-surface">{row.lotNumber}</dd></div><div className="col-span-2"><dt className="text-text-grey">WRR</dt><dd className="font-mono font-semibold text-on-surface">{row.wrrNumber ?? "—"}</dd></div></dl>
      <label htmlFor={`ip-input-${row.lotId}`} className="block font-label text-label font-semibold text-text-grey">IP Number<input id={`ip-input-${row.lotId}`} name="ipNumber" maxLength={100} defaultValue={currentValue} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-surface-white px-3 font-body text-body-md text-on-surface focus:border-primary focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary" /></label>
      {message && <p role="alert" className="rounded-lg border border-status-held/40 bg-status-held/10 p-3 font-body text-body-sm text-status-held">{message}</p>}
      <div className="flex justify-end gap-2"><button type="button" disabled={pending} onClick={() => setOpen(false)} className="min-h-11 rounded-lg border border-outline-variant px-4 font-label text-label font-semibold">Cancel</button><button type="submit" disabled={pending} className="min-h-11 rounded-lg bg-primary px-4 font-label text-label font-bold text-white disabled:opacity-50">{pending ? "Saving…" : "Save IP Number"}</button></div>
    </form></div>}
  </>;
}

type FilterState = Pick<IncomingLedgerFilters, "q" | "from" | "to" | "flow">;

export function WrrLedgerFilterableTable({
  rows,
  total,
  filters,
  pageIndex = 0,
  pageSize = 100,
  sorting = [{ id: "createdAt", desc: true }],
}: {
  rows: IncomingLedgerRow[];
  total: number;
  filters: FilterState;
  pageIndex?: number;
  pageSize?: number;
  sorting?: SortingState;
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
    const params = new URLSearchParams(window.location.search);
    params.set("tab", "ledger");
    params.delete("page");
    params.delete("q");
    params.delete("from");
    params.delete("to");
    params.delete("flow");
    if (next.q?.trim()) params.set("q", next.q.trim());
    if (next.from) params.set("from", next.from);
    if (next.to) params.set("to", next.to);
    if (next.flow) params.set("flow", next.flow);
    router.replace(`/receiving?${params.toString()}`, { scroll: false });
  }, [router]);
  const updateTableQuery = useCallback((updates: Record<string, string>) => {
    const params = new URLSearchParams(window.location.search);
    params.set("tab", "ledger");
    const current = filterStateRef.current;
    if (current.q?.trim()) params.set("q", current.q.trim());
    if (current.from) params.set("from", current.from);
    if (current.to) params.set("to", current.to);
    if (current.flow) params.set("flow", current.flow);
    for (const [key, value] of Object.entries(updates)) params.set(key, value);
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
    { accessorKey: "ipNumber", header: "IP Number", cell: ({ row }) => <LotIpEditor row={row.original} /> },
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
      subtitle="Read-only committed receiving and putaway movements."
      icon={<FileSpreadsheet size={18} />}
      searchLabel="Search item, WRR, CIPL, lot, or organization"
      searchPlaceholder="Search item, lot, refs, or organization…"
      searchMaxLength={100}
      searchValue={filterState.q ?? ""}
      onSearchValueChange={(q) => updateFilter({ q }, true)}
      sourceTotalCount={total}
      pageSizeOptions={[10, 25, 50, 100]}
      serverPagination={{ pageIndex, pageSize, totalCount: total, onChange: (next: PaginationState) => updateTableQuery({ page: String(next.pageIndex + 1), pageSize: String(next.pageSize) }) }}
      serverSorting={{ value: sorting, onChange: (next: SortingState) => updateTableQuery({ sort: next[0]?.id ?? "createdAt", direction: next[0]?.desc ? "desc" : "asc", page: "1" }) }}
      showRowSummary={false}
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

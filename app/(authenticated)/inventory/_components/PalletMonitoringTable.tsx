"use client";

import { useRef, type FormEvent } from "react";
import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { ChevronDown, ChevronRight, Package } from "@/components/ui/icons";
import { DataTable } from "@/components/tables/DataTable";
import { TablePagination } from "@/components/ui/TablePagination";
import { PalletStatusFilter } from "./PalletStatusFilter";
import type { PalletMonitorFilter, PalletMonitorRow, PalletMonitorSort } from "@/lib/db/queries/pallet-monitoring";

function statusFor(row: PalletMonitorRow) {
  if (row.onHandCartons <= 0) return row.dispatchedCartons > 0 ? "Dispatched" : "No stock";
  if (row.dispatchedCartons > 0) return "Partially dispatched";
  if (row.availableCartons <= 0 && row.reservedCartons > 0) return "Reserved";
  if (row.availableCartons <= 0) return "Unavailable";
  return "Available";
}

function statusTone(status: string) {
  if (status === "Available") return "bg-status-available/10 text-status-available";
  if (status === "Dispatched" || status === "No stock") return "bg-surface-light-grey text-text-grey";
  return "bg-status-pending/10 text-status-pending";
}

export function PalletMonitoringTable({
  rows,
  total,
  page,
  pageSize,
  query,
  filter = "all",
  sort = "pallet-asc",
}: {
  rows: PalletMonitorRow[];
  total: number;
  page: number;
  pageSize: number;
  query: string;
  filter?: PalletMonitorFilter;
  sort?: PalletMonitorSort;
}) {
  const pageSizeNavigation = useRef(false);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  function hrefFor(changes: { page?: number; pageSize?: number; sort?: PalletMonitorSort }) {
    const params = new URLSearchParams({ tab: "pallet-monitoring" });
    if (query) params.set("q", query);
    if (filter !== "all") params.set("filter", filter);
    const nextSort = changes.sort ?? sort;
    if (nextSort !== "pallet-asc") params.set("sort", nextSort);
    const nextPageSize = changes.pageSize ?? pageSize;
    if (nextPageSize !== 10) params.set("size", String(nextPageSize));
    if (changes.page && changes.page > 1) params.set("page", String(changes.page));
    return `/inventory?${params.toString()}`;
  }

  const columns = [
    {
      accessorKey: "palletId",
      header: "Pallet ID",
      enableSorting: false,
      enableColumnFilter: false,
      cell: ({ getValue }: { getValue: () => unknown }) => {
        const palletId = String(getValue());
        return <span className="whitespace-normal break-all font-mono text-label-sm font-semibold text-brand-navy">{palletId}</span>;
      },
    },
    {
      accessorKey: "onHandCartons",
      header: "Cartons on hand",
      enableSorting: false,
      enableColumnFilter: false,
      cell: ({ row }: { row: { original: PalletMonitorRow } }) => (
        <div className="font-mono tabular-nums text-on-surface">
          <span className="block">{row.original.onHandCartons.toLocaleString()} cartons</span>
          <span className="mt-0.5 block whitespace-nowrap font-body text-body-xs font-normal text-text-secondary">{row.original.availableCartons.toLocaleString()} available · {row.original.reservedCartons.toLocaleString()} reserved</span>
        </div>
      ),
    },
    {
      accessorFn: (row: PalletMonitorRow) => row.currentLocations.filter((location) => location.cartons > 0).map((location) => location.label ?? "Unlabeled").join(" · "),
      id: "locations",
      header: "Locations",
      enableSorting: false,
      enableColumnFilter: false,
      cell: ({ getValue }: { getValue: () => unknown }) => {
        const labels = String(getValue() ?? "").split(" · ").filter(Boolean);
        return <span className="block max-w-64 truncate font-body text-body-xs font-semibold text-brand-navy" title={labels.join(" · ")}>{labels.length ? `${labels[0]}${labels.length > 1 ? ` +${labels.length - 1}` : ""}` : "No current location"}</span>;
      },
    },
    {
      accessorKey: "receivedAt",
      header: "Date added",
      enableSorting: false,
      enableColumnFilter: false,
      cell: ({ getValue }: { getValue: () => unknown }) => {
        const date = getValue() as Date;
        return <time className="whitespace-nowrap font-body text-body-xs text-on-surface" dateTime={date.toISOString()}>{date.toLocaleDateString()}</time>;
      },
    },
    {
      accessorFn: statusFor,
      id: "status",
      header: "Status",
      enableSorting: false,
      enableColumnFilter: false,
      meta: { align: "right" as const },
      cell: ({ getValue }: { getValue: () => unknown }) => {
        const status = String(getValue());
        return <span className={`inline-flex max-w-full truncate rounded-full px-2 py-0.5 font-label text-label-xs font-semibold ${statusTone(status)}`}>{status}</span>;
      },
    },
    {
      id: "actions",
      header: "Details",
      enableSorting: false,
      enableColumnFilter: false,
      meta: { mobileActionDisclosure: false },
      cell: ({ row }: { row: { original: PalletMonitorRow; getIsExpanded: () => boolean; toggleExpanded: () => void } }) => (
        <button
          type="button"
          onClick={() => row.toggleExpanded()}
          aria-expanded={row.getIsExpanded()}
          aria-label={`${row.getIsExpanded() ? "Hide" : "View"} contents for pallet ${row.original.palletId}`}
          className="inline-flex min-h-10 items-center gap-1 rounded-lg px-2 font-label text-label-sm font-semibold text-brand-navy hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy"
        >
          {row.getIsExpanded() ? "Hide contents" : "View contents"}
          {row.getIsExpanded() ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
        </button>
      ),
    },
  ] satisfies ColumnDef<PalletMonitorRow, unknown>[];

  function handleSortSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    window.location.assign(hrefFor({ page: 1, sort: formData.get("sort") as PalletMonitorSort }));
  }

  const clearSearchParams = new URLSearchParams({ tab: "pallet-monitoring" });
  if (filter !== "all") clearSearchParams.set("filter", filter);
  if (sort !== "pallet-asc") clearSearchParams.set("sort", sort);
  if (pageSize !== 10) clearSearchParams.set("size", String(pageSize));

  const actions = (
    <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
      <form action="/inventory" method="get" className="flex min-w-0 flex-1 items-center gap-2">
        <input type="hidden" name="tab" value="pallet-monitoring" />
        {filter !== "all" && <input type="hidden" name="filter" value={filter} />}
        {sort !== "pallet-asc" && <input type="hidden" name="sort" value={sort} />}
        {pageSize !== 10 && <input type="hidden" name="size" value={pageSize} />}
        <label className="sr-only" htmlFor="pallet-monitor-search">Search pallets</label>
        <input id="pallet-monitor-search" type="search" name="q" defaultValue={query} placeholder="Pallet ID, item, lot, or location" className="h-11 min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 font-body text-body-sm text-on-surface placeholder:text-text-secondary focus:border-primary focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/30" />
        <button type="submit" className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg bg-brand-navy px-4 font-label text-label-sm font-semibold text-surface-white hover:bg-brand-navy/90 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2">Search</button>
      </form>
      <PalletStatusFilter query={query} filter={filter} sort={sort} pageSize={pageSize} />
      <form onSubmit={handleSortSubmit} className="flex min-w-0 items-center gap-2">
        <label className="sr-only" htmlFor="pallet-monitor-sort">Sort pallets</label>
        <select id="pallet-monitor-sort" name="sort" defaultValue={sort} className="min-h-11 min-w-0 rounded-lg border border-border bg-surface px-3 font-body text-body-sm text-on-surface focus:border-primary focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/30">
          <option value="pallet-asc">Pallet ID (A–Z)</option>
          <option value="pallet-desc">Pallet ID (Z–A)</option>
          <option value="cartons-desc">Most cartons</option>
          <option value="cartons-asc">Fewest cartons</option>
          <option value="received-desc">Newest first</option>
          <option value="received-asc">Oldest first</option>
        </select>
        <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border bg-surface px-3 font-label text-label-sm font-semibold text-on-surface hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy">Sort</button>
      </form>
      {query && <Link href={`/inventory?${clearSearchParams.toString()}`} className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border bg-surface px-3 font-label text-label-sm font-semibold text-on-surface hover:bg-background focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">Clear search</Link>}
    </div>
  );

  const emptyMessage = query || filter !== "all"
    ? "No pallets match the current search or filters. Clear the search or reset the status filter to see more pallets."
    : "No pallets are available to monitor yet.";

  return (
    <div className="space-y-3">
      <DataTable
        columns={columns}
        data={rows}
        title="Pallet Monitoring"
        subtitle="Search original pallet IDs, items, lots, or locations. Expand a row to review contents and allocations."
        icon={<Package size={18} aria-hidden="true" />}
        enableGlobalSearch={false}
        enablePagination={false}
        showRowSummary={false}
        headerToolbarPlacement="below-title"
        actions={actions}
        tableBreakpoint="md"
        emptyMessage={emptyMessage}
        renderRowSubComponent={({ row }) => {
          const pallet = row.original;
          const status = statusFor(pallet);
          return (
              <section id={`pallet-details-${pallet.id}`} className="grid gap-4 border-t border-border bg-background px-3 py-3 sm:px-4" aria-label={`Contents and allocations for pallet ${pallet.palletId}`}>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-2">
                <div>
                  <h3 className="font-label text-label-sm font-semibold text-on-surface">Items and lots</h3>
                  <p className="font-body text-body-xs text-text-secondary">{status} · {pallet.onHandCartons.toLocaleString()} cartons on hand · {pallet.availableCartons.toLocaleString()} available · {pallet.reservedCartons.toLocaleString()} reserved</p>
                </div>
                <Link href={`/inventory/pallets/${encodeURIComponent(pallet.palletId)}`} className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-border bg-surface px-3 font-label text-label-sm font-semibold text-brand-navy hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy">More details</Link>
              </div>
              {pallet.contents.length ? (
                <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                  {pallet.contents.map((content, index) => {
                    const allocations = pallet.locationAllocations.filter((allocation) => allocation.itemId === content.itemId && allocation.lotId === content.lotId);
                    return (
                      <li key={`${content.itemId}:${content.lotId}:${index}`} className="grid min-h-28 min-w-0 gap-x-3 gap-y-0.5 rounded-lg border border-border bg-surface p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                        <div className="min-w-0">
                          <p className="break-words font-label text-label-sm font-semibold text-on-surface">{content.itemName}</p>
                          <p className="mt-0.5 break-all font-mono text-label-xs text-text-secondary">{content.itemCode} · Lot {content.lotNumber}</p>
                        </div>
                        <p className="font-mono text-label-xs font-semibold tabular-nums text-on-surface sm:text-right">{content.cartons.toLocaleString()} cartons</p>
                        <p className="min-w-0 break-words font-body text-body-xs font-semibold text-brand-navy sm:col-span-2">
                          {allocations.length
                            ? `Locations: ${allocations.map((allocation) => `${allocation.label ?? "Unlabeled"} (${allocation.cartons})`).join(" · ")}`
                            : "No current location allocation."}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              ) : <p className="py-2 font-body text-body-xs text-text-secondary">No cartons are currently on hand for this pallet.</p>}
            </section>
          );
        }}
      />
      {total > 0 && <TablePagination
        currentPage={page}
        totalPages={pageCount}
        totalItems={total}
        pageSize={pageSize}
        pageSizeOptions={[10, 25, 50, 100]}
        onPageChange={(nextPage) => {
          if (pageSizeNavigation.current) { pageSizeNavigation.current = false; return; }
          window.location.assign(hrefFor({ page: nextPage }));
        }}
        onPageSizeChange={(nextSize) => {
          pageSizeNavigation.current = true;
          window.location.assign(hrefFor({ page: 1, pageSize: nextSize }));
        }}
      />}
    </div>
  );
}

"use client";

import { useRef } from "react";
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

  const actions = (
    <div className="flex w-full min-w-0 items-center gap-2">
      <form action="/inventory" method="get" className="flex min-w-0 flex-1 items-center">
        <input type="hidden" name="tab" value="pallet-monitoring" />
        {filter !== "all" && <input type="hidden" name="filter" value={filter} />}
        {sort !== "pallet-asc" && <input type="hidden" name="sort" value={sort} />}
        {pageSize !== 10 && <input type="hidden" name="size" value={pageSize} />}
        <label className="sr-only" htmlFor="pallet-monitor-search">Search pallets</label>
        <input id="pallet-monitor-search" type="search" name="q" defaultValue={query} placeholder="Search pallets…" className="h-10 min-w-0 w-full rounded-lg border border-border bg-surface px-3 font-body text-body-sm text-on-surface placeholder:text-text-secondary focus:border-primary focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/30 sm:h-11" />
      </form>
      <PalletStatusFilter query={query} filter={filter} sort={sort} pageSize={pageSize} />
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
        renderMobileCard={({ row }) => {
          const pallet = row.original;
          const isOpen = row.getIsExpanded();
          return <article className="overflow-hidden rounded-xl border border-border bg-surface-white">
            <button type="button" aria-expanded={isOpen} aria-label={`${isOpen ? "Hide" : "View"} contents for pallet ${pallet.palletId}`} onClick={() => row.toggleExpanded()} className="flex min-h-12 w-full items-center justify-between gap-3 p-3 text-left focus-visible:outline-2 focus-visible:outline-primary">
              <span className="min-w-0 break-all font-mono text-sm font-bold text-brand-navy">{pallet.palletId}</span>
              <ChevronDown size={18} aria-hidden="true" className={`shrink-0 transition-transform ${isOpen ? "rotate-180" : ""}`} />
            </button>
            {isOpen && <div className="space-y-2 border-t border-border bg-background p-3">
              {pallet.contents.map((content, index) => {
                const allocations = pallet.locationAllocations.filter((allocation) => allocation.itemId === content.itemId && allocation.lotId === content.lotId);
                return <div key={`${content.itemId}:${content.lotId}:${index}`} className="rounded-lg border border-border bg-surface-white p-3">
                  <div className="flex min-w-0 items-start justify-between gap-2">
                    <div className="min-w-0"><p className="break-words font-semibold text-on-surface">{content.itemName}</p><p className="mt-0.5 break-all font-mono text-xs text-text-secondary">{content.itemCode} · Lot {content.lotNumber}</p></div>
                    <span className="shrink-0 text-right"><time dateTime={pallet.receivedAt.toISOString()} className="block whitespace-nowrap text-[10px] text-text-secondary">{pallet.receivedAt.toLocaleDateString()}</time><Link href={`/inventory/pallets/${encodeURIComponent(pallet.palletId)}`} className="mt-1 inline-flex min-h-7 items-center rounded-md border border-border px-2 text-[10px] font-semibold text-brand-navy hover:bg-background focus-visible:outline-2 focus-visible:outline-primary">More info</Link></span>
                  </div>
                  <p className="mt-1 font-mono text-sm text-on-surface">{content.cartons} cartons</p>
                  <p className="mt-1 break-words text-xs font-semibold text-brand-navy">{allocations.length ? `Locations: ${allocations.map((allocation) => `${allocation.label ?? "Unlabeled"} (${allocation.cartons})`).join(" · ")}` : "No current location allocation."}</p>
                </div>;
              })}
            </div>}
          </article>;
        }}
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
        mobilePageInfoBesidePageSize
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

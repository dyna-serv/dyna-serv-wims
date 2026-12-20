"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, ArrowUpDown } from "@/components/ui/icons";
import { TablePagination } from "@/components/ui/TablePagination";
import type { PalletMonitorFilter, PalletMonitorRow, PalletMonitorSort } from "@/lib/db/queries/pallet-monitoring";

function shortenPalletId(palletId: string): string {
  if (palletId.length <= 23) return palletId;
  const lastSeparator = palletId.lastIndexOf("-");
  if (lastSeparator > 0 && lastSeparator < palletId.length - 1) {
    return `${palletId.slice(0, lastSeparator)}…${palletId.slice(lastSeparator + 1)}`;
  }
  return `${palletId.slice(0, 17)}…${palletId.slice(-6)}`;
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
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const pageSizeNavigation = useRef(false);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  function toggle(palletId: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(palletId)) next.delete(palletId);
      else next.add(palletId);
      return next;
    });
  }

  function hrefFor(changes: { page?: number; pageSize?: number; filter?: PalletMonitorFilter; sort?: PalletMonitorSort }) {
    const params = new URLSearchParams({ tab: "pallet-monitoring" });
    if (query) params.set("q", query);
    if (changes.page && changes.page > 1) params.set("page", String(changes.page));
    const nextFilter = changes.filter ?? filter;
    if (nextFilter !== "all") params.set("filter", nextFilter);
    const nextSort = changes.sort ?? sort;
    if (nextSort !== "pallet-asc") params.set("sort", nextSort);
    const nextPageSize = changes.pageSize ?? pageSize;
    if (nextPageSize !== 10) params.set("size", String(nextPageSize));
    return `/inventory?${params.toString()}`;
  }

  function sortLink(label: string, asc: PalletMonitorSort, desc: PalletMonitorSort) {
    const active = sort === asc || sort === desc;
    const nextSort = sort === asc ? desc : asc;
    const Icon = sort === asc ? ArrowUp : sort === desc ? ArrowDown : ArrowUpDown;
    return (
      <Link
        href={hrefFor({ page: 1, sort: nextSort })}
        aria-label={`Sort by ${label} ${nextSort.endsWith("asc") ? "ascending" : "descending"}`}
        className="inline-flex min-h-11 items-center rounded-sm text-left align-middle hover:text-brand-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy"
      >
        {label === "Cartons on hand" ? <>Cartons on <span className="inline-flex items-center gap-1 whitespace-nowrap">hand <Icon size={14} aria-hidden="true" className={active ? "shrink-0 text-brand-navy" : "shrink-0 opacity-60"} /></span></> : <span className="inline-flex items-center gap-1"><span>{label}</span><Icon size={14} aria-hidden="true" className={active ? "shrink-0 text-brand-navy" : "shrink-0 opacity-60"} /></span>}
      </Link>
    );
  }

  return (
    <div>
      {rows.length === 0 ? (
        <div role="status" className="m-4 rounded-lg border border-border bg-background p-4">
          <p className="font-body text-body-sm font-semibold text-on-surface">{query || filter !== "all" ? "No pallets match the current search or filters." : "No pallets are available to monitor yet."}</p>
          {(query || filter !== "all") && <p className="mt-1 font-body text-body-xs text-text-grey">Clear the search or reset the status filter to see more pallets.</p>}
        </div>
      ) : <>
      <div className="space-y-3 p-3 md:hidden">
        {rows.map((row) => {
          const isOpen = expanded.has(row.palletId);
          const status = row.onHandCartons <= 0
            ? row.dispatchedCartons > 0 ? "Dispatched" : "No stock"
            : row.dispatchedCartons > 0 ? "Partially dispatched"
            : row.availableCartons <= 0 && row.reservedCartons > 0 ? "Reserved"
            : row.availableCartons <= 0 ? "Unavailable" : "Available";
          const locations = row.currentLocations.filter((location) => location.cartons > 0);
          return <article key={row.id} className="overflow-hidden rounded-xl border border-border bg-surface-white">
            <button type="button" onClick={() => toggle(row.palletId)} aria-expanded={isOpen} aria-controls={`mobile-pallet-details-${row.id}`} aria-label={`${isOpen ? "Collapse" : "Expand"} pallet ${row.palletId} details`} className="block min-h-11 w-full p-3 text-left focus-visible:outline-2 focus-visible:outline-brand-navy">
              <span className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-all font-mono text-label-sm font-semibold text-brand-navy">{row.palletId}</span>
              </span>
              <span className="mt-2 flex flex-wrap items-center gap-2 text-body-xs">
                <span className={`rounded-full px-2 py-0.5 font-label font-semibold ${status === "Available" ? "bg-status-available/10 text-status-available" : status === "Dispatched" || status === "No stock" ? "bg-surface-light-grey text-text-grey" : "bg-status-pending/10 text-status-pending"}`}>{status}</span>
                <span>{row.onHandCartons} cartons on hand</span>
              </span>
              <span className="mt-1 block font-body text-body-xs text-text-grey">{row.availableCartons} available · {row.reservedCartons} reserved</span>
              <span className="mt-1 block break-words font-body text-body-xs font-semibold text-brand-navy">{locations.length ? locations.map((location) => location.label ?? "Unlabeled").join(" · ") : "No current location"}</span>
            </button>
            {isOpen && <div id={`mobile-pallet-details-${row.id}`} className="space-y-2 border-t border-border bg-background p-3 text-body-xs">
              <div className="flex justify-end"><Link href={`/inventory/pallets/${encodeURIComponent(row.palletId)}`} className="inline-flex min-h-11 items-center rounded-lg border border-border bg-surface-white px-3 font-label text-label-sm font-semibold text-brand-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy">More details</Link></div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {row.contents.map((content, index) => <div key={`${content.itemId}:${content.lotId}:${index}`} className="min-h-28 min-w-0 rounded-lg border border-border bg-surface-white p-3">
                <p className="font-semibold text-on-surface">{content.itemName} · {content.cartons} cartons</p>
                <p className="font-mono text-text-grey">{content.itemCode} · Lot {content.lotNumber}</p>
                <p className="font-semibold text-brand-navy">{row.locationAllocations.filter((allocation) => allocation.itemId === content.itemId && allocation.lotId === content.lotId).map((allocation) => `${allocation.label ?? "Unlabeled"} (${allocation.cartons})`).join(" · ") || "No current location allocation"}</p>
              </div>)}
              </div>
            </div>}
          </article>;
        })}
      </div>
      <div className="hidden md:block">
      <table className="bui-table w-full table-fixed">
        <caption className="sr-only">Pallet stock and location monitoring</caption>
        <thead>
          <tr className="select-none">
            <th scope="col" aria-sort={sort === "pallet-asc" ? "ascending" : sort === "pallet-desc" ? "descending" : "none"} className="w-[20%] border-r border-border">{sortLink("Pallet ID", "pallet-asc", "pallet-desc")}</th>
            <th scope="col" aria-sort={sort === "cartons-asc" ? "ascending" : sort === "cartons-desc" ? "descending" : "none"} className="w-[20.667%] min-[2000px]:w-[23.333%]">{sortLink("Cartons on hand", "cartons-asc", "cartons-desc")}</th>
            <th scope="col" className="w-[20.667%] min-[2000px]:w-[23.333%]">Locations</th>
            <th scope="col" aria-sort={sort === "received-asc" ? "ascending" : sort === "received-desc" ? "descending" : "none"} className="w-[20.667%] min-[2000px]:w-[23.333%]">{sortLink("Date added", "received-asc", "received-desc")}</th>
            <th scope="col" data-align="right" className="w-[18%] min-[2000px]:w-[10%]">Status</th>
          </tr>
        </thead>
        {rows.length === 0 && <tbody aria-hidden="true" />}
        {rows.map((row) => {
          const isOpen = expanded.has(row.palletId);
          const locations = row.currentLocations.filter((location) => location.cartons > 0);
          const locationLabels = [...new Set(locations.map((location) => location.label ?? "Unlabeled"))];
          const availability = row.onHandCartons <= 0
            ? row.dispatchedCartons > 0 ? "Dispatched" : "No stock"
            : row.dispatchedCartons > 0 ? "Partially dispatched"
            : row.availableCartons <= 0 && row.reservedCartons > 0 ? "Reserved"
            : row.availableCartons <= 0 ? "Unavailable"
            : "Available";
          const availabilityClass = availability === "Available"
            ? "bg-status-available/10 text-status-available"
            : availability === "No stock" || availability === "Dispatched"
              ? "bg-surface-light-grey text-text-grey"
              : "bg-status-pending/10 text-status-pending";

          return (
            <tbody key={row.id} className="border-b border-outline-variant/40 last:border-b-0">
              <tr
                onClick={() => toggle(row.palletId)}
                aria-label={`Pallet ${row.palletId}${isOpen ? ", details expanded" : ", details collapsed"}`}
                className="cursor-pointer align-middle text-body-sm text-on-surface transition-colors hover:bg-background focus-within:bg-background"
              >
                <th scope="row" className="border-r border-border">
                  <button type="button" onClick={(event) => { event.stopPropagation(); toggle(row.palletId); }} aria-expanded={isOpen} aria-controls={`pallet-details-${row.id}`} aria-label={`${isOpen ? "Collapse" : "Expand"} pallet ${row.palletId} details`} className="block min-h-11 w-full truncate text-left font-mono text-label-sm font-semibold text-brand-navy focus-visible:outline-2 focus-visible:outline-brand-navy" title={row.palletId}>
                    {shortenPalletId(row.palletId)}
                    <span className="sr-only">{row.palletId}</span>
                  </button>
                </th>
                <td className="text-left font-mono tabular-nums">
                  <span className="block">{row.onHandCartons.toLocaleString()} cartons</span>
                  <span className="mt-0.5 block font-body text-body-xs font-normal text-text-grey">{row.availableCartons.toLocaleString()} available · {row.reservedCartons.toLocaleString()} reserved</span>
                </td>
                <td className="max-w-[320px] text-body-xs font-semibold text-brand-navy">
                  <span className="block truncate" title={locationLabels.join(" · ")}>
                    {locationLabels.length ? <>{locationLabels[0]}{locationLabels.length > 1 ? ` +${locationLabels.length - 1}` : ""}</> : "No current location"}
                  </span>
                </td>
                <td className="text-body-xs text-on-surface"><time dateTime={row.receivedAt.toISOString()}>{row.receivedAt.toLocaleDateString()}</time></td>
                <td data-align="right">
                  <span className={`mr-1 inline-flex max-w-full truncate rounded-full px-2 py-0.5 font-label text-label-xs font-semibold 2xl:mr-8 ${availabilityClass}`}>
                    {availability}
                  </span>
                </td>
              </tr>
              {isOpen && (
                <tr>
                  <td id={`pallet-details-${row.id}`} colSpan={5} className="!h-auto !p-0">
                    <div className="border-t border-border bg-background px-3 py-3 sm:px-4">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-3 border-b border-border pb-2">
                      <p className="min-w-0 break-all font-mono text-label-sm font-semibold text-brand-navy">{row.palletId}</p>
                      <Link href={`/inventory/pallets/${encodeURIComponent(row.palletId)}`} className="mr-1 inline-flex min-h-11 shrink-0 items-center rounded-lg border border-border bg-surface-white px-3 font-label text-label-sm font-semibold text-brand-navy hover:bg-background focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy 2xl:mr-8">More details</Link>
                    </div>
                    <section aria-labelledby={`contents-title-${row.id}`} className="min-w-0 max-w-[90rem]">
                        <h3 id={`contents-title-${row.id}`} className="font-label text-label-sm font-semibold text-on-surface">Items &amp; Lots</h3>
                        {row.reservedCartons > 0 && <p className="font-body text-body-xs text-text-grey">{row.reservedCartons} {row.reservedCartons === 1 ? "carton" : "cartons"} reserved</p>}
                        {row.contents.length ? (
                          <ul className="mt-1 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                            {row.contents.map((content, index) => {
                              const allocations = row.locationAllocations.filter((allocation) => allocation.itemId === content.itemId && allocation.lotId === content.lotId);
                              return (
                                <li key={`${content.itemId}:${content.lotId}:${index}`} className="grid min-h-28 min-w-0 gap-x-3 gap-y-0.5 rounded-lg border border-border bg-surface-white p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                                  <div className="min-w-0">
                                    <p className="break-words font-label text-label-sm font-semibold text-on-surface">{content.itemName}</p>
                                    <p className="mt-0.5 break-all font-mono text-label-xs text-text-grey">{content.itemCode} · Lot {content.lotNumber}</p>
                                  </div>
                                  <p className="font-mono text-label-xs font-semibold tabular-nums text-on-surface sm:text-right">{content.cartons.toLocaleString()} cartons</p>
                                  <p className="min-w-0 break-words font-body text-body-xs font-semibold text-brand-navy sm:col-span-2">
                                    {allocations.length
                                      ? `Location${allocations.length === 1 ? "" : "s"}: ${allocations.map((allocation) => `${allocation.label ?? "Unlabeled"} (${allocation.cartons})`).join(" · ")}`
                                      : "No current location allocation."}
                                  </p>
                                </li>
                              );
                            })}
                          </ul>
                        ) : <p className="mt-1 py-2 font-body text-body-xs text-text-grey">No cartons are currently on hand for this pallet.</p>}
                    </section>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          );
        })}
      </table>
      </div>
      </>}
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
        className="mt-0 rounded-none border-t border-border bg-background shadow-none"
      />}
    </div>
  );
}

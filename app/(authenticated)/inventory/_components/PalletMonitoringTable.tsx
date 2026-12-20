"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown } from "@/components/ui/icons";
import type { PalletEventRow, PalletMonitorFilter, PalletMonitorRow, PalletMonitorSort } from "@/lib/db/queries/pallet-monitoring";

const EVENT_LABELS: Record<string, string> = {
  received: "Pallet received and QR verified.",
  receiving_placed: "Pallet received and QR verified.",
  placed: "Pallet placed in storage.",
  label_reprinted: "Pallet QR label reprinted.",
  split: "Pallet split into child pallets.",
  breakout: "Pallet contents separated.",
  released: "Pallet released from receiving.",
  outbound_created: "Dispatch prepared for this pallet.",
  outbound_verified: "Pallet verified for dispatch.",
  outbound_dispatched: "Pallet dispatched.",
  outbound_label_print_requested: "Pallet label reprint requested.",
  source_pick_consumed: "Cartons picked from this pallet.",
  turnover_palletized: "Existing stock grouped onto a pallet.",
  location_transfer: "Pallet moved to another location.",
  storage_split_transfer: "Part of the pallet moved to another location.",
};

const EVENT_FIELD_LABELS: Record<string, string> = {
  location: "Location",
  location_label: "Location",
  source_location: "From",
  source_location_label: "From",
  destination_location: "To",
  destination_location_label: "To",
  cartons: "Cartons",
  carton_count: "Cartons",
  quantity: "Units",
  reason: "Reason",
};

function formatEventType(eventType: string): string {
  return EVENT_LABELS[eventType] ?? `${eventType.replaceAll("_", " ").replace(/^./, (first) => first.toUpperCase())}.`;
}

function formatEventDetails(eventData: Record<string, unknown>): string[] {
  return Object.entries(eventData)
    .filter(([key, value]) => !(/(?:Id|_id)$/.test(key) || key.toLowerCase() === "id") && value !== null && ["string", "number", "boolean"].includes(typeof value))
    .slice(0, 4)
    .map(([key, value]) => {
      const label = EVENT_FIELD_LABELS[key] ?? key.replaceAll("_", " ").replace(/^./, (first) => first.toUpperCase());
      return `${label}: ${String(value)}`;
    });
}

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
  events,
  total,
  page,
  pageSize,
  query,
  filter = "all",
  sort = "pallet-asc",
}: {
  rows: PalletMonitorRow[];
  events: Record<string, PalletEventRow[]>;
  total: number;
  page: number;
  pageSize: number;
  query: string;
  filter?: PalletMonitorFilter;
  sort?: PalletMonitorSort;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const pageNumbers = Array.from(new Set([1, page - 1, page, page + 1, pageCount].filter((value) => value >= 1 && value <= pageCount))).sort((a, b) => a - b);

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
        className="inline-flex min-h-11 items-center gap-1 rounded-sm text-left hover:text-brand-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy"
      >
        <span>{label}</span>
        <Icon size={14} aria-hidden="true" className={active ? "shrink-0 text-brand-navy" : "shrink-0 opacity-60"} />
      </Link>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="px-4 py-7 text-center">
        <p className="font-body text-body-sm font-semibold text-on-surface">No pallets match this search.</p>
        <p className="mt-1 font-body text-body-xs text-text-grey">Stock without an original Pallet ID remains available in Stock View.</p>
      </div>
    );
  }

  return (
    <div>
      <div className="space-y-3 p-3 md:hidden">
        {rows.map((row) => {
          const isOpen = expanded.has(row.palletId);
          const status = row.onHandCartons <= 0
            ? row.dispatchedCartons > 0 ? "Dispatched" : "No stock"
            : row.dispatchedCartons > 0 ? "Partially dispatched"
            : row.availableCartons <= 0 && row.reservedCartons > 0 ? "Reserved"
            : row.availableCartons <= 0 ? "Unavailable" : "Available";
          const locations = row.currentLocations.filter((location) => location.cartons > 0);
          return <article key={row.id} className="overflow-hidden rounded-xl border border-outline-variant/50 bg-surface-white">
            <button type="button" onClick={() => toggle(row.palletId)} aria-expanded={isOpen} aria-controls={`mobile-pallet-details-${row.id}`} aria-label={`${isOpen ? "Collapse" : "Expand"} pallet ${row.palletId} details`} className="block min-h-11 w-full p-3 text-left focus-visible:outline-2 focus-visible:outline-brand-navy">
              <span className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-all font-mono text-label-sm font-semibold text-brand-navy">{row.palletId}</span>
                <ChevronDown size={16} className={`shrink-0 transition-transform ${isOpen ? "rotate-180" : "-rotate-90"}`} aria-hidden="true" />
              </span>
              <span className="mt-2 flex flex-wrap items-center gap-2 text-body-xs">
                <span className={`rounded-full px-2 py-0.5 font-label font-semibold ${status === "Available" ? "bg-status-available/10 text-status-available" : status === "Dispatched" || status === "No stock" ? "bg-surface-light-grey text-text-grey" : "bg-status-pending/10 text-status-pending"}`}>{status}</span>
                <span>{row.onHandCartons} cartons on hand</span>
                <time dateTime={row.receivedAt.toISOString()}>{row.receivedAt.toLocaleDateString()}</time>
              </span>
              <span className="mt-1 block break-words font-body text-body-xs font-semibold text-brand-navy">{locations.length ? locations.map((location) => location.label ?? "Unlabeled").join(" · ") : "No current location"}</span>
            </button>
            {isOpen && <div id={`mobile-pallet-details-${row.id}`} className="space-y-2 border-t border-blue-100 bg-[#F8FAFF] p-3 text-body-xs">
              <Link href={`/inventory/pallets/${encodeURIComponent(row.palletId)}`} className="inline-flex min-h-9 items-center rounded-lg border border-outline-variant bg-surface-white px-2 font-label font-semibold text-brand-navy">View Pallet QR</Link>
              {row.contents.map((content, index) => <div key={`${content.itemId}:${content.lotId}:${index}`} className="border-t border-blue-100 pt-2">
                <p className="font-semibold text-on-surface">{content.itemName} · {content.cartons} cartons</p>
                <p className="font-mono text-text-grey">{content.itemCode} · Lot {content.lotNumber}</p>
                <p className="font-semibold text-brand-navy">{row.locationAllocations.filter((allocation) => allocation.itemId === content.itemId && allocation.lotId === content.lotId).map((allocation) => `${allocation.label ?? "Unlabeled"} (${allocation.cartons})`).join(" · ") || "No current location allocation"}</p>
              </div>)}
              {row.reservedCartons > 0 && <p>{row.reservedCartons} {row.reservedCartons === 1 ? "carton" : "cartons"} reserved</p>}
              <h3 className="border-t border-blue-100 pt-2 font-semibold text-on-surface">Movement history</h3>
              {(events[row.palletId] ?? []).length ? (events[row.palletId] ?? []).map((event, index) => <p key={`${event.eventType}:${index}`} className="border-t border-blue-100 pt-1">{formatEventType(event.eventType)} <time className="text-text-grey" dateTime={event.createdAt.toISOString()}>{event.createdAt.toLocaleString()}</time></p>) : <p className="text-text-grey">No recorded pallet movements.</p>}
            </div>}
          </article>;
        })}
      </div>
      <div className="hidden md:block">
      <table className="bui-table w-full">
        <caption className="sr-only">Pallet stock and location monitoring</caption>
        <thead>
          <tr className="select-none">
            <th scope="col" aria-sort={sort === "pallet-asc" ? "ascending" : sort === "pallet-desc" ? "descending" : "none"} className="w-[29%] border-r border-slate-200">{sortLink("Pallet ID", "pallet-asc", "pallet-desc")}</th>
            <th scope="col" aria-sort={sort === "cartons-asc" ? "ascending" : sort === "cartons-desc" ? "descending" : "none"} className="w-[14%]">{sortLink("Cartons on hand", "cartons-asc", "cartons-desc")}</th>
            <th scope="col" className="hidden w-[22%] md:table-cell">Locations</th>
            <th scope="col" aria-sort={sort === "received-asc" ? "ascending" : sort === "received-desc" ? "descending" : "none"} className="hidden w-[15%] sm:table-cell">{sortLink("Date added", "received-asc", "received-desc")}</th>
            <th scope="col" className="w-[20%]">Status</th>
            <th scope="col" className="w-12"><span className="sr-only">Expand pallet details</span></th>
          </tr>
        </thead>
        {rows.map((row) => {
          const isOpen = expanded.has(row.palletId);
          const palletEvents = events[row.palletId] ?? [];
          const locations = row.currentLocations.filter((location) => location.cartons > 0);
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
                <th scope="row" className="border-r border-slate-200">
                  <span className="block truncate font-mono text-label-sm font-semibold text-brand-navy" title={row.palletId}>
                    {shortenPalletId(row.palletId)}
                    <span className="sr-only">{row.palletId}</span>
                  </span>
                </th>
                <td className="text-left font-mono tabular-nums">{row.onHandCartons.toLocaleString()}</td>
                <td className="hidden max-w-[320px] text-body-xs font-semibold text-brand-navy md:table-cell">
                  <span className="block truncate" title={locations.map((location) => `${location.label ?? "Unlabeled"} (${location.cartons})`).join(" · ")}>
                    {locations.length ? locations.map((location) => `${location.label ?? "Unlabeled"} (${location.cartons})`).join(" · ") : "No current location"}
                  </span>
                </td>
                <td className="hidden text-body-xs text-on-surface sm:table-cell"><time dateTime={row.receivedAt.toISOString()}>{row.receivedAt.toLocaleDateString()}</time></td>
                <td>
                  <span className={`inline-flex max-w-full truncate rounded-full px-2 py-0.5 font-label text-label-xs font-semibold ${availabilityClass}`}>
                    {availability}
                  </span>
                </td>
                <td data-align="right">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={`pallet-details-${row.id}`}
                    aria-label={`${isOpen ? "Collapse" : "Expand"} pallet ${row.palletId} details`}
                    className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-text-grey transition-colors hover:bg-surface-light-grey hover:text-brand-navy focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy"
                  >
                    <ChevronDown size={16} className={`transition-transform ${isOpen ? "rotate-180" : "-rotate-90"}`} aria-hidden="true" />
                  </button>
                </td>
              </tr>
              {isOpen && (
                <tr>
                  <td id={`pallet-details-${row.id}`} colSpan={6} className="!h-auto !p-0">
                    <div className="border-t border-blue-100 bg-[#F8FAFF] px-3 py-3 sm:px-4">
                    <div className="max-w-5xl">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-blue-100 pb-2">
                      <p className="min-w-0 break-all font-mono text-label-sm font-semibold text-brand-navy">{row.palletId}</p>
                      <Link href={`/inventory/pallets/${encodeURIComponent(row.palletId)}`} className="inline-flex min-h-8 shrink-0 items-center rounded-md border border-outline-variant bg-surface-white px-2.5 font-label text-label-xs font-semibold text-brand-navy hover:bg-surface-light-grey focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">View Pallet QR</Link>
                    </div>
                    <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(15rem,2fr)]">
                    <section aria-labelledby={`contents-title-${row.id}`} className="min-w-0">
                        <h3 id={`contents-title-${row.id}`} className="font-label text-label-sm font-semibold text-on-surface">Items &amp; Lots</h3>
                        {row.reservedCartons > 0 && <p className="font-body text-body-xs text-text-grey">{row.reservedCartons} {row.reservedCartons === 1 ? "carton" : "cartons"} reserved</p>}
                        {row.contents.length ? (
                          <ul className="mt-1 divide-y divide-blue-100 rounded-lg border border-blue-100 bg-surface-white px-3">
                            {row.contents.map((content, index) => {
                              const allocations = row.locationAllocations.filter((allocation) => allocation.itemId === content.itemId && allocation.lotId === content.lotId);
                              return (
                                <li key={`${content.itemId}:${content.lotId}:${index}`} className="grid min-w-0 gap-x-3 gap-y-0.5 py-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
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
                    <section aria-labelledby={`history-title-${row.id}`} className="min-w-0 lg:border-l lg:border-blue-100 lg:pl-4">
                        <h3 id={`history-title-${row.id}`} className="font-label text-label-sm font-semibold text-on-surface">Movement history</h3>
                        {palletEvents.length ? (
                          <ol className="mt-1 divide-y divide-blue-100">
                            {palletEvents.map((event, index) => {
                              const details = formatEventDetails(event.eventData);
                              return (
                                <li key={`${event.createdAt.toISOString()}:${event.eventType}:${index}`} className="grid gap-x-3 gap-y-0.5 py-1.5 sm:grid-cols-[minmax(0,1fr)_auto]">
                                  <p className="font-label text-label-xs font-semibold text-on-surface">{formatEventType(event.eventType)}</p>
                                  <p className="font-body text-body-xs text-text-grey sm:text-right">
                                    <time dateTime={event.createdAt.toISOString()}>{event.createdAt.toLocaleString()}</time> · {event.actorName}
                                  </p>
                                  {details.length > 0 && <p className="break-words font-body text-body-xs text-text-grey sm:col-span-2">{details.join(" · ")}</p>}
                                </li>
                              );
                            })}
                          </ol>
                        ) : <p className="mt-1 py-2 font-body text-body-xs text-text-grey">No recorded pallet movements.</p>}
                    </section>
                    </div>
                    </div>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          );
        })}
      </table>
      </div>
      <nav aria-label="Pallet monitoring pages" className="flex flex-wrap items-center gap-3 border-t border-outline-variant/40 bg-[#F8FAFF] px-3 py-3 sm:px-4">
        <p className="font-mono text-mono-xs text-on-surface">Showing {(page - 1) * pageSize + 1} to {Math.min(page * pageSize, total)} of {total} entries</p>
        <label className="inline-flex items-center gap-2 font-body text-body-xs text-text-grey">Per page:
          <select aria-label="Rows per page" value={pageSize} onChange={(event) => { window.location.assign(hrefFor({ page: 1, pageSize: Number(event.target.value) })); }} className="h-9 rounded-lg border border-outline-variant bg-surface-white px-2 text-on-surface">
            {[10, 25, 50, 100].map((size) => <option key={size} value={size}>{size} rows</option>)}
          </select>
        </label>
        <div className="ml-auto flex flex-wrap items-center gap-1">
          <Link aria-label="First page" aria-disabled={page === 1} href={hrefFor({ page: 1 })} className={`inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg border border-outline-variant bg-surface-white px-2 text-label-xs ${page === 1 ? "pointer-events-none opacity-40" : "hover:bg-blue-50"}`}>«</Link>
          <Link aria-label="Previous page" aria-disabled={page === 1} href={hrefFor({ page: Math.max(1, page - 1) })} className={`inline-flex min-h-9 items-center justify-center rounded-lg border border-outline-variant bg-surface-white px-2 text-label-xs ${page === 1 ? "pointer-events-none opacity-40" : "hover:bg-blue-50"}`}>Prev</Link>
          {pageNumbers.map((number) => <Link key={number} aria-label={`Page ${number}`} aria-current={number === page ? "page" : undefined} href={hrefFor({ page: number })} className={`inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg border px-2 font-mono text-mono-xs ${number === page ? "border-brand-navy bg-brand-navy text-surface-white" : "border-outline-variant bg-surface-white text-on-surface hover:bg-blue-50"}`}>{number}</Link>)}
          <Link aria-label="Next page" aria-disabled={page >= pageCount} href={hrefFor({ page: Math.min(pageCount, page + 1) })} className={`inline-flex min-h-9 items-center justify-center rounded-lg border border-outline-variant bg-surface-white px-2 text-label-xs ${page >= pageCount ? "pointer-events-none opacity-40" : "hover:bg-blue-50"}`}>Next</Link>
          <Link aria-label="Last page" aria-disabled={page >= pageCount} href={hrefFor({ page: pageCount })} className={`inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg border border-outline-variant bg-surface-white px-2 text-label-xs ${page >= pageCount ? "pointer-events-none opacity-40" : "hover:bg-blue-50"}`}>»</Link>
        </div>
      </nav>
    </div>
  );
}

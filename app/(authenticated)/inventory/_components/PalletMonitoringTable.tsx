"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, Filter } from "@/components/ui/icons";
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
    .filter(([key, value]) => {
      const isInternalId = key.toLowerCase() === "id" || /(?:Id|_id)$/.test(key);
      return !isInternalId && value !== null && ["string", "number", "boolean"].includes(typeof value);
    })
    .slice(0, 4)
    .map(([key, value]) => {
      const label = EVENT_FIELD_LABELS[key] ?? key.replaceAll("_", " ").replace(/^./, (first) => first.toUpperCase());
      return `${label}: ${String(value)}`;
    });
}

function PalletDetails({ row, events, id }: { row: PalletMonitorRow; events: PalletEventRow[]; id: string }) {
  return (
    <div id={id} className="border-t border-blue-100 bg-[#F8FAFF] px-3 py-3 sm:px-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h3 className="font-heading text-title-sm font-semibold text-on-surface">Items and lots</h3>
        <Link
          href={`/inventory/pallets/${encodeURIComponent(row.palletId)}`}
          className="inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-outline-variant bg-surface-white px-3 font-label text-label-sm font-semibold text-brand-navy hover:bg-surface-light-grey focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy sm:w-auto"
        >
          View Pallet QR
        </Link>
      </div>
      {row.contents.length ? (
        <ul className="mt-3 divide-y divide-blue-100 rounded-lg border border-blue-100 bg-surface-white px-3">
          {row.contents.map((content, index) => {
            const allocations = row.locationAllocations.filter((allocation) => allocation.itemId === content.itemId && allocation.lotId === content.lotId);
            return (
              <li key={`${content.itemId}:${content.lotId}:${index}`} className="grid min-w-0 gap-x-3 gap-y-1 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                <div className="min-w-0">
                  <p className="break-words font-label text-label-sm font-semibold text-on-surface">{content.itemName}</p>
                  <p className="mt-1 break-words font-mono text-body-xs text-text-grey">{content.itemCode} · Lot {content.lotNumber}</p>
                </div>
                <p className="font-body text-body-sm font-semibold tabular-nums text-on-surface sm:text-right">{content.cartons.toLocaleString()} cartons</p>
                <p className="min-w-0 break-words font-body text-body-sm text-text-grey sm:col-span-2">
                  {allocations.length
                    ? `Location${allocations.length === 1 ? "" : "s"}: ${allocations.map((allocation) => `${allocation.label ?? "Unlabeled"} (${allocation.cartons})`).join(" · ")}`
                    : "No current location allocation."}
                </p>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-2 rounded-lg border border-blue-100 bg-surface-white px-3 py-3 font-body text-body-sm text-text-grey">No cartons are currently on hand for this pallet.</p>
      )}
      <section aria-labelledby={`history-title-${id}`} className="mt-4 border-t border-blue-100 pt-3">
        <h3 id={`history-title-${id}`} className="font-heading text-title-sm font-semibold text-on-surface">Movement history</h3>
        {events.length ? (
          <ol className="mt-2 divide-y divide-blue-100">
            {events.map((event, index) => {
              const details = formatEventDetails(event.eventData);
              return (
                <li key={`${event.createdAt.toISOString()}:${event.eventType}:${index}`} className="grid gap-x-3 gap-y-1 py-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                  <p className="font-label text-label-sm font-semibold text-on-surface">{formatEventType(event.eventType)}</p>
                  <p className="font-body text-body-sm text-text-grey sm:text-right">
                    <time dateTime={event.createdAt.toISOString()}>{event.createdAt.toLocaleString()}</time> · {event.actorName ?? "Unknown user"}
                  </p>
                  {details.length > 0 && <p className="break-words font-body text-body-sm text-text-grey sm:col-span-2">{details.join(" · ")}</p>}
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="mt-2 font-body text-body-sm text-text-grey">No recorded pallet movements.</p>
        )}
      </section>
    </div>
  );
}

function shortenPalletId(palletId: string): string {
  if (palletId.length <= 23) return palletId;
  const lastSeparator = palletId.lastIndexOf("-");
  if (lastSeparator > 0 && lastSeparator < palletId.length - 1) {
    return `${palletId.slice(0, lastSeparator)}…${palletId.slice(lastSeparator + 1)}`;
  }
  return `${palletId.slice(0, 17)}…${palletId.slice(-6)}`;
}

function getAvailability(row: PalletMonitorRow) {
  if (row.onHandCartons <= 0) return "No stock";
  if (row.availableCartons <= 0 && row.reservedCartons > 0) return "Reserved";
  if (row.availableCartons <= 0) return "Unavailable";
  return row.reservedCartons > 0 ? "Partly available" : "Available";
}

function availabilityClass(availability: string) {
  if (availability === "Available" || availability === "Partly available") return "bg-status-available/10 text-status-available";
  if (availability === "No stock") return "bg-surface-light-grey text-text-grey";
  return "bg-status-pending/10 text-status-pending";
}

function locationSummary(row: PalletMonitorRow) {
  const locations = row.currentLocations.filter((location) => location.cartons > 0);
  return locations.length
    ? locations.map((location) => `${location.label ?? "Unlabeled"} (${location.cartons})`).join(" · ")
    : "No current location";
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

  function toggle(palletId: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(palletId)) next.delete(palletId);
      else next.add(palletId);
      return next;
    });
  }

  function hrefFor(changes: { page?: number; filter?: PalletMonitorFilter; sort?: PalletMonitorSort }) {
    const params = new URLSearchParams({ tab: "pallet-monitoring" });
    if (query) params.set("q", query);
    if (changes.page && changes.page > 1) params.set("page", String(changes.page));
    if (changes.filter && changes.filter !== "all") params.set("filter", changes.filter);
    const nextSort = changes.sort ?? sort;
    if (nextSort !== "pallet-asc") params.set("sort", nextSort);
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
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant/40 px-3 py-2.5">
        <p className="font-label text-label-sm font-semibold text-on-surface">Original pallets</p>
        <div className="flex items-center gap-2">
          <p className="font-body text-body-sm text-text-grey">Showing {total ? (page - 1) * pageSize + 1 : 0}–{(page - 1) * pageSize + rows.length} of {total}</p>
          <details className="relative md:hidden">
            <summary aria-label="Filter pallets" className={`inline-flex min-h-11 min-w-11 cursor-pointer list-none items-center justify-center gap-1 rounded-lg border border-outline-variant px-2.5 transition-colors [&::-webkit-details-marker]:hidden ${filter === "all" ? "bg-surface-white text-text-grey" : "bg-brand-navy/10 text-brand-navy"}`}>
              <Filter size={15} aria-hidden="true" />
              <span className="font-label text-label-xs font-semibold">Filter</span>
            </summary>
            <div className="absolute right-0 z-20 mt-1 w-52 rounded-lg border border-outline-variant bg-surface-white p-1.5 shadow-elevation-2">
              {(["all", "with-stock", "split", "reserved", "inspection"] as const).map((value) => {
                const label = value === "all" ? "All pallets" : value === "with-stock" ? "With stock" : value === "split" ? "Split locations" : value === "reserved" ? "Reserved cartons" : "Inspection hold";
                return <Link key={value} href={hrefFor({ page: 1, filter: value })} aria-current={filter === value ? "true" : undefined} className={`block rounded-md px-3 py-2.5 font-label text-label-sm font-semibold ${filter === value ? "bg-brand-navy text-surface-white" : "text-on-surface hover:bg-surface-light-grey"}`}>{label}</Link>;
              })}
            </div>
          </details>
        </div>
      </div>
      <div className="space-y-3 p-3 md:hidden">
        {rows.map((row) => {
          const isOpen = expanded.has(row.palletId);
          const availability = getAvailability(row);
          const locations = locationSummary(row);
          const detailsId = `mobile-pallet-details-${row.id}`;
          return (
            <article key={row.id} className="overflow-hidden rounded-xl border border-outline-variant/50 bg-surface-white shadow-xs">
              <button
                type="button"
                onClick={() => toggle(row.palletId)}
                aria-expanded={isOpen}
                aria-controls={detailsId}
                aria-label={`${isOpen ? "Collapse" : "Expand"} pallet ${row.palletId} details`}
                className="block min-h-11 w-full p-3.5 text-left focus:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-navy"
              >
                <span className="flex items-start justify-between gap-3">
                  <span className="min-w-0 break-all font-mono text-body-md font-semibold leading-snug text-brand-navy">{row.palletId}</span>
                  <span className={`inline-flex min-h-7 shrink-0 items-center rounded-full px-2.5 py-1 font-label text-label-xs font-semibold ${availabilityClass(availability)}`}>{availability}</span>
                </span>
                <span className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-outline-variant/40 pt-3 text-left">
                  <span className="min-w-0">
                    <span className="block font-label text-label-xs font-semibold uppercase tracking-wide text-text-grey">Cartons on hand</span>
                    <span className="mt-0.5 block font-mono text-body-md font-semibold tabular-nums text-on-surface">{row.onHandCartons.toLocaleString()}</span>
                  </span>
                  <span className="min-w-0">
                    <span className="block font-label text-label-xs font-semibold uppercase tracking-wide text-text-grey">Availability</span>
                    <span className="mt-0.5 block break-words font-body text-body-sm font-medium text-on-surface">{row.availableCartons.toLocaleString()} available{row.reservedCartons > 0 ? ` · ${row.reservedCartons.toLocaleString()} reserved` : ""}</span>
                  </span>
                  <span className="col-span-2 min-w-0 border-t border-outline-variant/30 pt-2">
                    <span className="block font-label text-label-xs font-semibold uppercase tracking-wide text-text-grey">Current location</span>
                    <span className="mt-0.5 block break-words font-body text-body-sm text-on-surface">{locations}</span>
                  </span>
                </span>
                <span className="mt-3 flex min-h-11 items-center justify-between border-t border-outline-variant/40 pt-2 font-label text-label-sm font-semibold text-brand-navy">
                  {isOpen ? "Hide pallet details" : "View pallet details"}
                  <ChevronDown size={18} className={`transition-transform ${isOpen ? "rotate-180" : "rotate-0"}`} aria-hidden="true" />
                </span>
              </button>
              {isOpen && <PalletDetails row={row} events={events[row.palletId] ?? []} id={detailsId} />}
            </article>
          );
        })}
      </div>
      <div className="hidden md:block">
      <table className="bui-table w-full">
        <caption className="sr-only">Pallet stock and location monitoring</caption>
        <thead>
          <tr className="select-none">
            <th scope="col" aria-sort={sort === "pallet-asc" ? "ascending" : sort === "pallet-desc" ? "descending" : "none"} className="w-[30%]">{sortLink("Pallet ID", "pallet-asc", "pallet-desc")}</th>
            <th scope="col" aria-sort={sort === "cartons-asc" ? "ascending" : sort === "cartons-desc" ? "descending" : "none"} data-align="right" data-numeric="" className="w-[16%]">{sortLink("Cartons on hand", "cartons-asc", "cartons-desc")}</th>
            <th scope="col" className="hidden w-[30%] md:table-cell">Locations</th>
            <th scope="col" className="w-[20%]">
              <div className="flex items-center justify-between gap-1">
                <span>Availability</span>
                <details className="relative">
                  <summary aria-label="Filter pallets" className={`inline-flex min-h-9 min-w-9 cursor-pointer list-none items-center justify-center rounded-md transition-colors [&::-webkit-details-marker]:hidden ${filter === "all" ? "text-text-grey hover:bg-surface-light-grey" : "bg-brand-navy/10 text-brand-navy"}`}>
                    <Filter size={15} aria-hidden="true" />
                  </summary>
                  <div className="absolute right-0 z-20 mt-1 w-52 rounded-lg border border-outline-variant bg-surface-white p-1.5 shadow-elevation-2">
                    {([
                      ["all", "All pallets"],
                      ["with-stock", "With stock"],
                      ["split", "Split locations"],
                      ["reserved", "Reserved cartons"],
                      ["inspection", "Inspection hold"],
                    ] as const).map(([value, label]) => (
                      <Link key={value} href={hrefFor({ page: 1, filter: value })} aria-current={filter === value ? "true" : undefined} className={`block rounded-md px-2.5 py-2 font-label text-label-xs font-semibold ${filter === value ? "bg-brand-navy text-surface-white" : "text-on-surface hover:bg-surface-light-grey"}`}>
                        {label}
                      </Link>
                    ))}
                  </div>
                </details>
              </div>
            </th>
            <th scope="col" className="w-12"><span className="sr-only">Expand pallet details</span></th>
          </tr>
        </thead>
        {rows.map((row) => {
          const isOpen = expanded.has(row.palletId);
          const locations = row.currentLocations.filter((location) => location.cartons > 0);
          const availability = getAvailability(row);

          return (
            <tbody key={row.id} className="border-b border-outline-variant/40 last:border-b-0">
              <tr
                onClick={() => toggle(row.palletId)}
                aria-label={`Pallet ${row.palletId}${isOpen ? ", details expanded" : ", details collapsed"}`}
                className="cursor-pointer align-middle text-body-sm text-on-surface transition-colors hover:bg-background focus-within:bg-background"
              >
                <th scope="row">
                  <span className="block truncate font-mono text-label-sm font-semibold text-brand-navy" title={row.palletId}>
                    {shortenPalletId(row.palletId)}
                    <span className="sr-only">{row.palletId}</span>
                  </span>
                </th>
                <td data-align="right" data-numeric="" className="font-mono">{row.onHandCartons.toLocaleString()}</td>
                <td className="hidden max-w-[320px] text-body-xs text-text-grey md:table-cell">
                  <span className="block truncate" title={locations.map((location) => `${location.label ?? "Unlabeled"} (${location.cartons})`).join(" · ")}>
                    {locations.length ? locations.map((location) => `${location.label ?? "Unlabeled"} (${location.cartons})`).join(" · ") : "No current location"}
                  </span>
                </td>
                <td>
                  <span className={`inline-flex max-w-full truncate rounded-full px-2 py-0.5 font-label text-label-xs font-semibold ${availabilityClass(availability)}`}>
                    {availability}
                  </span>
                  <span className="mt-0.5 block truncate font-mono text-mono-xs text-text-grey">
                    {row.availableCartons} available{row.reservedCartons > 0 ? ` · ${row.reservedCartons} reserved` : ""}
                  </span>
                </td>
                <td data-align="right">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                  aria-controls={`desktop-pallet-details-${row.id}`}
                    aria-label={`${isOpen ? "Collapse" : "Expand"} pallet ${row.palletId} details`}
                    className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-text-grey transition-colors hover:bg-surface-light-grey hover:text-brand-navy focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy"
                  >
                    <ChevronDown size={16} className={`transition-transform ${isOpen ? "rotate-180" : "-rotate-90"}`} aria-hidden="true" />
                  </button>
                </td>
              </tr>
              {isOpen && (
                <tr>
                  <td colSpan={5} className="!h-auto !p-0">
                    <PalletDetails row={row} events={events[row.palletId] ?? []} id={`desktop-pallet-details-${row.id}`} />
                  </td>
                </tr>
              )}
            </tbody>
          );
        })}
      </table>
      {total > pageSize && (
        <nav aria-label="Pallet monitoring pages" className="flex items-center justify-between border-t border-outline-variant/40 px-3 py-2">
          <p className="font-body text-body-xs text-text-grey">Page {page} of {Math.ceil(total / pageSize)}</p>
          <div className="flex gap-2">
            {page > 1 && <Link href={hrefFor({ page: page - 1 })} className="inline-flex min-h-9 items-center rounded-md border border-outline-variant px-3 font-label text-label-xs font-semibold text-on-surface focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">Previous</Link>}
            {page < Math.ceil(total / pageSize) && <Link href={hrefFor({ page: page + 1 })} className="inline-flex min-h-9 items-center rounded-md border border-outline-variant px-3 font-label text-label-xs font-semibold text-on-surface focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">Next</Link>}
          </div>
        </nav>
      )}
      </div>
      {total > pageSize && (
        <nav aria-label="Pallet monitoring pages" className="flex items-center justify-between gap-3 border-t border-outline-variant/40 px-3 py-3 md:hidden">
          <p className="font-body text-body-sm text-text-grey">Page {page} of {Math.ceil(total / pageSize)}</p>
          <div className="flex gap-2">
            {page > 1 && <Link href={hrefFor({ page: page - 1 })} className="inline-flex min-h-11 items-center rounded-lg border border-outline-variant px-3 font-label text-label-sm font-semibold text-on-surface focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">Previous</Link>}
            {page < Math.ceil(total / pageSize) && <Link href={hrefFor({ page: page + 1 })} className="inline-flex min-h-11 items-center rounded-lg border border-outline-variant px-3 font-label text-label-sm font-semibold text-on-surface focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">Next</Link>}
          </div>
        </nav>
      )}
    </div>
  );
}

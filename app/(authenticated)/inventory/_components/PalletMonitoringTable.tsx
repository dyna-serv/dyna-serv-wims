"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown } from "@/components/ui/icons";
import type { PalletEventRow, PalletMonitorRow } from "@/lib/db/queries/pallet-monitoring";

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
    .filter(([, value]) => value !== null && ["string", "number", "boolean"].includes(typeof value))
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
}: {
  rows: PalletMonitorRow[];
  events: Record<string, PalletEventRow[]>;
  total: number;
  page: number;
  pageSize: number;
  query: string;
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
      <div className="flex items-center justify-between gap-3 border-b border-outline-variant/40 px-3 py-2">
        <p className="font-label text-label-sm font-semibold text-on-surface">Original pallets</p>
        <p className="font-mono text-mono-xs text-text-grey">Showing {total ? (page - 1) * pageSize + 1 : 0}–{(page - 1) * pageSize + rows.length} of {total}</p>
      </div>
      <table className="w-full table-fixed border-collapse text-left">
        <caption className="sr-only">Pallet stock and location monitoring</caption>
        <thead className="bg-surface-light-grey/70">
          <tr className="border-b border-outline-variant/50 font-label text-label-xs font-semibold text-text-grey">
            <th scope="col" className="w-[38%] px-3 py-2 sm:w-[32%] md:w-[26%]">Pallet ID</th>
            <th scope="col" className="w-[18%] px-3 py-2 text-right md:w-[14%]">Cartons on hand</th>
            <th scope="col" className="hidden w-[24%] px-3 py-2 md:table-cell">Locations</th>
            <th scope="col" className="w-[29%] px-3 py-2 sm:w-[27%] md:w-[21%]">Availability</th>
            <th scope="col" className="w-11 px-1 py-2"><span className="sr-only">Expand pallet details</span></th>
          </tr>
        </thead>
        {rows.map((row) => {
          const isOpen = expanded.has(row.palletId);
          const palletEvents = events[row.palletId] ?? [];
          const locations = row.currentLocations.filter((location) => location.cartons > 0);
          const availability = row.onHandCartons <= 0
            ? "No stock"
            : row.availableCartons <= 0 && row.reservedCartons > 0
              ? "Reserved"
              : row.availableCartons <= 0
                ? "Unavailable"
                : row.reservedCartons > 0
                  ? "Partly available"
                  : "Available";
          const availabilityClass = availability === "Available" || availability === "Partly available"
            ? "bg-status-available/10 text-status-available"
            : availability === "No stock"
              ? "bg-surface-light-grey text-text-grey"
              : "bg-status-pending/10 text-status-pending";

          return (
            <tbody key={row.id} className="border-b border-outline-variant/40 last:border-b-0">
              <tr
                onClick={() => toggle(row.palletId)}
                aria-label={`Pallet ${row.palletId}${isOpen ? ", details expanded" : ", details collapsed"}`}
                className="cursor-pointer align-middle text-body-sm text-on-surface transition-colors hover:bg-surface-light-grey/50 focus-within:bg-surface-light-grey/50"
              >
                <th scope="row" className="px-3 py-2 font-normal">
                  <span className="block truncate font-mono text-label-sm font-semibold text-brand-navy" title={row.palletId}>
                    {shortenPalletId(row.palletId)}
                    <span className="sr-only">{row.palletId}</span>
                  </span>
                </th>
                <td className="px-3 py-2 text-right font-mono tabular-nums">{row.onHandCartons.toLocaleString()}</td>
                <td className="hidden max-w-[280px] px-3 py-2 text-body-xs text-text-grey md:table-cell">
                  <span className="block truncate" title={locations.map((location) => `${location.label ?? "Unlabeled"} (${location.cartons})`).join(" · ")}>
                    {locations.length ? locations.map((location) => `${location.label ?? "Unlabeled"} (${location.cartons})`).join(" · ") : "No current location"}
                  </span>
                </td>
                <td className="px-3 py-2">
                  <span className={`inline-flex max-w-full truncate rounded-full px-2 py-0.5 font-label text-label-xs font-semibold ${availabilityClass}`}>
                    {availability}
                  </span>
                  <span className="mt-0.5 block truncate font-mono text-mono-xs text-text-grey">
                    {row.availableCartons} available{row.reservedCartons > 0 ? ` · ${row.reservedCartons} reserved` : ""}
                  </span>
                </td>
                <td className="px-1 py-2 text-right">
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
                  <td id={`pallet-details-${row.id}`} colSpan={5} className="bg-surface-light-grey/40 px-3 py-3 sm:px-4">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant/50 pb-2">
                      <p className="min-w-0 break-all font-mono text-label-sm font-semibold text-brand-navy">{row.palletId}</p>
                      <Link href={`/inventory/pallets/${encodeURIComponent(row.palletId)}`} className="inline-flex min-h-9 shrink-0 items-center rounded-md border border-outline-variant bg-surface-white px-3 font-label text-label-xs font-semibold text-brand-navy hover:bg-surface-light-grey focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">View Pallet QR</Link>
                    </div>
                    <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                      <section aria-labelledby={`contents-title-${row.id}`} className="min-w-0">
                        <h3 id={`contents-title-${row.id}`} className="font-label text-label-sm font-semibold text-on-surface">Items &amp; Lots</h3>
                        {row.contents.length ? (
                          <ul className="mt-1 divide-y divide-outline-variant/40">
                            {row.contents.map((content, index) => {
                              const allocations = row.locationAllocations.filter((allocation) => allocation.itemId === content.itemId && allocation.lotId === content.lotId);
                              return (
                                <li key={`${content.itemId}:${content.lotId}:${index}`} className="grid min-w-0 gap-x-3 gap-y-1 py-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                                  <div className="min-w-0">
                                    <p className="break-words font-label text-label-sm font-semibold text-on-surface">{content.itemName}</p>
                                    <p className="mt-0.5 break-all font-mono text-label-xs text-text-grey">{content.itemCode} · Lot {content.lotNumber}</p>
                                  </div>
                                  <p className="font-mono text-label-xs font-semibold tabular-nums text-on-surface sm:text-right">{content.cartons.toLocaleString()} cartons</p>
                                  <p className="min-w-0 break-words font-body text-body-xs text-text-grey sm:col-span-2">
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
                      <section aria-labelledby={`history-title-${row.id}`} className="min-w-0 border-t border-outline-variant/50 pt-3 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
                        <h3 id={`history-title-${row.id}`} className="font-label text-label-sm font-semibold text-on-surface">Movement history</h3>
                        {palletEvents.length ? (
                          <ol className="mt-1 max-h-56 space-y-0 overflow-y-auto">
                            {palletEvents.map((event, index) => {
                              const details = formatEventDetails(event.eventData);
                              return (
                                <li key={`${event.createdAt.toISOString()}:${event.eventType}:${index}`} className="relative border-l border-outline-variant py-2 pl-3 first:pt-1 last:pb-0">
                                  <span aria-hidden="true" className="absolute -left-[4px] top-[13px] h-2 w-2 rounded-full bg-brand-navy" />
                                  <p className="font-label text-label-xs font-semibold text-on-surface">{formatEventType(event.eventType)}</p>
                                  <p className="mt-0.5 font-body text-body-xs text-text-grey">
                                    <time dateTime={event.createdAt.toISOString()}>{event.createdAt.toLocaleString()}</time> · {event.actorName}
                                  </p>
                                  {details.length > 0 && <p className="mt-0.5 break-words font-body text-body-xs text-text-grey">{details.join(" · ")}</p>}
                                </li>
                              );
                            })}
                          </ol>
                        ) : <p className="mt-1 py-2 font-body text-body-xs text-text-grey">No recorded pallet movements.</p>}
                      </section>
                    </div>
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
            {page > 1 && <Link href={`/inventory?tab=pallet-monitoring&page=${page - 1}${query ? `&q=${encodeURIComponent(query)}` : ""}`} className="inline-flex min-h-9 items-center rounded-md border border-outline-variant px-3 font-label text-label-xs font-semibold text-on-surface focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">Previous</Link>}
            {page < Math.ceil(total / pageSize) && <Link href={`/inventory?tab=pallet-monitoring&page=${page + 1}${query ? `&q=${encodeURIComponent(query)}` : ""}`} className="inline-flex min-h-9 items-center rounded-md border border-outline-variant px-3 font-label text-label-xs font-semibold text-on-surface focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">Next</Link>}
          </div>
        </nav>
      )}
    </div>
  );
}

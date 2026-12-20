"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown } from "@/components/ui/icons";
import type { PalletEventRow, PalletMonitorRow } from "@/lib/db/queries/pallet-monitoring";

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
      <div className="rounded-lg border border-outline-variant/50 bg-surface-white px-4 py-8 text-center">
        <p className="font-body text-body-sm font-semibold text-on-surface">No pallets match this search.</p>
        <p className="mt-1 font-body text-body-xs text-text-grey">Stock without an original Pallet ID remains available in Stock View.</p>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-lg border border-outline-variant/50 bg-surface-white">
      <div className="flex items-center justify-between gap-3 border-b border-outline-variant/40 px-3 py-2">
        <p className="font-label text-label-sm font-semibold text-on-surface">Original pallets</p>
        <p className="font-mono text-mono-xs text-text-grey">Showing {total ? (page - 1) * pageSize + 1 : 0}–{(page - 1) * pageSize + rows.length} of {total}</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] border-collapse text-left">
          <caption className="sr-only">Pallet stock and location monitoring</caption>
          <thead className="bg-surface-light-grey/70">
            <tr className="border-b border-outline-variant/50 font-label text-label-xs font-semibold text-text-grey">
              <th scope="col" className="px-3 py-2">Pallet ID</th>
              <th scope="col" className="px-3 py-2 text-right">Cartons on hand</th>
              <th scope="col" className="px-3 py-2">Locations</th>
              <th scope="col" className="px-3 py-2">Availability</th>
              <th scope="col" className="px-3 py-2"><span className="sr-only">Details</span></th>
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
            return (
              <tbody key={row.id} className="border-b border-outline-variant/40 last:border-b-0">
                <tr className="align-middle text-body-sm text-on-surface">
                  <th scope="row" className="px-3 py-2 font-normal">
                    <span className="font-mono text-label-sm font-semibold text-brand-navy">{row.palletId}</span>
                  </th>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">{row.onHandCartons.toLocaleString()}</td>
                  <td className="max-w-[300px] px-3 py-2 text-body-xs text-text-grey">
                    {locations.length ? locations.map((location) => `${location.label ?? "Unlabeled"} (${location.cartons})`).join(" · ") : "No current location"}
                  </td>
                  <td className="px-3 py-2">
                    <span className={`inline-flex rounded-full px-2 py-0.5 font-label text-label-xs font-semibold ${availability === "Available" || availability === "Partly available" ? "bg-status-available/10 text-status-available" : availability === "No stock" ? "bg-surface-light-grey text-text-grey" : "bg-status-pending/10 text-status-pending"}`}>
                      {availability}
                    </span>
                    {row.availableCartons > 0 && <span className="ml-1.5 font-mono text-mono-xs text-text-grey">{row.availableCartons} available</span>}
                    {row.reservedCartons > 0 && <span className="ml-1.5 font-mono text-mono-xs text-text-grey">{row.reservedCartons} reserved</span>}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-controls={`pallet-details-${row.id}`}
                      onClick={() => toggle(row.palletId)}
                      className="inline-flex min-h-9 items-center gap-1 rounded-md px-2 font-label text-label-xs font-semibold text-brand-navy hover:bg-surface-light-grey focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy"
                    >
                      {isOpen ? "Hide" : "Details"}
                      <ChevronDown size={14} className={`transition-transform ${isOpen ? "rotate-180" : ""}`} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
                {isOpen && (
                  <tr>
                    <td id={`pallet-details-${row.id}`} colSpan={5} className="bg-surface-light-grey/40 px-3 py-3">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <p className="font-mono text-label-sm font-semibold text-brand-navy">{row.palletId}</p>
                        <Link href={`/inventory/pallets/${encodeURIComponent(row.palletId)}`} className="inline-flex min-h-9 items-center rounded-md border border-outline-variant bg-surface-white px-3 font-label text-label-xs font-semibold text-brand-navy focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">View Pallet QR</Link>
                      </div>
                      <div className="grid gap-4 md:grid-cols-2">
                        <section aria-labelledby={`contents-title-${row.id}`}>
                          <h3 id={`contents-title-${row.id}`} className="font-label text-label-sm font-semibold text-on-surface">Items and lots</h3>
                          {row.contents.length ? (
                            <ul className="mt-2 divide-y divide-outline-variant/40 rounded-md border border-outline-variant/40 bg-surface-white">
                              {row.contents.map((content, index) => (
                                <li key={`${content.itemId}:${content.lotId}:${index}`} className="px-2.5 py-2">
                                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                                    <span className="min-w-0 font-label text-label-sm font-semibold text-on-surface">
                                      <span className="font-mono">{content.itemCode}</span> · {content.itemName}
                                    </span>
                                    <span className="shrink-0 font-mono text-mono-xs text-on-surface">{content.cartons.toLocaleString()} cartons</span>
                                  </div>
                                  <p className="mt-0.5 font-body text-body-xs text-text-grey">Lot {content.lotNumber}</p>
                                  {row.locationAllocations.filter((allocation) => allocation.itemId === content.itemId && allocation.lotId === content.lotId).length > 0 && (
                                    <p className="mt-1 font-body text-body-xs text-text-grey">
                                      Locations: {row.locationAllocations
                                        .filter((allocation) => allocation.itemId === content.itemId && allocation.lotId === content.lotId)
                                        .map((allocation) => `${allocation.label ?? "Unlabeled"} (${allocation.cartons})`)
                                        .join(" · ")}
                                    </p>
                                  )}
                                </li>
                              ))}
                            </ul>
                          ) : <p className="mt-2 font-body text-body-xs text-text-grey">No cartons are currently on hand for this pallet.</p>}
                          {!row.contents.length && <p className="mt-3 font-body text-body-xs text-text-grey">No current location allocation.</p>}
                        </section>
                        <section aria-labelledby={`history-title-${row.id}`}>
                          <h3 id={`history-title-${row.id}`} className="font-label text-label-sm font-semibold text-on-surface">Movement history</h3>
                          {palletEvents.length ? (
                            <ol className="mt-2 max-h-56 space-y-1 overflow-y-auto rounded-md border border-outline-variant/40 bg-surface-white p-2.5">
                              {palletEvents.map((event, index) => {
                                const summary = Object.entries(event.eventData)
                                  .filter(([, value]) => value !== null && ["string", "number", "boolean"].includes(typeof value))
                                  .slice(0, 4)
                                  .map(([key, value]) => `${key}: ${String(value)}`)
                                  .join(" · ");
                                return (
                                  <li key={`${event.createdAt.toISOString()}:${event.eventType}:${index}`} className="border-b border-outline-variant/30 pb-1.5 last:border-0 last:pb-0">
                                    <p className="font-label text-label-xs font-semibold text-on-surface">{event.eventType.replaceAll("_", " ")}</p>
                                    <p className="font-body text-body-xs text-text-grey">
                                      <time dateTime={event.createdAt.toISOString()}>{event.createdAt.toLocaleString()}</time> · {event.actorName}
                                    </p>
                                    {summary && <p className="mt-0.5 break-words font-body text-body-xs text-text-grey">{summary}</p>}
                                  </li>
                                );
                              })}
                            </ol>
                          ) : <p className="mt-2 font-body text-body-xs text-text-grey">No recorded pallet movements.</p>}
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

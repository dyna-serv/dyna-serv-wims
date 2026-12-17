"use client";

import Link from "next/link";
import { useState } from "react";
import { Search } from "@/components/ui/icons";
import type { PalletMonitorResult } from "@/lib/db/queries/pallet-monitoring";

export function PalletMonitoringTab({ data, search = "" }: { data: PalletMonitorResult; search?: string }) {
  const [view, setView] = useState<"gallery" | "table">("gallery");
  return (
    <section className="mt-5 rounded-xl border border-outline-variant/40 bg-surface-white p-4 sm:p-6" aria-labelledby="pallet-monitoring-title">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h2 id="pallet-monitoring-title" className="font-heading text-headline-sm font-bold text-on-surface">Pallet Monitoring</h2>
          <p className="mt-1 font-body text-body-sm text-text-grey">Scan or search a pallet QR to review its received contents and current handling units.</p>
        </div>
        <form action="/inventory" method="get" role="search" className="flex w-full gap-2 md:max-w-xl">
          <input type="hidden" name="tab" value="pallet-monitoring" />
          <label className="sr-only" htmlFor="pallet-monitoring-search">Search pallet, item, lot, organization, WRR, location, or carton</label>
          <div className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-lg border border-outline-variant bg-surface-white px-3 focus-within:ring-2 focus-within:ring-brand-navy">
            <Search size={18} aria-hidden="true" className="shrink-0 text-text-grey" />
            <input id="pallet-monitoring-search" type="search" name="q" defaultValue={search} placeholder="Scan QR or search pallet, item, lot, location…" className="min-w-0 flex-1 bg-transparent font-body text-body-md text-on-surface outline-none placeholder:text-text-grey" />
          </div>
          <button type="submit" className="min-h-12 rounded-lg bg-brand-navy px-4 font-label text-label font-semibold text-surface-white focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2">Search</button>
        </form>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="font-body text-body-sm text-text-grey" role="status">{data.total.toLocaleString()} handling unit{data.total === 1 ? "" : "s"} found</p>
        <div className="inline-flex rounded-lg border border-outline-variant p-1" aria-label="Pallet view">
          <button type="button" aria-pressed={view === "gallery"} onClick={() => setView("gallery")} className={`min-h-10 rounded-md px-3 font-label text-label font-semibold ${view === "gallery" ? "bg-brand-navy text-surface-white" : "text-on-surface hover:bg-surface-light-grey"}`}>Gallery</button>
          <button type="button" aria-pressed={view === "table"} onClick={() => setView("table")} className={`min-h-10 rounded-md px-3 font-label text-label font-semibold ${view === "table" ? "bg-brand-navy text-surface-white" : "text-on-surface hover:bg-surface-light-grey"}`}>Table</button>
        </div>
      </div>
      {data.rows.length === 0 ? (
        <div className="mt-3 rounded-lg border border-dashed border-outline-variant p-6 text-center">
          <p className="font-label text-label font-semibold text-on-surface">{search ? "No matching pallets or handling units" : "No pallet records to show"}</p>
          <p className="mt-1 font-body text-body-sm text-text-grey">{search ? "Check the QR or search terms, then try again." : "Committed receiving pallets will appear here."}</p>
          {search && <Link href="/inventory?tab=pallet-monitoring" className="mt-3 inline-flex min-h-11 items-center font-label text-label font-semibold text-brand-navy underline">Clear search</Link>}
        </div>
      ) : (
        view === "gallery" ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {data.rows.map((row) => (
              <article key={row.id} className="min-w-0 rounded-xl border border-outline-variant/40 bg-surface-white p-4">
                <div className="flex min-w-0 items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link href={`/inventory/pallets/${encodeURIComponent(row.palletId)}`} className="break-all font-mono text-sm font-semibold text-brand-navy underline">{row.palletId}</Link>
                    <p className="mt-1 text-xs capitalize text-text-grey">{row.handlingUnitType} · {row.status}{row.wrrNumber ? ` · ${row.wrrNumber}` : ""}</p>
                  </div>
                  <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800">{row.onHandCartons} on hand</span>
                </div>
                <div className="mt-3 space-y-1 text-sm">
                  {row.contents.slice(0, 3).map((item) => <p key={`${item.itemId}-${item.lotId}`} className="break-words"><span className="font-semibold">{item.itemCode}</span><span className="text-text-grey"> · Lot {item.lotNumber} · {item.cartons} cartons</span></p>)}
                  {row.contents.length > 3 && <p className="text-xs text-text-grey">+{row.contents.length - 3} more item/lot lines</p>}
                </div>
                <div className="mt-3 border-t border-outline-variant/30 pt-3">
                  <p className="text-xs text-text-grey">{row.availableCartons} available · {row.reservedCartons} reserved</p>
                  {row.currentLocations.length > 0 && <ul className="mt-2 flex flex-wrap gap-1.5">{row.currentLocations.map((location) => <li key={location.id}><Link href={`/master-data/locations/${location.id}`} className="inline-flex min-h-8 items-center rounded-md bg-surface-light-grey px-2 font-mono text-xs text-brand-navy underline">{location.label ?? "Location"} · {location.cartons}</Link></li>)}</ul>}
                  {row.organizationName && <p className="mt-2 truncate text-xs text-text-grey">{row.organizationName}</p>}
                </div>
              </article>
            ))}
          </div>
        ) : <div className="mt-3 overflow-x-auto rounded-lg border border-outline-variant/40">
          <table className="w-full min-w-[880px] border-collapse text-left">
            <thead className="bg-surface-light-grey">
              <tr className="font-label text-label font-semibold text-on-surface">
                <th scope="col" className="px-4 py-3">Pallet / handling unit</th>
                <th scope="col" className="px-4 py-3">Contents</th>
                <th scope="col" className="px-4 py-3">Received</th>
                <th scope="col" className="px-4 py-3">Cartons</th>
                <th scope="col" className="px-4 py-3">Current location</th>
                <th scope="col" className="px-4 py-3">Organization</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/30">
              {data.rows.map((row) => (
                <tr key={row.id} className="align-top font-body text-body-sm text-on-surface">
                  <td className="px-4 py-3">
                    <Link href={`/inventory/pallets/${encodeURIComponent(row.palletId)}`} className="font-mono font-semibold text-brand-navy underline focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">
                      {row.palletId}
                    </Link>
                    <p className="mt-1 text-body-xs capitalize text-text-grey">{row.handlingUnitType} · {row.status}</p>
                    {row.wrrNumber && <p className="mt-1 text-body-xs text-text-grey">{row.wrrNumber}</p>}
                  </td>
                  <td className="max-w-72 px-4 py-3">
                    {row.contents.length === 0 ? <span className="text-text-grey">No current carton manifest</span> : row.contents.map((item) => (
                      <div key={`${item.itemId}-${item.lotId}`} className="mb-1 last:mb-0">
                        <span className="font-semibold">{item.itemCode}</span><span className="text-text-grey"> · Lot {item.lotNumber} · {item.cartons} cartons</span>
                      </div>
                    ))}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">{row.receivedAt.toLocaleDateString()}</td>
                  <td className="px-4 py-3">
                    <span className="font-semibold">{row.onHandCartons}</span><span className="text-text-grey"> on hand</span>
                    <p className="mt-1 text-body-xs text-text-grey">{row.availableCartons} available · {row.reservedCartons} reserved</p>
                    {row.handlingUnitType === "pallet" && <p className="mt-1 text-body-xs text-text-grey">{row.originalCartons} received</p>}
                  </td>
                  <td className="px-4 py-3">
                    {row.currentLocations.length === 0 ? <span className="text-text-grey">No current stock</span> : row.currentLocations.map((location) => (
                      <Link key={location.id} href={`/master-data/locations/${location.id}`} className="mb-1 block font-mono text-brand-navy underline last:mb-0">
                        {location.label ?? "Unlabeled location"} · {location.cartons}
                      </Link>
                    ))}
                  </td>
                  <td className="px-4 py-3">{row.organizationName ?? <span className="text-text-grey">Not recorded</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

"use client";

import Link from "next/link";
import { Search } from "@/components/ui/icons";
import type { PalletMonitorFilter, PalletMonitorResult, PalletMonitorSort } from "@/lib/db/queries/pallet-monitoring";

/** Pallet search, filters, summary, and paging embedded in Stock View. */
export function PalletMonitoringControls({ data, search = "", page = 1, filter = "all", sort = "received-desc" }: {
  data: PalletMonitorResult;
  search?: string;
  page?: number;
  filter?: string;
  sort?: string;
}) {
  const activeFilter: PalletMonitorFilter = filter === "with-stock" || filter === "split" || filter === "reserved" || filter === "inspection" ? filter : "all";
  const activeSort: PalletMonitorSort = sort === "received-asc" || sort === "pallet-asc" || sort === "cartons-desc" ? sort : "received-desc";
  const pageSize = 50;
  const pageCount = Math.max(1, Math.ceil(data.total / pageSize));
  const pageHref = (targetPage: number) => `/inventory?tab=stock-view&q=${encodeURIComponent(search)}&palletFilter=${activeFilter}&palletSort=${activeSort}&palletPage=${targetPage}`;

  return (
    <section className="rounded-xl border border-outline-variant/40 bg-surface-white p-3 shadow-elevation-1 sm:p-4" aria-labelledby="stock-pallet-overview-title">
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:items-end">
        <div className="min-w-0">
          <h2 id="stock-pallet-overview-title" className="font-heading text-headline-sm font-bold text-on-surface">Pallet overview</h2>
          <p className="mt-1 font-body text-body-sm text-text-grey">Each original receiving pallet appears once. Open a pallet to review its contents, locations, reservations, and movement history.</p>
        </div>
        <form action="/inventory" method="get" role="search" className="grid min-w-0 gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(12rem,1fr)_auto_auto_auto]">
          <input type="hidden" name="tab" value="stock-view" />
          <input type="hidden" name="palletPage" value="1" />
          <label className="sr-only" htmlFor="stock-pallet-search">Search Pallet ID, item, lot, organization, WRR, or location</label>
          <div className="flex min-h-12 min-w-0 items-center gap-2 rounded-lg border border-outline-variant bg-surface-white px-3 focus-within:ring-2 focus-within:ring-brand-navy sm:col-span-2 xl:col-span-1">
            <Search size={18} aria-hidden="true" className="shrink-0 text-text-grey" />
            <input id="stock-pallet-search" type="search" name="q" defaultValue={search} placeholder="Search item, lot, pallet, location…" className="min-w-0 flex-1 bg-transparent font-body text-body-md text-on-surface outline-none placeholder:text-text-grey" />
          </div>
          <label className="sr-only" htmlFor="stock-pallet-filter">Filter pallets</label>
          <select id="stock-pallet-filter" name="palletFilter" defaultValue={activeFilter} className="min-h-12 min-w-0 rounded-lg border border-outline-variant bg-surface-white px-3 font-body text-body-sm text-on-surface focus-visible:outline-2 focus-visible:outline-brand-navy">
            <option value="all">All pallets</option><option value="with-stock">With stock</option><option value="split">Split locations</option><option value="reserved">Reserved cartons</option><option value="inspection">Under inspection</option>
          </select>
          <label className="sr-only" htmlFor="stock-pallet-sort">Sort pallets</label>
          <select id="stock-pallet-sort" name="palletSort" defaultValue={activeSort} className="min-h-12 min-w-0 rounded-lg border border-outline-variant bg-surface-white px-3 font-body text-body-sm text-on-surface focus-visible:outline-2 focus-visible:outline-brand-navy">
            <option value="received-desc">Newest received</option><option value="received-asc">Oldest received</option><option value="pallet-asc">Pallet ID</option><option value="cartons-desc">Most cartons</option>
          </select>
          <button type="submit" className="min-h-12 rounded-lg bg-brand-navy px-4 font-label text-label font-semibold text-surface-white focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2">Apply</button>
        </form>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-2 xl:grid-cols-4">
        <Metric label="Original pallets" value={data.summary.originalPallets} />
        <Metric label="Cartons on hand" value={data.summary.cartonsOnHand} />
        <Metric label="Split pallets" value={data.summary.splitPallets} />
        <Metric label="Pallets with reservations" value={data.summary.reservedPallets} />
      </dl>

      <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3" aria-label="Original receiving pallets">
        {data.rows.map((pallet) => <article key={pallet.id} className="min-w-0 rounded-xl border border-outline-variant/50 bg-surface-white p-3">
          <Link href={`/inventory/pallets/${encodeURIComponent(pallet.palletId)}`} className="break-all font-mono text-base font-bold text-brand-navy underline focus-visible:outline-2 focus-visible:outline-brand-navy">{pallet.palletId}</Link>
          <p className="mt-1 text-sm text-text-grey">{pallet.wrrNumber ?? "Receiving reference not recorded"}{pallet.organizationName ? ` · ${pallet.organizationName}` : ""}</p>
          <p className="mt-2 text-sm font-semibold text-on-surface">{pallet.onHandCartons} cartons on hand · {pallet.availableCartons} available · {pallet.reservedCartons} reserved</p>
          <div className="mt-2 space-y-1 border-t border-outline-variant/30 pt-2 text-sm">
            {pallet.contents.map((content) => <p key={`${content.itemId}-${content.lotId}`}>{content.itemCode} · Lot {content.lotNumber} · {content.cartons} cartons</p>)}
            {pallet.currentLocations.length > 0
              ? <p className="font-semibold text-brand-navy">{pallet.currentLocations.length > 1 ? "Split locations" : "Location"}: {pallet.currentLocations.map((location) => `${location.label ?? "Unlabeled"} (${location.cartons})`).join(" · ")}</p>
              : <p className="text-text-grey">No cartons currently stored</p>}
          </div>
        </article>)}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant/30 pt-3">
        <p className="font-body text-body-sm text-text-grey" role="status">
          {data.total === 0 ? "No matching original pallets" : `Showing ${Math.min((page - 1) * pageSize + 1, data.total)}–${Math.min(page * pageSize, data.total)} of ${data.total.toLocaleString()} original pallets`}
        </p>
        {search && <Link href={`/inventory?tab=stock-view&palletFilter=${activeFilter}&palletSort=${activeSort}`} className="inline-flex min-h-11 items-center font-label text-label font-semibold text-brand-navy underline">Clear search</Link>}
        {data.total > 0 && <nav className="flex items-center gap-2" aria-label="Pallet overview pages">
          <span className="mr-1 font-body text-body-xs text-text-grey">Page {page} of {pageCount}</span>
          {page > 1 && <Link scroll={false} href={pageHref(page - 1)} className="inline-flex min-h-11 items-center rounded-lg border border-outline-variant px-3 font-label text-label font-semibold text-brand-navy">Previous</Link>}
          {page < pageCount && <Link scroll={false} href={pageHref(page + 1)} className="inline-flex min-h-11 items-center rounded-lg border border-outline-variant px-3 font-label text-label font-semibold text-brand-navy">Next</Link>}
        </nav>}
      </div>
      <p className="mt-1 font-body text-body-xs text-text-grey">Pallets without a recorded original Pallet ID remain in the lot balances below.</p>
    </section>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return <div className="rounded-lg border border-outline-variant/40 bg-surface-light-grey p-3"><dt className="font-body text-body-xs text-text-grey">{label}</dt><dd className="mt-1 font-heading text-headline-sm font-bold tabular-nums text-on-surface">{value.toLocaleString()}</dd></div>;
}

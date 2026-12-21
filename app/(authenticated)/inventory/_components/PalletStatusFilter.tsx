"use client";

import { FilterPopover } from "@/components/ui/FilterPopover";
import type { PalletMonitorFilter, PalletMonitorSort } from "@/lib/db/queries/pallet-monitoring";

export function PalletStatusFilter({
  query,
  filter,
  sort,
  pageSize,
}: {
  query: string;
  filter: PalletMonitorFilter;
  sort: PalletMonitorSort;
  pageSize: number;
}) {
  const clearAll = () => {
    const params = new URLSearchParams({ tab: "pallet-monitoring" });
    if (sort !== "pallet-asc") params.set("sort", sort);
    if (pageSize !== 10) params.set("size", String(pageSize));
    window.location.assign(`/inventory?${params.toString()}`);
  };

  return (
    <FilterPopover activeCount={Number(filter !== "all") + Number(Boolean(query)) + Number(sort !== "pallet-asc")} onClear={filter !== "all" || query || sort !== "pallet-asc" ? clearAll : undefined}>
      <form action="/inventory" method="get" className="space-y-3">
        <input type="hidden" name="tab" value="pallet-monitoring" />
        {query && <input type="hidden" name="q" value={query} />}
        {sort !== "pallet-asc" && <input type="hidden" name="sort" value={sort} />}
        {pageSize !== 10 && <input type="hidden" name="size" value={pageSize} />}
        <label className="block font-label text-label-sm font-semibold text-on-surface">
          Pallet status
          <select name="filter" defaultValue={filter} className="mt-1 block min-h-11 w-full rounded-lg border border-border bg-surface px-3 font-body text-body-sm font-normal text-on-surface focus:border-primary focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/30">
            <option value="all">All pallets</option>
            <option value="available">Available</option>
            <option value="partially-dispatched">Partially dispatched</option>
          </select>
        </label>
        <label className="block font-label text-label-sm font-semibold text-on-surface">
          Sort by
          <select name="sort" defaultValue={sort} className="mt-1 block min-h-11 w-full rounded-lg border border-border bg-surface px-3 font-body text-body-sm font-normal text-on-surface focus:border-primary focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/30">
            <option value="pallet-asc">Pallet ID (A–Z)</option>
            <option value="pallet-desc">Pallet ID (Z–A)</option>
            <option value="cartons-desc">Most cartons</option>
            <option value="cartons-asc">Fewest cartons</option>
            <option value="received-desc">Newest first</option>
            <option value="received-asc">Oldest first</option>
          </select>
        </label>
        <button type="submit" className="min-h-11 w-full rounded-lg bg-brand-navy px-4 font-label text-label-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy">Apply filters</button>
      </form>
    </FilterPopover>
  );
}

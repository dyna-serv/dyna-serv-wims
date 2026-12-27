"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AutosuggestSearchInput } from "@/components/ui/AutosuggestSearchInput";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";

type CountLocation = {
  id: string;
  label: string | null;
  zone: string;
  rack: string | null;
  level: string | null;
  position: string | null;
  stockLineCount: number;
  activeSessionCount: number;
  activeSessionId: string | null;
  activePalletCount: number;
  recordedCartons: number;
  lastCountAt: Date | null;
};
type FormAction = (formData: FormData) => void | Promise<void>;

export function LocationCountSelector({ locations, createAction }: { locations: CountLocation[]; createAction: FormAction }) {
  const { formatDateTime } = useFormatSettings();
  const [query, setQuery] = useState("");
  const [zone, setZone] = useState("all");
  const [countState, setCountState] = useState<"ready" | "active" | "all">("ready");
  const zones = useMemo(() => [...new Set(locations.map((location) => location.zone).filter(Boolean))].sort(), [locations]);
  const filteredLocations = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return locations.filter((location) => {
      const matchesQuery = !normalized || `${location.label ?? ""} ${location.id} ${location.zone} ${location.rack ?? ""}`.toLowerCase().includes(normalized);
      const matchesZone = zone === "all" || location.zone === zone;
      const matchesState = countState === "all" || (countState === "ready" ? location.activeSessionCount === 0 : location.activeSessionCount > 0);
      return location.stockLineCount > 0 && matchesQuery && matchesZone && matchesState;
    });
  }, [countState, locations, query, zone]);
  const suggestions = filteredLocations.slice(0, 8).map((location) => ({ id: location.id, label: location.label ?? location.id, description: `Zone ${location.zone} · ${location.stockLineCount} item/lot balances` }));

  return (
    <section aria-labelledby="count-location-heading" className="mt-5 space-y-3">
      <h3 id="count-location-heading" className="font-heading text-title-sm font-bold text-on-surface">Locations with stock</h3>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_160px_190px]">
        <div>
          <label htmlFor="cycle-count-location-search" className="font-label text-label-sm font-semibold text-text-grey">Find a location</label>
          <AutosuggestSearchInput id="cycle-count-location-search" value={query} suggestions={suggestions} suggestionsLabel="Matching stocked locations" emptySuggestionsText="No stocked locations match these filters." onSearch={setQuery} onSuggestionSelect={(suggestion) => setQuery(suggestion.label)} placeholder="Search location code or zone" containerClassName="mt-1" inputClassName="h-11 w-full rounded-lg border border-outline-variant bg-surface-white pl-10 pr-10 font-body text-body-sm text-on-surface outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy" />
        </div>
        <div><label htmlFor="cycle-count-zone" className="font-label text-label-sm font-semibold text-text-grey">Zone</label><SearchableSelect id="cycle-count-zone" value={zone} onChange={(event) => setZone(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-surface-white px-3 font-body text-body-sm text-on-surface"><option value="all">All zones</option>{zones.map((value) => <option key={value} value={value}>Zone {value}</option>)}</SearchableSelect></div>
        <div><label htmlFor="cycle-count-state" className="font-label text-label-sm font-semibold text-text-grey">Count state</label><SearchableSelect id="cycle-count-state" value={countState} onChange={(event) => setCountState(event.target.value as typeof countState)} className="mt-1 h-11 w-full rounded-lg border border-outline-variant bg-surface-white px-3 font-body text-body-sm text-on-surface"><option value="ready">Ready to count</option><option value="active">Count in progress</option><option value="all">All locations</option></SearchableSelect></div>
      </div>
      <p className="font-body text-body-xs text-text-grey">Showing {filteredLocations.length} of {locations.length} stocked locations</p>
      <div className="overflow-x-auto rounded-xl border border-outline-variant bg-surface-white">
        <table className="w-full min-w-[720px] border-collapse text-left">
          <thead className="bg-surface-low text-text-grey"><tr className="font-label text-label-sm"><th scope="col" className="px-3 py-2">Location</th><th scope="col" className="px-3 py-2">Zone</th><th scope="col" className="px-3 py-2 text-right">Pallets</th><th scope="col" className="px-3 py-2 text-right">Recorded cartons</th><th scope="col" className="px-3 py-2">Last count</th><th scope="col" className="px-3 py-2 text-right">Action</th></tr></thead>
          <tbody className="divide-y divide-outline-variant/60">
            {filteredLocations.map((location) => <tr key={location.id} className="font-body text-body-sm text-on-surface">
              <th scope="row" className="px-3 py-3 font-mono font-semibold">{location.label ?? location.id}</th>
              <td className="px-3 py-3">{location.zone}</td>
              <td className="px-3 py-3 text-right font-mono">{location.activePalletCount}</td>
              <td className="px-3 py-3 text-right font-mono">{Number(location.recordedCartons).toLocaleString(undefined, { maximumFractionDigits: 2 })}</td>
              <td className="px-3 py-3 text-text-grey">{location.lastCountAt ? formatDateTime(location.lastCountAt) : "Never"}</td>
              <td className="px-3 py-3 text-right">{location.activeSessionId ? <Link href={`/inventory?tab=stock-count&count=${location.activeSessionId}`} className="inline-flex min-h-10 items-center rounded-lg border border-outline-variant px-3 font-label text-label-sm font-semibold text-brand-navy focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">View Session</Link> : <form action={createAction}><input type="hidden" name="locationId" value={location.id} /><button type="submit" className="inline-flex min-h-10 items-center rounded-lg bg-brand-navy px-3 font-label text-label-sm font-semibold text-surface-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">Start Count</button></form>}</td>
            </tr>)}
            {filteredLocations.length === 0 && <tr><td colSpan={6} className="px-4 py-8 text-center font-body text-body-sm text-text-grey">No stocked locations match these filters.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}

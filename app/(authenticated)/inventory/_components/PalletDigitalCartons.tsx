"use client";

import Link from "next/link";
import { useState } from "react";
import type { DigitalCartonRow } from "@/lib/db/queries/pallet-monitoring";

type Response = { rows: DigitalCartonRow[]; hasMore: boolean };

export function PalletDigitalCartons({ palletId, locationId }: { palletId: string; locationId: string }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [rows, setRows] = useState<DigitalCartonRow[]>([]);
  const [hasMore, setHasMore] = useState(false);

  async function loadMore(reset = false) {
    setLoading(true);
    setError(false);
    try {
      const offset = reset ? 0 : rows.length;
      const response = await fetch(`/api/inventory/pallets/${encodeURIComponent(palletId)}/cartons?locationId=${encodeURIComponent(locationId)}&offset=${offset}`, { cache: "no-store" });
      if (!response.ok) throw new Error("Request failed");
      const data = await response.json() as Response;
      setRows((current) => reset ? data.rows : [...current, ...data.rows]);
      setHasMore(data.hasMore);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && rows.length === 0 && !loading) void loadMore(true);
  }

  return <div className="mt-3 border-t border-outline-variant/30 pt-3">
    <button type="button" aria-expanded={open} onClick={toggle} className="inline-flex min-h-11 items-center rounded-md px-2 font-label text-label font-semibold text-brand-navy underline focus-visible:outline-2 focus-visible:outline-brand-navy">
      {open ? "Hide" : "View"} digital cartons
    </button>
    {open && <div className="mt-2" aria-live="polite">
      {loading && rows.length === 0 && <p className="font-body text-body-sm text-text-grey">Loading carton records…</p>}
      {error && <div role="alert" className="font-body text-body-sm text-status-error">Could not load digital cartons. <button type="button" onClick={() => void loadMore(rows.length === 0)} className="font-semibold underline">Try again</button></div>}
      {!loading && !error && rows.length === 0 && <p className="font-body text-body-sm text-text-grey">No current digital carton records at this location.</p>}
      {rows.length > 0 && <ul className="grid gap-2 sm:grid-cols-2">
        {rows.map((carton) => <li key={carton.cartonId} className="rounded-md bg-surface-light-grey p-2 text-body-xs">
          <Link href={`/inventory/cartons/${encodeURIComponent(carton.cartonId)}`} className="break-all font-mono font-semibold text-brand-navy underline">{carton.cartonId}</Link>
          <p className="mt-1 text-text-grey">{carton.itemCode} · Lot {carton.lotNumber} · {carton.status}</p>
          <p className="text-text-grey">{carton.locationLabel ?? "Unlabeled location"}{carton.currentHandlingUnit ? ` · ${carton.currentHandlingUnit}` : " · No current handling unit"}</p>
        </li>)}
      </ul>}
      {hasMore && <button type="button" disabled={loading} onClick={() => void loadMore()} className="mt-2 inline-flex min-h-11 items-center rounded-md border border-outline-variant px-3 font-label text-label font-semibold text-brand-navy disabled:opacity-60">{loading ? "Loading…" : "Load more cartons"}</button>}
    </div>}
  </div>;
}

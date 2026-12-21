"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Camera, X } from "@/components/ui/icons";
import { MobileQRScanner } from "@/components/barcode/MobileQRScanner";
import type { PalletMonitorRow } from "@/lib/db/queries/pallet-monitoring";

type LookupResult =
  | { ok: true; pallet: PalletMonitorRow }
  | { ok: false; reason: "invalid_scan" | "forbidden" | "not_found" | "lookup_failed" };

export function PalletScanLookup({ lookup }: { lookup: (palletId: string) => Promise<LookupResult> }) {
  const [query, setQuery] = useState("");
  const [cameraOpen, setCameraOpen] = useState(false);
  const [result, setResult] = useState<LookupResult | null>(null);
  const [isPending, startTransition] = useTransition();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (result?.ok && dialog && !dialog.open) dialog.showModal();
  }, [result]);

  function handleLookup(value: string) {
    setCameraOpen(false);
    setQuery(value);
    startTransition(() => {
      void lookup(value).then(setResult).catch(() => setResult({ ok: false, reason: "lookup_failed" }));
    });
  }

  function closeDetails() {
    dialogRef.current?.close();
    setResult(null);
  }

  const errorMessage = result && !result.ok
    ? result.reason === "not_found" ? "No active Pallet ID matches that scan. Check the label or search by Pallet ID."
      : result.reason === "forbidden" ? "Your account cannot view pallet inventory. Ask a supervisor for access."
        : result.reason === "invalid_scan" ? "Scan a Pallet ID label or enter its Pallet ID."
          : "Pallet details could not be loaded. Check your connection and try again."
    : null;

  return (
    <section aria-label="Scan pallet" className="border-b border-slate-200/70 bg-surface-white p-3 sm:p-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <label htmlFor="pallet-scan-lookup" className="min-w-0 flex-1 font-label text-label-sm font-semibold text-on-surface">
          Scan or enter a Pallet ID
          <input id="pallet-scan-lookup" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); handleLookup(query); } }} type="search" autoComplete="off" placeholder="Example: DSGC-PLT-20261220-000001" className="mt-1 block h-12 w-full rounded-xl border border-slate-300 bg-surface-white px-3 font-mono text-body-sm text-on-surface placeholder:font-body placeholder:text-text-grey focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy" />
        </label>
        <button type="button" disabled={isPending || !query.trim()} onClick={() => handleLookup(query)} className="inline-flex min-h-12 items-center justify-center rounded-xl bg-brand-navy px-4 font-label text-label-sm font-semibold text-surface-white disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2">
          {isPending ? "Loading pallet…" : "View pallet"}
        </button>
        <button type="button" aria-expanded={cameraOpen} aria-controls="pallet-camera-scan" onClick={() => setCameraOpen((open) => !open)} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-surface-white px-4 font-label text-label-sm font-semibold text-brand-navy hover:bg-slate-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">
          {cameraOpen ? <X aria-hidden="true" size={18} /> : <Camera aria-hidden="true" size={18} />}{cameraOpen ? "Close camera" : "Scan with camera"}
        </button>
      </div>
      {isPending && <p role="status" className="mt-2 font-body text-body-sm text-text-grey">Loading pallet manifest and current locations…</p>}
      {errorMessage && <p role="alert" className="mt-2 rounded-lg border border-rose-300 bg-rose-50 p-3 font-body text-body-sm text-rose-950">{errorMessage}</p>}
      {cameraOpen && <div id="pallet-camera-scan" className="mt-3 rounded-xl border border-slate-300 bg-slate-50 p-3"><p className="mb-2 font-label text-label-sm font-semibold text-on-surface">Scan the Pallet ID QR. Details open here without leaving Pallet Monitoring.</p><MobileQRScanner onScan={handleLookup} /></div>}

      {result?.ok && <dialog ref={dialogRef} aria-labelledby="pallet-scan-details-title" onClose={() => setResult(null)} onClick={(event) => { if (event.target === dialogRef.current) closeDetails(); }} className="m-0 h-full max-h-none w-full max-w-none bg-transparent p-0 text-on-surface backdrop:bg-slate-950/50 sm:m-auto sm:h-auto sm:max-h-[88vh] sm:max-w-2xl sm:overflow-visible sm:rounded-2xl">
        <section className="absolute inset-x-0 bottom-0 max-h-[92dvh] overflow-y-auto rounded-t-2xl border border-slate-200 bg-surface-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl sm:static sm:max-h-[88vh] sm:rounded-2xl sm:p-6" aria-label={`Details for pallet ${result.pallet.palletId}`}>
          <div className="mb-4 flex items-start justify-between gap-4">
            <div className="min-w-0"><p className="font-label text-label-sm font-semibold text-text-grey">PALLET DETAILS</p><h2 id="pallet-scan-details-title" className="mt-1 break-all font-mono text-title-md font-bold text-brand-navy">{result.pallet.palletId}</h2><p className="mt-1 font-body text-body-sm text-text-grey">Scanned Pallet ID · {result.pallet.status.replaceAll("_", " ")}</p></div>
            <button type="button" autoFocus onClick={closeDetails} aria-label="Close pallet details" className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full border border-slate-300 bg-white text-on-surface focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy"><X aria-hidden="true" size={20} /></button>
          </div>
          <dl className="grid grid-cols-3 gap-3 rounded-xl bg-slate-50 p-3 text-center"><div><dt className="font-body text-body-sm text-text-grey">On hand</dt><dd className="mt-1 font-mono text-title-sm font-bold">{result.pallet.onHandCartons}</dd></div><div><dt className="font-body text-body-sm text-text-grey">Available</dt><dd className="mt-1 font-mono text-title-sm font-bold">{result.pallet.availableCartons}</dd></div><div><dt className="font-body text-body-sm text-text-grey">Reserved</dt><dd className="mt-1 font-mono text-title-sm font-bold">{result.pallet.reservedCartons}</dd></div></dl>
          <section className="mt-5" aria-labelledby="pallet-scan-manifest-heading"><h3 id="pallet-scan-manifest-heading" className="font-heading text-title-sm font-bold">Item and lot manifest</h3>{result.pallet.contents.length === 0 ? <p className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-3 font-body text-body-sm text-amber-950">No current item/lot quantities are recorded for this pallet.</p> : <ul className="mt-2 divide-y divide-slate-200">{result.pallet.contents.map((content, index) => <li key={`${content.itemId}-${content.lotId}-${index}`} className="py-3 first:pt-0"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="break-words font-mono font-semibold text-on-surface">{content.itemCode}</p><p className="mt-1 font-body text-body-sm text-text-grey">{content.itemName} · Lot {content.lotNumber}</p></div><p className="shrink-0 font-mono font-semibold">{content.cartons} cartons</p></div></li>)}</ul>}</section>
          <section className="mt-4" aria-labelledby="pallet-scan-location-heading"><h3 id="pallet-scan-location-heading" className="font-heading text-title-sm font-bold">Current locations</h3>{result.pallet.currentLocations.length === 0 ? <p className="mt-2 font-body text-body-sm text-text-grey">No current location allocation.</p> : <ul className="mt-2 space-y-2">{result.pallet.currentLocations.map((location) => <li key={location.id} className="flex justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2"><span className="break-words font-body text-body-sm font-semibold">{location.label ?? "Unlabelled location"}</span><span className="shrink-0 font-mono text-body-sm">{location.cartons} cartons</span></li>)}</ul>}</section>
          <div className="mt-6 grid gap-2 sm:grid-cols-2"><button type="button" onClick={closeDetails} className="min-h-12 rounded-xl border border-slate-300 bg-surface-white px-4 font-label text-label-sm font-semibold text-on-surface">Close</button><Link href={`/inventory/pallets/${encodeURIComponent(result.pallet.palletId)}`} className="inline-flex min-h-12 items-center justify-center rounded-xl bg-brand-navy px-4 font-label text-label-sm font-semibold text-surface-white focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2">Open full inventory history</Link></div>
        </section>
      </dialog>}
    </section>
  );
}

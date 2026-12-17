"use client";

import { useEffect, useMemo, useState } from "react";
import QRCode from "react-qr-code";

export type MigrationPalletizationRow = {
  lotId: string;
  itemCode: string;
  lotNumber: string;
  locationLabel: string;
  cartons: number;
  quantity: number;
  spq: number;
};

export function MigrationPalletizationPanel({
  batchId,
  rows,
  palletIds,
  complete,
  blockedReason,
  clientRequestId,
  commit,
}: {
  batchId: string;
  rows: MigrationPalletizationRow[];
  palletIds: string[];
  complete: boolean;
  blockedReason?: string;
  clientRequestId: string;
  commit: (formData: FormData) => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [printingId, setPrintingId] = useState<string | null>(null);
  useEffect(() => {
    if (!printingId) return;
    const timer = window.setTimeout(() => window.print(), 100);
    const clear = () => setPrintingId(null);
    window.addEventListener("afterprint", clear, { once: true });
    return () => { window.clearTimeout(timer); window.removeEventListener("afterprint", clear); };
  }, [printingId]);
  const groups = useMemo(() => {
    const byLocation = new Map<string, MigrationPalletizationRow[]>();
    for (const row of rows) {
      const group = byLocation.get(row.locationLabel) ?? [];
      group.push(row);
      byLocation.set(row.locationLabel, group);
    }
    return [...byLocation.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [rows]);

  return (
    <section className="mt-8 rounded-2xl border border-outline-variant bg-surface-white p-4 text-on-surface shadow-elevation-1 sm:p-6" aria-labelledby="migration-palletization-title">
      <style>{`
        @page { size: 50mm 50mm; margin: 0; }
        @media print {
          html, body { width: 50mm !important; min-width: 50mm !important; margin: 0 !important; padding: 0 !important; }
          body * { visibility: hidden !important; }
          [data-migration-pallet-label], [data-migration-pallet-label] * { visibility: visible !important; }
          [data-migration-pallet-label] { position: fixed !important; inset: 0 auto auto 0 !important; width: 50mm !important; height: 50mm !important; max-width: 50mm !important; max-height: 50mm !important; box-sizing: border-box !important; margin: 0 !important; padding: 2mm !important; overflow: hidden !important; border: 0 !important; display: flex !important; flex-direction: column !important; align-items: center !important; justify-content: center !important; background: white !important; color: black !important; }
          [data-migration-pallet-label] svg { width: 36mm !important; height: 36mm !important; }
          .migration-pallet-label-screen { display: none !important; }
        }
      `}</style>
      <div className="migration-pallet-label-screen">
        <h2 id="migration-palletization-title" className="font-heading text-title-lg font-bold">Build pallets for imported stock</h2>
        <p className="mt-2 max-w-3xl text-body-sm text-text-grey">This import records aggregate stock by lot and location. It is not pickable until the physical pallets are confirmed and each pallet receives its Pallet ID.</p>
        {!complete ? (
          <>
            {blockedReason && <p role="alert" className="mt-4 rounded-xl border border-error/40 bg-error/5 p-4 text-body-sm font-semibold text-error">{blockedReason}</p>}
            <p className="mt-4 font-label text-label font-bold">Pallet plan · {groups.length} pallet{groups.length === 1 ? "" : "s"}</p>
            <div className="mt-3 space-y-3">
              {groups.map(([location, entries]) => (
                <article key={location} className="rounded-xl border border-outline-variant/70 p-4">
                  <h3 className="font-label text-label font-bold">{location}</h3>
                  <p className="mt-1 text-body-xs text-text-grey">One mixed pallet for this storage location</p>
                  <ul className="mt-3 divide-y divide-outline-variant/50">
                    {entries.map((row, index) => <li key={`${row.lotId}-${index}`} className="flex flex-wrap justify-between gap-2 py-2 text-body-sm"><span><strong>{row.itemCode}</strong> · lot {row.lotNumber}</span><span className="font-mono">{row.cartons} cartons · {row.quantity.toLocaleString()} units</span></li>)}
                  </ul>
                </article>
              ))}
            </div>
            <form action={commit} className="mt-5 space-y-4">
              <input type="hidden" name="batchId" value={batchId} />
              <input type="hidden" name="clientRequestId" value={clientRequestId} />
              <label className="flex min-h-12 items-start gap-3 rounded-xl border border-outline-variant p-4 text-body-sm">
                <input type="checkbox" name="physicalContentsConfirmed" value="yes" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} disabled={Boolean(blockedReason)} className="mt-0.5 size-5 shrink-0 accent-brand-blue" />
                <span>I verified the physical pallet contents, lot quantities, and storage locations against this plan.</span>
              </label>
              <button type="submit" disabled={!confirmed || rows.length === 0 || Boolean(blockedReason)} className="min-h-12 w-full rounded-xl bg-brand-blue px-5 font-label text-label font-bold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto">Confirm pallet build and issue Pallet IDs</button>
            </form>
          </>
        ) : (
          <>
            <p role="status" className="mt-2 text-body-sm">Palletization is recorded. Print one 2 × 2 inch ID-only QR label for each pallet and attach it to the matching pallet.</p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {palletIds.map((id) => <article key={id} className="rounded-xl border border-outline-variant p-4">
                <h3 className="break-all font-mono text-body-sm font-bold">{id}</h3>
                <div data-migration-pallet-label={printingId === id ? "active" : undefined} className="mt-3 flex flex-col items-center gap-2 border border-black bg-white p-3 text-center text-black">
                  <QRCode value={id} size={160} level="M" fgColor="#000000" bgColor="#FFFFFF" aria-label={`QR code for Pallet ID ${id}`} />
                  <span className="break-all font-mono text-[10px] font-bold">{id}</span>
                </div>
                <button type="button" onClick={() => setPrintingId(id)} className="migration-pallet-label-screen mt-3 min-h-11 w-full rounded-lg border border-outline-variant px-4 font-label text-label font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue">Print this 2 × 2 inch Pallet ID label</button>
              </article>)}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

"use client";

import { useRef, useState } from "react";
import QRCode from "react-qr-code";
import { ReceivingCameraScanner } from "../../../_components/ReceivingCameraScanner";
import { normalisePalletId } from "@/lib/receiving/loop-rules";

type PlacementLine = { itemCode: string; itemName: string; lotNumber: string; locationLabel: string; cartonCount: number; quantity: number };

export function PalletQrScanInput({ palletId, initialValue = "", placementLines = [] }: { palletId: string; initialValue?: string; placementLines?: PlacementLine[] }) {
  const verified = normalisePalletId(initialValue) === normalisePalletId(palletId);
  const totalCartons = placementLines.reduce((total, line) => total + line.cartonCount, 0);
  const totalUnits = placementLines.reduce((total, line) => total + line.quantity, 0);
  const destinationCount = new Set(placementLines.map((line) => line.locationLabel)).size;
  const [value, setValue] = useState(initialValue);
  const [scanAttempted, setScanAttempted] = useState(Boolean(initialValue) && !verified);
  const inputRef = useRef<HTMLInputElement>(null);
  const locationTotals = [...placementLines.reduce((totals, line) => {
    const current = totals.get(line.locationLabel) ?? { cartons: 0, units: 0 };
    current.cartons += line.cartonCount;
    current.units += line.quantity;
    totals.set(line.locationLabel, current);
    return totals;
  }, new Map<string, { cartons: number; units: number }>())];

  function acceptScan(scanned: string) {
    setValue(normalisePalletId(scanned));
    setScanAttempted(true);
    window.setTimeout(() => inputRef.current?.form?.requestSubmit(), 0);
  }

  return (
    <section aria-labelledby="pallet-qr-heading" className="space-y-4 rounded-xl border border-outline-variant bg-surface-white p-4 sm:p-5">
      <header className="space-y-1">
        {verified ? (
          <h2 id="pallet-qr-heading" className="font-heading text-body-lg font-bold text-status-success-strong">
            Pallet verified
          </h2>
        ) : (
          <>
            <label id="pallet-qr-heading" htmlFor="scanned-pallet-id" className="block font-heading text-body-lg font-bold text-on-surface">Scan a Pallet ID</label>
            <p id="pallet-qr-help" className="font-body text-body-md text-text-grey">Scan any pallet in this WRR. The system will identify it and open the matching pallet automatically.</p>
          </>
        )}
        {verified && <p role="status" aria-live="polite" className="font-body text-body-md font-semibold text-status-success-strong">Pallet ID matched. Review the location totals below before confirming placement.</p>}
      </header>

      <section aria-label="Pallet details" className="rounded-lg border border-outline-variant/60 bg-background p-3 sm:p-4">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <div className="flex min-w-0 items-center gap-3">
            <figure aria-label={`Pallet QR for ${palletId}`} className="shrink-0 rounded-md border border-outline-variant/60 bg-white p-1.5">
              <QRCode value={palletId} size={104} level="M" />
              <figcaption className="mt-1 text-center font-label text-[10px] font-semibold uppercase tracking-wide text-text-grey">Pallet QR</figcaption>
            </figure>
            <div className="min-w-0">
              <p className="font-label text-body-sm font-semibold text-text-grey">Pallet ID</p>
              <p className="mt-0.5 break-all font-mono text-body-md font-bold leading-snug text-on-surface">{palletId}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 text-body-sm font-semibold text-on-surface" aria-label="Pallet totals">
            <span className="rounded-md border border-outline-variant/60 bg-surface-white px-2 py-1">{totalCartons} {totalCartons === 1 ? "carton" : "cartons"}</span>
            <span className="rounded-md border border-outline-variant/60 bg-surface-white px-2 py-1">{totalUnits.toLocaleString()} units</span>
            <span className="rounded-md border border-outline-variant/60 bg-surface-white px-2 py-1">{destinationCount} {destinationCount === 1 ? "location" : "locations"}</span>
          </div>
        </div>
        {locationTotals.length > 0 && <div className="mt-3 border-t border-outline-variant/40 pt-2">
          <h3 className="font-label text-body-sm font-semibold text-on-surface">Cartons by location</h3>
          <ul className="mt-1 grid gap-1 sm:grid-cols-2">
            {locationTotals.map(([location, totals]) => <li key={location} className="flex items-center justify-between gap-3 rounded-md bg-surface-white px-2 py-1.5 text-body-sm">
              <span className="font-semibold text-on-surface">{location}</span>
              <span className="font-mono text-on-surface">{totals.cartons} cartons · {totals.units.toLocaleString()} units</span>
            </li>)}
          </ul>
        </div>}
        {placementLines.length > 0 && <ul className="mt-2 divide-y divide-outline-variant/40 border-t border-outline-variant/40">
          {placementLines.map((line, index) => (
            <li key={`${line.itemName}-${line.lotNumber}-${line.locationLabel}-${index}`} className="grid gap-0.5 py-2 first:pt-2 last:pb-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
              <div className="min-w-0">
                <p className="break-words font-body text-body-sm font-semibold text-on-surface">{line.itemCode} · {line.itemName}</p>
                <p className="font-body text-body-sm text-text-grey">Lot {line.lotNumber} · {line.locationLabel}</p>
              </div>
              <p className="font-mono text-body-sm font-semibold text-on-surface">{line.cartonCount} {line.cartonCount === 1 ? "carton" : "cartons"} · {line.quantity.toLocaleString()} units</p>
            </li>
          ))}
        </ul>}
      </section>
      {!verified && <>
        <input
          id="scanned-pallet-id"
          ref={inputRef}
          name="scannedPalletId"
          aria-label="Pallet"
          type="text"
          autoFocus
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          required
          value={value}
          aria-describedby="pallet-qr-help pallet-qr-status"
          onChange={(event) => {
            setValue(event.target.value);
            setScanAttempted(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              setScanAttempted(true);
              event.currentTarget.form?.requestSubmit();
            }
          }}
          placeholder="Scan pallet QR"
          className="min-h-14 w-full rounded-lg border-2 border-outline-variant bg-surface-white px-3 font-mono text-body-md text-on-surface placeholder:text-text-grey focus:border-primary focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
        />
        <p id="pallet-qr-status" role="status" aria-live="polite" className="font-body text-body-md font-semibold text-text-grey">
          {scanAttempted
              ? "Checking the scanned Pallet ID…"
              : "Ready to identify the next pallet."}
        </p>
        <ReceivingCameraScanner onScanSubmitted={acceptScan} />
      </>}
    </section>
  );
}

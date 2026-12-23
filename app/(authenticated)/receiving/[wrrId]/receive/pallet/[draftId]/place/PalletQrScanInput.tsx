"use client";

import { useEffect, useRef, useState } from "react";
import { ReceivingCameraScanner } from "../../../_components/ReceivingCameraScanner";
import { normalisePalletId } from "@/lib/receiving/loop-rules";

type PlacementLine = { itemName: string; lotNumber: string; locationLabel: string; cartonCount: number };

export function PalletQrScanInput({ palletId, initialValue = "", batchOrdinal = 1, batchTotal = 1, placementLines = [], autoConfirm = false }: { palletId: string; initialValue?: string; batchOrdinal?: number; batchTotal?: number; placementLines?: PlacementLine[]; autoConfirm?: boolean }) {
  const verified = normalisePalletId(initialValue) === normalisePalletId(palletId);
  const [value, setValue] = useState(initialValue);
  const [scanAttempted, setScanAttempted] = useState(Boolean(initialValue) && !verified);
  const inputRef = useRef<HTMLInputElement>(null);
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!autoConfirm || !verified) return;
    const form = sectionRef.current?.closest("form");
    if (!form) return;
    const timer = window.setTimeout(() => form.requestSubmit(), 0);
    return () => window.clearTimeout(timer);
  }, [autoConfirm, verified]);

  function acceptScan(scanned: string) {
    setValue(normalisePalletId(scanned));
    setScanAttempted(true);
    window.setTimeout(() => inputRef.current?.form?.requestSubmit(), 0);
  }

  return (
    <section ref={sectionRef} aria-labelledby="pallet-qr-heading" className="space-y-4 rounded-xl border border-outline-variant bg-surface-white p-4 sm:p-5">
      <header className="space-y-1">
        {verified ? (
          <h2 id="pallet-qr-heading" className="font-heading text-body-lg font-bold text-status-success-strong">
            Pallet{batchTotal > 1 ? ` ${batchOrdinal} of ${batchTotal}` : ""} verified
          </h2>
        ) : (
          <>
            <label id="pallet-qr-heading" htmlFor="scanned-pallet-id" className="block font-heading text-body-lg font-bold text-on-surface">Scan any pallet QR to confirm.</label>
            <p id="pallet-qr-help" className="font-body text-body-md text-text-grey">Pallets can be scanned in any order.</p>
          </>
        )}
        {verified && <p role="status" aria-live="polite" className="font-body text-body-md font-semibold text-status-success-strong">Confirming the saved contents and locations…</p>}
      </header>

      <div className="rounded-lg border border-outline-variant/60 bg-background p-3 sm:p-4">
        <p className="font-label text-body-md font-semibold text-text-grey">Pallet ID</p>
        <p className="mt-1 break-all font-mono text-body-lg font-bold leading-snug text-on-surface">{palletId}</p>
      </div>

      {placementLines.length > 0 && (
        <details open={verified} className="rounded-lg border border-outline-variant/50 p-3 sm:p-4">
          <summary className="min-h-11 cursor-pointer font-heading text-body-md font-bold text-on-surface">
            Contents and destination ({placementLines.length})
          </summary>
          <ul className="divide-y divide-outline-variant/40">
            {placementLines.map((line, index) => (
              <li key={`${line.itemName}-${line.lotNumber}-${line.locationLabel}-${index}`} className="grid gap-1 py-2 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <div className="min-w-0">
                  <p className="break-words font-body text-body-md font-semibold text-on-surface">{line.itemName}</p>
                  <p className="font-body text-body-md text-text-grey">Lot {line.lotNumber} · {line.locationLabel}</p>
                </div>
                <p className="font-mono text-body-md font-semibold text-on-surface">{line.cartonCount} {line.cartonCount === 1 ? "carton" : "cartons"}</p>
              </li>
            ))}
          </ul>
        </details>
      )}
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
        <p id="pallet-qr-status" role="status" aria-live="polite" className={`font-body text-body-md font-semibold ${scanAttempted ? "text-error" : "text-text-grey"}`}>
          {scanAttempted
              ? normalisePalletId(value) === normalisePalletId(palletId)
              ? "Pallet QR matches. Checking verification…"
              : "This QR does not match the pallet shown above. Scan the correct pallet label."
            : "Waiting for this pallet's QR scan."}
        </p>
        <ReceivingCameraScanner onScanSubmitted={acceptScan} />
      </>}
    </section>
  );
}

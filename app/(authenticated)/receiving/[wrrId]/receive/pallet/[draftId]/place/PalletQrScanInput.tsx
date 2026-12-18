"use client";

import { useRef, useState } from "react";
import { ReceivingCameraScanner } from "../../../_components/ReceivingCameraScanner";
import { normalisePalletId } from "@/lib/receiving/loop-rules";

type PlacementLine = { itemName: string; lotNumber: string; locationLabel: string; cartonCount: number };

export function PalletQrScanInput({ palletId, initialValue = "", batchOrdinal = 1, batchTotal = 1, placementLines = [] }: { palletId: string; initialValue?: string; batchOrdinal?: number; batchTotal?: number; placementLines?: PlacementLine[] }) {
  const verified = normalisePalletId(initialValue) === normalisePalletId(palletId);
  const [value, setValue] = useState(initialValue);
  const [scanAttempted, setScanAttempted] = useState(Boolean(initialValue) && !verified);
  const inputRef = useRef<HTMLInputElement>(null);

  function acceptScan(scanned: string) {
    setValue(normalisePalletId(scanned));
    setScanAttempted(true);
    window.setTimeout(() => inputRef.current?.form?.requestSubmit(), 0);
  }

  return (
    <section aria-labelledby="pallet-qr-heading" className="space-y-2 rounded-xl border border-slate-300 bg-white p-4">
      {verified ? <>
        <h2 id="pallet-qr-heading" className="text-base font-bold text-emerald-800">
          Pallet{batchTotal > 1 ? ` ${batchOrdinal} of ${batchTotal}` : ""} verified
        </h2>
        <input type="hidden" name="scannedPalletId" value={palletId} />
      </> : <>
        <label id="pallet-qr-heading" htmlFor="scanned-pallet-id" className="block text-base font-semibold">
          Pallet{batchTotal > 1 ? ` ${batchOrdinal} of ${batchTotal}` : ""}
        </label>
        <p id="pallet-qr-help" className="text-base text-slate-700">
          Scan the QR label to verify this pallet.
        </p>
      </>}
      <section aria-label="Pallet information" className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Pallet ID</p>
          <p className="break-all font-mono text-2xl font-bold leading-tight text-slate-950 sm:text-3xl">{palletId}</p>
        </div>
        <ul className="divide-y divide-slate-200">
          {placementLines.map((line, index) => <li key={`${line.itemName}-${line.lotNumber}-${line.locationLabel}-${index}`} className="py-2 first:pt-0 last:pb-0">
            <p className="font-semibold text-slate-900">{line.itemName} · Lot {line.lotNumber}</p>
            <p className="text-sm text-slate-700">{line.locationLabel} · {line.cartonCount} {line.cartonCount === 1 ? "carton" : "cartons"}</p>
          </li>)}
        </ul>
      </section>
      {!verified && <>
        <input
          id="scanned-pallet-id"
          ref={inputRef}
          name="scannedPalletId"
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
          className="h-14 w-full rounded-lg border-2 border-slate-400 bg-white px-3 font-mono text-base focus:border-sky-900 focus:outline-none focus:ring-4 focus:ring-sky-900/20"
        />
        <p id="pallet-qr-status" role="status" aria-live="polite" className={`text-base font-semibold ${scanAttempted ? "text-rose-800" : "text-slate-700"}`}>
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

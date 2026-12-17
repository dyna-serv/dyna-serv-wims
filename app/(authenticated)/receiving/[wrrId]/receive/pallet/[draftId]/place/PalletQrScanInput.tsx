"use client";

import { useRef, useState } from "react";
import { ReceivingCameraScanner } from "../../../_components/ReceivingCameraScanner";

export function PalletQrScanInput({ palletId, initialValue = "", batchOrdinal = 1, batchTotal = 1, locationSummary = "" }: { palletId: string; initialValue?: string; batchOrdinal?: number; batchTotal?: number; locationSummary?: string }) {
  const verified = initialValue.trim() === palletId;
  const [value, setValue] = useState("");
  const [scanAttempted, setScanAttempted] = useState(Boolean(initialValue) && !verified);
  const inputRef = useRef<HTMLInputElement>(null);

  function acceptScan(scanned: string) {
    setValue(scanned.trim());
    setScanAttempted(true);
    window.setTimeout(() => inputRef.current?.form?.requestSubmit(), 0);
  }

  return (
    <section aria-labelledby="pallet-qr-heading" className="space-y-2 rounded-xl border border-slate-300 bg-white p-4">
      <label id="pallet-qr-heading" htmlFor="scanned-pallet-id" className="block text-base font-semibold">
        Verify this pallet QR{batchTotal > 1 ? ` · pallet ${batchOrdinal} of ${batchTotal}` : ""}
      </label>
      <p id="pallet-qr-help" className="text-base text-slate-700">
        Scan the QR label to verify this pallet.
      </p>
      {verified ? <input type="hidden" name="scannedPalletId" value={palletId} /> : <input
          id="scanned-pallet-id"
          ref={inputRef}
          name="scannedPalletId"
          type="text"
          autoFocus
          autoComplete="off"
          autoCapitalize="off"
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
        />}
      <p id="pallet-qr-status" role="status" aria-live="polite" className={`text-base font-semibold ${verified ? "text-emerald-800" : scanAttempted ? "text-rose-800" : "text-slate-700"}`}>
        {verified
          ? "Pallet QR verified. Review placement and confirm next."
          : scanAttempted
            ? "This QR does not match the pallet shown above. Scan the correct pallet label."
            : "Waiting for this pallet's QR scan."}
      </p>
      {verified && locationSummary && <p className="text-xs text-slate-600">{locationSummary}</p>}
      {!verified && <ReceivingCameraScanner onScanSubmitted={acceptScan} />}
    </section>
  );
}

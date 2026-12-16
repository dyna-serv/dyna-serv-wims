"use client";

import { useState } from "react";
import { ReceivingCameraScanner } from "../../../_components/ReceivingCameraScanner";

export function PalletQrScanInput({ palletId, initialValue = "", batchOrdinal = 1, batchTotal = 1 }: { palletId: string; initialValue?: string; batchOrdinal?: number; batchTotal?: number }) {
  const [value, setValue] = useState(initialValue);
  const [scanAttempted, setScanAttempted] = useState(Boolean(initialValue));
  const verified = value.trim() === palletId;

  function acceptScan(scanned: string) {
    setValue(scanned.trim());
    setScanAttempted(true);
  }

  return (
    <section aria-labelledby="pallet-qr-heading" className="space-y-2 rounded-xl border border-slate-300 bg-white p-4">
      <label id="pallet-qr-heading" htmlFor="scanned-pallet-id" className="block text-base font-semibold">
        1. Scan this pallet QR{batchTotal > 1 ? ` · pallet ${batchOrdinal} of ${batchTotal}` : ""}
      </label>
      <p id="pallet-qr-help" className="text-base text-slate-700">
        Scan the label printed in the previous step with a handheld scanner, use the camera, or enter its Pallet ID.
      </p>
      <input
        id="scanned-pallet-id"
        name="scannedPalletId"
        type="text"
        autoFocus
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        required
        value={value}
        aria-describedby="pallet-qr-help pallet-qr-status"
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            setScanAttempted(true);
          }
        }}
        placeholder="Scan pallet QR"
        className="h-14 w-full rounded-lg border-2 border-slate-400 bg-white px-3 font-mono text-base focus:border-sky-900 focus:outline-none focus:ring-4 focus:ring-sky-900/20"
      />
      <p id="pallet-qr-status" role="status" aria-live="polite" className={`text-base font-semibold ${verified ? "text-emerald-800" : scanAttempted ? "text-rose-800" : "text-slate-700"}`}>
        {verified
          ? "Pallet QR verified. Review placement and confirm next."
          : scanAttempted
            ? "This QR does not match the pallet shown above. Scan the correct pallet label."
            : "The saved location cannot be confirmed until this pallet QR is verified."}
      </p>
      <ReceivingCameraScanner onScanSubmitted={acceptScan} />
    </section>
  );
}

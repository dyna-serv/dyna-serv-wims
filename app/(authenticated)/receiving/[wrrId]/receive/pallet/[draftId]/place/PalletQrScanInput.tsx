"use client";

import { useRef, useState } from "react";
import { ReceivingCameraScanner } from "../../../_components/ReceivingCameraScanner";
import { normalisePalletId } from "@/lib/receiving/loop-rules";

export function PalletQrScanInput({ palletId, initialValue = "", isVerified }: { palletId: string; initialValue?: string; isVerified?: boolean }) {
  const verified = isVerified ?? (normalisePalletId(initialValue) === normalisePalletId(palletId));
  const [value, setValue] = useState(initialValue);
  const [scanAttempted, setScanAttempted] = useState(Boolean(initialValue) && !verified);
  const inputRef = useRef<HTMLInputElement>(null);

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
        {verified && <p role="status" aria-live="polite" className="font-body text-body-md font-semibold text-status-success-strong">All required location-label scans are recorded. Review the message below and retry placement.</p>}
      </header>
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

"use client";

import { useState, useTransition } from "react";
import { Camera, X } from "@/components/ui/icons";
import { MobileQRScanner } from "@/components/barcode/MobileQRScanner";

type LookupResult =
  | { ok: true; palletId: string; locationLabel: string | null; lineIds: string[] }
  | { ok: false; reason: string; locations?: string[]; palletId?: string };

export function StockCountPalletIdentifier({ sessionId, expectedPallets, lookup }: {
  sessionId: string;
  expectedPallets: string[];
  lookup: (sessionId: string, palletId: string) => Promise<LookupResult>;
}) {
  const [value, setValue] = useState("");
  const [message, setMessage] = useState<LookupResult | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  function identify(raw: string) {
    const code = raw.trim();
    setValue(code);
    if (!code) return;
    startTransition(() => {
      void lookup(sessionId, code).then((result) => {
        setMessage(result);
        if (result.ok) document.getElementById(`count-pallet-${CSS.escape(result.palletId)}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      }).catch(() => setMessage({ ok: false, reason: "lookup_failed" }));
    });
  }
  const statusText = !message ? null : message.ok
    ? `${message.palletId} is assigned to ${message.locationLabel ?? "this location"}. Review its item/lot lines below.`
    : message.reason === "location_mismatch" ? `${message.palletId ?? value} is not assigned to this count location${message.locations?.length ? `; current location: ${message.locations.join(", ")}` : "."} Select the matching location session before counting it.`
      : message.reason === "unidentified_pallet" ? `${message.palletId ?? value} is at this location but was not in the count snapshot. Do not add it as stock; ask a supervisor to review the pallet record.`
        : message.reason === "duplicate" ? `${message.palletId ?? value} was already identified in this session. Continue its lines below; the pallet will not be added twice.`
        : message.reason === "not_found" ? "No active pallet matches that Pallet ID. Check the label and try again."
          : message.reason === "forbidden" ? "Your account cannot identify pallets for this count. Ask a supervisor for access."
            : message.reason === "session_unavailable" ? "This count is no longer open for pallet identification. Refresh the session."
              : "The pallet could not be identified. Check the Pallet ID and try again.";

  return <section aria-label="Identify pallet" className="rounded-xl border border-outline-variant bg-surface-white p-3 sm:p-4">
    <div className="flex flex-wrap items-end gap-2">
      <label htmlFor="stock-count-pallet-id" className="min-w-0 flex-1 font-label text-label-sm font-semibold text-text-grey">Pallet ID or QR value
        <input id="stock-count-pallet-id" value={value} onChange={(event) => setValue(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); identify(value); } }} autoComplete="off" className="mt-1 h-11 w-full rounded-lg border border-outline-variant px-3 font-mono text-body-sm text-on-surface focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy" placeholder="Enter or scan a Pallet ID" />
      </label>
      <button type="button" disabled={pending || !value.trim()} onClick={() => identify(value)} className="min-h-11 rounded-lg bg-brand-navy px-4 font-label text-label-sm font-semibold text-surface-white disabled:opacity-50">{pending ? "Checking…" : "Find pallet"}</button>
      <button type="button" aria-expanded={cameraOpen} aria-controls="stock-count-camera" onClick={() => setCameraOpen((open) => !open)} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-outline-variant px-3 font-label text-label-sm font-semibold text-brand-navy">{cameraOpen ? <X size={18} aria-hidden="true" /> : <Camera size={18} aria-hidden="true" />}{cameraOpen ? "Close camera" : "Camera scan"}</button>
    </div>
    <p className="mt-2 font-body text-body-xs text-text-grey">{expectedPallets.length} pallet{expectedPallets.length === 1 ? "" : "s"} expected at this location.</p>
    {cameraOpen && <div id="stock-count-camera" className="mt-3 rounded-lg border border-outline-variant bg-surface-low p-3"><MobileQRScanner onScan={(code) => { setCameraOpen(false); identify(code); }} /></div>}
    {statusText && <p role={message?.ok ? "status" : "alert"} aria-live="polite" className={`mt-3 rounded-lg border px-3 py-2 font-body text-body-sm ${message?.ok ? "border-status-available/30 bg-status-available/10 text-status-available" : "border-status-held/30 bg-status-held/10 text-status-held"}`}>{statusText}</p>}
  </section>;
}

"use client";

import { useActionState, useRef, useState } from "react";
import { Barcode, Camera, X } from "@/components/ui/icons";
import { MobileQRScanner } from "@/components/barcode/MobileQRScanner";

export function QuickJumpScanner({ action }: { action: (previous: { message: string }, formData: FormData) => Promise<{ message: string }> }) {
  const formRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [wrrNumber, setWrrNumber] = useState("");
  const [state, formAction, pending] = useActionState(action, { message: "" });

  function submitScan(wrrNumber: string) {
    setWrrNumber(wrrNumber);
    if (inputRef.current) inputRef.current.value = wrrNumber;
    formRef.current?.requestSubmit();
  }

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-surface-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="font-heading text-eyebrow uppercase text-brand-navy flex items-center gap-1.5">
            <Barcode size={15} /> Quick Barcode / WRR Scanner
          </h3>
          <p className="mt-0.5 font-body text-body-md text-on-surface">
            Scan or enter a WRR number / ticket QR code to jump straight into receiving.
          </p>
        </div>
      </div>

      <form ref={formRef} action={formAction} aria-busy={pending} className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <label htmlFor="quick-jump-wrr" className="sr-only">WRR number</label>
          <input
            ref={inputRef}
            id="quick-jump-wrr"
            name="wrrNumber"
            type="text"
            autoComplete="off"
            value={wrrNumber}
            onChange={(event) => setWrrNumber(event.target.value)}
            placeholder="Scan or enter WRR number (e.g. WRR-2026-0001)..."
            className="h-14 w-full rounded-xl border border-outline-variant bg-surface-white px-3 font-mono text-body-md text-on-surface outline-hidden placeholder:font-body focus:border-primary focus:ring-2 focus:ring-primary"
          />
        </div>
        <button
          type="submit"
          disabled={pending}
          className="inline-flex min-h-16 items-center justify-center gap-2 rounded-full bg-primary px-4 font-label text-body-md font-bold text-white focus-visible:ring-2 focus-visible:ring-primary active:bg-primary-hover disabled:opacity-60"
        >
          {pending && <span aria-hidden="true" className="h-4 w-8 rounded bg-white/30 motion-safe:animate-pulse" />}
          {pending ? "Checking WRR" : "Open WRR"}
        </button>
        <button
          type="button"
          onClick={() => setCameraOpen((open) => !open)}
          aria-expanded={cameraOpen}
          className={`inline-flex min-h-14 items-center justify-center gap-1.5 rounded-xl border px-3 font-label text-body-md font-bold focus-visible:ring-2 focus-visible:ring-primary ${
            cameraOpen
              ? "border-status-held/40 bg-status-held/10 text-status-held"
              : "border-slate-200 bg-surface-white text-brand-navy hover:bg-slate-50"
          }`}
        >
          {cameraOpen ? (
            <>
              <X size={14} /> Close
            </>
          ) : (
            <>
              <Camera size={14} /> Scan with Camera
            </>
          )}
        </button>
      </form>
      {state.message && <p role="status" className="mt-3 rounded-lg border border-outline-variant bg-surface-white p-3 font-body text-body-md text-on-surface">{state.message}</p>}

      {cameraOpen && (
        <div className="mt-4 rounded-2xl border border-outline-variant bg-surface-white p-4">
          <div className="mb-3 flex items-center justify-between border-b border-slate-200/60 pb-2">
            <div className="flex items-center gap-2">
              <span className="relative flex h-2.5 w-2.5">
                <span className="motion-safe:animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
              </span>
              <span className="font-heading text-body-md font-bold text-on-surface">
                Scan WRR QR code / Barcode
              </span>
            </div>
            <button
              type="button"
              onClick={() => setCameraOpen(false)}
              className="min-h-14 rounded px-3 font-label text-body-md font-bold text-status-held active:bg-status-held/10 focus-visible:ring-2 focus-visible:ring-primary"
            >
              Close Camera
            </button>
          </div>
          <MobileQRScanner onScan={submitScan} />
        </div>
      )}
    </div>
  );
}

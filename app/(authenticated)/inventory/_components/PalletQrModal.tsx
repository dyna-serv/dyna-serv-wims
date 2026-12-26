"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import QRCode from "react-qr-code";

export function PalletQrModal({ palletId, onClose }: { palletId: string; onClose: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    triggerRef.current = document.activeElement as HTMLElement;
    dialogRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "Tab" && dialogRef.current) {
        const controls = [...dialogRef.current.querySelectorAll<HTMLElement>("button")];
        if (controls.length === 0) return;
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("keydown", onKeyDown); triggerRef.current?.focus(); delete document.body.dataset.palletQrPrintMode; };
  }, [onClose]);

  const download = () => {
    const svg = dialogRef.current?.querySelector("svg");
    if (!svg) return;
    const blob = new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${palletId.replace(/[^a-zA-Z0-9_-]/g, "-")}-QR.svg`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return createPortal(<div data-pallet-qr-modal className="fixed inset-0 z-50 flex items-center justify-center bg-on-surface/60 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <style>{`@media print { body[data-pallet-qr-print-mode] > *:not([data-pallet-qr-modal]) { display:none !important; } [data-pallet-qr-modal] { position:fixed !important; inset:0 !important; background:white !important; } [data-pallet-qr-modal] [data-qr-controls] { display:none !important; } }`}</style>
    <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="pallet-qr-title" tabIndex={-1} className="w-full max-w-xs rounded-xl border border-outline-variant/50 bg-surface-white p-4 text-center shadow-elevation-2 outline-none">
      <div className="flex items-center justify-between gap-2"><h2 id="pallet-qr-title" className="font-label text-body-md font-bold text-on-surface">Pallet QR</h2><button type="button" onClick={onClose} aria-label="Close Pallet QR" className="min-h-10 min-w-10 rounded-md text-body-lg focus-visible:outline-2 focus-visible:outline-brand-navy">×</button></div>
      <div className="mx-auto mt-2 w-fit bg-white p-2"><QRCode value={palletId} size={176} aria-label={`QR code for pallet ${palletId}`} /></div>
      <p className="mt-2 break-all font-mono text-body-sm font-semibold text-on-surface">{palletId}</p>
      <div data-qr-controls className="mt-3 flex gap-2"><button type="button" onClick={() => { document.body.dataset.palletQrPrintMode = "true"; window.print(); delete document.body.dataset.palletQrPrintMode; }} className="min-h-11 flex-1 rounded-lg border border-outline-variant px-3 font-label text-body-sm font-semibold">Print</button><button type="button" onClick={download} className="min-h-11 flex-1 rounded-lg bg-brand-navy px-3 font-label text-body-sm font-semibold text-white">Download</button></div>
    </div>
  </div>, document.body);
}

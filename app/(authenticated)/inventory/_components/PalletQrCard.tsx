"use client";

import { useState } from "react";
import QRCode from "react-qr-code";
import { Modal } from "@/components/ui/Modal";

export function PalletQrCard({ palletId, handlingUnitType }: { palletId: string; handlingUnitType: "pallet" | "tote" }) {
  const [isOpen, setIsOpen] = useState(false);
  const title = handlingUnitType === "pallet" ? "Pallet QR" : "Handling unit QR";

  return (
    <section className="rounded-xl border border-border bg-surface-white p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-heading text-body-md font-semibold text-on-surface">{title}</h2>
          <p className="mt-1 font-body text-body-xs text-text-grey">View or print the original handling unit label.</p>
        </div>
        <button type="button" onClick={() => setIsOpen(true)} aria-haspopup="dialog" className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg border border-border bg-surface px-3 font-label text-label-sm font-semibold text-on-surface hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy">
          View QR
        </button>
      </div>
      <Modal isOpen={isOpen} onClose={() => setIsOpen(false)} title={title} description="The QR encodes the original Pallet ID shown below." size="sm">
        <div id="pallet-qr-print-label" className="flex flex-col items-center gap-3 p-5 text-center">
          <div className="rounded-md border border-border bg-white p-2">
            <QRCode value={palletId} size={208} level="M" fgColor="#000000" bgColor="#FFFFFF" aria-label={`QR code encodes Pallet ID ${palletId}`} />
          </div>
          <p className="break-all font-mono text-body-sm font-semibold text-on-surface">{palletId}</p>
          <p className="font-body text-body-xs text-text-grey">{handlingUnitType === "pallet" ? "This original Pallet ID stays linked to the recorded contents when location allocations change." : "This ID stays linked to the outbound handling unit and its recorded manifest."}</p>
          <button type="button" onClick={() => window.print()} className="print:hidden inline-flex min-h-11 items-center justify-center rounded-lg bg-brand-navy px-4 font-label text-label-sm font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy">
            Print QR label
          </button>
        </div>
      </Modal>
      <style>{`@page { size: 2in 2in; margin: 0; }
        @media print {
          body * { visibility: hidden !important; }
          #pallet-qr-print-label, #pallet-qr-print-label * { visibility: visible !important; }
          #pallet-qr-print-label { position: fixed; inset: 0; box-sizing: border-box; width: 2in; height: 2in; margin: 0; padding: 3mm; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1.5mm; border: 0; background: #fff !important; color: #000 !important; }
          #pallet-qr-print-label > div { border: 0; padding: 0; }
          #pallet-qr-print-label svg { width: 37mm; height: 37mm; }
          #pallet-qr-print-label p:first-of-type { margin: 0; color: #000 !important; font-size: 8pt; line-height: 1.1; }
          #pallet-qr-print-label p:nth-of-type(2), #pallet-qr-print-label button { display: none !important; }
        }
      `}</style>
    </section>
  );
}

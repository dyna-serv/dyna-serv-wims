"use client";

// Floor surface camera scanner toggle component.
// Traceability: specs/18-barcode-integration design.md §1 (Mobile Camera Scanner)
// ui-ux-design-plan.md §3 (floor surface rules — mobile-first, no glassmorphism)

import { useState } from "react";
import { Camera, X } from "@/components/ui/icons";
import { MobileQRScanner } from "@/components/barcode/MobileQRScanner";

interface ReceivingCameraScannerProps {
  onScanSubmitted: (barcode: string) => void;
}

export function ReceivingCameraScanner({
  onScanSubmitted,
}: ReceivingCameraScannerProps) {
  const [isOpen, setIsOpen] = useState(false);

  const handleScan = (decodedText: string) => {
    // MobileQRScanner owns optional audio and haptic feedback. Keep one signal only.
    onScanSubmitted(decodedText);
  };

  return (
    <div className="mt-3">
      {!isOpen ? (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-expanded={isOpen}
          aria-controls="receiving-camera-scanner"
          className="flex min-h-14 w-full items-center justify-center gap-2 rounded-lg border border-outline-variant bg-surface-white px-4 font-label text-body-md font-semibold text-on-surface transition-colors hover:bg-surface-light-grey focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 motion-reduce:transition-none"
        >
          <Camera size={16} className="text-brand-navy" aria-hidden="true" />
          <span>Scan with camera</span>
        </button>
      ) : (
        <div id="receiving-camera-scanner" role="region" aria-label="Camera scanner" className="rounded-xl border border-outline-variant bg-surface-white p-3 sm:p-4">
          <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2">
            <div className="flex items-center gap-2">
              <span role="status" aria-live="polite" className="font-heading text-body-md font-bold text-on-surface">Camera scanner</span>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="inline-flex min-h-14 items-center gap-1 rounded-lg border border-outline-variant bg-surface-light-grey px-3 py-1 font-label text-body-md font-semibold text-on-surface hover:bg-outline-variant focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              <X size={13} />
              <span>Close camera</span>
            </button>
          </div>
          <p className="mb-2 font-body text-body-md text-text-grey">Hold the Pallet QR in view. A matching scan submits automatically.</p>
          <MobileQRScanner onScan={handleScan} />
        </div>
      )}
    </div>
  );
}

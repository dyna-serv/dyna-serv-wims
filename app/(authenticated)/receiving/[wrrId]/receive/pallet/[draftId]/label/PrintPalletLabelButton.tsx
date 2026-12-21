"use client";

import { Printer } from "lucide-react";

function printLabels(mode: "current" | "all") {
  document.body.dataset.palletLabelPrintMode = mode;
  window.addEventListener("afterprint", () => {
    delete document.body.dataset.palletLabelPrintMode;
  }, { once: true });
  window.print();
}

export function PrintPalletLabelButton({ labelCount }: { labelCount: number }) {
  return (
    <div className={`grid gap-2 print-hide ${labelCount > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
      <button type="button" onClick={() => printLabels("current")} className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-outline-variant bg-white px-3 text-sm font-bold text-brand-navy shadow-sm transition-colors hover:bg-background active:bg-background/70 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:min-h-12 sm:px-4 sm:text-base">
        <Printer aria-hidden="true" size={18} />Print label
      </button>
      {labelCount > 1 && <button type="button" onClick={() => printLabels("all")} className="min-h-11 rounded-lg border border-outline-variant bg-white px-2 text-sm font-bold text-brand-navy shadow-sm transition-colors hover:bg-background active:bg-background/70 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:min-h-12 sm:px-3 sm:text-base">
        Print all {labelCount}
      </button>}
    </div>
  );
}

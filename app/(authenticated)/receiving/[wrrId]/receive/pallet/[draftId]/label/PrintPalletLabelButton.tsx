"use client";

import { Printer } from "lucide-react";

function printLabels(mode: "all" | "single", labelKey?: string) {
  document.body.dataset.palletLabelPrintMode = mode;
  document.querySelectorAll<HTMLElement>(".pallet-label-print-card").forEach((card) => {
    card.dataset.printTarget = labelKey && card.dataset.palletLabelKey === labelKey ? "true" : "false";
  });
  window.addEventListener("afterprint", () => {
    delete document.body.dataset.palletLabelPrintMode;
    document.querySelectorAll<HTMLElement>(".pallet-label-print-card").forEach((card) => delete card.dataset.printTarget);
  }, { once: true });
  window.print();
}

export function PrintPalletLabelButton({ labelCount }: { labelCount: number }) {
  return <button type="button" onClick={() => printLabels("all")} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-outline-variant bg-white px-3 text-sm font-bold text-brand-navy shadow-sm transition-colors hover:bg-background active:bg-background/70 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:min-h-12 sm:px-4">
    <Printer aria-hidden="true" size={18} />Print all {labelCount} {labelCount === 1 ? "label" : "labels"}
  </button>;
}

export function PrintSinglePalletLabelButton({ labelKey, locationLabel }: { labelKey: string; locationLabel: string }) {
  return <button type="button" onClick={() => printLabels("single", labelKey)} aria-label={`Print label for ${locationLabel}`} className="min-h-10 rounded-lg border border-outline-variant bg-white px-3 text-sm font-bold text-brand-navy shadow-sm transition-colors hover:bg-background active:bg-background/70 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
    Print this label
  </button>;
}

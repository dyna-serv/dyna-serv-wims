"use client";

function printLabels(mode: "current" | "all") {
  document.body.dataset.palletLabelPrintMode = mode;
  window.addEventListener("afterprint", () => {
    delete document.body.dataset.palletLabelPrintMode;
  }, { once: true });
  window.print();
}

export function PrintPalletLabelButton({ labelCount }: { labelCount: number }) {
  return (
    <div className="space-y-2 print:hidden">
      <button type="button" onClick={() => printLabels("current")} className="min-h-14 w-full rounded-lg border border-slate-500 bg-white px-4 text-body-md font-bold text-slate-900 hover:bg-slate-50 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
        Print this pallet label
      </button>
      {labelCount > 1 && <button type="button" onClick={() => printLabels("all")} className="min-h-14 w-full rounded-lg bg-primary px-4 text-body-md font-bold text-white hover:bg-primary/90 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
        Print all {labelCount} staged labels
      </button>}
    </div>
  );
}

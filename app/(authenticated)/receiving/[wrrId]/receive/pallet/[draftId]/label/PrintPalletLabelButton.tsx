"use client";

export function PrintPalletLabelButton() {
  return <button type="button" onClick={() => window.print()} className="min-h-14 w-full rounded-lg border border-slate-500 bg-white px-4 text-body-md font-bold text-on-surface print:hidden">Print / reprint this label</button>;
}

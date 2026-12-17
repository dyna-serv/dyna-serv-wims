"use client";

export function PrintPalletLabelButton({ labelCount = 1 }: { labelCount?: number }) {
  return <button type="button" onClick={() => window.print()} className="min-h-12 w-full rounded-lg border border-slate-500 bg-white px-4 text-base font-bold text-slate-900 print:hidden">{labelCount > 1 ? `Print all ${labelCount} QR labels` : "Print / reprint this label"}</button>;
}

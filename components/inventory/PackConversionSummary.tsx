import { packConversion } from "@/lib/withdrawal/spq-policy";

export function PackConversionSummary({ packCount, spq }: { packCount: number | null; spq: number }) {
  const conversion = packCount === null ? null : packConversion(packCount, spq);
  const message = conversion
    ? `${conversion.packs} ${conversion.packs === 1 ? "pack" : "packs"} × ${conversion.spq} base units = ${conversion.baseUnits} base units.`
    : `Enter a whole pack count. One pack contains ${spq} base units.`;

  return <p role="status" aria-live="polite" className="rounded-lg bg-slate-50 px-3 py-2 font-body text-sm text-slate-700">{message}</p>;
}

export function capBoxesInput(value: string, maximum: number): string {
  if (value === "") return "";
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return "";
  return String(Math.min(Math.max(0, Math.floor(maximum)), Math.max(0, Math.floor(parsed))));
}

export function BoxQuantityControl({ itemNumber, value, maximum, disabled, onChange }: {
  itemNumber: number;
  value: string;
  maximum: number;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const current = Number(value) || 0;
  return (
    <span className="flex h-11 min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white focus-within:border-brand-navy focus-within:ring-2 focus-within:ring-brand-navy/10">
      <button type="button" aria-label={`Decrease boxes for item ${itemNumber}`} onClick={() => onChange(String(Math.max(1, (current || 1) - 1)))} disabled={disabled || current <= 1} className="flex min-h-11 w-11 shrink-0 items-center justify-center border-r border-slate-200 text-xl font-semibold text-brand-navy hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-brand-navy disabled:cursor-not-allowed disabled:opacity-40">−</button>
      <input aria-label="Qty (Boxes)" value={value} onChange={(event) => onChange(event.target.value)} type="text" inputMode="numeric" pattern="[0-9]*" disabled={disabled} className="min-w-0 flex-1 border-0 bg-transparent px-1 text-center font-mono text-base text-slate-900 outline-hidden focus:ring-0 disabled:bg-slate-50" placeholder="0" />
      <button type="button" aria-label={`Increase boxes for item ${itemNumber}`} onClick={() => onChange(String(current + 1))} disabled={disabled || current >= maximum} className="flex min-h-11 w-11 shrink-0 items-center justify-center border-l border-slate-200 text-xl font-semibold text-brand-navy hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-brand-navy disabled:cursor-not-allowed disabled:opacity-40">+</button>
    </span>
  );
}

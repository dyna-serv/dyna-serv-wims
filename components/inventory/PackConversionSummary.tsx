export function PackConversionSummary({ packCount, spq }: { packCount: number | null; spq: number }) {
  const message = packCount === null
    ? `Each box contains ${spq} base units.`
    : `${spq} base units per box.`;

  return <p className="font-body text-xs text-slate-600">{message}</p>;
}

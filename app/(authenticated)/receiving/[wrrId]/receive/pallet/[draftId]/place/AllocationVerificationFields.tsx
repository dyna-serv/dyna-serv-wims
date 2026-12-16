"use client";

type Allocation = { locationLabel: string; cartonCount: number };

export function AllocationVerificationFields({ allocations }: { allocations: Allocation[] }) {
  const unique = [...allocations.reduce((map, row) => map.set(row.locationLabel, { locationLabel: row.locationLabel, cartonCount: (map.get(row.locationLabel)?.cartonCount ?? 0) + row.cartonCount }), new Map<string, Allocation>()).values()];
  return <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
    <p className="text-sm font-semibold text-slate-800">Verify each storage allocation</p>
    <p className="text-sm text-slate-600">Scan or enter each location label, then count the cartons physically stored there.</p>
    {unique.map((row, index) => <div key={row.locationLabel} className="grid gap-2 sm:grid-cols-[1fr_7rem]">
      <label className="sr-only" htmlFor={`verified-location-${index}`}>Verified storage location {index + 1}</label>
      <input id={`verified-location-${index}`} name={`verifiedLocation-${index}`} defaultValue={row.locationLabel} required className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold" />
      <label className="sr-only" htmlFor={`verified-cartons-${index}`}>Actual cartons at location {index + 1}</label>
      <input id={`verified-cartons-${index}`} name={`verifiedCartons-${index}`} type="number" min={1} defaultValue={row.cartonCount} required className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-center font-mono" />
    </div>)}
    <input type="hidden" name="verifiedAllocationCount" value={unique.length} />
  </div>;
}

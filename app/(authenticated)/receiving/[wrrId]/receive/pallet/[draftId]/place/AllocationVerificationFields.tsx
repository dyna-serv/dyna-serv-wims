"use client";

type Allocation = { draftContentId: string; locationId: string; locationLabel: string; cartonCount: number; itemName: string; lotNumber: string };

export function AllocationVerificationFields({ allocations }: { allocations: Allocation[] }) {
  return <fieldset className="space-y-3 rounded-lg border border-slate-300 bg-slate-50 p-3">
    <legend className="px-1 text-base font-semibold text-slate-900">Confirm physical placement</legend>
    <p className="text-sm text-slate-700">Compare each item and lot with the cartons placed at the listed location. Locations do not have QR codes.</p>
    {allocations.map((row, index) => <div key={`${row.draftContentId}-${row.locationId}`} className="grid gap-2 rounded-md border border-slate-200 bg-white p-3 sm:grid-cols-[minmax(0,1fr)_7rem]">
      <div>
        <p className="text-sm font-semibold text-slate-900">{row.itemName} · Lot {row.lotNumber}</p>
        <label className="mt-2 grid gap-1 text-sm font-semibold" htmlFor={`verified-location-${index}`}>Storage location
          <input id={`verified-location-${index}`} name={`verifiedLocation-${index}`} defaultValue={row.locationLabel} required className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold" />
        </label>
      </div>
      <label className="grid gap-1 text-sm font-semibold" htmlFor={`verified-cartons-${index}`}>Cartons placed
        <input id={`verified-cartons-${index}`} name={`verifiedCartons-${index}`} type="number" min={1} defaultValue={row.cartonCount} required inputMode="numeric" className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-center font-mono" />
      </label>
      <input type="hidden" name={`verifiedDraftContentId-${index}`} value={row.draftContentId} />
      <input type="hidden" name={`verifiedLocationId-${index}`} value={row.locationId} />
    </div>)}
    <input type="hidden" name="verifiedAllocationCount" value={allocations.length} />
    <label className="flex min-h-12 items-start gap-3 rounded-md border border-slate-200 bg-white p-3 text-sm font-semibold text-slate-900">
      <input type="checkbox" name="placementConfirmed" value="yes" required className="mt-0.5 size-5 shrink-0" />
      I confirm these item, lot, location, and carton quantities match the physical placement.
    </label>
  </fieldset>;
}

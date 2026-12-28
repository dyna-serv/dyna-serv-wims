"use client";

import { useMemo, useState } from "react";
import { ReceivingSubmitButton } from "@/components/receiving/ReceivingSubmitButton";
import { LocationCombobox, type LocationOption } from "../../../_components/LocationCombobox";

type Content = { id: string; itemName: string; lotNumber: string; cartonCount: number; quantity: number; uom: string | null; unitCbm: number };
type Allocation = { draftContentId: string; locationId: string; cartonCount: number };
type Destination = { locationId: string; cartonCount: number };

export function StorageAllocationEditor({ contents, options, initialAllocations = [], nextStepLabel = "Proceed to Step 3", batchPallets = [], currentDraftId }: {
  contents: Content[];
  options: LocationOption[];
  initialAllocations?: Allocation[];
  nextStepLabel?: string;
  batchPallets?: Array<{ id: string; palletId: string; completed: boolean; locationLabel?: string }>;
  currentDraftId: string;
}) {
  const initial = useMemo(() => Object.fromEntries(contents.map((content) => {
    const saved = initialAllocations.filter((row) => row.draftContentId === content.id)
      .map((row) => ({ locationId: row.locationId, cartonCount: row.cartonCount }));
    return [content.id, saved.length ? saved : [{ locationId: "", cartonCount: content.cartonCount }]];
  })), [contents, initialAllocations]);
  const [destinationsByContent, setDestinationsByContent] = useState<Record<string, Destination[]>>(initial);
  const allocations: Allocation[] = contents.flatMap((content) => (destinationsByContent[content.id] ?? [])
    .filter((destination) => destination.locationId && destination.cartonCount > 0)
    .map((destination) => ({ draftContentId: content.id, ...destination })));
  const cartonTotals = new Map<string, number>();
  const cbmTotals = new Map<string, number>();
  for (const content of contents) {
    for (const destination of destinationsByContent[content.id] ?? []) {
      if (!destination.locationId || destination.cartonCount <= 0) continue;
      cartonTotals.set(content.id, (cartonTotals.get(content.id) ?? 0) + destination.cartonCount);
      cbmTotals.set(destination.locationId, (cbmTotals.get(destination.locationId) ?? 0) + destination.cartonCount * (Number(content.unitCbm) || 0));
    }
  }
  const allContentsAssigned = contents.length > 0 && contents.every((content) => cartonTotals.get(content.id) === content.cartonCount);
  const chosenOptionsValid = allocations.length > 0 && allocations.every((allocation) =>
    options.some((option) => option.id === allocation.locationId && !option.disabled));
  const capacityValid = [...cbmTotals].every(([id, requested]) => {
    const option = options.find((candidate) => candidate.id === id);
    return Boolean(option && !option.disabled && requested <= Number(option.capacity?.remaining ?? Number.POSITIVE_INFINITY) + 1e-6);
  });
  const complete = allContentsAssigned && chosenOptionsValid && capacityValid;
  const totalCartons = contents.reduce((sum, content) => sum + content.cartonCount, 0);
  const totalCbm = contents.reduce((sum, content) => sum + content.cartonCount * (Number(content.unitCbm) || 0), 0);
  const selectedLocationIds = [...new Set(allocations.map((allocation) => allocation.locationId))];
  const singleSelectedLocation = selectedLocationIds.length === 1
    ? options.find((option) => option.id === selectedLocationIds[0])
    : undefined;
  const needsLocationSplit = Boolean(singleSelectedLocation
    && totalCbm > Number(singleSelectedLocation.capacity?.remaining ?? Number.POSITIVE_INFINITY) + 0.000001
    && !allContentsAssigned);
  const orderedBatchPallets = useMemo(
    () => [...batchPallets].sort((a, b) => a.palletId.localeCompare(b.palletId, undefined, { numeric: true, sensitivity: "base" })),
    [batchPallets],
  );

  function updateDestination(contentId: string, index: number, field: keyof Destination, value: string | number) {
    setDestinationsByContent((current) => ({
      ...current,
      [contentId]: (current[contentId] ?? []).map((row, rowIndex) => rowIndex === index
        ? { ...row, [field]: value }
        : row),
    }));
  }

  function addDestination(content: Content) {
    setDestinationsByContent((current) => {
      const rows = current[content.id] ?? [{ locationId: "", cartonCount: content.cartonCount }];
      if (rows.length >= content.cartonCount) return current;
      if (rows.length === 1 && rows[0].cartonCount === content.cartonCount) {
        const firstCount = Math.floor(content.cartonCount / 2);
        return { ...current, [content.id]: [{ ...rows[0], cartonCount: firstCount }, { locationId: "", cartonCount: content.cartonCount - firstCount }] };
      }
      return { ...current, [content.id]: [...rows, { locationId: "", cartonCount: 1 }] };
    });
  }

  function removeDestination(contentId: string, index: number) {
    setDestinationsByContent((current) => ({
      ...current,
      [contentId]: (current[contentId] ?? []).filter((_, rowIndex) => rowIndex !== index),
    }));
  }

  return <>
    <section aria-label="Pallet storage allocation" className="space-y-3 rounded-xl border border-slate-300 bg-white p-3 sm:p-4">
      <div>
        <h2 className="font-heading text-body-md font-bold text-on-surface">Assign a location for each item and lot</h2>
        <p className="mt-1 text-sm text-slate-700">Keep this Pallet ID for the original pallet group. Assign each carton count to an available Storage location; split an item and lot row across locations when needed. Live capacity is shown in each suggestion.</p>
      </div>
      {orderedBatchPallets.length > 1 && <section aria-label="Pallet location status" className="space-y-2 rounded-lg border border-slate-200 p-3"><h3 className="font-semibold">Pallets in this batch</h3><ul className="space-y-2">{orderedBatchPallets.map((pallet) => <li key={pallet.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2"><span className="min-w-0 break-all font-mono text-sm font-bold">{pallet.palletId}{pallet.id === currentDraftId ? " · Current" : ""}</span>{pallet.completed ? <span className="min-w-0 text-right text-sm"><span className="font-semibold text-emerald-700">Completed</span><span className="mx-2 text-slate-400" aria-hidden="true">·</span><span className="font-medium text-slate-700">{pallet.locationLabel || "Location unavailable"}</span></span> : pallet.id === currentDraftId ? <span className="shrink-0 font-semibold text-amber-800">Pending</span> : <ReceivingSubmitButton pendingLabel="Saving location…" name="targetDraftId" value={pallet.id} disabled={!complete} className="inline-flex min-h-14 shrink-0 items-center justify-center rounded-lg px-1 font-semibold text-brand-navy focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50" aria-label={`Save current pallet and open pending pallet ${pallet.palletId}`}><span className="inline-flex h-10 items-center rounded-md border border-brand-navy px-2.5 text-body-md font-semibold leading-none text-brand-navy">Pending</span></ReceivingSubmitButton>}</li>)}</ul></section>}
      <div className="space-y-3">
        {contents.map((content) => {
          const rows = destinationsByContent[content.id] ?? [];
          const assigned = cartonTotals.get(content.id) ?? 0;
          return <section key={content.id} aria-label={`${content.itemName}, lot ${content.lotNumber}`} className="rounded-lg border border-slate-200 p-3">
            <h3 className="font-heading text-body-md font-semibold text-on-surface">{content.itemName} · Lot {content.lotNumber}</h3>
            <p className="mt-1 text-sm text-slate-700">{content.cartonCount} cartons · {content.quantity} {content.uom ?? "units"} · {assigned} assigned</p>
            <div className="mt-3 space-y-3">
              {rows.map((destination, index) => {
                const chosenCbm = destination.cartonCount * (Number(content.unitCbm) || 0);
                const locationOptions = options.map((option) => {
                  const remaining = Number(option.capacity?.remaining ?? Number.POSITIVE_INFINITY);
                  const usedByOtherRows = contents.reduce((total, otherContent) => {
                    const otherRows = destinationsByContent[otherContent.id] ?? [];
                    return total + otherRows.reduce((rowTotal, otherRow, rowIndex) => {
                      if (otherContent.id === content.id && rowIndex === index) return rowTotal;
                      if (otherRow.locationId !== option.id) return rowTotal;
                      return rowTotal + otherRow.cartonCount * (Number(otherContent.unitCbm) || 0);
                    }, 0);
                  }, 0);
                  const availableForThisRow = Math.max(0, remaining - usedByOtherRows);
                  const fits = availableForThisRow + 0.000001 >= chosenCbm;
                  return { ...option,
                    detail: option.disabled ? option.detail : !fits ? "Storage · not enough CBM for these cartons" : option.capacity ? `Storage · ${availableForThisRow.toFixed(2)} CBM available for this allocation` : option.detail,
                    disabled: option.disabled || !fits };
                });
                return <div key={`${content.id}-${index}`} className="grid gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-[minmax(0,1fr)_9rem_auto] sm:items-end">
                  <LocationCombobox id={`storage-${content.id}-${index}`} options={locationOptions} value={destination.locationId} onChange={(value) => updateDestination(content.id, index, "locationId", value)} placeholder="Search locations…" required ariaLabel={`Storage location for ${content.itemName}, lot ${content.lotNumber}, allocation ${index + 1}`} />
                  <label className="grid min-w-0 gap-1 font-label text-body-md font-semibold text-on-surface">Cartons here<span className="flex h-12 min-w-0 max-w-full overflow-hidden rounded-md border border-outline-variant bg-white focus-within:ring-2 focus-within:ring-primary"><button type="button" aria-label={`Decrease cartons at destination ${index + 1}`} onClick={() => updateDestination(content.id, index, "cartonCount", Math.max(1, destination.cartonCount - 1))} disabled={destination.cartonCount <= 1} className="w-11 shrink-0 border-r border-slate-200 text-xl font-bold disabled:opacity-40">−</button><input type="text" inputMode="numeric" pattern="[0-9]*" value={destination.cartonCount} onChange={(event) => { const digits = event.target.value.replace(/\D/g, ""); if (digits) updateDestination(content.id, index, "cartonCount", Math.min(content.cartonCount, Number(digits))); }} className="box-border min-w-0 flex-1 border-0 bg-transparent px-2 text-center focus:outline-none" aria-label={`Cartons of ${content.itemName}, lot ${content.lotNumber}, at destination ${index + 1}`} /><button type="button" aria-label={`Increase cartons at destination ${index + 1}`} onClick={() => updateDestination(content.id, index, "cartonCount", Math.min(content.cartonCount, destination.cartonCount + 1))} disabled={destination.cartonCount >= content.cartonCount} className="w-11 shrink-0 border-l border-slate-200 text-xl font-bold disabled:opacity-40">+</button></span></label>
                  {rows.length > 1 && <button type="button" onClick={() => removeDestination(content.id, index)} className="min-h-14 rounded-md border border-slate-400 bg-white px-3 text-sm font-semibold text-slate-800">Remove location</button>}
                </div>;
              })}
            </div>
            {content.cartonCount > rows.length && <button type="button" onClick={() => addDestination(content)} className="mt-3 min-h-14 rounded-md border border-brand-navy px-3 text-sm font-semibold text-brand-navy hover:bg-brand-navy/5">Split this item and lot across another location</button>}
            {assigned !== content.cartonCount && <p className="mt-2 text-sm font-semibold text-amber-900" role="status">Assign exactly {content.cartonCount} cartons across the locations above. {Math.max(0, content.cartonCount - assigned)} remain unassigned.</p>}
          </section>;
        })}
      </div>
      {needsLocationSplit && singleSelectedLocation && <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm font-semibold text-amber-950">
        This pallet needs {totalCbm.toFixed(2)} CBM, but {singleSelectedLocation.label} has {Number(singleSelectedLocation.capacity?.remaining ?? 0).toFixed(2)} CBM free. Assign the remaining cartons to another Storage location, or split a line across locations, before continuing.
      </p>}
      <p role="status" aria-live="polite" className="text-sm text-slate-700">Pallet total: {totalCartons} cartons · {totalCbm.toFixed(2)} CBM · {new Set(allocations.map((allocation) => allocation.locationId)).size} selected locations</p>
      <input type="hidden" name="flowAction" value="save_location" />
      <input type="hidden" name="allocations" value={JSON.stringify(allocations)} />
    </section>
    <ReceivingSubmitButton pendingLabel="Saving location…" disabled={!complete} className="min-h-14 w-full rounded-lg bg-primary px-4 py-2 text-body-md font-bold text-white hover:bg-primary/90 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50">{nextStepLabel}</ReceivingSubmitButton>
  </>;
}

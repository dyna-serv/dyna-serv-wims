"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { Check, ShieldCheck, Truck } from "@/components/ui/icons";

export type DispatchAllocation = {
  allocationId: string;
  customerItemCode: string;
  internalItemCode: string;
  itemName: string;
  categoryName: string;
  lotNumber: string;
  locationLabel: string;
  palletId: string;
  allocatedCartons: number;
  allocatedUnits: number;
  pickedCartons: number;
  pickedUnits: number;
  releasedCartons: number;
  spq: number;
  sourceOriginalCartons: number;
  sourceRemainingCartons: number;
  status: string;
};

export function DispatchWorkflow({
  pickListId,
  pickListNumber,
  customerName,
  inventoryModel,
  allocations,
  expiryFields,
  dispatchApproved,
  reservationActive,
  reservationExpired,
  approvalMessage,
  operatorLabel,
  dispatchReference,
  dispatchDate,
  success,
  dispatchAction,
}: {
  pickListId: string;
  pickListNumber: string;
  customerName: string;
  inventoryModel: string;
  allocations: DispatchAllocation[];
  expiryFields: ReactNode;
  dispatchApproved: boolean;
  reservationActive: boolean;
  reservationExpired: boolean;
  approvalMessage: string;
  operatorLabel: string;
  dispatchReference: string | null;
  dispatchDate: string | null;
  success: boolean;
  dispatchAction: (formData: FormData) => void | Promise<void>;
}) {
  const pickedAllocations = useMemo(() => allocations.filter((row) => row.pickedCartons > 0), [allocations]);
  const sourcePallets = useMemo(() => new Set(pickedAllocations.map((row) => row.palletId)), [pickedAllocations]);
  const cartons = pickedAllocations.reduce((sum, row) => sum + row.pickedCartons, 0);
  const units = pickedAllocations.reduce((sum, row) => sum + row.pickedUnits, 0);
  const [checked, setChecked] = useState<Set<string>>(() => new Set());
  const allChecked = pickedAllocations.length > 0 && pickedAllocations.every((row) => checked.has(row.allocationId));

  function toggleAllocation(id: string, value: boolean) {
    setChecked((current) => {
      const next = new Set(current);
      if (value) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  if (success) return <section role="status" aria-live="polite" className="rounded-xl border border-status-available/40 bg-surface-white p-4 shadow-elevation-1">
    <div className="flex items-start gap-3"><span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-status-available/10 text-status-available"><Check size={20} aria-hidden="true" /></span><div><h2 className="font-heading text-title-md font-bold text-brand-navy">Dispatch confirmed</h2><p className="text-body-sm text-text-grey">The Pick List was dispatched and recorded in the Outgoing Ledger.</p></div></div>
    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-y border-outline-variant/40 py-3 text-body-sm sm:grid-cols-4"><div><dt className="text-body-xs text-text-grey">Pick List</dt><dd className="font-mono font-bold">{pickListNumber}</dd></div><div><dt className="text-body-xs text-text-grey">Cartons</dt><dd className="font-mono font-bold">{cartons}</dd></div><div><dt className="text-body-xs text-text-grey">Units</dt><dd className="font-mono font-bold">{units.toLocaleString()}</dd></div><div><dt className="text-body-xs text-text-grey">Dispatched by</dt><dd className="font-semibold">{operatorLabel}</dd></div></dl>
    <p className="mt-2 text-body-xs text-text-grey">{dispatchDate ?? "Dispatch time recorded in Outgoing Ledger"}{dispatchReference ? ` · ${dispatchReference}` : ""}</p>
    <Link href="/outgoing?tab=ledger" className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-brand-navy px-4 font-label text-label-sm font-bold text-white sm:w-auto"><Truck size={16} aria-hidden="true" />View Outgoing Ledger</Link>
  </section>;

  return <section className="rounded-xl border border-outline-variant/50 bg-surface-white p-3 shadow-elevation-1 sm:p-4">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><p className="font-mono text-label-sm font-bold text-brand-navy">{pickListNumber}</p><h1 className="mt-0.5 font-heading text-title-md font-bold">Dispatch confirmation</h1><p className="text-body-sm text-text-grey">{customerName} · {inventoryModel}</p></div>
      <span className={`rounded-full px-2.5 py-1 font-label text-label-xs font-bold ${reservationExpired ? "bg-status-held/10 text-status-held" : reservationActive && dispatchApproved ? "bg-status-available/10 text-status-available" : "bg-status-pending/10 text-status-pending"}`}>{reservationExpired ? "Reservation expired" : !reservationActive ? "Reservation unavailable" : dispatchApproved ? "Approved for dispatch" : "Pending approval"}</span>
    </div>

    <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 rounded-lg bg-surface-light-grey/30 px-3 py-2 text-body-sm sm:grid-cols-4"><div><dt className="text-body-xs text-text-grey">Item / lot lines</dt><dd className="font-mono font-bold">{pickedAllocations.length}</dd></div><div><dt className="text-body-xs text-text-grey">Source pallets</dt><dd className="font-mono font-bold">{sourcePallets.size}</dd></div><div><dt className="text-body-xs text-text-grey">Cartons to ship</dt><dd className="font-mono font-bold">{cartons}</dd></div><div><dt className="text-body-xs text-text-grey">Units to ship</dt><dd className="font-mono font-bold">{units.toLocaleString()}</dd></div></dl>

    <div className="mt-3 overflow-hidden rounded-lg border border-outline-variant/50">
      <div className="hidden grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-3 bg-surface-light-grey/40 px-3 py-2 font-label text-label-xs font-bold text-text-grey sm:grid"><span>Item and lot</span><span>Source pallet / location</span><span>Picked</span></div>
      <ul className="divide-y divide-outline-variant/40">
        {pickedAllocations.map((row) => <li key={row.allocationId} className="grid gap-2 px-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center sm:gap-3">
          <div className="min-w-0"><p className="font-label text-body-sm font-semibold">{row.itemName}</p><p className="text-body-xs text-text-grey">Customer item code: {row.customerItemCode || "—"} · Lot {row.lotNumber} · {row.categoryName || "Category unavailable"}</p></div>
          <div className="min-w-0"><p className="break-all font-mono text-body-xs font-bold text-brand-navy">{row.palletId}</p><p className="text-body-xs text-text-grey">{row.locationLabel}</p></div>
          <p className="font-mono text-body-sm font-bold sm:text-right">{row.pickedCartons} cartons · {row.pickedUnits.toLocaleString()} units</p>
          <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md bg-surface-light-grey/25 px-2.5 text-body-sm font-semibold sm:col-span-3 sm:min-h-9">
            <input type="checkbox" name="confirmedAllocationIds" value={row.allocationId} checked={checked.has(row.allocationId)} disabled={!dispatchApproved} onChange={(event) => toggleAllocation(row.allocationId, event.currentTarget.checked)} className="size-5 shrink-0 accent-brand-navy disabled:opacity-50" />
            Physical cartons match this approved line
          </label>
        </li>)}
      </ul>
    </div>

    {reservationExpired || !reservationActive ? <div role="alert" className="mt-3 rounded-lg border border-status-held/40 bg-status-held/5 p-3"><h2 className="font-label text-label-sm font-bold">{reservationExpired ? "Reservation expired" : "Reservation unavailable"}</h2><p className="mt-1 text-body-sm text-text-grey">{approvalMessage}</p><Link href="/outgoing?tab=dispatch" className="mt-2 inline-flex min-h-10 items-center rounded-lg border border-outline-variant bg-white px-3 font-label text-label-sm font-semibold">Return to Dispatch Queue</Link></div> : dispatchApproved ? <form action={dispatchAction} className="mt-3">
      {pickedAllocations.filter((row) => checked.has(row.allocationId)).map((row) => <input key={row.allocationId} type="hidden" name="confirmedAllocationIds" value={row.allocationId} />)}
      {expiryFields}
      <p className="mb-2 flex items-center gap-2 text-body-xs text-text-grey"><ShieldCheck size={15} aria-hidden="true" />Supervisor approval and current picked quantities are checked again when you confirm.</p>
      <button type="submit" disabled={!allChecked} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-brand-navy px-4 font-label text-label-md font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"><Truck size={17} aria-hidden="true" />Confirm Dispatch</button>
      {!allChecked && <p className="mt-1 text-center text-body-xs text-text-grey">Confirm every line above to enable dispatch.</p>}
      <p className="mt-2 text-center text-body-xs text-text-grey">If any cartons do not match, stop here. Return to Picking for correction and Supervisor reapproval.</p>
    </form> : <div role="status" className="mt-3 rounded-lg border border-status-pending/40 bg-status-pending/5 p-3"><h2 className="font-label text-label-sm font-bold">Supervisor approval required</h2><p className="mt-1 text-body-sm text-text-grey">{approvalMessage}</p><Link href={`/pick-lists/${pickListId}/pick/pallets`} className="mt-2 inline-flex min-h-10 items-center rounded-lg border border-outline-variant bg-white px-3 font-label text-label-sm font-semibold">Return to Picking</Link></div>}
  </section>;
}

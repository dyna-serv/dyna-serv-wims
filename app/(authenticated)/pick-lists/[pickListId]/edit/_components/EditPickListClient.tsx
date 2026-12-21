"use client";

// UI review topics: Apple HIG Accessibility, Layout, Inputs, and Buttons.
// Applied as web patterns: explicit labels, predictable form order, visible
// keyboard focus, and touch targets at least 44px while retaining WIMS tokens.

import { useMemo, useState } from "react";
import Link from "next/link";
import { FileText, Plus, RefreshCw, ShieldCheck, Trash2 } from "@/components/ui/icons";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import { deletePickList, updateQueuedPickListLineItems } from "../../../_actions";

export type EditablePickListItem = {
  id: string; itemId: string; itemCode: string; customerItemCode: string | null;
  itemDescription: string | null; qty: number; spq: number; numberOfBoxes: number;
};
export type PickItemOption = { id: string; itemCode: string; customerItemCode: string | null; description: string | null; spq: number };
type Demand = { itemId: string; itemCode: string; customerItemCode: string; description: string | null; spq: number; boxes: number };

const revisionErrors: Record<string, string> = {
  invalid_status: "This pick list can no longer be revised. Refresh it to review the current status.",
  pick_list_paused: "This pick list is paused. Resume picking before editing the demand.",
  commitment_not_active: "The reservation is no longer active. Refresh the pick list before making changes.",
  physical_pick_requires_reconciliation: "Picking has started. Use the physical recount workflow before changing this list.",
  physical_evidence_exists: "An outbound pallet has already been recorded. Resolve or dispatch it before revising this list.",
  customer_part_number_invalid: "Enter the customer part number saved for this item.",
  customer_part_number_duplicate: "Each item needs a distinct customer part number.",
  quantity_must_match_spq: "Set each requested quantity to a whole number of boxes.",
  unable_to_reserve_stock: "There is not enough eligible FIFO or FEFO stock for this revision. Review the quantities and try again.",
  pallet_traceability_incomplete: "The available stock does not have complete pallet placement records. Ask a supervisor to review the inventory.",
  idempotency_key_reused: "This save request was already used for different changes. Refresh the page before submitting again.",
};

export function EditPickListClient({ pickListId, pickListNumber, status, error, paused = false, initialItems, itemOptions }: {
  pickListId: string; pickListNumber: string; status: string; error?: string; paused?: boolean;
  initialItems: EditablePickListItem[]; itemOptions: PickItemOption[];
}) {
  const initialDemand = useMemo(() => {
    const byItem = new Map<string, Demand>();
    for (const line of initialItems) {
      const existing = byItem.get(line.itemId);
      if (existing) existing.boxes += line.numberOfBoxes;
      else {
        const master = itemOptions.find((item) => item.id === line.itemId);
        byItem.set(line.itemId, { itemId: line.itemId, itemCode: line.itemCode,
          customerItemCode: line.customerItemCode ?? master?.customerItemCode ?? "",
          description: line.itemDescription ?? master?.description ?? null, spq: line.spq, boxes: line.numberOfBoxes });
      }
    }
    return [...byItem.values()];
  }, [initialItems, itemOptions]);
  const [demands, setDemands] = useState(initialDemand);
  const [reason, setReason] = useState("");
  const [selectedItemId, setSelectedItemId] = useState("");
  const [clientRequestId] = useState(() => crypto.randomUUID());
  const payload = useMemo(() => JSON.stringify(demands.map((demand) => ({
    itemId: demand.itemId, customerItemCode: demand.customerItemCode.trim(), qty: demand.boxes * demand.spq,
  }))), [demands]);
  const totalBoxes = demands.reduce((sum, demand) => sum + demand.boxes, 0);

  function addItem() {
    const option = itemOptions.find((item) => item.id === selectedItemId);
    if (!option || demands.some((demand) => demand.itemId === option.id)) return;
    setDemands((current) => [...current, { itemId: option.id, itemCode: option.itemCode,
      customerItemCode: option.customerItemCode ?? "", description: option.description,
      spq: option.spq, boxes: 1 }]);
    setSelectedItemId("");
  }

  if (paused) return <main className="mx-auto max-w-3xl px-4 py-6" data-surface="floor" aria-labelledby="revision-paused-heading">
    <PageBreadcrumb backHref={`/pick-lists/${pickListId}/pick-work`} backLabel="Picking workspace" currentLabel={pickListNumber} monoCurrent className="mb-4" />
    <section role="status" className="rounded-2xl border border-status-pending/40 bg-status-pending/10 p-5">
      <h1 id="revision-paused-heading" className="font-heading text-headline-md font-bold text-on-surface">This pick list is paused</h1>
      <p className="mt-2 text-base text-text-grey">Its stock reservations are still held. Resume picking and revalidate the current source pallets before revising the demand.</p>
      <Link href={`/pick-lists/${pickListId}/pick-work`} className="mt-5 inline-flex min-h-12 items-center rounded-xl bg-brand-navy px-5 font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2">Open picking workspace</Link>
    </section>
  </main>;

  const visibleError = error ? revisionErrors[error] ?? "The revision was not saved. Refresh the pick list and review its current status." : null;

  return <main className="mx-auto max-w-4xl px-4 py-6" data-surface="floor">
    <PageBreadcrumb backHref={`/pick-lists/${pickListId}/pick`} backLabel="Pick list review" currentLabel={pickListNumber} monoCurrent className="mb-4" />
    <header className="border-b border-outline-variant/30 pb-5">
      <div className="flex flex-wrap items-center gap-3"><h1 className="font-heading text-headline-md font-extrabold text-on-surface">Revise allocated pick list</h1>
        <span className="font-mono text-mono-md font-bold text-brand-navy">{pickListNumber}</span>
        <span className="rounded-full bg-status-pending/15 px-3 py-1 font-label text-label-xs font-bold">{status}</span></div>
      <p className="mt-2 max-w-2xl text-base text-text-grey">Add, remove, or change item quantities before picking. The server rebuilds FIFO/FEFO lots, locations, and source Pallet IDs, then replaces reservations in one transaction.</p>
    </header>
    {visibleError && <div role="alert" className="mt-4 rounded-xl border border-status-held/40 bg-status-held/10 p-4 text-base text-status-held">{visibleError}</div>}
    <form action={updateQueuedPickListLineItems} className="mt-5 space-y-4">
      <input type="hidden" name="pickListId" value={pickListId} />
      <input type="hidden" name="clientRequestId" value={clientRequestId} />
      <input type="hidden" name="lineItemsPayload" value={payload} />
      <section aria-label="Demand by item code" className="space-y-3">
        {demands.map((demand) => <article key={demand.itemId} className="rounded-2xl border border-outline-variant/40 bg-surface-white p-4">
          <div className="flex items-start justify-between gap-3">
            <div><h2 className="text-lg font-bold text-brand-navy">{demand.customerItemCode || "Customer part number required"}</h2>
              <p className="mt-1 font-mono text-base font-semibold">{demand.itemCode}</p>
              {demand.description && <p className="mt-1 text-base">{demand.description}</p>}</div>
            <button type="button" disabled={demands.length === 1} onClick={() => setDemands((current) => current.filter((row) => row.itemId !== demand.itemId))}
              aria-label={`Remove ${demand.itemCode} from this pick list`} aria-describedby={demands.length === 1 ? "last-demand-help" : undefined}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-status-held/30 text-status-held focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy disabled:cursor-not-allowed disabled:opacity-40">
              <Trash2 aria-hidden="true" /></button>
          </div>
          <label htmlFor={`customer-pn-${demand.itemId}`} className="mt-4 block text-base font-semibold">Customer part number</label>
          <input id={`customer-pn-${demand.itemId}`} required maxLength={100} value={demand.customerItemCode}
            onChange={(event) => setDemands((current) => current.map((row) => row.itemId === demand.itemId ? { ...row, customerItemCode: event.currentTarget.value } : row))}
            className="mt-1 min-h-12 w-full rounded-xl border border-outline-variant bg-white px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy" />
          <label htmlFor={`boxes-${demand.itemId}`} className="mt-4 block text-base font-semibold">Requested boxes</label>
          <input id={`boxes-${demand.itemId}`} type="number" min={1} step={1} inputMode="numeric" value={demand.boxes}
            onChange={(event) => { const boxes = Number(event.currentTarget.value); if (Number.isSafeInteger(boxes) && boxes > 0) setDemands((current) => current.map((row) => row.itemId === demand.itemId ? { ...row, boxes } : row)); }}
            className="mt-1 min-h-14 w-full rounded-xl border border-outline-variant bg-white px-4 text-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy" />
          <p className="mt-1 text-sm text-text-grey">{(demand.boxes * demand.spq).toLocaleString()} units · {demand.spq} units per box · FIFO/FEFO source plan will be recalculated.</p>
        </article>)}
      </section>
      <section className="rounded-xl border border-outline-variant/40 bg-surface-light-grey/40 p-4" aria-label="Add item">
        <label htmlFor="add-item" className="block text-base font-semibold">Add an item code</label>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <select id="add-item" value={selectedItemId} onChange={(event) => setSelectedItemId(event.target.value)}
            className="min-h-12 flex-1 rounded-xl border border-outline-variant bg-white px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy">
            <option value="">Choose an item</option>
            {itemOptions.filter((item) => !demands.some((demand) => demand.itemId === item.id)).map((item) => <option key={item.id} value={item.id}>{item.customerItemCode || "Customer PN needed"} · {item.itemCode} · {item.description ?? "No description"}</option>)}
          </select>
          <button type="button" disabled={!selectedItemId} onClick={addItem} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-brand-navy px-4 font-bold disabled:opacity-50"><Plus aria-hidden="true" />Add item</button>
        </div>
      </section>
      <div id="last-demand-help" className="rounded-xl bg-surface-light-grey/50 p-4 text-sm text-text-grey" role="note">
        Keep at least one item to save a revision. To cancel the pick list, use the separate cancellation action below. Revisions are blocked while paused, after picking starts, or after an outbound pallet is recorded.
      </div>
      <label htmlFor="revision-reason" className="block text-base font-semibold">Reason for this revision</label>
      <textarea id="revision-reason" name="revisionReason" required maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)}
        className="min-h-24 w-full rounded-xl border border-outline-variant bg-white p-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy" />
      <p className="text-sm text-text-grey">Revised total: {totalBoxes} boxes. Item, customer PN, SPQ, and price snapshots are checked on the server.</p>
      <div className="sticky bottom-0 flex flex-col gap-3 border-t border-outline-variant/30 bg-surface-white py-3 sm:flex-row">
        <button type="submit" disabled={!reason.trim() || demands.length === 0 || demands.some((demand) => !demand.customerItemCode.trim())}
          className="min-h-14 w-full rounded-xl bg-brand-navy px-6 text-base font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto">Save revision</button>
        <Link href={`/pick-lists/${pickListId}/pick`} className="inline-flex min-h-14 items-center rounded-xl border border-outline-variant px-5 font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2">Back to pick list</Link>
      </div>
    </form>
    <section className="mt-6 border-t border-outline-variant/40 pt-5" aria-labelledby="cancel-pick-list-heading">
      <h2 id="cancel-pick-list-heading" className="text-lg font-bold text-on-surface">Cancel this pick list</h2>
      <p className="mt-1 text-base text-text-grey">Reservations are released only after the cancellation is confirmed. If picking has begun, the system sends you to a physical return recount and supervisor review.</p>
      <form action={deletePickList} className="mt-3 space-y-3">
        <input type="hidden" name="pickListId" value={pickListId} />
        <label htmlFor="cancel-reason" className="block text-base font-semibold">Reason for cancellation</label>
        <textarea id="cancel-reason" name="reason" required maxLength={1000} className="min-h-24 w-full rounded-xl border border-outline-variant bg-white p-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy" />
        <button type="submit" className="inline-flex min-h-12 items-center rounded-xl border border-status-held/50 px-5 font-bold text-status-held focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy">Cancel pick list</button>
      </form>
    </section>
    <section className="mt-6 rounded-xl border border-status-pending/35 bg-status-pending/5 p-4">
      <div className="flex items-start gap-3"><ShieldCheck aria-hidden="true" /><p className="text-base">Each revision keeps the previous demand, source Pallet IDs, reservation generation, actor, and reason in audit history.</p></div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Link href={`/pick-lists/${pickListId}/print`} target="_blank" className="inline-flex min-h-11 items-center gap-2 rounded-lg border px-4 font-bold"><FileText size={16} aria-hidden="true" />View PDF</Link>
        <Link href="/inventory?tab=pick-lists" className="inline-flex min-h-11 items-center gap-2 rounded-lg border px-4 font-bold"><RefreshCw size={16} aria-hidden="true" />Replacement draft</Link>
      </div>
    </section>
  </main>;
}

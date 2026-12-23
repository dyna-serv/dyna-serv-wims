"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { clearAllMasterDataAction, type HardDeleteFormState } from "@/app/(authenticated)/master-data/_actions";
import type { BulkClearTarget } from "@/lib/actions/master-data-bulk-clear";
import { Modal, ModalBody, ModalFooter } from "@/components/ui/Modal";

const labels: Record<BulkClearTarget, { plural: string; summary: string }> = {
  organization: { plural: "Organizations", summary: "all Organization records" },
  material: { plural: "Materials", summary: "all Material records" },
  location: { plural: "Locations", summary: "all Location records" },
  stock: { plural: "current stock balances", summary: "current stock balance records across all Locations" },
};

export function ClearAllMasterData({ target }: { target: BulkClearTarget }) {
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [state, action, pending] = useActionState<HardDeleteFormState, FormData>(clearAllMasterDataAction.bind(null, target), {});
  const router = useRouter();
  const label = labels[target];
  useEffect(() => {
    if (state.ok) {
      setOpen(false);
      setConfirmation("");
      router.refresh();
    }
  }, [state.ok, router]);

  return <>
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" onClick={() => { setConfirmation(""); setOpen(true); }} className="inline-flex min-h-11 items-center justify-center rounded-lg border border-red-300 bg-white px-4 text-sm font-bold text-red-800 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700">Clear all {label.plural}</button>
      {state.ok && <p role="status" className="text-sm font-semibold text-emerald-800">{state.count === 0 ? `No ${label.plural.toLowerCase()} were found to clear.` : `Cleared ${state.count} ${label.plural.toLowerCase()}.`}</p>}
    </div>
    <Modal isOpen={open} onClose={() => { if (!pending) setOpen(false); }} title={`Clear all ${label.plural}?`} description={`This applies to ${label.summary}, not only the visible page or current search.`} size="sm" surface="office" closeOnBackdropClick={!pending} closeOnEsc={!pending}>
      <form action={action}>
        <ModalBody className="space-y-4 p-4 sm:p-5">
          <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm font-medium leading-5 text-amber-950">The entire clear is all-or-nothing. If any record has linked stock, transactions, documents, security scope, pallet/count records, or audit history, no records will be removed.</p>
          {target === "stock" && <p className="text-sm leading-5 text-slate-800">Only current balance records can be removed. Existing lots, pallet QR history, inventory transactions, and audit history are preserved. Any committed, counted, or pallet-linked balance blocks the entire clear.</p>}
          <label className="grid gap-1 text-sm font-semibold text-slate-800">Reason for clear
            <textarea name="reason" required minLength={8} maxLength={500} rows={3} className="min-h-24 rounded-lg border border-slate-300 bg-white p-3 text-base font-normal focus-visible:outline-2 focus-visible:outline-brand-navy" placeholder="Describe why these records should be cleared." />
          </label>
          <label className="grid gap-1 text-sm font-semibold text-slate-800">Type CLEAR to confirm
            <input name="confirmation" required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="off" className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 font-mono text-base font-normal focus-visible:outline-2 focus-visible:outline-brand-navy" />
          </label>
          {state.error && <div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm font-medium text-red-950">{state.error}{state.blockers?.length ? <ul className="mt-2 max-h-48 list-inside list-disc space-y-1 overflow-y-auto">{state.blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}</ul> : null}</div>}
        </ModalBody>
        <ModalFooter className="p-3 sm:px-4">
          <button type="button" disabled={pending} onClick={() => setOpen(false)} className="min-h-11 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 disabled:opacity-50">Cancel</button>
          <button type="submit" disabled={pending || confirmation.trim() !== "CLEAR"} className="min-h-11 rounded-lg bg-red-700 px-4 text-sm font-bold text-white hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 disabled:cursor-not-allowed disabled:opacity-50">{pending ? "Clearing…" : `Clear all ${label.plural}`}</button>
        </ModalFooter>
      </form>
    </Modal>
  </>;
}

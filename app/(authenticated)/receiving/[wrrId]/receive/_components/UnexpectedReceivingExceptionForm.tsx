"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { recordUnexpectedReceivingException } from "@/lib/actions/receiving-unexpected-exceptions";

type DraftOption = { id: string; palletId: string };

const errorCopy: Record<string, string> = {
  forbidden: "You do not have permission to record this receiving exception.",
  invalid_input: "Check the item code, lot, carton count, SPQ, dates, and reason.",
  draft_unavailable: "That pallet is no longer staged for this WRR. Refresh and choose an active pallet.",
  duplicate_open_exception: "An open exception already records this item and lot on that pallet.",
  wrr_item_not_amended: "A supervisor must amend the WRR before these goods can be received.",
  expiry_required: "Add an expiry date before approving this perishable item.",
  not_found: "This exception could not be found. Refresh the WRR and try again.",
  already_resolved: "This exception has already been reviewed. Refresh the WRR for its current status.",
  save_failed: "The exception was not saved. Refresh the WRR and try again.",
};

export function UnexpectedReceivingExceptionForm({ wrrId, drafts }: { wrrId: string; drafts: DraftOption[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ kind: "error" | "success"; text: string } | null>(null);

  function submit(formData: FormData) {
    setMessage(null);
    const cartonCount = Number(formData.get("cartonCount"));
    const spqSnapshot = Number(formData.get("spqSnapshot"));
    startTransition(async () => {
      const result = await recordUnexpectedReceivingException({
        wrrId,
        palletDraftId: String(formData.get("palletDraftId") ?? ""),
        itemCode: String(formData.get("itemCode") ?? ""),
        lotNumber: String(formData.get("lotNumber") ?? ""),
        cartonCount,
        spqSnapshot,
        quantity: cartonCount * spqSnapshot,
        manufactureDate: String(formData.get("manufactureDate") ?? "") || undefined,
        expiryDate: String(formData.get("expiryDate") ?? "") || undefined,
        reason: String(formData.get("reason") ?? ""),
      });
      if (!result.ok) {
        setMessage({ kind: "error", text: errorCopy[result.error] ?? errorCopy.save_failed });
        return;
      }
      setMessage({ kind: "success", text: "Exception recorded for supervisor review. The WRR remains open until the exception is resolved." });
      router.refresh();
    });
  }

  if (!drafts.length) return null;

  return (
    <section aria-labelledby="unexpected-receiving-heading" className="mt-5 rounded-2xl border border-status-held/30 bg-status-held/5 p-4">
      <h2 id="unexpected-receiving-heading" className="font-heading text-heading-sm font-bold text-on-surface">Unexpected item or lot</h2>
      <p className="mt-1 font-body text-body-md text-text-grey">Record the observed cartons against their staged Pallet ID. A supervisor must review the exception before the WRR can close.</p>
      <form action={submit} className="mt-4 grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1 font-label text-label text-on-surface sm:col-span-2">
          Staged Pallet ID
          <select name="palletDraftId" required className="min-h-14 rounded-xl border border-outline-variant bg-surface-white px-3 font-body text-body-md">
            {drafts.map((draft) => <option key={draft.id} value={draft.id}>{draft.palletId}</option>)}
          </select>
        </label>
        <label className="grid gap-1 font-label text-label text-on-surface">
          Internal item code
          <input name="itemCode" required maxLength={100} autoComplete="off" className="min-h-14 rounded-xl border border-outline-variant bg-surface-white px-3 font-body text-body-md" />
        </label>
        <label className="grid gap-1 font-label text-label text-on-surface">
          Lot number
          <input name="lotNumber" required maxLength={100} autoComplete="off" className="min-h-14 rounded-xl border border-outline-variant bg-surface-white px-3 font-body text-body-md" />
        </label>
        <label className="grid gap-1 font-label text-label text-on-surface">
          Cartons observed
          <input name="cartonCount" required type="number" min="1" step="1" inputMode="numeric" className="min-h-14 rounded-xl border border-outline-variant bg-surface-white px-3 font-body text-body-md" />
        </label>
        <label className="grid gap-1 font-label text-label text-on-surface">
          Units per carton (SPQ)
          <input name="spqSnapshot" required type="number" min="1" step="1" inputMode="numeric" className="min-h-14 rounded-xl border border-outline-variant bg-surface-white px-3 font-body text-body-md" />
        </label>
        <label className="grid gap-1 font-label text-label text-on-surface">
          Manufacture date (optional)
          <input name="manufactureDate" type="date" className="min-h-14 rounded-xl border border-outline-variant bg-surface-white px-3 font-body text-body-md" />
        </label>
        <label className="grid gap-1 font-label text-label text-on-surface">
          Expiry date (if shown)
          <input name="expiryDate" type="date" className="min-h-14 rounded-xl border border-outline-variant bg-surface-white px-3 font-body text-body-md" />
        </label>
        <label className="grid gap-1 font-label text-label text-on-surface sm:col-span-2">
          What is unexpected?
          <textarea name="reason" required minLength={3} maxLength={1000} rows={3} className="rounded-xl border border-outline-variant bg-surface-white px-3 py-3 font-body text-body-md" />
        </label>
        {message && <p role={message.kind === "error" ? "alert" : "status"} className="sm:col-span-2 font-body text-body-md">{message.text}</p>}
        <button type="submit" disabled={pending} className="min-h-16 rounded-xl bg-primary px-5 font-heading text-body-lg font-bold text-surface-white disabled:opacity-60 sm:col-span-2">
          {pending ? "Recording exception…" : "Record for supervisor review"}
        </button>
      </form>
    </section>
  );
}

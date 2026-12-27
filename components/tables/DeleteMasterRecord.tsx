"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { hardDeleteMasterRecordAction, type HardDeleteFormState } from "@/app/(authenticated)/master-data/_actions";

export function DeleteMasterRecord({
  target, id, name,
}: { target: "organization" | "material" | "location"; id: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<HardDeleteFormState, FormData>(hardDeleteMasterRecordAction.bind(null, target), {});
  const router = useRouter();
  useEffect(() => {
    if (state.ok) {
      setOpen(false);
      router.refresh();
    }
  }, [state.ok, router]);
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !pending) setOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, pending]);

  return <>
    <button type="button" onClick={() => setOpen(true)} className="inline-flex min-h-11 items-center justify-center rounded-lg border border-red-300 bg-white px-3 text-sm font-semibold text-red-800 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700">Delete</button>
    {open && <div className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-950/50 p-3 sm:items-center" onMouseDown={(event) => { if (event.target === event.currentTarget && !pending) setOpen(false); }}>
      <section role="dialog" aria-modal="true" aria-labelledby={`delete-title-${id}`} className="min-w-0 w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-surface p-5 text-left shadow-elevation-3 sm:p-6" style={{ maxHeight: "calc(100dvh - 1.5rem)" }}>
        <h2 id={`delete-title-${id}`} className="max-w-full whitespace-normal break-words text-left font-heading text-xl font-bold text-brand-navy">Delete {name}?</h2>
        <p className="mt-2 max-w-full whitespace-normal break-words text-left text-sm leading-6 text-text-secondary">This permanently removes this unused master record. Linked records, stock, and history cannot be deleted. Enter a reason to continue.</p>
        <form action={action} className="mt-4 min-w-0 space-y-4">
          <input type="hidden" name="id" value={id} />
          <label className="block min-w-0 text-left text-sm font-semibold text-text-primary">Reason for deletion
            <textarea autoFocus name="reason" required minLength={8} maxLength={500} rows={3} className="mt-1 block min-h-24 w-full min-w-0 resize-y rounded-lg border border-outline-variant bg-white p-3 text-base font-normal focus-visible:outline-2 focus-visible:outline-primary" placeholder="Describe why this unused record should be removed." />
          </label>
          {state.error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">{state.error}{state.blockers?.length ? <ul className="mt-2 list-inside list-disc">{state.blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}</ul> : null}</div>}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" disabled={pending} onClick={() => setOpen(false)} className="min-h-11 rounded-lg border border-outline-variant px-4 text-sm font-semibold text-text-primary disabled:opacity-60">Cancel</button>
            <button type="submit" disabled={pending} className="min-h-11 rounded-lg bg-red-700 px-4 text-sm font-bold text-white hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 disabled:opacity-60">{pending ? "Deleting…" : "Delete permanently"}</button>
          </div>
        </form>
      </section>
    </div>}
  </>;
}

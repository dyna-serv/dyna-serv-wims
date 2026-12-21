"use client";

import { useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, MapPin, Package, QrCode } from "@/components/ui/icons";

export type PalletPickAllocation = {
  allocationId: string;
  customerItemCode: string;
  internalItemCode: string;
  itemName: string;
  fifoRank: number;
  lotId: string;
  lotNumber: string;
  locationId: string;
  locationLabel: string;
  palletId: string;
  allocatedCartons: number;
  allocatedUnits: number;
  pickedCartons: number;
  releasedCartons?: number;
  sourceRemainingCartons: number;
};

export type PalletPickObservation = {
  allocationId: string;
  operationRequestId: string;
  actualCartons: number;
  outcome: "picked" | "short" | "damaged";
  reason?: string;
};

type Props = {
  allocations: PalletPickAllocation[];
  onConfirmPick: (observation: PalletPickObservation) => Promise<{ ok: true; pickedCartons: number; remainingDemand: number } | { ok: false; code: string; message: string; nextAction: string }>;
  onRequestAlternate?: () => void;
  continueHref?: string;
};

const REASONS = ["Short quantity", "Damage found", "Wrong item or lot", "Pallet contents do not match", "Other"] as const;

export function PalletPickPanel({ allocations, onConfirmPick, onRequestAlternate, continueHref }: Props) {
  const router = useRouter();
  const ordered = useMemo(() => [...allocations].sort((a, b) => a.fifoRank - b.fifoRank || a.locationLabel.localeCompare(b.locationLabel) || a.palletId.localeCompare(b.palletId)), [allocations]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [actualCartons, setActualCartons] = useState("");
  const [outcome, setOutcome] = useState<"picked" | "short" | "damaged">("picked");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "error" | "success"; title: string; detail: string } | null>(null);
  const [remainingDemand, setRemainingDemand] = useState<number | null>(null);
  const [pickedByAllocation, setPickedByAllocation] = useState<Record<string, number>>({});
  const operationRequestId = useRef<string | null>(null);
  const allocation = ordered[activeIndex];
  const pickedCartonsSoFar = allocation ? (pickedByAllocation[allocation.allocationId] ?? allocation.pickedCartons) : 0;
  const allocationRemaining = allocation ? Math.max(0, allocation.allocatedCartons - pickedCartonsSoFar - (allocation.releasedCartons ?? 0)) : 0;

  if (!allocation) return <section className="rounded-2xl border border-outline-variant/50 bg-surface-white p-6 text-center">{remainingDemand !== null && remainingDemand > 0 ? <><AlertTriangle className="mx-auto h-8 w-8 text-status-held" aria-hidden="true" /><h2 className="mt-3 font-heading text-title-lg font-semibold text-on-surface">{remainingDemand} cartons remain unresolved</h2><p className="mx-auto mt-1 max-w-lg font-body text-body-md text-text-grey">This pick list is not ready for dispatch. Review a FIFO/FEFO alternate source or resolve the recorded shortage before continuing.</p>{onRequestAlternate && <button type="button" onClick={onRequestAlternate} className="mt-4 min-h-14 rounded-xl bg-brand-navy px-5 font-label text-body-md font-bold text-surface-white focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">Review alternate source</button>}</> : allocations.length ? <><CheckCircle2 className="mx-auto h-8 w-8 text-status-available" aria-hidden="true" /><h2 className="mt-3 font-heading text-title-lg font-semibold text-on-surface">Assigned pallet picks recorded</h2><p className="mt-1 font-body text-body-md text-text-grey">Continue to outbound pallet packing and dispatch verification.</p>{continueHref && <Link href={continueHref} className="mt-4 inline-flex min-h-14 items-center justify-center rounded-xl bg-brand-navy px-5 font-label text-body-md font-bold text-surface-white focus-visible:outline-2 focus-visible:outline-brand-navy">Continue to outbound pallets</Link>}</> : <><Package className="mx-auto h-8 w-8 text-text-grey" aria-hidden="true" /><h2 className="mt-3 font-heading text-title-lg font-semibold text-on-surface">No pallet picks are assigned</h2><p className="mt-1 font-body text-body-md text-text-grey">Refresh the pick list or ask a supervisor to review its allocation.</p></>}</section>;

  const progress = `${activeIndex + 1} of ${ordered.length}`;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!allocation || busy) return;
    const count = Number(actualCartons);
    if (!Number.isInteger(count) || count < 0 || count > allocationRemaining || (outcome === "picked" && count === 0)) {
      setFeedback({ kind: "error", title: "Check the picked quantity", detail: `Enter a whole number from ${outcome === "picked" ? "1" : "0"} to ${allocationRemaining} cartons remaining on this allocation.` });
      return;
    }
    if ((outcome === "short" || outcome === "damaged") && !reason.trim()) {
      setFeedback({ kind: "error", title: "A reason is required", detail: "Choose the observed discrepancy before recording this pick." });
      return;
    }

    setBusy(true);
    setFeedback(null);
    try {
      const requestId = operationRequestId.current ?? crypto.randomUUID();
      operationRequestId.current = requestId;
      const result = await onConfirmPick({ allocationId: allocation.allocationId, operationRequestId: requestId, actualCartons: count, outcome, reason: reason.trim() || undefined });
      if (!result.ok) {
        if (result.code === "pick_exception_recorded") {
          setFeedback({ kind: "error", title: "Picking exception recorded", detail: `${result.message} ${result.nextAction}` });
          operationRequestId.current = null;
          setActualCartons(""); setReason(""); setOutcome("picked");
          router.refresh();
          return;
        }
        setFeedback({ kind: "error", title: "Pick was not recorded", detail: `${result.message} ${result.nextAction}` });
        return;
      }
      const cumulativePicked = pickedCartonsSoFar + result.pickedCartons;
      setPickedByAllocation((current) => ({ ...current, [allocation.allocationId]: cumulativePicked }));
      const allocationRemainder = Math.max(0, allocation.allocatedCartons - cumulativePicked - (allocation.releasedCartons ?? 0));
      const partial = allocationRemainder > 0;
      setFeedback({ kind: "success", title: partial ? "Partial pick recorded" : "Pick quantity recorded", detail: partial ? `${result.pickedCartons} cartons recorded for ${allocation.customerItemCode}. ${allocationRemainder} cartons remain on this allocation; continue this stop when ready.` : result.remainingDemand > 0 ? `${result.pickedCartons} cartons recorded. ${result.remainingDemand} cartons remain on the pick list; resolve the short quantity before dispatch.` : `${result.pickedCartons} cartons recorded for ${allocation.customerItemCode}. Continue to the next assigned pallet.` });
      setRemainingDemand(result.remainingDemand);
      operationRequestId.current = null;
      setActualCartons(""); setReason(""); setOutcome("picked");
      if (!partial) setActiveIndex((current) => Math.min(current + 1, ordered.length));
    } catch {
      setFeedback({ kind: "error", title: "Pick could not be confirmed", detail: "The server did not confirm this quantity. Check the connection, refresh the pick list, and retry the same pallet." });
    } finally { setBusy(false); }
  }

  return <section className="space-y-4" aria-labelledby="pallet-pick-title">
    <header className="flex items-start justify-between gap-3 rounded-2xl border border-outline-variant/50 bg-surface-white p-4 shadow-elevation-1 sm:p-5"><div><p className="font-label text-label-sm font-semibold uppercase tracking-wide text-text-grey">Pick stop {progress}</p><h2 id="pallet-pick-title" className="mt-1 break-words font-mono text-headline-sm font-bold text-on-surface">{allocation.customerItemCode}</h2><p className="mt-1 font-body text-body-sm text-on-surface">Internal item code · <span className="font-mono font-semibold">{allocation.internalItemCode}</span></p><p className="mt-1 font-body text-body-sm text-text-grey">{allocation.itemName}</p></div><span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-status-pending/10 px-3 py-1.5 font-label text-label-xs font-semibold text-on-surface"><Package size={15} aria-hidden="true" /> {allocation.allocatedCartons} cartons</span></header>

    <div className="rounded-2xl border border-outline-variant/50 bg-surface-white p-4 shadow-elevation-1 sm:p-5"><p className="font-label text-label-sm font-semibold text-text-grey">FIFO / FEFO source checklist</p><ol className="mt-3 space-y-2"><li className="flex items-start justify-between gap-3"><span className="font-body text-body-sm text-on-surface">Lot <strong>{allocation.lotNumber}</strong></span><span className="font-body text-body-xs text-text-grey">Rank {allocation.fifoRank}</span></li><li className="flex items-start gap-2 font-body text-body-sm text-on-surface"><MapPin size={17} className="mt-0.5 shrink-0 text-text-grey" aria-hidden="true" />{allocation.locationLabel}</li><li className="flex items-start gap-2 font-body text-body-sm text-on-surface"><QrCode size={17} className="mt-0.5 shrink-0 text-text-grey" aria-hidden="true" />Source pallet <strong className="font-mono">{allocation.palletId}</strong></li></ol><p className="mt-3 rounded-lg bg-surface-light-grey/50 px-3 py-2 font-body text-body-md text-on-surface">Go to the listed location and Pallet ID, confirm the item and lot, then enter the cartons picked. No scan is needed during picking.</p></div>

    <form onSubmit={submit} className="space-y-4 rounded-2xl border border-outline-variant/50 bg-surface-white p-4 shadow-elevation-1 sm:p-5">
      <div className="grid gap-4 sm:grid-cols-2"><label className="block"><span className="mb-1.5 block font-label text-label-sm font-semibold text-on-surface">{outcome === "picked" ? "Good cartons physically picked" : "Good cartons physically confirmed"}</span><input value={actualCartons} onChange={(e) => { operationRequestId.current = null; setActualCartons(e.target.value); }} type="number" min={outcome === "picked" ? "1" : "0"} max={allocationRemaining} step="1" inputMode="numeric" aria-describedby="pick-quantity-help" className="min-h-14 w-full rounded-xl border border-outline-variant bg-surface-white px-3 font-mono text-body-md text-on-surface focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy" /><span id="pick-quantity-help" className="mt-1 block font-body text-body-md text-text-grey">{allocationRemaining} cartons remain on this allocation · source pallet has {allocation.sourceRemainingCartons} cartons before this pick.</span></label><fieldset><legend className="mb-1.5 font-label text-label-sm font-semibold text-on-surface">Pick result</legend><div className="flex flex-wrap gap-2">{(["picked", "short", "damaged"] as const).map((value) => <label key={value} className={`inline-flex min-h-14 cursor-pointer items-center gap-2 rounded-lg border px-3 font-label text-label-sm capitalize focus-within:ring-2 focus-within:ring-brand-navy ${outcome === value ? "border-brand-navy bg-brand-navy/5 text-on-surface" : "border-outline-variant text-text-grey"}`}><input type="radio" name="pick-outcome" value={value} checked={outcome === value} onChange={() => { operationRequestId.current = null; setOutcome(value); }} className="accent-brand-navy" />{value}</label>)}</div></fieldset></div>
      {(outcome !== "picked") && <label className="block"><span className="mb-1.5 block font-label text-label-sm font-semibold text-on-surface">Reason for short quantity or damage</span><select value={reason} onChange={(e) => { operationRequestId.current = null; setReason(e.target.value); }} className="min-h-14 w-full rounded-xl border border-outline-variant bg-surface-white px-3 font-body text-body-md text-on-surface focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy"><option value="">Choose a reason</option>{REASONS.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>}

      {feedback && <div role={feedback.kind === "error" ? "alert" : "status"} className={`rounded-xl border p-3 ${feedback.kind === "error" ? "border-status-held/40 bg-status-held/5" : "border-status-available/40 bg-status-available/5"}`}><p className="flex items-center gap-2 font-label text-body-sm font-semibold text-on-surface">{feedback.kind === "error" ? <AlertTriangle size={17} aria-hidden="true" /> : <CheckCircle2 size={17} aria-hidden="true" />}{feedback.title}</p><p className="mt-1 font-body text-body-md text-text-grey">{feedback.detail}</p></div>}
      <button type="submit" disabled={busy} className="min-h-16 w-full rounded-xl bg-brand-navy px-4 font-label text-body-md font-bold text-surface-white hover:bg-brand-navy/90 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2 disabled:cursor-wait disabled:opacity-60">{busy ? "Recording pick…" : "Confirm picked quantity"}</button>
    </form>
    {allocation.sourceRemainingCartons > allocation.allocatedCartons && <p className="flex items-start gap-2 rounded-xl border border-outline-variant/50 bg-surface-light-grey/40 p-3 font-body text-body-xs text-text-grey"><Package size={16} className="mt-0.5 shrink-0" aria-hidden="true" />The unpicked balance stays on source pallet {allocation.palletId} at {allocation.locationLabel}. If you physically separate it, record a child pallet before moving it.</p>}
  </section>;
}

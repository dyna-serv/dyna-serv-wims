"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Clock, Loader2, Plus, Trash2 } from "@/components/ui/icons";
import type { InboundInspectionDispositionResult } from "@/lib/actions/receiving-inspection-disposition";
import type { InboundPalletHoldSlice, InboundPalletDispositionOutcome } from "@/lib/receiving/inbound-pallet-disposition";

type LocationOption = { id: string; label: string; remainingCbm: number; occupied: boolean };
type OutcomeDraft = InboundPalletDispositionOutcome & { key: string };

export function InboundPalletDispositionForm(props: {
  caseId: string;
  caseVersion: number;
  holds: InboundPalletHoldSlice[];
  locations: LocationOption[];
  isAdministrator: boolean;
  recipientPartyId: string;
  itemUom: string;
  action: (input: {
    caseId: string;
    idempotencyKey: string;
    expectedCaseVersion: number;
    mode: "hold" | "terminal";
    holds: InboundPalletHoldSlice[];
    outcomes: InboundPalletDispositionOutcome[];
    holdReason?: string;
  }) => Promise<InboundInspectionDispositionResult>;
}) {
  const router = useRouter();
  const initial = useMemo<OutcomeDraft[]>(() => props.holds.map((hold, index) => ({
    key: `${hold.id}:1`, outcomeLineKey: `${hold.id}:1`, sourceHoldId: hold.id,
    type: "store", cartons: hold.cartons, quantity: hold.quantity, spqSnapshot: hold.spq,
    destinationLocationId: props.locations.find((location) => !location.occupied)?.id,
  })), [props.holds, props.locations]);
  const [outcomes, setOutcomes] = useState(initial);
  const [holdReason, setHoldReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [terminalConfirmed, setTerminalConfirmed] = useState(false);
  const idempotencyKey = useRef<string | null>(null);
  const [confirmedHolds, setConfirmedHolds] = useState<Set<string>>(() => new Set());
  const totals = new Map<string, number>();
  for (const row of outcomes) totals.set(row.sourceHoldId, (totals.get(row.sourceHoldId) ?? 0) + row.cartons);
  const valid = props.holds.every((hold) => totals.get(hold.id) === hold.cartons)
    && props.holds.every((hold) => confirmedHolds.has(hold.id))
    && outcomes.every((row) => row.cartons > 0 && row.quantity === row.cartons * row.spqSnapshot
      && (row.type !== "store" || Boolean(row.destinationLocationId))
      && (row.type !== "return_to_party" || Boolean(row.recipientPartyId === props.recipientPartyId && row.physicalAttested && row.reason?.trim()))
      && (row.type !== "write_off" || Boolean(props.isAdministrator && row.administratorConfirmed && row.physicalAttested && row.reason?.trim())));

  function update(key: string, patch: Partial<OutcomeDraft>) {
    setOutcomes((current) => current.map((row) => row.key === key ? { ...row, ...patch } : row));
  }
  function addSplit(hold: InboundPalletHoldSlice) {
    const key = `${hold.id}:${crypto.randomUUID()}`;
    setOutcomes((current) => [...current, { key, outcomeLineKey: key, sourceHoldId: hold.id,
      type: "store", cartons: 0, quantity: 0, spqSnapshot: hold.spq,
      destinationLocationId: props.locations.find((location) => !location.occupied)?.id }]);
  }
  async function submit(mode: "hold" | "terminal") {
    setBusy(true);
    setFeedback(null);
    idempotencyKey.current ??= crypto.randomUUID();
    let result: InboundInspectionDispositionResult;
    try {
      result = await props.action({ caseId: props.caseId, idempotencyKey: idempotencyKey.current,
        expectedCaseVersion: props.caseVersion, mode, holds: props.holds,
        outcomes: mode === "terminal" ? outcomes.map(({ key: _key, ...row }) => row) : [], holdReason });
    } catch {
      setBusy(false);
      setFeedback({ ok: false, text: "The response could not be confirmed. Retry this same action to check whether it was recorded." });
      return;
    }
    setBusy(false);
    // A typed failure is a completed response; corrected input must use a new
    // key. Only an uncertain thrown response retains the prior key for replay.
    idempotencyKey.current = null;
    setFeedback(result.ok
      ? { ok: true, text: result.status === "open" ? "Hold recorded. The case remains open and stock stays unavailable."
        : `Disposition recorded. Inspection case ${result.status}.${result.wrrConfirmed ? " WRR receiving is confirmed." : ""}` }
      : { ok: false, text: result.code === "hold_manifest_incomplete"
        ? "The pallet hold details are still loading or incomplete. Refresh the case and try again."
        : "The disposition was not recorded. Check the pallet quantities and location choices, then try again." });
    if (result.ok) {
      if (result.status !== "open") setTerminalConfirmed(true);
      router.refresh();
    }
  }

  return <section aria-labelledby="inbound-disposition-heading" className="space-y-5 rounded-2xl border border-border bg-surface p-4 shadow-elevation-1 sm:p-6">
    <div>
      <h2 id="inbound-disposition-heading" className="font-heading text-lg font-bold text-text-primary">Resolve inbound pallet quantities</h2>
      <p className="mt-1 text-sm text-text-secondary">Choose a physical outcome for every carton. Totals must match each held pallet before stock can move.</p>
    </div>
    {props.holds.length === 0 ? <p role="status" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">Pallet hold details are not available yet. Keep the case open and refresh after receiving finishes.</p> : null}
    <div className="space-y-4">
      {props.holds.map((hold) => {
        const rows = outcomes.filter((row) => row.sourceHoldId === hold.id);
        const assigned = rows.reduce((sum, row) => sum + row.cartons, 0);
        return <article key={hold.id} className="rounded-xl border border-border p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><h3 className="font-mono text-base font-bold text-text-primary">{hold.palletCode}</h3><p className="mt-1 text-sm text-text-secondary">Inspection location: {hold.locationLabel ?? "Inspection"}</p><p className="mt-1 text-sm text-text-secondary">{hold.cartons} cartons · {hold.quantity} {props.itemUom} · {hold.spq} per carton</p></div>
            <span className={`rounded-full px-3 py-1 text-xs font-semibold ${assigned === hold.cartons ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`} aria-live="polite">Assigned {assigned} of {hold.cartons}</span>
          </div>
          <label className="mt-3 flex min-h-11 items-center gap-2 text-sm font-medium text-text-primary">
            <input type="checkbox" checked={confirmedHolds.has(hold.id)} onChange={(event) => setConfirmedHolds((current) => {
              const next = new Set(current);
              if (event.target.checked) next.add(hold.id); else next.delete(hold.id);
              return next;
            })}/>
            I matched Pallet ID {hold.palletCode} at this Inspection location
          </label>
          <div className="mt-4 space-y-3">
            {rows.map((row) => <div key={row.key} className="grid gap-3 rounded-lg bg-background p-3 sm:grid-cols-2 lg:grid-cols-4">
              <div><label htmlFor={`outcome-${row.key}`} className="text-xs font-semibold text-text-secondary">Physical outcome</label><select id={`outcome-${row.key}`} value={row.type} onChange={(event) => update(row.key, { type: event.target.value as OutcomeDraft["type"] })} className="mt-1 h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm"><option value="store">Store in Storage</option><option value="return_to_party">Return to supplier</option>{props.isAdministrator ? <option value="write_off">Write off</option> : null}</select></div>
              <div><label htmlFor={`cartons-${row.key}`} className="text-xs font-semibold text-text-secondary">Cartons</label><input id={`cartons-${row.key}`} type="number" inputMode="numeric" min={0} max={hold.cartons} value={row.cartons} onChange={(event) => { const cartons = Math.max(0, Number(event.target.value) || 0); update(row.key, { cartons, quantity: cartons * row.spqSnapshot }); }} className="mt-1 h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm"/><p className="mt-1 text-xs text-text-secondary">{row.quantity} {props.itemUom}</p></div>
              {row.type === "store" ? <div><label htmlFor={`location-${row.key}`} className="text-xs font-semibold text-text-secondary">Storage location</label><select id={`location-${row.key}`} value={row.destinationLocationId ?? ""} onChange={(event) => update(row.key, { destinationLocationId: event.target.value || undefined })} className="mt-1 h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm"><option value="">Choose location</option>{props.locations.map((location) => <option key={location.id} value={location.id} disabled={location.occupied}>{location.label} · {location.occupied ? "Occupied" : `${location.remainingCbm.toFixed(2)} m³ remaining`}</option>)}</select></div> : <div><label htmlFor={`recipient-${row.key}`} className="text-xs font-semibold text-text-secondary">Return to supplier</label><select id={`recipient-${row.key}`} value={row.recipientPartyId ?? props.recipientPartyId} onChange={(event) => update(row.key, { recipientPartyId: event.target.value })} className="mt-1 h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm"><option value={props.recipientPartyId}>Original supplier</option></select></div>}
              {row.type !== "store" ? <div><label htmlFor={`reason-${row.key}`} className="text-xs font-semibold text-text-secondary">Reason</label><input id={`reason-${row.key}`} value={row.reason ?? ""} onChange={(event) => update(row.key, { reason: event.target.value })} className="mt-1 h-11 w-full rounded-lg border border-border bg-surface px-3 text-sm"/></div> : null}
              {row.type !== "store" ? <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={row.physicalAttested === true} onChange={(event) => update(row.key, { physicalAttested: event.target.checked })}/>Physical departure/removal confirmed</label> : null}
              {row.type === "write_off" ? <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={row.administratorConfirmed === true} onChange={(event) => update(row.key, { administratorConfirmed: event.target.checked })}/>I confirm this write-off</label> : null}
              <button type="button" aria-label={`Remove outcome for ${hold.palletCode}`} disabled={rows.length === 1} onClick={() => setOutcomes((current) => current.filter((candidate) => candidate.key !== row.key))} className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-border px-3 text-sm font-semibold text-text-secondary disabled:opacity-40"><Trash2 size={16}/>Remove split</button>
            </div>)}
          </div>
          <button type="button" onClick={() => addSplit(hold)} className="mt-3 inline-flex h-11 items-center gap-2 rounded-lg border border-primary/30 px-3 text-sm font-semibold text-primary"><Plus size={16}/>Split cartons to another outcome</button>
        </article>;
      })}
    </div>
    <div><label htmlFor="hold-reason" className="text-sm font-semibold text-text-primary">Hold reason</label><textarea id="hold-reason" value={holdReason} onChange={(event) => setHoldReason(event.target.value)} rows={2} className="mt-1 w-full rounded-lg border border-border bg-surface p-3 text-sm" placeholder="Why should this case remain on hold?"/></div>
    {feedback ? <p role={feedback.ok ? "status" : "alert"} className={`rounded-lg p-3 text-sm ${feedback.ok ? "bg-emerald-50 text-emerald-900" : "bg-rose-50 text-rose-900"}`}>{feedback.text}</p> : null}
    <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
      <button type="button" disabled={busy || holdReason.trim().length < 3} onClick={() => void submit("hold")} className="inline-flex h-12 items-center justify-center gap-2 rounded-lg border border-border px-5 text-sm font-semibold disabled:opacity-50">{busy ? <Loader2 size={17} className="animate-spin"/> : <Clock size={17}/>}Keep on hold</button>
      <button type="button" disabled={busy || terminalConfirmed || !valid || props.holds.length === 0} onClick={() => void submit("terminal")} className="inline-flex h-16 w-full items-center justify-center gap-2 rounded-lg bg-brand-navy px-5 text-sm font-bold text-white disabled:opacity-50 sm:w-auto">{busy ? <Loader2 size={17} className="animate-spin"/> : <CheckCircle2 size={17}/>}Confirm disposition</button>
    </div>
  </section>;
}

"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { AlertTriangle, Camera, CheckCircle2, Info, MapPin, QrCode } from "@/components/ui/icons";
import { ReceivingStepBackLink } from "@/components/receiving/ReceivingStepBackLink";
import { ReceivingStepper } from "@/components/receiving/ReceivingStepper";
import { normalisePalletId } from "@/lib/receiving/loop-rules";

const MobileQRScanner = dynamic(
  () => import("@/components/barcode/MobileQRScanner").then((module) => module.MobileQRScanner),
  { ssr: false, loading: () => <p role="status" className="p-3 text-center font-body text-body-sm text-text-grey">Loading camera scanner…</p> },
);

const PICKING_STEPS = [
  { id: "scan", label: "Scan Pallet", description: "Verify source pallet" },
  { id: "confirm", label: "Confirm Picking", description: "Record actual cartons" },
] as const;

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
  pickedUnits?: number;
  releasedCartons?: number;
  sourceRemainingCartons: number;
  status?: string;
};

export type PalletPickObservation = {
  allocationId: string;
  operationRequestId: string;
  actualCartons: number;
  outcome: "picked" | "short" | "damaged";
  reason?: string;
};

type ActionResult = { ok: true; pickedCartons: number; remainingDemand: number } | { ok: false; code: string; message: string; nextAction: string };
type Props = {
  pickListNumber: string;
  allocations: PalletPickAllocation[];
  allPicked?: boolean;
  onConfirmPick: (palletId: string, allocationId: string, actualCartons: number, operationRequestId: string) => Promise<ActionResult>;
  onReportIssue?: (observation: PalletPickObservation) => Promise<ActionResult>;
};

const REASONS = ["Short quantity", "Damage found", "Wrong item or lot", "Pallet contents do not match", "Other"] as const;
const PALLET_QR_REMINDER = "Reminder: If picking only part of this pallet, leave the pallet QR attached to the remaining cartons. Remove the QR only when the entire pallet is dispatched. Re-palletized cartons need a new pallet QR.";

export function PalletPickPanel({ pickListNumber, allocations, allPicked = false, onConfirmPick, onReportIssue }: Props) {
  const router = useRouter();
  const ordered = useMemo(() => [...allocations].sort((a, b) => a.fifoRank - b.fifoRank || a.locationLabel.localeCompare(b.locationLabel) || a.palletId.localeCompare(b.palletId)), [allocations]);
  const [step, setStep] = useState<"scan" | "confirm">(allPicked ? "confirm" : "scan");
  const [scanValue, setScanValue] = useState("");
  const [cameraOpen, setCameraOpen] = useState(false);
  const [scannedPalletId, setScannedPalletId] = useState("");
  const [actualCartonsByAllocation, setActualCartonsByAllocation] = useState<Record<string, number>>({});
  const [operationRequestIds, setOperationRequestIds] = useState<Record<string, string>>({});
  const [locallyPicked, setLocallyPicked] = useState<Record<string, number>>({});
  const [reason, setReason] = useState("");
  const [issueOutcome, setIssueOutcome] = useState<"picked" | "short" | "damaged">("short");
  const [issueAllocationId, setIssueAllocationId] = useState("");
  const [busyAllocationId, setBusyAllocationId] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "error" | "success"; title: string; detail: string } | null>(null);
  const allocationSnapshot = allocations.map((row) => `${row.allocationId}:${row.pickedCartons}:${row.releasedCartons ?? 0}`).join("|");
  const scannedRows = ordered.filter((row) => normalisePalletId(row.palletId) === normalisePalletId(scannedPalletId));
  const palletGroups = useMemo(() => {
    const grouped = new Map<string, PalletPickAllocation[]>();
    for (const row of ordered) grouped.set(row.palletId, [...(grouped.get(row.palletId) ?? []), row]);
    return [...grouped.entries()].map(([palletId, rows]) => ({ palletId, rows }));
  }, [ordered]);

  useEffect(() => {
    setLocallyPicked({});
  }, [allocationSnapshot]);

  useEffect(() => {
    if (allPicked) setStep("confirm");
  }, [allPicked]);

  function pickedFor(row: PalletPickAllocation) {
    return row.pickedCartons + (locallyPicked[row.allocationId] ?? 0);
  }

  function remainingFor(row: PalletPickAllocation) {
    return Math.max(0, row.allocatedCartons - pickedFor(row) - (row.releasedCartons ?? 0));
  }

  function availableFor(row: PalletPickAllocation) {
    return Math.max(0, row.sourceRemainingCartons - (locallyPicked[row.allocationId] ?? 0));
  }

  function maximumFor(row: PalletPickAllocation) {
    return Math.min(remainingFor(row), availableFor(row));
  }

  function selectedFor(row: PalletPickAllocation) {
    return Math.min(maximumFor(row), Math.max(0, actualCartonsByAllocation[row.allocationId] ?? maximumFor(row)));
  }

  const scannedPickIsPartial = scannedRows.some((row) => selectedFor(row) < remainingFor(row));
  const completedPickIsPartial = allocations.some((row) => row.pickedCartons < Math.max(0, row.allocatedCartons - (row.releasedCartons ?? 0)));
  const palletQrReminder = <p role="note" className="mt-2 flex items-start gap-2 rounded-lg border border-brand-navy/20 bg-brand-navy/5 px-2.5 py-2 font-body text-body-xs text-on-surface">
    <Info size={15} className="mt-0.5 shrink-0 text-brand-navy" aria-hidden="true" />
    <span>{PALLET_QR_REMINDER}</span>
  </p>;

  function processScan(rawValue: string) {
    const scanned = normalisePalletId(rawValue);
    if (!scanned) {
      setFeedback({ kind: "error", title: "Scan a source Pallet ID", detail: "Use a Pallet ID assigned to this Pick List." });
      return;
    }
    const matching = ordered.filter((row) => normalisePalletId(row.palletId) === scanned);
    if (!matching.length) {
      setScannedPalletId("");
      setFeedback({ kind: "error", title: "Pallet is not assigned to this Pick List", detail: "Check the Pallet ID and scan one of the listed source pallets." });
      setScanValue("");
      return;
    }
    if (matching.every((row) => maximumFor(row) <= 0)) {
      setScannedPalletId("");
      setFeedback({ kind: "error", title: "This pallet has no cartons left to pick", detail: "Scan another allocated source pallet with cartons remaining." });
      setScanValue("");
      return;
    }
    setScannedPalletId(matching[0].palletId);
    setScanValue("");
    setIssueAllocationId("");
    setFeedback(null);
    setStep("confirm");
  }

  function submitScan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    processScan(scanValue);
  }

  function handleCameraScan(payload: string) {
    setCameraOpen(false);
    processScan(payload);
  }

  async function confirmAllocation(row: PalletPickAllocation) {
    if (busyAllocationId) return;
    const actualCartons = selectedFor(row);
    const maximum = maximumFor(row);
    if (!Number.isInteger(actualCartons) || actualCartons < 1 || actualCartons > maximum) {
      setFeedback({ kind: "error", title: "Check the carton quantity", detail: `Enter a whole-carton quantity from 1 to ${maximum}.` });
      return;
    }
    setBusyAllocationId(row.allocationId);
    setFeedback(null);
    try {
      const operationRequestId = operationRequestIds[row.allocationId] ?? crypto.randomUUID();
      if (!operationRequestIds[row.allocationId]) setOperationRequestIds((current) => ({ ...current, [row.allocationId]: operationRequestId }));
      const result = await onConfirmPick(row.palletId, row.allocationId, actualCartons, operationRequestId);
      if (!result.ok) {
        setFeedback({ kind: "error", title: "Pick was not recorded", detail: `${result.message} ${result.nextAction}` });
        return;
      }
      setOperationRequestIds((current) => { const next = { ...current }; delete next[row.allocationId]; return next; });
      setLocallyPicked((current) => ({ ...current, [row.allocationId]: (current[row.allocationId] ?? 0) + actualCartons }));
      setFeedback({ kind: "success", title: "Pick confirmed", detail: `${actualCartons} cartons were recorded for ${row.itemName}, lot ${row.lotNumber}.` });
      const allocationWillBeComplete = remainingFor(row) - actualCartons <= 0;
      const allScannedAllocationsComplete = scannedRows.every((entry) => entry.allocationId === row.allocationId ? allocationWillBeComplete : remainingFor(entry) <= 0);
      if (allScannedAllocationsComplete) setStep("scan");
      router.refresh();
    } catch {
      setFeedback({ kind: "error", title: "Pick could not be confirmed", detail: "The server did not confirm this pick. Refresh to check its status, then retry if the allocation is still open." });
    } finally {
      setBusyAllocationId("");
    }
  }

  async function submitIssue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const row = scannedRows.find((entry) => entry.allocationId === issueAllocationId);
    const count = Number(actualCartonsByAllocation[issueAllocationId] ?? 0);
    const remaining = row ? remainingFor(row) : 0;
    if (!row || !Number.isInteger(count) || count < 0 || count > remaining || !reason.trim()) {
      setFeedback({ kind: "error", title: "Check the issue details", detail: `Enter a whole-carton count from 0 to ${remaining} and choose a reason.` });
      return;
    }
    setBusyAllocationId(row.allocationId);
    try {
      if (!onReportIssue) return;
      const result = await onReportIssue({ allocationId: row.allocationId, operationRequestId: crypto.randomUUID(), actualCartons: count, outcome: issueOutcome, reason });
      const recorded = result.ok || (!result.ok && result.code === "pick_exception_recorded");
      setFeedback({ kind: recorded ? "success" : "error", title: recorded ? "Picking issue recorded" : "Issue was not recorded", detail: recorded ? "Picking remains blocked until the source quantity or condition is reconciled and approved." : `${result.message} ${result.nextAction}` });
      if (recorded) router.refresh();
    } catch {
      setFeedback({ kind: "error", title: "Issue could not be recorded", detail: "Refresh the Pick List and review the current source allocation before retrying." });
    } finally {
      setBusyAllocationId("");
    }
  }

  return <section aria-label="Pick pallet workflow" className="space-y-0">
    <ReceivingStepper current={step} completed={step === "confirm" ? ["scan"] : []} steps={[...PICKING_STEPS]} ariaLabel="Picking progress" />
    {step === "scan" && !allPicked ? (
      <ReceivingStepBackLink href="/outgoing?tab=picking" />
    ) : (
      <ReceivingStepBackLink onClick={() => { setStep("scan"); setFeedback(null); }} />
    )}

    <section className="mt-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
      {step === "scan" ? <>
        <p className="font-label text-body-xs font-semibold uppercase tracking-wide text-text-grey">Pick List · {pickListNumber}</p>
        <h2 className="mt-1 font-heading text-body-lg font-bold text-on-surface">{allPicked ? "Picking confirmed" : "Scan Pallet"}</h2>
        <p className="mt-1 font-body text-body-sm text-text-grey">{allPicked ? "All carton quantities are saved. Review the confirmed pallet and item/lot quantities below." : "Scan any allocated source pallet. Its item, lot, location, and required cartons are listed below."}</p>
        {scannedPalletId && <p role="status" className="mt-2 rounded-lg border border-status-available/30 bg-status-available/5 px-3 py-2 font-body text-body-xs text-on-surface">Last verified pallet: <span className="font-mono font-semibold">{scannedPalletId}</span>. Confirmed carton quantities remain saved in the allocation list below.</p>}

        <div className="mt-3 space-y-2" aria-label="Allocated source pallets">
          {palletGroups.map((group) => <article key={group.palletId} className="rounded-lg border border-outline-variant/40 p-3">
            <h3 className="font-mono text-body-sm font-bold text-brand-navy">{group.palletId}</h3>
            <ul className="mt-2 divide-y divide-outline-variant/30">
              {group.rows.map((row) => <li key={row.allocationId} className="py-2 first:pt-0 last:pb-0">
                <p className="font-label text-body-sm font-semibold text-on-surface">{row.internalItemCode} · {row.itemName}</p>
                <p className="mt-0.5 text-body-xs text-text-grey">Lot {row.lotNumber} · <MapPin size={12} className="inline" aria-hidden="true" /> {row.locationLabel}</p>
                <p className="mt-0.5 font-mono text-body-xs text-on-surface">Required {row.allocatedCartons} cartons · {pickedFor(row)} picked · {remainingFor(row)} remaining</p>
              </li>)}
            </ul>
          </article>)}
        </div>
        {palletQrReminder}
        {!allPicked && <>
          <form onSubmit={submitScan} className="mt-3 flex gap-2">
            <label className="sr-only" htmlFor="source-pallet-scan">Source Pallet ID</label>
            <input id="source-pallet-scan" autoComplete="off" autoCapitalize="characters" spellCheck={false} value={scanValue} onChange={(event) => setScanValue(event.target.value)} placeholder="Enter Pallet ID" className="min-h-11 min-w-0 flex-1 rounded-lg border border-outline-variant bg-surface-white px-3 font-mono text-body-sm text-on-surface placeholder:font-body placeholder:text-text-grey focus-visible:outline-2 focus-visible:outline-brand-navy" />
            <button type="submit" className="min-h-11 shrink-0 rounded-lg bg-brand-navy px-4 font-label text-body-sm font-bold text-surface-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy">Scan</button>
          </form>
          <button type="button" aria-expanded={cameraOpen} aria-controls="source-pallet-camera" onClick={() => setCameraOpen((open) => !open)} className="mt-2 inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-brand-navy/30 bg-surface-white px-3 font-label text-label-sm font-semibold text-brand-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy"><Camera size={15} aria-hidden="true" />{cameraOpen ? "Close camera" : "Scan with camera"}</button>
          {cameraOpen && <div id="source-pallet-camera" className="mt-2 rounded-lg border border-outline-variant/50 bg-surface-light-grey/30 p-2"><MobileQRScanner onScan={handleCameraScan} /></div>}
        </>}
      </> : allPicked ? <div role="status" className="py-2">
        <h2 className="font-heading text-body-lg font-bold text-on-surface">Picking confirmed</h2>
        <p className="mt-1 font-body text-body-sm text-text-grey">All required pallet and item/lot quantities are recorded. Submit the completed picking record below for Supervisor Dispatch Approval.</p>
        {completedPickIsPartial && palletQrReminder}
      </div> : <>
        <p className="font-label text-body-xs font-semibold uppercase tracking-wide text-text-grey">Pick List · {pickListNumber}</p>
        <h2 className="mt-1 font-heading text-body-lg font-bold text-on-surface">Confirm Picking</h2>
        <p className="mt-1 font-body text-body-sm text-text-grey">Verified pallet: <span className="font-mono font-semibold text-brand-navy">{scannedPalletId}</span></p>
        {scannedPickIsPartial && palletQrReminder}
        <div className="mt-3 space-y-2">
          {scannedRows.map((row) => {
            const remaining = remainingFor(row);
            const available = availableFor(row);
            const maximum = maximumFor(row);
            const selected = selectedFor(row);
            return <article key={row.allocationId} className="rounded-lg border border-outline-variant/50 p-3">
              <h3 className="font-label text-body-sm font-semibold text-on-surface">{row.internalItemCode} · {row.itemName}</h3>
              <p className="mt-0.5 text-body-xs text-text-grey">Lot {row.lotNumber} · <MapPin size={12} className="inline" aria-hidden="true" /> {row.locationLabel}</p>
              <dl className="mt-2 grid grid-cols-3 gap-2 rounded-lg bg-surface-light-grey/30 p-2 text-body-xs">
                <div><dt className="text-text-grey">Requested</dt><dd className="font-mono font-bold">{row.allocatedCartons} cartons</dd></div>
                <div><dt className="text-text-grey">Available</dt><dd className="font-mono font-bold">{available} cartons</dd></div>
                <div><dt className="text-text-grey">Remaining</dt><dd className="font-mono font-bold">{remaining} cartons</dd></div>
              </dl>
              {available < remaining && <p className="mt-2 rounded-md border border-status-pending/30 bg-status-pending/5 px-2 py-1.5 text-body-xs text-on-surface">Available cartons are below the remaining allocation. Report the shortage and provide a reason.</p>}
              <label htmlFor={`actual-cartons-${row.allocationId}`} className="mt-2 block font-label text-label-sm font-semibold text-on-surface">Actual cartons to pick</label>
              <div className="mt-1 flex items-center gap-2">
                <button type="button" aria-label={`Decrease cartons for ${row.itemName}`} disabled={selected <= 0} onClick={() => setActualCartonsByAllocation((current) => ({ ...current, [row.allocationId]: Math.max(0, selected - 1) }))} className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-outline-variant text-lg font-bold text-brand-navy disabled:opacity-40">−</button>
                <input id={`actual-cartons-${row.allocationId}`} type="number" min="0" max={maximum} step="1" inputMode="numeric" value={selected} onChange={(event) => setActualCartonsByAllocation((current) => ({ ...current, [row.allocationId]: Math.min(maximum, Math.max(0, Number(event.target.value) || 0)) }))} className="h-10 min-w-0 flex-1 rounded-lg border border-outline-variant px-3 text-center font-mono text-body-md font-bold focus-visible:outline-2 focus-visible:outline-brand-navy" />
                <button type="button" aria-label={`Increase cartons for ${row.itemName}`} disabled={selected >= maximum} onClick={() => setActualCartonsByAllocation((current) => ({ ...current, [row.allocationId]: Math.min(maximum, selected + 1) }))} className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-outline-variant text-lg font-bold text-brand-navy disabled:opacity-40">+</button>
              </div>
              <button type="button" onClick={() => void confirmAllocation(row)} disabled={Boolean(busyAllocationId) || maximum <= 0 || selected <= 0} className="mt-2 min-h-11 w-full rounded-lg bg-brand-navy px-3 font-label text-body-sm font-bold text-surface-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy disabled:opacity-60">
                {busyAllocationId === row.allocationId ? "Confirming…" : `Confirm Picking — ${selected} Cartons`}
              </button>
              {row.status !== "short" && remaining > 0 && <details className="mt-1.5"><summary className="min-h-10 cursor-pointer rounded-lg px-1 py-2 font-label text-label-sm font-semibold text-brand-navy">Report shortage or issue</summary><form onSubmit={submitIssue} className="mt-2 space-y-2"><label className="block font-label text-label-sm font-semibold">Observed result<select value={issueOutcome} onChange={(event) => setIssueOutcome(event.target.value as "picked" | "short" | "damaged")} className="mt-1 min-h-10 w-full rounded-lg border border-outline-variant bg-white px-3"><option value="picked">Partial good quantity</option><option value="short">Short / missing quantity</option><option value="damaged">Damaged cartons</option></select></label><label className="block font-label text-label-sm font-semibold">Good cartons found<input type="number" min="0" max={remaining} step="1" inputMode="numeric" value={issueAllocationId === row.allocationId ? actualCartonsByAllocation[row.allocationId] ?? 0 : 0} onChange={(event) => { setIssueAllocationId(row.allocationId); setActualCartonsByAllocation((current) => ({ ...current, [row.allocationId]: Math.min(remaining, Math.max(0, Number(event.target.value) || 0)) })); }} className="mt-1 min-h-10 w-full rounded-lg border border-outline-variant px-3 font-mono" /></label><label className="block font-label text-label-sm font-semibold">Reason<select required value={issueAllocationId === row.allocationId ? reason : ""} onChange={(event) => { setIssueAllocationId(row.allocationId); setReason(event.target.value); }} className="mt-1 min-h-10 w-full rounded-lg border border-outline-variant bg-white px-3"><option value="">Choose reason</option>{REASONS.map((option) => <option key={option} value={option}>{option}</option>)}</select></label><button type="submit" disabled={busyAllocationId === row.allocationId} className="min-h-10 w-full rounded-lg border border-outline-variant px-3 font-label text-label-sm font-semibold">Record issue</button></form></details>}
            </article>;
          })}
        </div>
        <button type="button" onClick={() => setStep("scan")} className="mt-3 inline-flex min-h-10 items-center rounded-lg border border-outline-variant px-3 font-label text-label-sm font-semibold text-brand-navy">Scan another allocated pallet</button>
      </>}

      {feedback && <div role={feedback.kind === "error" ? "alert" : "status"} className={`mt-3 rounded-lg border p-2.5 ${feedback.kind === "error" ? "border-status-held/40 bg-status-held/5" : "border-status-available/40 bg-status-available/5"}`}><p className="flex items-center gap-2 font-label text-body-sm font-semibold text-on-surface">{feedback.kind === "error" ? <AlertTriangle size={16} aria-hidden="true" /> : <CheckCircle2 size={16} aria-hidden="true" />}{feedback.title}</p><p className="mt-1 font-body text-body-sm text-text-grey">{feedback.detail}</p></div>}
    </section>
  </section>;
}

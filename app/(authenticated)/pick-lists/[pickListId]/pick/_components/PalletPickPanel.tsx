"use client";

import { useMemo, useState, type FormEvent } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { AlertTriangle, Camera, CheckCircle2, MapPin, QrCode } from "@/components/ui/icons";
import { normalisePalletId } from "@/lib/receiving/loop-rules";

const MobileQRScanner = dynamic(
  () => import("@/components/barcode/MobileQRScanner").then((module) => module.MobileQRScanner),
  { ssr: false, loading: () => <p role="status" className="p-3 text-center font-body text-body-sm text-text-grey">Loading camera scanner…</p> },
);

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
  allocations: PalletPickAllocation[];
  onConfirmPick: (palletId: string, allocationId: string, operationRequestId: string) => Promise<ActionResult>;
  onReportIssue?: (observation: PalletPickObservation) => Promise<ActionResult>;
};

const REASONS = ["Short quantity", "Damage found", "Wrong item or lot", "Pallet contents do not match", "Other"] as const;

export function PalletPickPanel({ allocations, onConfirmPick, onReportIssue }: Props) {
  const router = useRouter();
  const ordered = useMemo(() => [...allocations].sort((a, b) => a.fifoRank - b.fifoRank || a.locationLabel.localeCompare(b.locationLabel) || a.palletId.localeCompare(b.palletId)), [allocations]);
  const [scanValue, setScanValue] = useState("");
  const [cameraOpen, setCameraOpen] = useState(false);
  const [scannedPalletId, setScannedPalletId] = useState("");
  const [actualCartons, setActualCartons] = useState("");
  const [reason, setReason] = useState("");
  const [issueOutcome, setIssueOutcome] = useState<"picked" | "short" | "damaged">("short");
  const [issueAllocationId, setIssueAllocationId] = useState("");
  const [busyAllocationId, setBusyAllocationId] = useState("");
  const [confirmedAllocationIds, setConfirmedAllocationIds] = useState<Set<string>>(() => new Set());
  const [feedback, setFeedback] = useState<{ kind: "error" | "success"; title: string; detail: string } | null>(null);
  const scannedRows = ordered.filter((row) => normalisePalletId(row.palletId) === normalisePalletId(scannedPalletId));
  const confirmedCount = ordered.filter((row) => (row.status === "picked" && row.pickedCartons === row.allocatedCartons) || confirmedAllocationIds.has(row.allocationId)).length;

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
    if (matching.every((row) => row.status === "picked" || confirmedAllocationIds.has(row.allocationId) || row.allocatedCartons - row.pickedCartons - (row.releasedCartons ?? 0) <= 0)) {
      setScannedPalletId("");
      setFeedback({ kind: "error", title: "This pallet was already confirmed", detail: "Scan another source Pallet ID with cartons still assigned." });
      setScanValue("");
      return;
    }
    setScannedPalletId(matching[0].palletId);
    setScanValue("");
    setIssueAllocationId("");
    setFeedback(null);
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
    setBusyAllocationId(row.allocationId);
    setFeedback(null);
    try {
      const result = await onConfirmPick(row.palletId, row.allocationId, crypto.randomUUID());
      if (!result.ok) {
        setFeedback({ kind: "error", title: "Pick was not recorded", detail: `${result.message} ${result.nextAction}` });
        return;
      }
      setConfirmedAllocationIds((current) => new Set(current).add(row.allocationId));
      setFeedback({ kind: "success", title: "Pick confirmed", detail: "The pick was recorded. Scan another assigned Pallet ID if work remains." });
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
    const count = Number(actualCartons);
    const remaining = row ? row.allocatedCartons - row.pickedCartons - (row.releasedCartons ?? 0) : 0;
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

  return <section aria-labelledby="pallet-pick-title" className="rounded-xl border border-outline-variant/50 bg-surface-white p-3 shadow-elevation-1 sm:p-4">
    <div className="flex items-center justify-between gap-3">
      <h2 id="pallet-pick-title" className="font-heading text-title-sm font-bold text-on-surface">Scan source pallet</h2>
      <span aria-live="polite" className="shrink-0 font-label text-label-xs font-semibold text-text-grey">{confirmedCount}/{ordered.length} verified</span>
    </div>
    <p className="mt-1.5 font-body text-body-sm text-text-grey">Scan or enter the pallet ID to verify the pick.</p>

    <form onSubmit={submitScan} className="mt-3 flex gap-2">
      <label className="sr-only" htmlFor="source-pallet-scan">Source Pallet ID</label>
      <input id="source-pallet-scan" autoComplete="off" autoCapitalize="characters" spellCheck={false} value={scanValue} onChange={(event) => setScanValue(event.target.value)} placeholder="Enter or scan Pallet ID" className="min-h-12 min-w-0 flex-1 rounded-lg border border-outline-variant bg-surface-white px-3 font-mono text-body-sm text-on-surface placeholder:font-body placeholder:text-text-grey focus-visible:outline-2 focus-visible:outline-brand-navy" />
      <button type="submit" className="min-h-12 shrink-0 rounded-lg bg-brand-navy px-4 font-label text-body-sm font-bold text-surface-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy">Scan</button>
    </form>
    <button type="button" aria-expanded={cameraOpen} aria-controls="source-pallet-camera" onClick={() => setCameraOpen((open) => !open)} className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-brand-navy/30 bg-surface-white px-3 font-label text-label-sm font-semibold text-brand-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy"><Camera size={16} aria-hidden="true" />{cameraOpen ? "Close camera" : "Scan with camera"}</button>
    {cameraOpen && <div id="source-pallet-camera" className="mt-2 rounded-lg border border-outline-variant/50 bg-surface-light-grey/30 p-2"><MobileQRScanner onScan={handleCameraScan} /></div>}

    {scannedPalletId && <section aria-label={`Verification details for pallet ${scannedPalletId}`} className="mt-3 border-t border-outline-variant/50 pt-3">
      <div className="mb-2 flex items-center gap-2"><QrCode size={17} className="shrink-0 text-brand-navy" aria-hidden="true" /><h3 className="min-w-0 break-words font-mono text-body-sm font-bold tracking-wide text-on-surface">{scannedPalletId}</h3></div>
      <div className="divide-y divide-outline-variant/40">
        {scannedRows.map((row) => {
          const remaining = Math.max(0, row.allocatedCartons - row.pickedCartons - (row.releasedCartons ?? 0));
          const complete = (row.status === "picked" && remaining === 0) || confirmedAllocationIds.has(row.allocationId);
          const pickedUnits = row.pickedUnits ?? (row.allocatedCartons > 0 ? Math.round(row.allocatedUnits * row.pickedCartons / row.allocatedCartons) : 0);
          return <article key={row.allocationId} className="py-2.5 first:pt-0 last:pb-0">
            <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 text-body-sm md:grid-cols-2">
              <div><dt className="text-text-grey">Item Code</dt><dd className="font-semibold">{row.internalItemCode}</dd></div>
              <div><dt className="text-text-grey">Description</dt><dd className="font-semibold">{row.itemName}</dd></div>
              <div><dt className="text-text-grey">Lot</dt><dd className="font-semibold">{row.lotNumber}</dd></div>
              <div><dt className="text-text-grey">Source Location</dt><dd className="inline-flex items-center gap-1 font-semibold"><MapPin size={14} aria-hidden="true" />{row.locationLabel}</dd></div>
              <div><dt className="text-text-grey">Picked Cartons</dt><dd className="font-mono font-semibold">{row.pickedCartons}</dd></div>
              <div><dt className="text-text-grey">Units</dt><dd className="font-mono font-semibold">{pickedUnits.toLocaleString()}</dd></div>
              <div><dt className="text-text-grey">Remaining Cartons</dt><dd className="font-mono font-semibold">{remaining}</dd></div>
            </dl>
            {!complete && row.status !== "short" && <button type="button" onClick={() => void confirmAllocation(row)} disabled={Boolean(busyAllocationId)} className="mt-2 min-h-11 w-full rounded-lg bg-brand-navy px-3 font-label text-label-sm font-bold text-surface-white disabled:opacity-60">{busyAllocationId === row.allocationId ? "Confirming…" : "Confirm Pick"}</button>}
            {row.status !== "short" && <details className="mt-1.5"><summary className="min-h-10 cursor-pointer rounded-lg px-1 py-2 font-label text-label-sm font-semibold text-brand-navy">Report issue</summary><form onSubmit={submitIssue} className="mt-2 space-y-2"><label className="block font-label text-label-sm font-semibold">Observed result<select value={issueOutcome} onChange={(event) => setIssueOutcome(event.target.value as "picked" | "short" | "damaged")} className="mt-1 min-h-11 w-full rounded-lg border border-outline-variant bg-white px-3"><option value="picked">Partial good quantity</option><option value="short">Short / missing quantity</option><option value="damaged">Damaged cartons</option></select></label><label className="block font-label text-label-sm font-semibold">Good cartons found<input type="number" min="0" max={remaining} step="1" inputMode="numeric" value={issueAllocationId === row.allocationId ? actualCartons : ""} onChange={(event) => { setIssueAllocationId(row.allocationId); setActualCartons(event.target.value); }} className="mt-1 min-h-11 w-full rounded-lg border border-outline-variant px-3 font-mono" /></label><label className="block font-label text-label-sm font-semibold">Reason<select value={issueAllocationId === row.allocationId ? reason : ""} onChange={(event) => { setIssueAllocationId(row.allocationId); setReason(event.target.value); }} className="mt-1 min-h-11 w-full rounded-lg border border-outline-variant bg-white px-3"><option value="">Choose reason</option>{REASONS.map((option) => <option key={option} value={option}>{option}</option>)}</select></label><button type="submit" disabled={busyAllocationId === row.allocationId} className="min-h-11 w-full rounded-lg border border-outline-variant px-3 font-label text-label-sm font-semibold">Record issue</button></form></details>}
          </article>;
        })}
      </div>
    </section>}

    {feedback && <div role={feedback.kind === "error" ? "alert" : "status"} className={`mt-3 rounded-lg border p-2.5 ${feedback.kind === "error" ? "border-status-held/40 bg-status-held/5" : "border-status-available/40 bg-status-available/5"}`}><p className="flex items-center gap-2 font-label text-body-sm font-semibold text-on-surface">{feedback.kind === "error" ? <AlertTriangle size={16} aria-hidden="true" /> : <CheckCircle2 size={16} aria-hidden="true" />}{feedback.title}</p><p className="mt-1 font-body text-body-sm text-text-grey">{feedback.detail}</p></div>}
  </section>;
}

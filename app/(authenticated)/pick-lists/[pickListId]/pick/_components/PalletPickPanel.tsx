"use client";

import { useMemo, useState, type FormEvent } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { AlertTriangle, Camera, CheckCircle2, MapPin, Package, QrCode } from "@/components/ui/icons";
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
      setFeedback({ kind: "success", title: "Pick confirmed", detail: `${result.pickedCartons} reserved cartons were confirmed for ${row.customerItemCode} · lot ${row.lotNumber}.` });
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

  return <section aria-labelledby="pallet-pick-title" className="space-y-3">
      <div className="rounded-xl border border-outline-variant/50 bg-surface-white p-3 shadow-elevation-1 sm:p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 id="pallet-pick-title" className="font-heading text-title-md font-bold text-on-surface">Scan source pallet</h2><span className="font-label text-label-sm font-semibold text-text-grey">{confirmedCount} / {ordered.length} allocations verified</span></div>
      <p className="mb-3 font-body text-body-sm text-text-grey">Scan a reserved Pallet ID with the camera or a handheld scanner. Review its item, lot, location, and reserved cartons before confirming the pick.</p>
      <button type="button" aria-expanded={cameraOpen} aria-controls="source-pallet-camera" onClick={() => setCameraOpen((open) => !open)} className="mb-2 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-brand-navy/25 bg-brand-navy/5 px-3 font-label text-label-sm font-bold text-brand-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy"><Camera size={17} aria-hidden="true" />{cameraOpen ? "Close camera" : "Open camera scanner"}</button>
      {cameraOpen && <div id="source-pallet-camera" className="mb-3 rounded-lg border border-outline-variant/50 bg-surface-light-grey/30 p-2"><MobileQRScanner onScan={handleCameraScan} /></div>}
      <form onSubmit={submitScan} className="flex gap-2">
        <label className="sr-only" htmlFor="source-pallet-scan">Scan source Pallet ID</label>
        <input id="source-pallet-scan" autoComplete="off" value={scanValue} onChange={(event) => setScanValue(event.target.value)} placeholder="Handheld scanner or enter Pallet ID" className="min-h-12 min-w-0 flex-1 rounded-lg border border-outline-variant bg-surface-white px-3 font-mono text-body-md text-on-surface focus-visible:outline-2 focus-visible:outline-brand-navy" />
        <button type="submit" className="min-h-12 shrink-0 rounded-lg bg-brand-navy px-4 font-label text-body-md font-bold text-surface-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy">Scan</button>
      </form>
    </div>

    {scannedPalletId && <section aria-label={`Scanned source pallet ${scannedPalletId}`} className="rounded-xl border border-outline-variant/50 bg-surface-white p-3 shadow-elevation-1 sm:p-4">
      <div className="mb-3 flex items-start gap-2"><QrCode size={18} className="mt-0.5 shrink-0 text-brand-navy" aria-hidden="true" /><div><p className="font-label text-label-sm font-semibold text-text-grey">Source Pallet ID</p><h3 className="break-all font-mono text-body-md font-bold text-on-surface">{scannedPalletId}</h3></div></div>
      <div className="grid gap-2 md:grid-cols-2">
        {scannedRows.map((row) => {
          const remaining = Math.max(0, row.allocatedCartons - row.pickedCartons - (row.releasedCartons ?? 0));
          const complete = (row.status === "picked" && remaining === 0) || confirmedAllocationIds.has(row.allocationId);
          return <article key={row.allocationId} className="rounded-lg border border-outline-variant/50 bg-surface-light-grey/30 p-3">
            <div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="break-words font-label text-label-md font-semibold text-on-surface">{row.customerItemCode}</p><p className="mt-0.5 font-body text-body-sm text-text-grey">{row.itemName} · WIMS item code {row.internalItemCode}</p></div><span className={`shrink-0 rounded-full px-2 py-1 font-label text-label-xs font-semibold ${complete ? "bg-status-available/10 text-status-available" : "bg-status-pending/10 text-on-surface"}`}>{complete ? "Picked" : `${remaining} cartons`}</span></div>
            <dl className="mt-2 grid grid-cols-2 gap-2 font-body text-body-sm"><div><dt className="text-text-grey">Lot</dt><dd className="font-semibold">{row.lotNumber}</dd></div><div><dt className="text-text-grey">Location</dt><dd className="inline-flex items-center gap-1 font-semibold"><MapPin size={14} aria-hidden="true" />{row.locationLabel}</dd></div><div><dt className="text-text-grey">Reserved</dt><dd>{row.allocatedCartons} cartons · {row.allocatedUnits} units</dd></div><div><dt className="text-text-grey">Source remaining</dt><dd>{row.sourceRemainingCartons} cartons</dd></div></dl>
            {!complete && row.status !== "short" && <button type="button" onClick={() => void confirmAllocation(row)} disabled={Boolean(busyAllocationId)} className="mt-3 min-h-11 w-full rounded-lg bg-brand-navy px-3 font-label text-body-sm font-bold text-surface-white disabled:opacity-60">{busyAllocationId === row.allocationId ? "Confirming…" : "Confirm Pick"}</button>}
            {row.status !== "short" && <details className="mt-2"><summary className="min-h-10 cursor-pointer rounded-lg border border-outline-variant px-3 py-2 font-label text-label-sm font-semibold">Report issue</summary><form onSubmit={submitIssue} className="mt-2 space-y-2"><label className="block font-label text-label-sm font-semibold">Observed result<select value={issueOutcome} onChange={(event) => setIssueOutcome(event.target.value as "picked" | "short" | "damaged")} className="mt-1 min-h-11 w-full rounded-lg border border-outline-variant bg-white px-3"><option value="picked">Partial good quantity</option><option value="short">Short / missing quantity</option><option value="damaged">Damaged cartons</option></select></label><label className="block font-label text-label-sm font-semibold">Good cartons found<input type="number" min="0" max={remaining} step="1" inputMode="numeric" value={issueAllocationId === row.allocationId ? actualCartons : ""} onChange={(event) => { setIssueAllocationId(row.allocationId); setActualCartons(event.target.value); }} className="mt-1 min-h-11 w-full rounded-lg border border-outline-variant px-3 font-mono" /></label><label className="block font-label text-label-sm font-semibold">Reason<select value={issueAllocationId === row.allocationId ? reason : ""} onChange={(event) => { setIssueAllocationId(row.allocationId); setReason(event.target.value); }} className="mt-1 min-h-11 w-full rounded-lg border border-outline-variant bg-white px-3"><option value="">Choose reason</option>{REASONS.map((option) => <option key={option} value={option}>{option}</option>)}</select></label><button type="submit" disabled={busyAllocationId === row.allocationId} className="min-h-11 w-full rounded-lg border border-outline-variant px-3 font-label text-label-sm font-semibold">Record issue</button></form></details>}
          </article>;
        })}
      </div>
    </section>}

    {feedback && <div role={feedback.kind === "error" ? "alert" : "status"} className={`rounded-xl border p-3 ${feedback.kind === "error" ? "border-status-held/40 bg-status-held/5" : "border-status-available/40 bg-status-available/5"}`}><p className="flex items-center gap-2 font-label text-body-sm font-semibold text-on-surface">{feedback.kind === "error" ? <AlertTriangle size={17} aria-hidden="true" /> : <CheckCircle2 size={17} aria-hidden="true" />}{feedback.title}</p><p className="mt-1 font-body text-body-sm text-text-grey">{feedback.detail}</p></div>}

    <div className="grid gap-2 sm:grid-cols-2">
      {ordered.map((row) => {
        const remaining = Math.max(0, row.allocatedCartons - row.pickedCartons - (row.releasedCartons ?? 0));
        return <div key={`queue-${row.allocationId}`} className="flex items-center justify-between gap-3 rounded-lg border border-outline-variant/40 bg-surface-white px-3 py-2"><div className="min-w-0"><p className="truncate font-mono text-body-sm font-semibold text-on-surface">{row.palletId}</p><p className="truncate font-body text-body-xs text-text-grey">{row.customerItemCode} · Lot {row.lotNumber} · {row.locationLabel}</p></div><span className="shrink-0 font-label text-label-xs text-text-grey">{remaining ? `${remaining} left` : "Picked"}</span></div>;
      })}
    </div>
  </section>;
}

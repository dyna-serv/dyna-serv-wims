"use client";

import { useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Package, ScanLine, ShieldCheck } from "@/components/ui/icons";
import { MobileQRScanner } from "@/components/barcode/MobileQRScanner";

export type OutboundManifestRow = {
  id: string;
  customerItemCode: string;
  itemCode: string;
  itemName: string;
  lotNumber: string;
  sourceLocation: string;
  sourcePalletId: string;
  cartonCount: number;
  quantity: number;
  state: "expected" | "matched" | "missing" | "extra";
  observedCartons?: number | null;
  observationState?: "pending" | "matched" | "mismatch";
  sources?: Array<{ manifestLineId: string; manifestSourceId: string; allocationId: string; sourcePalletId: string; palletContentId: string; sourceLocationId: string; sourcePalletLabel: string; sourceLocationLabel: string; cartons: number; discrepancyId?: string; discrepancyStatus?: string; discrepancyCondition?: string; expectedCartons?: number; observedCartons?: number | null; goodCartons?: number | null; pickedCartons?: number | null; damagedCartons?: number | null; missingCartons?: number | null; physicalDispositionAppliedAt?: Date | null; approvalRequestId?: string | null; discrepancyVersion?: number }>;
};

export type OutboundPalletCard = {
  palletId: string;
  status: "waiting" | "verified" | "mismatch";
  manifest: OutboundManifestRow[];
};

export type DispatchActionResult = {
  ok: boolean;
  message: string;
  nextAction?: string;
  receiptNeedsRetry?: boolean;
  discrepancyId?: string;
  approvalRequestId?: string;
};

type Props = {
  pickListNumber: string;
  pallets: OutboundPalletCard[];
  offline?: boolean;
  committing?: boolean;
  confirmed?: boolean;
  receiptNeedsRetry?: boolean;
  onScan: (palletId: string) => Promise<DispatchActionResult>;
  onAttest?: (palletId: string, manifestRowId: string, observedCartons: number, reason: string) => Promise<DispatchActionResult>;
  onOpenSourceDiscrepancy?: (manifestLineId: string, manifestSourceId: string, condition: "missing" | "damaged" | "wrong_lot" | "extra", reason: string, requestId: string) => Promise<DispatchActionResult>;
  onRecountSourceDiscrepancy?: (discrepancyId: string, counts: { goodCartons: number; pickedCartons: number; damagedCartons: number; missingCartons: number }, reason: string, requestId: string) => Promise<DispatchActionResult>;
  onResolveSourceDiscrepancy?: (discrepancyId: string, reason: string, requestId: string) => Promise<DispatchActionResult>;
  onApplyPhysicalDisposition?: (discrepancyId: string, approvalId: string, version: number, locationId: string | null, reason: string, requestId: string) => Promise<DispatchActionResult>;
  inspectionLocations?: Array<{ id: string; label: string }>;
  onConfirmDispatch: (acknowledgement?: { acknowledged: boolean; reason: string; reviewKey: string }) => Promise<DispatchActionResult>;
  onRetryReceipt?: () => Promise<DispatchActionResult>;
  expiryAcknowledgementRequired?: boolean;
  expiryReviewKey?: string;
};

export function OutboundPalletManifestPanel({
  pickListNumber,
  pallets,
  offline = false,
  committing = false,
  confirmed = false,
  receiptNeedsRetry = false,
  onScan,
  onAttest,
  onOpenSourceDiscrepancy,
  onRecountSourceDiscrepancy,
  onResolveSourceDiscrepancy,
  onApplyPhysicalDisposition,
  inspectionLocations = [],
  onConfirmDispatch,
  onRetryReceipt,
  expiryAcknowledgementRequired = false,
  expiryReviewKey = "",
}: Props) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [scanBusy, setScanBusy] = useState(false);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [receiptBusy, setReceiptBusy] = useState(false);
  const [feedback, setFeedback] = useState<DispatchActionResult | null>(null);
  const [expiryAcknowledged, setExpiryAcknowledged] = useState(false);
  const [expiryReason, setExpiryReason] = useState("");
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraKey, setCameraKey] = useState(0);
  const [observedCounts, setObservedCounts] = useState<Record<string, string>>({});
  const [recountReasons, setRecountReasons] = useState<Record<string, string>>({});
  const [savedObservations, setSavedObservations] = useState<Record<string, number>>({});
  const [verifiedPalletIds, setVerifiedPalletIds] = useState<string[]>([]);
  const [attestingRow, setAttestingRow] = useState<string | null>(null);
  const [sourceCondition, setSourceCondition] = useState<Record<string, "missing" | "damaged" | "wrong_lot" | "extra">>({});
  const [sourceReasons, setSourceReasons] = useState<Record<string, string>>({});
  const [inspectionLocationIds, setInspectionLocationIds] = useState<Record<string, string>>({});
  const [sourceCounts, setSourceCounts] = useState<Record<string, { good: string; picked: string; damaged: string; missing: string }>>({});
  const isPalletVerified = (pallet: OutboundPalletCard) => pallet.status === "verified" || verifiedPalletIds.includes(pallet.palletId);
  const observedFor = (pallet: OutboundPalletCard, row: OutboundManifestRow) => savedObservations[`${pallet.palletId}:${row.id}`] ?? row.observedCartons ?? null;
  const isObservationMatched = (pallet: OutboundPalletCard, row: OutboundManifestRow) => (row.state === "expected" || row.state === "matched") && observedFor(pallet, row) === row.cartonCount && (row.observationState === "matched" || savedObservations[`${pallet.palletId}:${row.id}`] === row.cartonCount);
  const verified = useMemo(() => pallets.filter((pallet) => pallet.status === "verified" || verifiedPalletIds.includes(pallet.palletId)).length, [pallets, verifiedPalletIds]);
  const allVerified = pallets.length > 0 && verified === pallets.length && pallets.every((pallet) => pallet.manifest.length > 0 && pallet.manifest.every((row) => isObservationMatched(pallet, row) && (row.sources ?? []).every((source) => !source.discrepancyId || source.discrepancyStatus === "resolved")));

  async function submitAttestation(pallet: OutboundPalletCard, row: OutboundManifestRow) {
    const key = `${pallet.palletId}:${row.id}`;
    const observed = Number(observedCounts[key] ?? row.observedCartons ?? "");
    const existingCount = row.observedCartons;
    const reason = recountReasons[key]?.trim() ?? "";
    if (!Number.isInteger(observed) || observed < 0 || !onAttest || !isPalletVerified(pallet) || attestingRow || (existingCount !== null && existingCount !== undefined && !reason)) return;
    setAttestingRow(key);
    setFeedback(null);
    try {
      const result = await onAttest(pallet.palletId, row.id, observed, reason);
      setFeedback(result);
      if (result.ok) {
        setSavedObservations((current) => ({ ...current, [key]: observed }));
        router.refresh();
      }
    } catch {
      setFeedback({ ok: false, message: "The physical count was not recorded.", nextAction: "Keep the pallet in staging and retry the same item and lot count when connected." });
    } finally {
      setAttestingRow(null);
    }
  }

  async function submitSourceDiscrepancy(row: OutboundManifestRow, source: NonNullable<OutboundManifestRow["sources"]>[number]) {
    const key = `${palletKey(row, source)}`;
    const reason = sourceReasons[key]?.trim() ?? "";
    if (!onOpenSourceDiscrepancy || !reason || attestingRow || confirmed) return;
    setAttestingRow(key);
    setFeedback(null);
    try {
      const result = await onOpenSourceDiscrepancy(source.manifestLineId, source.manifestSourceId, sourceCondition[key] ?? "missing", reason, crypto.randomUUID());
      setFeedback(result);
      if (result.ok) router.refresh();
    } catch {
      setFeedback({ ok: false, message: "The source-pallet discrepancy was not opened.", nextAction: "Keep dispatch blocked and retry the same source after checking the manifest." });
    } finally { setAttestingRow(null); }
  }

  async function submitSourceRecount(row: OutboundManifestRow, source: NonNullable<OutboundManifestRow["sources"]>[number]) {
    const key = `${palletKey(row, source)}`;
    const counts = sourceCounts[key] ?? { good: "", picked: "", damaged: "", missing: "" };
    const goodCartons = Number(counts.good);
    const pickedCartons = Number(counts.picked);
    const damagedCartons = Number(counts.damaged);
    const missingCartons = Number(counts.missing);
    const reason = sourceReasons[key]?.trim() ?? "";
    if (!onRecountSourceDiscrepancy || !source.discrepancyId || !counts.good || !counts.picked || !counts.damaged || !counts.missing
        || ![goodCartons, pickedCartons, damagedCartons, missingCartons].every((value) => Number.isSafeInteger(value) && value >= 0)
        || goodCartons + damagedCartons + missingCartons !== Number(source.expectedCartons ?? source.cartons)
        || pickedCartons > goodCartons || !reason || attestingRow || confirmed) return;
    setAttestingRow(key);
    setFeedback(null);
    try {
      const result = await onRecountSourceDiscrepancy(source.discrepancyId, { goodCartons, pickedCartons, damagedCartons, missingCartons }, reason, crypto.randomUUID());
      setFeedback(result);
      if (result.ok) router.refresh();
    } catch {
      setFeedback({ ok: false, message: "The source-pallet recount was not recorded.", nextAction: "Keep this pallet blocked and retry the same confirmed count." });
    } finally { setAttestingRow(null); }
  }

  async function submitSourceResolution(row: OutboundManifestRow, source: NonNullable<OutboundManifestRow["sources"]>[number]) {
    const key = `${palletKey(row, source)}`;
    const reason = sourceReasons[key]?.trim() ?? "";
    if (!onResolveSourceDiscrepancy || !source.discrepancyId || !reason || attestingRow || confirmed) return;
    setAttestingRow(key);
    setFeedback(null);
    try {
      const result = await onResolveSourceDiscrepancy(source.discrepancyId, reason, crypto.randomUUID());
      setFeedback(result);
      if (result.ok) router.refresh();
    } catch {
      setFeedback({ ok: false, message: "The source discrepancy remains unresolved.", nextAction: "Refresh the case and verify its source and approval state." });
    } finally { setAttestingRow(null); }
  }

  async function submitPhysicalDisposition(row: OutboundManifestRow, source: NonNullable<OutboundManifestRow["sources"]>[number]) {
    const key = palletKey(row, source);
    const reason = sourceReasons[key]?.trim() ?? "";
    if (!onApplyPhysicalDisposition || !source.discrepancyId || !source.approvalRequestId || source.discrepancyVersion === undefined || source.physicalDispositionAppliedAt || !reason || attestingRow || confirmed) return;
    setAttestingRow(key); setFeedback(null);
    try {
      const result = await onApplyPhysicalDisposition(source.discrepancyId, source.approvalRequestId, source.discrepancyVersion, Number(source.damagedCartons ?? 0) > 0 ? inspectionLocationIds[key] ?? null : null, reason, crypto.randomUUID());
      setFeedback(result); if (result.ok) router.refresh();
    } catch { setFeedback({ ok: false, message: "The approved physical disposition was not applied.", nextAction: "Keep dispatch blocked and ask a supervisor to review the exact source pallet." }); }
    finally { setAttestingRow(null); }
  }

  function palletKey(row: OutboundManifestRow, source: NonNullable<OutboundManifestRow["sources"]>[number]) {
    return `${row.id}:${source.manifestSourceId}`;
  }

  async function submitScan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = inputRef.current?.value.trim() ?? "";
    if (!value || scanBusy || offline || confirmed) return;
    setScanBusy(true);
    setFeedback(null);
    try {
      const result = await onScan(value);
      setFeedback(result);
      if (result.ok) {
        setVerifiedPalletIds((current) => current.includes(value) ? current : [...current, value]);
        if (inputRef.current) inputRef.current.value = "";
      }
    } catch {
      setFeedback({ ok: false, message: "The pallet could not be verified.", nextAction: "Keep the dispatch open and try the scan again when the connection is available." });
    } finally {
      setScanBusy(false);
      inputRef.current?.focus();
    }
  }

  async function handleCameraScan(payload: string) {
    if (scanBusy || offline || confirmed) return;
    setScanBusy(true);
    setFeedback(null);
    try {
      const result = await onScan(payload.trim());
      setFeedback(result);
      if (result.ok) setVerifiedPalletIds((current) => current.includes(payload.trim()) ? current : [...current, payload.trim()]);
      setCameraKey((current) => current + 1);
    } catch {
      setFeedback({ ok: false, message: "The pallet could not be verified.", nextAction: "Keep the dispatch open and retry the same Pallet ID." });
    } finally {
      setScanBusy(false);
    }
  }

  async function confirmDispatch() {
    if (!allVerified || offline || committing || confirmBusy || confirmed || (expiryAcknowledgementRequired && (!expiryAcknowledged || !expiryReason.trim()))) return;
    setConfirmBusy(true);
    setFeedback(null);
    try {
      setFeedback(await onConfirmDispatch({ acknowledged: expiryAcknowledged, reason: expiryReason.trim(), reviewKey: expiryReviewKey }));
    } catch {
      setFeedback({ ok: false, message: "Dispatch was not confirmed.", nextAction: "Retry with the same dispatch request so the system can return the original result if it already committed." });
    } finally {
      setConfirmBusy(false);
    }
  }

  async function retryReceipt() {
    if (!onRetryReceipt || receiptBusy) return;
    setReceiptBusy(true);
    try {
      setFeedback(await onRetryReceipt());
    } catch {
      setFeedback({ ok: false, message: "The receipt could not be generated yet.", nextAction: "Retry the receipt. Confirmed dispatch remains recorded." });
    } finally {
      setReceiptBusy(false);
    }
  }

  const busy = scanBusy || confirmBusy || committing;
  return (
    <section className="space-y-5" aria-labelledby="dispatch-pallet-heading">
      <header className="rounded-2xl border border-outline-variant/50 bg-surface-white p-5 shadow-elevation-1">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-navy text-surface-white"><Package size={21} aria-hidden="true" /></span>
          <div className="min-w-0 flex-1">
            <h2 id="dispatch-pallet-heading" className="font-heading text-title-lg font-bold text-on-surface">Verify outbound pallets</h2>
            <p className="mt-1 font-body text-body-sm text-text-grey">Pick list <span className="font-semibold text-on-surface">{pickListNumber}</span>. Scan each outbound Pallet ID, then review its live manifest before dispatch.</p>
          </div>
        </div>
        <div className="mt-4 flex items-center justify-between gap-3 rounded-xl bg-surface-light-grey/50 px-4 py-3">
          <p className="font-body text-body-sm text-on-surface" aria-live="polite"><strong>{verified}</strong> of <strong>{pallets.length}</strong> pallets verified</p>
          <span className="font-label text-label-xs font-semibold text-text-grey">{confirmed ? "Dispatch confirmed" : allVerified ? "Ready to confirm" : "Awaiting pallet scans"}</span>
        </div>
      </header>

      {offline && <div role="status" className="flex gap-3 rounded-xl border border-status-pending/40 bg-status-pending/10 p-4"><AlertTriangle size={19} className="mt-0.5 shrink-0 text-status-pending" aria-hidden="true" /><div><p className="font-label text-label-sm font-semibold text-on-surface">Dispatch confirmation needs a connection</p><p className="mt-1 font-body text-body-sm text-text-grey">Reconnect before verifying outbound pallets. No inventory changes are confirmed while offline.</p></div></div>}

      {feedback && <div role={feedback.ok ? "status" : "alert"} aria-live={feedback.ok ? "polite" : "assertive"} className={`flex gap-3 rounded-xl border p-4 ${feedback.ok ? "border-status-available/40 bg-status-available/10" : "border-error/40 bg-error/10"}`}>
        {feedback.ok ? <CheckCircle2 size={19} className="mt-0.5 shrink-0 text-status-available" aria-hidden="true" /> : <AlertTriangle size={19} className="mt-0.5 shrink-0 text-error" aria-hidden="true" />}
        <div><p className="font-label text-label-sm font-semibold text-on-surface">{feedback.message}</p>{feedback.nextAction && <p className="mt-1 font-body text-body-sm text-text-grey">{feedback.nextAction}</p>}</div>
      </div>}

      {!confirmed && <form onSubmit={submitScan} className="rounded-2xl border border-outline-variant/50 bg-surface-white p-5 shadow-elevation-1">
        <button type="button" onClick={() => setCameraOpen((open) => !open)} aria-expanded={cameraOpen} disabled={offline || busy} className="mb-3 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-outline-variant px-4 font-label text-body-sm font-semibold text-on-surface focus-visible:outline-2 focus-visible:outline-brand-navy disabled:opacity-50"><ScanLine size={18} aria-hidden="true" />{cameraOpen ? "Close camera" : "Use camera to scan Pallet IDs"}</button>
        {cameraOpen && <div className="mb-4 overflow-hidden rounded-xl border border-outline-variant/50 p-2"><MobileQRScanner key={cameraKey} onScan={(payload) => { void handleCameraScan(payload); }} paused={offline || busy || allVerified} /></div>}
        <label htmlFor="outbound-pallet-scan" className="font-label text-label-sm font-semibold text-on-surface">Scan outbound Pallet ID</label>
        <div className="mt-2 flex flex-col gap-3 sm:flex-row">
          <input ref={inputRef} id="outbound-pallet-scan" name="palletId" autoComplete="off" inputMode="none" disabled={offline || busy} className="h-12 min-w-0 flex-1 rounded-xl border border-outline-variant bg-surface-white px-3 font-mono text-body-md text-on-surface placeholder:font-body placeholder:text-text-grey focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy disabled:cursor-not-allowed disabled:bg-surface-light-grey" placeholder="Scan Pallet ID" aria-describedby="outbound-scan-help" />
          <button type="submit" disabled={offline || busy} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand-navy px-5 font-label text-label font-semibold text-surface-white focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy disabled:cursor-not-allowed disabled:opacity-50"><ScanLine size={17} aria-hidden="true" />{scanBusy ? "Verifying…" : "Verify pallet"}</button>
        </div>
        <p id="outbound-scan-help" className="mt-2 font-body text-body-xs text-text-grey">The Pallet ID opens its current manifest. Individual box labels are not used here.</p>
      </form>}

      <div className="space-y-4">
          {pallets.map((pallet) => { const palletVerified = isPalletVerified(pallet); return <article key={pallet.palletId} className="overflow-hidden rounded-2xl border border-outline-variant/50 bg-surface-white shadow-elevation-1">
          <header className="flex flex-wrap items-start justify-between gap-3 border-b border-outline-variant/40 p-4 sm:px-5">
            <div><h3 className="font-mono text-title-md font-bold text-on-surface">{pallet.palletId}</h3><p className="mt-1 font-body text-body-xs text-text-grey">{pallet.manifest.length} manifest {pallet.manifest.length === 1 ? "row" : "rows"}</p></div>
            <span className={`rounded-full px-3 py-1 font-label text-label-xs font-semibold ${palletVerified ? "bg-status-available/10 text-status-available" : pallet.status === "mismatch" ? "bg-status-error/10 text-error" : "bg-surface-light-grey text-text-grey"}`}>{palletVerified ? "Verified" : pallet.status === "mismatch" ? "Manifest mismatch" : "Awaiting scan"}</span>
          </header>
          {pallet.manifest.length === 0 ? <p className="p-4 font-body text-body-sm text-error">This pallet has no manifest rows. Dispatch is blocked until its contents are reconciled.</p> : <ul className="divide-y divide-outline-variant/30">
            {pallet.manifest.map((row) => <li key={row.id} className="p-4 sm:px-5">
              <div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><p className="break-words font-label text-label-md font-semibold text-on-surface">{row.customerItemCode}</p><p className="mt-1 font-body text-body-md text-text-grey">Internal item code · <span className="font-mono font-semibold">{row.itemCode}</span></p><p className="mt-1 font-body text-body-md text-on-surface">{row.itemName}</p><p className="mt-1 font-body text-body-sm text-text-grey">Lot {row.lotNumber} · Picked from {row.sourceLocation} · Source pallet {row.sourcePalletId}</p></div><span className={`shrink-0 font-label text-label-sm font-semibold ${row.state === "matched" ? "text-status-available" : row.state === "expected" ? "text-text-grey" : "text-error"}`}>{row.state === "matched" ? "Physical count matches" : row.state === "expected" ? "Expected from confirmed picks" : row.state === "missing" ? "Physical count is short" : "Unexpected quantity"}</span></div>
              <p className="mt-2 font-body text-body-sm text-on-surface">{row.cartonCount} cartons · {row.quantity.toLocaleString()} units</p>
              <div className="mt-4 rounded-xl border border-outline-variant/50 bg-surface-light-grey/30 p-3">
                <label htmlFor={`attest-${pallet.palletId}-${row.id}`} className="block font-label text-label-sm font-semibold text-on-surface">Physically counted cartons for this item and lot</label>
                <div className="mt-2 flex flex-col gap-2 sm:flex-row"><input id={`attest-${pallet.palletId}-${row.id}`} type="number" min="0" step="1" inputMode="numeric" value={observedCounts[`${pallet.palletId}:${row.id}`] ?? observedFor(pallet, row) ?? ""} onChange={(event) => setObservedCounts((current) => ({ ...current, [`${pallet.palletId}:${row.id}`]: event.target.value }))} disabled={!onAttest || !palletVerified || confirmed} aria-describedby={`attest-help-${row.id}`} className="min-h-14 w-full rounded-xl border border-outline-variant bg-surface-white px-3 font-mono text-body-md text-on-surface focus-visible:outline-2 focus-visible:outline-brand-navy disabled:opacity-60" />
                  <button type="button" onClick={() => void submitAttestation(pallet, row)} disabled={!onAttest || !palletVerified || confirmed || attestingRow !== null || (row.observedCartons !== null && row.observedCartons !== undefined && !(recountReasons[`${pallet.palletId}:${row.id}`]?.trim())) || !Number.isInteger(Number(observedCounts[`${pallet.palletId}:${row.id}`] ?? observedFor(pallet, row) ?? "")) || Number(observedCounts[`${pallet.palletId}:${row.id}`] ?? observedFor(pallet, row) ?? "") < 0} className="min-h-14 w-full shrink-0 rounded-xl border border-brand-navy px-4 font-label text-body-sm font-semibold text-brand-navy focus-visible:outline-2 focus-visible:outline-brand-navy disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto">{attestingRow === `${pallet.palletId}:${row.id}` ? "Saving count…" : "Record count"}</button></div>
                <p id={`attest-help-${row.id}`} className="mt-2 font-body text-body-sm text-text-grey">Expected {row.cartonCount} cartons. A count must match before dispatch. {!palletVerified ? "Scan this outbound Pallet ID first." : "Count the physical cartons for this lot."}</p>
                {row.observedCartons !== null && row.observedCartons !== undefined && <label className="mt-3 block font-label text-label-sm font-semibold text-on-surface">Reason for recount<textarea value={recountReasons[`${pallet.palletId}:${row.id}`] ?? ""} onChange={(event) => setRecountReasons((current) => ({ ...current, [`${pallet.palletId}:${row.id}`]: event.target.value }))} maxLength={1000} required className="mt-1 min-h-20 w-full rounded-lg border border-outline-variant bg-surface-white p-3 font-body text-body-md focus-visible:outline-2 focus-visible:outline-brand-navy" /></label>}
                {((row.observationState === "mismatch" && savedObservations[`${pallet.palletId}:${row.id}`] === undefined) || (savedObservations[`${pallet.palletId}:${row.id}`] !== undefined && savedObservations[`${pallet.palletId}:${row.id}`] !== row.cartonCount)) && <p role="alert" className="mt-2 rounded-lg border border-error/30 bg-error/5 p-2 font-body text-body-sm text-error">Recorded count differs from the manifest. Recount and enter the confirmed picked quantity; dispatch stays blocked.</p>}
                {isObservationMatched(pallet, row) && <p role="status" className="mt-2 font-body text-body-sm text-status-available">Physical count matches the manifest.</p>}
              </div>
              {row.sources?.map((source) => { const sourceKey = palletKey(row, source); return <section key={source.manifestSourceId} className="mt-3 rounded-xl border border-outline-variant/50 bg-surface-white p-3" aria-label={`Source pallet ${source.sourcePalletLabel}`}>
                <p className="font-label text-label-sm font-semibold text-on-surface">Source Pallet ID {source.sourcePalletLabel}</p>
                <p className="mt-1 font-body text-body-sm text-text-grey">{source.sourceLocationLabel} · {source.cartons} assigned cartons</p>
                {!source.discrepancyId && <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]">
                  <label className="block font-label text-label-sm font-semibold">Observed condition<select aria-label={`Condition for source pallet ${source.sourcePalletLabel}`} value={sourceCondition[sourceKey] ?? "missing"} onChange={(event) => setSourceCondition((current) => ({ ...current, [sourceKey]: event.target.value as "missing" | "damaged" | "wrong_lot" | "extra" }))} className="mt-1 min-h-12 w-full rounded-lg border border-outline-variant bg-surface-white px-3 font-body text-body-md"><option value="missing">Missing quantity</option><option value="damaged">Damaged stock</option><option value="wrong_lot">Wrong lot</option><option value="extra">Unexpected extra</option></select></label>
                  <label className="block font-label text-label-sm font-semibold">Reason<textarea value={sourceReasons[sourceKey] ?? ""} onChange={(event) => setSourceReasons((current) => ({ ...current, [sourceKey]: event.target.value }))} maxLength={1000} className="mt-1 min-h-12 w-full rounded-lg border border-outline-variant bg-surface-white p-3 font-body text-body-md" /></label>
                  <button type="button" onClick={() => void submitSourceDiscrepancy(row, source)} disabled={offline || !palletVerified || !onOpenSourceDiscrepancy || !sourceReasons[sourceKey]?.trim() || attestingRow !== null || confirmed} className="min-h-12 self-end rounded-lg border border-brand-navy px-3 font-label text-label-sm font-semibold text-brand-navy disabled:opacity-50">{attestingRow === sourceKey ? "Opening…" : "Open source case"}</button>
                </div>}
                {source.discrepancyId && <div className="mt-3 space-y-3">
                  <p role={source.discrepancyStatus === "resolved" ? "status" : "alert"} className="font-body text-body-sm text-on-surface">Source case: {source.discrepancyStatus} · {source.discrepancyCondition?.replaceAll("_", " ")}; expected {source.expectedCartons ?? source.cartons}, recounted {source.observedCartons ?? "not yet counted"} cartons.</p>
                  {source.discrepancyStatus === "open" && <div className="grid gap-2"><p className="font-body text-body-sm">Picked cartons are tracked separately and must be included in good. Good + damaged + missing must equal {source.expectedCartons ?? source.cartons} reserved cartons.</p><div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{(["good", "picked", "damaged", "missing"] as const).map((kind) => <label key={kind} className="block font-label text-label-sm font-semibold capitalize">{kind} cartons<input type="number" min="0" step="1" inputMode="numeric" value={sourceCounts[sourceKey]?.[kind] ?? ""} onChange={(event) => setSourceCounts((current) => ({ ...current, [sourceKey]: { good: current[sourceKey]?.good ?? "", picked: current[sourceKey]?.picked ?? "", damaged: current[sourceKey]?.damaged ?? "", missing: current[sourceKey]?.missing ?? "", [kind]: event.target.value } }))} className="mt-1 min-h-12 w-full rounded-lg border border-outline-variant bg-surface-white px-3 font-mono text-body-md" /></label>)}</div><label className="block font-label text-label-sm font-semibold">Recount reason<textarea value={sourceReasons[sourceKey] ?? ""} onChange={(event) => setSourceReasons((current) => ({ ...current, [sourceKey]: event.target.value }))} maxLength={1000} className="mt-1 min-h-12 w-full rounded-lg border border-outline-variant bg-surface-white p-3 font-body text-body-md" /></label><button type="button" onClick={() => void submitSourceRecount(row, source)} disabled={offline || !palletVerified || !onRecountSourceDiscrepancy || !sourceReasons[sourceKey]?.trim() || !sourceCounts[sourceKey]?.good || !sourceCounts[sourceKey]?.picked || !sourceCounts[sourceKey]?.damaged || !sourceCounts[sourceKey]?.missing || Number(sourceCounts[sourceKey]?.good ?? -1) + Number(sourceCounts[sourceKey]?.damaged ?? -1) + Number(sourceCounts[sourceKey]?.missing ?? -1) !== Number(source.expectedCartons ?? source.cartons) || Number(sourceCounts[sourceKey]?.picked ?? -1) > Number(sourceCounts[sourceKey]?.good ?? -1) || attestingRow !== null || confirmed} className="min-h-12 self-end rounded-lg border border-brand-navy px-3 font-label text-label-sm font-semibold text-brand-navy disabled:opacity-50">{attestingRow === sourceKey ? "Saving…" : "Record source recount"}</button></div>}
                  {source.discrepancyStatus === "recounted" && source.approvalRequestId && <p className="font-body text-body-sm text-text-grey">Independent review required. <a href={`/approvals/${source.approvalRequestId}`} className="font-semibold text-brand-navy underline">Open recovery approval</a></p>}
                  {source.discrepancyStatus === "approved" && source.discrepancyCondition === "missing" && source.observedCartons === source.expectedCartons && <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]"><label className="block font-label text-label-sm font-semibold">Resolution reason<textarea value={sourceReasons[sourceKey] ?? ""} onChange={(event) => setSourceReasons((current) => ({ ...current, [sourceKey]: event.target.value }))} maxLength={1000} className="mt-1 min-h-12 w-full rounded-lg border border-outline-variant bg-surface-white p-3 font-body text-body-md" /></label><button type="button" onClick={() => void submitSourceResolution(row, source)} disabled={offline || !onResolveSourceDiscrepancy || !sourceReasons[sourceKey]?.trim() || attestingRow !== null || confirmed} className="min-h-12 self-end rounded-lg border border-brand-navy px-3 font-label text-label-sm font-semibold text-brand-navy disabled:opacity-50">{attestingRow === sourceKey ? "Resolving…" : "Resolve unchanged-count case"}</button></div>}
                  {source.discrepancyStatus === "approved" && !(source.discrepancyCondition === "missing" && source.observedCartons === source.expectedCartons) && <div className="space-y-3 rounded-xl border border-status-held/30 bg-status-held/5 p-3">
                    <p role="status" className="font-label text-label-sm font-semibold text-on-surface">Approved physical disposition: {source.goodCartons ?? 0} good ({source.pickedCartons ?? 0} already picked), {source.damagedCartons ?? 0} damaged, {source.missingCartons ?? 0} missing. Total: {source.expectedCartons ?? source.cartons} cartons.</p>
                    {source.physicalDispositionAppliedAt ? <p role="status" className="rounded-lg border border-status-available/30 bg-status-available/5 p-3 font-body text-body-sm text-on-surface">Physical disposition is recorded. Pick any remaining good cartons, complete approved alternate recovery, then verify every replacement manifest. Final dispatch stays blocked until the discrepancy is closed.</p> : (Number(source.damagedCartons ?? 0) > 0 || Number(source.missingCartons ?? 0) > 0) && <>
                      {Number(source.damagedCartons ?? 0) > 0 && <label className="block font-label text-label-sm font-semibold text-on-surface">Inspection location<select aria-label={`Inspection location for source pallet ${source.sourcePalletLabel}`} value={inspectionLocationIds[sourceKey] ?? ""} onChange={(event) => setInspectionLocationIds((current) => ({ ...current, [sourceKey]: event.target.value }))} className="mt-1 min-h-12 w-full rounded-lg border border-outline-variant bg-surface-white px-3 font-body text-body-md focus-visible:outline-2 focus-visible:outline-brand-navy"><option value="">Choose an Inspection location</option>{inspectionLocations.map((location) => <option key={location.id} value={location.id}>{location.label}</option>)}</select><span className="mt-1 block font-body text-body-sm font-normal text-text-grey">Damaged cartons move to Inspection on a child Pallet ID. The source Pallet ID stays with its remaining contents.</span></label>}
                      <label className="block font-label text-label-sm font-semibold text-on-surface">Disposition reason<textarea value={sourceReasons[sourceKey] ?? ""} onChange={(event) => setSourceReasons((current) => ({ ...current, [sourceKey]: event.target.value }))} maxLength={1000} className="mt-1 min-h-20 w-full rounded-lg border border-outline-variant bg-surface-white p-3 font-body text-body-md focus-visible:outline-2 focus-visible:outline-brand-navy" /></label>
                      <button type="button" onClick={() => void submitPhysicalDisposition(row, source)} disabled={offline || !onApplyPhysicalDisposition || !source.approvalRequestId || source.discrepancyVersion === undefined || !sourceReasons[sourceKey]?.trim() || (Number(source.damagedCartons ?? 0) > 0 && (!inspectionLocations.length || !inspectionLocationIds[sourceKey])) || attestingRow !== null || confirmed} className="min-h-14 w-full rounded-xl bg-brand-navy px-4 font-label text-body-md font-bold text-surface-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy disabled:cursor-not-allowed disabled:opacity-50">{attestingRow === sourceKey ? "Applying approved disposition…" : "Apply approved disposition"}</button>
                    </>}
                  </div>}
                  {source.discrepancyStatus === "rejected" && <p className="font-body text-body-sm text-status-held">This case was rejected and remains blocked. Ask a supervisor to review the source again.</p>}
                </div>}
              </section>; })}
            </li>)}
          </ul>}
          </article>; })}
        {pallets.length === 0 && <div className="rounded-2xl border border-outline-variant/50 bg-surface-white px-5 py-10 text-center"><Package size={25} className="mx-auto text-text-grey" aria-hidden="true" /><p className="mt-3 font-heading text-title-md font-semibold text-on-surface">No outbound pallets are assigned</p><p className="mt-1 font-body text-body-sm text-text-grey">Complete and group the picked allocations before starting dispatch.</p></div>}
      </div>

      {!confirmed ? <div className="sticky bottom-0 z-10 -mx-4 border-t border-outline-variant/50 bg-surface-white/95 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:static sm:mx-0 sm:rounded-2xl sm:border sm:p-5">
        {expiryAcknowledgementRequired && <fieldset className="mb-4 rounded-xl border border-status-pending/40 bg-status-pending/5 p-4"><legend className="px-1 font-label text-label-sm font-semibold text-on-surface">Expiry policy acknowledgement</legend><label className="flex min-h-12 items-start gap-3 font-body text-body-sm text-on-surface"><input type="checkbox" checked={expiryAcknowledged} onChange={(event) => setExpiryAcknowledged(event.target.checked)} className="mt-1 h-5 w-5 accent-brand-navy" />I reviewed the listed lot expiry warnings and approve this release.</label><label className="mt-2 block font-label text-label-sm font-semibold text-on-surface">Reason<textarea value={expiryReason} onChange={(event) => setExpiryReason(event.target.value)} maxLength={1000} className="mt-1 min-h-20 w-full rounded-lg border border-outline-variant bg-surface-white p-3 font-body text-body-md focus-visible:outline-2 focus-visible:outline-brand-navy" /></label></fieldset>}
        <p className="font-body text-body-sm text-text-grey" id="dispatch-confirm-help">{!pallets.length ? "No pallets are ready for dispatch." : !allVerified ? "Scan and resolve every outbound pallet manifest before confirming." : "This commits all verified outbound pallets and consumes their exact approved quantities."}</p>
        <button type="button" onClick={() => void confirmDispatch()} disabled={!allVerified || offline || busy || confirmed || (expiryAcknowledgementRequired && (!expiryAcknowledged || !expiryReason.trim()))} aria-describedby="dispatch-confirm-help" className="mt-3 inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-brand-navy px-5 font-label text-label font-bold text-surface-white focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy disabled:cursor-not-allowed disabled:opacity-50"><ShieldCheck size={19} aria-hidden="true" />{confirmBusy || committing ? "Confirming dispatch…" : "Confirm dispatch"}</button>
      </div> : <div role="status" className="rounded-xl border border-status-available/40 bg-status-available/10 p-4"><p className="font-label text-label-sm font-semibold text-on-surface">Dispatch confirmed for {pickListNumber}.</p>{receiptNeedsRetry && <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"><p className="font-body text-body-sm text-text-grey">The inventory transaction is complete. The receipt still needs to be generated.</p><button type="button" onClick={() => void retryReceipt()} disabled={!onRetryReceipt || receiptBusy} className="inline-flex min-h-11 items-center justify-center rounded-lg border border-outline-variant bg-surface-white px-4 font-label text-label-sm font-semibold text-on-surface focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy disabled:opacity-50">{receiptBusy ? "Retrying receipt…" : "Retry receipt"}</button></div>}</div>}
    </section>
  );
}

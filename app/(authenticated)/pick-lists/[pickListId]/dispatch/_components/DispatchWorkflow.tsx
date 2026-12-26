"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Camera, Check, MapPin, ShieldCheck, Truck } from "@/components/ui/icons";
import { MobileQRScanner } from "@/components/barcode/MobileQRScanner";
import { normalisePalletId } from "@/lib/receiving/loop-rules";

type SourceAllocation = {
  allocationId: string;
  customerItemCode: string;
  internalItemCode: string;
  itemName: string;
  categoryName: string;
  lotNumber: string;
  locationLabel: string;
  palletId: string;
  allocatedCartons: number;
  allocatedUnits: number;
  pickedCartons: number;
  pickedUnits: number;
  releasedCartons: number;
  spq: number;
  sourceOriginalCartons: number;
  sourceRemainingCartons: number;
  status: string;
};

type SourcePalletContent = {
  palletId: string;
  itemId: string;
  internalItemCode: string;
  customerItemCode: string;
  itemName: string;
  categoryName: string;
  lotNumber: string;
  locationLabel: string;
  cartonsAtReceipt: number;
  originalUnits: number;
  remainingCartons: number;
  remainingUnits: number;
  spq: number;
};

type VerifyResult = { ok: boolean; message: string; nextAction?: string };

const normalize = normalisePalletId;
const steps = ["Scan", "Verify", "Complete"];
const stepDetails = ["Confirm source pallets", "Review picked quantities", "Post dispatch"];

export function DispatchWorkflow({
  pickListId,
  pickListNumber,
  allocations,
  sourceContents,
  expiryFields,
  dispatchApproved,
  approvalMessage,
  operatorLabel,
  dispatchReference,
  dispatchDate,
  success,
  dispatchAction,
  verifySourcePallet,
}: {
  pickListId: string;
  pickListNumber: string;
  allocations: SourceAllocation[];
  sourceContents: SourcePalletContent[];
  expiryFields: ReactNode;
  dispatchApproved: boolean;
  approvalMessage: string;
  operatorLabel: string;
  dispatchReference: string | null;
  dispatchDate: string | null;
  success: boolean;
  dispatchAction: (formData: FormData) => void | Promise<void>;
  verifySourcePallet: (palletId: string) => Promise<VerifyResult>;
}) {
  const sources = useMemo(() => {
    const grouped = new Map<string, SourceAllocation[]>();
    for (const row of allocations) {
      if (row.pickedCartons <= 0) continue;
      grouped.set(row.palletId, [...(grouped.get(row.palletId) ?? []), row]);
    }
    return [...grouped].map(([palletId, rows]) => ({ palletId, rows }));
  }, [allocations]);
  const [step, setStep] = useState(1);
  const [started, setStarted] = useState(false);
  const [scanValue, setScanValue] = useState("");
  const [verifiedIds, setVerifiedIds] = useState<string[]>([]);
  const [draftRestored, setDraftRestored] = useState(false);
  const [lastVerifiedId, setLastVerifiedId] = useState<string | null>(null);
  const [scanError, setScanError] = useState<VerifyResult | null>(null);
  const [scanBusy, setScanBusy] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraKey, setCameraKey] = useState(0);

  const verified = new Set(verifiedIds.map(normalize));
  const verifiedSources = sources.filter((source) => verified.has(normalize(source.palletId)));
  const cartons = allocations.reduce((sum, row) => sum + row.pickedCartons, 0);
  const units = allocations.reduce((sum, row) => sum + row.pickedUnits, 0);
  const readyForVerify = sources.length > 0 && verifiedSources.length === sources.length;

  useEffect(() => {
    if (success) {
      try { window.sessionStorage.removeItem(`dispatch-workflow:${pickListId}`); } catch { /* Storage may be unavailable in private browser contexts. */ }
      setDraftRestored(true);
      return;
    }
    try {
      const saved = window.sessionStorage.getItem(`dispatch-workflow:${pickListId}`);
      if (saved) {
        const draft = JSON.parse(saved) as { step?: number; verifiedIds?: unknown };
        const currentSources = new Set(sources.map((source) => normalize(source.palletId)));
        const restoredIds = Array.isArray(draft.verifiedIds)
          ? draft.verifiedIds.filter((id): id is string => typeof id === "string" && currentSources.has(normalize(id)))
          : [];
        setVerifiedIds(restoredIds);
        const allCurrentSourcesVerified = sources.length > 0 && restoredIds.length === sources.length;
        setStep(draft.step === 2 && allCurrentSourcesVerified ? 2 : draft.step === 3 && allCurrentSourcesVerified ? 3 : 1);
      }
    } catch {
      // A stale or unavailable browser draft must not block dispatch.
    }
    setDraftRestored(true);
  }, [pickListId, sources, success]);

  useEffect(() => {
    if (!draftRestored || success) return;
    try {
      window.sessionStorage.setItem(`dispatch-workflow:${pickListId}`, JSON.stringify({ step, verifiedIds }));
    } catch {
      // Server-side checks remain authoritative when this browser cannot save.
    }
  }, [draftRestored, pickListId, step, success, verifiedIds]);

  async function scanPallet(value: string) {
    const palletId = value.trim();
    if (!palletId || scanBusy) return;
    setScanBusy(true);
    setScanError(null);
    setLastVerifiedId(null);
    if (verified.has(normalize(palletId))) {
      setScanError({ ok: false, message: "This source pallet was already verified.", nextAction: "Scan another source pallet listed for this Pick List." });
      setScanBusy(false);
      if (cameraOpen) setCameraKey((current) => current + 1);
      return;
    }
    try {
      const result = await verifySourcePallet(palletId);
      if (!result.ok) {
        setScanError(result);
        return;
      }
      const canonical = sources.find((source) => normalize(source.palletId) === normalize(palletId))?.palletId ?? palletId;
      setVerifiedIds((current) => current.includes(canonical) ? current : [...current, canonical]);
      setLastVerifiedId(canonical);
      setScanValue("");
    } catch {
      setScanError({ ok: false, message: "The source pallet could not be verified.", nextAction: "Check the Pallet ID and connection, then scan it again." });
    } finally {
      setScanBusy(false);
      if (cameraOpen) setCameraKey((current) => current + 1);
    }
  }

  function submitScan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void scanPallet(scanValue);
  }

  const stepper = (activeStep: number) => <nav aria-label="Dispatch progress" className="rounded-xl border border-outline-variant/50 bg-surface-white p-3 shadow-elevation-1 sm:rounded-2xl sm:p-4"><ol className="grid grid-cols-3 gap-1 sm:gap-2" aria-label={`Step ${activeStep} of 3: ${steps[activeStep - 1]}`}>
    {steps.map((label, index) => {
      const number = index + 1;
      const complete = number < activeStep || success;
      return <li key={label} className="relative min-w-0">{index > 0 && <span aria-hidden="true" className={`absolute left-[-50%] top-3.5 h-0.5 w-full sm:top-5 ${number <= activeStep || success ? "bg-status-available" : "bg-outline-variant/50"}`} />}<span aria-current={number === activeStep && !success ? "step" : undefined} className="relative z-10 flex min-w-0 flex-col items-center p-1"><span className={`flex size-7 shrink-0 items-center justify-center rounded-full border-2 font-heading text-xs font-bold sm:size-10 sm:text-body-md ${number === activeStep && !success ? "border-primary bg-primary text-white" : complete ? "border-status-available bg-status-available text-white" : "border-outline-variant bg-surface-light-grey text-text-grey"}`}>{complete ? <Check size={17} strokeWidth={3} aria-hidden="true" /> : number}</span><span className={`mt-1 text-center font-label text-[10px] font-bold uppercase leading-tight sm:mt-2 sm:text-body-md ${number === activeStep && !success ? "text-brand-navy" : "text-on-surface"}`}>{label}</span><span className="mt-1 hidden text-center text-body-xs text-text-grey sm:block">{stepDetails[index]}</span></span></li>;
    })}
  </ol></nav>;

  if (success) return <>{stepper(3)}<section role="status" aria-live="polite" className="mt-4 rounded-2xl border border-status-available/40 bg-surface-white p-4 shadow-elevation-1 sm:p-6"><div className="flex items-center gap-3"><span className="flex size-12 items-center justify-center rounded-full bg-status-available/10 text-status-available"><Check size={26} aria-hidden="true" /></span><div><h2 className="font-heading text-title-lg font-bold text-brand-navy">DISPATCH COMPLETE</h2><p className="font-body text-body-md text-text-grey">All outgoing materials verified</p></div></div><dl className="mt-4 grid grid-cols-2 gap-3 rounded-xl border border-outline-variant/40 bg-surface-light-grey/20 p-3 sm:grid-cols-3"><div><dt className="text-body-xs text-text-grey">Pick List Number</dt><dd className="font-mono text-body-sm font-bold">{pickListNumber}</dd></div><div><dt className="text-body-xs text-text-grey">Dispatch / DR Reference</dt><dd className="font-mono text-body-sm font-bold">{dispatchReference ?? "Receipt pending"}</dd></div><div><dt className="text-body-xs text-text-grey">Pallets Verified</dt><dd className="font-mono text-body-sm font-bold">{sources.length}</dd></div><div><dt className="text-body-xs text-text-grey">Cartons Dispatched</dt><dd className="font-mono text-body-sm font-bold">{cartons}</dd></div><div><dt className="text-body-xs text-text-grey">Units Dispatched</dt><dd className="font-mono text-body-sm font-bold">{units.toLocaleString()}</dd></div><div><dt className="text-body-xs text-text-grey">Responsible personnel</dt><dd className="text-body-sm font-bold">{operatorLabel}</dd></div></dl><p className="mt-2 text-body-xs text-text-grey">Dispatch date: {dispatchDate ?? "Recorded in Outgoing Ledger"}</p><div className="mt-4 space-y-2">{sources.map((source) => <details key={source.palletId} className="rounded-xl border border-outline-variant/50 bg-white"><summary className="cursor-pointer px-3 py-3 font-label text-body-sm font-bold">Pallet {source.palletId} · {source.rows.reduce((sum, row) => sum + row.pickedCartons, 0)} cartons</summary><ul className="divide-y divide-outline-variant/30 px-3">{source.rows.map((row) => <li key={row.allocationId} className="grid gap-1 py-3 sm:grid-cols-[minmax(0,1fr)_auto]"><div><p className="font-label text-body-sm font-semibold">{row.internalItemCode} · {row.itemName}</p><p className="text-body-xs text-text-grey">{row.customerItemCode} · {row.categoryName || "Category unavailable"}</p><p className="text-body-xs text-text-grey">Lot {row.lotNumber} · {row.locationLabel}</p></div><p className="font-mono text-body-sm font-bold">{row.pickedCartons} cartons · {row.pickedUnits.toLocaleString()} units</p></li>)}</ul></details>)}</div><div className="mt-5 grid gap-2 sm:grid-cols-[1fr_auto]"><Link href="/outgoing?tab=ledger" className="inline-flex min-h-14 items-center justify-center gap-2 rounded-xl bg-brand-navy px-5 font-label text-body-md font-bold text-white"><Truck size={18} aria-hidden="true" />View Outgoing Ledger</Link><Link href="/outgoing?tab=logistics" className="inline-flex min-h-14 items-center justify-center rounded-xl border border-outline-variant px-5 font-label text-body-md font-semibold text-on-surface">Return to Picking Queue</Link></div></section></>;

  if (!started) return <div className="space-y-3">{stepper(step)}<section className="rounded-2xl border border-outline-variant/50 bg-surface-white p-4 shadow-elevation-1 sm:p-5"><p className="font-label text-body-sm font-semibold text-text-grey">{step === 1 ? "Ready to dispatch" : `Step ${step} of 3 · ${steps[step - 1]}`}</p><h2 className="mt-1 font-heading text-title-lg font-bold text-brand-navy">{step === 1 ? "Dispatch details" : "Continue dispatch"}</h2><p className="mt-1 font-body text-body-sm text-text-grey">Review the picked summary, scan each source pallet, verify the quantities, then confirm dispatch after supervisor approval.</p><dl className="mt-4 grid grid-cols-2 gap-3 rounded-xl border border-outline-variant/40 bg-surface-light-grey/20 p-3 sm:grid-cols-4"><div><dt className="text-body-xs text-text-grey">Pick List</dt><dd className="font-mono text-body-sm font-bold">{pickListNumber}</dd></div><div><dt className="text-body-xs text-text-grey">Source pallets</dt><dd className="font-mono text-body-sm font-bold">{sources.length}</dd></div><div><dt className="text-body-xs text-text-grey">Picked cartons</dt><dd className="font-mono text-body-sm font-bold">{cartons}</dd></div><div><dt className="text-body-xs text-text-grey">Picked units</dt><dd className="font-mono text-body-sm font-bold">{units.toLocaleString()}</dd></div></dl><ol className="mt-4 grid gap-2 sm:grid-cols-3">{steps.map((label, index) => <li key={label} className="rounded-xl border border-outline-variant/40 p-3"><p className="font-label text-body-sm font-bold">{index + 1}. {label}</p><p className="mt-1 text-body-xs text-text-grey">{stepDetails[index]}</p></li>)}</ol><p className="mt-3 text-body-xs text-text-grey">Verified source pallet IDs are saved on this device for this browser session. Dispatch checks the current Pick List again before posting.</p><button type="button" onClick={() => setStarted(true)} className="mt-4 inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-brand-navy px-4 font-label text-body-md font-bold text-white">{verifiedSources.length || step > 1 ? "Continue dispatch" : "Start dispatch"}<ArrowRight size={18} aria-hidden="true" /></button></section></div>;

  return <div className="space-y-3">{stepper(step)}
    {step === 1 && <section className="rounded-2xl border border-outline-variant/50 bg-surface-white p-4 shadow-elevation-1 sm:p-5"><p className="font-label text-body-xs font-semibold uppercase tracking-wide text-text-grey">Step 1 of 3</p><h2 className="font-heading text-title-md font-bold">Scan picked pallets</h2><p className="mt-1 font-body text-body-sm text-text-grey">Review the picked materials, then scan every source Pallet ID. Only cartons confirmed for this Pick List are included.</p><p className="mt-3 font-mono text-body-sm font-bold text-brand-navy">{pickListNumber}</p><dl className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-surface-light-grey/30 p-3 sm:grid-cols-4"><div><dt className="text-body-xs text-text-grey">Items / lots</dt><dd className="font-mono text-body-md font-bold">{allocations.filter((row) => row.pickedCartons > 0).length}</dd></div><div><dt className="text-body-xs text-text-grey">Source pallets</dt><dd className="font-mono text-body-md font-bold">{sources.length}</dd></div><div><dt className="text-body-xs text-text-grey">Picked cartons</dt><dd className="font-mono text-body-md font-bold">{cartons}</dd></div><div><dt className="text-body-xs text-text-grey">Picked units</dt><dd className="font-mono text-body-md font-bold">{units.toLocaleString()}</dd></div></dl><div className="mt-3 space-y-2">{sources.map((source) => <article key={source.palletId} className="rounded-xl border border-outline-variant/50 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-mono text-body-md font-bold text-brand-navy">{source.palletId}</h3><span className="rounded-full bg-surface-light-grey px-3 py-1 font-label text-body-xs font-semibold">{verified.has(normalize(source.palletId)) ? "Scanned" : "Waiting for scan"}</span></div>{source.rows.map((row) => <p key={row.allocationId} className="mt-2 text-body-sm"><strong>{row.internalItemCode}</strong> · Lot {row.lotNumber} · {row.pickedCartons} of {row.allocatedCartons} cartons picked · <MapPin size={14} className="inline" aria-hidden="true" /> {row.locationLabel}</p>)}</article>)}</div><div className="mt-4 rounded-xl border border-outline-variant/50 bg-white p-3"><p className="font-label text-body-sm font-bold">Scanned {verifiedSources.length} of {sources.length} source pallets</p><form onSubmit={submitScan} className="mt-3"><label htmlFor="dispatch-source-scan" className="font-label text-body-sm font-bold">Scan or enter source Pallet ID</label><input id="dispatch-source-scan" value={scanValue} onChange={(event) => setScanValue(event.target.value)} autoComplete="off" autoCapitalize="characters" spellCheck={false} autoFocus inputMode="text" className="mt-2 min-h-16 w-full rounded-xl border-2 border-outline-variant bg-white px-4 font-mono text-body-lg focus:border-primary focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary" placeholder="Scan Pallet ID" /><button type="submit" disabled={scanBusy || !scanValue.trim()} className="mt-2 min-h-14 w-full rounded-xl bg-brand-navy px-4 font-label text-body-md font-bold text-white disabled:opacity-50">{scanBusy ? "Verifying pallet…" : "Verify pallet"}</button></form><button type="button" onClick={() => setCameraOpen((open) => !open)} aria-expanded={cameraOpen} className="mt-2 inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl border border-outline-variant bg-white px-4 font-label text-body-md font-semibold"><Camera size={18} aria-hidden="true" />{cameraOpen ? "Close camera" : "Scan with camera"}</button>{cameraOpen && <div className="mt-2 rounded-xl border border-outline-variant bg-white p-3"><MobileQRScanner key={cameraKey} paused={scanBusy} onScan={(value) => void scanPallet(value)} /></div>}{scanError && <div role="alert" className="mt-3 rounded-xl border border-status-held/40 bg-status-held/5 p-3 text-body-sm"><p className="font-label font-bold">{scanError.message}</p>{scanError.nextAction && <p className="mt-1 text-text-grey">{scanError.nextAction}</p>}</div>}</div>{lastVerifiedId && <section className="mt-3 rounded-xl border border-status-available/40 bg-status-available/5 p-3"><h3 className="font-label text-body-md font-bold">Pallet verified · {lastVerifiedId}</h3><h4 className="mt-3 font-label text-body-sm font-bold">Original pallet contents</h4>{sourceContents.filter((content) => normalize(content.palletId) === normalize(lastVerifiedId)).map((content) => <p key={content.itemId + content.lotNumber} className="mt-1 rounded-lg border border-outline-variant/40 bg-white p-2 text-body-sm"><strong>{content.internalItemCode}</strong> · {content.customerItemCode || "No customer item code"}<br />{content.itemName} · {content.categoryName || "Category unavailable"}<br />Lot {content.lotNumber} · {content.locationLabel}<br /><span className="font-mono">{content.cartonsAtReceipt} cartons at receipt · {content.remainingCartons} currently remaining</span></p>)}<h4 className="mt-3 font-label text-body-sm font-bold">Allocated to this dispatch</h4>{sources.find((source) => normalize(source.palletId) === normalize(lastVerifiedId))?.rows.map((row) => <article key={row.allocationId} className="mt-2 rounded-lg border border-outline-variant/40 bg-white p-3"><p className="font-label text-body-sm font-bold">WIMS Item Code: {row.internalItemCode}</p><p className="text-body-sm">Customer Item Code: {row.customerItemCode}</p><p className="text-body-sm">{row.itemName} · {row.categoryName || "Category unavailable"}</p><p className="text-body-sm">Lot {row.lotNumber} · Source location {row.locationLabel}</p><p className="mt-1 font-mono text-body-sm">{row.pickedCartons} picked cartons × SPQ {row.spq} = {row.pickedUnits.toLocaleString()} units</p><p className="text-body-xs text-text-grey">{row.sourceOriginalCartons} cartons at receipt · {row.sourceRemainingCartons} remain on source pallet after picking</p></article>)}</section>}<button type="button" disabled={!readyForVerify} onClick={() => setStep(2)} className="mt-4 inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-brand-navy px-4 font-label text-body-md font-bold text-white disabled:opacity-50">Continue to Verify <ArrowRight size={18} aria-hidden="true" /></button></section>}

    {step === 2 && <section className="rounded-2xl border border-outline-variant/50 bg-surface-white p-4 shadow-elevation-1 sm:p-5"><p className="font-label text-body-xs font-semibold uppercase tracking-wide text-text-grey">Step 2 of 3</p><h2 className="font-heading text-title-md font-bold">Verify picked quantities</h2><p className="mt-1 text-body-sm text-text-grey">The scans match this Pick List. These are server-confirmed picked quantities; unpicked cartons stay on their source pallets or follow the approved recovery path.</p><div className="mt-3 space-y-2">{verifiedSources.map((source) => <article key={source.palletId} className="rounded-xl border border-status-available/40 bg-white p-3"><h3 className="font-mono text-body-md font-bold text-brand-navy">{source.palletId} · Verified</h3>{source.rows.map((row) => <div key={row.allocationId} className="mt-2 grid gap-2 border-t border-outline-variant/30 pt-2 sm:grid-cols-[minmax(0,1fr)_auto]"><p className="text-body-sm">{row.internalItemCode} · {row.itemName}<br /><span className="text-body-xs text-text-grey">Lot {row.lotNumber} · {row.locationLabel}</span></p><dl className="grid grid-cols-2 gap-2 text-body-xs"><div><dt className="text-text-grey">Reserved cartons</dt><dd className="font-mono font-bold">{row.allocatedCartons}</dd></div><div><dt className="text-text-grey">Verified picked</dt><dd className="font-mono font-bold">{row.pickedCartons}</dd></div><div><dt className="text-text-grey">Reserved units</dt><dd className="font-mono font-bold">{row.allocatedUnits}</dd></div><div><dt className="text-text-grey">Verified picked</dt><dd className="font-mono font-bold">{row.pickedUnits}</dd></div><div className="col-span-2"><dt className="text-text-grey">Not dispatched from this allocation</dt><dd className="font-mono font-bold">{Math.max(0, row.allocatedCartons - row.pickedCartons)} cartons · {Math.max(0, row.allocatedUnits - row.pickedUnits).toLocaleString()} units</dd></div></dl></div>)}</article>)}</div><div className="mt-4 grid grid-cols-2 gap-2"><button type="button" onClick={() => setStep(1)} className="inline-flex min-h-14 items-center justify-center gap-1 rounded-xl border border-outline-variant px-3 font-label text-body-sm font-semibold"><ArrowLeft size={16} aria-hidden="true" />Back to Scan</button><button type="button" onClick={() => setStep(3)} className="inline-flex min-h-14 items-center justify-center gap-1 rounded-xl bg-brand-navy px-3 font-label text-body-sm font-bold text-white">Continue to Complete <ArrowRight size={16} aria-hidden="true" /></button></div></section>}

    {step === 3 && <section className="rounded-2xl border border-outline-variant/50 bg-surface-white p-4 shadow-elevation-1 sm:p-5"><p className="font-label text-body-xs font-semibold uppercase tracking-wide text-text-grey">Step 3 of 3</p><h2 className="font-heading text-title-md font-bold">Complete dispatch</h2><dl className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-surface-light-grey/30 p-3 sm:grid-cols-4"><div><dt className="text-body-xs text-text-grey">Pick List</dt><dd className="font-mono text-body-sm font-bold">{pickListNumber}</dd></div><div><dt className="text-body-xs text-text-grey">Pallets verified</dt><dd className="font-mono text-body-sm font-bold">{verifiedSources.length}</dd></div><div><dt className="text-body-xs text-text-grey">Cartons</dt><dd className="font-mono text-body-sm font-bold">{cartons}</dd></div><div><dt className="text-body-xs text-text-grey">Units</dt><dd className="font-mono text-body-sm font-bold">{units.toLocaleString()}</dd></div></dl>{dispatchApproved ? <form action={dispatchAction} className="mt-4">{verifiedSources.map((source) => <input key={source.palletId} type="hidden" name="verifiedSourcePalletIds" value={source.palletId} />)}{expiryFields}<p className="mb-3 flex items-center gap-2 rounded-xl border border-status-available/40 bg-status-available/5 p-3 text-body-sm"><ShieldCheck size={19} aria-hidden="true" />Supervisor approval is recorded. Confirming posts the outgoing inventory transaction once.</p><button type="submit" disabled={!readyForVerify} className="inline-flex min-h-16 w-full items-center justify-center gap-2 rounded-xl bg-brand-navy px-5 font-label text-body-md font-bold text-white disabled:opacity-50"><Truck size={19} aria-hidden="true" />Confirm Dispatch</button></form> : <div role="status" className="mt-4 rounded-xl border border-status-pending/40 bg-status-pending/5 p-3"><h3 className="font-label text-body-sm font-bold">Supervisor approval required</h3><p className="mt-1 text-body-sm text-text-grey">{approvalMessage}</p><Link href={`/pick-lists/${pickListId}/pick/pallets`} className="mt-2 inline-flex min-h-11 items-center rounded-lg border border-outline-variant bg-white px-4 font-label text-body-sm font-semibold">Return to Picking</Link></div>}<button type="button" onClick={() => setStep(2)} className="mt-3 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-outline-variant px-4 font-label text-body-sm font-semibold"><ArrowLeft size={16} aria-hidden="true" />Back to Verify</button></section>}
  </div>;
}

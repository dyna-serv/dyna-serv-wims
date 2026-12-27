"use client";

import { SearchableSelect } from "@/components/ui/SearchableSelect";

import Link from "next/link";
import type { CycleCountLineRow, CycleCountSessionRow } from "@/lib/db/queries/cycle-count";
import { LocationCountSelector } from "./LocationCountSelector";
import { StockCountPalletIdentifier } from "./StockCountPalletIdentifier";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";

type FormAction = (formData: FormData) => Promise<void>;
type ActiveCount = {
  session: {
    id: string;
    countNumber: string;
    locationId: string;
    locationLabel: string | null;
    status: string;
    snapshotAt: Date;
    counterName: string | null;
  };
  lines: CycleCountLineRow[];
  events: Array<{ eventType: string; rawValue: string | null; note: string | null; createdAt: Date }>;
};

const STATUS_LABELS: Record<string, string> = {
  counting: "COUNTING",
  submitted: "AWAITING REVIEW",
  approved: "APPROVED",
  rejected: "RECOUNT REQUIRED",
  posted: "POSTED",
  cancelled: "CANCELLED",
};

export function StockCountTab({
  locations,
  sessions,
  active,
  error,
  createAction,
  recordAction,
  submitAction,
  approveAction,
  rejectAction,
  recountAction,
  postAction,
  lookupPalletAction,
}: {
  locations: Array<{ id: string; label: string | null; zone: string; rack: string | null; level: string | null; position: string | null; stockLineCount: number; activeSessionCount: number; activeSessionId: string | null; activePalletCount: number; recordedCartons: number; lastCountAt: Date | null }>;
  sessions: CycleCountSessionRow[];
  active: ActiveCount | null;
  error?: string;
  createAction: FormAction;
  recordAction: FormAction;
  submitAction: FormAction;
  approveAction: FormAction;
  rejectAction: FormAction;
  recountAction: FormAction;
  postAction: FormAction;
  lookupPalletAction: (sessionId: string, palletId: string) => Promise<{ ok: true; palletId: string; locationLabel: string | null; lineIds: string[] } | { ok: false; reason: string; locations?: string[]; palletId?: string }>;
}) {
  const { formatDateTime } = useFormatSettings();
  const status = active?.session.status;
  const renderCountEntry = (line: CycleCountLineRow) => status === "counting" || status === "rejected" ? (
    <form action={recordAction} className="flex min-w-0 flex-wrap items-end gap-2">
      <input type="hidden" name="sessionId" value={active?.session.id} />
      <input type="hidden" name="lineId" value={line.id} />
      {line.lineKind === "pallet" ? <label className="font-label text-label-sm font-semibold text-text-grey">Actual cartons
        <input name="countedQty" type="number" min="0" max="2147483647" required defaultValue={line.countedCartons ?? ""} aria-label={`Actual cartons on Pallet ID ${line.palletId} for ${line.itemCode}, lot ${line.lotNumber}`} className="mt-1 h-11 w-28 rounded-lg border border-outline-variant px-2 font-mono text-body-md text-on-surface focus-visible:ring-2 focus-visible:ring-brand-navy" />
      </label> : <><label className="font-label text-label-sm font-semibold text-text-grey">Actual cartons
        <input name="countedCartons" type="number" min="0" max="2147483647" required defaultValue={line.countedCartons ?? (line.countedQty === null ? "" : Math.floor(line.countedQty / (line.spqSnapshot ?? 1)))} aria-label={`Actual loose-stock cartons for ${line.itemCode}, lot ${line.lotNumber}`} className="mt-1 h-11 w-28 rounded-lg border border-outline-variant px-2 font-mono text-body-md text-on-surface focus-visible:ring-2 focus-visible:ring-brand-navy" />
      </label><label className="font-label text-label-sm font-semibold text-text-grey">Loose pieces
        <input name="countedQty" type="number" min="0" max={(line.spqSnapshot ?? 1) - 1} required defaultValue={line.countedQty === null ? "" : line.countedQty % (line.spqSnapshot ?? 1)} aria-label={`Loose pieces for ${line.itemCode}, lot ${line.lotNumber}`} className="mt-1 h-11 w-28 rounded-lg border border-outline-variant px-2 font-mono text-body-md text-on-surface focus-visible:ring-2 focus-visible:ring-brand-navy" />
      </label></>}
      <label className="flex min-h-11 items-center gap-2 font-body text-body-xs text-text-grey"><input name="zeroConfirmed" value="yes" type="checkbox" className="h-5 w-5 accent-brand-navy focus-visible:ring-2 focus-visible:ring-brand-navy" /> Physically empty</label>
      <input name="note" placeholder="Surplus reason, if any" aria-label={`Explanation for ${line.itemCode}`} className="h-11 min-w-36 flex-1 rounded-lg border border-outline-variant px-2 font-body text-body-sm focus-visible:ring-2 focus-visible:ring-brand-navy" />
      <button type="submit" className="min-h-11 rounded-lg border border-brand-navy px-3 font-label text-label-sm font-semibold text-brand-navy focus-visible:ring-2 focus-visible:ring-brand-navy">Save count</button>
    </form>
  ) : <span className="font-label text-label text-text-grey">Locked for review</span>;
  const palletGroups = active ? [...active.lines.reduce((groups, line) => {
    const key = line.lineKind === "pallet" ? `pallet:${line.palletId}` : "loose";
    const group = groups.get(key) ?? { key, palletId: line.palletId, lines: [] as CycleCountLineRow[] };
    group.lines.push(line);
    groups.set(key, group);
    return groups;
  }, new Map<string, { key: string; palletId: string | null; lines: CycleCountLineRow[] }>()).values()] : [];
  const expectedPalletIds = [...new Set(active?.lines.map((line) => line.palletId).filter((value): value is string => Boolean(value)) ?? [])];
  const floorEntry = status === "counting" || status === "rejected";
  const submittedEvent = active?.events.find((event) => event.eventType === "submitted");

  return (
    <div className="mt-6 space-y-6">
      {error && (
        <div role="alert" className="rounded-2xl border border-status-held/30 bg-status-held/10 p-4 text-status-held">
          <p className="font-label text-label font-bold">Stock count needs attention</p>
          <p className="mt-1 font-body text-body-sm">
            {error === "no_stock_at_location"
              ? "This location has no recorded inventory to count. Stock Count only reconciles existing inventory; use Receiving to record incoming stock. Empty-location verification is not available in this flow."
              : error === "forbidden"
              ? "Your account does not have permission to start a stock count. Ask a supervisor or administrator to grant cycle-count creation access."
              : error === "location_not_found"
              ? "That location is no longer active. Refresh the page and choose another location."
              : error === "active_count_exists"
              ? "An active count already exists at this location. Open that session and resume or finish it before starting another count."
              : error === "pallet_stock_exceeds_balance" || error === "pallet_stock_invalid"
              ? "Pallet-level stock does not reconcile with the current location balance. No count was created. Ask a supervisor to review the pallet trace and retry after correction."
              : error === "stale_pallet_snapshot"
              ? "A Pallet ID allocation changed after this count was created. Recount the affected line before posting reconciliation."
              : error === "surplus_explanation_required"
              ? "A physical quantity above the snapshot requires an explanation. Enter the reason for the surplus, then save the line again."
              : error === "recount_reason_required"
              ? "A reason is required before requesting a recount."
              : error === "zero_confirmation_required"
              ? "A zero count needs explicit confirmation that the line was checked and is physically empty."
              : error === "count_exceeds_limit"
              ? "That count is above the supported quantity limit. Check the entered carton or unit count and record the physical quantity again."
              : error === "missing_lines_confirmation_required"
              ? "Confirm that every preloaded line was checked before submitting this count."
              : `The count could not be started (${error.replaceAll("_", " ")}). Refresh and try again.`}
          </p>
        </div>
      )}
      <section className="rounded-xl border border-outline-variant bg-surface-white p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="font-heading text-title-md font-bold text-on-surface">Physical Stock Count</h2><p className="mt-1 font-body text-body-sm text-text-grey">Verify physical stock by location or pallet.</p></div>
          <span className="rounded-full bg-surface-low px-3 py-1 font-label text-label-sm font-semibold text-text-grey">Supervisor review before posting</span>
        </div>

        <LocationCountSelector locations={locations} createAction={createAction} />
      </section>

      {active && (
        <section className="rounded-xl border border-brand-navy/20 bg-surface-white p-4 sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-mono text-body-md font-bold text-brand-navy">{active.session.countNumber}</p>
              <p className="mt-1 font-body text-body-sm text-text-grey">{active.session.locationLabel ?? active.session.locationId} · {active.session.counterName ?? "Warehouseman not recorded"} · Started {formatDateTime(active.session.snapshotAt)}{submittedEvent ? ` · Submitted ${formatDateTime(submittedEvent.createdAt)}` : ""}</p>
            </div>
            <span className="inline-flex w-fit rounded-full bg-status-pending/10 px-3 py-1 font-label text-label font-semibold text-status-pending">{STATUS_LABELS[active.session.status] ?? active.session.status}</span>
          </div>

          {floorEntry && <div className="mt-4 space-y-2"><h3 className="font-heading text-title-sm font-bold text-on-surface">1. Identify pallet</h3><StockCountPalletIdentifier sessionId={active.session.id} expectedPallets={expectedPalletIds} lookup={lookupPalletAction} /></div>}

          <h3 className="mt-4 font-heading text-title-sm font-bold text-on-surface">2. Count physical stock</h3>
          <div className="mt-2 space-y-3">
            {palletGroups.map((group) => {
              const isPallet = group.key !== "loose";
              const expectedCartons = group.lines.reduce((sum, line) => sum + Number(line.systemCartons ?? Math.floor(Number(line.systemQty ?? 0) / (line.spqSnapshot ?? 1))), 0);
              const actualCartons = group.lines.reduce((sum, line) => sum + Number(line.countedCartons ?? 0), 0);
              return <details id={isPallet ? `count-pallet-${group.palletId}` : "count-loose-stock"} key={group.key} open className="scroll-mt-24 overflow-hidden rounded-xl border border-outline-variant bg-surface-white">
                <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 bg-surface-low px-3 py-3 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-navy sm:px-4">
                  <span><strong className="font-mono text-brand-navy">{isPallet ? group.palletId : "Loose stock"}</strong><span className="ml-2 text-body-sm text-text-grey">{isPallet ? `${group.lines.length} item/lot line${group.lines.length === 1 ? "" : "s"}` : "Not assigned to a pallet"}</span></span>
                  <span className="font-mono text-body-sm">{actualCartons} / {expectedCartons.toLocaleString()} cartons counted</span>
                </summary>
                <div className="divide-y divide-outline-variant/60">
                  {group.lines.map((line) => {
                    const expectedPieces = Number(line.systemQty ?? 0);
                    const actualPieces = Number(line.countedQty ?? 0);
                    return <article key={line.id} className="grid gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(250px,0.8fr)] sm:items-center sm:p-4">
                      <div className="min-w-0">
                        <p className="font-mono text-body-sm font-bold text-brand-navy">{line.itemCode}{line.customerItemCode ? <span className="ml-2 font-body font-normal text-text-grey">Customer code {line.customerItemCode}</span> : null}</p>
                        <p className="mt-0.5 font-body text-body-sm text-on-surface">{line.itemName}{line.itemDescription ? ` · ${line.itemDescription}` : ""}</p>
                        <p className="mt-0.5 font-body text-body-xs text-text-grey">Lot {line.lotNumber} · {line.lineKind === "pallet" ? "Pallet stock" : "Loose stock"} · {line.uom}</p>
                        <dl className="mt-2 grid grid-cols-2 gap-2 text-body-xs sm:grid-cols-3">
                          <div><dt className="text-text-grey">Expected</dt><dd className="font-mono font-semibold">{line.lineKind === "pallet" ? `${line.systemCartons ?? 0} cartons · ` : `${Math.floor(expectedPieces / (line.spqSnapshot ?? 1))} cartons · ${expectedPieces % (line.spqSnapshot ?? 1)} loose pieces · `}{expectedPieces.toLocaleString()} pcs</dd></div>
                          <div><dt className="text-text-grey">Actual</dt><dd className="font-mono font-semibold">{line.countedQty === null ? "Not counted" : `${line.lineKind === "pallet" ? `${line.countedCartons} cartons · ` : `${line.countedCartons ?? Math.floor(actualPieces / (line.spqSnapshot ?? 1))} cartons · ${actualPieces % (line.spqSnapshot ?? 1)} loose pieces · `}${actualPieces.toLocaleString()} pcs`}</dd></div>
                          <div><dt className="text-text-grey">Variance</dt><dd className={`font-mono font-semibold ${line.variance === null ? "text-text-grey" : line.variance === 0 ? "text-status-available" : "text-status-pending"}`}>{line.variance === null ? "—" : `${line.variance > 0 ? "+" : ""}${line.variance.toLocaleString()} pcs`}</dd></div>
                        </dl>
                      </div>
                      {renderCountEntry(line)}
                    </article>;
                  })}
                </div>
              </details>;
            })}
            {active.lines.length === 0 && <p className="rounded-xl border border-dashed border-outline-variant p-6 text-center font-body text-body-sm text-text-grey">This count has no stock lines to review.</p>}
          </div>

          <h3 className="mt-4 font-heading text-title-sm font-bold text-on-surface">3. Review count</h3>
          <div className="mt-2 grid gap-2 rounded-xl bg-surface-low p-3 text-body-sm sm:grid-cols-2 xl:grid-cols-4">
            <p><span className="text-text-grey">Pallets counted</span><br /><strong>{new Set(active.lines.filter((line) => line.lineKind === "pallet" && line.status === "counted").map((line) => line.palletId)).size} / {expectedPalletIds.length}</strong></p>
            <p><span className="text-text-grey">Expected / actual cartons</span><br /><strong>{active.lines.reduce((sum, line) => sum + Number(line.systemCartons ?? Math.floor(Number(line.systemQty ?? 0) / (line.spqSnapshot ?? 1))), 0).toLocaleString()} / {active.lines.reduce((sum, line) => sum + Number(line.countedCartons ?? 0), 0).toLocaleString()}</strong></p>
            <p><span className="text-text-grey">Expected / actual pieces</span><br /><strong>{active.lines.reduce((sum, line) => sum + Number(line.systemQty ?? 0), 0).toLocaleString()} / {active.lines.reduce((sum, line) => sum + Number(line.countedQty ?? 0), 0).toLocaleString()}</strong></p>
            <p><span className="text-text-grey">Counted lines</span><br /><strong>{active.lines.filter((line) => line.status === "counted").length} / {active.lines.length}</strong></p>
          </div>
          {expectedPalletIds.filter((palletId) => active.lines.filter((line) => line.palletId === palletId).some((line) => line.status !== "counted")).length > 0 && <p role="status" className="mt-2 rounded-lg border border-status-pending/30 bg-status-pending/10 px-3 py-2 font-body text-body-sm text-on-surface">Uncounted pallets: {expectedPalletIds.filter((palletId) => active.lines.filter((line) => line.palletId === palletId).some((line) => line.status !== "counted")).join(", ")}</p>}
          {active.events.filter((event) => ["location_mismatch", "unidentified_pallet"].includes(event.eventType)).length > 0 && <div className="mt-2 rounded-lg border border-status-held/30 bg-status-held/10 p-3" role="status"><p className="font-label text-label-sm font-bold text-status-held">Pallet scan exceptions</p><ul className="mt-1 space-y-1 font-body text-body-sm text-on-surface">{active.events.filter((event) => ["location_mismatch", "unidentified_pallet"].includes(event.eventType)).map((event, index) => <li key={`${event.eventType}-${event.createdAt.toISOString()}-${index}`}>{event.eventType === "location_mismatch" ? "Wrong location" : "Unidentified pallet"}: <span className="font-mono">{event.rawValue ?? "No Pallet ID"}</span>{event.note ? ` · ${event.note}` : ""}</li>)}</ul></div>}

          <div className="mt-5 flex flex-wrap justify-end gap-3">
            {active.session.status === "counting" || active.session.status === "rejected" ? <><h3 className="w-full font-heading text-title-sm font-bold text-on-surface">4. Submit for review</h3><form action={submitAction}><input type="hidden" name="sessionId" value={active.session.id} /><label className="mr-3 inline-flex min-h-11 items-center gap-2 font-body text-xs text-text-grey"><input name="missingLinesConfirmed" value="yes" type="checkbox" required className="h-5 w-5 accent-brand-navy focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2" /> I checked every line, including lines counted as zero.</label><button type="submit" className="min-h-11 rounded-xl bg-brand-navy px-4 font-label text-label font-semibold text-surface-white focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2">Submit for supervisor review</button></form></> : null}
            {active.session.status === "submitted" ? <><form action={recountAction} className="flex flex-wrap gap-2"><input type="hidden" name="sessionId" value={active.session.id} /><SearchableSelect name="lineId" required className="min-h-11 rounded-xl border border-outline-variant px-3 font-body text-sm focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2"><option value="">Select variance to recount</option>{active.lines.filter((line) => line.variance !== null && line.variance !== 0).map((line) => <option key={line.id} value={line.id}>{line.palletId ? `${line.palletId} · ` : ""}{line.itemCode} · {line.lotNumber}</option>)}</SearchableSelect><input name="reason" required minLength={3} maxLength={1000} placeholder="Reason for recount" className="h-11 rounded-xl border border-outline-variant px-3 font-body text-sm focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2" /><button type="submit" className="min-h-11 rounded-xl border border-status-held px-4 font-label text-label font-semibold text-status-held focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2">Request recount</button></form><form action={rejectAction} className="flex flex-wrap gap-2"><input type="hidden" name="sessionId" value={active.session.id} /><label className="sr-only" htmlFor="stock-count-reject-reason">Reason for rejecting this count</label><input id="stock-count-reject-reason" name="reason" required minLength={3} maxLength={1000} placeholder="Reason for rejecting this count" className="min-h-11 min-w-56 rounded-xl border border-outline-variant px-3 font-body text-body-sm focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2" /><button type="submit" className="min-h-11 rounded-xl border border-status-held px-4 font-label text-label font-semibold text-status-held focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2">Reject count</button></form><form action={approveAction}><input type="hidden" name="sessionId" value={active.session.id} /><button type="submit" className="min-h-11 rounded-xl bg-brand-navy px-4 font-label text-label font-semibold text-surface-white focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2">Approve count</button></form></> : null}
            {active.session.status === "approved" ? <form action={postAction}><input type="hidden" name="sessionId" value={active.session.id} /><button type="submit" className="min-h-11 rounded-xl bg-status-available px-4 font-label text-label font-semibold text-surface-white focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy focus-visible:ring-offset-2">Post reconciliation</button></form> : null}
          </div>
        </section>
      )}

      <section aria-labelledby="count-history-heading">
        <div className="mb-3"><h2 id="count-history-heading" className="font-heading text-title-md font-bold text-on-surface">Count session history</h2><p className="mt-1 font-body text-body-sm text-text-grey">Open a session to inspect its pallet and item/lot details.</p></div>
        <div className="overflow-x-auto rounded-xl border border-outline-variant bg-surface-white">
          <table className="w-full min-w-[820px] border-collapse text-left">
            <thead className="bg-surface-low font-label text-label-sm text-text-grey"><tr><th scope="col" className="px-3 py-2">Session reference</th><th scope="col" className="px-3 py-2">Location</th><th scope="col" className="px-3 py-2">Count date</th><th scope="col" className="px-3 py-2">Counted by</th><th scope="col" className="px-3 py-2 text-right">Pallets</th><th scope="col" className="px-3 py-2 text-right">Variance</th><th scope="col" className="px-3 py-2">Review state</th><th scope="col" className="px-3 py-2 text-right">Action</th></tr></thead>
            <tbody className="divide-y divide-outline-variant/60">
              {sessions.map((session) => <tr key={session.id} className="font-body text-body-sm text-on-surface"><th scope="row" className="px-3 py-3 font-mono font-semibold text-brand-navy">{session.countNumber}</th><td className="px-3 py-3">{session.locationLabel ?? session.locationId}</td><td className="px-3 py-3 text-text-grey">{formatDateTime(session.createdAt)}</td><td className="px-3 py-3">{session.countedByName ?? "Unknown user"}</td><td className="px-3 py-3 text-right font-mono">{session.palletCount}</td><td className="px-3 py-3 text-right font-mono">{session.status === "counting" || session.status === "rejected" ? "—" : `${session.varianceLineCount} lines · ${session.totalVariance.toLocaleString()} pcs`}</td><td className="px-3 py-3">{STATUS_LABELS[session.status] ?? session.status}</td><td className="px-3 py-3 text-right"><details className="text-left"><summary className="cursor-pointer list-none font-label text-label-sm font-semibold text-brand-navy underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">Expand lines</summary><ul className="mt-1 max-h-72 min-w-72 overflow-y-auto rounded-lg border border-outline-variant bg-surface-white p-3 text-left">{session.details.map((line, index) => <li key={`${line.palletId ?? "loose"}-${line.itemCode}-${line.lotNumber}-${index}`} className="border-b border-outline-variant/50 py-2 last:border-0"><p className="font-mono font-semibold text-brand-navy">{line.palletId ?? "Loose stock"} · {line.itemCode}</p><p className="text-text-grey">{line.itemName} · Lot {line.lotNumber}</p><p className="font-mono">Expected {line.systemCartons ?? "—"} cartons / {line.systemQty.toLocaleString()} pcs · Actual {line.countedCartons ?? "—"} cartons / {line.countedQty?.toLocaleString() ?? "—"} pcs · Variance {line.variance === null ? "—" : line.variance.toLocaleString()}</p></li>)}</ul></details><Link href={`/inventory?tab=stock-count&count=${session.id}`} className="ml-3 inline-flex min-h-10 items-center rounded-lg border border-outline-variant px-3 font-label text-label-sm font-semibold text-brand-navy focus-visible:ring-2 focus-visible:ring-brand-navy">Open</Link></td></tr>)}
              {sessions.length === 0 && <tr><td colSpan={8} className="px-4 py-8 text-center font-body text-body-sm text-text-grey">No count sessions yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

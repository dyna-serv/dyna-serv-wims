"use client";

import { SearchableSelect } from "@/components/ui/SearchableSelect";

import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import type { CycleCountLineRow, CycleCountSessionRow } from "@/lib/db/queries/cycle-count";
import { DataTable } from "@/components/tables/DataTable";
import { LocationCountSelector } from "./LocationCountSelector";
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
  };
  lines: CycleCountLineRow[];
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
  rejectAction: _rejectAction,
  recountAction,
  postAction,
}: {
  locations: Array<{ id: string; label: string | null; zone: string; rack: string | null; level: string | null; position: string | null; stockLineCount: number; systemQty: number; activeSessionCount: number }>;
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
}) {
  const { formatDateTime } = useFormatSettings();
  const status = active?.session.status;
  const renderCountEntry = (line: CycleCountLineRow) => status === "counting" || status === "rejected" ? (
    <form action={recordAction} className="flex min-w-[240px] flex-wrap items-center gap-2">
      <input type="hidden" name="sessionId" value={active?.session.id} />
      <input type="hidden" name="lineId" value={line.id} />
      <input name="countedQty" type="number" min="0" required defaultValue={line.countedQty ?? ""} aria-label={`Physical count for ${line.itemCode}`} className="h-11 w-24 rounded-lg border border-outline-variant px-2 font-mono text-body-sm" />
      <label className="flex min-h-11 items-center gap-1 font-body text-body-sm text-text-grey"><input name="zeroConfirmed" value="yes" type="checkbox" /> Confirm zero</label>
      <input name="note" placeholder="Reason if surplus" aria-label={`Explanation for ${line.itemCode}`} className="h-11 min-w-40 rounded-lg border border-outline-variant px-2 font-body text-body-sm" />
      <button type="submit" className="h-11 rounded-lg border border-brand-navy px-3 font-label text-label font-semibold text-brand-navy">Save</button>
    </form>
  ) : <span className="font-label text-label text-text-grey">Locked for review</span>;

  const columns: ColumnDef<CycleCountLineRow, unknown>[] = [
    {
      accessorKey: "itemCode",
      header: "Item",
      cell: ({ row }) => <div><p className="font-mono font-semibold text-on-surface">{row.original.itemCode}</p><p className="mt-1 font-body text-body-sm text-text-grey">{row.original.itemName}</p>{row.original.itemDescription ? <p className="mt-1 max-w-xs font-body text-body-sm text-text-grey">{row.original.itemDescription}</p> : null}</div>,
    },
    { accessorKey: "lotNumber", header: "Lot", cell: ({ getValue }) => <span className="font-mono">{String(getValue() || "Not recorded")}</span> },
    { accessorKey: "uom", header: "UOM", cell: ({ getValue }) => <span className="font-mono">{String(getValue() || "Not recorded")}</span> },
    {
      accessorKey: "systemQty",
      header: "System snapshot",
      cell: ({ row }) => status === "counting" || status === "rejected" ? "Hidden during count" : row.original.systemQty.toLocaleString(),
    },
    {
      accessorKey: "countedQty",
      header: "Physical count",
      cell: ({ getValue }) => getValue() == null ? "Not recorded" : Number(getValue()).toLocaleString(),
    },
    {
      accessorKey: "variance",
      header: "Variance",
      meta: { align: "right" },
      cell: ({ row }) => {
        if (status === "counting" || status === "rejected") return <span className="text-text-grey">Shown after submission</span>;
        const variance = row.original.variance;
        if (variance === null) return <span className="text-text-grey">Not recorded</span>;
        return <span className={`font-mono font-semibold ${variance === 0 ? "text-status-available" : "text-status-pending"}`}>{variance > 0 ? `+${variance}` : variance}</span>;
      },
    },
    { id: "actions", header: "Action", cell: ({ row }) => renderCountEntry(row.original) },
  ];

  return (
    <div className="mt-6 space-y-6">
      {error && (
        <div role="alert" className="rounded-2xl border border-status-held/30 bg-status-held/10 p-4 text-status-held">
          <p className="font-label text-label font-bold">Count could not be started</p>
          <p className="mt-1 font-body text-body-sm">
            {error === "no_stock_at_location"
              ? "This location has no system stock to count. Choose a location with stock, or confirm that the location is intentionally empty before creating an empty-location count."
              : error === "forbidden"
              ? "Your account does not have permission to start a stock count. Ask a supervisor or administrator to grant cycle-count creation access."
              : error === "location_not_found"
              ? "That location is no longer active. Refresh the page and choose another location."
              : error === "surplus_explanation_required"
              ? "A physical quantity above the snapshot requires an explanation. Enter the reason for the surplus, then save the line again."
              : error === "recount_reason_required"
              ? "A reason is required before requesting a recount."
              : error === "zero_confirmation_required"
              ? "A zero count needs explicit confirmation that the line was checked and is physically empty."
              : error === "missing_lines_confirmation_required"
              ? "Confirm that every preloaded line was checked before submitting this count."
              : `The count could not be started (${error.replaceAll("_", " ")}). Refresh and try again.`}
          </p>
        </div>
      )}
      <section className="rounded-2xl border border-outline-variant/40 bg-surface-white p-5 shadow-elevation-1 sm:p-6">
        <p className="font-label text-label font-semibold uppercase tracking-[0.08em] text-brand-navy">Physical inventory control</p>
        <h2 className="mt-2 font-heading text-title-md font-bold text-on-surface">Stock Count &amp; Reconciliation</h2>
        <p className="mt-2 max-w-3xl font-body text-body-sm text-text-grey">
          Compare the system snapshot with the physical warehouse count. Variances require review and are posted as audited reconciliation transactions; the system quantity is never edited directly.
        </p>
        <p className="mt-2 font-body text-body-sm font-semibold text-brand-navy">
          Select a location with recorded stock, start the count, then enter the physical quantity for each item and lot.
        </p>

        <LocationCountSelector locations={locations} createAction={createAction} />
      </section>

      {active && (
        <section className="rounded-2xl border border-brand-navy/20 bg-surface-white p-5 shadow-elevation-1 sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="font-mono text-body-md font-bold text-brand-navy">{active.session.countNumber}</p>
              <p className="mt-1 font-body text-body-sm text-text-grey">{active.session.locationLabel ?? active.session.locationId} · Snapshot {formatDateTime(active.session.snapshotAt)}</p>
            </div>
            <span className="inline-flex w-fit rounded-full bg-status-pending/10 px-3 py-1 font-label text-label font-semibold text-status-pending">{STATUS_LABELS[active.session.status] ?? active.session.status}</span>
          </div>

          <DataTable
            columns={columns}
            data={active.lines}
            title="Count line items"
            subtitle="System snapshots stay hidden until the count is submitted."
            initialPageSize={20}
            tableBreakpoint="md"
            stickyColumnIds={["itemCode"]}
            emptyMessage="This count has no line items."
            renderMobileCard={({ row }) => {
              const line = row.original;
              return (
                <article className="space-y-3 rounded-xl border border-outline-variant/40 bg-surface-white p-4 shadow-xs">
                  <div><h3 className="font-mono font-bold text-brand-navy">{line.itemCode}</h3><p className="font-body text-body-sm text-text-grey">{line.itemName}</p>{line.itemDescription && <p className="font-body text-body-sm text-text-grey">{line.itemDescription}</p>}</div>
                  <dl className="grid grid-cols-2 gap-3 text-body-sm">
                    <div><dt className="text-text-grey">Lot</dt><dd className="font-mono">{line.lotNumber || "Not recorded"}</dd></div>
                    <div><dt className="text-text-grey">UOM</dt><dd className="font-mono">{line.uom || "Not recorded"}</dd></div>
                    <div><dt className="text-text-grey">System snapshot</dt><dd className="font-mono">{status === "counting" || status === "rejected" ? "Hidden during count" : line.systemQty.toLocaleString()}</dd></div>
                    <div><dt className="text-text-grey">Physical count</dt><dd className="font-mono">{line.countedQty === null ? "Not recorded" : line.countedQty.toLocaleString()}</dd></div>
                    <div><dt className="text-text-grey">Variance</dt><dd className="font-mono">{status === "counting" || status === "rejected" ? "Shown after submission" : line.variance === null ? "Not recorded" : line.variance > 0 ? `+${line.variance}` : line.variance}</dd></div>
                  </dl>
                  {renderCountEntry(line)}
                </article>
              );
            }}
          />

          <div className="mt-5 flex flex-wrap justify-end gap-3">
            {active.session.status === "counting" || active.session.status === "rejected" ? <form action={submitAction}><input type="hidden" name="sessionId" value={active.session.id} /><label className="mr-3 inline-flex items-center gap-2 font-body text-xs text-text-grey"><input name="missingLinesConfirmed" value="yes" type="checkbox" required /> I confirm every preloaded line was checked, including lines counted as zero.</label><button type="submit" className="min-h-11 rounded-xl bg-brand-navy px-4 font-label text-label font-semibold text-surface-white">Submit for Review</button></form> : null}
            {active.session.status === "submitted" ? <><form action={recountAction} className="flex flex-wrap gap-2"><input type="hidden" name="sessionId" value={active.session.id} /><SearchableSelect name="lineId" required className="h-11 rounded-xl border border-outline-variant px-3 font-body text-sm"><option value="">Select variance to recount</option>{active.lines.filter((line) => line.variance !== null && line.variance !== 0).map((line) => <option key={line.id} value={line.id}>{line.itemCode} · {line.lotNumber}</option>)}</SearchableSelect><input name="reason" required placeholder="Reason for recount" className="h-11 rounded-xl border border-outline-variant px-3 font-body text-sm" /><button type="submit" className="min-h-11 rounded-xl border border-status-held px-4 font-label text-label font-semibold text-status-held">Request Recount</button></form><form action={approveAction}><input type="hidden" name="sessionId" value={active.session.id} /><button type="submit" className="min-h-11 rounded-xl bg-brand-navy px-4 font-label text-label font-semibold text-surface-white">Approve Count</button></form></> : null}
            {active.session.status === "approved" ? <form action={postAction}><input type="hidden" name="sessionId" value={active.session.id} /><button type="submit" className="min-h-11 rounded-xl bg-status-available px-4 font-label text-label font-semibold text-surface-white">Post Reconciliation</button></form> : null}
          </div>
        </section>
      )}

      <section>
        <div className="mb-4 flex items-end justify-between"><div><h2 className="font-heading text-title-md font-bold text-on-surface">Count sessions</h2><p className="mt-1 font-body text-body-sm text-text-grey">Historical counts and variance totals.</p></div></div>
        <div className="space-y-3">
          {sessions.length === 0 ? <div className="rounded-2xl border border-dashed border-outline-variant bg-surface-white px-6 py-10 text-center font-body text-body-sm text-text-grey">No count sessions yet.</div> : sessions.map((session) => <div key={session.id} className="flex flex-col gap-3 rounded-2xl border border-outline-variant/40 bg-surface-white p-4 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-mono text-body-sm font-bold text-brand-navy">{session.countNumber}</p><p className="mt-1 font-body text-body-sm text-text-grey">{session.locationLabel ?? session.locationId} · {session.countedLineCount}/{session.lineCount} lines counted</p></div><div className="flex items-center gap-3"><span className="font-mono text-body-sm font-semibold text-on-surface">Variance {session.totalVariance > 0 ? `+${session.totalVariance}` : session.totalVariance}</span><Link href={`/inventory?tab=stock-count&count=${session.id}`} className="font-label text-label font-semibold text-brand-navy">Open</Link></div></div>)}
        </div>
      </section>
    </div>
  );
}

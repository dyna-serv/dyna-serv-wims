"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Search } from "@/components/ui/icons";
import type { PickListPickingProgress, PickListRow } from "@/lib/db/queries/withdrawals";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";

type QueueMode = "pick" | "dispatch";
type QueueFilter = "all" | "primary" | "secondary";
type QueueCounts = { all: number; primary: number; secondary: number };

const FLOW_LABELS: Record<string, string> = {
  vmi: "VMI",
  trading: "Trading",
  supplies: "Supplies",
};

export function PickQueueSection({
  mode,
  rows,
  canExecute,
  counts,
  progress,
  searchValue,
}: {
  mode: QueueMode;
  rows: PickListRow[];
  canExecute: boolean;
  counts: QueueCounts;
  progress: Record<string, PickListPickingProgress>;
  searchValue: string;
}) {
  const { formatDateTime } = useFormatSettings();
  const isDispatch = mode === "dispatch";
  const [filter, setFilter] = useState<QueueFilter>("all");
  const sectionId = `queue-${mode}-title`;
  const labels = isDispatch
    ? { all: "All", primary: "Pending Approval", secondary: "Ready for Dispatch" }
    : { all: "All", primary: "For Picking", secondary: "In Progress" };
  const filters: Array<{ key: QueueFilter; label: string; count: number }> = [
    { key: "all", label: labels.all, count: counts.all },
    { key: "primary", label: labels.primary, count: counts.primary },
    { key: "secondary", label: labels.secondary, count: counts.secondary },
  ];
  const visibleRows = rows.filter((row) => {
    if (filter === "all") return true;
    if (isDispatch) return filter === "primary"
      ? row.status === "pending_dispatch_approval"
      : row.status === "for_dispatch" && row.dispatchReservationActive === true;
    return filter === "primary"
      ? !progress[row.id]?.hasActivity
      : progress[row.id]?.hasActivity === true;
  });

  return (
    <section aria-labelledby={sectionId} className="mt-4 space-y-3">
      <h2 id={sectionId} className="font-heading text-title-md font-bold text-on-surface">
        {isDispatch ? "Dispatch Queue" : "Picking Queue"}
      </h2>

      <div role="group" aria-label={`${isDispatch ? "Dispatch" : "Picking"} queue filters`} className="flex flex-wrap gap-1.5">
        {filters.map(({ key, label, count }) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 font-label text-label-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-brand-royal-blue ${
              filter === key
                ? "border-brand-navy bg-brand-navy text-white"
                : "border-outline-variant/60 bg-surface-white text-text-secondary hover:bg-surface-light-grey"
            }`}
          >
            {label}
            <span className={`rounded-full px-1.5 font-mono text-label-xs tabular-nums ${filter === key ? "bg-white/15 text-white" : "bg-surface-light-grey text-text-primary"}`}>
              {count}
            </span>
          </button>
        ))}
      </div>

      <form action="/outgoing" method="get" role="search" className="flex gap-2">
        <input type="hidden" name="tab" value={isDispatch ? "dispatch" : "picking"} />
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Search Pick Lists by number or customer</span>
          <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-grey" />
          <input
            type="search"
            name="q"
            defaultValue={searchValue}
            placeholder="Search Pick List or customer"
            className="min-h-10 w-full rounded-lg border border-outline-variant/60 bg-surface-white pl-9 pr-3 font-body text-body-sm text-on-surface placeholder:text-text-grey focus-visible:outline-2 focus-visible:outline-brand-royal-blue"
          />
        </label>
        <button type="submit" className="min-h-10 rounded-lg bg-brand-navy px-3 font-label text-label-sm font-semibold text-white hover:bg-brand-navy/90 focus-visible:outline-2 focus-visible:outline-brand-royal-blue">
          Search
        </button>
      </form>

      <div className="space-y-2" aria-live="polite">
        {visibleRows.length === 0 ? (
          <div className="rounded-xl border border-outline-variant/50 bg-surface-white px-3 py-5 text-center shadow-elevation-1">
            <p className="font-body text-body-sm text-text-grey">
              {searchValue
                ? "No Pick Lists match this search and filter."
                : isDispatch
                  ? filter === "primary" ? "No requests are awaiting Supervisor dispatch approval." : filter === "secondary" ? "No Pick Lists are ready for dispatch." : "No Pick Lists are awaiting dispatch."
                  : filter === "primary" ? "No Pick Lists are waiting to be picked." : filter === "secondary" ? "No saved picking progress yet." : "No Pick Lists are approved for picking."}
            </p>
          </div>
        ) : (
          visibleRows.map((row) => {
            const saved = progress[row.id];
            const hasActivity = saved?.hasActivity === true;
            const pendingDispatchApproval = isDispatch && row.status === "pending_dispatch_approval";
            const expiredDispatchReservation = isDispatch && row.status === "for_dispatch" && row.dispatchReservationActive !== true;
            const statusLabel = isDispatch
              ? pendingDispatchApproval ? "Pending Approval" : expiredDispatchReservation ? "Reservation expired" : "Ready for Dispatch"
              : hasActivity ? "In Progress" : "For Picking";
            const statusClass = isDispatch
              ? pendingDispatchApproval
                ? "border-status-pending/30 bg-status-pending/10 text-status-pending"
                : expiredDispatchReservation
                  ? "border-status-error/30 bg-status-error/10 text-error"
                  : "border-status-available/30 bg-status-available/10 text-status-available"
              : hasActivity
                ? "border-brand-royal-blue/25 bg-brand-royal-blue/10 text-brand-navy"
                : "border-status-pending/30 bg-status-pending/10 text-status-pending";

            return (
              <article key={row.id} className="rounded-xl border border-outline-variant/50 bg-surface-white px-3 py-2.5 shadow-elevation-1 sm:px-3.5">
                <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1.4fr)_minmax(8rem,1fr)_minmax(8.5rem,auto)_auto] sm:items-center sm:gap-3">
                  <div className="min-w-0">
                    <Link href={`/pick-lists/${row.id}/details`} className="block truncate font-mono text-body-sm font-bold text-brand-navy underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-brand-royal-blue" title={row.pickListNumber}>
                      {row.pickListNumber}
                    </Link>
                    <p className="mt-0.5 truncate font-body text-label-sm text-text-primary" title={row.endCustomerPartyName ?? row.endCustomerPartyId}>
                      {row.endCustomerPartyName ?? row.endCustomerPartyId}
                      <span className="ml-1 text-text-grey">· {FLOW_LABELS[row.flowType] ?? row.flowType}</span>
                    </p>
                  </div>

                  <p className="font-body text-label-sm text-text-secondary sm:text-center">
                    {formatDateTime(row.createdAt)}
                  </p>

                  <div className="flex min-w-0 flex-wrap items-center gap-2 sm:justify-end">
                    {isDispatch ? (
                      <span className="font-mono text-label-sm font-semibold tabular-nums text-text-primary">
                        {saved?.pickedCartons ?? 0} cartons picked
                      </span>
                    ) : hasActivity ? (
                      <span className="font-mono text-label-sm font-semibold tabular-nums text-text-primary">
                        {saved?.pickedCartons ?? 0} / {saved?.requestedCartons ?? 0} cartons picked
                      </span>
                    ) : (
                      <span className="font-mono text-label-sm tabular-nums text-text-secondary">0 cartons picked</span>
                    )}
                    <span className={`inline-flex min-h-6 items-center rounded-full border px-2 py-0.5 font-label text-label-xs font-semibold ${statusClass}`}>
                      {statusLabel}
                    </span>
                  </div>

                  {canExecute && (!isDispatch || row.status === "for_dispatch" && !expiredDispatchReservation) ? (
                    <Link
                      href={isDispatch ? `/pick-lists/${row.id}/dispatch` : `/pick-lists/${row.id}/pick/pallets`}
                      className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg bg-brand-navy px-3 font-label text-label-sm font-semibold text-white hover:bg-brand-navy/90 focus-visible:outline-2 focus-visible:outline-brand-royal-blue sm:justify-self-end"
                    >
                      {isDispatch ? "Dispatch" : hasActivity ? "Resume Picking" : "Start Picking"}
                      <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                  ) : canExecute && expiredDispatchReservation ? (
                    <Link
                      href={`/pick-lists/${row.id}/dispatch`}
                      className="inline-flex min-h-9 items-center justify-center gap-1 rounded-lg border border-outline-variant px-3 font-label text-label-sm font-semibold text-brand-navy hover:bg-surface-light-grey focus-visible:outline-2 focus-visible:outline-brand-royal-blue sm:justify-self-end"
                    >
                      Review
                      <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                  ) : pendingDispatchApproval ? (
                    <span className="font-label text-label-sm font-semibold text-status-pending sm:text-right">Awaiting Supervisor</span>
                  ) : (
                    <span className="font-label text-label-sm text-text-grey sm:text-right">View only</span>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}

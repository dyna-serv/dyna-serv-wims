"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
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
  const router = useRouter();
  const isDispatch = mode === "dispatch";
  const [filter, setFilter] = useState<QueueFilter>("all");
  const [query, setQuery] = useState(searchValue);
  const [isSearching, startSearch] = useTransition();
  const sectionId = `queue-${mode}-title`;

  useEffect(() => {
    setQuery(searchValue);
  }, [searchValue]);

  useEffect(() => {
    const normalizedQuery = query.trim();
    if (normalizedQuery === searchValue.trim()) return;

    const timeoutId = window.setTimeout(() => {
      const params = new URLSearchParams({ tab: isDispatch ? "dispatch" : "picking" });
      if (normalizedQuery) params.set("q", normalizedQuery);
      startSearch(() => router.replace(`/outgoing?${params.toString()}`, { scroll: false }));
    }, 300);

    return () => window.clearTimeout(timeoutId);
  }, [isDispatch, query, router, searchValue]);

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
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 font-label text-label-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-royal-blue ${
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

      <div role="search" className="relative">
        <label className="relative block min-w-0">
          <span className="sr-only">Search Pick Lists by number or customer</span>
          <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-grey" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search Pick List or customer"
            aria-busy={isSearching}
            aria-controls={`${sectionId}-results`}
            className="min-h-11 w-full rounded-lg border border-outline-variant/60 bg-surface-white pl-9 pr-3 font-body text-body-sm text-on-surface placeholder:text-text-grey focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-royal-blue"
          />
        </label>
      </div>

      <div id={`${sectionId}-results`} className="space-y-2" aria-live="polite" aria-busy={isSearching}>
        {visibleRows.length === 0 ? (
          <div className="rounded-xl border border-outline-variant/50 bg-surface-white px-3 py-5 text-center shadow-elevation-1">
            <p className="font-body text-body-sm text-text-grey">
              {searchValue
                ? "No Pick Lists match this search and filter."
                : isDispatch
                  ? filter === "primary" ? "No Pick Lists are pending dispatch approval." : filter === "secondary" ? "No Pick Lists are ready for dispatch." : "No Pick Lists are awaiting dispatch."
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
                ? "border-amber-300 bg-amber-50 text-amber-800"
                : expiredDispatchReservation
                  ? "border-status-error/30 bg-status-error/10 text-error"
                  : "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-amber-200 bg-amber-50 text-amber-800";

            return (
              <article key={row.id} className="rounded-xl border border-outline-variant/50 bg-surface-white px-3 py-3 shadow-elevation-1 sm:min-h-[72px] sm:px-3.5 sm:py-3">
                <div className="grid min-w-0 items-center gap-2 lg:grid-cols-[minmax(0,1fr)_minmax(9rem,auto)_auto_auto] lg:gap-4">
                  <div className="min-w-0">
                    <Link href={`/pick-lists/${row.id}/details`} className="block truncate font-mono text-sm font-semibold text-brand-navy underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-royal-blue" title={row.pickListNumber}>
                      {row.pickListNumber}
                    </Link>
                    <p className="mt-0.5 flex min-w-0 flex-wrap items-baseline gap-x-1.5 font-body text-xs leading-4 text-text-secondary">
                      <span className="max-w-full truncate text-text-primary" title={row.endCustomerPartyName ?? row.endCustomerPartyId}>{row.endCustomerPartyName ?? row.endCustomerPartyId}</span>
                      <span aria-hidden="true">·</span>
                      <span>{FLOW_LABELS[row.flowType] ?? row.flowType}</span>
                    </p>
                  </div>

                  <p className="min-w-0 text-center font-body text-xs leading-4 text-text-secondary lg:px-2">
                    <span className="sr-only">Created </span>{formatDateTime(row.createdAt)}
                  </p>

                  <div className="flex min-h-8 items-center justify-center">
                    <span className={`inline-flex min-h-7 items-center rounded-lg border px-2 font-label text-label-xs font-semibold ${statusClass}`}>
                      {statusLabel}
                    </span>
                  </div>

                  {canExecute && (!isDispatch || row.status === "for_dispatch" && !expiredDispatchReservation) ? (
                    <Link
                      href={isDispatch ? `/pick-lists/${row.id}/dispatch` : `/pick-lists/${row.id}/pick/pallets`}
                      className="inline-flex min-h-11 w-full items-center justify-center gap-1 rounded-lg bg-brand-navy px-3 font-label text-label-xs font-semibold text-white hover:bg-brand-navy/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-royal-blue lg:w-auto"
                    >
                      {isDispatch ? "Dispatch" : hasActivity ? "Resume Picking" : "Start Picking"}
                      <ArrowRight size={14} aria-hidden="true" className="shrink-0" />
                    </Link>
                  ) : canExecute && expiredDispatchReservation ? (
                    <Link
                      href={`/pick-lists/${row.id}/dispatch`}
                      className="inline-flex min-h-11 w-full items-center justify-center gap-1 rounded-lg border border-outline-variant px-3 font-label text-label-xs font-semibold text-brand-navy hover:bg-surface-light-grey focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-royal-blue lg:w-auto"
                    >
                      Review
                      <ArrowRight size={14} aria-hidden="true" className="shrink-0" />
                    </Link>
                  ) : pendingDispatchApproval ? (
                    <span aria-hidden="true" className="hidden lg:block" />
                  ) : (
                    <span className="text-center font-label text-label-xs text-text-grey">View only</span>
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

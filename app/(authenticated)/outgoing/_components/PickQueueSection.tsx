"use client";

import Link from "next/link";
import { ArrowRight, CheckCircle2, PackageCheck } from "@/components/ui/icons";
import type { PickListRow } from "@/lib/db/queries/withdrawals";
import { useFormatSettings } from "@/components/global/FormatSettingsProvider";

type QueueMode = "pick" | "dispatch";

const FLOW_LABELS: Record<string, string> = {
  vmi: "VMI",
  trading: "Trading",
  supplies: "Supplies",
};

export function PickQueueSection({
  mode,
  rows,
  canExecute,
}: {
  mode: QueueMode;
  rows: PickListRow[];
  canExecute: boolean;
}) {
  const { formatDateTime } = useFormatSettings();
  const isDispatch = mode === "dispatch";
  const title = isDispatch ? "To Dispatch" : "To Pick";
  const description = isDispatch
    ? "Pending picks wait for Supervisor approval. Approved picks are ready for QR verification and dispatch."
    : "Supervisor approved these Pick Lists. Scan their source pallets and confirm the actual picked cartons.";
  const emptyMessage = isDispatch
    ? "Completed picks waiting for approval or ready for dispatch will appear here."
    : "Pick Lists approved for picking will appear here.";
  const sectionId = `queue-${mode}-title`;
  const Icon = isDispatch ? CheckCircle2 : PackageCheck;
  const awaitingDispatchApproval = isDispatch
    ? rows.filter((row) => row.status === "pending_dispatch_approval").length
    : 0;
  const readyToDispatch = isDispatch ? rows.length - awaitingDispatchApproval : 0;

  return (
    <section aria-labelledby={sectionId}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg ${
              isDispatch
                ? "bg-status-available/15 text-status-available"
                : "bg-[#E4ECFF] text-brand-navy"
            }`}
          >
            <Icon size={22} aria-hidden="true" />
          </span>
          <div>
            <h2 id={sectionId} className="font-heading text-headline-md font-bold text-on-surface">
              {title}
            </h2>
            <p className="mt-1 max-w-2xl font-body text-body-sm text-text-grey">{description}</p>
          </div>
        </div>
        <span
          className={`rounded-full px-3 py-1 font-label text-label font-bold ${
            isDispatch
              ? "bg-status-available/15 text-status-available"
              : "bg-[#DCE6FF] text-brand-navy"
          }`}
        >
          {isDispatch
            ? `${awaitingDispatchApproval} awaiting approval · ${readyToDispatch} ready`
            : `${rows.length} waiting`}
        </span>
      </div>

      <div className="mt-4 space-y-3">
        {rows.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-surface-white px-6 py-12 text-center">
            <Icon className="mx-auto text-slate-400" size={32} aria-hidden="true" />
            <p className="mt-3 font-heading text-sm font-bold text-text-primary">{emptyMessage}</p>
          </div>
        ) : (
          rows.map((row) => (
            <article
              key={row.id}
              className="rounded-2xl border border-slate-200/80 bg-surface-white p-3 transition-all duration-150 hover:border-slate-300 hover:shadow-xs sm:p-4"
            >
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 md:grid-cols-[auto_minmax(0,1fr)_auto_auto] md:gap-4">
                <div
                  className={`hidden h-11 w-11 shrink-0 items-center justify-center rounded-xl border md:flex ${
                    isDispatch
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200/60"
                      : "bg-blue-50 text-brand-navy border-blue-200/60"
                  }`}
                >
                  <Icon size={20} aria-hidden="true" />
                </div>

                <div className="col-span-2 min-w-0 md:col-span-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/pick-lists/${row.id}/details`} className="font-mono text-sm font-bold text-brand-navy underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-brand-navy">
                      {row.pickListNumber}
                    </Link>
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                        isDispatch
                          ? row.status === "pending_dispatch_approval"
                            ? "bg-amber-50 text-amber-800 border border-amber-200"
                            : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : "bg-amber-50 text-amber-700 border border-amber-200"
                      }`}
                    >
                      {isDispatch
                        ? row.status === "pending_dispatch_approval"
                          ? "PENDING DISPATCH APPROVAL"
                          : "FOR DISPATCH"
                        : "FOR PICKING"}
                    </span>
                  </div>
                  <p className="mt-1 truncate font-body text-xs font-semibold text-text-primary" title={row.flowType === "vmi" ? "End Customer" : "Customer / Recipient"}>
                    {row.endCustomerPartyName ?? row.endCustomerPartyId}
                  </p>
                  <p className="mt-0.5 font-body text-xs text-text-grey">
                    <span className="font-mono">{FLOW_LABELS[row.flowType] ?? row.flowType}</span> · Created {formatDateTime(row.createdAt)}
                  </p>
                </div>

                <div className="min-w-0 md:text-right">
                  <p className="font-label text-[10px] font-bold uppercase tracking-wider text-text-grey">Next step</p>
                  <p className="mt-0.5 font-body text-xs font-semibold text-text-primary">
                    {isDispatch
                      ? row.status === "pending_dispatch_approval"
                        ? "Waiting for Supervisor"
                        : "Confirm dispatch"
                      : "Pick & verify"}
                  </p>
                </div>

                {canExecute && (!isDispatch || row.status === "for_dispatch") ? (
                  <div className="col-start-2 row-start-2 flex flex-wrap items-center justify-end gap-2 md:col-start-auto md:row-start-auto">
                    <Link
                      href={isDispatch ? `/pick-lists/${row.id}/dispatch` : `/pick-lists/${row.id}/pick/pallets`}
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-brand-navy px-4 font-label text-xs font-bold text-white transition-all hover:bg-brand-navy/90 active:scale-98"
                    >
                      <span>{isDispatch ? "Dispatch" : "Start picking"}</span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                  </div>
                ) : (
                  <span className="font-label text-xs text-text-grey">
                    {isDispatch && row.status === "pending_dispatch_approval"
                      ? "Dispatch opens after approval"
                      : "View only"}
                  </span>
                )}
              </div>
            </article>
          ))
        )}
      </div>
    </section>
  );
}

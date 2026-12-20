import Link from "next/link";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { listRequesterFifoOverrides } from "@/lib/db/queries/approvals";
import { db } from "@/lib/db/client";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import { rlsPool } from "@/lib/db/rls-pool";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { getFormatPreferences } from "@/lib/user-settings/shell-settings";
import { formatDateTime } from "@/lib/user-settings/format";
import { ArrowRight, RefreshCw } from "@/components/ui/icons";

const PAGE_SIZE = 20;

interface MyApprovalRequestsViewProps {
  pageParam?: string;
}

interface RequestSnapshot {
  item_code?: string;
  lot_number?: string;
  location_code?: string;
  requested_qty?: string | number;
  reason_note?: string;
}

function snapshotOf(value: unknown): RequestSnapshot {
  return value && typeof value === "object" ? value as RequestSnapshot : {};
}

function statusFor(request: {
  status: string;
  expiryAt: Date;
  consumedAt: Date | null;
  deletedAt: Date | null;
}, now: Date): { label: string; classes: string; explanation: string } {
  if (request.deletedAt) return { label: "Archived", classes: "border-outline-variant bg-surface-light-grey text-text-grey", explanation: "This expired request was archived. Its approval history remains available." };
  if (request.status === "pending" && request.expiryAt.getTime() <= now.getTime()) return { label: "Expired", classes: "border-status-held/30 bg-status-held/10 text-status-held", explanation: "This request expired before a supervisor recorded a decision. Submit a new request if the override is still needed." };
  if (request.status === "approved" && request.consumedAt) return { label: "Approved and used", classes: "border-status-available/30 bg-status-available/10 text-status-available", explanation: "The approved override was used by its owning pick workflow." };
  if (request.status === "pending") return { label: "Awaiting supervisor review", classes: "border-status-pending/30 bg-status-pending/10 text-status-pending", explanation: "An authorized supervisor must review this request. You cannot approve your own request." };
  if (request.status === "approved") return { label: "Approved", classes: "border-status-available/30 bg-status-available/10 text-status-available", explanation: "A supervisor approved this request. The pick workflow still rechecks the current stock before it can use the approval." };
  if (request.status === "rejected") return { label: "Rejected", classes: "border-status-held/30 bg-status-held/10 text-status-held", explanation: "A supervisor rejected this request. Review the decision note before submitting a new request." };
  if (request.status === "cancelled") return { label: "Cancelled", classes: "border-outline-variant bg-surface-light-grey text-text-grey", explanation: "This request was cancelled." };
  if (request.status === "superseded") return { label: "Superseded", classes: "border-outline-variant bg-surface-light-grey text-text-grey", explanation: "A newer request replaced this request." };
  return { label: request.status, classes: "border-outline-variant bg-surface-light-grey text-text-grey", explanation: "See the request details for the latest recorded state." };
}

export default async function MyApprovalRequestsView({ pageParam }: MyApprovalRequestsViewProps) {
  const page = Math.max(1, Number(pageParam ?? "1") || 1);
  const offset = (page - 1) * PAGE_SIZE;
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "fifo_override.request");

  if (permission.kind !== "authorized") {
    return <section data-surface="floor" className="mx-auto w-full max-w-3xl px-4 py-5 sm:px-6">
      <h2 className="font-heading text-title-xl font-bold text-on-surface">My Requests</h2>
      <p role="alert" className="mt-4 rounded-xl border border-status-held/30 bg-status-held/10 p-4 font-body text-body-md text-status-held">Your request history is unavailable for this account.</p>
    </section>;
  }

  const result = await withRlsTransaction({ getAuthenticatedSession, pool: rlsPool }, async (tx) => {
    if (!tx.db) throw new Error("Request history is unavailable.");
    return listRequesterFifoOverrides(tx.db as typeof db, permission.context.userId, { limit: PAGE_SIZE, offset });
  });
  const formatPreferences = await getFormatPreferences();
  const now = new Date();

  if (result.kind === "unauthenticated") {
    return <section data-surface="floor" className="mx-auto w-full max-w-3xl px-4 py-5 sm:px-6">
      <h2 className="font-heading text-title-xl font-bold text-on-surface">My Requests</h2>
      <p role="alert" className="mt-4 rounded-xl border border-status-held/30 bg-status-held/10 p-4 font-body text-body-md text-status-held">Your session could not be confirmed. Sign in again to view your requests.</p>
    </section>;
  }

  const { rows, total } = result.value;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const firstRecord = total === 0 ? 0 : offset + 1;
  const lastRecord = Math.min(offset + rows.length, total);

  return (
    <section aria-labelledby="my-requests-heading" data-surface="floor" className="mx-auto w-full max-w-3xl px-4 py-5 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-outline-variant/40 pb-4">
        <div>
          <h2 id="my-requests-heading" className="font-heading text-title-xl font-bold text-on-surface">My Requests</h2>
          <p className="mt-1 max-w-2xl font-body text-body-sm text-text-grey">Track the FIFO override requests submitted by your account. Only your requests are shown here.</p>
        </div>
        <Link href="/approvals?view=mine" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-outline-variant/50 bg-surface-white px-3 font-label text-label-sm font-semibold text-on-surface hover:bg-surface-light-grey focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy">
          <RefreshCw size={15} aria-hidden="true" /> Refresh
        </Link>
      </header>

      <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-outline-variant/40 bg-surface-white px-4 py-3 font-body text-body-sm text-text-grey">
        <span>Showing <strong className="text-on-surface">{firstRecord}–{lastRecord}</strong> of <strong className="text-on-surface">{total}</strong> requests</span>
        <span className="text-label-xs">Read only</span>
      </div>

      {rows.length === 0 ? (
        <section role="status" className="mt-3 rounded-xl border border-outline-variant/50 bg-surface-white p-5">
          <h2 className="font-heading text-body-lg font-semibold text-on-surface">No requests yet</h2>
          <p className="mt-1 font-body text-body-sm text-text-grey">When you request a FIFO override, its status and any supervisor decision will appear here.</p>
          <Link href="/inventory" className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-lg bg-brand-navy px-4 font-label text-label-sm font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy">Go to inventory <ArrowRight size={15} aria-hidden="true" /></Link>
        </section>
      ) : (
        <ol className="mt-3 space-y-3">
          {rows.map((request) => {
            const snapshot = snapshotOf(request.targetSnapshot);
            const status = statusFor(request, now);
            return <li key={request.id}>
              <article className="rounded-xl border border-outline-variant/50 bg-surface-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-mono text-body-md font-bold text-brand-navy">{request.requestNumber}</h2>
                    <p className="mt-1 break-words font-body text-body-sm text-on-surface">{snapshot.item_code ?? "Item details unavailable"}{snapshot.lot_number ? ` · Lot ${snapshot.lot_number}` : ""}</p>
                    {snapshot.location_code && <p className="mt-0.5 font-body text-body-xs text-text-grey">{snapshot.location_code}{snapshot.requested_qty !== undefined ? ` · ${snapshot.requested_qty} requested` : ""}</p>}
                  </div>
                  <span className={`inline-flex min-h-8 shrink-0 items-center rounded-full border px-3 py-1 font-label text-label-xs font-bold ${status.classes}`}>{status.label}</span>
                </div>
                <dl className="mt-3 grid gap-x-4 gap-y-2 border-t border-outline-variant/40 pt-3 sm:grid-cols-2">
                  <div><dt className="font-label text-label-xs font-semibold text-text-grey">Reason</dt><dd className="mt-0.5 break-words font-body text-body-sm text-on-surface">{request.reason.replaceAll("_", " ")}</dd></div>
                  <div><dt className="font-label text-label-xs font-semibold text-text-grey">Submitted</dt><dd className="mt-0.5 font-body text-body-sm text-on-surface"><time dateTime={request.createdAt.toISOString()}>{formatDateTime(request.createdAt, formatPreferences)}</time></dd></div>
                  <div><dt className="font-label text-label-xs font-semibold text-text-grey">Expires</dt><dd className="mt-0.5 font-body text-body-sm text-on-surface"><time dateTime={request.expiryAt.toISOString()}>{formatDateTime(request.expiryAt, formatPreferences)}</time></dd></div>
                  {request.reviewerDisplayName && request.decidedAt && <div><dt className="font-label text-label-xs font-semibold text-text-grey">Reviewed by</dt><dd className="mt-0.5 font-body text-body-sm text-on-surface">{request.reviewerDisplayName} · {formatDateTime(request.decidedAt, formatPreferences)}</dd></div>}
                </dl>
                <p className="mt-3 rounded-lg bg-surface-light-grey/60 px-3 py-2 font-body text-body-sm text-on-surface">{status.explanation}</p>
                {request.decisionReason && <p className="mt-2 break-words font-body text-body-sm text-text-grey">Supervisor note: {request.decisionReason}</p>}
                <div className="mt-3 border-t border-outline-variant/40 pt-3">
                  <Link href={`/approvals/${request.id}`} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-outline-variant/50 px-4 font-label text-label-sm font-semibold text-brand-navy hover:bg-surface-light-grey focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-navy sm:w-auto">View request details <ArrowRight size={15} aria-hidden="true" /></Link>
                </div>
              </article>
            </li>;
          })}
        </ol>
      )}

      {totalPages > 1 && <nav aria-label="My approval request pages" className="mt-4 flex items-center justify-between rounded-xl border border-outline-variant/40 bg-surface-white p-3 font-body text-body-sm text-text-grey"><span>Page {page} of {totalPages}</span><div className="flex gap-2">{page > 1 && <Link href={`/approvals?view=mine&page=${page - 1}`} className="inline-flex min-h-11 items-center rounded-lg border border-outline-variant/50 px-3 font-label text-label-sm font-semibold text-on-surface">Previous</Link>}{page < totalPages && <Link href={`/approvals?view=mine&page=${page + 1}`} className="inline-flex min-h-11 items-center rounded-lg border border-outline-variant/50 px-3 font-label text-label-sm font-semibold text-on-surface">Next</Link>}</div></nav>}
    </section>
  );
}

import { SearchableSelect } from "@/components/ui/SearchableSelect";
// Approval Queue — request detail, target snapshot, and approve/reject controls.
//
// Traceability:
//   specs/09-approval-queue/design.md §3 (FifoOverrideSnapshot), §5 (state
//     machine / expiry / self-approval / concurrent reviewers), §6 (authorization),
//     §7 (queue UI — office surface, one primary action, rejection secondary)
//   specs/09-approval-queue/requirements.md R4 (decision recording), R4.5
//     (self-approval prohibition), R5 (consumption), R8 (offline: Tier 2 only)
//   specs/00-steering/ui-ux-design-plan.md §6 (office Level 1 elevation:
//     bg-surface-white), §9 (buttons: h-11 office target, brand-red
//     primary, diagonal-cut motif), §10 (motion: motion-safe: prefix always)
//
// Surface: Office. Capability gate: fifo_override.approve.
// Self-approval: blocked both here (UX) and in approveRequest/rejectRequest
//   server actions (authoritative — design.md §5).
// Offline: Tier 2 — all approval actions are online-only, never queued.

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { User, Clock, AlertTriangle } from "@/components/ui/icons";
import { eq, and } from "drizzle-orm";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import { getApprovalRequest } from "@/lib/db/queries/approvals";
import { approveRequest, rejectRequest, archiveExpiredApprovalRequest } from "@/lib/actions/approvals";
import { listStockView, buildStockAllocationPreview } from "@/lib/db/queries/inventory";
import { lotLocationBalances } from "@/lib/db/schema/lot_location_balances";
import { PageBreadcrumb } from "@/components/global/PageBreadcrumb";
import { getFormatPreferences } from "@/lib/user-settings/shell-settings";
import { formatDateTime } from "@/lib/user-settings/format";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import { rlsPool } from "@/lib/db/rls-pool";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";

// ─── Types ────────────────────────────────────────────────────────────────────

type ApprovalStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "expired"
  | "cancelled"
  | "consumed";

// FifoOverrideSnapshot — v1 shape per design.md §3.
// Field names align with canonical 01-core-data-model column names.
interface FifoOverrideSnapshot {
  item_id: string;
  item_code: string;
  customer_item_code?: string | null;
  lot_id: string;
  lot_number: string;
  location_id: string;
  location_code: string;
  requested_qty: string;
  available_qty_at_request: string;
  flow_type: "vmi" | "trading" | "supplies";
  actor_user_id: string;
  reason: string;
  reason_note?: string;       // optional free-text note, if set at submission time
  allocation_version: number;
  requested_at: string;
}

// ─── Status badge helpers ─────────────────────────────────────────────────────

const STATUS_LABELS: Record<ApprovalStatus, string> = {
  pending: "PENDING",
  approved: "APPROVED",
  rejected: "REJECTED",
  expired: "EXPIRED",
  cancelled: "CANCELLED",
  consumed: "CONSUMED",
};

const STATUS_CLASSES: Record<ApprovalStatus, string> = {
  pending: "bg-status-pending/10 text-status-pending",
  approved: "bg-status-available/10 text-status-available",
  rejected: "bg-status-held/10 text-status-held",
  expired: "bg-status-held/10 text-status-held",
  cancelled: "bg-status-held/10 text-status-held",
  consumed: "bg-status-neutral/10 text-status-neutral",
};

// ─── Reason categories ───────────────────────────────────────────────────────
// Fixed categories per tasks.md §1: customer_preference | lot_condition |
// partial_lot | other. Used for the rejection reason select and reason display.

const REASON_CATEGORIES = [
  { value: "customer_preference", label: "Customer Preference" },
  { value: "lot_condition", label: "Lot Condition" },
  { value: "partial_lot", label: "Partial Lot" },
  { value: "other", label: "Other" },
] as const;

const REASON_CATEGORY_LABELS: Record<string, string> = Object.fromEntries(
  REASON_CATEGORIES.map((c) => [c.value, c.label])
);

// ─── Time helpers (server-side) ───────────────────────────────────────────────

function relativeTime(date: Date, now: Date = new Date()): string {
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60_000);
  if (diffMins < 1) return "just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d ago`;
}

function expiryCountdown(expiryAt: Date, now: Date = new Date()): string {
  const diffMs = expiryAt.getTime() - now.getTime();
  if (diffMs <= 0) return "Expired";
  const diffMins = Math.floor(diffMs / 60_000);
  if (diffMins < 60) return `Expires in ${diffMins}m`;
  const diffHours = Math.floor(diffMins / 60);
  return `Expires in ${diffHours}h`;
}

// ─── Decision-error helper ─────────────────────────────────────────────────
// Maps ApprovalActionResult error strings (approveRequest/rejectRequest,
// self-approval.ts, state-machine.ts) to reviewer-facing copy. Falls back to
// the raw server message so nothing returned by the action is ever silently
// dropped.

function getDecisionErrorMessage(reason: string): string {
  switch (reason) {
    case "Forbidden":
      return "You do not have permission to decide on this request.";
    case "Not found":
      return "This request could not be found.";
    case "Request has expired":
      return "This request has expired and can no longer be decided.";
    case "self-approval":
      return "You cannot approve your own request. Another supervisor must review it.";
    case "missing-actor":
      return "Could not identify the reviewing user. Please sign in again.";
    default:
      return reason;
  }
}

// ─── Page ─────────────────────────────────────────────────────────────────────

interface PageProps {
  params: Promise<{ approvalId: string }>;
  searchParams: Promise<{ error?: string }>;
}

export default async function ApprovalDetailPage({ params, searchParams }: PageProps) {
  const { approvalId } = await params;
  const { error: decisionError } = await searchParams;
  const resolver = await createPageResolver();

  // Approval detail supports FIFO reviewers and physical-fit supervisors.
  // notFound rather than forbidden: existence of a specific approval ID should
  // not be disclosed to non-reviewers (design.md §7, requirements.md R7.5).
  const [fifoPermission, fitPermission, recoveryPermission, pickListPermission] = await Promise.all([
    requirePermission(resolver, "fifo_override.approve"),
    requirePermission(resolver, "receiving_physical_fit.approve"),
    requirePermission(resolver, "pick_recovery.approve"),
    requirePermission(resolver, "pick_list.approve"),
  ]);
  const requesterPermission = await requirePermission(resolver, "fifo_override.request");
  const pickListRequesterPermission = await requirePermission(resolver, "pick_list.execute");

  const hasReviewerAccess = fifoPermission.kind === "authorized" || fitPermission.kind === "authorized" || recoveryPermission.kind === "authorized" || pickListPermission.kind === "authorized";
  const canLoadRequesterRecord = (requesterPermission.kind === "authorized" || pickListRequesterPermission.kind === "authorized") && !hasReviewerAccess;
  if (!hasReviewerAccess && !canLoadRequesterRecord) notFound();

  // Load request with decisions.
  const requestResult = canLoadRequesterRecord
    ? await withRlsTransaction({ getAuthenticatedSession, pool: rlsPool }, async (tx) => {
        if (!tx.db) return null;
        return getApprovalRequest(tx.db as typeof db, approvalId);
      })
    : null;
  const request = canLoadRequesterRecord
    ? requestResult?.kind === "ok" ? requestResult.value : null
    : await getApprovalRequest(db, approvalId);
  if (!request) {
    notFound();
  }

  const isPhysicalFit = request.approvalType === "receiving_physical_fit";
  const isOutboundDiscrepancy = request.approvalType === "outbound_source_discrepancy";
  const isPickListReview = request.approvalType === "pick_list_initial_review" || request.approvalType === "pick_list_dispatch_review";
  const canReview = isPickListReview ? pickListPermission.kind === "authorized" : isPhysicalFit
    ? fitPermission.kind === "authorized"
    : isOutboundDiscrepancy ? recoveryPermission.kind === "authorized" : fifoPermission.kind === "authorized";
  const isRequesterView = !isPhysicalFit
    && ((isPickListReview && pickListRequesterPermission.kind === "authorized" && pickListRequesterPermission.context.userId === request.requesterUserId)
      || (!isPickListReview && requesterPermission.kind === "authorized" && requesterPermission.context.userId === request.requesterUserId));
  if (!canReview && !isRequesterView) notFound();
  const reviewerUserId = isPickListReview && pickListPermission.kind === "authorized"
    ? pickListPermission.context.userId
    : isPhysicalFit && fitPermission.kind === "authorized"
    ? fitPermission.context.userId
    : isOutboundDiscrepancy && recoveryPermission.kind === "authorized"
      ? recoveryPermission.context.userId
    : fifoPermission.kind === "authorized"
      ? fifoPermission.context.userId
      : requesterPermission.kind === "authorized" ? requesterPermission.context.userId : "";

  if (isPhysicalFit) {
    const fitSnapshot = request.targetSnapshot as { palletId?: string; allocations?: Array<{ location?: string; cartons?: number; cbm?: number }>; measurements?: Record<string, number | null> };
    async function decidePhysicalFit(formData: FormData) {
      "use server";
      const approve = formData.get("decision") === "approve";
      const reason = String(formData.get("reason") ?? "");
      try {
        await withRlsTransaction({ getAuthenticatedSession, pool: rlsPool }, async (tx) =>
          tx.execute({ sql: "SELECT public.decide_receiving_fit_approval($1::uuid,$2::boolean,$3::text)", params: [approvalId, approve, reason] }));
        redirect(`/approvals/${approvalId}`);
      } catch (error) {
        if (error && typeof error === "object" && "digest" in error) throw error;
        redirect(`/approvals/${approvalId}?error=${encodeURIComponent("Decision could not be recorded. Refresh and review the current request.")}`);
      }
    }
    const pendingFit = request.status === "pending" && request.expiryAt.getTime() > Date.now() && !request.deletedAt;
    const selfFit = reviewerUserId === request.requesterUserId;
    return <main className="mx-auto w-full max-w-3xl px-4 py-5 text-slate-950 sm:px-6">
      <PageBreadcrumb backHref="/approvals" backLabel="Approvals" currentLabel={request.requestNumber} monoCurrent className="mb-4" />
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <p className="text-xs font-bold uppercase tracking-wide text-slate-600">Receiving · Physical fit</p>
        <h1 className="mt-1 text-2xl font-bold">Verify pallet placement</h1>
        <p className="mt-2 text-sm text-slate-700">Physically check this pallet and its assigned Storage positions. Approval records the check; Receiving revalidates capacity before posting.</p>
        <dl className="mt-5 grid gap-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2">
          <div><dt className="font-semibold text-slate-600">Pallet ID</dt><dd className="break-all font-mono text-base font-bold">{fitSnapshot.palletId ?? "Unavailable"}</dd></div>
          <div><dt className="font-semibold text-slate-600">Status</dt><dd className="font-bold">{request.status === "pending" ? "Awaiting supervisor verification" : request.status.toUpperCase()}</dd></div>
          <div className="sm:col-span-2"><dt className="font-semibold text-slate-600">Assigned locations and cartons</dt><dd>{(fitSnapshot.allocations ?? []).map((line,index)=><p key={index}>{line.location ?? "Storage"} · {line.cartons ?? 0} cartons · {Number(line.cbm ?? 0).toFixed(3)} CBM</p>)}</dd></div>
        </dl>
        {decisionError && <p role="alert" className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-900">{decisionError}</p>}
        {pendingFit && selfFit && <p role="status" className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">You requested this check. Another authorized supervisor must decide.</p>}
        {pendingFit && !selfFit && <form action={decidePhysicalFit} className="mt-5 space-y-3">
          <label className="block text-sm font-semibold">Physical check notes <span className="font-normal text-slate-600">(required, at least 10 characters)</span><textarea name="reason" required minLength={10} rows={3} className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm" placeholder="Describe the physical fit check" /></label>
          <div className="flex flex-col gap-2 sm:flex-row"><button name="decision" value="approve" className="min-h-11 flex-1 rounded-lg bg-brand-navy px-4 text-sm font-bold text-white">Approve physical fit</button><button name="decision" value="reject" className="min-h-11 flex-1 rounded-lg border border-rose-300 px-4 text-sm font-bold text-rose-800">Reject and return to Receiving</button></div>
        </form>}
        {!pendingFit && request.status === "rejected" && <p className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-900">Rejected: {request.decisions?.[0]?.reason ?? "Review the decision record, then change the pallet location before requesting another check."}</p>}
      </section>
    </main>;
  }

  // Cast targetSnapshot — FifoOverrideSnapshot per design.md §3.
  const snapshot = isOutboundDiscrepancy || isPickListReview ? null : request.targetSnapshot as FifoOverrideSnapshot | null;
  const pickListSnapshot = isPickListReview ? request.targetSnapshot as {
    pickListId?: string; lines?: Array<{ id?: string; itemCode?: string; customerItemCode?: string | null; itemDescription?: string | null; lotNumber?: string; locationLabel?: string; qty?: number; cartons?: number }>;
    allocations?: Array<{ pickListItemId?: string; sourcePalletId?: string; sourceLocationId?: string; cartonsReserved?: number; quantityReserved?: number; cartonsPicked?: number; quantityPicked?: number; status?: string }>;
    discrepancies?: Array<{ status?: string }>;
  } : null;
  const discrepancySnapshot = isOutboundDiscrepancy ? request.targetSnapshot as {
    discrepancy_id?: string; discrepancy_version?: number; manifest_line_id?: string; manifest_source_id?: string;
    allocation_id?: string; source_pallet_id?: string; source_pallet_label?: string; pallet_content_id?: string; source_location_id?: string;
    expected_cartons?: number; expected_quantity?: number; recounted_cartons?: number; recounted_quantity?: number;
    condition?: string;
  } : null;
  const status = request.status as ApprovalStatus;

  const formatPreferences = await getFormatPreferences();
  const now = new Date();
  const isExpired = request.expiryAt.getTime() <= now.getTime();
  const isDeleted = Boolean(request.deletedAt);
  const canArchive = canReview && !isDeleted && (request.status === "expired" || (request.status === "pending" && isExpired));

  // Self-approval and expiry guards are UX only. Server actions re-check both
  // conditions authoritatively before recording a decision.
  const isSelfApproval = reviewerUserId === request.requesterUserId;

  // Show decision controls only for pending, non-expired requests where viewer
  // is not the requester.
  const showDecisionControls = request.status === "pending" && !isSelfApproval && !isExpired;

  // Stale indicator — shown when the target's current lot_location_balances
  // version has moved on from the version captured in the snapshot at
  // submission time (design.md §5). If the request is pending but we can't
  // establish the current version (no snapshot, or the balance row no longer
  // exists), we fail toward "stale" so a reviewer is never shown a false
  // all-clear.
  let isStale = canReview && !isPickListReview && !isOutboundDiscrepancy && request.status === "pending";
  if (canReview && snapshot && request.status === "pending") {
    const [balanceRow] = await db
      .select({ version: lotLocationBalances.version })
      .from(lotLocationBalances)
      .where(
        and(
          eq(lotLocationBalances.lotId, snapshot.lot_id),
          eq(lotLocationBalances.locationId, snapshot.location_id),
        ),
      )
      .limit(1);
    isStale = !balanceRow || balanceRow.version !== snapshot.allocation_version;
  }

  // System FIFO/FEFO recommendation — what the allocation engine (08) would
  // have picked for this item/qty, for side-by-side comparison against the
  // override snapshot. Read-only preview; does not reserve anything.
  type SystemRecommendationLine = {
    lotNumber: string;
    locationLabel: string;
    qtyAllocated: number;
  };
  let systemRecommendation: SystemRecommendationLine[] = [];
  let systemRecommendationStrategy: "FIFO" | "FEFO" | null = null;
  let systemRecommendationUnavailable = false;
  if (canReview && snapshot) {
    const stockRows = await listStockView(db);
    const requestedQtyNum = Number(snapshot.requested_qty);
    const preview = buildStockAllocationPreview(
      stockRows,
      snapshot.item_id,
      requestedQtyNum,
    );
    systemRecommendationStrategy = preview.strategy;
    if (preview.ok) {
      systemRecommendation = preview.lines.map((line) => {
        const match = stockRows.find(
          (row) => row.lotId === line.lotId && row.locationId === line.locationId,
        );
        return {
          lotNumber: match?.lotNumber ?? line.lotId,
          locationLabel: match?.locationLabel ?? line.locationId,
          qtyAllocated: line.qtyAllocated,
        };
      });
    } else {
      systemRecommendationUnavailable = true;
    }
  }

  // ─── Server Actions (inline, closed over approvalId) ──────────────────────

  async function handleApprove(formData: FormData) {
    "use server";
    const reason = (formData.get("reason") as string | null) ?? "";
    const actionResolver = await createPageResolver();
    const result = await approveRequest(actionResolver, approvalId, reason);
    if (result.ok) {
      redirect(`/approvals/${approvalId}`);
    } else {
      redirect(`/approvals/${approvalId}?error=${encodeURIComponent(result.error)}`);
    }
  }

  async function handleReject(formData: FormData) {
    "use server";
    const category = (formData.get("reason_category") as string | null) ?? "";
    const note = (formData.get("reason_note") as string | null) ?? "";
    // Combine category + optional note into the reason string written to the DB.
    const reason = note ? `${category}: ${note}` : category;
    const actionResolver = await createPageResolver();
    const result = await rejectRequest(actionResolver, approvalId, reason);
    if (result.ok) {
      redirect(`/approvals/${approvalId}`);
    } else {
      redirect(`/approvals/${approvalId}?error=${encodeURIComponent(result.error)}`);
    }
  }

  async function handleArchive() {
    "use server";
    const result = await archiveExpiredApprovalRequest(await createPageResolver(), approvalId);
    if (result.ok) redirect("/approvals?tab=deleted");
    redirect(`/approvals/${approvalId}?error=${encodeURIComponent(result.error)}`);
  }

  if (isPickListReview) {
    const unresolvedDiscrepancies = (pickListSnapshot?.discrepancies ?? []).filter((row) => row.status !== "resolved").length;
    const snapshotAvailable = Boolean(pickListSnapshot && Array.isArray(pickListSnapshot.lines) && Array.isArray(pickListSnapshot.allocations) &&
      (request.approvalType !== "pick_list_dispatch_review" || Array.isArray(pickListSnapshot.discrepancies)));
    const canDecidePickList = showDecisionControls && snapshotAvailable &&
      (request.approvalType !== "pick_list_dispatch_review" || unresolvedDiscrepancies === 0);

    return (
      <main className="mx-auto w-full max-w-3xl px-4 py-5 text-on-surface sm:px-6">
        <PageBreadcrumb backHref={isRequesterView ? "/approvals?view=mine" : "/approvals"} backLabel={isRequesterView ? "My Requests" : "Approval Queue"} currentLabel={request.requestNumber} monoCurrent />
        <header className="mt-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-heading text-headline-md font-bold">Pick List review</h1>
            <p className="mt-1 font-mono text-mono-md text-text-grey">{request.requestNumber}</p>
          </div>
          <span className={`rounded-full px-3 py-1 font-label text-label font-bold ${STATUS_CLASSES[status] ?? ""}`}>{STATUS_LABELS[status] ?? status.toUpperCase()}</span>
        </header>

        {decisionError && <div role="alert" className="mt-4 rounded-xl border border-status-held/30 bg-status-held/10 p-3 font-body text-body-sm text-status-held"><strong>Decision not recorded.</strong> {getDecisionErrorMessage(decisionError)} Refresh and review the current Pick List before trying again.</div>}

        <section className="mt-4 rounded-xl border border-outline-variant/40 bg-surface-white p-4 shadow-elevation-1" aria-labelledby="pick-review-summary">
          <h2 id="pick-review-summary" className="font-heading text-title-md font-bold">Review summary</h2>
          <dl className="mt-3 grid gap-x-5 gap-y-3 sm:grid-cols-2">
            <div><dt className="font-label text-label-sm text-text-grey">Checkpoint</dt><dd className="mt-0.5 font-body text-body-md">{request.approvalType === "pick_list_initial_review" ? "Before picking" : "Before dispatch"}</dd></div>
            <div><dt className="font-label text-label-sm text-text-grey">Requester</dt><dd className="mt-0.5 font-body text-body-md">{request.requesterDisplayName ?? "Unknown user"}</dd></div>
            <div><dt className="font-label text-label-sm text-text-grey">Expires</dt><dd className={`mt-0.5 font-body text-body-md ${isExpired ? "text-status-held" : ""}`}>{expiryCountdown(request.expiryAt, now)}</dd></div>
            <div><dt className="font-label text-label-sm text-text-grey">Reason</dt><dd className="mt-0.5 font-body text-body-md">{request.reason}</dd></div>
          </dl>
        </section>

        {pickListSnapshot ? (
          <section className="mt-3 rounded-xl border border-outline-variant/40 bg-surface-white p-4 shadow-elevation-1" aria-labelledby="pick-review-lines">
            <h2 id="pick-review-lines" className="font-heading text-title-md font-bold">Items and source pallets</h2>
            <ul className="mt-3 divide-y divide-outline-variant/30">
              {(pickListSnapshot.lines ?? []).map((line, index) => {
                const allocations = (pickListSnapshot.allocations ?? []).filter((row) =>
                  row.pickListItemId === line.id,
                );
                return <li key={`${line.itemCode}:${line.lotNumber}:${index}`} className="py-3 first:pt-0 last:pb-0">
                  <p className="font-label text-label font-bold">{line.customerItemCode || line.itemCode || "Item"}{line.itemDescription ? ` · ${line.itemDescription}` : ""}</p>
                  <p className="mt-1 font-body text-body-sm text-text-grey">Lot {line.lotNumber || "not recorded"} · {line.cartons ?? 0} cartons · {Number(line.qty ?? 0).toLocaleString()} units{line.locationLabel ? ` · ${line.locationLabel}` : ""}</p>
                  {allocations.length > 0 && <ul className="mt-2 space-y-1 border-l-2 border-outline-variant/50 pl-3">{allocations.map((allocation, allocationIndex) => <li key={`${allocation.sourcePalletId}:${allocationIndex}`} className="font-body text-body-sm"><span className="font-mono font-semibold">{allocation.sourcePalletId || "Source pallet unavailable"}</span>{allocation.sourceLocationId ? ` · ${allocation.sourceLocationId}` : ""} · {request.approvalType === "pick_list_initial_review" ? `${allocation.cartonsReserved ?? 0} cartons reserved (${Number(allocation.quantityReserved ?? 0).toLocaleString()} units)` : `${allocation.cartonsPicked ?? 0} of ${allocation.cartonsReserved ?? 0} cartons picked (${Number(allocation.quantityPicked ?? 0).toLocaleString()} units) · ${allocation.status ?? "unknown"}`}</li>)}</ul>}
                </li>;
              })}
            </ul>
            {request.approvalType === "pick_list_dispatch_review" && unresolvedDiscrepancies > 0 && <p role="alert" className="mt-3 rounded-lg bg-status-held/10 p-3 font-body text-body-sm text-status-held">Dispatch approval is blocked while {unresolvedDiscrepancies} discrepancy {unresolvedDiscrepancies === 1 ? "remains" : "remain"} unresolved.</p>}
          </section>
        ) : <p role="alert" className="mt-3 rounded-xl bg-status-held/10 p-3 font-body text-body-sm text-status-held">Pick List details are unavailable. Refresh the request; approval is disabled until its current snapshot can be reviewed.</p>}

        {canDecidePickList && <section className="mt-3 rounded-xl border border-outline-variant/40 bg-surface-white p-4 shadow-elevation-1" aria-label="Review decision">
          <form action={handleApprove}>
            <button type="submit" className="min-h-12 w-full rounded-xl bg-primary px-5 font-label text-label font-bold text-surface-white hover:bg-primary-hover focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-navy">Approve Pick List</button>
          </form>
          <details className="mt-3 border-t border-outline-variant/30 pt-3">
            <summary className="min-h-10 cursor-pointer font-label text-label font-semibold text-status-held focus-visible:outline-2 focus-visible:outline-brand-navy">Reject request</summary>
            <form action={handleReject} className="mt-3 space-y-3">
              <label htmlFor="pick-reject-reason" className="block font-label text-label-sm font-semibold">Reason for rejection</label>
              <SearchableSelect id="pick-reject-reason" name="reason_category" required defaultValue="" className="h-11 w-full rounded-lg border border-outline-variant/40 bg-surface-white px-3 font-body text-body-md">
                <option value="" disabled>Select a reason</option>
                {REASON_CATEGORIES.map((category) => <option key={category.value} value={category.value}>{category.label}</option>)}
              </SearchableSelect>
              <label htmlFor="pick-reject-note" className="block font-label text-label-sm font-semibold">Additional note <span className="font-normal text-text-grey">(optional)</span></label>
              <textarea id="pick-reject-note" name="reason_note" rows={2} className="w-full rounded-lg border border-outline-variant/40 bg-surface-white px-3 py-2 font-body text-body-md" />
              <button type="submit" className="min-h-11 w-full rounded-lg border border-status-held/40 px-4 font-label text-label font-bold text-status-held">Confirm rejection</button>
            </form>
          </details>
        </section>}

        {isSelfApproval && request.status === "pending" && <p role="status" className="mt-3 rounded-lg bg-surface-light-grey p-3 font-body text-body-sm text-text-grey">You cannot approve your own request. Another authorized supervisor must review it.</p>}
        {(isExpired || request.status !== "pending" || isDeleted) && <p role="status" className="mt-3 rounded-lg bg-surface-light-grey p-3 font-body text-body-sm text-text-grey">This request is {isDeleted ? "archived" : isExpired && request.status === "pending" ? "expired" : STATUS_LABELS[status]?.toLowerCase() ?? request.status} and no further decision is available.</p>}

        <details className="mt-3 rounded-xl border border-outline-variant/40 bg-surface-white p-4">
          <summary className="min-h-9 cursor-pointer font-label text-label font-semibold">Decision history ({request.decisions.length})</summary>
          {request.decisions.length === 0 ? <p className="mt-2 font-body text-body-sm text-text-grey">No decisions recorded yet.</p> : <ul className="mt-2 divide-y divide-outline-variant/30">{request.decisions.map((decision) => <li key={decision.id} className="py-2 font-body text-body-sm"><strong>{decision.outcome === "approved" ? "Approved" : "Rejected"}</strong> · {decision.reviewerDisplayName ?? "Reviewer"} · {formatDateTime(decision.decidedAt, formatPreferences)}{decision.reason && <span className="block text-text-grey">{decision.reason}</span>}</li>)}</ul>}
        </details>
      </main>
    );
  }

  return (
    <div className="mx-auto max-w-container">
      <PageBreadcrumb
        backHref={isRequesterView ? "/approvals?view=mine" : isDeleted ? "/approvals?tab=deleted" : "/approvals"}
        backLabel={isRequesterView ? "My Requests" : isDeleted ? "Archived Approvals" : "Approval Queue"}
        currentLabel={request.requestNumber}
        monoCurrent
      />

      {/* Page heading — Fira Sans SemiBold per §2 type scale */}
      <h1 className="font-heading font-extrabold text-headline-md text-on-surface">
        {request.requestNumber}
      </h1>

      {/* Decision error — surfaced from approveRequest/rejectRequest via the
          redirect's ?error= param. Never suppressed: whatever the server
          action returned is shown verbatim (mapped to friendlier copy for
          known codes via getDecisionErrorMessage). */}
      {decisionError && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-3 rounded-xl bg-status-held/10 px-4 py-3"
        >
          <AlertTriangle
            size={20}
            className="mt-0.5 shrink-0 text-status-held"
            aria-hidden="true"
          />
          <p className="font-body text-body-md text-status-held">
            <span className="font-label text-label uppercase">Error — </span>
            {getDecisionErrorMessage(decisionError)}
          </p>
        </div>
      )}

      {/* Stale indicator — amber warning when target may have changed.
          design.md §5: stale requests should not present an approvable state without warning. */}
      {isStale && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-3 rounded-xl bg-status-pending/10 px-4 py-3"
        >
          <AlertTriangle
            size={20}
            className="mt-0.5 shrink-0 text-status-pending"
            aria-hidden="true"
          />
          <p className="font-body text-body-md text-status-pending">
            <span className="font-label text-label uppercase">Warning — </span>
            target state may have changed since this request was submitted.
            Verify the current lot availability before approving.
          </p>
        </div>
      )}

      {/* Request header card — Level 1 office elevation */}
      <div className="mt-6 rounded-2xl border border-outline-variant/30 bg-surface-white shadow-elevation-1 p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-heading font-semibold text-data-display text-on-surface">
              Request Details
            </h2>
            <div className="mt-2 flex items-center gap-2">
              {/* Status badge — radius-full, §1.3 semantic colors */}
              <span
                className={`inline-flex items-center rounded-full px-2 py-0.5 font-label text-label uppercase tracking-wider ${STATUS_CLASSES[status] ?? ""}`}
              >
                {STATUS_LABELS[status] ?? status.toUpperCase()}
              </span>
              <span className="inline-flex items-center gap-1 font-body text-body-sm text-text-grey">
                <Clock size={16} aria-hidden="true" />
                {relativeTime(request.createdAt, now)}
              </span>
            </div>
          </div>
          <div className="text-right">
            <p className="font-label text-label text-text-grey">Expiry</p>
            <p
              className={`mt-0.5 font-body text-body-md ${
                request.expiryAt.getTime() <= now.getTime()
                  ? "text-status-held"
                  : "text-on-surface"
              }`}
            >
              {expiryCountdown(request.expiryAt, now)}
            </p>
          </div>
        </div>

        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="font-label text-label text-text-grey">Type</dt>
            <dd className="mt-1 font-body text-body-md text-on-surface">
              {request.approvalType === "fifo_override"
                ? "FIFO Override"
                : request.approvalType === "outbound_source_discrepancy"
                  ? "Outbound Source Discrepancy"
                  : request.approvalType === "pick_list_initial_review"
                    ? "Pick List · Initial Approval"
                    : request.approvalType === "pick_list_dispatch_review"
                      ? "Pick List · Dispatch Approval"
                : request.approvalType}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">Created</dt>
            <dd className="mt-1 font-body text-body-md text-on-surface">
              {formatDateTime(request.createdAt, formatPreferences)}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">Expires</dt>
            <dd className="mt-1 font-body text-body-md text-on-surface">
              {formatDateTime(request.expiryAt, formatPreferences)}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">
              Reference #
            </dt>
            <dd className="mt-1 font-mono text-mono-md text-on-surface">
              {request.requestNumber}
            </dd>
          </div>
        </dl>
      </div>

      {/* Requester info — office Level 1 card */}
      <div className="mt-6 rounded-2xl border border-outline-variant/30 bg-surface-white shadow-elevation-1 p-6">
        <h2 className="flex items-center gap-2 font-heading font-semibold text-data-display text-on-surface">
          <User size={20} aria-hidden="true" />
          Requester
        </h2>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="font-label text-label text-text-grey">Requester</dt>
            <dd className="mt-1 font-body text-body-md text-on-surface" title={request.requesterUserId}>
              {request.requesterDisplayName ?? request.requesterUserId}
            </dd>
          </div>
          <div>
            <dt className="font-label text-label text-text-grey">Requested At</dt>
            <dd className="mt-1 font-body text-body-md text-on-surface">
              {formatDateTime(request.createdAt, formatPreferences)}
            </dd>
          </div>
          {snapshot?.actor_user_id && (
            <div>
              <dt className="font-label text-label text-text-grey">
                Acting User ID
              </dt>
              <dd className="mt-1 font-mono text-mono-md text-on-surface">
                {snapshot.actor_user_id}
              </dd>
            </div>
          )}
          {snapshot?.flow_type && (
            <div>
              <dt className="font-label text-label text-text-grey">Flow</dt>
              <dd className="mt-1 font-body text-body-md text-on-surface capitalize">
                {snapshot.flow_type}
              </dd>
            </div>
          )}
        </dl>
      </div>

      {/* Item / Lot snapshot — FifoOverrideSnapshot per design.md §3 */}
      {discrepancySnapshot && (
        <section aria-labelledby="source-discrepancy-snapshot" className="mt-6 rounded-2xl border border-outline-variant/30 bg-surface-white p-6 shadow-elevation-1">
          <h2 id="source-discrepancy-snapshot" className="font-heading font-semibold text-data-display text-on-surface">Exact source pallet recount</h2>
          <p className="mt-1 font-body text-body-sm text-text-grey">Review this frozen source identity and recount before deciding. Approval records a decision; dispatch remains blocked until the source resolver confirms the same current allocation.</p>
          <dl className="mt-4 grid gap-4 sm:grid-cols-2">
            <div><dt className="font-label text-label text-text-grey">Discrepancy / version</dt><dd className="mt-1 break-all font-mono text-mono-md text-on-surface">{discrepancySnapshot.discrepancy_id ?? "Unavailable"} / {discrepancySnapshot.discrepancy_version ?? "Unavailable"}</dd></div>
            <div><dt className="font-label text-label text-text-grey">Condition</dt><dd className="mt-1 font-body text-body-md capitalize text-on-surface">{discrepancySnapshot.condition?.replaceAll("_", " ") ?? "Unavailable"}</dd></div>
            <div><dt className="font-label text-label text-text-grey">Source Pallet ID</dt><dd className="mt-1 break-all font-mono text-mono-md text-on-surface">{discrepancySnapshot.source_pallet_label ?? "Unavailable"}</dd></div>
            <div><dt className="font-label text-label text-text-grey">Pallet content / location</dt><dd className="mt-1 break-all font-mono text-mono-md text-on-surface">{discrepancySnapshot.pallet_content_id ?? "Unavailable"} / {discrepancySnapshot.source_location_id ?? "Unavailable"}</dd></div>
            <div><dt className="font-label text-label text-text-grey">Manifest line / source</dt><dd className="mt-1 break-all font-mono text-mono-md text-on-surface">{discrepancySnapshot.manifest_line_id ?? "Unavailable"} / {discrepancySnapshot.manifest_source_id ?? "Unavailable"}</dd></div>
            <div><dt className="font-label text-label text-text-grey">Allocation</dt><dd className="mt-1 break-all font-mono text-mono-md text-on-surface">{discrepancySnapshot.allocation_id ?? "Unavailable"}</dd></div>
            <div><dt className="font-label text-label text-text-grey">Expected</dt><dd className="mt-1 font-mono text-mono-md text-on-surface">{discrepancySnapshot.expected_cartons ?? "?"} cartons / {discrepancySnapshot.expected_quantity ?? "?"} units</dd></div>
            <div><dt className="font-label text-label text-text-grey">Recounted</dt><dd className="mt-1 font-mono text-mono-md text-on-surface">{discrepancySnapshot.recounted_cartons ?? "?"} cartons / {discrepancySnapshot.recounted_quantity ?? "?"} units</dd></div>
          </dl>
        </section>
      )}

      {pickListSnapshot && (
        <section aria-labelledby="pick-list-review-snapshot" className="mt-6 rounded-xl border border-outline-variant/40 bg-surface-white p-4 shadow-elevation-1">
          <h2 id="pick-list-review-snapshot" className="font-heading text-title-md font-bold">Pick List review snapshot</h2>
          <p className="mt-1 font-body text-body-sm text-text-grey">{request.approvalType === "pick_list_initial_review" ? "Review committed demand, lots, and assigned source pallets before picking begins." : "Review confirmed source-pallet picks and discrepancies before dispatch."}</p>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">{(pickListSnapshot.lines ?? []).map((line, index) => <li key={`${line.itemCode}:${line.lotNumber}:${index}`} className="rounded-lg border border-outline-variant/40 bg-surface-light-grey/30 p-3 font-body text-body-sm"><strong>{line.customerItemCode || line.itemCode}</strong>{line.itemDescription && <span className="block">{line.itemDescription}</span>}<span className="block">Lot {line.lotNumber} · {line.cartons} cartons · {Number(line.qty ?? 0).toLocaleString()} units</span><span className="block text-text-grey">{line.locationLabel}</span></li>)}</ul>
          <h3 className="mt-3 font-label text-label-sm font-bold">Source pallet allocations</h3>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">{(pickListSnapshot.allocations ?? []).map((row, index) => <li key={`${row.sourcePalletId}:${index}`} className="rounded-lg border border-outline-variant/40 p-3 font-body text-body-sm"><strong className="font-mono">{row.sourcePalletId}</strong><span className="block">{request.approvalType === "pick_list_initial_review" ? `${row.cartonsReserved} cartons reserved · ${Number(row.quantityReserved ?? 0).toLocaleString()} units` : `${row.cartonsPicked} of ${row.cartonsReserved} cartons confirmed · ${Number(row.quantityPicked ?? 0).toLocaleString()} units · ${row.status}`}</span></li>)}</ul>
        </section>
      )}

      {!isOutboundDiscrepancy && (
      <div className="mt-6 rounded-2xl border border-outline-variant/30 bg-surface-white shadow-elevation-1 p-6">
        <h2 className="font-heading font-semibold text-data-display text-on-surface">
          Item / Lot Snapshot
        </h2>
        <p className="mt-1 font-body text-body-sm text-text-grey">
          State captured at submission time. Current lot state may differ.
        </p>
        {snapshot ? (
          <dl className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="font-label text-label text-text-grey">Customer Part Number</dt>
              <dd className="mt-1 font-mono text-mono-md text-on-surface">{snapshot.customer_item_code || "Not recorded"}</dd>
            </div>
            <div>
              <dt className="font-label text-label text-text-grey">
                WIMS Item Code
              </dt>
              <dd className="mt-1 font-mono text-mono-md text-on-surface">
                {snapshot.item_code}
              </dd>
            </div>
            <div>
              <dt className="font-label text-label text-text-grey">
                Lot Number
              </dt>
              <dd className="mt-1 font-mono text-mono-md text-on-surface">
                {snapshot.lot_number}
              </dd>
            </div>
            <div>
              <dt className="font-label text-label text-text-grey">Location</dt>
              <dd className="mt-1 font-mono text-mono-md text-on-surface">
                {snapshot.location_code}
              </dd>
            </div>
            <div>
              <dt className="font-label text-label text-text-grey">
                Requested Qty
              </dt>
              <dd className="mt-1 font-mono text-mono-md text-on-surface">
                {snapshot.requested_qty}
              </dd>
            </div>
            <div>
              <dt className="font-label text-label text-text-grey">
                Available Qty at Request
              </dt>
              <dd className="mt-1 font-mono text-mono-md text-on-surface">
                {snapshot.available_qty_at_request}
              </dd>
            </div>
            <div>
              <dt className="font-label text-label text-text-grey">
                Allocation Version
              </dt>
              {/* Mono for numeric version values per §9 */}
              <dd className="mt-1 font-mono text-mono-md text-on-surface">
                {snapshot.allocation_version}
              </dd>
            </div>
          </dl>
        ) : (
          <p className="mt-4 font-body text-body-sm text-text-grey">
            Snapshot not available.
          </p>
        )}
      </div>
      )}

      {/* Reason section — category chip + optional free-text note */}
      <div className="mt-6 rounded-2xl border border-outline-variant/30 bg-surface-white shadow-elevation-1 p-6">
        <h2 className="font-heading font-semibold text-data-display text-on-surface">
          Reason
        </h2>
        <div className="mt-3 flex flex-wrap items-start gap-3">
          {/* Category chip — Epilogue SemiBold uppercase, neutral color by default */}
          <span className="inline-flex items-center rounded-full bg-status-neutral/10 px-3 py-1 font-label text-label text-status-neutral uppercase tracking-wider">
            {REASON_CATEGORY_LABELS[request.reason] ?? request.reason}
          </span>
          {/* Optional reason note from snapshot */}
          {snapshot?.reason_note && (
            <p className="font-body text-body-md text-on-surface">
              {snapshot.reason_note}
            </p>
          )}
          {/* Fallback: display raw reason if it doesn't match a category key */}
          {!REASON_CATEGORY_LABELS[request.reason] && (
            <p className="font-body text-body-md text-text-grey">
              {request.reason}
            </p>
          )}
        </div>
      </div>

      {/* FIFO allocation context — side-by-side comparison (system recommendation vs override) */}
      <div className="mt-6 rounded-2xl border border-outline-variant/30 bg-surface-white shadow-elevation-1 p-6">
        <h2 className="font-heading font-semibold text-data-display text-on-surface">
          FIFO Allocation Context
        </h2>
        <p className="mt-1 font-body text-body-sm text-text-grey">
          What the system would have allocated (FIFO/FEFO order) vs what the
          requester is asking for. Verify before approving.
        </p>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {/* System FIFO recommendation — read-only allocation preview from the
              shared 08 allocation engine (lib/db/queries/inventory.ts), never
              a duplicate implementation. */}
          <div className="rounded-xl border border-outline-variant/30 p-4">
            <h3 className="font-label text-label uppercase tracking-wider text-text-grey">
              System {systemRecommendationStrategy ?? "FIFO"} Order
            </h3>
            <p className="mt-2 font-body text-body-sm text-text-grey">
              Standard FIFO/FEFO sequence from{" "}
              <span className="font-mono text-mono-md">
                lot_location_balances
              </span>
              . Lot and quantity determined by earliest expiry/receipt date.
            </p>
            {!snapshot ? (
              <p className="mt-2 font-body text-body-sm text-status-neutral italic">
                Snapshot not available — cannot compute recommendation.
              </p>
            ) : systemRecommendationUnavailable ? (
              <p className="mt-2 font-body text-body-sm text-status-held italic">
                Insufficient available stock for this item to fill the
                requested quantity via standard {systemRecommendationStrategy}{" "}
                order.
              </p>
            ) : (
              <dl className="mt-2 space-y-2">
                {systemRecommendation.map((line, idx) => (
                  <div
                    key={`${line.lotNumber}-${line.locationLabel}-${idx}`}
                    className="flex items-baseline gap-2"
                  >
                    <dt className="shrink-0 font-label text-label text-text-grey">
                      {idx + 1}.
                    </dt>
                    <dd className="font-mono text-mono-md text-on-surface">
                      {line.lotNumber} @ {line.locationLabel} —{" "}
                      {line.qtyAllocated}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </div>

          {/* Override request */}
          <div className="rounded-xl border border-status-pending/40 bg-status-pending/5 p-4">
            <h3 className="font-label text-label uppercase tracking-wider text-status-pending">
              Override Request
            </h3>
            {snapshot ? (
              <dl className="mt-2 space-y-2">
                <div className="flex items-baseline gap-2">
                  <dt className="shrink-0 font-label text-label text-text-grey">
                    Item:
                  </dt>
                  <dd className="font-mono text-mono-md text-on-surface">
                    {snapshot.item_code}
                  </dd>
                </div>
                <div className="flex items-baseline gap-2">
                  <dt className="shrink-0 font-label text-label text-text-grey">
                    Lot:
                  </dt>
                  <dd className="font-mono text-mono-md text-on-surface">
                    {snapshot.lot_number}
                  </dd>
                </div>
                <div className="flex items-baseline gap-2">
                  <dt className="shrink-0 font-label text-label text-text-grey">
                    Location:
                  </dt>
                  <dd className="font-mono text-mono-md text-on-surface">
                    {snapshot.location_code}
                  </dd>
                </div>
                <div className="flex items-baseline gap-2">
                  <dt className="shrink-0 font-label text-label text-text-grey">
                    Qty:
                  </dt>
                  <dd className="font-mono text-mono-md text-on-surface">
                    {snapshot.requested_qty}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="mt-2 font-body text-body-sm text-text-grey">
                Snapshot not available.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Decision section — only shown when status is pending and viewer is not requester.
          design.md §7: one primary action emphasized; rejection secondary/separated. */}
      {showDecisionControls && (
        <div className="mt-6 space-y-4">
          {/* Approve form */}
          <div className="rounded-2xl border border-outline-variant/30 bg-surface-white shadow-elevation-1 p-6">
            <h2 className="font-heading font-semibold text-data-display text-on-surface">
              Approve Request
            </h2>
            <p className="mt-1 font-body text-body-sm text-text-grey">{isPickListReview ? "Verify the current Pick List snapshot and its workflow checkpoint before deciding." : "Verify the snapshot and FIFO context above before approving. Approval authorizes a one-time FIFO override for exactly this item, lot, location, and quantity."}</p>
            <form action={handleApprove} className="mt-4">
              {/* Approve — primary CTA: brand-red h-11 px-6 per task spec */}
              <button
                type="submit"
                className="flex h-11 items-center justify-center rounded-xl bg-primary px-6 font-label text-label text-surface-white hover:bg-primary-hover focus:outline-hidden focus:ring-2 focus:ring-brand-navy motion-safe:active:scale-[0.97] motion-safe:transition-transform motion-safe:duration-100"
              >
                Approve
              </button>
            </form>
          </div>

          {/* Reject form */}
          <div className="rounded-2xl border border-outline-variant/30 bg-surface-white shadow-elevation-1 p-6">
            <h2 className="font-heading font-semibold text-data-display text-on-surface">
              Reject Request
            </h2>
            <p className="mt-1 font-body text-body-sm text-text-grey">
              Rejection is recorded and cannot be undone. The requester must
              submit a new override request if needed.
            </p>
            <form action={handleReject} className="mt-4 space-y-4">
              {/* Reason category — required select per tasks.md §1 */}
              <div>
                <label
                  htmlFor="reject-reason-category"
                  className="block font-label text-label text-text-grey"
                >
                  Reason for rejection{" "}
                  <span aria-hidden="true" className="text-brand-red">*</span>
                  <span className="sr-only">(required)</span>
                </label>
                <SearchableSelect
                  id="reject-reason-category"
                  name="reason_category"
                  required
                  defaultValue=""
                  className="mt-1 h-11 w-full rounded border border-outline-variant/30 bg-surface-white px-3 font-body text-body-md text-on-surface focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
                >
                  <option value="" disabled>
                    Select a reason…
                  </option>
                  {REASON_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </SearchableSelect>
              </div>

              {/* Optional additional note */}
              <div>
                <label
                  htmlFor="reject-reason-note"
                  className="block font-label text-label text-text-grey"
                >
                  Additional note{" "}
                  <span className="text-text-grey font-body text-body-sm">
                    (optional)
                  </span>
                </label>
                <textarea
                  id="reject-reason-note"
                  name="reason_note"
                  rows={2}
                  placeholder="Any additional context for the requester…"
                  className="mt-1 w-full rounded border border-outline-variant/30 bg-surface-white px-3 py-2 font-body text-body-md text-on-surface placeholder:text-status-neutral focus:outline-hidden focus:ring-2 focus:ring-brand-navy"
                />
              </div>

              {/* Reject — outline secondary button per task spec */}
              <button
                type="submit"
                className="flex h-11 items-center justify-center rounded-xl border border-outline-variant/30 px-6 font-label text-label text-on-surface hover:bg-surface-light-grey focus:outline-hidden focus:ring-2 focus:ring-brand-navy motion-safe:active:scale-[0.97] motion-safe:transition-transform motion-safe:duration-100"
              >
                Reject
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Self-approval notice — shown when viewer is the requester and status is pending */}
      {request.status === "pending" && isSelfApproval && (
        <div className="mt-6 rounded-2xl border border-outline-variant/30 bg-surface-light-grey p-6">
          <p className="font-body text-body-md text-text-grey">
            {isRequesterView
              ? "Your request is waiting for an authorized supervisor. The decision and any review note will appear here when recorded."
              : "You cannot approve your own request. Another supervisor must review this request."}
          </p>
        </div>
      )}

      {/* Expiry/terminal notice — expired requests are read-only and cannot be
          approved or rejected. */}
      {(isExpired || request.status !== "pending" || isDeleted) && (
        <div className="mt-6 rounded-2xl border border-outline-variant/30 bg-surface-light-grey p-6">
          {isDeleted ? (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <p className="font-body text-body-md text-text-grey">This request is in the <span className="font-label text-label uppercase text-status-held">ARCHIVED</span> queue for monitoring. Its history remains read-only.</p>
              <Link href="/approvals?tab=deleted" className="inline-flex h-11 items-center rounded-xl border border-outline-variant/30 px-4 font-label text-label font-bold text-on-surface hover:bg-surface-white">Back to Archived</Link>
            </div>
          ) : isExpired && request.status === "pending" ? (
            <p className="font-body text-body-md text-text-grey">This request is <span className="font-label text-label uppercase text-status-held">EXPIRED</span> and can no longer be approved or rejected.</p>
          ) : (
            <p className="font-body text-body-md text-text-grey">This request is <span className="font-label text-label uppercase">{STATUS_LABELS[status] ?? status.toUpperCase()}</span> and no further action is available.</p>
          )}
        </div>
      )}

      {canArchive && (
        <div className="mt-6 rounded-2xl border border-status-held/25 bg-status-held/5 p-6">
          <h2 className="font-heading font-semibold text-data-display text-on-surface">Move to Archived</h2>
          <p className="mt-1 font-body text-body-sm text-text-grey">This expired request can be removed from Open while preserving its audit history.</p>
          <form action={handleArchive} className="mt-4">
          <button type="submit" className="inline-flex h-11 items-center rounded-xl bg-status-held px-5 font-label text-label font-bold text-surface-white hover:opacity-90">Archive expired request</button>
          </form>
        </div>
      )}

      {/* Decision history — append-only per design.md §3 (no update/delete path) */}
      <div className="mt-6 rounded-2xl border border-outline-variant/30 bg-surface-white shadow-elevation-1 p-6">
        <h2 className="font-heading font-semibold text-data-display text-on-surface">
          Decision History
        </h2>
        {request.decisions.length === 0 ? (
          <p className="mt-4 font-body text-body-md text-text-grey">
            No decisions recorded yet.
          </p>
        ) : (
          <ul className="mt-4 space-y-4">
            {request.decisions.map((dec) => (
              <li
                key={dec.id}
                className="rounded-xl border border-outline-variant/30 p-4"
              >
                <div className="flex flex-wrap items-center gap-3">
                  <span
                    className={`inline-flex items-center rounded-full px-2 py-0.5 font-label text-label uppercase tracking-wider ${
                      dec.outcome === "approved"
                        ? "bg-status-available/10 text-status-available"
                        : "bg-status-held/10 text-status-held"
                    }`}
                  >
                    {dec.outcome === "approved" ? "APPROVED" : "REJECTED"}
                  </span>
                  <span className="font-body text-body-md text-on-surface" title={dec.reviewerUserId}>
                    {dec.reviewerDisplayName ?? dec.reviewerUserId}
                  </span>
                  <span className="inline-flex items-center gap-1 font-body text-body-sm text-text-grey">
                    <Clock size={16} aria-hidden="true" />
                    {formatDateTime(dec.decidedAt, formatPreferences)}
                  </span>
                </div>
                {dec.reason && (
                  <p className="mt-2 font-body text-body-md text-text-grey">
                    {dec.reason}
                  </p>
                )}
                {dec.consumedAt && (
                  <p className="mt-1 font-body text-body-sm text-status-neutral">
                    Consumed at {formatDateTime(dec.consumedAt, formatPreferences)}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

// Approval Queue — pending/review queue list.
//
// Traceability:
//   specs/09-approval-queue/design.md §7 (queue UI routes, office shell)
//   specs/09-approval-queue/requirements.md R3 (queue filtering), R7 (audit/security)
//   specs/00-steering/ui-ux-design-plan.md §2 (typography), §6 (office Level 1
//     elevation: bg-surface-white), §9 (office table pattern)
//
// Surface: Shared. Requesters see their own requests; reviewers additionally
// see the queue. Each view remains separately permission-gated.
// Offline: approval queue operations are Tier 2 — online only, never cached.

import Link from "next/link";
import { tabListClassName, tabTriggerClassName } from "@/components/ui/tabStyles";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { db } from "@/lib/db/client";
import {
  listApprovalQueueRequests,
  listPendingApprovalRequests,
} from "@/lib/db/queries/approvals";
import {
  approveRequest,
  rejectRequest,
  archiveExpiredApprovalRequest,
  archiveAllExpiredApprovals,
  createFifoOverrideRequest,
} from "@/lib/actions/approvals";
import { listStockView, type StockViewRow } from "@/lib/db/queries/inventory";
import { approvalRequests } from "@/lib/db/schema/approvals";
import { eq, and, isNull, sql } from "drizzle-orm";
import { ApprovalsFilterableTable } from "./_components/ApprovalsFilterableTable";
import MyApprovalRequestsView from "./_components/MyApprovalRequestsView";

function ApprovalCenterTabs({ active, showMyRequests }: { active: "review" | "mine"; showMyRequests: boolean }) {
  if (!showMyRequests) return null;
  return (
    <nav aria-label="Approval sections" className="grid grid-cols-2 border-b border-outline-variant/40 sm:inline-flex sm:min-w-[24rem]">
      <Link
        href="/approvals"
        aria-current={active === "review" ? "page" : undefined}
        className={tabTriggerClassName(active === "review", "min-w-0 flex-1 justify-center px-4 text-center text-label-sm")}
      >
        Review Queue
      </Link>
      <Link
        href="/approvals?view=mine"
        aria-current={active === "mine" ? "page" : undefined}
        className={tabTriggerClassName(active === "mine", "min-w-0 flex-1 justify-center px-4 text-center text-label-sm")}
      >
        My Requests
      </Link>
    </nav>
  );
}

// ─── Constants ────────────────────────────────────────────────────────────────

const PAGE_SIZE = 10;
const APPROVAL_SUCCESS_MESSAGES: Record<string, string> = {
  request_archived: "Approval request archived.",
  expired_archived: "Expired approval requests archived.",
  request_approved: "Approval request approved.",
  request_rejected: "Approval request rejected.",
  fifo_override_submitted: "FIFO override request sent to Approvals.",
};

// ─── Page ─────────────────────────────────────────────────────────────────────

interface PageProps {
  searchParams: Promise<{
    status?: string;
    type?: string;
    page?: string;
    tab?: string;
    view?: string;
    error?: string;
    success?: string;
    warning?: string;
    reason?: string;
    q?: string;
  }>;
}

export default async function ApprovalQueuePage({ searchParams }: PageProps) {
  const {
    type: typeFilter,
    page: pageParam,
    tab: tabParam,
    view: viewParam,
    error: actionError,
    success: successCode,
    warning: actionWarning,
    q: searchQuery,
  } = await searchParams;
  const actionSuccess = successCode ? APPROVAL_SUCCESS_MESSAGES[successCode] ?? null : null;

  const resolver = await createPageResolver();
  const [reviewPermission, recoveryReviewPermission, pickListReviewPermission, requestPermission] = await Promise.all([
    requirePermission(resolver, "fifo_override.approve"),
    requirePermission(resolver, "pick_recovery.approve"),
    requirePermission(resolver, "pick_list.approve"),
    requirePermission(resolver, "fifo_override.request"),
  ]);
  const canReview = reviewPermission.kind === "authorized" || recoveryReviewPermission.kind === "authorized" || pickListReviewPermission.kind === "authorized";
  const canRequest = requestPermission.kind === "authorized";
  if (!canReview && !canRequest) {
    return (
      <div className="mx-auto max-w-container px-4 py-12 text-center">
        <p className="font-body text-body-md text-text-grey">
          Your account does not have access to approval requests or the review queue.
        </p>
        <p className="mt-2 font-body text-body-sm text-text-grey">
          Ask an administrator to review your assigned capabilities if you need this area.
        </p>
      </div>
    );
  }

  const activeView = viewParam === "mine" && canRequest ? "mine" : canReview ? "review" : "mine";
  if (activeView === "mine") {
    return (
      <div className="mx-auto max-w-container space-y-4">
        {canReview && <ApprovalCenterTabs active="mine" showMyRequests={canRequest} />}
        <MyApprovalRequestsView pageParam={pageParam} />
      </div>
    );
  }

  // Queue data and actions remain behind the reviewer capability.
  if (!canReview) return null;
  const currentUserId = reviewPermission.kind === "authorized"
    ? reviewPermission.context.userId
    : recoveryReviewPermission.kind === "authorized" ? recoveryReviewPermission.context.userId
    : pickListReviewPermission.kind === "authorized" ? pickListReviewPermission.context.userId : "";
  const showDeleted = tabParam === "deleted";
  const showArchived = tabParam === "archived";
  const currentPage = Math.max(1, Number(pageParam ?? "1") || 1);
  const offset = (currentPage - 1) * PAGE_SIZE;

  // Type filter: URL param "type" maps to approvalType; "all" means no filter.
  const approvalType =
    typeFilter && typeFilter !== "all" ? typeFilter : undefined;

  // Load requests and stock balance rows for create-override modal in parallel.
  const [requestData, stockRows, archivedRequestData] = await Promise.all([
    (async () => {
      try {
        return await listApprovalQueueRequests(db, {
          limit: PAGE_SIZE,
          offset,
          approvalType,
          archived: showArchived,
          deleted: showDeleted,
        });
      } catch {
        if (showDeleted || showArchived) {
          throw new Error(
            "Archived approvals are not available until the database migration is applied.",
          );
        }
        return await listPendingApprovalRequests(db, {
          limit: PAGE_SIZE,
          offset,
          approvalType,
        });
      }
    })(),
    listStockView(db).catch(() => [] as StockViewRow[]),
    listApprovalQueueRequests(db, {
      limit: 1,
      offset: 0,
      approvalType,
      archived: true,
    }).catch(() => ({ rows: [], total: 0 })),
  ]);

  const { rows, total } = requestData;

  // Counts are authoritative database aggregates. If an older environment is
  // missing the soft-archive column, keep visible requests represented in the
  // cards instead of silently replacing every metric with false zeroes.
  const now = new Date();
  const visiblePending = rows.filter(
    (row) => row.status === "pending" && row.expiryAt.getTime() > now.getTime(),
  ).length;
  const visibleExpired = rows.filter(
    (row) => row.status === "expired" || (row.status === "pending" && row.expiryAt.getTime() <= now.getTime()),
  ).length;
  const visibleApproved = rows.filter((row) => row.status === "approved").length;

  let metricCounts = {
    pending: visiblePending,
    expired: visibleExpired,
      archived: Math.max(archivedRequestData.total, showArchived ? total : 0),
    approved: visibleApproved,
  };
  try {
    const [pendingRow] = await db
      .select({ count: sql<string>`count(*)` })
      .from(approvalRequests)
      .where(
        and(
          isNull(approvalRequests.deletedAt),
          eq(approvalRequests.status, "pending"),
          sql`${approvalRequests.expiryAt} > ${now}`,
        ),
      );
    const [expiredRow] = await db
      .select({ count: sql<string>`count(*)` })
      .from(approvalRequests)
      .where(
        and(
          isNull(approvalRequests.deletedAt),
          sql`(${approvalRequests.status} = 'expired' OR (${approvalRequests.status} = 'pending' AND ${approvalRequests.expiryAt} <= ${now}))`,
        ),
      );
    const [approvedRow] = await db
      .select({ count: sql<string>`count(*)` })
      .from(approvalRequests)
      .where(eq(approvalRequests.status, "approved"));

    metricCounts = {
      pending: Math.max(Number(pendingRow?.count ?? 0), visiblePending),
      expired: Math.max(Number(expiredRow?.count ?? 0), visibleExpired),
      archived: Math.max(archivedRequestData.total, showArchived ? total : 0),
      approved: Math.max(Number(approvedRow?.count ?? 0), visibleApproved),
    };
  } catch {
    // Keep the visible-row fallback above. A metric read failure must not make
    // an existing request appear to disappear as a zero-count queue.
  }

  // ─── Server Actions ──────────────────────────────────────────────────────────

  async function handleArchive(formData: FormData) {
    "use server";
    const requestId = String(formData.get("requestId") ?? "");
    let result;
    try {
      result = await archiveExpiredApprovalRequest(
        await createPageResolver(),
        requestId,
      );
    } catch {
      redirect(
        "/approvals?error=Archive%20could%20not%20be%20completed.%20Please%20try%20again.",
      );
    }
    if (result.ok) {
      revalidatePath("/approvals");
      redirect("/approvals?success=request_archived");
    }
    redirect(`/approvals?error=${encodeURIComponent(result.error)}`);
  }

  async function handleArchiveAll() {
    "use server";
    let result;
    try {
      result = await archiveAllExpiredApprovals(await createPageResolver());
    } catch {
      redirect(
        "/approvals?error=Failed%20to%20archive%20expired%20requests.",
      );
    }
    if (result.ok) {
      revalidatePath("/approvals");
      redirect(
        "/approvals?success=expired_archived",
      );
    }
    redirect(`/approvals?error=${encodeURIComponent(result.error)}`);
  }

  async function handleApprove(formData: FormData) {
    "use server";
    const requestId = String(formData.get("requestId") ?? "");
    const reason = String(formData.get("reason") ?? "");
    const actionResolver = await createPageResolver();
    const result = await approveRequest(actionResolver, requestId, reason);
    if (result.ok) {
      revalidatePath("/approvals");
      if (result.pickListId) {
        revalidatePath("/inventory");
        revalidatePath("/outgoing");
        redirect(`/inventory?tab=pick-lists&pickListCreated=${encodeURIComponent(result.pickListId)}`);
      }
      if (result.fulfillmentError) {
        redirect(`/approvals?tab=archived&success=request_approved&warning=fifo_pick_list_not_created&reason=${encodeURIComponent(result.fulfillmentError)}`);
      }
      redirect("/approvals?tab=archived&success=request_approved");
    }
    redirect(`/approvals?error=${encodeURIComponent(result.error)}`);
  }

  async function handleReject(formData: FormData) {
    "use server";
    const requestId = String(formData.get("requestId") ?? "");
    const category = String(formData.get("reason_category") ?? "other");
    const note = String(formData.get("reason_note") ?? "");
    const reason = note ? `${category}: ${note}` : category;
    const actionResolver = await createPageResolver();
    const result = await rejectRequest(actionResolver, requestId, reason);
    if (result.ok) {
      revalidatePath("/approvals");
      redirect("/approvals?tab=archived&success=request_rejected");
    }
    redirect(`/approvals?error=${encodeURIComponent(result.error)}`);
  }

  async function handleCreateOverride(formData: FormData) {
    "use server";
    const itemId = String(formData.get("itemId") ?? "");
    const itemCode = String(formData.get("itemCode") ?? "");
    const lotId = String(formData.get("lotId") ?? "");
    const lotNumber = String(formData.get("lotNumber") ?? "");
    const locationId = String(formData.get("locationId") ?? "");
    const locationCode = String(formData.get("locationCode") ?? "");
    const requestedQty = String(formData.get("requestedQty") ?? "1");
    const reasonCategory = String(formData.get("reasonCategory") ?? "customer_preference");
    const reasonNote = String(formData.get("reasonNote") ?? "");

    const actionResolver = await createPageResolver();
    const result = await createFifoOverrideRequest(actionResolver, {
      itemId,
      itemCode,
      lotId,
      lotNumber,
      locationId,
      locationCode,
      requestedQty,
      reasonCategory,
      reasonNote,
    });

    if (result.ok) {
      revalidatePath("/approvals");
      redirect("/approvals?success=fifo_override_submitted");
    }
    redirect(`/approvals?error=${encodeURIComponent(result.error)}`);
  }

  const totalPages = Math.ceil(total / PAGE_SIZE);

  return (
    <div className="mx-auto max-w-container space-y-6">
      {canRequest && <ApprovalCenterTabs active="review" showMyRequests />}
      {/* ── Page Header ────────────────────────────────────────────── */}
      <div className="flex flex-col gap-3 border-b border-outline-variant/40 pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-heading font-bold text-title-xl text-on-surface">
            {showDeleted ? "Deleted Approvals" : showArchived ? "Archived Approvals" : "Approval Queue"}
          </h1>
          <p className="mt-1 max-w-2xl font-body text-body-sm text-text-grey">
            {showDeleted || showArchived
              ? "Resolved approval requests remain available for review and audit."
            : "Review picking, dispatch, and FIFO requests, confirm the details, then record a decision."}
          </p>
        </div>

      {pickListReviewPermission.kind === "authorized" && !showArchived && !showDeleted && (
        <nav aria-label="Approval types" className="flex flex-wrap gap-2">
          {[
            ["pick_list_initial_review", "Picking Approval"],
            ["pick_list_dispatch_review", "Dispatch Approval"],
            ["all", "Other approvals"],
          ].map(([type, label]) => (
            <Link key={type} href={type === "all" ? "/approvals" : `/approvals?type=${type}`} aria-current={(typeFilter ?? "all") === type ? "page" : undefined} className={`inline-flex min-h-10 items-center rounded-lg border px-3 font-label text-label-sm font-bold ${((typeFilter ?? "all") === type) ? "border-brand-navy bg-brand-navy text-white" : "border-outline-variant/50 bg-surface-white text-on-surface"}`}>
              {label}
            </Link>
          ))}
        </nav>
      )}

        {/* View Tabs */}
        <nav aria-label="Review queue views" className={`${tabListClassName} min-h-11 gap-5 self-start sm:self-auto`}>
          <Link
            href={`/approvals${typeFilter ? `?type=${typeFilter}` : ""}`}
            aria-current={!showDeleted && !showArchived ? "page" : undefined}
            className={tabTriggerClassName(!showDeleted && !showArchived, "px-3")}
          >
            <span>Active Queue</span>
            {metricCounts.pending > 0 && (
              <span
                className={`rounded-full px-2 py-0.5 text-xs ${
                  !showDeleted && !showArchived
                    ? "bg-brand-navy/10 text-brand-navy"
                    : "bg-status-pending/20 text-status-pending font-bold"
                }`}
              >
                {metricCounts.pending}
              </span>
            )}
          </Link>
          <Link
            href={`/approvals?tab=archived${typeFilter ? `&type=${typeFilter}` : ""}`}
            aria-current={showArchived ? "page" : undefined}
            className={tabTriggerClassName(showArchived, "px-3")}
          >
            <span>Archived</span>
            <span
              className={`rounded-full px-2 py-0.5 text-xs ${
                  showArchived
                  ? "bg-brand-navy/10 text-brand-navy"
                  : "bg-surface-light-grey text-text-grey font-bold"
              }`}
            >
              {metricCounts.archived}
            </span>
          </Link>
          <Link
            href={`/approvals?tab=deleted${typeFilter ? `&type=${typeFilter}` : ""}`}
            aria-current={showDeleted ? "page" : undefined}
            className={tabTriggerClassName(showDeleted, "px-3")}
          >
            <span>Deleted</span>
          </Link>
        </nav>
      </div>

      {/* ── Status Banner (Error or Success feedback) ───────────────── */}
      {actionError && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-status-held/30 bg-status-held/10 p-4 font-body text-body-sm text-status-held"
        >
          <span className="font-bold">Error:</span>
          <span>{actionError}</span>
        </div>
      )}

      {actionSuccess && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-status-available/30 bg-status-available/10 p-4 font-body text-body-sm text-status-available"
        >
          <span>{actionSuccess}</span>
        </div>
      )}
      {actionWarning === "fifo_pick_list_not_created" && (
        <div role="alert" className="flex items-start gap-3 rounded-xl border border-status-pending/40 bg-status-pending/10 p-4 font-body text-body-sm text-on-surface">
          <span>FIFO override approved, but stock changed before the Pick List could be created. Review current stock and submit a new Pick List request.</span>
        </div>
      )}

      {/* ── Interactive Approvals Filterable Table Component ────────── */}
      <ApprovalsFilterableTable
        rows={rows}
        showDeleted={showDeleted || showArchived}
        currentUserId={currentUserId}
        stockRows={stockRows}
        metrics={metricCounts}
        initialSearch={searchQuery}
        archiveAction={handleArchive}
        archiveAllAction={handleArchiveAll}
        approveAction={handleApprove}
        rejectAction={handleReject}
        createOverrideAction={handleCreateOverride}
      />

      {/* ── Pagination ──────────────────────────────────────────────── */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between rounded-xl border border-outline-variant/30 bg-surface-white px-4 py-3 font-body text-body-sm text-text-grey">
          <span>
            Showing Page <strong className="text-on-surface">{currentPage}</strong> of{" "}
            <strong className="text-on-surface">{totalPages}</strong> ({total} total requests)
          </span>
          <div className="flex gap-2">
            {currentPage > 1 && (
              <Link
                href={`/approvals?${new URLSearchParams({
                  ...(typeFilter ? { type: typeFilter } : {}),
                  ...(showDeleted ? { tab: "deleted" } : showArchived ? { tab: "archived" } : {}),
                  page: String(currentPage - 1),
                })}`}
                className="inline-flex h-9 items-center justify-center rounded-lg border border-outline-variant/30 bg-surface px-3 font-label text-label-xs font-bold text-on-surface hover:bg-surface-light-grey"
              >
                Previous
              </Link>
            )}
            {currentPage < totalPages && (
              <Link
                href={`/approvals?${new URLSearchParams({
                  ...(typeFilter ? { type: typeFilter } : {}),
                  ...(showDeleted ? { tab: "deleted" } : showArchived ? { tab: "archived" } : {}),
                  page: String(currentPage + 1),
                })}`}
                className="inline-flex h-9 items-center justify-center rounded-lg border border-outline-variant/30 bg-surface px-3 font-label text-label-xs font-bold text-on-surface hover:bg-surface-light-grey"
              >
                Next
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

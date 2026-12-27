
"use server";
// Approval reviewer server actions — approve and reject.
//
// Traceability:
//   specs/09-approval-queue/requirements.md R4 (Decision recording),
//     R2 (Queue states and transitions), R4.4 (reviewer capability),
//     R4.5 (self-approval prohibition)
//   specs/09-approval-queue/design.md §4 (Policy registry / capability:
//     fifo_override.approve), §5 (State machine and concurrency), §6 (Auth)
//   specs/00-steering/tech.md — RBAC always from session, never client params
//
// Capability required: fifo_override.approve (supervisor, global scope).
// These actions are online-only; excluded from the offline queue per
// design.md §5 and tasks.md Non-negotiable boundaries.

import { eq, and, lte, or, isNull, ne, sql, inArray } from "drizzle-orm";
import type { RequestAuthorizationResolver } from "@/lib/rbac/session";
import { requirePermission } from "@/lib/rbac/guard";
import { isExpired } from "@/lib/approval/expiry";
import { checkSelfApproval } from "@/lib/approval/self-approval";
import { transitionRequest } from "@/lib/approval/state-machine";
import type { ApprovalEvent } from "@/lib/approval/state-machine";
import { approvalRequests, approvalDecisions } from "@/lib/db/schema/approvals";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import type { RlsTransactionDeps } from "@/lib/db/rls-transaction";
import { rlsPool } from "@/lib/db/rls-pool";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { outboundPalletDiscrepancies, palletPickAllocations } from "@/lib/db/schema/pallet-pick-canonical";
import { pallets } from "@/lib/db/schema/pallets";
import { pickLists, pickListItems } from "@/lib/db/schema/pick_lists";
import { inventoryCommitments, inventoryCommitmentLines } from "@/lib/db/schema/commitments";
import { lotLocationBalances } from "@/lib/db/schema/lot_location_balances";
import { getPickListReviewSnapshot, reviewSnapshotMatches } from "@/lib/approval/pick-list-review";
import { evaluatePalletPickReadiness } from "@/lib/withdrawal/pallet-pick-readiness";
import { pickListStatusAfterReview } from "@/lib/approval/pick-list-status";
import type { PickListReviewType } from "@/lib/approval/pick-list-review";
import { commitWithdrawal } from "@/lib/actions/withdrawals";

const defaultRlsDeps: RlsTransactionDeps = {
  getAuthenticatedSession,
  pool: rlsPool,
};

const FIFO_OVERRIDE_EXPIRY_MS = 24 * 60 * 60 * 1000;

// Minimal structural type that both the real Drizzle db instance and test
// stubs satisfy. Uses named method properties (not an index signature) so that
// PostgresJsDatabase, which has no index signature, is assignable here.
/* eslint-disable @typescript-eslint/no-explicit-any */
type DbLike = {
  select: (...args: any[]) => any;
  insert: (...args: any[]) => any;
  update: (...args: any[]) => any;
};
/* eslint-enable @typescript-eslint/no-explicit-any */

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type ApprovalActionResult =
  | { ok: true; pickListId?: string; fulfillmentError?: string }
  | { ok: false; error: string };

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Shared guard: checks the resolver has the fifo_override.approve capability.
 * Returns `{ ok: false, error }` when unauthorized/unauthenticated, or
 * `{ ok: true, userId }` when authorized.
 */
async function checkApproveCapability(
  resolver: RequestAuthorizationResolver,
): Promise<{ ok: true; userId: string } | { ok: false; error: string }> {
  const perm = await requirePermission(resolver, "fifo_override.approve");
  if (perm.kind !== "authorized") {
    return { ok: false, error: "Forbidden" };
  }
  return { ok: true, userId: perm.context.userId };
}

/**
 * Shared logic: load request, validate expiry/self-approval/state-transition,
 * then INSERT a decision row and UPDATE the request status.
 *
 * `event` is 'approve' or 'reject'; `outcome` is the string written to the
 * approval_decisions row so that downstream workflows can act on it.
 */
async function recordDecision(
  db: DbLike,
  requestId: string,
  reviewerCapabilities: { fifoUserId?: string; pickRecoveryUserId?: string; pickListUserId?: string },
  reason: string,
  event: ApprovalEvent,
  outcome: "approved" | "rejected",
): Promise<ApprovalActionResult> {
  // Load request from DB
  const rows = await db
    .select({
      id: approvalRequests.id,
      status: approvalRequests.status,
      expiryAt: approvalRequests.expiryAt,
      createdAt: approvalRequests.createdAt,
      requesterUserId: approvalRequests.requesterUserId,
      approvalType: approvalRequests.approvalType,
      targetResourceType: approvalRequests.targetResourceType,
      targetResourceId: approvalRequests.targetResourceId,
      targetSnapshot: approvalRequests.targetSnapshot,
    })
    .from(approvalRequests)
    .where(eq(approvalRequests.id, requestId)).limit(1).for("update");

  const request = (rows as unknown[])[0] as
    | {
        id: string;
        status: string;
        expiryAt: Date | null;
        createdAt: Date;
        requesterUserId: string;
        approvalType?: string;
        targetResourceType?: string;
        targetResourceId?: string;
        targetSnapshot?: Record<string, unknown>;
      }
    | undefined;

  if (!request) {
    return { ok: false, error: "Not found" };
  }

  const isOutboundDiscrepancy = request.approvalType === "outbound_source_discrepancy";
  const isPickListReview = request.approvalType === "pick_list_initial_review" || request.approvalType === "pick_list_dispatch_review";
  const reviewerUserId = isOutboundDiscrepancy ? reviewerCapabilities.pickRecoveryUserId : isPickListReview ? reviewerCapabilities.pickListUserId : reviewerCapabilities.fifoUserId;
  if (!reviewerUserId || (isOutboundDiscrepancy && request.targetResourceType !== "outbound_pallet_discrepancies") || (isPickListReview && request.targetResourceType !== "pick_lists")) {
    return { ok: false, error: "You do not have permission to review this request type." };
  }
  let pickListReviewListStatus: string | undefined;
  if (isPickListReview) {
    const [list] = await db.select({ status: pickLists.status, pausedAt: pickLists.pausedAt }).from(pickLists).where(eq(pickLists.id, request.targetResourceId ?? "")).limit(1).for("update");
    const expectedStatus = request.approvalType === "pick_list_initial_review" ? ["allocated"] : ["pending_dispatch_approval"];
    const currentSnapshot = await getPickListReviewSnapshot(db, request.targetResourceId ?? "", request.approvalType as "pick_list_initial_review" | "pick_list_dispatch_review");
    if (!list || !expectedStatus.includes(list.status) || list.pausedAt || !currentSnapshot || !reviewSnapshotMatches(currentSnapshot, request.targetSnapshot)) {
      return { ok: false, error: "This Pick List changed after review was requested. Refresh the workflow and submit a current review request." };
    }
    pickListReviewListStatus = list.status;
    if (request.approvalType === "pick_list_dispatch_review") {
      const snapshot = currentSnapshot as { lines: Array<{ id: string; itemCode: string; qty: number }>; allocations: Array<{ pickListItemId: string; sourcePalletId: string; status: string; cartonsReserved: number; cartonsPicked: number; cartonsReleased: number; quantityReserved: number; quantityPicked: number }>; discrepancies: Array<{ status: string }> };
      const readiness = evaluatePalletPickReadiness(snapshot.allocations.map((row) => ({ pickListItemId: row.pickListItemId, itemCode: "", itemName: "", palletId: row.sourcePalletId, status: row.status, reservedCartons: row.cartonsReserved, pickedCartons: row.cartonsPicked, releasedCartons: row.cartonsReleased, reservedUnits: row.quantityReserved, pickedUnits: row.quantityPicked })), snapshot.lines.map((line) => ({ id: line.id, itemCode: line.itemCode, qty: line.qty })));
      if (!readiness.ready || snapshot.discrepancies.some((row) => row.status !== "resolved")) {
        return { ok: false, error: "Unverified picks or unresolved discrepancies prevent dispatch approval." };
      }
    }
  }
  if (isOutboundDiscrepancy) {
    const snapshot = request.targetSnapshot ?? {};
    const [caseRow] = await db.select({ status: outboundPalletDiscrepancies.status, version: outboundPalletDiscrepancies.version, manifestLineId: outboundPalletDiscrepancies.manifestLineId, manifestSourceId: outboundPalletDiscrepancies.manifestSourceId, allocationId: outboundPalletDiscrepancies.allocationId, sourcePalletId: outboundPalletDiscrepancies.sourcePalletId, sourcePalletLabel: pallets.palletId, palletContentId: outboundPalletDiscrepancies.palletContentId, sourceLocationId: outboundPalletDiscrepancies.sourceLocationId, sourceContentUpdatedAt: outboundPalletDiscrepancies.sourceContentUpdatedAt, sourceAllocationUpdatedAt: outboundPalletDiscrepancies.sourceAllocationUpdatedAt, spqSnapshot: outboundPalletDiscrepancies.spqSnapshot, condition: outboundPalletDiscrepancies.condition, openedByUserId: outboundPalletDiscrepancies.openedByUserId, recountByUserId: outboundPalletDiscrepancies.recountByUserId, expectedCartons: outboundPalletDiscrepancies.expectedCartons, expectedQuantity: outboundPalletDiscrepancies.expectedQuantity, observedCartons: outboundPalletDiscrepancies.observedCartons, observedQuantity: outboundPalletDiscrepancies.observedQuantity })
      .from(outboundPalletDiscrepancies).innerJoin(pallets, eq(pallets.id, outboundPalletDiscrepancies.sourcePalletId)).where(eq(outboundPalletDiscrepancies.id, request.targetResourceId ?? "")).limit(1).for("update");
    if (!caseRow || caseRow.status !== "recounted" || caseRow.version !== Number(snapshot.discrepancy_version) || caseRow.manifestLineId !== snapshot.manifest_line_id || caseRow.manifestSourceId !== snapshot.manifest_source_id || caseRow.allocationId !== snapshot.allocation_id || caseRow.sourcePalletId !== snapshot.source_pallet_id || caseRow.sourcePalletLabel !== snapshot.source_pallet_label || caseRow.palletContentId !== snapshot.pallet_content_id || caseRow.sourceLocationId !== snapshot.source_location_id || caseRow.sourceContentUpdatedAt.toISOString() !== snapshot.source_content_updated_at || caseRow.sourceAllocationUpdatedAt.toISOString() !== snapshot.source_allocation_updated_at || caseRow.spqSnapshot !== Number(snapshot.spq_snapshot) || caseRow.condition !== snapshot.condition || caseRow.openedByUserId !== snapshot.opened_by_user_id || caseRow.recountByUserId !== snapshot.recounted_by_user_id || caseRow.expectedCartons !== Number(snapshot.expected_cartons) || caseRow.expectedQuantity !== Number(snapshot.expected_quantity) || caseRow.observedCartons !== Number(snapshot.recounted_cartons) || caseRow.observedQuantity !== Number(snapshot.recounted_quantity)) {
      return { ok: false, error: "The source-pallet recount changed after this approval request was created. Refresh the discrepancy and request a new review." };
    }
  }

  // Pick List workflow reviews have no elapsed-time expiry. Other approval
  // types keep their existing fail-closed expiry contract.
  const pickListReview = request.approvalType === "pick_list_initial_review"
    || request.approvalType === "pick_list_dispatch_review";
  const expiryResult = pickListReview ? { expired: false } : isExpired({
    createdAt: request.createdAt,
    expiryAt: request.expiryAt,
    now: new Date(),
  });
  if (expiryResult.expired) {
    return { ok: false, error: "Request has expired" };
  }

  // Self-approval prohibition (design.md §5, requirements.md R4.5)
  const selfCheck = checkSelfApproval(reviewerUserId, request.requesterUserId);
  if (selfCheck.blocked) {
    return { ok: false, error: selfCheck.reason };
  }

  // State-machine transition — rejects terminal or invalid transitions
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const transition = transitionRequest(request.status as any, event);
  if (!transition.ok) {
    return { ok: false, error: transition.error };
  }

  // Apply the first approval projection only after all decision guards pass.
  // The request and Pick List are locked above, so a failed projection returns
  // before any append-only decision or request state is written.
  if (isPickListReview) {
    const nextPickListStatus = pickListStatusAfterReview(request.approvalType as PickListReviewType, outcome);
    if (nextPickListStatus) {
      if (request.approvalType === "pick_list_initial_review" && outcome === "rejected") {
        // Initial rejection archives the request and releases its untouched
        // reservation. Lock and validate every dependent row before writing so
        // a partial release cannot be committed.
        const [commitment] = await db.select({ id: inventoryCommitments.id, status: inventoryCommitments.status })
          .from(inventoryCommitments).where(eq(inventoryCommitments.pickListId, request.targetResourceId ?? "")).limit(1).for("update");
        if (!commitment || commitment.status !== "active") {
          return { ok: false, error: "The reservation is no longer active. Refresh the Pick List before recording this decision." };
        }
        const allocations = await db.select({ id: palletPickAllocations.id, status: palletPickAllocations.status })
          .from(palletPickAllocations)
          .innerJoin(pickListItems, eq(pickListItems.id, palletPickAllocations.pickListItemId))
          .where(eq(pickListItems.pickListId, request.targetResourceId ?? ""))
          .for("update", { of: palletPickAllocations });
        if (allocations.some((allocation: { status: string }) => allocation.status !== "reserved")) {
          return { ok: false, error: "Picking has already started. Refresh the Pick List and resolve its current workflow state." };
        }
        const lines = await db.select({ id: inventoryCommitmentLines.id, balanceId: inventoryCommitmentLines.lotLocationBalanceId, qty: inventoryCommitmentLines.qtyCommitted })
          .from(inventoryCommitmentLines)
          .where(and(eq(inventoryCommitmentLines.commitmentId, commitment.id), eq(inventoryCommitmentLines.status, "active")))
          .for("update", { of: inventoryCommitmentLines });
        if (!lines.length) {
          return { ok: false, error: "The reservation has no active stock lines. Refresh the Pick List before recording this decision." };
        }
        const releaseByBalance = new Map<string, number>();
        for (const line of lines as Array<{ id: string; balanceId: string; qty: number }>) {
          releaseByBalance.set(line.balanceId, (releaseByBalance.get(line.balanceId) ?? 0) + line.qty);
        }
        const lockedBalances: Array<{ id: string; committed: number; qty: number }> = [];
        for (const [balanceId, qty] of releaseByBalance) {
          const [balance] = await db.select({ id: lotLocationBalances.id, committed: lotLocationBalances.qtyCommitted })
            .from(lotLocationBalances).where(eq(lotLocationBalances.id, balanceId)).for("update");
          if (!balance || Number(balance.committed) < qty) {
            return { ok: false, error: "The reserved stock changed before rejection could be recorded. Refresh the Pick List and try again." };
          }
          lockedBalances.push({ id: balance.id, committed: Number(balance.committed), qty });
        }
        for (const balance of lockedBalances) {
          await db.update(lotLocationBalances).set({ qtyCommitted: balance.committed - balance.qty,
            version: sql`${lotLocationBalances.version} + 1`, updatedAt: new Date() })
            .where(eq(lotLocationBalances.id, balance.id));
        }
        if (allocations.length) {
          await db.update(palletPickAllocations).set({ status: "voided", updatedAt: new Date() })
            .where(and(eq(palletPickAllocations.status, "reserved"), inArray(palletPickAllocations.id, allocations.map((allocation: { id: string }) => allocation.id))));
        }
        await db.update(inventoryCommitmentLines).set({ status: "released", updatedAt: new Date() })
          .where(and(eq(inventoryCommitmentLines.commitmentId, commitment.id), eq(inventoryCommitmentLines.status, "active")));
        await db.update(inventoryCommitments).set({ status: "released", releasedAt: new Date(), updatedAt: new Date() })
          .where(eq(inventoryCommitments.id, commitment.id));
      }
      const [updated] = await db.update(pickLists).set({ status: nextPickListStatus, ...(request.approvalType === "pick_list_initial_review" && outcome === "approved" ? { approvedAt: new Date(), approvedByUserId: reviewerUserId } : {}), updatedAt: new Date() })
        .where(and(eq(pickLists.id, request.targetResourceId ?? ""), eq(pickLists.status, pickListReviewListStatus as "allocated" | "pending_dispatch_approval"))).returning({ id: pickLists.id });
      if (!updated) return { ok: false, error: "This Pick List changed while approval was being recorded. Refresh and review it again." };
    }
  }

  // INSERT decision row (append-only — no UPDATE path for ordinary sessions)
  await db.insert(approvalDecisions).values({
    requestId,
    reviewerUserId,
    outcome,
    reason: reason.trim() || null,
  });

  // UPDATE request status to the next state
  await db
    .update(approvalRequests)
    .set({ status: transition.nextStatus })
    .where(eq(approvalRequests.id, requestId));

  if (isOutboundDiscrepancy) {
    const [caseRow] = await db.select({ status: outboundPalletDiscrepancies.status, version: outboundPalletDiscrepancies.version }).from(outboundPalletDiscrepancies).where(eq(outboundPalletDiscrepancies.id, request.targetResourceId ?? "")).limit(1).for("update");
    if (!caseRow || caseRow.status !== "recounted") return { ok: false, error: "The discrepancy changed while the decision was being recorded. Refresh the queue and retry." };
    await db.update(outboundPalletDiscrepancies).set({ status: outcome, approvedByUserId: reviewerUserId, approvedAt: new Date(), decisionReason: reason.trim() || null, version: caseRow.version + 1, updatedAt: new Date() }).where(eq(outboundPalletDiscrepancies.id, request.targetResourceId ?? ""));
  }

  const fifoPickListRequest = request.approvalType === "fifo_override" && outcome === "approved"
    ? request.targetSnapshot?.pick_list_request
    : undefined;
  return { ok: true, ...(fifoPickListRequest ? { fifoPickListRequest } : {}) };
}

// ---------------------------------------------------------------------------
// approveRequest
// ---------------------------------------------------------------------------

/**
 * Records an 'approved' decision on a pending, non-expired, non-self request.
 * Requires fifo_override.approve capability.
 * Inserts an approval_decisions row (outcome='approved') and updates request
 * status to 'approved'.
 */
export async function approveRequest(
  resolver: RequestAuthorizationResolver,
  requestId: string,
  reason: string,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<ApprovalActionResult> {
  const [fifoPermission, recoveryPermission, pickListPermission] = await Promise.all([
    requirePermission(resolver, "fifo_override.approve"),
    requirePermission(resolver, "pick_recovery.approve"),
    requirePermission(resolver, "pick_list.approve"),
  ]);
  const reviewerCapabilities = {
    fifoUserId: fifoPermission.kind === "authorized" ? fifoPermission.context.userId : undefined,
    pickRecoveryUserId: recoveryPermission.kind === "authorized" ? recoveryPermission.context.userId : undefined,
    pickListUserId: pickListPermission.kind === "authorized" ? pickListPermission.context.userId : undefined,
  };
  if (!reviewerCapabilities.fifoUserId && !reviewerCapabilities.pickRecoveryUserId && !reviewerCapabilities.pickListUserId) return { ok: false, error: "Forbidden" };

  const rlsResult = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as DbLike;
    return recordDecision(
      db,
      requestId,
      reviewerCapabilities,
      reason,
      "approve",
      "approved",
    );
  });

  if (rlsResult.kind === "unauthenticated") {
    return { ok: false, error: "Forbidden" };
  }
  if (rlsResult.value.ok && "fifoPickListRequest" in rlsResult.value && rlsResult.value.fifoPickListRequest) {
    const committed = await commitWithdrawal(resolver, {
      ...(rlsResult.value.fifoPickListRequest as Record<string, unknown>),
      approvalRequestId: requestId,
    }, rlsDeps);
    if (committed.ok) {
      revalidatePath("/inventory");
      revalidatePath("/outgoing");
      revalidatePath("/pick-lists");
      return { ok: true, pickListId: committed.pickListId };
    }
    return { ok: true, fulfillmentError: committed.errors[0] ?? "pick_list_generation_failed" };
  }
  if (rlsResult.value.ok) {
    revalidatePath("/approvals");
    revalidatePath("/pick-lists");
    revalidatePath("/outgoing");
  }
  return rlsResult.value;
}

// ---------------------------------------------------------------------------
// rejectRequest
// ---------------------------------------------------------------------------

/**
 * Records a 'rejected' decision on a pending, non-expired request.
 * Requires fifo_override.approve capability.
 * Inserts an approval_decisions row (outcome='rejected') and updates request
 * status to 'rejected'.
 */
export async function rejectRequest(
  resolver: RequestAuthorizationResolver,
  requestId: string,
  reason: string,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<ApprovalActionResult> {
  const [fifoPermission, recoveryPermission, pickListPermission] = await Promise.all([
    requirePermission(resolver, "fifo_override.approve"),
    requirePermission(resolver, "pick_recovery.approve"),
    requirePermission(resolver, "pick_list.approve"),
  ]);
  const reviewerCapabilities = {
    fifoUserId: fifoPermission.kind === "authorized" ? fifoPermission.context.userId : undefined,
    pickRecoveryUserId: recoveryPermission.kind === "authorized" ? recoveryPermission.context.userId : undefined,
    pickListUserId: pickListPermission.kind === "authorized" ? pickListPermission.context.userId : undefined,
  };
  if (!reviewerCapabilities.fifoUserId && !reviewerCapabilities.pickRecoveryUserId && !reviewerCapabilities.pickListUserId) return { ok: false, error: "Forbidden" };

  const rlsResult = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as DbLike;
    return recordDecision(
      db,
      requestId,
      reviewerCapabilities,
      reason,
      "reject",
      "rejected",
    );
  });

  if (rlsResult.kind === "unauthenticated") {
    return { ok: false, error: "Forbidden" };
  }
  if (rlsResult.value.ok) {
    revalidatePath("/approvals");
    revalidatePath("/pick-lists");
    revalidatePath("/outgoing");
  }
  return rlsResult.value;
}

import { revalidatePath } from "next/cache";

/** Soft-archives an expired pending approval for audit monitoring. */
export async function archiveExpiredApprovalRequest(
  resolver: RequestAuthorizationResolver,
  requestId: string,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<ApprovalActionResult> {
  try {
    const authResult = await checkApproveCapability(resolver);
    if (!authResult.ok) return authResult;
    const rlsResult = await withRlsTransaction(rlsDeps, async (tx) => {
      const db = tx.db as DbLike;
      const [archived] = await db
        .update(approvalRequests)
        .set({ status: "expired", deletedAt: new Date(), deletedByUserId: authResult.userId })
        .where(and(
          eq(approvalRequests.id, requestId),
          sql`${approvalRequests.approvalType} NOT IN ('pick_list_initial_review', 'pick_list_dispatch_review')`,
          isNull(approvalRequests.deletedAt),
          or(
            eq(approvalRequests.status, "expired"),
            and(eq(approvalRequests.status, "pending"), lte(approvalRequests.expiryAt, new Date())),
          ),
        ))
        .returning({ id: approvalRequests.id });
      if (archived) return { ok: true } as const;
      return { ok: false, error: "Only expired pending requests can be archived." } as const;
    });
    if (rlsResult.kind === "unauthenticated") return { ok: false, error: "Forbidden" };
    revalidatePath("/approvals");
    return rlsResult.value;
  } catch (err: unknown) {
    console.error("Approval archive failed", err);
    return {
      ok: false,
      error: "The expired approval could not be archived. Refresh the queue and try again.",
    };
  }
}

/** Bulk archives all expired approval requests in the queue. */
export async function archiveAllExpiredApprovals(
  resolver: RequestAuthorizationResolver,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<ApprovalActionResult & { count?: number }> {
  try {
    const authResult = await checkApproveCapability(resolver);
    if (!authResult.ok) return authResult;
    const rlsResult = await withRlsTransaction(rlsDeps, async (tx) => {
      const db = tx.db as DbLike;
      const rows = await db
        .update(approvalRequests)
        .set({ status: "expired", deletedAt: new Date(), deletedByUserId: authResult.userId })
        .where(and(
          isNull(approvalRequests.deletedAt),
          ne(approvalRequests.requesterUserId, authResult.userId),
          sql`${approvalRequests.approvalType} NOT IN ('pick_list_initial_review', 'pick_list_dispatch_review')`,
          or(
            eq(approvalRequests.status, "expired"),
            and(eq(approvalRequests.status, "pending"), lte(approvalRequests.expiryAt, new Date())),
          ),
        ))
        .returning({ id: approvalRequests.id });
      if (rows.length === 0) {
        return {
          ok: false,
          error: "No expired requests were archived. A requester cannot archive their own request.",
        } as const;
      }
      return { ok: true, count: rows.length } as const;
    });
    if (rlsResult.kind === "unauthenticated") return { ok: false, error: "Forbidden" };
    revalidatePath("/approvals");
    return rlsResult.value;
  } catch (err: unknown) {
    console.error("Bulk approval archive failed", err);
    return {
      ok: false,
      error: "Expired approvals could not be archived. Refresh the queue and try again.",
    };
  }
}

/** Creates a new FIFO override approval request. */
export async function createFifoOverrideRequest(
  resolver: RequestAuthorizationResolver,
  input: {
    itemId: string;
    itemCode: string;
    lotId: string;
    lotNumber: string;
    locationId: string;
    locationCode: string;
    requestedQty: number | string;
    reasonCategory: string;
    reasonNote?: string;
    partyId?: string;
  },
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<ApprovalActionResult & { requestId?: string }> {
  try {
    const perm = await requirePermission(resolver, "fifo_override.approve");
    const fallbackPerm = perm.kind !== "authorized" ? await requirePermission(resolver, "pick_list.read") : perm;
    if (fallbackPerm.kind !== "authorized") {
      return { ok: false, error: "You do not have permission to request a FIFO override." };
    }

    const userId = fallbackPerm.context.userId;
    const reasonText = input.reasonNote
      ? `${input.reasonCategory}: ${input.reasonNote}`
      : `${input.reasonCategory} justification for override`;

    const expiryAt = new Date(Date.now() + FIFO_OVERRIDE_EXPIRY_MS); // 24 hours
    const idempotencyKey = `FIFO-${input.itemId}-${input.lotId}-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

    const snapshot = {
      item_id: input.itemId,
      item_code: input.itemCode,
      lot_id: input.lotId,
      lot_number: input.lotNumber,
      location_id: input.locationId,
      location_code: input.locationCode,
      requested_qty: String(input.requestedQty),
      available_qty_at_request: String(input.requestedQty),
      flow_type: "trading" as const,
      actor_user_id: userId,
      reason: input.reasonCategory,
      reason_note: input.reasonNote || undefined,
      allocation_version: 1,
      requested_at: new Date().toISOString(),
    };

    const rlsResult = await withRlsTransaction(rlsDeps, async (tx) => {
      const db = tx.db as DbLike;
      const [inserted] = await db
        .insert(approvalRequests)
        .values({
          idempotencyKey,
          approvalType: "fifo_override",
          requestedAction: "fifo_override_allocation",
          targetResourceType: "lot_location_balances",
          targetResourceId: input.lotId,
          targetSnapshot: snapshot,
          partyId: input.partyId || null,
          requesterUserId: userId,
          reason: reasonText,
          status: "pending",
          expiryAt,
        })
        .returning({ id: approvalRequests.id });
      return { ok: true, requestId: inserted.id } as const;
    });

    if (rlsResult.kind === "unauthenticated") return { ok: false, error: "Forbidden" };
    revalidatePath("/approvals");
    return rlsResult.value;
  } catch (err: unknown) {
    console.error("FIFO override request failed", err);
    return {
      ok: false,
      error: "The FIFO override request could not be created. Review the request and try again.",
    };
  }
}

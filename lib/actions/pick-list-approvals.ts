"use server";

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/rbac/guard";
import type { RequestAuthorizationResolver } from "@/lib/rbac/session";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import type { RlsTransactionDeps } from "@/lib/db/rls-transaction";
import { rlsPool } from "@/lib/db/rls-pool";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { verifyFloorNetworkAccess } from "@/app/(authenticated)/settings/security/actions";
import { approvalRequests } from "@/lib/db/schema/approvals";
import { pickLists } from "@/lib/db/schema/pick_lists";
import { getPickListReviewSnapshot, reviewSnapshotMatches } from "@/lib/approval/pick-list-review";
import { currentApprovedPickListReview, latestPickListReview } from "@/lib/approval/pick-list-review-state";
import { evaluatePalletPickReadiness } from "@/lib/withdrawal/pallet-pick-readiness";

const deps: RlsTransactionDeps = { getAuthenticatedSession, pool: rlsPool };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Db = { select: (...args: any[]) => any; insert: (...args: any[]) => any; update: (...args: any[]) => any };
/* eslint-enable @typescript-eslint/no-explicit-any */

export type PickReviewSubmission = { ok: true; requestId: string; state: "pending" | "already_pending" | "already_approved" } | { ok: false; code: string };

export async function requestPickListInitialReview(resolver: RequestAuthorizationResolver, pickListId: string, rlsDeps: RlsTransactionDeps = deps): Promise<PickReviewSubmission> {
  const permission = await requirePermission(resolver, "pick_list.execute");
  if (permission.kind !== "authorized") return { ok: false, code: "forbidden" };
  const result = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as Db;
    const [list] = await db.select({ status: pickLists.status, pausedAt: pickLists.pausedAt }).from(pickLists).where(eq(pickLists.id, pickListId)).limit(1).for("update");
    if (!list) return { ok: false as const, code: "not_found" };
    if (list.status !== "allocated" || list.pausedAt) return { ok: false as const, code: "invalid_transition" };
    const snapshot = await getPickListReviewSnapshot(db, pickListId, "pick_list_initial_review");
    if (!snapshot || !snapshot.lines.length || !snapshot.allocations.length) return { ok: false as const, code: "pick_list_snapshot_incomplete" };
    if (await currentApprovedPickListReview(db, pickListId, "pick_list_initial_review")) return { ok: false as const, code: "already_approved" };
    const existing = await latestPickListReview(db, pickListId, "pick_list_initial_review");
    if (existing?.status === "pending" && existing.expiryAt > new Date() && reviewSnapshotMatches(snapshot, existing.targetSnapshot)) return { ok: true as const, requestId: existing.id, state: "already_pending" as const };
    if (existing?.status === "rejected" && reviewSnapshotMatches(snapshot, existing.targetSnapshot)) return { ok: false as const, code: "review_rejected_needs_correction" };
    const [request] = await db.insert(approvalRequests).values({ idempotencyKey: `PICK-LIST-INITIAL-${pickListId}-${randomUUID()}`, approvalType: "pick_list_initial_review", requestedAction: "approve_pick_list_for_picking", targetResourceType: "pick_lists", targetResourceId: pickListId, targetSnapshot: snapshot, partyId: snapshot.customerPartyId, requesterUserId: permission.context.userId, reason: "Supervisor review required before source-pallet picking.", status: "pending", expiryAt: new Date(Date.now() + 24 * 60 * 60 * 1000), sourceCommand: "requestPickListInitialReview", sourceReference: pickListId }).returning({ id: approvalRequests.id });
    return { ok: true as const, requestId: request.id, state: "pending" as const };
  });
  if (result.kind === "unauthenticated") return { ok: false, code: "forbidden" };
  revalidatePath(`/pick-lists/${pickListId}/pick`);
  revalidatePath("/approvals");
  return result.value;
}

export async function requestPickListDispatchReview(resolver: RequestAuthorizationResolver, pickListId: string, rlsDeps: RlsTransactionDeps = deps): Promise<PickReviewSubmission> {
  const permission = await requirePermission(resolver, "pick_list.execute");
  if (permission.kind !== "authorized") return { ok: false, code: "forbidden" };
  if (!(await verifyFloorNetworkAccess()).allowed) return { ok: false, code: "network_restricted" };
  const result = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as Db;
    const [list] = await db.select({ status: pickLists.status, pausedAt: pickLists.pausedAt }).from(pickLists).where(eq(pickLists.id, pickListId)).limit(1).for("update");
    if (!list) return { ok: false as const, code: "not_found" };
    if (list.pausedAt) return { ok: false as const, code: "pick_list_paused" };
    if (list.status !== "for_picking") return { ok: false as const, code: "pick_not_active" };
    if (!(await currentApprovedPickListReview(db, pickListId, "pick_list_initial_review"))) return { ok: false as const, code: "initial_approval_required" };
    const snapshot = await getPickListReviewSnapshot(db, pickListId, "pick_list_dispatch_review");
    if (!snapshot) return { ok: false as const, code: "not_found" };
    const allocations = snapshot.allocations as Array<Record<string, unknown>>;
    const lines = snapshot.lines as Array<Record<string, unknown>>;
    const readiness = evaluatePalletPickReadiness(allocations.map((row) => ({ pickListItemId: String(row.pickListItemId), itemCode: String(row.itemId), itemName: String(row.itemId), palletId: String(row.sourcePalletId), status: String(row.status), reservedCartons: Number(row.cartonsReserved), pickedCartons: Number(row.cartonsPicked), releasedCartons: Number(row.cartonsReleased), reservedUnits: Number(row.quantityReserved), pickedUnits: Number(row.quantityPicked) })), lines.map((line) => ({ id: String(line.id), itemCode: String(line.itemCode), qty: Number(line.qty) })));
    if (!readiness.ready) return { ok: false as const, code: readiness.incomplete.length ? "pallet_pick_incomplete" : "pallet_demand_mismatch" };
    if ((snapshot.discrepancies as Array<{ status: string }>).some((row) => row.status !== "resolved")) return { ok: false as const, code: "source_discrepancy_unresolved" };
    const existing = await latestPickListReview(db, pickListId, "pick_list_dispatch_review");
    if (existing?.status === "pending" && reviewSnapshotMatches(snapshot, existing.targetSnapshot)) return { ok: true as const, requestId: existing.id, state: "already_pending" as const };
    if (existing?.status === "approved" && reviewSnapshotMatches(snapshot, existing.targetSnapshot)) return { ok: true as const, requestId: existing.id, state: "already_approved" as const };
    if (existing?.status === "rejected" && reviewSnapshotMatches(snapshot, existing.targetSnapshot)) return { ok: false as const, code: "review_rejected_needs_correction" };
    const [updated] = await db.update(pickLists).set({ status: "pending_dispatch_approval", updatedAt: new Date() }).where(eq(pickLists.id, pickListId)).returning({ id: pickLists.id });
    if (!updated) return { ok: false as const, code: "invalid_transition" };
    const [request] = await db.insert(approvalRequests).values({ idempotencyKey: `PICK-LIST-DISPATCH-${pickListId}-${randomUUID()}`, approvalType: "pick_list_dispatch_review", requestedAction: "approve_pick_list_dispatch", targetResourceType: "pick_lists", targetResourceId: pickListId, targetSnapshot: snapshot, partyId: snapshot.customerPartyId, requesterUserId: permission.context.userId, reason: "Supervisor review required before final dispatch.", status: "pending", expiryAt: new Date(Date.now() + 24 * 60 * 60 * 1000), sourceCommand: "requestPickListDispatchReview", sourceReference: pickListId }).returning({ id: approvalRequests.id });
    return { ok: true as const, requestId: request.id, state: "pending" as const };
  });
  if (result.kind === "unauthenticated") return { ok: false, code: "forbidden" };
  revalidatePath(`/pick-lists/${pickListId}/pick/pallets`);
  revalidatePath(`/pick-lists/${pickListId}/dispatch`);
  revalidatePath("/pick-lists");
  revalidatePath("/inventory");
  revalidatePath("/approvals");
  return result.value;
}

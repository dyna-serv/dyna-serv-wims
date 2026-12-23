import { and, desc, eq } from "drizzle-orm";
import { approvalRequests } from "@/lib/db/schema/approvals";
import { getPickListReviewSnapshot, reviewSnapshotMatches, type PickListReviewDb, type PickListReviewType } from "./pick-list-review";

export async function latestPickListReview(db: PickListReviewDb, pickListId: string, type: PickListReviewType) {
  const rows = await db.select({ id: approvalRequests.id, status: approvalRequests.status, requesterUserId: approvalRequests.requesterUserId,
    targetSnapshot: approvalRequests.targetSnapshot, createdAt: approvalRequests.createdAt, expiryAt: approvalRequests.expiryAt })
    .from(approvalRequests).where(and(eq(approvalRequests.targetResourceId, pickListId), eq(approvalRequests.targetResourceType, "pick_lists"), eq(approvalRequests.approvalType, type)))
    .orderBy(desc(approvalRequests.createdAt));
  return rows[0] ?? null;
}

export async function currentApprovedPickListReview(db: PickListReviewDb, pickListId: string, type: PickListReviewType) {
  const request = await latestPickListReview(db, pickListId, type);
  if (!request || request.status !== "approved") return null;
  const snapshot = await getPickListReviewSnapshot(db, pickListId, type);
  return snapshot && reviewSnapshotMatches(snapshot, request.targetSnapshot) ? request : null;
}

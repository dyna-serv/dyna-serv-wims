import "server-only";
import { notifyGlobalCapabilityAudience } from "@/lib/notifications/capability-audience";

type PendingApprovalNotice = {
  id: string;
  requestNumber: string;
  requesterUserId: string;
  partyId: string | null;
  flowType: "vmi" | "trading" | "supplies";
};

/**
 * Fan out a minimal pending-approval notice to current eligible reviewers.
 * Routing is capability/scope based, never role-key based. The source approval
 * action calls this only after the request transaction commits.
 */
export async function notifyPendingApproval(
  request: PendingApprovalNotice,
): Promise<number> {
  return notifyGlobalCapabilityAudience({
    capability: { resource: "fifo_override", action: "approve" },
    category: "approval_pending",
    title: `Approval pending: ${request.requestNumber}`,
    body: "A request is waiting for an authorized review. Open Approvals to view its current status.",
    sourceType: "approval",
    sourceId: request.id,
    flowType: request.flowType,
    excludeUserId: request.requesterUserId,
  });
}

import "server-only";

import { and, desc, eq, isNull, ne, or } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "@/lib/db/schema";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { resolveAssistantAuthorization, type AssistantAuthorization } from "@/lib/ai/auth/assistant-context";
import { rlsPool } from "@/lib/db/rls-pool";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import { approvalDecisions, approvalRequests } from "@/lib/db/schema/approvals";
import type { AssistantFact, ToolResult } from "./operational-tools";

type AppDb = PostgresJsDatabase<typeof schema>;
const RLS_DEPS = { getAuthenticatedSession, pool: rlsPool };

function hasGrant(auth: AssistantAuthorization, action: "request" | "approve"): boolean {
  return auth.context.grants.some((grant) =>
    grant.resource === "fifo_override" &&
    grant.action === action &&
    grant.scopeKind === "global",
  );
}

/**
 * Read-only approval status for the requester's own FIFO override requests,
 * plus the review queue for users with fifo_override.approve. RLS remains the
 * final row boundary; all identity filtering is taken from the server session.
 */
export async function getApprovalStatus(
  auth: AssistantAuthorization,
  limit = 20,
): Promise<ToolResult> {
  const tool = "get_approval_status" as const;
  const requesterRead = hasGrant(auth, "request");
  const reviewerRead = hasGrant(auth, "approve");
  const asOf = new Date().toISOString();
  const empty: ToolResult = {
    tool,
    status: "not_available",
    asOf,
    facts: [],
    sourceLabel: "Approval queue",
  };
  if (!requesterRead && !reviewerRead) return empty;

  const freshAuth = await resolveAssistantAuthorization();
  if (!freshAuth || freshAuth.context.userId !== auth.context.userId ||
    JSON.stringify(freshAuth.context.grants) !== JSON.stringify(auth.context.grants) ||
    JSON.stringify(freshAuth.context.partyScopes) !== JSON.stringify(auth.context.partyScopes)) {
    throw new Error("Assistant authorization changed during this request.");
  }

  const rowLimit = Math.max(1, Math.min(30, Math.floor(limit)));
  const rows = await withRlsTransaction(RLS_DEPS, async (tx, session) => {
    if (session.userId !== auth.context.userId || !tx.db) throw new Error("Assistant session unavailable.");
    const db = tx.db as AppDb;
    // Requesters retain access to their own durable history, including an
    // expired request that a reviewer has soft-archived. The reviewer queue
    // remains open-only and excludes archived rows.
    const ownRequests = requesterRead
      ? eq(approvalRequests.requesterUserId, auth.context.userId)
      : undefined;
    const reviewQueue = reviewerRead
      ? and(
          ne(approvalRequests.requesterUserId, auth.context.userId),
          eq(approvalRequests.status, "pending"),
          isNull(approvalRequests.deletedAt),
        )
      : undefined;
    const selected = await db
      .select({
        requestNumber: approvalRequests.requestNumber,
        approvalType: approvalRequests.approvalType,
        status: approvalRequests.status,
        createdAt: approvalRequests.createdAt,
        expiryAt: approvalRequests.expiryAt,
        decisionOutcome: approvalDecisions.outcome,
        decisionAt: approvalDecisions.decidedAt,
      })
      .from(approvalRequests)
      .leftJoin(approvalDecisions, eq(approvalDecisions.requestId, approvalRequests.id))
      .where(and(
        eq(approvalRequests.approvalType, "fifo_override"),
        or(ownRequests, reviewQueue),
      ))
      .orderBy(desc(approvalRequests.createdAt))
      .limit(rowLimit);
    return selected;
  });
  if (rows.kind !== "ok") return empty;

  const facts: AssistantFact[] = rows.value.map((row) => ({
    requestNumber: row.requestNumber,
    approvalType: row.approvalType,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    expiryAt: row.expiryAt?.toISOString() ?? null,
    decisionOutcome: row.decisionOutcome,
    decisionAt: row.decisionAt?.toISOString() ?? null,
  }));
  return {
    tool,
    status: facts.length ? "grounded" : "no_match",
    asOf,
    facts,
    sourceLabel: "Approval queue",
  };
}

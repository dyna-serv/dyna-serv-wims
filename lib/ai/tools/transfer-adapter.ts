import "server-only";

import { desc, eq, inArray } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "@/lib/db/schema";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { resolveAssistantAuthorization, type AssistantAuthorization } from "@/lib/ai/auth/assistant-context";
import { rlsPool } from "@/lib/db/rls-pool";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import { transferLines, transferRequests } from "@/lib/db/schema/transfers";
import type { AssistantFact, ToolResult } from "./operational-tools";

type AppDb = PostgresJsDatabase<typeof schema>;
const RLS_DEPS = { getAuthenticatedSession, pool: rlsPool };
const TOOL = "get_transfer_status" as const;
const MAX_REQUESTS = 10;
const MAX_LINES = 100;

type TransferFact = AssistantFact & {
  status: string;
  flow: string;
  createdAt: string;
  lineStatus: string;
  qtyRequested: number;
  qtyTransferred: number;
};

export type TransferStatusResult = Omit<ToolResult, "tool" | "facts"> & {
  tool: typeof TOOL;
  facts: TransferFact[];
};

function canViewTransfers(auth: AssistantAuthorization): boolean {
  return auth.context.grants.some((grant) =>
    grant.resource === "transfer" && grant.action === "view" && grant.scopeKind === "global",
  );
}

/** Bounded, read-only transfer projection. RLS remains the row boundary. */
export async function getTransferStatus(
  auth: AssistantAuthorization,
  input: { reference?: string } = {},
): Promise<TransferStatusResult> {
  const asOf = new Date().toISOString();
  const unavailable = (): TransferStatusResult => ({
    tool: TOOL,
    status: "not_available",
    asOf,
    facts: [],
    sourceLabel: "Transfers",
  });
  if (!canViewTransfers(auth)) return unavailable();

  const reference = input.reference?.trim();
  if (input.reference !== undefined && (!reference || reference.length > 120)) return unavailable();

  const freshAuth = await resolveAssistantAuthorization();
  if (!freshAuth || freshAuth.context.userId !== auth.context.userId ||
    JSON.stringify(freshAuth.context.grants) !== JSON.stringify(auth.context.grants) ||
    JSON.stringify(freshAuth.context.partyScopes) !== JSON.stringify(auth.context.partyScopes) ||
    !canViewTransfers(freshAuth)) {
    throw new Error("Assistant authorization changed during this request.");
  }

  const queryResult = await withRlsTransaction(RLS_DEPS, async (tx, session) => {
    if (session.userId !== auth.context.userId || !tx.db) throw new Error("Assistant session unavailable.");
    const db = tx.db as AppDb;
    const requests = await db.select({
      id: transferRequests.id,
      reference: transferRequests.reference,
      status: transferRequests.status,
      flow: transferRequests.flowType,
      createdAt: transferRequests.createdAt,
    })
      .from(transferRequests)
      .where(reference ? eq(transferRequests.reference, reference) : undefined)
      .orderBy(desc(transferRequests.createdAt))
      .limit(reference ? 1 : MAX_REQUESTS);

    if (!requests.length) return [] as TransferFact[];
    const lines = await db.select({
      transferRequestId: transferLines.transferRequestId,
      status: transferLines.status,
      qtyRequested: transferLines.qtyRequested,
      qtyTransferred: transferLines.qtyTransferred,
    })
      .from(transferLines)
      .where(inArray(transferLines.transferRequestId, requests.map((request) => request.id)))
      .limit(MAX_LINES + 1);

    return requests.flatMap((request) => lines
      .filter((line) => line.transferRequestId === request.id)
      .map((line) => ({
        reference: request.reference,
        status: request.status,
        flow: request.flow,
        createdAt: request.createdAt.toISOString(),
        lineStatus: line.status,
        qtyRequested: Number(line.qtyRequested),
        qtyTransferred: Number(line.qtyTransferred),
      })));
  });

  if (queryResult.kind !== "ok") return unavailable();
  return {
    tool: TOOL,
    status: queryResult.value.length ? "grounded" : "no_match",
    asOf,
    facts: queryResult.value.slice(0, MAX_LINES),
    sourceLabel: "Transfers",
    truncated: queryResult.value.length > MAX_LINES,
  };
}

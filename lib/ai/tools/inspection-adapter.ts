import "server-only";

import { and, desc, eq, type SQL } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "@/lib/db/schema";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { resolveAssistantAuthorization, type AssistantAuthorization } from "@/lib/ai/auth/assistant-context";
import { rlsPool } from "@/lib/db/rls-pool";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import { inspectionCases } from "@/lib/db/schema/transfers";
import type { ToolResult } from "./operational-tools";

type AppDb = PostgresJsDatabase<typeof schema>;
const RLS_DEPS = { getAuthenticatedSession, pool: rlsPool };
const TOOL = "get_inspection_status" as const;
const MAX_CASES = 20;

export type InspectionFact = {
  context: string;
  status: string;
  flow: string;
  openedAt: string;
  resolvedAt: string | null;
};

export type InspectionStatusResult = Omit<ToolResult, "tool" | "facts"> & {
  tool: typeof TOOL;
  facts: InspectionFact[];
  truncated?: boolean;
};

function canReadInspection(auth: AssistantAuthorization): boolean {
  return auth.context.grants.some((grant) => grant.scopeKind === "global" && (
    (grant.resource === "transfer" && grant.action === "view") ||
    (grant.resource === "inspection" && grant.action === "perform")
  ));
}

/** Bounded read-only case status. Evidence, dispositions, notes and IDs are excluded. */
export async function getInspectionStatus(
  auth: AssistantAuthorization,
  input: { context?: "inbound" | "transfer"; status?: "open" | "passed" | "failed" | "cancelled" } = {},
): Promise<InspectionStatusResult> {
  const asOf = new Date().toISOString();
  const unavailable = (): InspectionStatusResult => ({
    tool: TOOL,
    status: "not_available",
    asOf,
    facts: [],
    sourceLabel: "Inspection cases",
  });
  if (!canReadInspection(auth)) return unavailable();

  const freshAuth = await resolveAssistantAuthorization();
  if (!freshAuth || freshAuth.context.userId !== auth.context.userId ||
    JSON.stringify(freshAuth.context.grants) !== JSON.stringify(auth.context.grants) ||
    JSON.stringify(freshAuth.context.partyScopes) !== JSON.stringify(auth.context.partyScopes) ||
    !canReadInspection(freshAuth)) {
    throw new Error("Assistant authorization changed during this request.");
  }

  const filters: SQL[] = [];
  if (input.context) filters.push(eq(inspectionCases.contextType, input.context));
  if (input.status) filters.push(eq(inspectionCases.status, input.status));
  const queryResult = await withRlsTransaction(RLS_DEPS, async (tx, session) => {
    if (session.userId !== auth.context.userId || !tx.db) throw new Error("Assistant session unavailable.");
    const db = tx.db as AppDb;
    const query = db.select({
      context: inspectionCases.contextType,
      status: inspectionCases.status,
      flow: inspectionCases.flowType,
      openedAt: inspectionCases.openedAt,
      resolvedAt: inspectionCases.resolvedAt,
    }).from(inspectionCases);
    const rows = filters.length
      ? await query.where(and(...filters)).orderBy(desc(inspectionCases.openedAt)).limit(MAX_CASES + 1)
      : await query.orderBy(desc(inspectionCases.openedAt)).limit(MAX_CASES + 1);
    return rows;
  });

  if (queryResult.kind !== "ok") return unavailable();
  const facts = queryResult.value.slice(0, MAX_CASES).map((row) => ({
    context: row.context,
    status: row.status,
    flow: row.flow,
    openedAt: row.openedAt.toISOString(),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
  }));
  return {
    tool: TOOL,
    status: facts.length ? "grounded" : "no_match",
    asOf,
    facts,
    sourceLabel: "Inspection cases",
    truncated: queryResult.value.length > MAX_CASES,
  };
}

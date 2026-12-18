import "server-only";

import { desc, inArray } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import * as schema from "@/lib/db/schema";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { resolveAssistantAuthorization, type AssistantAuthorization } from "@/lib/ai/auth/assistant-context";
import { rlsPool } from "@/lib/db/rls-pool";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import { generatedDocuments } from "@/lib/db/schema/documents";
import type { ToolResult } from "./operational-tools";

type AppDb = PostgresJsDatabase<typeof schema>;
const RLS_DEPS = { getAuthenticatedSession, pool: rlsPool };
const TOOL = "get_document_status" as const;
const NON_FINANCIAL_DOCUMENT_TYPES = ["pick_list", "acknowledgement_receipt"] as const;

type DocumentFact = { documentType: string; status: string; createdAt: string };
export type DocumentStatusResult = Omit<ToolResult, "tool" | "facts"> & {
  tool: typeof TOOL;
  facts: DocumentFact[];
  truncated?: boolean;
};

function canReadDocuments(auth: AssistantAuthorization): boolean {
  return auth.context.grants.some((grant) => grant.resource === "documents" && grant.action === "read" && grant.scopeKind === "global");
}

function canReadFinancialDocuments(auth: AssistantAuthorization): boolean {
  return auth.context.grants.some((grant) => grant.resource === "reporting" && grant.action === "financial_read" && grant.scopeKind === "global");
}

/** Minimal generated-document status projection; artifact and source metadata stay private. */
export async function getDocumentStatus(auth: AssistantAuthorization, limit = 20): Promise<DocumentStatusResult> {
  const asOf = new Date().toISOString();
  const unavailable = (): DocumentStatusResult => ({ tool: TOOL, status: "not_available", asOf, facts: [], sourceLabel: "Documents" });
  if (!canReadDocuments(auth)) return unavailable();
  const freshAuth = await resolveAssistantAuthorization();
  if (!freshAuth || freshAuth.context.userId !== auth.context.userId ||
    JSON.stringify(freshAuth.context.grants) !== JSON.stringify(auth.context.grants) ||
    JSON.stringify(freshAuth.context.partyScopes) !== JSON.stringify(auth.context.partyScopes) ||
    !canReadDocuments(freshAuth)) throw new Error("Assistant authorization changed during this request.");

  const rowLimit = Math.max(1, Math.min(30, Math.floor(limit)));
  const financialRead = canReadFinancialDocuments(auth);
  const result = await withRlsTransaction(RLS_DEPS, async (tx, session) => {
    if (session.userId !== auth.context.userId || !tx.db) throw new Error("Assistant session unavailable.");
    return (tx.db as AppDb).select({
      documentType: generatedDocuments.documentType,
      status: generatedDocuments.status,
      createdAt: generatedDocuments.createdAt,
    }).from(generatedDocuments)
      .where(financialRead ? undefined : inArray(generatedDocuments.documentType, [...NON_FINANCIAL_DOCUMENT_TYPES]))
      .orderBy(desc(generatedDocuments.createdAt))
      .limit(rowLimit + 1);
  });
  if (result.kind !== "ok") return unavailable();
  return {
    tool: TOOL,
    status: result.value.length ? "grounded" : "no_match",
    asOf,
    facts: result.value.slice(0, rowLimit).map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
    sourceLabel: "Documents",
    truncated: result.value.length > rowLimit,
  };
}

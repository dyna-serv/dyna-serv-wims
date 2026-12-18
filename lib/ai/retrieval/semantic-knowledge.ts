import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";
import { resolveAssistantAuthorization, type AssistantAuthorization } from "@/lib/ai/auth/assistant-context";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import type { db as Database } from "@/lib/db/client";
import { rlsPool } from "@/lib/db/rls-pool";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import { createQueryEmbedding, type EmbeddingPolicy } from "../provider/openai-embeddings";
import {
  ASSISTANT_KNOWLEDGE,
  ASSISTANT_KNOWLEDGE_VERSION,
  canReadKnowledgeDocument,
  rankKnowledgeDocuments,
  type AssistantPageKey,
  type KnowledgeDocument,
} from "./knowledge";
import { assistantKnowledgeVectors } from "@/lib/db/schema";

export type HybridKnowledgeSource = { title: string; excerpt: string; href: string; sourceType: "knowledge" };
export type HybridKnowledgeResult = {
  version: typeof ASSISTANT_KNOWLEDGE_VERSION;
  sources: HybridKnowledgeSource[];
  snippets: string[];
  retrieval: "lexical" | "hybrid";
};

const RLS_DEPS = { getAuthenticatedSession, pool: rlsPool };
const LIMIT = 5;

function routeFor(document: KnowledgeDocument): string {
  if (document.pageKeys.includes("reports")) return "/reports";
  if (document.pageKeys.includes("migration")) return "/migration";
  if (document.pageKeys.includes("approvals")) return "/approvals";
  if (document.pageKeys.includes("receiving")) return "/receiving";
  if (document.pageKeys.includes("inventory")) return "/inventory";
  if (document.pageKeys.includes("billing")) return "/billing-pricing";
  if (document.pageKeys.includes("master_data")) return "/enrollment";
  return "/";
}

async function currentAuthorization(provided: AssistantAuthorization): Promise<AssistantAuthorization | null> {
  const current = await resolveAssistantAuthorization();
  return current?.context.userId === provided.context.userId ? current : null;
}

function combineRanks(lexical: KnowledgeDocument[], semanticIds: string[], limit: number): KnowledgeDocument[] {
  const allowedIds = new Set(ASSISTANT_KNOWLEDGE.map((document) => document.id));
  const scores = new Map<string, number>();
  lexical.forEach((document, index) => scores.set(document.id, (scores.get(document.id) ?? 0) + 1 / (60 + index + 1)));
  semanticIds.filter((id) => allowedIds.has(id)).forEach((id, index) => scores.set(id, (scores.get(id) ?? 0) + 1 / (60 + index + 1)));
  return [...scores.entries()].sort((a, b) => b[1] - a[1])
    .map(([id]) => ASSISTANT_KNOWLEDGE.find((document) => document.id === id)!)
    .slice(0, limit);
}

/**
 * Hybrid retrieval over approved help documents only. Semantic candidates are
 * read inside the current user's RLS transaction and then checked again against
 * the current in-memory corpus before their text can reach the model.
 */
export async function retrieveAssistantKnowledgeHybrid(
  query: string,
  authContext: AssistantAuthorization,
  options: {
    pageKey?: AssistantPageKey;
    limit?: number;
    acknowledgedDisclosureVersion: string | null;
    policy?: EmbeddingPolicy | null;
    now?: number;
  },
): Promise<HybridKnowledgeResult> {
  const empty: HybridKnowledgeResult = { version: ASSISTANT_KNOWLEDGE_VERSION, sources: [], snippets: [], retrieval: "lexical" };
  const auth = await currentAuthorization(authContext);
  if (!auth || !query.trim()) return empty;
  const limit = Math.max(1, Math.min(options.limit ?? LIMIT, LIMIT));
  const allowed = ASSISTANT_KNOWLEDGE.filter((document) => canReadKnowledgeDocument(document, auth.context));
  const lexical = rankKnowledgeDocuments(query, allowed, options.pageKey, limit);

  let ranked = lexical;
  let retrieval: HybridKnowledgeResult["retrieval"] = "lexical";
  try {
    const current = await currentAuthorization(auth);
    if (!current) return empty;
    const allowedNow = ASSISTANT_KNOWLEDGE.filter((document) => canReadKnowledgeDocument(document, current.context));
    if (!allowedNow.length) return { ...empty, sources: lexical.map((document) => ({ title: document.sourceLabel, excerpt: document.text, href: routeFor(document), sourceType: "knowledge" as const })), snippets: lexical.map((document) => document.text) };
    const currentVector = await withRlsTransaction(RLS_DEPS, async (tx) => {
      const db = tx.db as typeof Database;
      return db.select({ documentId: assistantKnowledgeVectors.documentId })
        .from(assistantKnowledgeVectors)
        .where(and(
          eq(assistantKnowledgeVectors.documentVersion, ASSISTANT_KNOWLEDGE_VERSION),
          eq(assistantKnowledgeVectors.modelId, "text-embedding-3-small"),
          inArray(assistantKnowledgeVectors.documentId, allowedNow.map((document) => document.id)),
        ))
        .limit(1);
    });
    if (currentVector.kind !== "ok" || currentVector.value.length === 0) {
      return {
        ...empty,
        sources: lexical.map((document) => ({ title: document.sourceLabel, excerpt: document.text, href: routeFor(document), sourceType: "knowledge" as const })),
        snippets: lexical.map((document) => document.text),
      };
    }
    const embedding = await createQueryEmbedding(query, {
      policy: options.policy,
      acknowledgedDisclosureVersion: options.acknowledgedDisclosureVersion,
      userId: auth.context.userId,
      now: options.now,
    });
    const result = await withRlsTransaction(RLS_DEPS, async (tx) => {
      const db = tx.db as typeof Database;
      const vectorLiteral = `[${embedding.join(",")}]`;
      const rows = await db.select({
        documentId: assistantKnowledgeVectors.documentId,
        similarity: sql<number>`1 - (${assistantKnowledgeVectors.embedding} <=> ${vectorLiteral}::extensions.vector)`,
      }).from(assistantKnowledgeVectors)
        .where(and(
          eq(assistantKnowledgeVectors.documentVersion, ASSISTANT_KNOWLEDGE_VERSION),
          eq(assistantKnowledgeVectors.modelId, "text-embedding-3-small"),
          inArray(assistantKnowledgeVectors.documentId, allowedNow.map((document) => document.id)),
        ))
        .orderBy(sql`${assistantKnowledgeVectors.embedding} <=> ${vectorLiteral}::extensions.vector`)
        .limit(20);
      return rows;
    });
    const allowedIds = new Set(allowedNow.map((document) => document.id));
    const semanticIds = result.kind === "ok"
      ? result.value.filter((row) => allowedIds.has(row.documentId)).map((row) => row.documentId)
      : [];
    ranked = combineRanks(lexical, semanticIds, limit);
    retrieval = semanticIds.length ? "hybrid" : "lexical";
  } catch {
    // Any missing attestations, timeout, malformed vector, or database error
    // uses the existing lexical path. No query or provider body is logged.
  }

  return {
    version: ASSISTANT_KNOWLEDGE_VERSION,
    retrieval,
    sources: ranked.map((document) => ({ title: document.sourceLabel, excerpt: document.text, href: routeFor(document), sourceType: "knowledge" as const })),
    snippets: ranked.map((document) => document.text),
  };
}

import { check, customType, index, pgSchema, primaryKey, text, timestamp } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

const aiInternal = pgSchema("ai_internal");
const vector1536 = customType<{ data: string }>({
  dataType() { return "extensions.vector(1536)"; },
});

export const assistantKnowledgeVectors = aiInternal.table("assistant_knowledge_vectors", {
  documentId: text("document_id").notNull(),
  documentVersion: text("document_version").notNull(),
  audience: text("audience").notNull(),
  requiredCapabilities: text("required_capabilities").array().notNull().default([]),
  modelId: text("model_id").notNull(),
  indexedAt: timestamp("indexed_at", { withTimezone: true }).notNull().defaultNow(),
  embedding: vector1536("embedding").notNull(),
}, (table) => ({
  pk: primaryKey({ name: "assistant_knowledge_vectors_pkey", columns: [table.documentId, table.documentVersion, table.modelId] }),
  documentVersionIdx: index("assistant_knowledge_vectors_document_version_idx").on(table.documentId, table.documentVersion),
  documentIdValid: check("assistant_knowledge_vectors_document_id_valid", sql`${table.documentId} ~ '^[a-z0-9][a-z0-9-]{1,99}$'`),
  versionValid: check("assistant_knowledge_vectors_version_valid", sql`length(btrim(${table.documentVersion})) BETWEEN 1 AND 100`),
  audienceValid: check("assistant_knowledge_vectors_audience_valid", sql`${table.audience} IN ('all', 'internal')`),
  capabilitiesBounded: check("assistant_knowledge_vectors_capabilities_bounded", sql`cardinality(${table.requiredCapabilities}) <= 10 AND NOT ('reporting.party_read' = ANY(${table.requiredCapabilities}))`),
  modelValid: check("assistant_knowledge_vectors_model_valid", sql`${table.modelId} = 'text-embedding-3-small'`),
}));

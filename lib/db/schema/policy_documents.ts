// Immutable legal/privacy/AI document versions and append-only user records.
// Canonical contract: specs/01-core-data-model/design.md, 2026-12-16.
import {
  check,
  foreignKey,
  index,
  pgTable,
  primaryKey,
  timestamp,
  unique,
  uuid,
  varchar,
  text,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { userProfiles } from "./rbac";

export type PolicyDocumentType = "terms" | "privacy_notice" | "ai_disclosure";
export type PolicyAcceptanceAction = "accepted" | "acknowledged" | "consented";
export type PolicyAcceptanceContext = "invitation_setup" | "ai_first_use";

export const policyDocumentVersions = pgTable("policy_document_versions", {
  id: uuid("id").primaryKey().defaultRandom(),
  documentType: varchar("document_type", { length: 30 }).$type<PolicyDocumentType>().notNull(),
  requiredAction: varchar("required_action", { length: 20 }).$type<PolicyAcceptanceAction>().notNull(),
  version: varchar("version", { length: 100 }).notNull(),
  effectiveAt: timestamp("effective_at", { withTimezone: true }).notNull(),
  contentMarkdown: text("content_markdown").notNull(),
  contentSourceUrl: text("content_source_url"),
  contentSha256: varchar("content_sha256", { length: 64 }).notNull(),
  publishedAt: timestamp("published_at", { withTimezone: true }).notNull().defaultNow(),
  publishedBy: uuid("published_by").references(() => userProfiles.id, { onDelete: "restrict" }),
}, (table) => ({
  typeVersion: unique("policy_document_versions_type_version_unique").on(table.documentType, table.version),
  idType: unique("policy_document_versions_id_type_unique").on(table.id, table.documentType),
  publishedLookup: index("policy_document_versions_published_idx").on(table.documentType, table.publishedAt),
  typeValid: check("policy_document_versions_type_valid", sql`${table.documentType} IN ('terms', 'privacy_notice', 'ai_disclosure')`),
  requiredActionValid: check("policy_document_versions_required_action_valid", sql`(${table.documentType} = 'terms' AND ${table.requiredAction} = 'accepted') OR (${table.documentType} IN ('privacy_notice', 'ai_disclosure') AND ${table.requiredAction} IN ('acknowledged', 'consented'))`),
  versionValid: check("policy_document_versions_version_valid", sql`length(btrim(${table.version})) > 0`),
  contentValid: check("policy_document_versions_content_valid", sql`length(btrim(${table.contentMarkdown})) > 0`),
  hashValid: check("policy_document_versions_hash_valid", sql`${table.contentSha256} ~ '^[0-9a-f]{64}$'`),
  urlValid: check("policy_document_versions_source_url_safe", sql`${table.contentSourceUrl} IS NULL OR ${table.contentSourceUrl} ~ '^https://' OR ${table.contentSourceUrl} ~ '^/[^/]'`),
}));

export const policyDocumentCurrentVersions = pgTable("policy_document_current_versions", {
  documentType: varchar("document_type", { length: 30 }).$type<PolicyDocumentType>().notNull(),
  policyDocumentVersionId: uuid("policy_document_version_id").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  pk: primaryKey({ name: "policy_document_current_versions_pkey", columns: [table.documentType] }),
  versionUnique: unique("policy_document_current_versions_version_unique").on(table.policyDocumentVersionId),
  typeValid: check("policy_document_current_versions_type_valid", sql`${table.documentType} IN ('terms', 'privacy_notice', 'ai_disclosure')`),
  typeMatchesVersion: foreignKey({
    name: "policy_document_current_versions_type_fk",
    columns: [table.policyDocumentVersionId, table.documentType],
    foreignColumns: [policyDocumentVersions.id, policyDocumentVersions.documentType],
  }).onDelete("restrict"),
}));

export const userPolicyAcceptances = pgTable("user_policy_acceptances", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => userProfiles.id, { onDelete: "restrict" }),
  policyDocumentVersionId: uuid("policy_document_version_id").notNull()
    .references(() => policyDocumentVersions.id, { onDelete: "restrict" }),
  action: varchar("action", { length: 20 }).$type<PolicyAcceptanceAction>().notNull(),
  context: varchar("context", { length: 30 }).$type<PolicyAcceptanceContext>().notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  oncePerVersionAndContext: unique("user_policy_acceptances_once_per_version_context")
    .on(table.userId, table.policyDocumentVersionId, table.context),
  userCreatedLookup: index("user_policy_acceptances_user_created_idx").on(table.userId, table.acceptedAt),
  versionLookup: index("user_policy_acceptances_version_idx").on(table.policyDocumentVersionId),
  actionValid: check("user_policy_acceptances_action_valid", sql`${table.action} IN ('accepted', 'acknowledged', 'consented')`),
  contextValid: check("user_policy_acceptances_context_valid", sql`${table.context} IN ('invitation_setup', 'ai_first_use')`),
}));

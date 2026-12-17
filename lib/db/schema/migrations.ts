// One-time workbook migration staging and provenance.
// Canonical inventory remains in lots, lot_location_balances, and
// inventory_transactions; these tables are not an alternate stock ledger.
import { pgTable, uuid, varchar, text, date, timestamp, jsonb, integer, index, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { flowTypeEnum } from "./enums";

export const migrationBatches = pgTable("migration_batches", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationName: varchar("organization_name", { length: 255 }).notNull(),
  flowType: flowTypeEnum("flow_type").notNull(),
  profileKey: varchar("profile_key", { length: 100 }).notNull(),
  openingDate: date("opening_date").notNull(),
  sourceFileName: varchar("source_file_name", { length: 255 }).notNull(),
  sourceFileHash: varchar("source_file_hash", { length: 128 }).notNull(),
  sourceFileUrl: text("source_file_url"),
  status: varchar("status", { length: 30 }).notNull().default("uploaded"),
  uploadedByUserId: uuid("uploaded_by_user_id").notNull(),
  approvedByUserId: uuid("approved_by_user_id"),
  committedAt: timestamp("committed_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => ({
  sourceHashIdx: index("migration_batches_source_hash_idx").on(table.sourceFileHash),
  statusIdx: index("migration_batches_status_idx").on(table.status),
}));

export const migrationSourceRows = pgTable("migration_source_rows", {
  id: uuid("id").primaryKey().defaultRandom(),
  batchId: uuid("batch_id").references(() => migrationBatches.id, { onDelete: "cascade" }).notNull(),
  sheetName: varchar("sheet_name", { length: 255 }).notNull(),
  sourceRowNumber: integer("source_row_number").notNull(),
  rowKey: varchar("row_key", { length: 255 }),
  phase: varchar("phase", { length: 40 }).notNull(),
  status: varchar("status", { length: 30 }).notNull().default("staged"),
  rawData: jsonb("raw_data").notNull(),
  normalizedData: jsonb("normalized_data"),
  validationErrors: jsonb("validation_errors"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  batchSheetRowIdx: index("migration_source_rows_batch_sheet_row_idx").on(table.batchId, table.sheetName, table.sourceRowNumber),
  batchPhaseIdx: index("migration_source_rows_batch_phase_idx").on(table.batchId, table.phase),
}));

export const migrationExceptions = pgTable("migration_exceptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  batchId: uuid("batch_id").references(() => migrationBatches.id, { onDelete: "cascade" }).notNull(),
  sourceRowId: uuid("source_row_id").references(() => migrationSourceRows.id, { onDelete: "cascade" }),
  severity: varchar("severity", { length: 20 }).notNull(),
  code: varchar("code", { length: 80 }).notNull(),
  message: text("message").notNull(),
  resolutionStatus: varchar("resolution_status", { length: 30 }).notNull().default("open"),
  resolutionCategory: varchar("resolution_category", { length: 80 }),
  resolutionNote: text("resolution_note"),
  resolvedByUserId: uuid("resolved_by_user_id"),
  resolvedAt: timestamp("resolved_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  batchStatusIdx: index("migration_exceptions_batch_status_idx").on(table.batchId, table.resolutionStatus),
}));

export const migrationPalletizationCommits = pgTable("migration_palletization_commits", {
  id: uuid("id").primaryKey().defaultRandom(),
  batchId: uuid("batch_id").references(() => migrationBatches.id).notNull().unique(),
  clientRequestId: uuid("client_request_id").notNull().unique(),
  palletIds: jsonb("pallet_ids").$type<string[]>().notNull(),
  result: jsonb("result").$type<Record<string, unknown>>().notNull(),
  committedByUserId: uuid("committed_by_user_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const aiImportSuggestions = pgTable("ai_import_suggestions", {
  id: uuid("id").primaryKey().defaultRandom(),
  sourceType: varchar("source_type", { length: 30 }).notNull(),
  sourceRecordId: varchar("source_record_id", { length: 255 }).notNull(),
  batchId: uuid("batch_id").references(() => migrationBatches.id, { onDelete: "cascade" }),
  sourceRowId: uuid("source_row_id").references(() => migrationSourceRows.id, { onDelete: "cascade" }),
  sourceRowRef: jsonb("source_row_ref").$type<Record<string, unknown>>().notNull().default({}),
  requestedByUserId: uuid("requested_by_user_id").notNull(),
  suggestionType: varchar("suggestion_type", { length: 40 }).notNull(),
  targetKey: varchar("target_key", { length: 255 }).notNull(),
  candidateIds: jsonb("candidate_ids").$type<string[]>().notNull().default([]),
  suggestedValue: jsonb("suggested_value").$type<unknown>().notNull(),
  safeExplanation: varchar("safe_explanation", { length: 1200 }).notNull().default(""),
  modelId: varchar("model_id", { length: 255 }).notNull(),
  providerId: varchar("provider_id", { length: 100 }).notNull().default("openrouter"),
  schemaVersion: varchar("schema_version", { length: 100 }).notNull(),
  providerRequestId: varchar("provider_request_id", { length: 255 }),
  decisionStatus: varchar("decision_status", { length: 20 }).notNull().default("pending"),
  decidedByUserId: uuid("decided_by_user_id"),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  decisionNote: varchar("decision_note", { length: 1200 }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  sourceIdx: index("ai_import_suggestions_source_idx").on(table.sourceType, table.sourceRecordId, table.createdAt),
  batchStatusIdx: index("ai_import_suggestions_batch_status_idx").on(table.batchId, table.decisionStatus, table.createdAt),
  sourceRowIdx: index("ai_import_suggestions_source_row_idx").on(table.sourceRowId, table.createdAt),
  typeCheck: check("ai_import_suggestions_type_check", sql`${table.suggestionType} IN ('sheet_mapping', 'column_mapping', 'exception_explanation', 'identity_match', 'field_value')`),
  decisionCheck: check("ai_import_suggestions_decision_check", sql`${table.decisionStatus} IN ('pending', 'accepted', 'rejected')`),
  decisionActorCheck: check("ai_import_suggestions_decision_actor_check", sql`(${table.decisionStatus} = 'pending' AND ${table.decidedByUserId} IS NULL AND ${table.decidedAt} IS NULL) OR (${table.decisionStatus} IN ('accepted', 'rejected') AND ${table.decidedByUserId} IS NOT NULL AND ${table.decidedAt} IS NOT NULL)`),
  sourceCheck: check("ai_import_suggestions_source_check", sql`(${table.sourceType} = 'ubot_migration' AND ${table.batchId} IS NOT NULL) OR (${table.sourceType} <> 'ubot_migration' AND ${table.batchId} IS NULL)`),
}));

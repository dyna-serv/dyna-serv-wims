// One-time workbook migration staging and provenance.
// Canonical inventory remains in lots, lot_location_balances, and
// inventory_transactions; these tables are not an alternate stock ledger.
import {
  pgTable,
  boolean,
  uuid,
  varchar,
  text,
  date,
  timestamp,
  jsonb,
  integer,
  index,
  check,
  uniqueIndex,
  unique,
  foreignKey,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { flowTypeEnum } from "./enums";
import { parties } from "./parties";
import { items } from "./items";
import { locations } from "./locations";

export const migrationBatches = pgTable(
  "migration_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationName: varchar("organization_name", { length: 255 }),
    flowType: flowTypeEnum("flow_type"),
    profileKey: varchar("profile_key", { length: 100 }).notNull(),
    importType: varchar("import_type", { length: 30 }).notNull().default("mixed"),
    openingDate: date("opening_date"),
    sourceFileName: varchar("source_file_name", { length: 255 }).notNull(),
    sourceFileHash: varchar("source_file_hash", { length: 128 }).notNull(),
    sourceFileUrl: text("source_file_url"),
    status: varchar("status", { length: 30 }).notNull().default("uploaded"),
    uploadedByUserId: uuid("uploaded_by_user_id").notNull(),
    approvedByUserId: uuid("approved_by_user_id"),
    committedAt: timestamp("committed_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => ({
    sourceHashIdx: index("migration_batches_source_hash_idx").on(
      table.sourceFileHash,
    ),
    typedSourceProfileUnique: uniqueIndex("migration_batches_typed_source_profile_unique")
      .on(table.sourceFileHash, table.profileKey, table.importType)
      .where(sql`${table.importType} <> 'mixed'`),
    statusIdx: index("migration_batches_status_idx").on(table.status),
    importTypeCheck: check("migration_batches_import_type_check", sql`${table.importType} IN ('organizations', 'items', 'incoming', 'outgoing', 'opening_inventory', 'mixed')`),
  }),
);

export const migrationSheetScopes = pgTable(
  "migration_sheet_scopes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    batchId: uuid("batch_id")
      .references(() => migrationBatches.id, { onDelete: "cascade" })
      .notNull(),
    organizationPartyId: uuid("organization_party_id")
      .references(() => parties.id),
    flowType: flowTypeEnum("flow_type"),
    importType: varchar("import_type", { length: 30 }).notNull().default("mixed"),
    profileKey: varchar("profile_key", { length: 100 }).notNull(),
    profileVersion: varchar("profile_version", { length: 40 })
      .notNull()
      .default("1"),
    profileRole: varchar("profile_role", { length: 60 }).notNull(),
    sheetNames: text("sheet_names").array().notNull(),
    headerRowNumber: integer("header_row_number"),
    dataStartRowNumber: integer("data_start_row_number"),
    dataEndRowNumber: integer("data_end_row_number"),
    headerStructure: text("header_structure").array(),
    saveMappingTemplate: boolean("save_mapping_template").notNull().default(false),
    columnMappings: jsonb("column_mappings").notNull().default([]),
    dateBoundaryStrategy: varchar("date_boundary_strategy", {
      length: 30,
    }).notNull(),
    boundaryStartDate: date("boundary_start_date"),
    boundaryEndDate: date("boundary_end_date"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    batchIdx: index("migration_sheet_scopes_batch_idx").on(table.batchId),
    partyIdx: index("migration_sheet_scopes_party_idx").on(
      table.organizationPartyId,
    ),
    savedTemplateIdx: index("migration_sheet_scopes_saved_template_idx")
      .on(table.importType, table.organizationPartyId, table.flowType)
      .where(sql`${table.saveMappingTemplate} = true`),
    importTypeCheck: check("migration_sheet_scopes_import_type_check", sql`${table.importType} IN ('organizations', 'items', 'incoming', 'outgoing', 'opening_inventory', 'mixed')`),
    organizationImportScopeCheck: check("migration_sheet_scopes_organization_import_scope_check", sql`${table.importType} <> 'organizations' OR (${table.profileRole} IN ('master_data', 'archive_only') AND ${table.organizationPartyId} IS NULL AND ${table.flowType} IS NULL)`),
    organizationAndModelRequiredForOtherImportsCheck: check("migration_sheet_scopes_organization_model_required_check", sql`${table.importType} = 'organizations' OR (${table.organizationPartyId} IS NOT NULL AND ${table.flowType} IS NOT NULL)`),
    selectedSourceRowsCheck: check("migration_sheet_scopes_selected_source_rows_check", sql`(${table.headerRowNumber} IS NULL OR ${table.headerRowNumber} > 0) AND (${table.dataStartRowNumber} IS NULL OR ${table.dataStartRowNumber} > COALESCE(${table.headerRowNumber}, 0)) AND (${table.dataEndRowNumber} IS NULL OR ${table.dataEndRowNumber} >= COALESCE(${table.dataStartRowNumber}, ${table.headerRowNumber}, 1))`),
    savedMappingTemplateStructureCheck: check("migration_sheet_scopes_saved_mapping_template_structure_check", sql`NOT ${table.saveMappingTemplate} OR (${table.headerStructure} IS NOT NULL AND cardinality(${table.headerStructure}) > 0 AND jsonb_typeof(${table.columnMappings}) = 'array')`),
    boundaryCheck: check(
      "migration_sheet_scopes_boundary_check",
      sql`(${table.dateBoundaryStrategy} = 'evidence_only' AND ${table.boundaryStartDate} IS NULL AND ${table.boundaryEndDate} IS NULL) OR (${table.dateBoundaryStrategy} = 'replay_interval' AND ${table.boundaryStartDate} IS NOT NULL AND ${table.boundaryEndDate} IS NOT NULL AND ${table.boundaryStartDate} <= ${table.boundaryEndDate}) OR (${table.dateBoundaryStrategy} = 'snapshot_then_movements' AND ${table.boundaryStartDate} IS NOT NULL AND ${table.boundaryEndDate} IS NULL)`,
    ),
  }),
);

export const migrationSourceRows = pgTable(
  "migration_source_rows",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    batchId: uuid("batch_id")
      .references(() => migrationBatches.id, { onDelete: "cascade" })
      .notNull(),
    scopeId: uuid("scope_id").references(() => migrationSheetScopes.id, {
      onDelete: "restrict",
    }),
    sheetName: varchar("sheet_name", { length: 255 }).notNull(),
    sourceRowNumber: integer("source_row_number").notNull(),
    rowKey: varchar("row_key", { length: 255 }),
    phase: varchar("phase", { length: 40 }).notNull(),
    status: varchar("status", { length: 30 }).notNull().default("staged"),
    rawData: jsonb("raw_data").notNull(),
    normalizedData: jsonb("normalized_data"),
    validationErrors: jsonb("validation_errors"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    batchSheetRowIdx: index("migration_source_rows_batch_sheet_row_idx").on(
      table.batchId,
      table.sheetName,
      table.sourceRowNumber,
    ),
    batchPhaseIdx: index("migration_source_rows_batch_phase_idx").on(
      table.batchId,
      table.phase,
    ),
    stableIdentityIdx: uniqueIndex(
      "migration_source_rows_stable_identity_unique",
    )
      .on(table.batchId, table.sheetName, table.rowKey)
      .where(sql`${table.rowKey} IS NOT NULL`),
    idBatchUnique: unique("migration_source_rows_id_batch_unique").on(
      table.id,
      table.batchId,
    ),
  }),
);

export const migrationExceptions = pgTable(
  "migration_exceptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    batchId: uuid("batch_id")
      .references(() => migrationBatches.id, { onDelete: "cascade" })
      .notNull(),
    sourceRowId: uuid("source_row_id").references(
      () => migrationSourceRows.id,
      { onDelete: "cascade" },
    ),
    severity: varchar("severity", { length: 20 }).notNull(),
    code: varchar("code", { length: 80 }).notNull(),
    message: text("message").notNull(),
    resolutionStatus: varchar("resolution_status", { length: 30 })
      .notNull()
      .default("open"),
    resolutionCategory: varchar("resolution_category", { length: 80 }),
    resolutionNote: text("resolution_note"),
    resolvedByUserId: uuid("resolved_by_user_id"),
    resolvedAt: timestamp("resolved_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => ({
    batchStatusIdx: index("migration_exceptions_batch_status_idx").on(
      table.batchId,
      table.resolutionStatus,
    ),
  }),
);

// Retained for the existing post-import palletization action on UBoT batches.
// The multi-organization opening-stock path uses the staged manifests below.
export const migrationPalletizationCommits = pgTable(
  "migration_palletization_commits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    batchId: uuid("batch_id")
      .references(() => migrationBatches.id)
      .notNull()
      .unique(),
    clientRequestId: uuid("client_request_id").notNull().unique(),
    palletIds: jsonb("pallet_ids").$type<string[]>().notNull(),
    result: jsonb("result").$type<Record<string, unknown>>().notNull(),
    committedByUserId: uuid("committed_by_user_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
);

export const migrationOpeningCounts = pgTable(
  "migration_opening_counts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    batchId: uuid("batch_id")
      .references(() => migrationBatches.id, { onDelete: "cascade" })
      .notNull(),
    sourceRowId: uuid("source_row_id")
      .references(() => migrationSourceRows.id, { onDelete: "restrict" })
      .notNull()
      .unique(),
    flowType: flowTypeEnum("flow_type").notNull(),
    itemId: uuid("item_id")
      .references(() => items.id, { onDelete: "restrict" })
      .notNull(),
    ownerPartyId: uuid("owner_party_id").references(() => parties.id, {
      onDelete: "restrict",
    }),
    lotNumber: varchar("lot_number", { length: 100 }).notNull(),
    sourceLocationId: uuid("source_location_id")
      .references(() => locations.id, { onDelete: "restrict" })
      .notNull(),
    bookQuantity: integer("book_quantity").notNull(),
    countedQuantity: integer("counted_quantity"),
    varianceResolutionNote: text("variance_resolution_note"),
    varianceResolvedByUserId: uuid("variance_resolved_by_user_id"),
    varianceResolvedAt: timestamp("variance_resolved_at", {
      withTimezone: true,
    }),
    spqSnapshot: integer("spq_snapshot").notNull(),
    countAttested: boolean("count_attested").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => ({
    batchIdx: index("migration_opening_counts_batch_idx").on(table.batchId),
    bookPositive: check(
      "migration_opening_counts_book_positive",
      sql`${table.bookQuantity} > 0`,
    ),
    countNonnegative: check(
      "migration_opening_counts_count_nonnegative",
      sql`${table.countedQuantity} IS NULL OR ${table.countedQuantity} >= 0`,
    ),
    spqPositive: check(
      "migration_opening_counts_spq_positive",
      sql`${table.spqSnapshot} > 0`,
    ),
    ownerRequiredForVmi: check(
      "migration_opening_counts_owner_required_for_vmi",
      sql`${table.flowType} <> 'vmi' OR ${table.ownerPartyId} IS NOT NULL`,
    ),
    attestedCountRequired: check(
      "migration_opening_counts_attested_check",
      sql`NOT ${table.countAttested} OR ${table.countedQuantity} IS NOT NULL`,
    ),
    varianceResolutionCheck: check(
      "migration_opening_counts_variance_resolution_check",
      sql`(${table.varianceResolutionNote} IS NULL AND ${table.varianceResolvedByUserId} IS NULL AND ${table.varianceResolvedAt} IS NULL) OR (length(btrim(${table.varianceResolutionNote})) > 0 AND ${table.varianceResolvedByUserId} IS NOT NULL AND ${table.varianceResolvedAt} IS NOT NULL)`,
    ),
    sourceBatchFk: foreignKey({
      name: "migration_opening_counts_source_batch_fk",
      columns: [table.sourceRowId, table.batchId],
      foreignColumns: [migrationSourceRows.id, migrationSourceRows.batchId],
    }).onDelete("restrict"),
  }),
);

export const migrationOpeningManifests = pgTable(
  "migration_opening_manifests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    batchId: uuid("batch_id")
      .references(() => migrationBatches.id, { onDelete: "cascade" })
      .notNull(),
    clientKey: uuid("client_key").notNull(),
    issuedPalletId: varchar("issued_pallet_id", { length: 40 }).notNull(),
    locationId: uuid("location_id")
      .references(() => locations.id, { onDelete: "restrict" })
      .notNull(),
    parentManifestId: uuid("parent_manifest_id").references(
      (): AnyPgColumn => migrationOpeningManifests.id,
      { onDelete: "restrict" },
    ),
    palletId: uuid("pallet_id"),
    locationVerifiedByUserId: uuid("location_verified_by_user_id"),
    locationVerifiedAt: timestamp("location_verified_at", {
      withTimezone: true,
    }),
    status: varchar("status", { length: 20 }).notNull().default("staged"),
    createdByUserId: uuid("created_by_user_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => ({
    clientKeyUnique: uniqueIndex(
      "migration_opening_manifests_batch_client_key_unique",
    ).on(table.batchId, table.clientKey),
    idBatchUnique: unique("migration_opening_manifests_id_batch_unique").on(
      table.id,
      table.batchId,
    ),
    issuedPalletUnique: uniqueIndex(
      "migration_opening_manifests_issued_pallet_id_unique",
    ).on(table.issuedPalletId),
    batchIdx: index("migration_opening_manifests_batch_idx").on(
      table.batchId,
      table.status,
    ),
    statusCheck: check(
      "migration_opening_manifests_status_check",
      sql`${table.status} IN ('staged', 'committed')`,
    ),
    locationVerificationCheck: check(
      "migration_opening_manifests_location_verification_check",
      sql`(${table.locationVerifiedAt} IS NULL AND ${table.locationVerifiedByUserId} IS NULL) OR (${table.locationVerifiedAt} IS NOT NULL AND ${table.locationVerifiedByUserId} IS NOT NULL)`,
    ),
  }),
);

export const migrationOpeningManifestContents = pgTable(
  "migration_opening_manifest_contents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    batchId: uuid("batch_id")
      .references(() => migrationBatches.id, { onDelete: "cascade" })
      .notNull(),
    manifestId: uuid("manifest_id")
      .references(() => migrationOpeningManifests.id, { onDelete: "cascade" })
      .notNull(),
    sourceRowId: uuid("source_row_id")
      .references(() => migrationSourceRows.id, { onDelete: "restrict" })
      .notNull(),
    quantity: integer("quantity").notNull(),
    cartonCount: integer("carton_count").notNull(),
    looseQuantity: integer("loose_quantity").notNull().default(0),
    spqSnapshot: integer("spq_snapshot").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => ({
    manifestSourceUnique: unique(
      "migration_opening_manifest_contents_unique",
    ).on(table.manifestId, table.sourceRowId),
    sourceBatchFk: foreignKey({
      name: "migration_opening_manifest_contents_source_batch_fk",
      columns: [table.sourceRowId, table.batchId],
      foreignColumns: [migrationSourceRows.id, migrationSourceRows.batchId],
    }).onDelete("restrict"),
    manifestBatchFk: foreignKey({
      name: "migration_opening_manifest_contents_manifest_batch_fk",
      columns: [table.manifestId, table.batchId],
      foreignColumns: [
        migrationOpeningManifests.id,
        migrationOpeningManifests.batchId,
      ],
    }).onDelete("cascade"),
    quantityPositive: check(
      "migration_opening_manifest_contents_quantity_positive",
      sql`${table.quantity} > 0`,
    ),
    cartonsPositive: check(
      "migration_opening_manifest_contents_cartons_positive",
      sql`${table.cartonCount} >= 0`,
    ),
    spqPositive: check(
      "migration_opening_manifest_contents_spq_positive",
      sql`${table.spqSnapshot} > 0`,
    ),
    quantityMatchesSpq: check(
      "migration_opening_manifest_contents_quantity_matches_spq",
      sql`${table.quantity} = ${table.cartonCount} * ${table.spqSnapshot} + ${table.looseQuantity}`,
    ),
  }),
);

export const aiImportSuggestions = pgTable(
  "ai_import_suggestions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceType: varchar("source_type", { length: 30 }).notNull(),
    sourceRecordId: varchar("source_record_id", { length: 255 }).notNull(),
    batchId: uuid("batch_id").references(() => migrationBatches.id, {
      onDelete: "cascade",
    }),
    sourceRowId: uuid("source_row_id").references(
      () => migrationSourceRows.id,
      { onDelete: "cascade" },
    ),
    sourceRowRef: jsonb("source_row_ref")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    requestedByUserId: uuid("requested_by_user_id").notNull(),
    suggestionType: varchar("suggestion_type", { length: 40 }).notNull(),
    targetKey: varchar("target_key", { length: 255 }).notNull(),
    candidateIds: jsonb("candidate_ids")
      .$type<string[]>()
      .notNull()
      .default([]),
    suggestedValue: jsonb("suggested_value").$type<unknown>().notNull(),
    safeExplanation: varchar("safe_explanation", { length: 1200 })
      .notNull()
      .default(""),
    modelId: varchar("model_id", { length: 255 }).notNull(),
    providerId: varchar("provider_id", { length: 100 })
      .notNull()
      .default("openrouter"),
    schemaVersion: varchar("schema_version", { length: 100 }).notNull(),
    providerRequestId: varchar("provider_request_id", { length: 255 }),
    decisionStatus: varchar("decision_status", { length: 20 })
      .notNull()
      .default("pending"),
    decidedByUserId: uuid("decided_by_user_id"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decisionNote: varchar("decision_note", { length: 1200 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => ({
    sourceIdx: index("ai_import_suggestions_source_idx").on(
      table.sourceType,
      table.sourceRecordId,
      table.createdAt,
    ),
    batchStatusIdx: index("ai_import_suggestions_batch_status_idx").on(
      table.batchId,
      table.decisionStatus,
      table.createdAt,
    ),
    sourceRowIdx: index("ai_import_suggestions_source_row_idx").on(
      table.sourceRowId,
      table.createdAt,
    ),
    typeCheck: check(
      "ai_import_suggestions_type_check",
      sql`${table.suggestionType} IN ('sheet_mapping', 'column_mapping', 'exception_explanation', 'identity_match', 'field_value')`,
    ),
    decisionCheck: check(
      "ai_import_suggestions_decision_check",
      sql`${table.decisionStatus} IN ('pending', 'accepted', 'rejected')`,
    ),
    decisionActorCheck: check(
      "ai_import_suggestions_decision_actor_check",
      sql`(${table.decisionStatus} = 'pending' AND ${table.decidedByUserId} IS NULL AND ${table.decidedAt} IS NULL) OR (${table.decisionStatus} IN ('accepted', 'rejected') AND ${table.decidedByUserId} IS NOT NULL AND ${table.decidedAt} IS NOT NULL)`,
    ),
    sourceCheck: check(
      "ai_import_suggestions_source_check",
      sql`(${table.sourceType} = 'ubot_migration' AND ${table.batchId} IS NOT NULL) OR (${table.sourceType} <> 'ubot_migration' AND ${table.batchId} IS NULL)`,
    ),
  }),
);

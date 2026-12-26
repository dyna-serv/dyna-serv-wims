import {
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { wrrDocuments, wrrItems } from "./wrr";
import { items } from "./items";
import { pallets } from "./pallets";
import { lots } from "./lots";
import { userProfiles } from "./rbac";
import { migrationBatches, migrationSourceRows } from "./migrations";

export const receivingPalletDrafts = pgTable(
  "receiving_pallet_drafts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    wrrId: uuid("wrr_id")
      .references(() => wrrDocuments.id)
      .notNull(),
    palletId: text("pallet_id").notNull(),
    status: text("status").notNull().default("staged"),
    externalReference: text("external_reference"),
    clientRequestId: uuid("client_request_id").notNull(),
    createdBy: uuid("created_by")
      .references(() => userProfiles.id)
      .notNull(),
    committedPalletUuid: uuid("committed_pallet_uuid").references(
      () => pallets.id,
    ),
    committedAt: timestamp("committed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    estimatedCbm: numeric("estimated_cbm", { precision: 10, scale: 4 }),
    estimatedWeightKg: numeric("estimated_weight_kg", {
      precision: 10,
      scale: 3,
    }),
    measuredLengthCm: numeric("measured_length_cm", {
      precision: 10,
      scale: 2,
    }),
    measuredWidthCm: numeric("measured_width_cm", { precision: 10, scale: 2 }),
    measuredHeightCm: numeric("measured_height_cm", {
      precision: 10,
      scale: 2,
    }),
    measuredWeightKg: numeric("measured_weight_kg", {
      precision: 10,
      scale: 3,
    }),
  },
  (table) => ({
    requestUnique: unique("receiving_pallet_drafts_request_unique").on(
      table.wrrId,
      table.clientRequestId,
    ),
    palletUnique: unique("receiving_pallet_drafts_pallet_id_unique").on(
      table.palletId,
    ),
    statusCheck: check(
      "receiving_pallet_drafts_status_check",
      sql`${table.status} in ('staged', 'committed', 'cancelled')`,
    ),
    statusIndex: index("receiving_pallet_drafts_wrr_status_idx").on(
      table.wrrId,
      table.status,
      table.createdAt,
    ),
  }),
);

export const receivingPalletDraftContents = pgTable(
  "receiving_pallet_draft_contents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    draftId: uuid("draft_id")
      .references(() => receivingPalletDrafts.id)
      .notNull(),
    wrrItemId: uuid("wrr_item_id").references(() => wrrItems.id),
    migrationBatchId: uuid("migration_batch_id").references(
      () => migrationBatches.id,
    ),
    migrationSourceRowId: uuid("migration_source_row_id").references(
      () => migrationSourceRows.id,
    ),
    itemId: uuid("item_id")
      .references(() => items.id)
      .notNull(),
    lotNumber: varchar("lot_number", { length: 100 }).notNull(),
    ipNumber: varchar("ip_number", { length: 100 }),
    cartonCount: integer("carton_count").notNull(),
    quantity: integer("quantity").notNull(),
    spqSnapshot: integer("spq_snapshot").notNull(),
    unitCbmSnapshot: numeric("unit_cbm_snapshot", { precision: 10, scale: 4 }),
    unitWeightKgSnapshot: numeric("unit_weight_kg_snapshot", {
      precision: 10,
      scale: 3,
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => ({
    uniqueLineLot: unique("receiving_pallet_draft_contents_unique").on(
      table.draftId,
      table.wrrItemId,
      table.lotNumber,
    ),
    lineIndex: index("receiving_pallet_draft_contents_line_idx").on(
      table.wrrItemId,
    ),
  }),
);

export const palletContents = pgTable(
  "pallet_contents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    palletId: uuid("pallet_id")
      .references(() => pallets.id)
      .notNull(),
    wrrItemId: uuid("wrr_item_id").references(() => wrrItems.id),
    migrationBatchId: uuid("migration_batch_id").references(
      () => migrationBatches.id,
    ),
    migrationSourceRowId: uuid("migration_source_row_id").references(
      () => migrationSourceRows.id,
    ),
    itemId: uuid("item_id")
      .references(() => items.id)
      .notNull(),
    lotId: uuid("lot_id")
      .references(() => lots.id)
      .notNull(),
    cartonCount: integer("carton_count").notNull(),
    quantity: integer("quantity").notNull(),
    remainingCartonCount: integer("remaining_carton_count").notNull().default(0),
    remainingQuantity: integer("remaining_quantity").notNull().default(0),
    spqSnapshot: integer("spq_snapshot").notNull(),
    unitCbmSnapshot: numeric("unit_cbm_snapshot", { precision: 10, scale: 4 }),
    unitWeightKgSnapshot: numeric("unit_weight_kg_snapshot", {
      precision: 10,
      scale: 3,
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => ({
    uniqueLineLot: unique("pallet_contents_pallet_line_lot_unique").on(
      table.palletId,
      table.wrrItemId,
      table.lotId,
    ),
    provenanceRequired: check(
      "pallet_contents_provenance_required",
      sql`(${table.wrrItemId} IS NOT NULL AND ${table.migrationBatchId} IS NULL AND ${table.migrationSourceRowId} IS NULL) OR (${table.wrrItemId} IS NULL AND ${table.migrationBatchId} IS NOT NULL AND ${table.migrationSourceRowId} IS NOT NULL)`,
    ),
  }),
);

export const receivingPalletCommits = pgTable(
  "receiving_pallet_commits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    draftId: uuid("draft_id")
      .references(() => receivingPalletDrafts.id)
      .notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    result: jsonb("result").$type<Record<string, unknown>>().notNull(),
    committedBy: uuid("committed_by")
      .references(() => userProfiles.id)
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => ({
    draftUnique: unique("receiving_pallet_commits_draft_unique").on(
      table.draftId,
    ),
    keyUnique: unique("receiving_pallet_commits_key_unique").on(
      table.idempotencyKey,
    ),
  }),
);

export const receivingPalletDraftSplits = pgTable(
  "receiving_pallet_draft_splits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    parentDraftId: uuid("parent_draft_id")
      .references(() => receivingPalletDrafts.id)
      .notNull(),
    firstChildDraftId: uuid("first_child_draft_id")
      .references(() => receivingPalletDrafts.id)
      .notNull(),
    secondChildDraftId: uuid("second_child_draft_id")
      .references(() => receivingPalletDrafts.id)
      .notNull(),
    requestId: uuid("request_id").notNull(),
    splitBy: uuid("split_by")
      .references(() => userProfiles.id)
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => ({
    parentUnique: unique("receiving_pallet_draft_splits_parent_unique").on(
      table.parentDraftId,
    ),
    requestUnique: unique("receiving_pallet_draft_splits_request_unique").on(
      table.requestId,
    ),
  }),
);

export const receivingPalletDraftReleases = pgTable(
  "receiving_pallet_draft_releases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    draftId: uuid("draft_id")
      .references(() => receivingPalletDrafts.id)
      .notNull(),
    releasedBy: uuid("released_by")
      .references(() => userProfiles.id)
      .notNull(),
    releasedAt: timestamp("released_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => ({
    draftUnique: unique("receiving_pallet_draft_releases_draft_unique").on(
      table.draftId,
    ),
  }),
);

export const palletEvents = pgTable(
  "pallet_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    palletId: uuid("pallet_id")
      .references(() => pallets.id)
      .notNull(),
    eventType: text("event_type").notNull(),
    eventData: jsonb("event_data")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    actorUserId: uuid("actor_user_id")
      .references(() => userProfiles.id)
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => ({
    palletTimeline: index("pallet_events_pallet_idx").on(
      table.palletId,
      table.createdAt,
    ),
  }),
);

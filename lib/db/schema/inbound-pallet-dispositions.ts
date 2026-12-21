import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { inspectionCases, inspectionDispositions } from "./transfers";
import { pallets } from "./pallets";
import { palletContents } from "./mixed_pallet_receiving";
import { palletLocationAllocations } from "./pallet_allocations";
import { locations } from "./locations";
import { lots } from "./lots";
import { parties } from "./parties";
import { userProfiles } from "./rbac";

/** Immutable source slices for an inbound case that can cover several pallets. */
export const inspectionCasePalletHolds = pgTable(
  "inspection_case_pallet_holds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    inspectionCaseId: uuid("inspection_case_id").references(() => inspectionCases.id, { onDelete: "restrict" }).notNull(),
    palletId: uuid("pallet_id").references(() => pallets.id, { onDelete: "restrict" }).notNull(),
    palletContentId: uuid("pallet_content_id").references(() => palletContents.id, { onDelete: "restrict" }).notNull(),
    inspectionLocationId: uuid("inspection_location_id").references(() => locations.id, { onDelete: "restrict" }).notNull(),
    sourceAllocationId: uuid("source_allocation_id").references(() => palletLocationAllocations.id, { onDelete: "restrict" }),
    lotId: uuid("lot_id").references(() => lots.id, { onDelete: "restrict" }).notNull(),
    cartonCount: integer("carton_count").notNull(),
    quantity: integer("quantity").notNull(),
    spqSnapshot: integer("spq_snapshot").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    sourceSliceUnique: unique("inspection_case_pallet_holds_source_unique").on(
      table.inspectionCaseId,
      table.palletContentId,
      table.inspectionLocationId,
    ),
    caseIdx: index("inspection_case_pallet_holds_case_idx").on(table.inspectionCaseId),
    palletIdx: index("inspection_case_pallet_holds_pallet_idx").on(table.palletId, table.inspectionLocationId),
    quantityConserved: check("inspection_case_pallet_holds_quantity_conserved", sql`${table.cartonCount} > 0 AND ${table.spqSnapshot} > 0 AND ${table.quantity} = ${table.cartonCount} * ${table.spqSnapshot}`),
  }),
);

/** Successful command receipts only; each command and its inventory effects commit together. */
export const inboundPalletDispositionCommands = pgTable(
  "inbound_pallet_disposition_commands",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    inspectionCaseId: uuid("inspection_case_id").references(() => inspectionCases.id, { onDelete: "restrict" }).notNull(),
    idempotencyKey: uuid("idempotency_key").notNull(),
    payloadFingerprint: text("payload_fingerprint").notNull(),
    requestPayload: jsonb("request_payload").$type<Record<string, unknown>>().notNull(),
    expectedCaseVersion: integer("expected_case_version").notNull(),
    actorUserId: uuid("actor_user_id").references(() => userProfiles.id, { onDelete: "restrict" }).notNull(),
    terminal: boolean("terminal").notNull(),
    result: jsonb("result").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    caseKeyUnique: unique("inbound_pallet_disposition_commands_case_key_unique").on(table.inspectionCaseId, table.idempotencyKey),
    terminalCaseUnique: uniqueIndex("inbound_pallet_disposition_commands_terminal_case_unique").on(table.inspectionCaseId).where(sql`${table.terminal}`),
    caseCreatedIdx: index("inbound_pallet_disposition_commands_case_created_idx").on(table.inspectionCaseId, table.createdAt),
    versionNonnegative: check("inbound_pallet_disposition_commands_version_nonnegative", sql`${table.expectedCaseVersion} >= 0`),
    fingerprintValid: check("inbound_pallet_disposition_commands_fingerprint_check", sql`${table.payloadFingerprint} ~ '^[0-9a-f]{64}$'`),
  }),
);

/** Append-only physical outcome detail; never a balance ledger. */
export const inboundPalletDispositionMovements = pgTable(
  "inbound_pallet_disposition_movements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    commandId: uuid("command_id").references(() => inboundPalletDispositionCommands.id, { onDelete: "restrict" }).notNull(),
    outcomeLineKey: text("outcome_line_key").notNull(),
    inspectionDispositionId: uuid("inspection_disposition_id").references(() => inspectionDispositions.id, { onDelete: "restrict" }).notNull(),
    inspectionCaseId: uuid("inspection_case_id").references(() => inspectionCases.id, { onDelete: "restrict" }).notNull(),
    sourceHoldId: uuid("source_hold_id").references(() => inspectionCasePalletHolds.id, { onDelete: "restrict" }).notNull(),
    sourcePalletId: uuid("source_pallet_id").references(() => pallets.id, { onDelete: "restrict" }).notNull(),
    sourcePalletContentId: uuid("source_pallet_content_id").references(() => palletContents.id, { onDelete: "restrict" }).notNull(),
    sourceAllocationId: uuid("source_allocation_id").references(() => palletLocationAllocations.id, { onDelete: "restrict" }),
    sourceLocationId: uuid("source_location_id").references(() => locations.id, { onDelete: "restrict" }).notNull(),
    lotId: uuid("lot_id").references(() => lots.id, { onDelete: "restrict" }).notNull(),
    outcomeType: text("outcome_type").notNull(),
    destinationPalletId: uuid("destination_pallet_id").references(() => pallets.id, { onDelete: "restrict" }),
    destinationPalletContentId: uuid("destination_pallet_content_id").references(() => palletContents.id, { onDelete: "restrict" }),
    destinationLocationId: uuid("destination_location_id").references(() => locations.id, { onDelete: "restrict" }),
    recipientPartyId: uuid("recipient_party_id").references(() => parties.id, { onDelete: "restrict" }),
    cartonCount: integer("carton_count").notNull(),
    quantity: integer("quantity").notNull(),
    spqSnapshot: integer("spq_snapshot").notNull(),
    inventoryTransactionId: uuid("inventory_transaction_id").notNull(),
    reason: text("reason"),
    physicalAttestedByUserId: uuid("physical_attested_by_user_id").references(() => userProfiles.id, { onDelete: "restrict" }),
    physicalAttestedAt: timestamp("physical_attested_at", { withTimezone: true }),
    writeOffConfirmedByUserId: uuid("write_off_confirmed_by_user_id").references(() => userProfiles.id, { onDelete: "restrict" }),
    writeOffConfirmedAt: timestamp("write_off_confirmed_at", { withTimezone: true }),
    actorUserId: uuid("actor_user_id").references(() => userProfiles.id, { onDelete: "restrict" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    commandLineUnique: unique("inbound_pallet_disposition_movements_command_line_unique").on(table.commandId, table.outcomeLineKey),
    transactionUnique: unique("inbound_pallet_disposition_movements_transaction_unique").on(table.inventoryTransactionId),
    caseCreatedIdx: index("inbound_pallet_disposition_movements_case_created_idx").on(table.inspectionCaseId, table.createdAt),
    sourceIdx: index("inbound_pallet_disposition_movements_source_idx").on(table.sourceHoldId, table.createdAt),
    quantityConserved: check("inbound_pallet_disposition_movements_quantity_conserved", sql`${table.cartonCount} > 0 AND ${table.spqSnapshot} > 0 AND ${table.quantity} = ${table.cartonCount} * ${table.spqSnapshot}`),
    outcomeValid: check("inbound_pallet_disposition_movements_outcome_check", sql`${table.outcomeType} IN ('store','return_to_party','write_off')`),
  }),
);

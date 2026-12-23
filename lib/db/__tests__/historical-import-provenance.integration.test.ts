import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "postgres";
import { applyMigrations, connect, findMigration, hasLiveDb, migrationsThrough, resetDatabase } from "./helpers/real-postgres";

const migration = () => findMigration(/^0158_historical_import_provenance\.sql$/, "Spec 24 R1/R4/R6 multi-scope historical import provenance");
const importTypesMigration = () => findMigration(/^0161_data_migration_import_types\.sql$/, "Spec 24 selected import types and parentless Organization scopes");
const rowSelectionMigration = () => findMigration(/^0162_migration_sheet_row_selection\.sql$/, "Spec 24 worksheet header and row bounds");
const archiveScopeMigration = () => findMigration(/^0163_allow_organization_archive_scopes\.sql$/, "Spec 24 Organization workbook reference sheets");
const mappingTemplateMigration = () => findMigration(/^0164_migration_mapping_templates\.sql$/, "Spec 24 migration header-row selection and saved mapping templates");
const typedSourceUniquenessMigration = () => findMigration(/^0165_unique_typed_migration_source\.sql$/, "Spec 24 duplicate typed-source staging guard");

describe("Spec 24 R1/R4/R6 multi-scope historical import provenance", () => {
  it("includes the approved 0158 schema migration", () => {
    expect(migration()).toBe("0158_historical_import_provenance.sql");
  });
  it("includes the approved 0161 migration-type contract", () => {
    expect(importTypesMigration()).toBe("0161_data_migration_import_types.sql");
  });
  it("includes the approved 0162 worksheet row-selection contract", () => {
    expect(rowSelectionMigration()).toBe("0162_migration_sheet_row_selection.sql");
  });
  it("includes the approved 0163 Organization archive-scope contract", () => {
    expect(archiveScopeMigration()).toBe("0163_allow_organization_archive_scopes.sql");
  });
  it("includes the approved 0164 mapping-template contract", () => {
    expect(mappingTemplateMigration()).toBe("0164_migration_mapping_templates.sql");
  });
  it("includes the approved 0165 typed-source uniqueness contract", () => {
    expect(typedSourceUniquenessMigration()).toBe("0165_unique_typed_migration_source.sql");
  });
});

describe.skipIf(!hasLiveDb)("Spec 24 import type scope integrity (real disposable Postgres)", () => {
  let sql: Sql;

  beforeAll(async () => {
    sql = connect();
    const file = typedSourceUniquenessMigration();
    await resetDatabase(sql);
    await applyMigrations(sql, migrationsThrough(file));
  }, 180_000);

  afterAll(async () => { await sql?.end({ timeout: 5 }); });

  it("retains the mixed default and permits only Organization master scopes without a parent organization", async () => {
    const batchId = "11111111-1111-4111-8111-111111111111";
    await sql`INSERT INTO public.migration_batches (id, profile_key, source_file_name, source_file_hash, uploaded_by_user_id)
      VALUES (${batchId}, 'generic-mapped-v1', 'organizations.csv', 'spec24-organization-import-fixture', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')`;
    const batch = await sql`SELECT import_type FROM public.migration_batches WHERE id = ${batchId}`;
    expect(batch[0]?.import_type).toBe("mixed");

    await sql`UPDATE public.migration_batches SET import_type = 'organizations' WHERE id = ${batchId}`;
    await sql`INSERT INTO public.migration_sheet_scopes
      (batch_id, organization_party_id, flow_type, import_type, profile_key, profile_role, sheet_names, header_row_number, data_start_row_number, data_end_row_number, header_structure, save_mapping_template, column_mappings, date_boundary_strategy)
      VALUES (${batchId}, NULL, NULL, 'organizations', 'generic-mapped-v1', 'master_data', ARRAY['Clients'], 1, 2, 10, ARRAY['Org Code', 'Org Name', 'Type'], true, '[]'::jsonb, 'evidence_only')`;
    await sql`INSERT INTO public.migration_sheet_scopes
      (batch_id, organization_party_id, flow_type, import_type, profile_key, profile_role, sheet_names, date_boundary_strategy)
      VALUES (${batchId}, NULL, NULL, 'organizations', 'generic-mapped-v1', 'archive_only', ARRAY['Notes'], 'evidence_only')`;
    const scope = await sql`SELECT organization_party_id, flow_type, import_type, profile_role, save_mapping_template FROM public.migration_sheet_scopes WHERE batch_id = ${batchId} ORDER BY profile_role`;
    expect(scope[0]?.organization_party_id).toBeNull();
    expect(scope[0]?.flow_type).toBeNull();
    expect(scope[0]?.import_type).toBe("organizations");
    expect(scope[0]?.profile_role).toBe("archive_only");
    expect(scope[1]?.save_mapping_template).toBe(true);
    await expect(sql`INSERT INTO public.migration_sheet_scopes
      (batch_id, organization_party_id, flow_type, import_type, profile_key, profile_role, sheet_names, save_mapping_template, date_boundary_strategy)
      VALUES (${batchId}, NULL, NULL, 'organizations', 'generic-mapped-v1', 'master_data', ARRAY['Other Clients'], true, 'evidence_only')`).rejects.toThrow();
    await expect(sql`UPDATE public.migration_batches SET import_type = 'items' WHERE id = ${batchId}`).rejects.toThrow();
  });

  it("rejects null organization scopes for non-Organization imports and mismatched batch scope types", async () => {
    const batchId = "22222222-2222-4222-8222-222222222222";
    await sql`INSERT INTO public.migration_batches (id, profile_key, source_file_name, source_file_hash, uploaded_by_user_id, import_type)
      VALUES (${batchId}, 'generic-mapped-v1', 'items.csv', 'spec24-item-import-fixture', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'items')`;
    await expect(sql`INSERT INTO public.migration_sheet_scopes
      (batch_id, organization_party_id, flow_type, import_type, profile_key, profile_role, sheet_names, date_boundary_strategy)
      VALUES (${batchId}, NULL, 'vmi', 'items', 'generic-mapped-v1', 'master_data', ARRAY['Items'], 'evidence_only')`).rejects.toThrow();
    await expect(sql`INSERT INTO public.migration_sheet_scopes
      (batch_id, organization_party_id, flow_type, import_type, profile_key, profile_role, sheet_names, date_boundary_strategy)
      VALUES (${batchId}, NULL, 'vmi', 'organizations', 'generic-mapped-v1', 'master_data', ARRAY['Clients'], 'evidence_only')`).rejects.toThrow();
  });

  it("rejects staging the same typed source and profile twice", async () => {
    const sourceHash = "spec24-duplicate-typed-source-fixture";
    await sql`INSERT INTO public.migration_batches
      (id, profile_key, source_file_name, source_file_hash, uploaded_by_user_id, import_type)
      VALUES ('33333333-3333-4333-8333-333333333333', 'generic-mapped-v1', 'incoming.csv', ${sourceHash}, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'incoming')`;
    await expect(sql`INSERT INTO public.migration_batches
      (id, profile_key, source_file_name, source_file_hash, uploaded_by_user_id, import_type)
      VALUES ('44444444-4444-4444-8444-444444444444', 'generic-mapped-v1', 'incoming-copy.csv', ${sourceHash}, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'incoming')`).rejects.toThrow();
  });
});

describe.skipIf(!hasLiveDb)("historical import provenance and scope RLS (real disposable Postgres)", () => {
  let sql: Sql;

  beforeAll(async () => {
    sql = connect();
    const file = migration();
    await resetDatabase(sql);
    await applyMigrations(sql, migrationsThrough(file));
  }, 180_000);

  afterAll(async () => { await sql?.end({ timeout: 5 }); });

  it("persists confirmed organization/model/profile/date scope per sheet group", async () => {
    const tables = await sql`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'migration_sheet_scopes'`;
    expect(tables).toHaveLength(1);

    const columns = await sql`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'migration_sheet_scopes'`;
    const names = new Set(columns.map((row) => row.column_name));
    for (const required of ["batch_id", "organization_party_id", "flow_type", "profile_key", "profile_version", "profile_role", "sheet_names", "column_mappings", "date_boundary_strategy", "boundary_start_date", "boundary_end_date"]) {
      expect(names.has(required), `migration_sheet_scopes.${required}`).toBe(true);
    }

    const sourceScopeFk = await sql`
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'migration_source_rows'
        AND column_name = 'scope_id'`;
    expect(sourceScopeFk).toHaveLength(1);
  });

  it("records historical origin and separate importer/source performer without weakening live transactions", async () => {
    const columns = await sql`
      SELECT column_name, is_nullable FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'inventory_transactions'`;
    const byName = new Map(columns.map((row) => [row.column_name, row.is_nullable]));
    for (const name of ["origin_type", "migration_batch_id", "migration_source_row_id", "recorded_by_user_id", "source_performer_status", "counterparty_party_id", "affects_current_stock", "occurred_at"]) {
      expect(byName.has(name), `inventory_transactions.${name}`).toBe(true);
    }
    expect(byName.has("source_performer_text"), "raw source performer remains in admin-only staged evidence").toBe(false);
    expect(byName.get("performed_by_user_id")).toBe("YES");

    const guards = await sql`
      SELECT pg_get_constraintdef(c.oid) AS definition
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = 'public' AND t.relname = 'inventory_transactions' AND c.contype = 'c'`;
    const guardText = guards.map((row) => String(row.definition)).join(" ").toLowerCase();
    expect(guardText).toContain("performed_by_user_id");
    expect(guardText).toContain("historical_import");
  });

  it("keeps raw historical source actor data behind global migration authorization", async () => {
    const policies = await sql`
      SELECT policyname, roles, qual, with_check
      FROM pg_policies WHERE schemaname = 'public'
        AND tablename IN ('migration_sheet_scopes', 'migration_source_rows', 'migration_batches', 'inventory_transactions')`;
    expect(policies.length).toBeGreaterThan(0);
    const policyText = policies.map((row) => `${row.qual ?? ""} ${row.with_check ?? ""}`).join(" ").toLowerCase();
    expect(policyText).toContain("has_permission");
    expect(policyText).toContain("parties");
    expect(policyText).toContain("manage");
    expect(policies.some((row) => row.policyname === "inventory_transactions_historical_import_insert")).toBe(true);

    const forced = await sql`
      SELECT c.relname, c.relforcerowsecurity
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname IN ('migration_sheet_scopes', 'migration_source_rows')`;
    expect(forced).toHaveLength(2);
    expect(forced.every((row) => row.relforcerowsecurity)).toBe(true);

    const stableIdentity = await sql`
      SELECT indexname, indexdef FROM pg_indexes
      WHERE schemaname = 'public' AND indexname = 'migration_source_rows_stable_identity_unique'`;
    expect(stableIdentity).toHaveLength(1);
  });
});

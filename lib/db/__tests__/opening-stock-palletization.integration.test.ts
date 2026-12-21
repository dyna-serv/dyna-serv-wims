import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "postgres";
import {
  allMigrations,
  applyMigrations,
  connect,
  findMigration,
  hasLiveDb,
  MIGRATIONS_DIR,
  resetDatabase,
} from "./helpers/real-postgres";

const migration = () =>
  findMigration(
    /^0159_opening_stock_palletization\.sql$/,
    "Spec 24 approved opening-stock Palletize workflow",
  );

describe("Spec 24 opening-stock Palletize migration", () => {
  it("declares staged counts, physical manifests, source provenance, RLS, and transactional stock links", () => {
    const file = migration();
    const text = readFileSync(
      path.join(MIGRATIONS_DIR, file),
      "utf8",
    ).toLowerCase();
    for (const name of [
      "migration_opening_counts",
      "migration_opening_manifests",
      "migration_opening_manifest_contents",
      "migration_source_row_id",
      "lot_location_balances",
      "inventory_transactions",
    ])
      expect(text).toContain(name);
    expect(text).toContain("migration_opening_manifest_quantity_matches_spq");
    expect(text).toContain("loose_quantity");
    expect(text).toContain(
      "inventory_transactions_historical_source_location_unique",
    );
    expect(text).toContain("pallet_contents_integrity_guard");
    expect(text).toContain("has_permission");
    const action = readFileSync(
      path.join(process.cwd(), "lib/actions/opening-stock-palletization.ts"),
      "utf8",
    ).toLowerCase();
    for (const name of [
      "palletization: \"pending\"",
      "status='staged'",
      "buildopeningpallets",
      "opening_pallets_built",
      "previousidbykey",
      "opening_migration_committed",
      "pallet_events",
      "audit_log",
      "lot_location_balances",
      "inventory_transactions",
    ])
      expect(action).toContain(name);
  });
});

describe.skipIf(!hasLiveDb)(
  "opening-stock Palletize schema (real disposable Postgres)",
  () => {
    let sql: Sql;
    beforeAll(async () => {
      sql = connect();
      const file = migration();
      await resetDatabase(sql);
      await applyMigrations(
        sql,
        allMigrations().filter((entry) => entry <= file),
      );
    }, 180_000);
    afterAll(async () => {
      await sql?.end({ timeout: 5 });
    });

    it("applies the staging schema, source constraints, pallet provenance and admin RLS", async () => {
      const tables =
        await sql`SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('migration_opening_counts','migration_opening_manifests','migration_opening_manifest_contents')`;
      expect(tables).toHaveLength(3);
      const constraints =
        await sql`SELECT conname FROM pg_constraint WHERE conname IN ('migration_opening_counts_owner_check','migration_opening_manifest_quantity_matches_spq','pallets_migration_has_no_wrr','pallet_contents_provenance_required')`;
      expect(constraints).toHaveLength(4);
      const policies =
        await sql`SELECT tablename,policyname FROM pg_policies WHERE schemaname='public' AND tablename IN ('migration_opening_counts','migration_opening_manifests','migration_opening_manifest_contents')`;
      expect(policies).toHaveLength(3);
      const forced =
        await sql`SELECT relname,relforcerowsecurity FROM pg_class JOIN pg_namespace ON pg_namespace.oid=pg_class.relnamespace WHERE nspname='public' AND relname IN ('migration_opening_counts','migration_opening_manifests','migration_opening_manifest_contents')`;
      expect(forced).toHaveLength(3);
      expect(forced.every((row) => row.relforcerowsecurity)).toBe(true);
    });
  },
);

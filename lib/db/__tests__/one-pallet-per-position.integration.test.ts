// Real-Postgres verification for the one-active-pallet-per-position constraint
// (supabase/migrations/0080_one_pallet_per_position.sql; pallets is 0079_pallets.sql).
//
// Traceability:
//   specs/23-carton-level-traceability/amendment-one-pallet-per-position.md
//     R-PP-1  at most one active pallet per storage position, enforced by a
//             database unique constraint on the pallet-to-position link for
//             ACTIVE pallets
//     R-PP-5  a split cannot put two child pallets into one position
//     R-PP-6  occupancy is 0 or 1
//   specs/01-core-data-model/design.md "Reconciled schema changes (2026-12-10)" item 4
//
// The constraint needs the pallets table, so pallets (0079) is applied first.
// Migrations are still located by NAME and the pallets file is forced ahead of
// the constraint file, so a future renumbering does not break this suite.
//
// Extended 2026-12-10 (coordinator brief): S4 the rule applies to STORAGE
// positions only (rcv and hold locations may hold several active pallets), and
// a pallet cannot be placed in an inactive location (B3).
//
// ASSUMED NAMES: table pallets; columns pallet_id, item_id, lot_number, lot_id,
// carton_count, status, location_id (nullable FK to locations.id = the
// pallet-to-position link). Active status = 'active'; terminal statuses that free
// the position = 'released', 'consumed' (reached by transition: inserting a
// non-active pallet is rejected, and a terminal pallet can never become active).
//
// Requires TEST_DATABASE_URL (disposable Postgres). Skipped otherwise.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "postgres";
import {
  replayMigrations,
  applyMigrations,
  connect,
  findMigration,
  hasLiveDb,
  insertPallet,
  resetDatabase,
  seedAuthUsers,
  seedPalletFixtures,
  type PalletFixtures,
} from "./helpers/real-postgres";

// A rejection only counts when the rule fired, not when the column/relation is missing.
const REAL = /^(?!.*does not exist)/s;

describe.skipIf(!hasLiveDb)("one pallet per position (real Postgres)", () => {
  let sql: Sql;
  let fx: PalletFixtures;
  const loc: Record<string, string> = {};

  async function newLocation(label: string): Promise<string> {
    const [r] = await sql`
      INSERT INTO locations (zone, label, max_cbm_capacity) VALUES ('storage', ${label}, 2) RETURNING id`;
    return r.id as string;
  }

  function newPallet(locationId: string | null, status = "active") {
    return insertPallet(fx, { location_id: locationId, status }, sql);
  }

  beforeAll(async () => {
    sql = connect();
    await resetDatabase(sql);

    const palletsFile = findMigration(/_pallets\.sql$/, "pallets table");
    const constraintFile = findMigration(/_one_pallet_per_position\.sql$/, "one pallet per position constraint");

    // Everything else first (sorted), then pallets, then the constraint, so
    // either numbering of 0079/0080 works.
    const rest = replayMigrations().filter((f) => f !== palletsFile && f !== constraintFile);
    const beforePallets = rest.filter((f) => f < palletsFile && f < constraintFile);
    const after = rest.filter((f) => !beforePallets.includes(f));
    await applyMigrations(sql, [...beforePallets, palletsFile, constraintFile, ...after]);

    const [p2] = await sql`INSERT INTO parties (code, name) VALUES ('PP-OTHER', 'Other Party') RETURNING id`;
    await seedAuthUsers(sql, p2.id as string);
    fx = await seedPalletFixtures(sql, p2.id as string);
    for (const k of ["P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8"]) {
      loc[k] = await newLocation(`Pos ${k}`);
    }
  }, 120_000);

  afterAll(async () => {
    await sql?.end({ timeout: 5 });
  });

  it("R-PP-1: the constraint is a UNIQUE, partial index on pallets.location_id restricted to active pallets", async () => {
    const rows = await sql`
      SELECT i.indisunique, pg_get_expr(i.indpred, i.indrelid) AS predicate,
             array_agg(a.attname ORDER BY k.ord) AS cols
      FROM pg_index i
      JOIN pg_class t ON t.oid = i.indrelid
      JOIN LATERAL unnest(i.indkey) WITH ORDINALITY AS k(attnum, ord) ON true
      JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.attnum
      WHERE t.relname = 'pallets' AND i.indisunique AND i.indpred IS NOT NULL
      GROUP BY i.indexrelid, i.indisunique, i.indpred, i.indrelid`;
    const match = rows.filter((r) => (r.cols as string[]).join(",") === "location_id");
    expect(match.length).toBeGreaterThanOrEqual(1);
    expect(String(match[0].predicate)).toMatch(/status/);
  });

  it("R-PP-1: a second active pallet into the same position is rejected by the database", async () => {
    await newPallet(loc.P1);
    await expect(newPallet(loc.P1)).rejects.toThrow(/duplicate key|unique/i);
  });

  it("R-PP-1 / R-PP-6: active pallets in different positions are fine (occupancy is 0 or 1 per position)", async () => {
    await newPallet(loc.P2);
    await newPallet(loc.P3);
    const occ = await sql`
      SELECT location_id, count(*)::int AS n FROM pallets
      WHERE status = 'active' AND location_id IN (${loc.P2}, ${loc.P3}) GROUP BY location_id`;
    expect(occ.map((r) => r.n)).toEqual([1, 1]);
  });

  it("R-PP-1: pallets with no position yet (location_id NULL) never conflict with each other", async () => {
    await newPallet(null);
    await newPallet(null);
  });

  it("R-PP-1: a released pallet frees its position for another active pallet", async () => {
    const [a] = await newPallet(loc.P4);
    await expect(newPallet(loc.P4)).rejects.toThrow(/duplicate key|unique/i);
    await sql`UPDATE pallets SET status = 'released' WHERE id = ${a.id}`;
    await expect(newPallet(loc.P4)).resolves.toBeDefined();
  });

  it("R-PP-1 / R-PP-5: a consumed pallet (for example a split parent) frees its position", async () => {
    const [a] = await newPallet(loc.P5);
    await sql`UPDATE pallets SET status = 'consumed' WHERE id = ${a.id}`;
    await expect(newPallet(loc.P5)).resolves.toBeDefined();
  });

  it("R-PP-1: released and consumed pallets are history; several can share one position row", async () => {
    await newPallet(loc.P6, "released");
    await newPallet(loc.P6, "released");
    await newPallet(loc.P6, "consumed");
    await expect(newPallet(loc.P6)).resolves.toBeDefined(); // exactly one active may coexist with history
  });

  it("R-PP-1: moving an active pallet to another position frees the old one and occupies the new one", async () => {
    const [a] = await newPallet(loc.P7);
    // old position is occupied
    await expect(newPallet(loc.P7)).rejects.toThrow(/duplicate key|unique/i);
    await sql`UPDATE pallets SET location_id = ${loc.P8} WHERE id = ${a.id}`;
    // old position now free
    await expect(newPallet(loc.P7)).resolves.toBeDefined();
    // new position now occupied
    await expect(newPallet(loc.P8)).rejects.toThrow(/duplicate key|unique/i);
  });

  it("R-PP-1 / R-PP-5: moving an active pallet onto an occupied position is rejected", async () => {
    const x = await newLocation("Move Src");
    const y = await newLocation("Move Dst");
    const [a] = await newPallet(x);
    await newPallet(y);
    await expect(sql`UPDATE pallets SET location_id = ${y} WHERE id = ${a.id}`).rejects.toThrow(
      /duplicate key|unique/i,
    );
  });

  it("R-PP-5: two child pallets of one split cannot be placed in the same position", async () => {
    const parentLoc = await newLocation("Split Parent Pos");
    const target = await newLocation("Split Child Pos");
    const [parent] = await newPallet(parentLoc);
    const mkChild = (_n: number) =>
      insertPallet(fx, { location_id: target, parent_pallet_id: parent.id as string, carton_count: 5 }, sql);
    await mkChild(1);
    await expect(mkChild(2)).rejects.toThrow(/duplicate key|unique/i);
  });

  it("S4: two active pallets MAY share an rcv location and MAY share a hold location (staging areas are not storage positions)", async () => {
    for (const zone of ["rcv", "hold"]) {
      const [l] = await sql`INSERT INTO locations (zone) VALUES (${zone}) RETURNING id`;
      await newPallet(l.id as string);
      await expect(newPallet(l.id as string), `${zone} second pallet`).resolves.toBeDefined();
      await expect(newPallet(l.id as string), `${zone} third pallet`).resolves.toBeDefined();
    }
  });

  it("S4: moving a second active pallet into an occupied rcv or hold location is allowed", async () => {
    for (const zone of ["rcv", "hold"]) {
      const [l] = await sql`INSERT INTO locations (zone) VALUES (${zone}) RETURNING id`;
      await newPallet(l.id as string);
      const [mover] = await newPallet(null);
      await expect(sql`UPDATE pallets SET location_id = ${l.id} WHERE id = ${mover.id}`).resolves.toBeDefined();
    }
  });

  it("S4: two active pallets in one STORAGE location are still rejected", async () => {
    const l = await newLocation("S4 Storage Pos");
    await newPallet(l);
    await expect(newPallet(l)).rejects.toThrow(/duplicate key|unique/i);
  });

  it("S4 / B3: a pallet cannot be placed in an inactive location (insert or move), in any zone", async () => {
    const [s] = await sql`INSERT INTO locations (zone, label, max_cbm_capacity, is_active) VALUES ('storage', 'S4 Inactive Storage', 1, false) RETURNING id`;
    const [r] = await sql`INSERT INTO locations (zone, is_active) VALUES ('rcv', false) RETURNING id`;
    for (const id of [s.id as string, r.id as string]) {
      await expect(newPallet(id)).rejects.toThrow(REAL);
      const [p] = await newPallet(null);
      await expect(sql`UPDATE pallets SET location_id = ${id} WHERE id = ${p.id}`).rejects.toThrow(REAL);
    }
  });
});

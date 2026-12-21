// Real-Postgres verification for the locations free-label / pick_sequence
// migration (planned file: 0078_location_free_label_and_pick_sequence.sql).
//
// Traceability:
//   specs/00-steering/receiving-lot-groups-and-location-customisation-amendment.md
//     §3.2 (migration contract)
//     R-LG-10  label free text, trimmed, 1-100 chars, unique, case-insensitive
//     R-LG-11  rack/level/position are optional tags, not validated, not the label
//     R-LG-14  rcv/hold rows keep no label and no capacity
//     R-LG-15  pick_sequence is an explicit stored value; backfilled from the
//              current numeric-aware rack -> level -> position order
//   specs/01-core-data-model/design.md "Reconciled schema changes (2026-12-10)" item 2
//
// Strategy: apply every migration BEFORE the target, seed legacy
// Rack+Level-Position locations, apply the target, assert on real rows.
// The target is located by name (/^0078_/), so a missing file fails RED with an
// explicit message.
//
// Requires TEST_DATABASE_URL (disposable Postgres). Skipped otherwise.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "postgres";
import {
  migrationsBefore,
  applyMigrations,
  connect,
  findMigration,
  hasLiveDb,
  resetDatabase,
} from "./helpers/real-postgres";

describe.skipIf(!hasLiveDb)("0078_location_free_label_and_pick_sequence (real Postgres)", () => {
  let sql: Sql;
  type LegacyRow = { id: string; rack: string; level: string; position: string; label: string; cbm: number };
  let legacy: LegacyRow[] = [];
  let legacyById: Record<string, LegacyRow> = {};
  let legacyLabelId = "";
  const legacyIds: Record<string, string> = {};

  beforeAll(async () => {
    sql = connect();
    await resetDatabase(sql);

    const target = findMigration(/^0078_location_free_label_and_pick_sequence\.sql$/, "locations free label + pick_sequence");
    await applyMigrations(
      sql,
      migrationsBefore(target),
    );

    // ---- LEGACY rows ----
    // The pre-0078 chain already seeds the real Rack+Level-Position grid
    // (migrations 0057/0062). Snapshot it; the target must preserve it.
    legacy = (
      await sql`SELECT id, rack, level, position, label, max_cbm_capacity::float8 AS cbm
                FROM locations WHERE zone = 'storage'`
    ).map((r) => ({ ...r })) as unknown as LegacyRow[];
    expect(legacy.length).toBeGreaterThan(100);
    legacyById = Object.fromEntries(legacy.map((r) => [r.id, r]));
    legacyLabelId = legacy.find((r) => r.label === "A1-02")!.id;
    const [rcv] = await sql`
      INSERT INTO locations (zone, max_cbm_capacity) VALUES ('rcv', NULL) RETURNING id`;
    legacyIds.rcv = rcv.id as string;
    const [hold] = await sql`
      INSERT INTO locations (zone, max_cbm_capacity) VALUES ('hold', NULL) RETURNING id`;
    legacyIds.hold = hold.id as string;

    await applyMigrations(sql, [target]);
  }, 120_000);

  afterAll(async () => {
    await sql?.end({ timeout: 5 });
  });

  // ---------------------------------------------------------------- backfill
  it("R-LG-11 / §3.2: every legacy rack, level, position, label, capacity and ID is preserved; the legacy label stays as the label", async () => {
    const rows = await sql`SELECT id, rack, level, position, label, max_cbm_capacity::float8 AS cbm FROM locations WHERE id = ANY(${legacy.map((l) => l.id)})`;
    expect(rows).toHaveLength(legacy.length);
    for (const r of rows) {
      expect({ rack: r.rack, level: r.level, position: r.position, label: r.label, cbm: r.cbm }).toEqual({
        rack: legacyById[r.id as string].rack,
        level: legacyById[r.id as string].level,
        position: legacyById[r.id as string].position,
        label: legacyById[r.id as string].label,
        cbm: legacyById[r.id as string].cbm,
      });
    }
  });

  it("R-LG-14: RCV and Hold rows still store no label and no capacity after migration", async () => {
    const rows = await sql`SELECT zone, label, max_cbm_capacity FROM locations WHERE zone IN ('rcv','hold')`;
    expect(rows).toHaveLength(2);
    for (const r of rows) {
      expect(r.label).toBeNull();
      expect(r.max_cbm_capacity).toBeNull();
    }
  });

  it("R-LG-15 / §3.2 step 3: pick_sequence is backfilled for every legacy storage row in numeric-aware rack -> level -> position order", async () => {
    const rows = await sql`
      SELECT id, label, pick_sequence FROM locations WHERE id = ANY(${legacy.map((l) => l.id)})`;
    expect(rows.every((r) => r.pick_sequence !== null)).toBe(true);

    const expected = [...legacy].sort(
      (x, y) =>
        x.rack.localeCompare(y.rack) ||
        Number(x.level) - Number(y.level) ||
        Number(x.position) - Number(y.position),
    );
    const actual = [...rows]
      .sort((x, y) => Number(x.pick_sequence) - Number(y.pick_sequence))
      .map((r) => r.id as string);
    expect(actual).toEqual(expected.map((r) => r.id));

    // strictly increasing, so existing allocation order is unambiguous
    const seqs = rows.map((r) => Number(r.pick_sequence));
    expect(new Set(seqs).size).toBe(seqs.length);
  });

  it("R-LG-15: pick_sequence is an integer column and is nullable (rcv/hold rows have none; new rows may omit it)", async () => {
    const [col] = await sql`
      SELECT data_type, is_nullable FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'locations' AND column_name = 'pick_sequence'`;
    expect(col).toBeDefined();
    expect(col.data_type).toBe("integer");
    expect(col.is_nullable).toBe("YES");

    const nonStorage = await sql`SELECT pick_sequence FROM locations WHERE zone IN ('rcv','hold')`;
    expect(nonStorage.every((r) => r.pick_sequence === null)).toBe(true);

    const [added] = await sql`
      INSERT INTO locations (zone, label, max_cbm_capacity) VALUES ('storage', 'No Sequence Yet', 1) RETURNING pick_sequence`;
    expect(added.pick_sequence).toBeNull();
  });

  it("R-LG-15: an explicit pick_sequence value is stored as given", async () => {
    const [r] = await sql`
      INSERT INTO locations (zone, label, max_cbm_capacity, pick_sequence)
      VALUES ('storage', 'Explicit Seq', 1, 9000) RETURNING pick_sequence`;
    expect(r.pick_sequence).toBe(9000);
  });

  // ---------------------------------------------------------------- free label
  it("R-LG-10 / R-LG-11: accepts a free-text label with no rack/level/position and with arbitrary tags", async () => {
    const [a] = await sql`
      INSERT INTO locations (zone, label, max_cbm_capacity) VALUES ('storage', 'Dock Door 7 / Mezzanine', 2.5) RETURNING id, rack, level, position`;
    expect(a.rack).toBeNull();
    expect(a.level).toBeNull();
    expect(a.position).toBeNull();

    // Tags are NOT validated against the retired A-I / 1-4 / 01-30 ranges and are NOT part of the label.
    const [b] = await sql`
      INSERT INTO locations (zone, rack, level, position, label, max_cbm_capacity)
      VALUES ('storage', 'ZZ', '99', 'north', 'Overflow Bay', 1) RETURNING label, rack, level, position`;
    expect(b).toMatchObject({ label: "Overflow Bay", rack: "ZZ", level: "99", position: "north" });
  });

  it("R-LG-10: rejects an exact duplicate label", async () => {
    await sql`INSERT INTO locations (zone, label, max_cbm_capacity) VALUES ('storage', 'Dup Exact', 1)`;
    await expect(
      sql`INSERT INTO locations (zone, label, max_cbm_capacity) VALUES ('storage', 'Dup Exact', 1)`,
    ).rejects.toThrow(/duplicate key|unique/i);
  });

  it("R-LG-10: rejects a label that differs only by case (case-insensitive unique)", async () => {
    await sql`INSERT INTO locations (zone, label, max_cbm_capacity) VALUES ('storage', 'Cold Room 1', 1)`;
    await expect(
      sql`INSERT INTO locations (zone, label, max_cbm_capacity) VALUES ('storage', 'COLD ROOM 1', 1)`,
    ).rejects.toThrow(/duplicate key|unique/i);
    await expect(
      sql`INSERT INTO locations (zone, label, max_cbm_capacity) VALUES ('storage', 'cold room 1', 1)`,
    ).rejects.toThrow(/duplicate key|unique/i);
  });

  it("R-LG-10: a legacy label also collides case-insensitively with a new one (a1-02 vs A1-02)", async () => {
    await expect(
      sql`INSERT INTO locations (zone, label, max_cbm_capacity) VALUES ('storage', 'a1-02', 1)`,
    ).rejects.toThrow(/duplicate key|unique/i);
  });

  it("R-LG-10: case-insensitivity is enforced by a unique index on lower(label); the exact-label unique index is kept", async () => {
    const idx = await sql`
      SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'locations'`;
    const defs = idx.map((r) => String(r.indexdef).toLowerCase());
    expect(defs.some((d) => d.includes("unique") && /lower\(\(?label/.test(d))).toBe(true);

    const exact = await sql`
      SELECT 1 FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
      WHERE t.relname = 'locations' AND c.conname = 'locations_label_unique'`;
    const exactIdx = defs.some((d) => d.includes("unique") && /\(label\)/.test(d));
    expect(exact.length > 0 || exactIdx).toBe(true);
  });

  it("R-LG-10: rejects an empty, whitespace-only or over-100-character label on a storage row", async () => {
    const ins = (label: string) =>
      sql`INSERT INTO locations (zone, label, max_cbm_capacity) VALUES ('storage', ${label}, 1)`;
    await expect(ins("")).rejects.toThrow(/check|violates/i);
    await expect(ins("   ")).rejects.toThrow(/check|violates/i);
    await expect(ins("x".repeat(101))).rejects.toThrow(/too long|value too long/i);
    // boundary: exactly 100 is fine
    await expect(ins("y".repeat(100))).resolves.toBeDefined();
  });

  // ---------------------------------------------------------------- zone contract
  it("R-LG-14 / §3.2 step 1: a storage row requires a positive max_cbm_capacity", async () => {
    await expect(
      sql`INSERT INTO locations (zone, label, max_cbm_capacity) VALUES ('storage', 'Cap Null', NULL)`,
    ).rejects.toThrow(/check|violates/i);
    await expect(
      sql`INSERT INTO locations (zone, label, max_cbm_capacity) VALUES ('storage', 'Cap Zero', 0)`,
    ).rejects.toThrow(/check|violates/i);
    await expect(
      sql`INSERT INTO locations (zone, label, max_cbm_capacity) VALUES ('storage', 'Cap Neg', -1)`,
    ).rejects.toThrow(/check|violates/i);
  });

  it("R-LG-14 / §3.2 step 1: a storage row requires a label", async () => {
    await expect(
      sql`INSERT INTO locations (zone, label, max_cbm_capacity) VALUES ('storage', NULL, 1)`,
    ).rejects.toThrow(/check|violates|null value/i);
  });

  it("R-LG-14 / §3.2 step 1: rcv and hold rows reject a label or a capacity", async () => {
    await expect(
      sql`INSERT INTO locations (zone, label, max_cbm_capacity) VALUES ('rcv', 'Receiving Dock', NULL)`,
    ).rejects.toThrow(/check|violates/i);
    await expect(
      sql`INSERT INTO locations (zone, label, max_cbm_capacity) VALUES ('hold', NULL, 5)`,
    ).rejects.toThrow(/check|violates/i);
  });

  it("R-LG-14: zone values other than storage/rcv/hold are still rejected", async () => {
    await expect(
      sql`INSERT INTO locations (zone, label, max_cbm_capacity) VALUES ('staging', 'Odd Zone', 1)`,
    ).rejects.toThrow(/check|violates/i);
  });

  it("R-LG-11 / §3.2 step 1: the Rack+Level-Position label-format clause is gone from every locations check constraint", async () => {
    const defs = await sql`
      SELECT pg_get_constraintdef(c.oid) AS def FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      WHERE t.relname = 'locations' AND c.contype = 'c'`;
    for (const d of defs) {
      expect(String(d.def)).not.toMatch(/rack\s*\)?::text\s*\|\|/i);
      expect(String(d.def)).not.toMatch(/\[A-I\]/);
    }
  });

  it("R-LG-11: an existing legacy row can be relabelled freely (label is editable, not derived from rack/level/position)", async () => {
    await sql`UPDATE locations SET label = 'Fast Pick Aisle 1' WHERE id = ${legacyLabelId}`;
    const [r] = await sql`SELECT label, rack, level, position FROM locations WHERE id = ${legacyLabelId}`;
    expect(r).toMatchObject({ label: "Fast Pick Aisle 1", rack: "A", level: "1", position: "02" });
  });

  // ---------------------------------------------------------------- dimensions
  it("§3.2 step 4 / §9.1: length_cm, width_cm, height_cm exist, are numeric and nullable; capacity stays the only enforced limit", async () => {
    const cols = await sql`
      SELECT column_name, data_type, is_nullable FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'locations'
        AND column_name IN ('length_cm','width_cm','height_cm')`;
    expect(cols.map((c) => c.column_name).sort()).toEqual(["height_cm", "length_cm", "width_cm"]);
    for (const c of cols) {
      expect(c.data_type).toBe("numeric");
      expect(c.is_nullable).toBe("YES");
    }
    const [r] = await sql`
      INSERT INTO locations (zone, label, max_cbm_capacity, length_cm, width_cm, height_cm)
      VALUES ('storage', 'Measured Bay', 1.2, 120, 100, 150) RETURNING length_cm::float8 AS l, width_cm::float8 AS w, height_cm::float8 AS h`;
    expect(r).toMatchObject({ l: 120, w: 100, h: 150 });
    // dimensions are optional and do not derive or constrain capacity (§9.1)
    const [r2] = await sql`
      INSERT INTO locations (zone, label, max_cbm_capacity, length_cm, width_cm, height_cm)
      VALUES ('storage', 'Mismatch Ok', 99, 10, 10, 10) RETURNING max_cbm_capacity::float8 AS cbm`;
    expect(r2.cbm).toBe(99);
  });
});

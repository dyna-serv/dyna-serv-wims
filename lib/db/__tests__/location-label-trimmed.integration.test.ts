// Real-Postgres checks for 0088_location_label_trimmed.sql.
//
// Requirement covered: R-LG-10, specs/00-steering/
//   receiving-lot-groups-and-location-customisation-amendment.md
//   ("accept a label as free text after trimming, 1-100 characters, unique
//   within the warehouse, case-insensitive").
// The control-character rule is checked as part of R-LG-10 (a label with an
// embedded newline or tab is not a trimmed single-line label); it was asked
// for by the coordinator as optional and is a separate constraint.
//
// Three chains: the clean repo chain; a chain with untrimmed / control-char
// legacy labels (must not be rewritten; constraints stay NOT VALID; trimmed
// unique index added); a chain whose legacy labels collide once trimmed (no
// index, NOTICE). Requires TEST_DATABASE_URL.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "postgres";
import { attempt, hasLiveDb } from "./helpers/real-postgres";
import { applyTarget, openChain, type Chain } from "./helpers/phase1-followups";

const PATTERN = /^\d{4}_location_label_trimmed\.sql$/;
const NBSP = " ";

const insertLabel = (label: string) =>
  `INSERT INTO locations (zone, label, max_cbm_capacity, is_active) VALUES ('storage', ${quote(label)}, 2, true)`;
const quote = (s: string) => `E'${s.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n").replace(/\t/g, "\\t").replace(/\r/g, "\\r")}'`;

async function validated(sql: Sql) {
  const rows = await sql`SELECT conname, convalidated FROM pg_constraint
    WHERE conrelid = 'public.locations'::regclass AND conname IN ('locations_label_trimmed', 'locations_label_no_control_chars')`;
  return Object.fromEntries(rows.map((r) => [r.conname as string, r.convalidated as boolean]));
}

describe.skipIf(!hasLiveDb)("0088_location_label_trimmed (real Postgres)", () => {
  describe("repo chain (no violating labels)", () => {
    let chain: Chain;
    let sql: Sql;
    let before: Array<Record<string, unknown>>;

    beforeAll(async () => {
      chain = await openChain(PATTERN, "location label trimmed");
      sql = chain.sql;
      before = await sql`SELECT id, label FROM locations ORDER BY id`;
      await applyTarget(chain);
    }, 120_000);
    afterAll(async () => {
      await sql?.end({ timeout: 5 });
    });

    it("R-LG-10: existing labels are all trimmed, so both constraints are VALIDATED and no row changed", async () => {
      expect(before.length).toBeGreaterThan(100);
      expect(await validated(sql)).toEqual({ locations_label_trimmed: true, locations_label_no_control_chars: true });
      expect(await sql`SELECT id, label FROM locations ORDER BY id`).toEqual(before);
      expect(chain.notices.filter((n) => /^0088:/.test(n))).toEqual([]);
    });

    it.each([
      ["tab-only", "\t"],
      ["newline-only", "\n"],
      ["NBSP-only", NBSP],
      ["empty", ""],
      ["leading space", " NEW1"],
      ["trailing space", "NEW1 "],
      ["trailing NBSP", `NEW1${NBSP}`],
      ["leading tab", "\tNEW1"],
      ["untrimmed duplicate of an existing label", " A01-1 "],
    ])("R-LG-10: rejects a %s label", async (_name, label) => {
      const r = await attempt(sql, null, insertLabel(label));
      expect(r.ok).toBe(false);
      expect(r.error).toMatch(/locations_label_trimmed|locations_label_no_control_chars|locations_zone_fields_valid/);
    });

    it("R-LG-10: rejects a label with an embedded newline or tab (control characters)", async () => {
      for (const label of ["A1\n99", "A1\t99", "A1\r99"]) {
        const r = await attempt(sql, null, insertLabel(label));
        expect(r.ok).toBe(false);
        expect(r.error).toMatch(/locations_label_no_control_chars/);
      }
    });

    it.each([
      ["U+200B", "\u200b"],
      ["U+200C", "\u200c"],
      ["U+200D", "\u200d"],
      ["U+2060", "\u2060"],
      ["U+FEFF", "\ufeff"],
    ])("R-LG-10: rejects zero-width %s at the start, at the end and inside a label", async (_n, zw) => {
      for (const label of [`${zw}ZW-1`, `ZW-1${zw}`, `ZW${zw}-1`]) {
        const r = await attempt(sql, null, insertLabel(label));
        expect(r.ok, JSON.stringify(label)).toBe(false);
        expect(r.error).toMatch(/locations_label_no_control_chars/);
      }
    });

    it("R-LG-10: free text still accepted - inner spaces, inner NBSP, 100 characters", async () => {
      for (const label of ["Bay 4 / shelf 2", `Bay${NBSP}5`, "X".repeat(100)]) {
        expect(await attempt(sql, null, insertLabel(label))).toMatchObject({ ok: true, rows: 1 });
      }
    });

    it("R-LG-10: an existing label cannot be edited to an untrimmed value", async () => {
      const r = await attempt(sql, null, `UPDATE locations SET label = ' A02-1' WHERE label = 'A02-1'`);
      expect(r.ok).toBe(false);
      expect(r.error).toMatch(/locations_label_trimmed/);
    });

    it("R-LG-10: case-insensitive uniqueness still holds for trimmed labels", async () => {
      const r = await attempt(sql, null, insertLabel("a1-01"));
      expect(r.ok).toBe(false);
      expect(r.error).toMatch(/locations_label_lower_unique/);
    });

    it("R-LG-10: rcv and hold rows keep a NULL label", async () => {
      const r = await attempt(sql, null, `INSERT INTO locations (zone, max_cbm_capacity) VALUES ('rcv', NULL)`);
      expect(r).toMatchObject({ ok: true, rows: 1 });
    });
  });

  describe("chain with legacy untrimmed and control-character labels", () => {
    let chain: Chain;
    let sql: Sql;
    let legacy: Array<Record<string, unknown>>;

    beforeAll(async () => {
      chain = await openChain(PATTERN, "location label trimmed");
      sql = chain.sql;
      await sql.unsafe(insertLabel(" LEG-1 "));
      await sql.unsafe(insertLabel(`LEG-2${NBSP}`));
      await sql.unsafe(insertLabel("LEG\n3"));
      await sql.unsafe(insertLabel("LEG-4\u200b"));
      legacy = await sql`SELECT id, label FROM locations WHERE label LIKE '%LEG%' ORDER BY id`;
      await applyTarget(chain);
    }, 120_000);
    afterAll(async () => {
      await sql?.end({ timeout: 5 });
    });

    it("R-LG-10: the migration applies, existing rows are not rewritten or deleted, and both constraints stay NOT VALID", async () => {
      expect(await sql`SELECT id, label FROM locations WHERE label LIKE '%LEG%' ORDER BY id`).toEqual(legacy);
      expect(legacy).toHaveLength(4);
      expect(await validated(sql)).toEqual({ locations_label_trimmed: false, locations_label_no_control_chars: false });
    });

    it("R-LG-10: the migration reports the violating rows in NOTICEs", async () => {
      expect(chain.notices.some((n) => /^0088: 2 existing location label\(s\) are untrimmed/.test(n))).toBe(true);
      expect(chain.notices.some((n) => /^0088: 2 existing location label\(s\) contain control or zero-width characters/.test(n))).toBe(true);
    });

    it("R-LG-10: NOT VALID constraints are still enforced for new rows", async () => {
      expect((await attempt(sql, null, insertLabel(" NEW-9"))).error).toMatch(/locations_label_trimmed/);
      expect((await attempt(sql, null, insertLabel("NEW\t9"))).error).toMatch(/locations_label_no_control_chars/);
    });

    it("R-LG-10: a trimmed label cannot duplicate an untrimmed legacy label, ignoring case", async () => {
      for (const label of ["LEG-1", "leg-2"]) {
        const r = await attempt(sql, null, insertLabel(label));
        expect(r.ok).toBe(false);
        expect(r.error).toMatch(/locations_label_trimmed_lower_unique/);
      }
    });
  });

  describe("chain whose legacy labels collide once trimmed", () => {
    let chain: Chain;
    let sql: Sql;

    beforeAll(async () => {
      chain = await openChain(PATTERN, "location label trimmed");
      sql = chain.sql;
      await sql.unsafe(insertLabel(" DUP-1"));
      await sql.unsafe(insertLabel("dup-1"));
      await applyTarget(chain);
    }, 120_000);
    afterAll(async () => {
      await sql?.end({ timeout: 5 });
    });

    it("R-LG-10: the migration applies, keeps both rows, creates no trimmed index, and reports the collision", async () => {
      expect((await sql`SELECT count(*)::int AS n FROM locations WHERE lower(btrim(label)) = 'dup-1'`)[0].n).toBe(2);
      expect(await sql`SELECT 1 FROM pg_indexes WHERE indexname = 'locations_label_trimmed_lower_unique'`).toEqual([]);
      expect(chain.notices.some((n) => /^0088: 1 trimmed, case-insensitive label value\(s\) are shared/.test(n))).toBe(true);
    });
  });
});

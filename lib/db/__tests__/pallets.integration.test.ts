// Real-Postgres verification for the pallets table
// (supabase/migrations/0079_pallets.sql; one-pallet constraint is 0080).
//
// Traceability:
//   specs/23-carton-level-traceability/amendment-pallet-label-format.md
//     R-PL-1  unique, never-reused Pallet ID
//     R-PL-3  one pallet = exactly one item and one lot number
//     R-PL-4  child pallets carry a parent link; parent ID is never reused
//     R-PL-6  vendor label kept as external_reference text (nullable, evidence only)
//   specs/00-steering/receiving-lot-groups-and-location-customisation-amendment.md
//     R-LG-16/R-LG-19  one lot number per pallet; carton count comes from the lot group (> 0)
//   specs/01-core-data-model/design.md "Reconciled schema changes (2026-12-10)" item 3
//   RLS review + Product Owner decisions (coordinator brief, 2026-12-10), ids used below:
//     B1 immutability, B2 no delete, B3 insert shape, S1 per-transition write access,
//     S2 carton_count decrease access, S3 select access, S5 lot_id / wrr_item_id, N1 no anon/PUBLIC.
//
// The migration is located by NAME (/_pallets\.sql$/). Only migrations up to the
// pallets file are applied; the one-pallet constraint migration is not needed here.
//
// ASSUMED NAMES (specs list fields, not exact column names): table pallets; columns
// id, pallet_id, item_id, lot_number, lot_id, wrr_item_id, carton_count, status,
// parent_pallet_id, external_reference, location_id, created_at. Statuses:
// 'active', 'released', 'consumed'. Capability keys come from the seeded catalog:
// receiving.view, receiving.confirm, pick_list.execute, dispatch.execute,
// transfer.execute / transfer.view (singular, authoritative, 0014; legacy plural transfers.* from 0005 grants nothing), inspection.perform,
// inventory.read, locations.manage.
//
// Requires TEST_DATABASE_URL (disposable Postgres). Skipped otherwise.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "postgres";
import {
  NOBODY_ID,
  PARTY_USER_ID,
  STAFF_ID,
  migrationsThrough,
  applyMigrations,
  asAnon,
  asUser,
  attempt,
  connect,
  findMigration,
  hasLiveDb,
  insertPallet,
  nextPalletId,
  resetDatabase,
  seedAuthUsers,
  seedCapabilityUser,
  seedPalletFixtures,
  userUpdateSucceeds,
  type PalletFixtures,
} from "./helpers/real-postgres";

const U = (n: number) => `bbbbbbbb-bbbb-bbbb-bbbb-${String(n).padStart(12, "0")}`;
const RV = U(1); // receiving.view only
const RC = U(2); // receiving.confirm (+ view, needed to see the row it updates)
const PE = U(3); // pick_list.execute only
const DE = U(4); // dispatch.execute only
const TE = U(5); // transfer.execute + transfer.view (singular, authoritative keys from 0014)
const IP = U(6); // inspection.perform (+ inventory.read, needed to see the row)
const IR = U(7); // inventory.read only
const UN = U(8); // unrelated: inventory.read + locations.manage
const LM = U(9); // locations.manage only (no read capability)
const TV = U(10); // transfer.view only
const IPA = U(11); // inspection.perform alone
const RCA = U(12); // receiving.confirm alone
const TL = U(13); // LEGACY transfers.execute (plural, 0005) + inventory.read

// A rejection only counts when the rule fired, not when the column/relation is missing.
const REAL = /^(?!.*does not exist)/s;

describe.skipIf(!hasLiveDb)("pallets (real Postgres)", () => {
  let sql: Sql;
  let fx: PalletFixtures;
  let locSeq = 0;

  const ins = (over: Parameters<typeof insertPallet>[1] = {}, db: Sql = sql) => insertPallet(fx, over, db, sql);

  async function newLoc(zone: "storage" | "rcv" | "hold" = "storage", active = true): Promise<string> {
    locSeq += 1;
    const [r] =
      zone === "storage"
        ? await sql`INSERT INTO locations (zone, label, max_cbm_capacity, is_active)
                    VALUES ('storage', ${"PL-LOC-" + locSeq}, 2, ${active}) RETURNING id`
        : await sql`INSERT INTO locations (zone, is_active) VALUES (${zone}, ${active}) RETURNING id`;
    return r.id as string;
  }

  beforeAll(async () => {
    sql = connect();
    await resetDatabase(sql);

    findMigration(/_pallets\.sql$/, "pallets table"); // fail RED if the pallets migration is absent
    await applyMigrations(
      sql,
      migrationsThrough(findMigration(/_one_pallet_per_position\.sql$/, "one pallet per position")),
    );

    const [p2] = await sql`INSERT INTO parties (code, name) VALUES ('PLT-OTHER', 'Other Party') RETURNING id`;
    await seedAuthUsers(sql, p2.id as string);
    await seedCapabilityUser(sql, RV, "cap_rv", [["receiving", "view"]]);
    await seedCapabilityUser(sql, RC, "cap_rc", [["receiving", "confirm"], ["receiving", "view"]]);
    await seedCapabilityUser(sql, PE, "cap_pe", [["pick_list", "execute"]]);
    await seedCapabilityUser(sql, DE, "cap_de", [["dispatch", "execute"]]);
    await seedCapabilityUser(sql, TE, "cap_te", [["transfer", "execute"], ["transfer", "view"]]);
    await seedCapabilityUser(sql, TV, "cap_tv", [["transfer", "view"]]);
    await seedCapabilityUser(sql, IPA, "cap_ipa", [["inspection", "perform"]]);
    await seedCapabilityUser(sql, RCA, "cap_rca", [["receiving", "confirm"]]);
    await seedCapabilityUser(sql, TL, "cap_tl", [["transfers", "execute"], ["inventory", "read"]]);
    await seedCapabilityUser(sql, IP, "cap_ip", [["inspection", "perform"], ["inventory", "read"]]);
    await seedCapabilityUser(sql, IR, "cap_ir", [["inventory", "read"]]);
    await seedCapabilityUser(sql, UN, "cap_un", [["inventory", "read"], ["locations", "manage"]]);
    await seedCapabilityUser(sql, LM, "cap_lm", [["locations", "manage"]]);
    fx = await seedPalletFixtures(sql, p2.id as string);

    // roles used by SF-3 / B-2: service_role (as in Supabase: BYPASSRLS) and a new non-API login role
    await sql.unsafe(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role; END IF; END $$`);
    await sql.unsafe(`ALTER ROLE service_role BYPASSRLS`);
    await sql.unsafe(`DROP OWNED BY wims_other`).catch(() => undefined);
    await sql.unsafe(`DROP ROLE IF EXISTS wims_other`);
    await sql.unsafe(`CREATE ROLE wims_other LOGIN BYPASSRLS`);
    await sql.unsafe(`GRANT USAGE ON SCHEMA public, rbac_internal, auth TO service_role, wims_other`);
    await sql.unsafe(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA rbac_internal TO service_role, wims_other`);
    await sql.unsafe(`GRANT SELECT, UPDATE ON public.pallets TO service_role`);
    await sql.unsafe(`GRANT SELECT, INSERT, UPDATE ON public.pallets TO wims_other`);
    await sql.unsafe(`GRANT SELECT ON public.locations, public.items, public.lots TO service_role, wims_other`);
  }, 120_000);

  afterAll(async () => {
    await sql?.end({ timeout: 5 });
  });

  // ================================================================ shape
  it("R-PL-1..R-PL-6 / S5: pallets has Pallet ID, item, lot number, lot_id, wrr_item_id, carton count, status, parent link and external_reference", async () => {
    const cols = await sql`
      SELECT column_name, data_type, is_nullable FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'pallets'`;
    const by = Object.fromEntries(cols.map((c) => [c.column_name as string, c]));
    for (const name of [
      "id", "pallet_id", "item_id", "lot_number", "lot_id", "wrr_item_id",
      "carton_count", "status", "parent_pallet_id", "external_reference",
    ]) {
      expect(by[name], `column ${name}`).toBeDefined();
    }
    expect(by.pallet_id.is_nullable).toBe("NO");
    expect(by.item_id.is_nullable).toBe("NO");
    expect(by.lot_number.is_nullable).toBe("NO");
    expect(by.carton_count.is_nullable).toBe("NO");
    expect(by.carton_count.data_type).toBe("integer");
    expect(by.status.is_nullable).toBe("NO");
    expect(by.parent_pallet_id.is_nullable).toBe("YES");
    expect(by.external_reference.is_nullable).toBe("YES");
    expect(by.lot_id.data_type).toBe("uuid");
    expect(by.lot_id.is_nullable).toBe("NO");
    expect(by.wrr_item_id.data_type).toBe("uuid");
    expect(by.wrr_item_id.is_nullable).toBe("YES");
  });

  it("S5: lot_id is NOT NULL and a foreign key to lots; wrr_item_id is optional and a foreign key to wrr_items", async () => {
    await expect(ins({ lot_id: null })).rejects.toThrow(/null value|not-null/i);
    await expect(ins({ lot_id: "00000000-0000-0000-0000-00000000f00d" })).rejects.toThrow(/foreign key|violates/i);
    await expect(ins({ wrr_item_id: "00000000-0000-0000-0000-00000000f00e" })).rejects.toThrow(/foreign key|violates/i);
    const [a] = await ins({ wrr_item_id: null });
    const [b] = await ins({ wrr_item_id: fx.wrrItemMain });
    const rows = await sql`SELECT id, wrr_item_id, lot_id FROM pallets WHERE id IN (${a.id as string}, ${b.id as string})`;
    expect(rows.find((r) => r.id === b.id)!.wrr_item_id).toBe(fx.wrrItemMain);
    expect(rows.every((r) => r.lot_id === fx.lotA)).toBe(true);
    const fks = await sql`
      SELECT a.attname, c.confrelid::regclass::text AS target
      FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(c.conkey)
      WHERE t.relname = 'pallets' AND c.contype = 'f'`;
    const m = Object.fromEntries(fks.map((r) => [r.attname as string, r.target as string]));
    expect(m.lot_id).toBe("lots");
    expect(m.wrr_item_id).toBe("wrr_items");
  });

  it("R-PL-6: external_reference is optional text and is stored verbatim as evidence only", async () => {
    const [a] = await ins();
    const [row] = await sql`SELECT external_reference FROM pallets WHERE id = ${a.id}`;
    expect(row.external_reference).toBeNull();

    const [b] = await ins({ external_reference: "VENDOR-SSCC 00 1234 5678 9" });
    const [row2] = await sql`SELECT external_reference, pallet_id FROM pallets WHERE id = ${b.id}`;
    expect(row2.external_reference).toBe("VENDOR-SSCC 00 1234 5678 9");
    expect(row2.pallet_id).toMatch(/^DSGC-PLT-/);
  });

  // ================================================================ identity
  it("R-PL-1: Pallet ID is unique", async () => {
    const id = nextPalletId();
    await ins({ pallet_id: id });
    await expect(ins({ pallet_id: id })).rejects.toThrow(/duplicate key|unique/i);
  });

  it("D1 / R-PL-1: Pallet ID uniqueness is case- and whitespace-insensitive; a genuinely different ID is accepted", async () => {
    const base = `P-D1-${nextPalletId()}`;
    await ins({ pallet_id: base });
    await expect(ins({ pallet_id: base.toLowerCase() }), "different case").rejects.toThrow(/duplicate key|unique/i);
    await expect(ins({ pallet_id: base + " " }), "trailing space").rejects.toThrow(/duplicate key|unique/i);
    await expect(ins({ pallet_id: " " + base.toLowerCase() }), "leading space + case").rejects.toThrow(/duplicate key|unique/i);
    await expect(ins({ pallet_id: `${base}-X` }), "different id").resolves.toBeDefined();
  });

  it("D1b / R-PL-1: Pallet ID normalisation ignores ALL surrounding whitespace (tab, newline), not just spaces", async () => {
    const base = `P-D1B-${nextPalletId()}`;
    await ins({ pallet_id: base });
    await expect(ins({ pallet_id: ` \t${base.toLowerCase()}` }), "leading space+tab").rejects.toThrow(/duplicate key|unique/i);
    await expect(ins({ pallet_id: `${base}\n` }), "trailing newline").rejects.toThrow(/duplicate key|unique/i);
    await expect(ins({ pallet_id: `\r\n${base}\t ` }), "CRLF and tab around").rejects.toThrow(/duplicate key|unique/i);
    await expect(ins({ pallet_id: `${base}-Y` }), "different id").resolves.toBeDefined();
  });

  it("D1b: a non-breaking space (U+00A0) around a Pallet ID is rejected as a duplicate where the database's regex treats it as whitespace (OPEN POINT otherwise)", async () => {
    const [probe] = await sql`SELECT (E'\u00a0' ~ '^\s+$') AS nbsp_is_space`;
    const base = `P-D1C-${nextPalletId()}`;
    await ins({ pallet_id: base });
    if (!probe.nbsp_is_space) {
      // Portable behaviour only: a regex-based normaliser cannot be expected to catch NBSP here.
      console.warn("OPEN POINT: this database's \\s does not match U+00A0; NBSP duplicates are not asserted");
      return;
    }
    await expect(ins({ pallet_id: `\u00a0${base.toLowerCase()}\u00a0` })).rejects.toThrow(/duplicate key|unique/i);
  });

  it("R-PL-1 / R-PL-4: a terminal pallet's Pallet ID is never reused (uniqueness covers released and consumed rows)", async () => {
    const id = nextPalletId();
    await ins({ pallet_id: id, status: "released" });
    await expect(ins({ pallet_id: id })).rejects.toThrow(/duplicate key|unique/i);
    const id2 = nextPalletId();
    await ins({ pallet_id: id2, status: "consumed" });
    await expect(ins({ pallet_id: id2 })).rejects.toThrow(/duplicate key|unique/i);
  });

  it("R-PL-1: Pallet ID cannot be null or blank", async () => {
    await expect(ins({ pallet_id: null as unknown as string })).rejects.toThrow(/null value|not-null|check/i);
    await expect(ins({ pallet_id: "   " })).rejects.toThrow(/check|violates/i);
  });

  // ================================================================ item + lot
  it("R-PL-3: a pallet requires an item (FK to items) and exactly one non-blank lot number", async () => {
    // the root-consistency trigger (SF-2) may fire before the column checks, so only "rejected, rule not missing" is asserted
    await expect(ins({ item_id: null })).rejects.toThrow(REAL);
    await expect(ins({ item_id: "00000000-0000-0000-0000-00000000dead" })).rejects.toThrow(REAL);
    await expect(ins({ lot_number: null })).rejects.toThrow(REAL);
    await expect(ins({ lot_number: "   " })).rejects.toThrow(REAL);
    await expect(ins({ lot_number: "L".repeat(101) })).rejects.toThrow(REAL);
  });

  it("R-PL-4b / R-LG-4: the same lot number may appear on several pallets (lot number is not unique)", async () => {
    // two pallets on lot LOT-A, one of them on a different lots row that repeats the number
    await ins({ lot_id: fx.lotA });
    await ins({ lot_id: fx.lotA2 });
    const rows = await sql`SELECT 1 FROM pallets WHERE lot_number = 'LOT-A' AND item_id = ${fx.itemId}`;
    expect(rows.length).toBeGreaterThanOrEqual(2);
  });

  // ================================================================ count + status
  it("R-LG-16 / R-SP-3: carton_count must be a positive integer", async () => {
    await expect(ins({ carton_count: 0 })).rejects.toThrow(/check|violates/i);
    await expect(ins({ carton_count: -3 })).rejects.toThrow(/check|violates/i);
    await expect(ins({ carton_count: null })).rejects.toThrow(/null value|not-null/i);
    await expect(ins({ carton_count: 1 })).resolves.toBeDefined();
  });

  it("status vocabulary is exactly active, released, consumed (reached by transition), and unknown values are rejected", async () => {
    for (const s of ["active", "released", "consumed"]) {
      await expect(ins({ status: s })).resolves.toBeDefined();
    }
    const [p] = await ins();
    await expect(sql`UPDATE pallets SET status = 'teleported' WHERE id = ${p.id}`).rejects.toThrow(/check|violates/i);
  });

  // ================================================================ parent link
  it("R-PL-4: a child pallet links to an existing parent; the parent link is a self-referencing FK", async () => {
    const [parent] = await ins({ carton_count: 20 });
    const [child] = await ins({ parent_pallet_id: parent.id as string, carton_count: 8 });
    const [row] = await sql`SELECT parent_pallet_id FROM pallets WHERE id = ${child.id}`;
    expect(row.parent_pallet_id).toBe(parent.id);

    await expect(ins({ parent_pallet_id: "00000000-0000-0000-0000-00000000beef" })).rejects.toThrow(REAL);
  });

  it("R-PL-4: a pallet cannot be its own parent", async () => {
    const id = "00000000-0000-0000-0000-0000000005e1";
    await expect(
      sql`INSERT INTO pallets (id, pallet_id, item_id, lot_number, lot_id, carton_count, status, parent_pallet_id)
          VALUES (${id}, ${nextPalletId()}, ${fx.itemId}, 'LOT-A', ${fx.lotA}, 1, 'active', ${id})`,
    ).rejects.toThrow(REAL);
  });

  it("R-PL-4: a parent pallet row cannot be deleted while children reference it (parent ID is never reused or orphaned)", async () => {
    const [parent] = await ins();
    await ins({ parent_pallet_id: parent.id as string });
    await expect(sql`DELETE FROM pallets WHERE id = ${parent.id}`).rejects.toThrow(/foreign key|violates/i);
  });

  // ================================================================ B3 insert shape
  it("B3: status must be 'active' on insert (released and consumed inserts are rejected)", async () => {
    for (const s of ["released", "consumed"]) {
      await expect(
        sql`INSERT INTO pallets (pallet_id, item_id, lot_number, lot_id, carton_count, status)
            VALUES (${nextPalletId()}, ${fx.itemId}, 'LOT-A', ${fx.lotA}, 5, ${s})`,
      ).rejects.toThrow(REAL);
    }
  });

  it("B3: a child pallet requires an ACTIVE parent", async () => {
    const [parent] = await ins({ carton_count: 20 });
    await expect(ins({ parent_pallet_id: parent.id as string })).resolves.toBeDefined();
    const [dead] = await ins({ status: "consumed" });
    await expect(ins({ parent_pallet_id: dead.id as string })).rejects.toThrow(REAL);
    const [rel] = await ins({ status: "released" });
    await expect(ins({ parent_pallet_id: rel.id as string })).rejects.toThrow(REAL);
  });

  it("B3: a child must carry the same item_id, lot_number and lot_id as its parent", async () => {
    const [parent] = await ins({ carton_count: 20 });
    const pid = parent.id as string;
    // different item (with that item's own lot)
    await expect(ins({ parent_pallet_id: pid, item_id: fx.item2Id, lot_id: fx.lotItem2 })).rejects.toThrow(REAL);
    // different lot number (and its lot)
    await expect(ins({ parent_pallet_id: pid, lot_number: "LOT-B", lot_id: fx.lotB })).rejects.toThrow(REAL);
    // same lot_number text but a different lots row (lot numbers repeat; identity is lot_id)
    await expect(ins({ parent_pallet_id: pid, lot_id: fx.lotA2 })).rejects.toThrow(REAL);
    // identical identity is accepted
    await expect(ins({ parent_pallet_id: pid })).resolves.toBeDefined();
  });

  it("B3: location_id, when set, must reference an active location (storage, rcv or hold)", async () => {
    for (const zone of ["storage", "rcv", "hold"] as const) {
      await expect(ins({ location_id: await newLoc(zone, true) })).resolves.toBeDefined();
    }
    for (const zone of ["storage", "rcv", "hold"] as const) {
      await expect(ins({ location_id: await newLoc(zone, false) })).rejects.toThrow(REAL);
    }
  });

  it("B3 / S4: an existing pallet cannot be moved into an inactive location", async () => {
    const [p] = await ins();
    const dead = await newLoc("storage", false);
    await expect(sql`UPDATE pallets SET location_id = ${dead} WHERE id = ${p.id}`).rejects.toThrow(REAL);
  });

  // ================================================================ B1 immutability
  describe("B1 immutability of a live pallet", () => {
    const immutable: Array<[string, () => string, string]> = [
      ["pallet_id", () => `'${nextPalletId()}'`, "pallet_id"],
      ["item_id", () => `'${fx.item2Id}'`, "item_id"],
      ["lot_number", () => `'LOT-B'`, "lot_number"],
      ["lot_id", () => `'${fx.lotB}'`, "lot_id"],
      ["created_at", () => `now() - interval '1 day'`, "created_at"],
    ];

    for (const [col, val] of immutable.map(([c, v]) => [c, v] as const)) {
      it(`B1: ${col} cannot be updated on an active pallet, by the admin connection or by a role holding every capability`, async () => {
        const [p] = await ins();
        const id = p.id as string;
        expect(await userUpdateSucceeds(sql, STAFF_ID, `${col} = ${val()}`, id)).toBe(false);
        // admin connection bypasses RLS, so only a trigger/constraint can stop this
        await expect(sql.unsafe(`UPDATE pallets SET ${col} = ${val()} WHERE id = '${id}'`)).rejects.toThrow(REAL);
      });
    }

    it("B1: parent_pallet_id cannot be set, changed or cleared on an active pallet", async () => {
      const [parent] = await ins({ carton_count: 20 });
      const [other] = await ins({ carton_count: 20 });
      const [child] = await ins({ parent_pallet_id: parent.id as string });
      const [loner] = await ins();
      await expect(
        sql`UPDATE pallets SET parent_pallet_id = ${parent.id} WHERE id = ${loner.id}`,
      ).rejects.toThrow(REAL);
      await expect(
        sql`UPDATE pallets SET parent_pallet_id = ${other.id} WHERE id = ${child.id}`,
      ).rejects.toThrow(REAL);
      await expect(sql`UPDATE pallets SET parent_pallet_id = NULL WHERE id = ${child.id}`).rejects.toThrow(REAL);
      expect(await userUpdateSucceeds(sql, STAFF_ID, `parent_pallet_id = NULL`, child.id as string)).toBe(false);
    });

    it("B1: external_reference may be set once, only while NULL; it can never be changed or cleared afterwards", async () => {
      const [p] = await ins();
      const id = p.id as string;
      await expect(sql`UPDATE pallets SET external_reference = 'VENDOR-1' WHERE id = ${id}`).resolves.toBeDefined();
      await expect(sql`UPDATE pallets SET external_reference = 'VENDOR-2' WHERE id = ${id}`).rejects.toThrow(REAL);
      await expect(sql`UPDATE pallets SET external_reference = NULL WHERE id = ${id}`).rejects.toThrow(REAL);
      const [row] = await sql`SELECT external_reference FROM pallets WHERE id = ${id}`;
      expect(row.external_reference).toBe("VENDOR-1");
    });

    it("B1: status may move active -> released or active -> consumed", async () => {
      const [a] = await ins();
      const [b] = await ins();
      await expect(sql`UPDATE pallets SET status = 'released' WHERE id = ${a.id}`).resolves.toBeDefined();
      await expect(sql`UPDATE pallets SET status = 'consumed' WHERE id = ${b.id}`).resolves.toBeDefined();
    });

    it("B1: status never moves back to active, and never between released and consumed", async () => {
      const [r] = await ins({ status: "released" });
      const [c] = await ins({ status: "consumed" });
      await expect(sql`UPDATE pallets SET status = 'active' WHERE id = ${r.id}`).rejects.toThrow(REAL);
      await expect(sql`UPDATE pallets SET status = 'active' WHERE id = ${c.id}`).rejects.toThrow(REAL);
      await expect(sql`UPDATE pallets SET status = 'consumed' WHERE id = ${r.id}`).rejects.toThrow(REAL);
      await expect(sql`UPDATE pallets SET status = 'released' WHERE id = ${c.id}`).rejects.toThrow(REAL);
    });

    it("B1: carton_count may decrease but never increase, and never to 0", async () => {
      const [p] = await ins({ carton_count: 10 });
      const id = p.id as string;
      await expect(sql`UPDATE pallets SET carton_count = 6 WHERE id = ${id}`).resolves.toBeDefined();
      await expect(sql`UPDATE pallets SET carton_count = 7 WHERE id = ${id}`).rejects.toThrow(REAL);
      await expect(sql`UPDATE pallets SET carton_count = 0 WHERE id = ${id}`).rejects.toThrow(REAL);
      const [row] = await sql`SELECT carton_count FROM pallets WHERE id = ${id}`;
      expect(row.carton_count).toBe(6);
    });

    it("B1: carton_count cannot be increased by a role holding every capability", async () => {
      const [p] = await ins({ carton_count: 10 });
      expect(await userUpdateSucceeds(sql, STAFF_ID, `carton_count = 11`, p.id as string)).toBe(false);
    });
  });

  // ================================================================ B2 no delete
  it("B2: no authenticated role can DELETE a pallet (active, childless pallet survives and its Pallet ID cannot be reused)", async () => {
    const [p] = await ins();
    for (const uid of [STAFF_ID, RC, PE, DE, TE, IP, UN]) {
      const deleted = await asUser(sql, uid, async (tx) => {
        try {
          return await tx`DELETE FROM pallets WHERE id = ${p.id as string} RETURNING id`;
        } catch {
          return [];
        }
      });
      expect(deleted, `user ${uid}`).toHaveLength(0);
    }
    expect(await sql`SELECT 1 FROM pallets WHERE id = ${p.id}`).toHaveLength(1);
  });

  it("B2: authenticated has no DELETE privilege on pallets and no DELETE (or ALL) policy exists", async () => {
    const [priv] = await sql`SELECT has_table_privilege('authenticated', 'public.pallets', 'DELETE') AS d`;
    expect(priv.d).toBe(false);
    const pol = await sql`
      SELECT policyname FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'pallets' AND cmd IN ('DELETE', 'ALL')`;
    expect(pol).toHaveLength(0);
  });

  // ================================================================ S1 / S2 write access
  describe("S1 / S2 per-transition write access", () => {
    it("S1: insert (placement/split) is allowed with receiving.confirm only", async () => {
      const ok = await asUser(sql, RC, (tx) => ins({}, tx));
      expect(ok).toHaveLength(1);
      for (const uid of [RV, PE, DE, TE, IP, IR, UN, NOBODY_ID, PARTY_USER_ID]) {
        await expect(asUser(sql, uid, (tx) => ins({}, tx)), `user ${uid}`).rejects.toThrow(
          /row-level security|permission denied|violates/i,
        );
      }
    });

    it("S1 / SF-1: location_id moves are allowed with receiving.confirm, transfer.execute (singular) or inspection.perform", async () => {
      for (const uid of [RC, TE, IP, STAFF_ID]) {
        const [p] = await ins({ location_id: await newLoc("storage") });
        const dest = await newLoc("storage");
        expect(await userUpdateSucceeds(sql, uid, `location_id = '${dest}'`, p.id as string), `user ${uid}`).toBe(true);
      }
    });

    it("S1: location_id moves are denied for pick_list.execute, dispatch.execute, receiving.view and unrelated capabilities", async () => {
      for (const uid of [PE, DE, RV, IR, UN, LM, NOBODY_ID, PARTY_USER_ID]) {
        const [p] = await ins({ location_id: await newLoc("storage") });
        const dest = await newLoc("storage");
        expect(await userUpdateSucceeds(sql, uid, `location_id = '${dest}'`, p.id as string), `user ${uid}`).toBe(false);
      }
    });

    it("S1: release and consume (status active -> released|consumed) are allowed with pick_list.execute or dispatch.execute", async () => {
      for (const [uid, to] of [[PE, "released"], [PE, "consumed"], [DE, "released"], [DE, "consumed"], [STAFF_ID, "released"]] as const) {
        const [p] = await ins();
        expect(await userUpdateSucceeds(sql, uid, `status = '${to}'`, p.id as string), `${uid} -> ${to}`).toBe(true);
      }
    });

    it("S1: release and consume are denied for receiving.confirm, transfer.execute, inspection.perform, receiving.view and unrelated capabilities", async () => {
      for (const uid of [RC, TE, IP, RV, IR, UN, LM, NOBODY_ID, PARTY_USER_ID]) {
        for (const to of ["released", "consumed"]) {
          const [p] = await ins();
          expect(await userUpdateSucceeds(sql, uid, `status = '${to}'`, p.id as string), `${uid} -> ${to}`).toBe(false);
        }
      }
    });

    it("S1 / S2: a carton_count decrease is allowed with pick_list.execute or dispatch.execute", async () => {
      for (const uid of [PE, DE]) {
        const [p] = await ins({ carton_count: 10 });
        expect(await userUpdateSucceeds(sql, uid, `carton_count = 4`, p.id as string), `user ${uid}`).toBe(true);
      }
    });

    it("S2: a carton_count decrease is denied for receiving.view only, and for every other non-picking role", async () => {
      for (const uid of [RV, RC, TE, IP, IR, UN, LM, NOBODY_ID, PARTY_USER_ID]) {
        const [p] = await ins({ carton_count: 10 });
        expect(await userUpdateSucceeds(sql, uid, `carton_count = 4`, p.id as string), `user ${uid}`).toBe(false);
      }
    });

    it("S1: each branch changes only its own columns (picker cannot move; receiving, transfer and inspection users cannot release or shrink)", async () => {
      const [p] = await ins({ carton_count: 10, location_id: await newLoc("storage") });
      const dest = await newLoc("storage");
      for (const uid of [PE, DE]) {
        // a mixed statement touching a column outside the branch is rejected as a whole
        expect(await userUpdateSucceeds(sql, uid, `status = 'released', location_id = '${dest}'`, p.id as string)).toBe(false);
        expect(await userUpdateSucceeds(sql, uid, `carton_count = 3, location_id = '${dest}'`, p.id as string)).toBe(false);
      }
      for (const uid of [RC, TE, IP]) {
        expect(await userUpdateSucceeds(sql, uid, `location_id = '${dest}', status = 'released'`, p.id as string)).toBe(false);
        expect(await userUpdateSucceeds(sql, uid, `location_id = '${dest}', carton_count = 3`, p.id as string)).toBe(false);
      }
      const [row] = await sql`SELECT status, carton_count, location_id FROM pallets WHERE id = ${p.id}`;
      expect(row.status).toBe("active");
      expect(row.carton_count).toBe(10);
    });
  });

  // ================================================================ S3 select
  describe("S3 select access", () => {
    it("S3 / SF-5: SELECT allowed with receiving.view, inventory.read, pick_list.execute, dispatch.execute, transfer.execute, transfer.view, inspection.perform alone or receiving.confirm alone", async () => {
      const [p] = await ins();
      for (const uid of [RV, IR, PE, DE, TE, TV, IPA, RCA, STAFF_ID]) {
        const rows = await asUser(sql, uid, (tx) => tx`SELECT id FROM pallets WHERE id = ${p.id as string}`);
        expect(rows, `user ${uid}`).toHaveLength(1);
      }
    });

    it("S3: SELECT denied for no-role, party-scoped, anon and users with only unrelated capabilities", async () => {
      const [p] = await ins();
      for (const uid of [NOBODY_ID, PARTY_USER_ID, LM]) {
        const rows = await asUser(sql, uid, (tx) => tx`SELECT id FROM pallets WHERE id = ${p.id as string}`);
        expect(rows, `user ${uid}`).toHaveLength(0);
      }
      const anon = await asAnon(sql, async (tx) => {
        try {
          return await tx`SELECT id FROM pallets`;
        } catch {
          return [];
        }
      });
      expect(anon).toHaveLength(0);
    });

    it("S5: a party-scoped user still sees no pallet even when the pallet's WRR line belongs to the party they are scoped to", async () => {
      const [p] = await ins({ wrr_item_id: fx.wrrItemOther, lot_id: fx.lotA2 });
      const rows = await asUser(sql, PARTY_USER_ID, (tx) => tx`SELECT id FROM pallets WHERE id = ${p.id as string}`);
      expect(rows).toHaveLength(0);
    });
  });

  // ================================================================ RLS basics
  it("RLS is enabled and forced on pallets", async () => {
    const [t] = await sql`
      SELECT relrowsecurity, relforcerowsecurity FROM pg_class
      WHERE relname = 'pallets' AND relnamespace = 'public'::regnamespace`;
    expect(t.relrowsecurity).toBe(true);
    expect(t.relforcerowsecurity).toBe(true);
  });

  it("RLS: staff can update a live pallet, but a terminal (released/consumed) pallet is read-only history", async () => {
    const [live] = await ins();
    const [done] = await ins({ status: "released" });
    const [done2] = await ins({ status: "consumed" });

    expect(await userUpdateSucceeds(sql, STAFF_ID, `external_reference = 'edited'`, live.id as string)).toBe(true);
    for (const row of [done, done2]) {
      expect(await userUpdateSucceeds(sql, STAFF_ID, `external_reference = 'tamper'`, row.id as string)).toBe(false);
    }
    const check = await sql`SELECT external_reference FROM pallets WHERE id = ${done.id}`;
    expect(check[0].external_reference).toBeNull();
  });

  it("RLS: nobody and party users cannot update pallets", async () => {
    const [p] = await ins();
    for (const uid of [NOBODY_ID, PARTY_USER_ID]) {
      expect(await userUpdateSucceeds(sql, uid, `external_reference = 'x'`, p.id as string)).toBe(false);
    }
  });

  it("RLS: terminal pallets cannot be deleted by staff", async () => {
    const [done] = await ins({ status: "released" });
    const deleted = await asUser(sql, STAFF_ID, async (tx) => {
      try {
        return await tx`DELETE FROM pallets WHERE id = ${done.id as string} RETURNING id`;
      } catch {
        return [];
      }
    });
    expect(deleted).toHaveLength(0);
    expect(await sql`SELECT 1 FROM pallets WHERE id = ${done.id}`).toHaveLength(1);
  });

  // ================================================================ SF-1 vocabulary
  it("SF-1: a user holding only the LEGACY plural transfers.execute cannot move a pallet", async () => {
    const [p] = await ins({ location_id: await newLoc("storage") });
    const dest = await newLoc("storage");
    expect(await userUpdateSucceeds(sql, TL, `location_id = '${dest}'`, p.id as string)).toBe(false);
  });

  it("SF-1: transfer.view alone can read pallets but cannot move, release or shrink them", async () => {
    const [p] = await ins({ location_id: await newLoc("storage"), carton_count: 10 });
    const dest = await newLoc("storage");
    expect(await asUser(sql, TV, (tx) => tx`SELECT id FROM pallets WHERE id = ${p.id as string}`)).toHaveLength(1);
    for (const set of [`location_id = '${dest}'`, `status = 'released'`, `carton_count = 3`]) {
      expect(await userUpdateSucceeds(sql, TV, set, p.id as string), set).toBe(false);
    }
  });

  // ================================================================ SF-2 root consistency
  describe("SF-2 root insert consistency with the referenced lot", () => {
    it("SF-2: a root pallet whose item_id differs from lots.item_id is rejected", async () => {
      await expect(ins({ item_id: fx.item2Id, lot_id: fx.lotA })).rejects.toThrow(REAL);
    });

    it("SF-2: a root pallet whose lot_number differs from lots.lot_number is rejected", async () => {
      await expect(ins({ lot_number: "LOT-NOT-THE-LOTS-ROW", lot_id: fx.lotA })).rejects.toThrow(REAL);
      await expect(ins({ lot_number: "LOT-B", lot_id: fx.lotA })).rejects.toThrow(REAL);
    });

    it("SF-2: when wrr_item_id is set it must equal lots.wrr_item_id (lotA belongs to the main line)", async () => {
      await expect(ins({ wrr_item_id: fx.wrrItemOther, lot_id: fx.lotA })).rejects.toThrow(REAL);
      await expect(ins({ wrr_item_id: fx.wrrItemMain, lot_id: fx.lotA })).resolves.toBeDefined();
      await expect(ins({ wrr_item_id: fx.wrrItemOther, lot_id: fx.lotA2 })).resolves.toBeDefined();
    });

    it("SF-2: a consistent root insert (item, lot_number, wrr_item_id all match the lot) passes, with or without wrr_item_id", async () => {
      await expect(ins({ lot_id: fx.lotB, lot_number: "LOT-B" })).resolves.toBeDefined();
      await expect(ins({ item_id: fx.item2Id, lot_id: fx.lotItem2 })).resolves.toBeDefined();
    });
  });

  // ================================================================ SF-3 fail closed
  describe("SF-3 capability check applies to every role except postgres, service_role and supabase_admin", () => {
    const moveSql = (id: string, dest: string) => `UPDATE pallets SET location_id = '${dest}' WHERE id = '${id}'`;

    it("SF-3: a new login role with table privileges and no JWT cannot move, release or shrink a pallet", async () => {
      const [p] = await ins({ location_id: await newLoc("storage"), carton_count: 10 });
      const id = p.id as string;
      const dest = await newLoc("storage");
      for (const stmt of [
        moveSql(id, dest),
        `UPDATE pallets SET status = 'released' WHERE id = '${id}'`,
        `UPDATE pallets SET carton_count = 3 WHERE id = '${id}'`,
        `UPDATE pallets SET external_reference = 'sneaky' WHERE id = '${id}'`,
      ]) {
        const r = await attempt(sql, "wims_other", stmt);
        expect(r.ok && r.rows > 0, stmt).toBe(false);
        expect(r.error ?? "", stmt).not.toMatch(/permission denied for (table|schema|function)/i); // denial must come from the capability guard
      }
    });

    it("SF-3 control: the same login role CAN move a pallet when its session carries a JWT of a user with the capability", async () => {
      const [p] = await ins({ location_id: await newLoc("storage") });
      const dest = await newLoc("storage");
      const r = await attempt(sql, "wims_other", moveSql(p.id as string, dest), RC);
      expect(r.ok && r.rows > 0, r.error).toBe(true);
      const r2 = await attempt(sql, "wims_other", moveSql(p.id as string, dest), PE);
      expect(r2.ok && r2.rows > 0).toBe(false);
    });

    it("SF-3: postgres and service_role keep full operational access to location/status/count, but identity, terminal-row and transition rules still apply to them", async () => {
      const [p] = await ins({ location_id: await newLoc("storage"), carton_count: 10 });
      const id = p.id as string;
      const dest = await newLoc("storage");
      for (const role of [null, "service_role"]) {
        const label = role ?? "postgres";
        const ok = await attempt(sql, role, moveSql(id, dest));
        expect(ok.ok && ok.rows > 0, `${label} move: ${ok.error}`).toBe(true);
        const idn = await attempt(sql, role, `UPDATE pallets SET pallet_id = 'DSGC-PLT-HIJACK' WHERE id = '${id}'`);
        expect(idn.ok, `${label} identity change`).toBe(false);
        expect(idn.error ?? "").toMatch(/^(?!.*(does not exist|permission denied))/s);
        const inc = await attempt(sql, role, `UPDATE pallets SET carton_count = 99 WHERE id = '${id}'`);
        expect(inc.ok, `${label} carton increase`).toBe(false);
        const [done] = await ins({ status: "released" });
        const back = await attempt(sql, role, `UPDATE pallets SET status = 'active' WHERE id = '${done.id}'`);
        expect(back.ok, `${label} terminal revival`).toBe(false);
        expect(back.error ?? "").toMatch(/^(?!.*(does not exist|permission denied))/s);
      }
    });
  });

  // ================================================================ B-2 delete / truncate for every role
  describe("B-2 DELETE and TRUNCATE are rejected for every role, including owner/superuser and service_role", () => {
    it("B-2: service_role holds no DELETE and no TRUNCATE privilege on pallets", async () => {
      for (const priv of ["DELETE", "TRUNCATE"]) {
        const [r] = await sql`SELECT has_table_privilege('service_role', 'public.pallets', ${priv}) AS has`;
        expect(r.has, priv).toBe(false);
      }
    });

    it("B-2: DELETE of an active, released or consumed pallet is rejected for the owner/superuser connection and for service_role even when privileged", async () => {
      await sql.unsafe(`GRANT DELETE ON public.pallets TO service_role`);
      try {
        const rows = [await ins(), await ins({ status: "released" }), await ins({ status: "consumed" })];
        for (const [row] of rows) {
          for (const role of [null, "service_role"]) {
            const r = await attempt(sql, role, `DELETE FROM pallets WHERE id = '${row.id}'`);
            expect(r.ok && r.rows > 0, `${role ?? "owner"} delete`).toBe(false);
            expect(r.error ?? "", `${role ?? "owner"} delete`).toMatch(/^(?!.*permission denied)/s); // the trigger must stop it, not a missing grant
          }
          expect(await sql`SELECT 1 FROM pallets WHERE id = ${row.id as string}`).toHaveLength(1);
        }
      } finally {
        await sql.unsafe(`REVOKE DELETE ON public.pallets FROM service_role`);
      }
    });

    it("B-2: TRUNCATE pallets is rejected for the owner/superuser connection and for service_role even when privileged", async () => {
      await sql.unsafe(`GRANT TRUNCATE ON public.pallets TO service_role`);
      try {
        await ins();
        for (const role of [null, "service_role"]) {
          const r = await attempt(sql, role, `TRUNCATE public.pallets`);
          expect(r.ok, `${role ?? "owner"} truncate`).toBe(false);
          expect(r.error ?? "", `${role ?? "owner"} truncate`).toMatch(/^(?!.*permission denied)/s);
        }
        expect((await sql`SELECT count(*)::int AS n FROM pallets`)[0].n).toBeGreaterThan(0);
      } finally {
        await sql.unsafe(`REVOKE TRUNCATE ON public.pallets FROM service_role`);
      }
    });
  });

  // ================================================================ B-1 zone change on a location holding an active pallet
  describe("B-1 changing locations.zone while an active pallet is placed there", () => {
    const toRcv = (id: string) => `UPDATE locations SET zone = 'rcv', label = NULL, max_cbm_capacity = NULL, pick_sequence = NULL WHERE id = '${id}'`;
    const toStorage = (id: string, label: string) =>
      `UPDATE locations SET zone = 'storage', label = '${label}', max_cbm_capacity = 2 WHERE id = '${id}'`;

    it("B-1: a zone change is rejected when the location holds an ACTIVE pallet (storage -> rcv, rcv -> storage)", async () => {
      const s = await newLoc("storage");
      await ins({ location_id: s });
      const r1 = await attempt(sql, null, toRcv(s));
      expect(r1.ok, "storage -> rcv").toBe(false);
      expect(r1.error ?? "").toMatch(/^(?!.*(does not exist|violates check constraint))/s); // must be the pallet rule, not the zone/label CHECK

      const rcv = await newLoc("rcv");
      await ins({ location_id: rcv });
      const r2 = await attempt(sql, null, toStorage(rcv, "B1 Was Rcv"));
      expect(r2.ok, "rcv -> storage").toBe(false);
      expect(r2.error ?? "").toMatch(/^(?!.*(does not exist|violates check constraint))/s);
    });

    it("B-1: a zone change is allowed when the location holds no pallet, or only released/consumed pallets", async () => {
      const empty = await newLoc("storage");
      expect((await attempt(sql, null, toRcv(empty))).ok).toBe(true);

      const hist = await newLoc("storage");
      await ins({ location_id: hist, status: "released" });
      await ins({ location_id: hist, status: "consumed" });
      const r = await attempt(sql, null, toRcv(hist));
      expect(r.ok, r.error).toBe(true);
    });

    it("B-1: after an allowed zone change, a newly placed pallet follows the NEW zone's rule", async () => {
      // storage -> rcv: several active pallets may now share the location
      const a = await newLoc("storage");
      await ins({ location_id: a, status: "released" });
      await sql.unsafe(toRcv(a));
      await ins({ location_id: a });
      await expect(ins({ location_id: a })).resolves.toBeDefined();

      // rcv -> storage: only one active pallet
      const b = await newLoc("rcv");
      await sql.unsafe(toStorage(b, "B1 Now Storage"));
      await ins({ location_id: b });
      await expect(ins({ location_id: b })).rejects.toThrow(/duplicate key|unique/i);
    });
  });

  // ================================================================ SF-6 function hygiene
  describe("SF-6 trigger function hygiene", () => {
    const fns = ["public.pallets_placement_guard()", "public.pallets_update_guard()"];

    it("SF-6: anon, authenticated and service_role have no EXECUTE privilege on the pallet guard functions", async () => {
      for (const fn of fns) {
        for (const role of ["anon", "authenticated", "service_role"]) {
          const [r] = await sql`SELECT has_function_privilege(${role}, ${fn}, 'EXECUTE') AS has`;
          expect(r.has, `${role} on ${fn}`).toBe(false);
        }
      }
    });

    it("SF-6: both guard functions are owned by the postgres role (skipped when the harness has no postgres role)", async () => {
      const [pg] = await sql`SELECT 1 AS present FROM pg_roles WHERE rolname = 'postgres'`;
      if (!pg) return; // harness has no postgres role: ownership cannot be asserted
      const rows = await sql`
        SELECT p.proname, pg_get_userbyid(p.proowner) AS owner FROM pg_proc p
        WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('pallets_placement_guard', 'pallets_update_guard')`;
      expect(rows).toHaveLength(2);
      for (const r of rows) expect(r.owner, String(r.proname)).toBe("postgres");
    });

    it("SF-6: the SECURITY DEFINER guard pins search_path to the empty string", async () => {
      const rows = await sql`
        SELECT p.proname, p.prosecdef, p.proconfig FROM pg_proc p
        WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('pallets_placement_guard', 'pallets_update_guard')`;
      const definers = rows.filter((r) => r.prosecdef);
      expect(definers.length).toBeGreaterThanOrEqual(1);
      for (const r of definers) {
        const cfg = ((r.proconfig as string[] | null) ?? []).map((c) => c.replace(/\s/g, ""));
        expect(cfg.some((c) => /^search_path=(""|'')?$/.test(c)), String(r.proname)).toBe(true);
      }
    });
  });

  // ================================================================ N1
  it("N1: anon and PUBLIC hold no privileges on pallets", async () => {
    for (const priv of ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"]) {
      const [r] = await sql`SELECT has_table_privilege('anon', 'public.pallets', ${priv}) AS has`;
      expect(r.has, `anon ${priv}`).toBe(false);
    }
    const grants = await sql`
      SELECT grantee, privilege_type FROM information_schema.role_table_grants
      WHERE table_schema = 'public' AND table_name = 'pallets' AND grantee IN ('anon', 'PUBLIC')`;
    expect(grants).toHaveLength(0);
    const acl = await sql`
      SELECT relacl::text AS acl FROM pg_class WHERE relname = 'pallets' AND relnamespace = 'public'::regnamespace`;
    expect(String(acl[0].acl ?? "")).not.toMatch(/(^|[{,])=[a-zA-Z*]+\//); // empty grantee in an aclitem means PUBLIC
  });

  // ================================================================ review findings on 0079/0080 (RED)
  describe("review finding 1: child pallet wrr_item_id must equal its parent's (IS NOT DISTINCT FROM) and the lot's when set", () => {
    it("R-PL-3 / R-PL-4 / S5: a child whose wrr_item_id equals its parent's (and the lot's) is accepted", async () => {
      const [parent] = await ins({ wrr_item_id: fx.wrrItemMain, carton_count: 20 });
      await expect(ins({ parent_pallet_id: parent.id as string, wrr_item_id: fx.wrrItemMain })).resolves.toBeDefined();
      const [parent2] = await ins({ wrr_item_id: fx.wrrItemOther, lot_id: fx.lotA2, carton_count: 20 });
      await expect(
        ins({ parent_pallet_id: parent2.id as string, wrr_item_id: fx.wrrItemOther, lot_id: fx.lotA2 }),
      ).resolves.toBeDefined();
    });

    it("R-PL-3 / R-PL-4 / S5: a child with NULL wrr_item_id is accepted when its parent's wrr_item_id is also NULL", async () => {
      const [parent] = await ins({ wrr_item_id: null, carton_count: 20 });
      await expect(ins({ parent_pallet_id: parent.id as string, wrr_item_id: null })).resolves.toBeDefined();
    });

    it("R-PL-3 / R-PL-4 / S5: a child pointing to an unrelated wrr_item is rejected by the rule, not by the foreign key", async () => {
      const [parent] = await ins({ wrr_item_id: fx.wrrItemMain, carton_count: 20 });
      // wrrItemOther is a real wrr_items row (so the FK is satisfied) but is not the parent's line
      const err = await ins({ parent_pallet_id: parent.id as string, wrr_item_id: fx.wrrItemOther }).then(
        () => "",
        (e: Error) => e.message,
      );
      expect(err, "child with an unrelated wrr_item_id must be rejected").not.toBe("");
      expect(err).not.toMatch(/foreign key/i);
      expect(err).toMatch(REAL);
    });

    it("R-PL-3 / R-PL-4 / S5: a child with NULL wrr_item_id is rejected when its parent has a wrr_item_id (must equal the parent's)", async () => {
      const [parent] = await ins({ wrr_item_id: fx.wrrItemMain, carton_count: 20 });
      await expect(ins({ parent_pallet_id: parent.id as string, wrr_item_id: null })).rejects.toThrow(REAL);
    });

    it("R-PL-3 / R-PL-4 / S5: a child with a wrr_item_id is rejected when its parent's wrr_item_id is NULL, even if it matches the lot's line", async () => {
      const [parent] = await ins({ wrr_item_id: null, carton_count: 20 }); // lotA belongs to the main line
      await expect(ins({ parent_pallet_id: parent.id as string, wrr_item_id: fx.wrrItemMain })).rejects.toThrow(REAL);
    });

    it("R-PL-3 / S5: a child's wrr_item_id must also equal lots.wrr_item_id when set (parent and child agreeing on a line that is not the lot's is rejected)", async () => {
      // lotA belongs to the main line; a root pallet cannot carry the other line on lotA (SF-2), so the
      // parent below is built on lotA2 (other line) and the child is then pointed at lotA's identity mismatch.
      const [parent] = await ins({ wrr_item_id: fx.wrrItemOther, lot_id: fx.lotA2, carton_count: 20 });
      await expect(
        ins({ parent_pallet_id: parent.id as string, wrr_item_id: fx.wrrItemMain, lot_id: fx.lotA2 }),
      ).rejects.toThrow(REAL);
    });
  });

  describe("review finding 2: pallet placement and locations.zone change serialise on the location row (two real connections)", () => {
    const toRcv = (id: string) =>
      `UPDATE locations SET zone = 'rcv', label = NULL, max_cbm_capacity = NULL, pick_sequence = NULL WHERE id = '${id}'`;
    const LOCK_TIMEOUT_CODES = ["55P03", "57014"];
    let a: Sql;
    let b: Sql;

    beforeAll(() => {
      a = connect();
      b = connect();
    });
    afterAll(async () => {
      await a?.end({ timeout: 5 });
      await b?.end({ timeout: 5 });
    });

    /** Open a transaction on `conn`, run `work`, then hold it open until finish() is called. */
    function holdTx(conn: Sql, work: (tx: Sql) => Promise<unknown>) {
      let release!: (commit: boolean) => void;
      const gate = new Promise<boolean>((r) => (release = r));
      let ready!: () => void;
      let failed!: (e: unknown) => void;
      const readyP = new Promise<void>((res, rej) => {
        ready = res;
        failed = rej;
      });
      const done = conn
        .begin(async (tx) => {
          try {
            await work(tx as unknown as Sql);
          } catch (e) {
            failed(e);
            throw e;
          }
          ready();
          if (!(await gate)) throw new Error("__rollback__");
        })
        .catch((e: Error) => {
          if (e.message !== "__rollback__") throw e;
        });
      done.catch(() => undefined); // surfaced through ready / finish, never as an unhandled rejection
      return {
        ready: readyP,
        finish: async (commit: boolean) => {
          release(commit);
          await done;
        },
      };
    }

    /** Run statements with a 500ms lock_timeout in an always-rolled-back tx; returns "ok" or the SQLSTATE. */
    async function underTimeout(conn: Sql, fn: (tx: Sql) => Promise<unknown>): Promise<string> {
      try {
        await conn.begin(async (tx) => {
          await tx.unsafe(`SET LOCAL lock_timeout = '500ms'`);
          await tx.unsafe(`SET LOCAL statement_timeout = '3s'`);
          await fn(tx as unknown as Sql);
          throw new Error("__rollback__");
        });
      } catch (e) {
        if ((e as Error).message === "__rollback__") return "ok";
        return (e as { code?: string }).code ?? (e as Error).message;
      }
      return "ok";
    }

    const place = {
      insert: async (tx: Sql, loc: string) => {
        await insertPallet(fx, { location_id: loc }, tx, sql);
      },
      move: async (tx: Sql, loc: string, palletId?: string) => {
        await tx.unsafe(`UPDATE pallets SET location_id = '${loc}' WHERE id = '${palletId}'`);
      },
    };

    for (const mode of ["insert", "move"] as const) {
      it(`B-1 race (${mode}): a zone change blocks while another transaction has an uncommitted placement, then is rejected once it commits`, async () => {
        const loc = await newLoc("storage");
        const [existing] = mode === "move" ? await ins() : [{ id: "" }];

        const txA = holdTx(a, (tx) => (mode === "insert" ? place.insert(tx, loc) : place.move(tx, loc, existing.id as string)));
        await txA.ready;
        let code: string;
        try {
          code = await underTimeout(b, (tx) => tx.unsafe(toRcv(loc)));
        } finally {
          // never leave A open, even when the assertion below fails
        }
        try {
          expect(LOCK_TIMEOUT_CODES, `zone change must block on the uncommitted placement, got: ${code}`).toContain(code);
        } finally {
          await txA.finish(true);
        }

        const retry = await attempt(sql, null, toRcv(loc));
        expect(retry.ok, "zone change after the placement committed").toBe(false);
        expect(retry.error ?? "").toMatch(/^(?!.*(does not exist|violates check constraint))/s);
        const [row] = await sql`SELECT zone FROM locations WHERE id = ${loc}`;
        expect(row.zone).toBe("storage");
      });

      it(`B-1 race (${mode}, mirror): a placement blocks while another transaction has an uncommitted zone change on the location`, async () => {
        const loc = await newLoc("storage");
        const [existing] = mode === "move" ? await ins() : [{ id: "" }];

        const txB = holdTx(b, (tx) => tx.unsafe(toRcv(loc)));
        await txB.ready;
        let code: string;
        try {
          code = await underTimeout(a, (tx) =>
            mode === "insert" ? place.insert(tx, loc) : place.move(tx, loc, existing.id as string),
          );
          expect(LOCK_TIMEOUT_CODES, `placement must block on the uncommitted zone change, got: ${code}`).toContain(code);
        } finally {
          await txB.finish(false);
        }

        // once the zone change is rolled back the placement goes through normally
        const rows = await sql.begin(async (tx) => {
          const r = await (mode === "insert"
            ? insertPallet(fx, { location_id: loc }, tx as unknown as Sql, sql)
            : tx.unsafe(`UPDATE pallets SET location_id = '${loc}' WHERE id = '${existing.id}' RETURNING id`));
          return r.length;
        });
        expect(rows).toBe(1);
      });
    }
  });

  describe("review finding 3: pallet_id nonblank CHECK matches the unique index's whitespace normalisation", () => {
    /** Insert in an always-rolled-back tx; returns "ok" or { code, constraint }. */
    async function tryInsertId(id: string) {
      try {
        await sql.begin(async (tx) => {
          await insertPallet(fx, { pallet_id: id }, tx as unknown as Sql, sql);
          throw new Error("__rollback__");
        });
      } catch (e) {
        if ((e as Error).message === "__rollback__") return { code: "ok", constraint: "" };
        const err = e as { code?: string; constraint_name?: string };
        return { code: err.code ?? "?", constraint: err.constraint_name ?? "" };
      }
      return { code: "ok", constraint: "" };
    }

    const blanks: Array<[string, string]> = [
      ["tab", "\t"],
      ["newline", "\n"],
      ["carriage return", "\r"],
      ["NBSP U+00A0", " "],
      ["mixture of space, tab, newline, CR and NBSP", " \t\n\r  "],
      ["CRLF", "\r\n"],
    ];

    for (const [label, value] of blanks) {
      it(`R-PL-1 / D1b: a Pallet ID consisting only of ${label} is rejected by pallets_pallet_id_nonblank (check_violation)`, async () => {
        const r = await tryInsertId(value);
        expect(r.code, "must be a check_violation (23514)").toBe("23514");
        expect(r.constraint).toBe("pallets_pallet_id_nonblank");
      });
    }

    it("R-PL-1: normal Pallet IDs, including ones with interior spaces and surrounding whitespace around real text, still pass", async () => {
      expect((await tryInsertId(`P ${nextPalletId()} X`)).code).toBe("ok");
      expect((await tryInsertId(`\t${nextPalletId()}\n`)).code).toBe("ok");
      expect((await tryInsertId(nextPalletId())).code).toBe("ok");
    });
  });
});

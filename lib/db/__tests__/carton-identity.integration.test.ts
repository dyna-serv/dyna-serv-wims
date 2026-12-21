// RED-step real-Postgres tests for the (not yet written) migration
// 0081_carton_identity_pallet_link_and_breakout.sql.
//
// Traceability:
//   specs/23-carton-level-traceability/amendment-scan-per-pallet.md (R-SP-*, section 3.4)
//   specs/23-carton-level-traceability/amendment-pallet-label-format.md  R-PL-5 (carton ID = pallet ID + position)
//   specs/23-carton-level-traceability/amendment-label-printing-placement.md  L4
//   specs/01-core-data-model/design.md "Reconciled schema changes" item 5
//   Product Owner approved the ID format 2026-12-11: <pallet_id>-<3-digit position>, e.g. PLT-000123-007.
//
// NOT retested here (already exist): inventory_units.carton_id (0043), carton_status_history (0043),
// the 'reserved' status (0075).
//
// The migration is located by NAME (/_carton_identity_pallet_link_and_breakout\.sql$/), so this suite
// fails with "MIGRATION FILE MISSING" until it exists. Requires TEST_DATABASE_URL (disposable Postgres).
//
// ASSUMPTIONS (spec silent; adjust the tests if the Product Owner decides otherwise):
//   A1 a carton_id that disagrees with its pallet link is REJECTED, not silently rewritten.
//   A2 pallet_ref and pallet_position are both-or-neither (a half link is rejected).
//   A3 carton_breakout_events.from_location_id is NOT NULL; INSERT requires performed_by_user_id = auth.uid()
//      is NOT asserted (0043's history policy does not check it) - only role capability is.
//   A4 "no UPDATE/DELETE for authenticated" = no table privilege and no policy for those commands.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "postgres";
import {
  NOBODY_ID,
  PARTY_USER_ID,
  STAFF_ID,
  migrationsThrough,
  applyMigrations,
  asUser,
  attempt,
  connect,
  findMigration,
  hasLiveDb,
  insertPallet,
  resetDatabase,
  seedAuthUsers,
  seedCapabilityUser,
  seedPalletFixtures,
  type PalletFixtures,
} from "./helpers/real-postgres";

const U = (n: number) => `cccccccc-cccc-cccc-cccc-${String(n).padStart(12, "0")}`;
const RC = U(1); // receiving.confirm
const PE = U(2); // pick_list.execute
const DE = U(3); // dispatch.execute
const IR = U(4); // inventory.read only
const UN = U(5); // unrelated (locations.manage)
const IP = U(6); // inspection.perform only
const RCP = U(7); // receiving.confirm + pick_list.execute (can both link and pass the unit UPDATE policy)

// A rejection only counts when the rule fired, not when the column/relation is missing.
const REAL = /^(?!.*does not exist)/s;

describe.skipIf(!hasLiveDb)("0081 carton identity pallet link + breakout events (real Postgres)", () => {
  let sql: Sql;
  let fx: PalletFixtures;
  let seq = 0;
  let unitSeq = 0;

  async function newLoc(): Promise<string> {
    seq += 1;
    const [r] = await sql`INSERT INTO locations (zone, label, max_cbm_capacity, is_active)
      VALUES ('storage', ${"CI-LOC-" + seq}, 2, true) RETURNING id`;
    return r.id as string;
  }

  /** Create an active pallet with a chosen pallet_id and carton count. */
  async function pallet(palletId: string, cartonCount = 10): Promise<string> {
    const [p] = await insertPallet(fx, { pallet_id: palletId, carton_count: cartonCount }, sql);
    return p.id as string;
  }

  /** Insert an inventory_unit; pallet link optional. unit_index is auto-incremented per wrr item. */
  async function unit(
    over: { carton_id: string; pallet_ref?: string | null; pallet_position?: number | null; lot_id?: string },
    db: Sql = sql,
  ) {
    unitSeq += 1;
    const loc = await newLoc();
    return db`
      INSERT INTO inventory_units (unit_id, unit_index, wrr_item_id, lot_id, location_id, carton_id, pallet_ref, pallet_position)
      VALUES (gen_random_uuid(), ${unitSeq}, ${fx.wrrItemMain}, ${over.lot_id ?? fx.lotA}, ${loc}, ${over.carton_id},
              ${over.pallet_ref ?? null}, ${over.pallet_position ?? null})
      RETURNING id, carton_id, location_id`;
  }

  beforeAll(async () => {
    sql = connect();
    await resetDatabase(sql);
    const target = findMigration(/_carton_identity_pallet_link_and_breakout\.sql$/, "carton identity pallet link and breakout");
    await applyMigrations(sql, migrationsThrough(target));

    const [p2] = await sql`INSERT INTO parties (code, name) VALUES ('CI-OTHER', 'Other Party') RETURNING id`;
    await seedAuthUsers(sql, p2.id as string);
    // Fixture (full chain 0001-0093): 0087 adds cartons.breakout, which every
    // breakout reason then also requires; it is seeded only to roles that exist
    // when 0087 runs, so these test roles receive it explicitly when the key
    // exists - matching what 0087 gives every holder of these capabilities.
    // 0091 requires an inspection_sample performer to be able to read the unit,
    // so IP also gets inventory.read when that guard exists. At this suite's
    // own target (0081) neither exists and the role sets are unchanged.
    const [breakoutKey] = await sql`SELECT 1 AS k FROM permissions WHERE resource = 'cartons' AND action = 'breakout'`;
    const [sampleReadGuard] = await sql`SELECT 1 AS k FROM pg_proc WHERE proname = 'carton_breakout_events_sample_read_guard'`;
    const withBreakout = (caps: Array<[string, string]>): Array<[string, string]> =>
      breakoutKey ? [...caps, ["cartons", "breakout"]] : caps;
    await seedCapabilityUser(sql, RC, "ci_rc", withBreakout([["receiving", "confirm"]]));
    await seedCapabilityUser(sql, PE, "ci_pe", withBreakout([["pick_list", "execute"]]));
    await seedCapabilityUser(sql, DE, "ci_de", withBreakout([["dispatch", "execute"]]));
    await seedCapabilityUser(sql, IR, "ci_ir", [["inventory", "read"]]);
    await seedCapabilityUser(sql, UN, "ci_un", [["locations", "manage"]]);
    await seedCapabilityUser(
      sql,
      IP,
      "ci_ip",
      withBreakout(sampleReadGuard ? [["inspection", "perform"], ["inventory", "read"]] : [["inspection", "perform"]]),
    );
    await seedCapabilityUser(sql, RCP, "ci_rcp", [["receiving", "confirm"], ["pick_list", "execute"]]);
    fx = await seedPalletFixtures(sql, p2.id as string);
    await sql.unsafe(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role; END IF; END $$`);
    await sql.unsafe(`ALTER ROLE service_role BYPASSRLS`);
    await sql.unsafe(`GRANT USAGE ON SCHEMA public, rbac_internal, auth TO service_role`);
    await sql.unsafe(`GRANT SELECT, UPDATE ON public.inventory_units TO service_role`);
    await sql.unsafe(`GRANT SELECT ON public.pallets TO service_role`);
  }, 120_000);

  afterAll(async () => {
    await sql?.end({ timeout: 5 });
  });

  // ============================================================ shape (item 1)
  it("R-SP / 3.4: inventory_units gains nullable pallet_ref uuid -> pallets(id) ON DELETE RESTRICT and nullable integer pallet_position", async () => {
    const cols = await sql`
      SELECT column_name, data_type, is_nullable FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'inventory_units' AND column_name IN ('pallet_ref', 'pallet_position')`;
    const by = Object.fromEntries(cols.map((c) => [c.column_name as string, c]));
    expect(by.pallet_ref, "column pallet_ref").toBeDefined();
    expect(by.pallet_ref.data_type).toBe("uuid");
    expect(by.pallet_ref.is_nullable).toBe("YES");
    expect(by.pallet_position, "column pallet_position").toBeDefined();
    expect(by.pallet_position.data_type).toBe("integer");
    expect(by.pallet_position.is_nullable).toBe("YES");

    const [fk] = await sql`
      SELECT c.confrelid::regclass::text AS target, c.confdeltype AS del
      FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
      WHERE c.conrelid = 'public.inventory_units'::regclass AND c.contype = 'f' AND a.attname = 'pallet_ref'`;
    expect(fk.target).toBe("pallets");
    expect(fk.del).toBe("r"); // RESTRICT
  });

  it("R-SP: pallet_position must be > 0 and pallet_ref must exist", async () => {
    const pid = await pallet("PLT-910001");
    await expect(unit({ carton_id: "PLT-910001-000", pallet_ref: pid, pallet_position: 0 })).rejects.toThrow(/check|violates/i);
    await expect(unit({ carton_id: "PLT-910001--01", pallet_ref: pid, pallet_position: -1 })).rejects.toThrow(/check|violates/i);
    await expect(
      unit({ carton_id: "PLT-X-001", pallet_ref: "00000000-0000-0000-0000-00000000f00d", pallet_position: 1 }),
    ).rejects.toThrow(REAL);
  });

  it("A2: pallet_ref and pallet_position are both-or-neither", async () => {
    const pid = await pallet("PLT-910002");
    await expect(unit({ carton_id: "PLT-910002-001", pallet_ref: pid, pallet_position: null })).rejects.toThrow(REAL);
    await expect(unit({ carton_id: "DSGC-CTN-LEGACY-HALF", pallet_ref: null, pallet_position: 1 })).rejects.toThrow(REAL);
  });

  it("R-SP: a pallet referenced by a carton cannot be deleted (ON DELETE RESTRICT)", async () => {
    const pid = await pallet("PLT-910003");
    await unit({ carton_id: "PLT-910003-001", pallet_ref: pid, pallet_position: 1 });
    // pallets also has its own delete trigger; any rejection other than a missing column proves the guard.
    await expect(sql`DELETE FROM pallets WHERE id = ${pid}`).rejects.toThrow(REAL);
    expect(await sql`SELECT 1 FROM pallets WHERE id = ${pid}`).toHaveLength(1);
  });

  it("R-SP: pallet_position is unique per pallet_ref (partial unique index where both are not null)", async () => {
    const idx = await sql`
      SELECT indexdef FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = 'inventory_units'
        AND indexdef ILIKE '%UNIQUE%' AND indexdef ILIKE '%pallet_ref%' AND indexdef ILIKE '%pallet_position%'`;
    expect(idx.length, "unique index over (pallet_ref, pallet_position)").toBeGreaterThanOrEqual(1);
    expect(String(idx[0].indexdef)).toMatch(/WHERE/i);

    const pid = await pallet("PLT-910004");
    await unit({ carton_id: "PLT-910004-002", pallet_ref: pid, pallet_position: 2 });
    await expect(unit({ carton_id: "PLT-910004-002", pallet_ref: pid, pallet_position: 2 })).rejects.toThrow(/duplicate key|unique/i);
    // different position on the same pallet, and same position on another pallet, are fine
    await expect(unit({ carton_id: "PLT-910004-003", pallet_ref: pid, pallet_position: 3 })).resolves.toBeDefined();
    const other = await pallet("PLT-910005");
    await expect(unit({ carton_id: "PLT-910005-002", pallet_ref: other, pallet_position: 2 })).resolves.toBeDefined();
  });

  it("R-SP: legacy rows with no pallet stay valid, any number of them (NULL pallet_ref/position never collide)", async () => {
    await expect(unit({ carton_id: "DSGC-CTN-LEGACY-aaa111" })).resolves.toBeDefined();
    await expect(unit({ carton_id: "DSGC-CTN-LEGACY-bbb222" })).resolves.toBeDefined();
    const rows = await sql`SELECT pallet_ref, pallet_position, carton_id FROM inventory_units WHERE carton_id LIKE 'DSGC-CTN-LEGACY-%111'`;
    expect(rows[0].pallet_ref).toBeNull();
    expect(rows[0].pallet_position).toBeNull();
    expect(rows[0].carton_id).toBe("DSGC-CTN-LEGACY-aaa111"); // untouched
  });

  // ============================================================ derived identity (item 2)
  it("R-PL-5 / L4: carton_id must equal pallets.pallet_id || '-' || lpad(position, 3, '0') when linked (PLT-000123-007)", async () => {
    const pid = await pallet("PLT-000123", 20);
    const [row] = await unit({ carton_id: "PLT-000123-007", pallet_ref: pid, pallet_position: 7 });
    expect(row.carton_id).toBe("PLT-000123-007");

    await expect(unit({ carton_id: "PLT-000123-08", pallet_ref: pid, pallet_position: 8 })).rejects.toThrow(REAL); // not zero-padded
    await expect(unit({ carton_id: "PLT-000123-009", pallet_ref: pid, pallet_position: 8 })).rejects.toThrow(REAL); // wrong position
    await expect(unit({ carton_id: "PLT-000999-008", pallet_ref: pid, pallet_position: 8 })).rejects.toThrow(REAL); // wrong pallet
    await expect(unit({ carton_id: "DSGC-CTN-LEGACY-zzz", pallet_ref: pid, pallet_position: 8 })).rejects.toThrow(REAL); // legacy id on a linked row
    await expect(unit({ carton_id: "PLT-000123-008", pallet_ref: pid, pallet_position: 8 })).resolves.toBeDefined();
  });

  it("R-PL-5: the identity cannot be broken by a later UPDATE of carton_id, pallet_position or pallet_ref", async () => {
    const pid = await pallet("PLT-000124", 20);
    const other = await pallet("PLT-000125", 20);
    const [u] = await unit({ carton_id: "PLT-000124-004", pallet_ref: pid, pallet_position: 4 });
    const id = u.id as string;
    await expect(sql`UPDATE inventory_units SET carton_id = 'PLT-000124-005' WHERE id = ${id}`).rejects.toThrow(REAL);
    await expect(sql`UPDATE inventory_units SET pallet_position = 5 WHERE id = ${id}`).rejects.toThrow(REAL);
    await expect(sql`UPDATE inventory_units SET pallet_ref = ${other} WHERE id = ${id}`).rejects.toThrow(REAL);
    const [row] = await sql`SELECT carton_id, pallet_position FROM inventory_units WHERE id = ${id}`;
    expect(row.carton_id).toBe("PLT-000124-004");
    expect(row.pallet_position).toBe(4);
  });

  it("R-SP: a carton position cannot exceed the pallet's carton_count", async () => {
    const pid = await pallet("PLT-000126", 5);
    await expect(unit({ carton_id: "PLT-000126-006", pallet_ref: pid, pallet_position: 6 })).rejects.toThrow(REAL);
    await expect(unit({ carton_id: "PLT-000126-005", pallet_ref: pid, pallet_position: 5 })).resolves.toBeDefined();
  });

  // ============================================================ fix round: inventory_units guard (F1, F2, D1)
  describe("fix round: link permission (F1), same-stock link (F2), no truncation at position >= 1000 (D1)", () => {
    /** UPDATE inventory_units as a user in a rolled-back tx. changed=true only when a row was updated without error. */
    async function userUpdate(uid: string, setClause: string, id: string): Promise<{ changed: boolean; error?: string; row?: Record<string, unknown> }> {
      return asUser(sql, uid, async (tx) => {
        try {
          const rows = await tx.unsafe(`UPDATE inventory_units SET ${setClause} WHERE id = '${id}' RETURNING id, carton_id, pallet_ref, pallet_position`);
          return { changed: rows.length > 0, row: rows[0] };
        } catch (e) {
          return { changed: false, error: (e as Error).message };
        }
      });
    }
    const linkSet = (pid: string, palletId: string, pos: number) =>
      `carton_id = '${palletId}-${String(pos).padStart(3, "0")}', pallet_ref = '${pid}', pallet_position = ${pos}`;

    it("F1: pick_list.execute / dispatch.execute WITHOUT receiving.confirm cannot link, or change carton_id / pallet_ref / pallet_position on a legacy unit", async () => {
      const pid = await pallet("PLT-920001", 10);
      for (const uid of [PE, DE]) {
        const [u] = await unit({ carton_id: `DSGC-CTN-LEGACY-f1-${uid.slice(-2)}` });
        const id = u.id as string;
        for (const set of [
          linkSet(pid, "PLT-920001", Number(uid.slice(-2))),
          `carton_id = 'HIJACKED-ID'`,
          `pallet_ref = '${pid}', pallet_position = 9`,
        ]) {
          const r = await userUpdate(uid, set, id);
          expect(r.changed, `${uid}: ${set}`).toBe(false);
          expect(r.error ?? "").toMatch(REAL);
        }
        const [row] = await sql`SELECT carton_id, pallet_ref, pallet_position FROM inventory_units WHERE id = ${id}`;
        expect(row.carton_id).toBe(`DSGC-CTN-LEGACY-f1-${uid.slice(-2)}`);
        expect(row.pallet_ref).toBeNull();
        expect(row.pallet_position).toBeNull();
      }
    });

    it("F1 control: a pick_list.execute user can still update unrelated columns of a unit", async () => {
      const [u] = await unit({ carton_id: "DSGC-CTN-LEGACY-f1-ctl" });
      expect((await userUpdate(PE, `updated_at = now()`, u.id as string)).changed).toBe(true);
    });

    it("F1: a user holding receiving.confirm (plus pick_list.execute for the UPDATE policy) can link a legacy unit, carton_id set to the derived value in the same UPDATE", async () => {
      const pid = await pallet("PLT-920002", 10);
      const [u] = await unit({ carton_id: "DSGC-CTN-LEGACY-f1-link" });
      const r = await userUpdate(RCP, linkSet(pid, "PLT-920002", 3), u.id as string);
      expect(r.error ?? "").toBe("");
      expect(r.changed).toBe(true);
      expect(r.row).toMatchObject({ carton_id: "PLT-920002-003", pallet_ref: pid, pallet_position: 3 });
    });

    // F1b dropped by ruling (2026-12-11): the inventory_units UPDATE policy is not widened for a
    // receiving.confirm-only link. Linking an existing unit is a service/backfill step; a receiving
    // user links by INSERTing the unit with its pallet attached.

    it("F1: the owner/superuser and service_role connections stay allowed to link (mirrors the api_role expression in pallets_update_guard)", async () => {
      const pid = await pallet("PLT-920004", 10);
      for (const [role, pos] of [[null, 1], ["service_role", 2]] as const) {
        const [u] = await unit({ carton_id: `DSGC-CTN-LEGACY-f1-${role ?? "owner"}` });
        const r = await attempt(sql, role, `UPDATE inventory_units SET ${linkSet(pid, "PLT-920004", pos)} WHERE id = '${u.id}'`);
        expect(r.ok && r.rows > 0, `${role ?? "owner"}: ${r.error}`).toBe(true);
      }
    });

    it("F1: a new login role with table privileges and no JWT (fails closed) cannot link a unit", async () => {
      const pid = await pallet("PLT-920005", 10);
      const [u] = await unit({ carton_id: "DSGC-CTN-LEGACY-f1-failclosed" });
      await sql.unsafe(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ci_other') THEN CREATE ROLE ci_other LOGIN BYPASSRLS; END IF; END $$`);
      await sql.unsafe(`GRANT USAGE ON SCHEMA public, rbac_internal, auth TO ci_other`);
      await sql.unsafe(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA rbac_internal TO ci_other`);
      await sql.unsafe(`GRANT SELECT, UPDATE ON public.inventory_units TO ci_other`);
      const r = await attempt(sql, "ci_other", `UPDATE inventory_units SET ${linkSet(pid, "PLT-920005", 1)} WHERE id = '${u.id}'`);
      expect(r.ok && r.rows > 0, r.error).toBe(false);
      expect(r.error ?? "").not.toMatch(/permission denied for (table|schema|function)/i);
    });

    it("F2: a unit can only link to a pallet of the SAME lot (and so the same item); a different lot or item is rejected on INSERT and UPDATE", async () => {
      const pid = await pallet("PLT-921001", 10); // lotA, item1
      for (const [label, lot] of [["different lot, same item", fx.lotB], ["same lot number, other lots row", fx.lotA2], ["different item", fx.lotItem2]] as const) {
        await expect(
          unit({ carton_id: "PLT-921001-001", pallet_ref: pid, pallet_position: 1, lot_id: lot }),
          `insert, ${label}`,
        ).rejects.toThrow(REAL);
        const [legacyUnit] = await unit({ carton_id: `DSGC-CTN-LEGACY-f2-${lot.slice(-4)}`, lot_id: lot });
        await expect(
          sql.unsafe(`UPDATE inventory_units SET ${linkSet(pid, "PLT-921001", 1)} WHERE id = '${legacyUnit.id}'`),
          `update, ${label}`,
        ).rejects.toThrow(REAL);
      }
      await expect(unit({ carton_id: "PLT-921001-001", pallet_ref: pid, pallet_position: 1 })).resolves.toBeDefined(); // control: same lot
    });

    it("F2: a unit cannot link to a released or consumed pallet (INSERT and UPDATE)", async () => {
      for (const [status, n] of [["released", 921002], ["consumed", 921003]] as const) {
        const [p] = await insertPallet(fx, { pallet_id: `PLT-${n}`, carton_count: 10, status }, sql);
        const pid = p.id as string;
        await expect(unit({ carton_id: `PLT-${n}-001`, pallet_ref: pid, pallet_position: 1 }), `insert on ${status}`).rejects.toThrow(REAL);
        const [legacyUnit] = await unit({ carton_id: `DSGC-CTN-LEGACY-f2-${status}` });
        await expect(
          sql.unsafe(`UPDATE inventory_units SET ${linkSet(pid, `PLT-${n}`, 1)} WHERE id = '${legacyUnit.id}'`),
          `update on ${status}`,
        ).rejects.toThrow(REAL);
      }
    });

    it("D1: position >= 1000 does not truncate - lpad to a minimum of 3 digits (7 -> 007, 1000 -> 1000)", async () => {
      const pid = await pallet("PLT-922000", 1200);
      await expect(unit({ carton_id: "PLT-922000-100", pallet_ref: pid, pallet_position: 1000 })).rejects.toThrow(REAL);
      await expect(unit({ carton_id: "PLT-922000-1000", pallet_ref: pid, pallet_position: 1000 })).resolves.toBeDefined();
      await expect(unit({ carton_id: "PLT-922000-120", pallet_ref: pid, pallet_position: 1200 })).rejects.toThrow(REAL);
      await expect(unit({ carton_id: "PLT-922000-1200", pallet_ref: pid, pallet_position: 1200 })).resolves.toBeDefined();
      await expect(unit({ carton_id: "PLT-922000-007", pallet_ref: pid, pallet_position: 7 })).resolves.toBeDefined();
    });
  });

  // ============================================================ second fix round: M1 no pallet-data leak, L6 locking
  describe("M1 identity guard does not leak pallet data; L6 pallet row is locked while linking", () => {
    const SECRET_ID = "PLT-930001";
    const SECRET_COUNT = 777;
    let secretPallet: string;

    /** Run an UPDATE as a user and return the error (message + code) it raised, or null if it succeeded. */
    async function errorOf(uid: string, setClause: string, id: string): Promise<{ message: string; code?: string } | null> {
      return asUser(sql, uid, async (tx) => {
        try {
          await tx.unsafe(`UPDATE inventory_units SET ${setClause} WHERE id = '${id}'`);
          return null;
        } catch (e) {
          return { message: (e as Error).message, code: (e as { code?: string }).code };
        }
      });
    }
    const noLeak = (msg: string) => {
      expect(msg).not.toContain(SECRET_ID);
      expect(msg).not.toContain(String(SECRET_COUNT));
      expect(msg.toLowerCase()).not.toContain("expected");
    };

    beforeAll(async () => {
      secretPallet = await pallet(SECRET_ID, SECRET_COUNT);
    });

    it("M1: a pick_list.execute / dispatch.execute user (no receiving.confirm) gets the PERMISSION error, with no pallet data, for a real pallet and a wrong or right carton_id", async () => {
      for (const uid of [PE, DE]) {
        for (const [label, carton, pos] of [["right carton_id", `${SECRET_ID}-005`, 5], ["wrong carton_id", "WRONG-ID", 5], ["position above carton_count", `${SECRET_ID}-800`, 800]] as const) {
          const [u] = await unit({ carton_id: `DSGC-CTN-LEGACY-m1-${uid.slice(-2)}-${pos}-${label.replace(/\W/g, "")}` });
          const err = await errorOf(uid, `carton_id = '${carton}', pallet_ref = '${secretPallet}', pallet_position = ${pos}`, u.id as string);
          expect(err, `${uid} ${label}: must be rejected`).not.toBeNull();
          expect(err!.code, `${uid} ${label}`).toBe("42501"); // insufficient_privilege
          expect(err!.message, `${uid} ${label}`).toMatch(/receiving\.confirm|permission|privilege|not allowed/i);
          noLeak(err!.message);
        }
      }
    });

    it("M1: a receiving.confirm user with a WRONG carton_id gets a validation error that echoes neither the pallet's pallet_id nor its carton_count", async () => {
      const [u] = await unit({ carton_id: "DSGC-CTN-LEGACY-m1-rc" });
      const err = await errorOf(RCP, `carton_id = 'WRONG-ID', pallet_ref = '${secretPallet}', pallet_position = 5`, u.id as string);
      expect(err, "must be rejected").not.toBeNull();
      expect(err!.message).toMatch(/carton_id|violates|pallet/i);
      noLeak(err!.message);
      const [u2] = await unit({ carton_id: "DSGC-CTN-LEGACY-m1-rc2" });
      const over = await errorOf(RCP, `carton_id = '${SECRET_ID}-800', pallet_ref = '${secretPallet}', pallet_position = 800`, u2.id as string);
      expect(over, "position above carton_count must be rejected").not.toBeNull();
      noLeak(over!.message);
    });

    it("M1: the permission guard trigger fires before the identity guard (BEFORE row triggers fire in name order)", async () => {
      const rows = await sql`
        SELECT tgname FROM pg_trigger
        WHERE tgrelid = 'public.inventory_units'::regclass AND NOT tgisinternal
          AND (tgtype & 2) = 2 AND (tgtype & 1) = 1
          AND (tgname ILIKE '%permission%' OR tgname ILIKE '%identity%')`;
      const names = rows.map((r) => r.tgname as string);
      const perm = names.find((n) => /permission/i.test(n));
      const ident = names.find((n) => /identity/i.test(n));
      expect(perm, "permission guard trigger").toBeDefined();
      expect(ident, "identity guard trigger").toBeDefined();
      expect([perm!, ident!].sort()[0], `fires first by name: ${names.join(", ")}`).toBe(perm);
    });

    it("L6: the pallet SELECT inside the identity guard locks the row (FOR SHARE / FOR KEY SHARE / FOR UPDATE)", async () => {
      const [fn] = await sql`SELECT prosrc FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname = 'inventory_units_pallet_identity_guard'`;
      const src = String(fn.prosrc).replace(/\s+/g, " ").toLowerCase();
      expect(src).toMatch(/from public\.pallets[^;]*\bfor (key share|share|update)\b/);
    });

    it("L6 (two connections): a link INSERT blocks while another transaction holds the pallet FOR UPDATE and releases it, then fails once that commits", async () => {
      const [p] = await insertPallet(fx, { pallet_id: "PLT-930002", carton_count: 10 }, sql);
      const pid = p.id as string;
      const loc = await newLoc();
      const a = connect();
      const b = connect();
      let releaseA!: () => void;
      const gate = new Promise<void>((r) => (releaseA = r));
      let locked!: () => void;
      const lockedP = new Promise<void>((r) => (locked = r));
      const txA = a
        .begin(async (tx) => {
          await tx.unsafe(`SELECT id FROM pallets WHERE id = '${pid}' FOR UPDATE`);
          await tx.unsafe(`UPDATE pallets SET status = 'released' WHERE id = '${pid}'`);
          locked();
          await gate;
        })
        .catch((e) => {
          throw e;
        });
      txA.catch(() => undefined);
      try {
        await lockedP;
        const link = `INSERT INTO inventory_units (unit_id, unit_index, wrr_item_id, lot_id, location_id, carton_id, pallet_ref, pallet_position)
          VALUES (gen_random_uuid(), 990001, '${fx.wrrItemMain}', '${fx.lotA}', '${loc}', 'PLT-930002-001', '${pid}', 1)`;
        // B's statement starts while A holds the uncommitted release. With a locking read in the guard it
        // waits, then re-reads the pallet after A commits and is rejected. With a plain MVCC read it sees
        // the stale 'active' row and the insert is accepted (the FK key-share lock only delays it).
        let settled = false;
        const outcome = b.unsafe(link).then(
          () => "ok",
          (e: Error) => e.message,
        );
        void outcome.then(() => (settled = true));
        await new Promise((r) => setTimeout(r, 700));
        expect(settled, "link INSERT must still be waiting on the pallet row lock").toBe(false);
        releaseA();
        await txA;
        const result = await outcome;
        expect(result, "link INSERT must be rejected once the release commits").not.toBe("ok");
        expect(result).toMatch(REAL);
      } finally {
        releaseA();
        await txA.catch(() => undefined);
        await a.end({ timeout: 5 });
        await b.end({ timeout: 5 });
      }
    });
  });

  // ============================================================ third fix round, gap 1: lot_id frozen on a linked unit
  describe("gap 1: inventory_units.lot_id is immutable while the unit is pallet-linked", () => {
    async function userUpd(uid: string, setClause: string, id: string): Promise<{ changed: boolean; error?: string }> {
      return asUser(sql, uid, async (tx) => {
        try {
          const rows = await tx.unsafe(`UPDATE inventory_units SET ${setClause} WHERE id = '${id}' RETURNING id`);
          return { changed: rows.length > 0 };
        } catch (e) {
          return { changed: false, error: (e as Error).message };
        }
      });
    }
    async function linkedUnit(palletId: string, pos: number) {
      const pid = await pallet(palletId, 10);
      const [u] = await unit({ carton_id: `${palletId}-${String(pos).padStart(3, "0")}`, pallet_ref: pid, pallet_position: pos });
      return u.id as string;
    }

    it("gap 1: pick_list.execute / dispatch.execute cannot change lot_id of a linked unit", async () => {
      const id = await linkedUnit("PLT-940001", 1);
      for (const uid of [PE, DE]) {
        const r = await userUpd(uid, `lot_id = '${fx.lotB}'`, id);
        expect(r.changed, `${uid}`).toBe(false);
        expect(r.error ?? "").toMatch(REAL);
      }
      const [row] = await sql`SELECT lot_id FROM inventory_units WHERE id = ${id}`;
      expect(row.lot_id).toBe(fx.lotA);
    });

    it("gap 1: the owner/superuser and service_role cannot change lot_id of a linked unit either (like the other identity freezes)", async () => {
      const id = await linkedUnit("PLT-940002", 1);
      for (const role of [null, "service_role"]) {
        const r = await attempt(sql, role, `UPDATE inventory_units SET lot_id = '${fx.lotB}' WHERE id = '${id}'`);
        expect(r.ok && r.rows > 0, `${role ?? "owner"}`).toBe(false);
        expect(r.error ?? "", `${role ?? "owner"}`).toMatch(/^(?!.*(does not exist|permission denied))/s);
      }
      const [row] = await sql`SELECT lot_id FROM inventory_units WHERE id = ${id}`;
      expect(row.lot_id).toBe(fx.lotA);
    });

    it("gap 1 controls: an unlinked unit may still change lot_id, and a status-only update on a linked unit still works", async () => {
      const [legacyUnit] = await unit({ carton_id: "DSGC-CTN-LEGACY-gap1" });
      const r = await userUpd(PE, `lot_id = '${fx.lotB}'`, legacyUnit.id as string);
      expect(r.error ?? "").toBe("");
      expect(r.changed).toBe(true);

      const id = await linkedUnit("PLT-940003", 1);
      const st = await userUpd(PE, `status = 'quarantined'`, id);
      expect(st.error ?? "").toBe("");
      expect(st.changed).toBe(true);
    });
  });

  // ============================================================ carton_breakout_events (item 3)
  describe("carton_breakout_events", () => {
    let unitRow: string;
    let cartonId: string;
    let palletRow: string;
    let fromLoc: string; // the unit's CURRENT location (F3: the trigger takes from_location from the unit)
    let toLoc: string;
    let legacy: { id: string; carton: string; loc: string }; // unlinked unit

    beforeAll(async () => {
      palletRow = await pallet("PLT-000200", 10);
      const [u] = await unit({ carton_id: "PLT-000200-001", pallet_ref: palletRow, pallet_position: 1 });
      unitRow = u.id as string;
      cartonId = u.carton_id as string;
      fromLoc = u.location_id as string;
      toLoc = await newLoc();
      const [l] = await unit({ carton_id: "DSGC-CTN-LEGACY-breakout" });
      legacy = { id: l.id as string, carton: l.carton_id as string, loc: l.location_id as string };
      // Fixture (full chain): 0091 requires an open inspection case on the
      // sampled carton's lot for reason 'inspection_sample'. Open one on the
      // lot these units belong to (fx.lotA). Harmless at this suite's own target.
      await sql`INSERT INTO inspection_cases (context_type, source_ref_type, source_ref_id, lot_id, item_id, party_id, flow_type, opened_by)
        SELECT 'transfer', 'transfer_line', gen_random_uuid(), ${fx.lotA}, ${fx.itemId}, wd.vendor_party_id, 'vmi', ${STAFF_ID}
        FROM wrr_items wi JOIN wrr_documents wd ON wd.id = wi.wrr_id WHERE wi.id = ${fx.wrrItemMain}`;
    });

    const ev = (
      db: Sql,
      performer: string,
      over: { reason?: string; to?: string | null; pallet?: string | null; carton?: string; from?: string; unitId?: string } = {},
    ) =>
      db`INSERT INTO carton_breakout_events
           (inventory_unit_id, carton_id, pallet_ref, from_location_id, to_location_id, reason,
            source_ref_type, source_ref_id, performed_by_user_id)
         VALUES (${over.unitId ?? unitRow}, ${over.carton ?? cartonId}, ${over.pallet === undefined ? palletRow : over.pallet},
                 ${over.from ?? fromLoc}, ${over.to === undefined ? toLoc : over.to}, ${over.reason ?? "pick"},
                 NULL, NULL, ${performer})
         RETURNING id`;

    it("has the specified columns, with nullable pallet_ref, to_location_id, source_ref_type and source_ref_id", async () => {
      const cols = await sql`
        SELECT column_name, is_nullable FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'carton_breakout_events'`;
      const by = Object.fromEntries(cols.map((c) => [c.column_name as string, c.is_nullable as string]));
      for (const c of [
        "id", "inventory_unit_id", "carton_id", "pallet_ref", "from_location_id", "to_location_id",
        "reason", "source_ref_type", "source_ref_id", "performed_by_user_id", "created_at",
      ]) {
        expect(by[c], `column ${c}`).toBeDefined();
      }
      for (const c of ["pallet_ref", "to_location_id", "source_ref_type", "source_ref_id"]) expect(by[c], c).toBe("YES");
      for (const c of ["inventory_unit_id", "carton_id", "from_location_id", "reason", "performed_by_user_id", "created_at"]) {
        expect(by[c], c).toBe("NO");
      }
    });

    it("reason accepts exactly pick, inspection_sample, damaged, supervisor_check, withdrawal", async () => {
      for (const r of ["pick", "inspection_sample", "damaged", "supervisor_check", "withdrawal"]) {
        await expect(ev(sql, STAFF_ID, { reason: r }), r).resolves.toBeDefined();
      }
      await expect(ev(sql, STAFF_ID, { reason: "lost" })).rejects.toThrow(/check|violates/i);
    });

    it("accepts a null pallet_ref and null to_location_id; rejects a bad unit/pallet/location reference", async () => {
      // (updated for F3: pallet_ref is taken from the unit, so a null pallet_ref is only valid for an UNLINKED unit)
      await expect(
        ev(sql, STAFF_ID, { pallet: null, to: null, unitId: legacy.id, carton: legacy.carton, from: legacy.loc }),
      ).resolves.toBeDefined();
      await expect(
        sql`INSERT INTO carton_breakout_events (inventory_unit_id, carton_id, from_location_id, reason, performed_by_user_id)
            VALUES ('00000000-0000-0000-0000-00000000dead', 'X', ${fromLoc}, 'pick', ${STAFF_ID})`,
      ).rejects.toThrow(/foreign key|violates/i);
    });

    it("RLS enabled and forced; anon and PUBLIC hold nothing", async () => {
      const [t] = await sql`SELECT relrowsecurity, relforcerowsecurity FROM pg_class
        WHERE relname = 'carton_breakout_events' AND relnamespace = 'public'::regnamespace`;
      expect(t.relrowsecurity).toBe(true);
      expect(t.relforcerowsecurity).toBe(true);
      const [a] = await sql`SELECT has_table_privilege('anon', 'public.carton_breakout_events', 'SELECT') AS s`;
      expect(a.s).toBe(false);
    });

    it("INSERT allowed with receiving.confirm, pick_list.execute or dispatch.execute (reason 'damaged' is open to all; F3b narrows the other reasons)", async () => {
      for (const uid of [RC, PE, DE, STAFF_ID]) {
        const rows = await asUser(sql, uid, (tx) => ev(tx, uid, { reason: "damaged" }));
        expect(rows, `user ${uid}`).toHaveLength(1);
      }
    });

    it("INSERT denied for inventory.read only, unrelated capabilities, no-role and party-scoped users", async () => {
      for (const uid of [IR, UN, NOBODY_ID, PARTY_USER_ID]) {
        await expect(asUser(sql, uid, (tx) => ev(tx, uid)), `user ${uid}`).rejects.toThrow(
          /row-level security|permission denied|violates/i,
        );
      }
    });

    // Product Owner decision 2026-12-11: the performer is server-attributed.
    it("INSERT is rejected when performed_by_user_id names another user", async () => {
      for (const [uid, other] of [[RC, PE], [PE, RC], [DE, STAFF_ID]] as const) {
        await expect(asUser(sql, uid, (tx) => ev(tx, other)), `user ${uid} as ${other}`).rejects.toThrow(
          /row-level security/i,
        );
      }
    });

    it("performed_by_user_id defaults to the caller when omitted", async () => {
      // 'damaged' is open to all four holders; pallet_ref is explicit because the unit is pallet-linked
      // and the insert guard (F3) rejects a NULL pallet_ref for it.
      for (const uid of [RC, PE, DE]) {
        const rows = await asUser(
          sql,
          uid,
          (tx) => tx`INSERT INTO carton_breakout_events (inventory_unit_id, carton_id, pallet_ref, from_location_id, reason)
                     VALUES (${unitRow}, ${cartonId}, ${palletRow}, ${fromLoc}, 'damaged')
                     RETURNING performed_by_user_id`,
        );
        expect(rows[0].performed_by_user_id, `user ${uid}`).toBe(uid);
      }
    });

    it("a writer without inventory.read can read back only their own rows", async () => {
      await ev(sql, STAFF_ID);
      const rows = await asUser(sql, RC, async (tx) => {
        await ev(tx, RC, { reason: "damaged" });
        return tx`SELECT performed_by_user_id FROM carton_breakout_events`;
      });
      expect(rows.length).toBeGreaterThanOrEqual(1);
      for (const r of rows) expect(r.performed_by_user_id).toBe(RC);
    });

    it("SELECT allowed with inventory.read; denied for users without it", async () => {
      await ev(sql, STAFF_ID);
      const ok = await asUser(sql, IR, (tx) => tx`SELECT id FROM carton_breakout_events`);
      expect(ok.length).toBeGreaterThanOrEqual(1);
      for (const uid of [NOBODY_ID, PARTY_USER_ID, UN, RC]) {
        // RC holds receiving.confirm only (no inventory.read), so it can write but not read.
        const rows = await asUser(sql, uid, (tx) => tx`SELECT id FROM carton_breakout_events`);
        expect(rows, `user ${uid}`).toHaveLength(0);
      }
    });

    it("append-only: authenticated has no UPDATE/DELETE privilege or policy, and attempts change nothing", async () => {
      const [priv] = await sql`SELECT
        has_table_privilege('authenticated', 'public.carton_breakout_events', 'UPDATE') AS u,
        has_table_privilege('authenticated', 'public.carton_breakout_events', 'DELETE') AS d`;
      expect(priv.u).toBe(false);
      expect(priv.d).toBe(false);
      const pol = await sql`SELECT policyname FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'carton_breakout_events' AND cmd IN ('UPDATE', 'DELETE', 'ALL')`;
      expect(pol).toHaveLength(0);
      // the table must actually exist with policies (otherwise the empty result above proves nothing)
      expect((await sql`SELECT 1 FROM pg_policies WHERE tablename = 'carton_breakout_events'`).length).toBeGreaterThan(0);

      const [e] = await ev(sql, STAFF_ID);
      for (const uid of [STAFF_ID, RC, PE, DE, IR]) {
        const upd = await asUser(sql, uid, async (tx) => {
          try {
            return await tx`UPDATE carton_breakout_events SET reason = 'damaged' WHERE id = ${e.id as string} RETURNING id`;
          } catch {
            return [];
          }
        });
        expect(upd, `update by ${uid}`).toHaveLength(0);
        const del = await asUser(sql, uid, async (tx) => {
          try {
            return await tx`DELETE FROM carton_breakout_events WHERE id = ${e.id as string} RETURNING id`;
          } catch {
            return [];
          }
        });
        expect(del, `delete by ${uid}`).toHaveLength(0);
      }
      const [row] = await sql`SELECT reason FROM carton_breakout_events WHERE id = ${e.id}`;
      expect(row.reason).toBe("pick");
    });
    // ---------------------------------------------------------------- F3
    it("F3: carton_id, pallet_ref and from_location must match the referenced unit; a mismatch is REJECTED", async () => {
      const [otherPallet] = await insertPallet(fx, { pallet_id: "PLT-000201", carton_count: 5 }, sql);
      await expect(asUser(sql, DE, (tx) => ev(tx, DE, { reason: "withdrawal", carton: "PLT-999999-001" })), "carton_id").rejects.toThrow(REAL);
      await expect(asUser(sql, DE, (tx) => ev(tx, DE, { reason: "withdrawal", pallet: otherPallet.id as string })), "pallet_ref").rejects.toThrow(REAL);
      await expect(asUser(sql, DE, (tx) => ev(tx, DE, { reason: "withdrawal", pallet: null })), "null pallet on a linked unit").rejects.toThrow(REAL);
      await expect(asUser(sql, DE, (tx) => ev(tx, DE, { reason: "withdrawal", from: toLoc })), "from_location_id").rejects.toThrow(REAL);
      // none of the above may have been rejected by the permission policy: the matching insert is accepted
      await expect(asUser(sql, DE, (tx) => ev(tx, DE, { reason: "withdrawal" }))).resolves.toHaveLength(1);
    });

    it("F3: created_at supplied by the client is ignored (backdating), forced to now()", async () => {
      const rows = await asUser(
        sql,
        DE,
        (tx) => tx`INSERT INTO carton_breakout_events
          (inventory_unit_id, carton_id, pallet_ref, from_location_id, reason, performed_by_user_id, created_at)
          VALUES (${unitRow}, ${cartonId}, ${palletRow}, ${fromLoc}, 'withdrawal', ${DE}, now() - interval '30 days')
          RETURNING extract(epoch from (now() - created_at)) AS age_seconds`,
      );
      expect(Number(rows[0].age_seconds)).toBeLessThan(5);
    });

    // ---------------------------------------------------------------- F3b
    describe("F3b reason-to-permission mapping", () => {
      const holders: Record<string, string> = { RC, PE, DE, IP };
      const allowed: Record<string, string[]> = {
        pick: ["PE"],
        withdrawal: ["DE"],
        inspection_sample: ["IP"],
        damaged: ["RC", "PE", "DE", "IP"],
        supervisor_check: ["RC", "PE", "DE", "IP"],
      };
      for (const [reason, ok] of Object.entries(allowed)) {
        for (const [name, uid] of Object.entries(holders)) {
          const should = ok.includes(name);
          it(`F3b: ${name} ${should ? "can" : "cannot"} insert reason '${reason}'`, async () => {
            const attemptInsert = asUser(sql, uid, (tx) => ev(tx, uid, { reason }));
            if (should) await expect(attemptInsert).resolves.toHaveLength(1);
            else await expect(attemptInsert).rejects.toThrow(/row-level security|permission denied|insufficient|violates/i);
          });
        }
      }
    });

    // ---------------------------------------------------------------- F6 / D2 (keep LAST: exercises TRUNCATE)
    describe("F6 / D2 TRUNCATE and privileges for every role", () => {
      it("D2: service_role holds no TRUNCATE, DELETE or UPDATE privilege on carton_breakout_events", async () => {
        for (const priv of ["TRUNCATE", "DELETE", "UPDATE"]) {
          const [r] = await sql`SELECT has_table_privilege('service_role', 'public.carton_breakout_events', ${priv}) AS has`;
          expect(r.has, priv).toBe(false);
        }
      });

      it("F6: TRUNCATE is rejected for the owner/superuser and for service_role even when privileged, by a guard (not a missing grant)", async () => {
        await sql.unsafe(`GRANT TRUNCATE, DELETE, UPDATE ON public.carton_breakout_events TO service_role`);
        try {
          await ev(sql, STAFF_ID, { reason: "damaged" });
          for (const role of [null, "service_role"]) {
            const r = await attempt(sql, role, `TRUNCATE public.carton_breakout_events`);
            expect(r.ok, `${role ?? "owner"} truncate`).toBe(false);
            expect(r.error ?? "", `${role ?? "owner"} truncate`).toMatch(/^(?!.*permission denied)/s);
          }
          expect((await sql`SELECT count(*)::int AS n FROM carton_breakout_events`)[0].n).toBeGreaterThan(0);
        } finally {
          await sql.unsafe(`REVOKE TRUNCATE, DELETE, UPDATE ON public.carton_breakout_events FROM service_role`);
        }
      });
    });
  });
});

// RED-step real-Postgres tests for the (not yet written) migration
// 0082_inspection_cases_per_lot_group.sql.
//
// Traceability:
//   specs/23-carton-level-traceability/amendment-inspection-sampling-and-holds.md
//     I1    one inspection case per lot group at receiving (line with 3 lot groups -> 3 cases)
//     R-IN-1 Inspection destination creates one case per lot group
//     R-IN-2 a case records the lot segment (lots.id via inspection_cases.lot_id, already present)
//   supabase/migrations 0013 (table), 0014/0017 (RLS), 0031 (inbound backfill), 0076, 0077 (receiving_lot_groups)
//
// The migration is located by NAME (/_inspection_cases_per_lot_group\.sql$/). Everything before it is applied,
// legacy cases + lot groups are seeded, then the migration is applied so the backfill runs on real rows.
// Requires TEST_DATABASE_URL (disposable Postgres).
//
// ASSUMPTIONS (spec silent):
//   A1 "one case per group" counts open, passed and failed cases; a CANCELLED case frees the group
//      (so a re-opened case can follow). Hence the unique index is partial on status <> 'cancelled'.
//   A2 Stored-stock (no lot group) uniqueness is NOT tested: inspection_cases.context_type is CHECKed to
//      ('inbound','transfer') in 0013 - no stored-stock context exists. FLAGGED as it.todo below.
//   A3 Backfill: only context 'inbound' / source_ref_type 'wrr_item' cases, and only when the line has exactly
//      one receiving_lot_groups row with destination 'inspection' (other-destination groups are ignored).

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "postgres";
import {
  NOBODY_ID,
  PARTY_USER_ID,
  STAFF_ID,
  migrationsBefore,
  applyMigrations,
  asUser,
  attempt,
  connect,
  findMigration,
  hasLiveDb,
  resetDatabase,
  seedAuthUsers,
  seedCapabilityUser,
  seedPalletFixtures,
  type PalletFixtures,
} from "./helpers/real-postgres";

const U = (n: number) => `dddddddd-dddd-dddd-dddd-${String(n).padStart(12, "0")}`;
const IPA = U(1); // inspection.perform only
const TV = U(2); // transfer.view only
const UN = U(3); // unrelated
const RES = U(4); // inspection.resolve + inspection.perform (passes the case UPDATE policy)

describe.skipIf(!hasLiveDb)("0082 inspection cases per lot group (real Postgres)", () => {
  let sql: Sql;
  let fx: PalletFixtures;
  let partyId: string;
  let w3: string; // extra WRR line with a storage-only group
  let lotW3: string;
  const g: Record<string, string> = {}; // lot group ids
  const c: Record<string, string> = {}; // legacy case ids
  const bf: Record<string, string> = {}; // backfill-guard legacy case ids (fourth fix round)
  const bfGroup: Record<string, string> = {};
  let lotSeq = 0;

  const groupInfo = new Map<string, { wrrItem: string; lot: string }>();
  const lotByGroup = new Map<string, string>();

  // Fixture (full chain 0001-0093): 0086 adds receiving_lot_groups.scan_mode
  // NOT NULL with no default (the commit code must supply the item's mode).
  // Supply 'pallet' when the column exists; at this suite's own target it does not.
  // Checked on every call (not memoised): groups are created both before and
  // after the target is applied.
  async function newGroup(wrrItem: string, lot: string, destination: string): Promise<string> {
    const groupHasScanMode = (await sql`SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'receiving_lot_groups' AND column_name = 'scan_mode'`).length > 0;
    const [r] = groupHasScanMode
      ? await sql`INSERT INTO receiving_lot_groups (wrr_item_id, lot_number, carton_count, quantity, destination, scan_mode)
          VALUES (${wrrItem}, ${lot}, 2, 20, ${destination}, 'pallet') RETURNING id`
      : await sql`INSERT INTO receiving_lot_groups (wrr_item_id, lot_number, carton_count, quantity, destination)
          VALUES (${wrrItem}, ${lot}, 2, 20, ${destination}) RETURNING id`;
    groupInfo.set(r.id as string, { wrrItem, lot });
    return r.id as string;
  }

  /** (F5) The lots row for a group: same lot_number as the group, on the group's line. Memoised per group. */
  async function lotFor(gid: string): Promise<string> {
    const hit = lotByGroup.get(gid);
    if (hit) return hit;
    const info = groupInfo.get(gid)!;
    const [r] = await sql`INSERT INTO lots (lot_number, wrr_item_id, item_id, flow_type, status)
      VALUES (${info.lot}, ${info.wrrItem}, ${fx.itemId}, 'vmi', 'quarantined') RETURNING id`;
    lotByGroup.set(gid, r.id as string);
    return r.id as string;
  }

  async function newLot(wrrItem: string, status = "quarantined"): Promise<string> {
    lotSeq += 1;
    const [r] = await sql`INSERT INTO lots (lot_number, wrr_item_id, item_id, flow_type, status)
      VALUES (${"LG-LOT-" + lotSeq}, ${wrrItem}, ${fx.itemId}, 'vmi', ${status}) RETURNING id`;
    return r.id as string;
  }

  const caseInsert = (db: Sql, lotId: string, lotGroupId: string | null, opener: string, status = "open", wrrItem = w3) =>
    db`INSERT INTO inspection_cases
         (context_type, source_ref_type, source_ref_id, lot_id, item_id, party_id, flow_type, status, opened_by, lot_group_id)
       VALUES ('inbound', 'wrr_item', ${wrrItem}, ${lotId}, ${fx.itemId}, ${partyId}, 'vmi', ${status}, ${opener}, ${lotGroupId})
       RETURNING id`;

  beforeAll(async () => {
    sql = connect();
    await resetDatabase(sql);
    const target = findMigration(/_inspection_cases_per_lot_group\.sql$/, "inspection cases per lot group");
    await applyMigrations(sql, migrationsBefore(target));

    const [p2] = await sql`INSERT INTO parties (code, name) VALUES ('LG-OTHER', 'Other Party') RETURNING id`;
    await seedAuthUsers(sql, p2.id as string);
    await seedCapabilityUser(sql, IPA, "lg_ipa", [["inspection", "perform"]]);
    await seedCapabilityUser(sql, TV, "lg_tv", [["transfer", "view"]]);
    await seedCapabilityUser(sql, UN, "lg_un", [["locations", "manage"]]);
    await seedCapabilityUser(sql, RES, "lg_res", [["inspection", "resolve"], ["inspection", "perform"]]);
    await sql.unsafe(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role; END IF; END $$`);
    await sql.unsafe(`ALTER ROLE service_role BYPASSRLS`);
    await sql.unsafe(`GRANT USAGE ON SCHEMA public, rbac_internal, auth TO service_role`);
    await sql.unsafe(`GRANT SELECT, INSERT, UPDATE ON public.inspection_cases TO service_role`);
    await sql.unsafe(`GRANT SELECT ON public.receiving_lot_groups, public.lots TO service_role`);
    fx = await seedPalletFixtures(sql, p2.id as string);
    const [wd] = await sql`SELECT vendor_party_id FROM wrr_documents WHERE wrr_number = 'WRR-PF-1'`;
    partyId = wd.vendor_party_id as string;

    // ---- legacy (pre-0082) groups and cases ----
    // wrrItemMain: exactly one INSPECTION group (+ a storage group that must be ignored) -> backfilled
    g.mainInsp = await newGroup(fx.wrrItemMain, "LOT-A", "inspection");
    g.mainStore = await newGroup(fx.wrrItemMain, "LOT-A-S", "storage");
    // wrrItemOther: TWO inspection groups -> ambiguous, left NULL
    g.otherInsp1 = await newGroup(fx.wrrItemOther, "LOT-X", "inspection");
    g.otherInsp2 = await newGroup(fx.wrrItemOther, "LOT-Y", "inspection");
    // w3: storage group only -> no inspection group, left NULL
    const [wdoc] = await sql`SELECT id FROM wrr_documents WHERE wrr_number = 'WRR-PF-1'`;
    const [line] = await sql`INSERT INTO wrr_items (wrr_id, item_id, lot_number, expected_qty, unit_cbm, uom)
      VALUES (${wdoc.id as string}, ${fx.itemId}, NULL, 40, 0.5, 'CTN') RETURNING id`;
    w3 = line.id as string;
    lotW3 = await newLot(w3);
    g.w3Store = await newGroup(w3, "LOT-W3", "storage");

    const legacyCase = async (key: string, ctx: string, refType: string, refId: string, lotId: string) => {
      const [r] = await sql`INSERT INTO inspection_cases
          (context_type, source_ref_type, source_ref_id, lot_id, item_id, party_id, flow_type, status, opened_by)
        VALUES (${ctx}, ${refType}, ${refId}, ${lotId}, ${fx.itemId}, ${partyId}, 'vmi', 'open', ${STAFF_ID})
        RETURNING id`;
      c[key] = r.id as string;
    };
    await legacyCase("main", "inbound", "wrr_item", fx.wrrItemMain, fx.lotA);
    await legacyCase("other", "inbound", "wrr_item", fx.wrrItemOther, fx.lotA2);
    await legacyCase("w3", "inbound", "wrr_item", w3, lotW3);
    await legacyCase("transfer", "transfer", "transfer_line", "00000000-0000-0000-0000-0000000000aa", fx.lotB);

    // ---- fourth fix round: legacy cases that are the sole case on a one-inspection-group line but must NOT be linked ----
    const [otherParty] = await sql`SELECT id FROM parties WHERE code = 'LG-OTHER'`;
    const bfLine = async (key: string, lotNumber: string) => {
      const [ln] = await sql`INSERT INTO wrr_items (wrr_id, item_id, lot_number, expected_qty, unit_cbm, uom)
        VALUES (${wdoc.id as string}, ${fx.itemId}, NULL, 20, 0.5, 'CTN') RETURNING id`;
      const gid = await newGroup(ln.id as string, lotNumber, "inspection");
      bfGroup[key] = gid;
      return { line: ln.id as string, gid };
    };
    const bfCase = async (key: string, line: string, lot: string, item: string, party: string) => {
      const [r] = await sql`INSERT INTO inspection_cases
          (context_type, source_ref_type, source_ref_id, lot_id, item_id, party_id, flow_type, status, opened_by)
        VALUES ('inbound', 'wrr_item', ${line}, ${lot}, ${item}, ${party}, 'vmi', 'open', ${STAFF_ID}) RETURNING id`;
      bf[key] = r.id as string;
    };
    const mkLot = async (num: string, line: string) => {
      const [r] = await sql`INSERT INTO lots (lot_number, wrr_item_id, item_id, flow_type, status)
        VALUES (${num}, ${line}, ${fx.itemId}, 'vmi', 'quarantined') RETURNING id`;
      return r.id as string;
    };
    {
      const a = await bfLine("a", "LOT-BF-A"); // (a) lot belongs to a DIFFERENT wrr line, same number and item
      await bfCase("a", a.line, await mkLot("LOT-BF-A", fx.wrrItemOther), fx.itemId, partyId);
      const b = await bfLine("b", "LOT-BF-B"); // (b) lot_number differs from the group's
      await bfCase("b", b.line, await mkLot("LOT-BF-B-DIFF", b.line), fx.itemId, partyId);
      const cc = await bfLine("c", "LOT-BF-C"); // (c) case item differs from the line's item
      await bfCase("c", cc.line, await mkLot("LOT-BF-C", cc.line), fx.item2Id, partyId);
      const d = await bfLine("d", "LOT-BF-D"); // (d) case party differs from the WRR vendor
      await bfCase("d", d.line, await mkLot("LOT-BF-D", d.line), fx.itemId, otherParty.id as string);
      const e = await bfLine("e", "LOT-BF-E"); // legitimate: everything matches
      await bfCase("e", e.line, await mkLot("LOT-BF-E", e.line), fx.itemId, partyId);
    }

    await applyMigrations(sql, [target]);
  }, 120_000);

  afterAll(async () => {
    await sql?.end({ timeout: 5 });
  });

  // ============================================================ shape (item 1)
  it("I1: inspection_cases gains nullable lot_group_id uuid -> receiving_lot_groups(id) ON DELETE RESTRICT", async () => {
    const [col] = await sql`SELECT data_type, is_nullable FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'inspection_cases' AND column_name = 'lot_group_id'`;
    expect(col, "column lot_group_id").toBeDefined();
    expect(col.data_type).toBe("uuid");
    expect(col.is_nullable).toBe("YES");
    const [fk] = await sql`
      SELECT c.confrelid::regclass::text AS target, c.confdeltype AS del
      FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
      WHERE c.conrelid = 'public.inspection_cases'::regclass AND c.contype = 'f' AND a.attname = 'lot_group_id'`;
    expect(fk.target).toBe("receiving_lot_groups");
    expect(fk.del).toBe("r");
  });

  it("R-IN-2: no lot_segment_id column is added (the lot segment is the existing lot_id)", async () => {
    const cols = await sql`SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'inspection_cases'`;
    const names = cols.map((r) => r.column_name as string);
    expect(names).toContain("lot_id");
    expect(names).toContain("lot_group_id"); // proves the migration ran, so the next line is meaningful
    expect(names).not.toContain("lot_segment_id");
  });

  it("I1: a lot_group_id must reference a real group, and a group referenced by a case cannot be deleted", async () => {
    const lot = await newLot(w3);
    await expect(caseInsert(sql, lot, "00000000-0000-0000-0000-00000000f00d", STAFF_ID)).rejects.toThrow(/foreign key|violates|not found|does not exist/i);

    const gid = await newGroup(w3, "LOT-FK", "inspection");
    await caseInsert(sql, await lotFor(gid), gid, STAFF_ID);
    await expect(sql`DELETE FROM receiving_lot_groups WHERE id = ${gid}`).rejects.toThrow(/foreign key|violates/i);
  });

  // ============================================================ one case per lot group (item 2)
  it("I1 / R-IN-1: a line with three inspection lot groups can have three cases", async () => {
    const groups = [await newGroup(w3, "LOT-3A", "inspection"), await newGroup(w3, "LOT-3B", "inspection"), await newGroup(w3, "LOT-3C", "inspection")];
    for (const gid of groups) {
      await expect(caseInsert(sql, await lotFor(gid), gid, STAFF_ID), gid).resolves.toHaveLength(1);
    }
    const rows = await sql`SELECT lot_group_id FROM inspection_cases WHERE lot_group_id = ANY(${groups})`;
    expect(rows).toHaveLength(3);
  });

  it("I1: a duplicate case for the same lot group is rejected, whether the first is open, passed or failed", async () => {
    for (const status of ["open", "passed", "failed"]) {
      const gid = await newGroup(w3, `LOT-DUP-${status}`, "inspection");
      await caseInsert(sql, await lotFor(gid), gid, STAFF_ID);
      if (status !== "open") await sql`UPDATE inspection_cases SET status = ${status} WHERE lot_group_id = ${gid}`;
      await expect(caseInsert(sql, await lotFor(gid), gid, STAFF_ID), status).rejects.toThrow(/duplicate key|unique/i);
    }
  });

  it("A1: a cancelled case frees its lot group for a new case", async () => {
    const gid = await newGroup(w3, "LOT-CANCEL", "inspection");
    const lot = await lotFor(gid);
    await caseInsert(sql, lot, gid, STAFF_ID);
    await sql`UPDATE inspection_cases SET status = 'cancelled' WHERE lot_group_id = ${gid}`;
    await expect(caseInsert(sql, lot, gid, STAFF_ID)).resolves.toHaveLength(1);
    await expect(caseInsert(sql, lot, gid, STAFF_ID)).rejects.toThrow(/duplicate key|unique/i);
  });

  it("I1: the uniqueness is a partial unique index on lot_group_id (NULL lot groups are not constrained)", async () => {
    const idx = await sql`SELECT indexdef FROM pg_indexes
      WHERE schemaname = 'public' AND tablename = 'inspection_cases'
        AND indexdef ILIKE '%UNIQUE%' AND indexdef ILIKE '%lot_group_id%'`;
    expect(idx.length).toBeGreaterThanOrEqual(1);
    expect(String(idx[0].indexdef)).toMatch(/WHERE/i);
    const lot = await newLot(w3);
    await expect(caseInsert(sql, lot, null, STAFF_ID)).resolves.toHaveLength(1);
    await expect(caseInsert(sql, lot, null, STAFF_ID)).resolves.toHaveLength(1); // no group => no group uniqueness
  });

  // ============================================================ stored stock (item 3) - FLAGGED
  it.todo(
    "I1 stored stock: at most one OPEN case per lot segment where lot_group_id IS NULL - BLOCKED: inspection_cases.context_type " +
      "is CHECKed to ('inbound','transfer') (0013); no stored-stock context exists. Needs a spec decision/migration before a test can be written.",
  );

  // ============================================================ legacy rows + backfill (item 4)
  it("existing cases are preserved with lot_group_id NULL unless the backfill rule matches", async () => {
    const rows = await sql`SELECT id, lot_group_id FROM inspection_cases WHERE id = ANY(${Object.values(c)})`;
    expect(rows).toHaveLength(4);
  });

  it("backfill: an inbound wrr_item case whose line has exactly one inspection group gets that lot_group_id (storage groups ignored)", async () => {
    const [row] = await sql`SELECT lot_group_id FROM inspection_cases WHERE id = ${c.main}`;
    expect(row.lot_group_id).toBe(g.mainInsp);
  });

  it("backfill: a line with two inspection groups is ambiguous and stays NULL", async () => {
    const [row] = await sql`SELECT lot_group_id FROM inspection_cases WHERE id = ${c.other}`;
    expect(row.lot_group_id).toBeNull();
  });

  it("backfill: a line with no inspection group stays NULL", async () => {
    const [row] = await sql`SELECT lot_group_id FROM inspection_cases WHERE id = ${c.w3}`;
    expect(row.lot_group_id).toBeNull();
  });

  it("backfill: transfer-context cases stay NULL", async () => {
    const [row] = await sql`SELECT lot_group_id FROM inspection_cases WHERE id = ${c.transfer}`;
    expect(row.lot_group_id).toBeNull();
  });

  // ============================================================ RLS (item 5)
  it("RLS: inspection.perform and transfer.view holders can read cases; users without either cannot", async () => {
    for (const uid of [IPA, TV]) {
      const rows = await asUser(sql, uid, (tx) => tx`SELECT id, lot_group_id FROM inspection_cases WHERE id = ${c.main}`);
      expect(rows, `user ${uid}`).toHaveLength(1);
      expect(rows[0].lot_group_id).toBe(g.mainInsp); // new column is readable under the same policy
    }
    for (const uid of [NOBODY_ID, PARTY_USER_ID, UN]) {
      const rows = await asUser(sql, uid, (tx) => tx`SELECT id FROM inspection_cases`);
      expect(rows, `user ${uid}`).toHaveLength(0);
    }
  });

  it("RLS: only inspection.perform can open a case against a lot group, and the duplicate rule applies to it", async () => {
    const gid = await newGroup(w3, "LOT-RLS", "inspection");
    const lot = await lotFor(gid);
    for (const uid of [TV, NOBODY_ID, PARTY_USER_ID, UN]) {
      await expect(asUser(sql, uid, (tx) => caseInsert(tx, lot, gid, uid)), `user ${uid}`).rejects.toThrow(
        /row-level security|permission denied/i,
      );
    }
    const ok = await asUser(sql, IPA, (tx) => caseInsert(tx, lot, gid, IPA));
    expect(ok).toHaveLength(1);
    await caseInsert(sql, lot, gid, STAFF_ID);
    await expect(asUser(sql, IPA, (tx) => caseInsert(tx, lot, gid, IPA))).rejects.toThrow(/duplicate key|unique/i);
  });
  // ============================================================ fix round F5: lot_group_id validation trigger
  describe("F5 lot_group_id is validated and immutable", () => {
    const REJECT = /^(?!.*(does not exist))/s;
    const insertRaw = (
      db: Sql,
      o: { lot: string; group: string | null; opener: string; ctx?: string; refType?: string; refId?: string },
    ) =>
      db`INSERT INTO inspection_cases
           (context_type, source_ref_type, source_ref_id, lot_id, item_id, party_id, flow_type, status, opened_by, lot_group_id)
         VALUES (${o.ctx ?? "inbound"}, ${o.refType ?? "wrr_item"}, ${o.refId ?? w3}, ${o.lot}, ${fx.itemId}, ${partyId}, 'vmi',
                 'open', ${o.opener}, ${o.group})
         RETURNING id`;

    it("F5: a lot group on a DIFFERENT wrr line than the case's source_ref_id is rejected", async () => {
      const gid = await newGroup(fx.wrrItemOther, "LOT-F5-OTHERLINE", "inspection");
      await expect(insertRaw(sql, { lot: await lotFor(gid), group: gid, opener: STAFF_ID })).rejects.toThrow(REJECT);
    });

    it("F5: a lot group whose destination is not 'inspection' is rejected", async () => {
      for (const dest of ["storage", "missing"]) {
        const gid = await newGroup(w3, `LOT-F5-${dest}`, dest);
        await expect(insertRaw(sql, { lot: await lotFor(gid), group: gid, opener: STAFF_ID }), dest).rejects.toThrow(REJECT);
      }
    });

    it("F5: the case's lot (lots.lot_number via lot_id) must carry the group's lot_number", async () => {
      const gid = await newGroup(w3, "LOT-F5-NUM", "inspection");
      const wrongLot = await newLot(w3); // lot_number 'LG-LOT-n' != 'LOT-F5-NUM'
      await expect(insertRaw(sql, { lot: wrongLot, group: gid, opener: STAFF_ID })).rejects.toThrow(REJECT);
      await expect(insertRaw(sql, { lot: await lotFor(gid), group: gid, opener: STAFF_ID })).resolves.toHaveLength(1);
    });

    it("F5: only inbound cases may carry a lot_group_id (transfer-context case is rejected)", async () => {
      const gid = await newGroup(w3, "LOT-F5-XFER", "inspection");
      await expect(
        insertRaw(sql, {
          lot: await lotFor(gid), group: gid, opener: STAFF_ID,
          ctx: "transfer", refType: "transfer_line", refId: "00000000-0000-0000-0000-0000000000bb",
        }),
      ).rejects.toThrow(REJECT);
    });

    it("F5: once set, lot_group_id cannot be changed or cleared (owner connection and inspection.perform user)", async () => {
      const g1 = await newGroup(w3, "LOT-F5-IMM1", "inspection");
      const g2 = await newGroup(w3, "LOT-F5-IMM2", "inspection");
      const [row] = await insertRaw(sql, { lot: await lotFor(g1), group: g1, opener: STAFF_ID });
      const id = row.id as string;
      await expect(sql`UPDATE inspection_cases SET lot_group_id = ${g2} WHERE id = ${id}`, "change").rejects.toThrow(REJECT);
      await expect(sql`UPDATE inspection_cases SET lot_group_id = NULL WHERE id = ${id}`, "clear").rejects.toThrow(REJECT);
      const viaUser = await asUser(sql, IPA, async (tx) => {
        try {
          return await tx`UPDATE inspection_cases SET lot_group_id = NULL WHERE id = ${id} RETURNING id`;
        } catch {
          return [];
        }
      });
      expect(viaUser).toHaveLength(0);
      const [after] = await sql`SELECT lot_group_id FROM inspection_cases WHERE id = ${id}`;
      expect(after.lot_group_id).toBe(g1);
      // unrelated updates still work
      await expect(sql`UPDATE inspection_cases SET status = 'passed' WHERE id = ${id}`).resolves.toBeDefined();
    });

    it("F5: an inspection.perform user cannot use the unique-violation to probe groups on other lines (validation error fires first)", async () => {
      const probe = await newGroup(fx.wrrItemOther, "LOT-F5-PROBE", "inspection");
      // legitimate case on the other line: its party must be that WRR document's vendor (L2 party rule)
      const [ov] = await sql`SELECT d.vendor_party_id FROM wrr_items i JOIN wrr_documents d ON d.id = i.wrr_id WHERE i.id = ${fx.wrrItemOther}`;
      await sql`INSERT INTO inspection_cases
          (context_type, source_ref_type, source_ref_id, lot_id, item_id, party_id, flow_type, status, opened_by, lot_group_id)
        VALUES ('inbound', 'wrr_item', ${fx.wrrItemOther}, ${await lotFor(probe)}, ${fx.itemId}, ${ov.vendor_party_id as string}, 'vmi',
                'open', ${STAFF_ID}, ${probe})`;
      const probeLot = await lotFor(probe);
      let msg = "";
      try {
        await asUser(sql, IPA, (tx) => insertRaw(tx, { lot: probeLot, group: probe, opener: IPA }));
      } catch (e) {
        msg = (e as Error).message;
      }
      expect(msg, "must be rejected").not.toBe("");
      expect(msg).not.toMatch(/duplicate key|unique/i);
      expect(msg).not.toMatch(/does not exist/i);
    });
  });
  // ============================================================ second fix round L2: item/party comparison + column immutability
  describe("L2 lot group guard also compares item and party, and freezes source_ref_id / lot_id / context_type", () => {
    const REJECT = /^(?!.*(does not exist))/s;
    let otherPartyId: string;
    const raw = (db: Sql, o: { lot: string; group: string | null; item?: string; party?: string }) =>
      db`INSERT INTO inspection_cases
           (context_type, source_ref_type, source_ref_id, lot_id, item_id, party_id, flow_type, status, opened_by, lot_group_id)
         VALUES ('inbound', 'wrr_item', ${w3}, ${o.lot}, ${o.item ?? fx.itemId}, ${o.party ?? partyId}, 'vmi', 'open', ${STAFF_ID}, ${o.group})
         RETURNING id`;
    /** A lots row with the group's lot_number but belonging to the OTHER item. */
    async function otherItemLot(gid: string): Promise<string> {
      const info = groupInfo.get(gid)!;
      const [r] = await sql`INSERT INTO lots (lot_number, wrr_item_id, item_id, flow_type, status)
        VALUES (${info.lot}, ${info.wrrItem}, ${fx.item2Id}, 'vmi', 'quarantined') RETURNING id`;
      return r.id as string;
    }

    beforeAll(async () => {
      const [o] = await sql`SELECT id FROM parties WHERE code = 'LG-OTHER'`;
      otherPartyId = o.id as string;
    });

    it("L2: INSERT is rejected when the case's lot belongs to a different item, even with the same lot_number string", async () => {
      const gid = await newGroup(w3, "LOT-L2-ITEM", "inspection");
      await expect(raw(sql, { lot: await otherItemLot(gid), group: gid })).rejects.toThrow(REJECT);
      await expect(raw(sql, { lot: await lotFor(gid), group: gid })).resolves.toHaveLength(1); // control
    });

    it("L2: INSERT is rejected when the case party_id differs from the WRR document's vendor party", async () => {
      const gid = await newGroup(w3, "LOT-L2-PARTY", "inspection");
      await expect(raw(sql, { lot: await lotFor(gid), group: gid, party: otherPartyId })).rejects.toThrow(REJECT);
      await expect(raw(sql, { lot: await lotFor(gid), group: gid })).resolves.toHaveLength(1); // control
    });

    it("L2: setting lot_group_id by UPDATE re-applies the item and party checks", async () => {
      const gid = await newGroup(w3, "LOT-L2-UPD", "inspection");
      const [badItem] = await raw(sql, { lot: await otherItemLot(gid), group: null });
      await expect(sql`UPDATE inspection_cases SET lot_group_id = ${gid} WHERE id = ${badItem.id}`, "item").rejects.toThrow(REJECT);
      const [badParty] = await raw(sql, { lot: await lotFor(gid), group: null, party: otherPartyId });
      await expect(sql`UPDATE inspection_cases SET lot_group_id = ${gid} WHERE id = ${badParty.id}`, "party").rejects.toThrow(REJECT);
      const [good] = await raw(sql, { lot: await lotFor(gid), group: null });
      await expect(sql`UPDATE inspection_cases SET lot_group_id = ${gid} WHERE id = ${good.id} RETURNING id`).resolves.toHaveLength(1);
    });

    it("L2: once lot_group_id is set, changing source_ref_id, lot_id or context_type is rejected (trigger fires on those columns)", async () => {
      const gid = await newGroup(w3, "LOT-L2-FREEZE", "inspection");
      const [c1] = await raw(sql, { lot: await lotFor(gid), group: gid });
      const id = c1.id as string;
      const lotB = await newLot(w3);
      await expect(sql`UPDATE inspection_cases SET source_ref_id = ${fx.wrrItemOther} WHERE id = ${id}`, "source_ref_id").rejects.toThrow(REJECT);
      await expect(sql`UPDATE inspection_cases SET lot_id = ${lotB} WHERE id = ${id}`, "lot_id").rejects.toThrow(REJECT);
      await expect(sql`UPDATE inspection_cases SET context_type = 'transfer' WHERE id = ${id}`, "context_type").rejects.toThrow(REJECT);
      const [after] = await sql`SELECT source_ref_id, lot_id, context_type FROM inspection_cases WHERE id = ${id}`;
      expect(after.source_ref_id).toBe(w3);
      expect(after.context_type).toBe("inbound");
      // control: status changes stay allowed, and a case WITHOUT a group may still change these columns
      await expect(sql`UPDATE inspection_cases SET status = 'passed' WHERE id = ${id} RETURNING id`).resolves.toHaveLength(1);
      const [free] = await raw(sql, { lot: lotB, group: null });
      await expect(sql`UPDATE inspection_cases SET lot_id = ${await newLot(w3)} WHERE id = ${free.id} RETURNING id`).resolves.toHaveLength(1);
    });
  });
  // ============================================================ third fix round: gap 3 (source_ref_type) and gap 2 (lot belongs to the case's line)
  describe("gap 3: source_ref_type is frozen once lot_group_id is set", () => {
    it("gap 3: UPDATE source_ref_type is rejected for a resolver, the owner and service_role; a case without a group may still change it", async () => {
      const gid = await newGroup(w3, "LOT-G3", "inspection");
      const [c1] = await sql`INSERT INTO inspection_cases
        (context_type, source_ref_type, source_ref_id, lot_id, item_id, party_id, flow_type, status, opened_by, lot_group_id)
        VALUES ('inbound', 'wrr_item', ${w3}, ${await lotFor(gid)}, ${fx.itemId}, ${partyId}, 'vmi', 'open', ${STAFF_ID}, ${gid})
        RETURNING id`;
      const id = c1.id as string;

      const viaResolver = await asUser(sql, RES, async (tx) => {
        try {
          const rows = await tx.unsafe(
            `UPDATE inspection_cases SET source_ref_type = 'transfer_line', resolved_by = '${RES}' WHERE id = '${id}' RETURNING id`,
          );
          return { changed: rows.length > 0, error: "" };
        } catch (e) {
          return { changed: false, error: (e as Error).message };
        }
      });
      expect(viaResolver.changed, "resolver").toBe(false);
      expect(viaResolver.error, "resolver must be stopped by the guard, not by a silent 0-row RLS filter").not.toBe("");
      expect(viaResolver.error).toMatch(/^(?!.*does not exist)/s);

      for (const role of [null, "service_role"]) {
        const r = await attempt(sql, role, `UPDATE inspection_cases SET source_ref_type = 'transfer_line' WHERE id = '${id}'`);
        expect(r.ok && r.rows > 0, `${role ?? "owner"}`).toBe(false);
        expect(r.error ?? "", `${role ?? "owner"}`).toMatch(/^(?!.*(does not exist|permission denied))/s);
      }
      const [after] = await sql`SELECT source_ref_type FROM inspection_cases WHERE id = ${id}`;
      expect(after.source_ref_type).toBe("wrr_item");

      // control: no group -> still changeable
      const [free] = await sql`INSERT INTO inspection_cases
        (context_type, source_ref_type, source_ref_id, lot_id, item_id, party_id, flow_type, status, opened_by)
        VALUES ('inbound', 'wrr_item', ${w3}, ${lotW3}, ${fx.itemId}, ${partyId}, 'vmi', 'open', ${STAFF_ID}) RETURNING id`;
      await expect(sql`UPDATE inspection_cases SET source_ref_type = 'transfer_line' WHERE id = ${free.id} RETURNING id`).resolves.toHaveLength(1);
    });
  });

  // Evidence for gap 2: lots.wrr_item_id is a single FK (0001); 004901 makes it nullable ONLY for opening-migration
  // lots (CHECK lots_one_source_check: exactly one of wrr_item_id / migration_batch_id). A receiving lot therefore
  // belongs to exactly one wrr_items row, and pallets already enforces lots.wrr_item_id consistency (0079).
  describe("gap 2: the case's lot must belong to the case's own WRR line", () => {
    const REJECT = /^(?!.*(does not exist))/s;
    const raw = (db: Sql, lot: string, group: string | null) =>
      db`INSERT INTO inspection_cases
           (context_type, source_ref_type, source_ref_id, lot_id, item_id, party_id, flow_type, status, opened_by, lot_group_id)
         VALUES ('inbound', 'wrr_item', ${w3}, ${lot}, ${fx.itemId}, ${partyId}, 'vmi', 'open', ${STAFF_ID}, ${group})
         RETURNING id`;
    /** Same lot_number and item as the group, but a lots row of a DIFFERENT wrr line. */
    async function foreignLineLot(gid: string): Promise<string> {
      const info = groupInfo.get(gid)!;
      const [r] = await sql`INSERT INTO lots (lot_number, wrr_item_id, item_id, flow_type, status)
        VALUES (${info.lot}, ${fx.wrrItemOther}, ${fx.itemId}, 'vmi', 'quarantined') RETURNING id`;
      return r.id as string;
    }

    it("gap 2: INSERT is rejected when lot_id belongs to another WRR line (same lot_number and item); the legitimate lot passes", async () => {
      const gid = await newGroup(w3, "LOT-G2-INS", "inspection");
      await expect(raw(sql, await foreignLineLot(gid), gid)).rejects.toThrow(REJECT);
      await expect(raw(sql, await lotFor(gid), gid)).resolves.toHaveLength(1);
    });

    it("gap 2: setting lot_group_id by UPDATE is rejected when lot_id belongs to another WRR line; the legitimate lot passes", async () => {
      const gid = await newGroup(w3, "LOT-G2-UPD", "inspection");
      const [bad] = await raw(sql, await foreignLineLot(gid), null);
      await expect(sql`UPDATE inspection_cases SET lot_group_id = ${gid} WHERE id = ${bad.id}`).rejects.toThrow(REJECT);
      const [good] = await raw(sql, await lotFor(gid), null);
      await expect(sql`UPDATE inspection_cases SET lot_group_id = ${gid} WHERE id = ${good.id} RETURNING id`).resolves.toHaveLength(1);
    });
  });
  // ============================================================ fourth fix round: backfill must apply the guard's checks
  describe("backfill respects the lot group guard (lot line, lot_number, item, party)", () => {
    const mismatches: Array<[string, string]> = [
      ["a", "lot_id belongs to a different WRR line"],
      ["b", "lot_number differs from the group's lot_number"],
      ["c", "item_id differs from the line's item"],
      ["d", "party_id differs from the WRR document's vendor party"],
    ];
    for (const [key, why] of mismatches) {
      it(`backfill (${key}): a sole legacy case whose ${why} is left lot_group_id NULL, and a status-only UPDATE still works`, async () => {
        const [row] = await sql`SELECT lot_group_id FROM inspection_cases WHERE id = ${bf[key]}`;
        expect(row.lot_group_id, "must not be linked").toBeNull();
        await expect(sql`UPDATE inspection_cases SET status = 'cancelled' WHERE id = ${bf[key]} RETURNING id`).resolves.toHaveLength(1);
      });
    }

    it("backfill: the matching legitimate legacy case on another line IS linked to its group", async () => {
      const [row] = await sql`SELECT lot_group_id FROM inspection_cases WHERE id = ${bf.e}`;
      expect(row.lot_group_id).toBe(bfGroup.e);
    });

    it("re-applying the migration twice with those rows present applies without error and does not link the mismatched cases", async () => {
      const target = findMigration(/_inspection_cases_per_lot_group\.sql$/, "inspection cases per lot group");
      await applyMigrations(sql, [target]);
      await applyMigrations(sql, [target]);
      const rows = await sql`SELECT id, lot_group_id FROM inspection_cases WHERE id = ANY(${[bf.a, bf.b, bf.c, bf.d]})`;
      expect(rows.every((r) => r.lot_group_id === null)).toBe(true);
      const [e] = await sql`SELECT lot_group_id FROM inspection_cases WHERE id = ${bf.e}`;
      expect(e.lot_group_id).toBe(bfGroup.e);
    });
  });
});

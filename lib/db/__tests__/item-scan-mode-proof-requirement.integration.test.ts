// Real-Postgres checks for 0086_item_scan_mode_and_party_proof_requirement.sql
// (named 0083 in the design; renumbered because 0083-0085 are taken elsewhere).
//
// Source: specs/01-core-data-model/design.md
//   "Reconciled schema — item scan mode and customer proof requirement",
//   items 1-4 (named "scan mode item N" in each check).
// Context: specs/08-outgoing-withdrawal-and-two-stage-commitment/requirements.md
//   D-PK1. Choosing the proof level is the app's job at commitment; these
//   checks cover only what the database stores and protects.
//
// Uses helpers/real-postgres.ts. The migration is located by name; everything
// before it is applied, legacy rows are seeded, then the migration is applied.
// The session needs a service_role role (BYPASSRLS), as the migration chain
// already does (0076 grants to it).
// Requires TEST_DATABASE_URL (disposable Postgres). Skipped otherwise.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres, { type Sql } from "postgres";
import {
  migrationsBefore,
  applyMigrations,
  asUser,
  connectionString,
  findMigration,
  hasLiveDb,
  resetDatabase,
} from "./helpers/real-postgres";

const ADMIN = "eeeeeeee-0086-4000-8000-000000000001"; // administrator: items.manage, parties.manage
const SUPERVISOR = "eeeeeeee-0086-4000-8000-000000000002"; // supervisor: items.read, parties.read, no manage
const STAFF = "eeeeeeee-0086-4000-8000-000000000003";

type ReceivingFixture = { partyId: string; itemId: string; wrrId: string; wrrItemId: string };

async function seedUser(sql: Sql, id: string, roleKey: string) {
  await sql`INSERT INTO auth.users (id) VALUES (${id})`;
  await sql`INSERT INTO user_profiles (id, display_name, status) VALUES (${id}, ${"U-" + id.slice(-4)}, 'active')`;
  await sql`INSERT INTO user_roles (user_id, role_id) SELECT ${id}, id FROM roles WHERE key = ${roleKey}`;
}

/** One vendor party, one item, one WRR in receiving_in_progress with one line. */
async function seedReceivingFixture(sql: Sql, stagedBy: string): Promise<ReceivingFixture> {
  const [p] = await sql`INSERT INTO parties (code, name) VALUES ('P-SCAN', 'Party SCAN') RETURNING id`;
  const [item] = await sql`INSERT INTO items (code, name, barcode, volume_cbm, spq)
    VALUES ('I-SCAN', 'Item SCAN', 'BC-SCAN', 0.5, 10) RETURNING id`;
  const [wrr] = await sql`INSERT INTO wrr_documents (wrr_number, vendor_party_id, flow_type, status, staged_by_user_id)
    VALUES ('WRR-SCAN', ${p.id}, 'vmi', 'receiving_in_progress', ${stagedBy}) RETURNING id`;
  const [line] = await sql`INSERT INTO wrr_items (wrr_id, item_id, lot_number, expected_qty, scanned_qty, unit_cbm, uom)
    VALUES (${wrr.id}, ${item.id}, NULL, 100, 0, 0.5, 'CTN') RETURNING id`;
  return { partyId: p.id as string, itemId: item.id as string, wrrId: wrr.id as string, wrrItemId: line.id as string };
}

type Row = Record<string, unknown>;
const withoutKey = (rows: Row[], key: string) =>
  rows.map((r) => {
    const copy = { ...r };
    delete copy[key];
    return copy;
  });

describe.skipIf(!hasLiveDb)("0086_item_scan_mode_and_party_proof_requirement (real Postgres)", () => {
  const notices: string[] = [];
  let sql: Sql;
  let fx: ReceivingFixture;
  let lot: string;
  let loc: string;
  let pickListId: string;
  let legacyPickLine: string;
  let legacyGroup: string;
  let unresolvedGroup: string;
  let target: string;
  let itemsBefore: Row[];
  let partiesBefore: Row[];

  const newPickLine = (extra: Row = {}, db: Sql = sql) => {
    const row: Row = {
      pick_list_id: pickListId,
      item_id: fx.itemId,
      item_code: "I-SCAN",
      lot_id: lot,
      lot_number: "LOT-S",
      location_id: loc,
      location_label: "C01-2",
      qty: 10,
      spq: 10,
      number_of_boxes: 1,
      ...extra,
    };
    return db`INSERT INTO pick_list_items ${db(row)} RETURNING id, proof_level`;
  };
  const newGroup = (lotNumber: string, extra: Row = {}) => {
    const row: Row = {
      wrr_item_id: fx.wrrItemId,
      lot_number: lotNumber,
      carton_count: 1,
      quantity: 10,
      destination: "storage",
      ...extra,
    };
    return sql`INSERT INTO receiving_lot_groups ${sql(row)} RETURNING id, scan_mode`;
  };
  const resetRole = (tx: Sql) => tx.unsafe("RESET ROLE");

  beforeAll(async () => {
    // real-postgres.ts connect() has no notice hook; the backfill NOTICE is checked below.
    sql = postgres(connectionString, {
      prepare: false,
      max: 1,
      onnotice: (n) => notices.push(String((n as { message?: string }).message ?? "")),
    });
    target = findMigration(/_item_scan_mode_and_party_proof_requirement\.sql$/, "item scan mode / party proof requirement");
    await resetDatabase(sql);
    await applyMigrations(sql, migrationsBefore(target));

    await seedUser(sql, ADMIN, "administrator");
    await seedUser(sql, SUPERVISOR, "supervisor");
    await seedUser(sql, STAFF, "warehouse_staff");
    fx = await seedReceivingFixture(sql, STAFF);
    [{ id: lot }] = await sql`INSERT INTO lots (lot_number, wrr_item_id, item_id, flow_type, owner_party_id, status)
      VALUES ('LOT-S', ${fx.wrrItemId}, ${fx.itemId}, 'vmi', ${fx.partyId}, 'available') RETURNING id`;
    const [l] = await sql`SELECT id FROM locations WHERE label = 'C01-2'`;
    if (!l) throw new Error("No location labelled C01-2");
    loc = l.id as string;

    // Legacy rows that exist before the migration.
    const [pl] = await sql`INSERT INTO pick_lists (pick_list_number, customer_party_id, end_customer_party_id, flow_type)
      VALUES ('PL-0086', ${fx.partyId}, ${fx.partyId}, 'vmi') RETURNING id`;
    pickListId = pl.id as string;
    [{ id: legacyPickLine }] = await sql`INSERT INTO pick_list_items (pick_list_id, item_id, item_code, lot_id, lot_number, location_id, location_label, qty, spq, number_of_boxes)
      VALUES (${pickListId}, ${fx.itemId}, 'I-SCAN', ${lot}, 'LOT-S', ${loc}, 'C01-2', 10, 10, 1) RETURNING id`;
    [{ id: legacyGroup }] = await sql`INSERT INTO receiving_lot_groups (wrr_item_id, lot_number, carton_count, quantity, destination)
      VALUES (${fx.wrrItemId}, 'LOT-LEGACY', 1, 10, 'storage') RETURNING id`;
    const [unresolvedLine] = await sql`INSERT INTO wrr_items (wrr_id, item_id, expected_qty, scanned_qty, unit_cbm, uom)
      VALUES (${fx.wrrId}, NULL, 10, 0, 0.5, 'CTN') RETURNING id`;
    [{ id: unresolvedGroup }] = await sql`INSERT INTO receiving_lot_groups (wrr_item_id, lot_number, carton_count, quantity, destination)
      VALUES (${unresolvedLine.id}, 'LOT-NOITEM', 1, 10, 'storage') RETURNING id`;

    itemsBefore = await sql`SELECT to_jsonb(i) AS r FROM items i ORDER BY id`.then((rs) => rs.map((x) => x.r as Row));
    partiesBefore = await sql`SELECT to_jsonb(p) AS r FROM parties p ORDER BY id`.then((rs) => rs.map((x) => x.r as Row));

    await applyMigrations(sql, [target]);
  }, 180_000);

  afterAll(async () => {
    await sql?.end({ timeout: 5 });
  });

  // ---------------------------------------------------------------- item 1
  it("scan mode item 1: existing items read scan_mode 'pallet' and are otherwise unchanged", async () => {
    const after = await sql`SELECT to_jsonb(i) AS r FROM items i ORDER BY id`.then((rs) => rs.map((x) => x.r as Row));
    expect(after.length).toBe(itemsBefore.length);
    expect(after.every((r) => r.scan_mode === "pallet")).toBe(true);
    expect(withoutKey(after, "scan_mode")).toEqual(itemsBefore);
  });

  it("scan mode item 1: existing parties read proof_requirement 'count' and are otherwise unchanged", async () => {
    const after = await sql`SELECT to_jsonb(p) AS r FROM parties p ORDER BY id`.then((rs) => rs.map((x) => x.r as Row));
    expect(after.length).toBe(partiesBefore.length);
    expect(after.every((r) => r.proof_requirement === "count")).toBe(true);
    expect(withoutKey(after, "proof_requirement")).toEqual(partiesBefore);
  });

  it("scan mode item 1: a new item defaults to 'pallet' and a new party to 'count'", async () => {
    await sql.begin(async (tx) => {
      const [i] = await tx`INSERT INTO items (code, name, barcode, volume_cbm, spq)
        VALUES ('I-NEW83', 'New', 'BC-NEW83', 0.5, 10) RETURNING scan_mode`;
      const [p] = await tx`INSERT INTO parties (code, name) VALUES ('P-NEW83', 'New') RETURNING proof_requirement`;
      expect(i.scan_mode).toBe("pallet");
      expect(p.proof_requirement).toBe("count");
      throw new Error("__rollback__");
    }).catch((e: Error) => {
      if (e.message !== "__rollback__") throw e;
    });
  });

  it("scan mode item 1: items.scan_mode rejects values other than pallet/carton and NULL", async () => {
    await expect(
      sql`INSERT INTO items (code, name, barcode, volume_cbm, spq, scan_mode) VALUES ('I-BAD83', 'Bad', 'BC-BAD83', 0.5, 10, 'box')`,
    ).rejects.toThrow(/items_scan_mode_valid/);
    await expect(
      sql`INSERT INTO items (code, name, barcode, volume_cbm, spq, scan_mode) VALUES ('I-NUL83', 'Bad', 'BC-NUL83', 0.5, 10, NULL)`,
    ).rejects.toMatchObject({ code: "23502" });
  });

  it("scan mode item 1: parties.proof_requirement rejects values other than count/carton and NULL", async () => {
    await expect(
      sql`INSERT INTO parties (code, name, proof_requirement) VALUES ('P-BAD83', 'Bad', 'pallet')`,
    ).rejects.toThrow(/parties_proof_requirement_valid/);
    await expect(
      sql`INSERT INTO parties (code, name, proof_requirement) VALUES ('P-NUL83', 'Bad', NULL)`,
    ).rejects.toMatchObject({ code: "23502" });
  });

  // ---------------------------------------------------------------- item 2
  it("scan mode item 2: existing pick_list_items are backfilled proof_level 'count'", async () => {
    const [r] = await sql`SELECT proof_level FROM pick_list_items WHERE id = ${legacyPickLine}`;
    expect(r.proof_level).toBe("count");
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM pick_list_items WHERE proof_level IS DISTINCT FROM 'count'`;
    expect(n).toBe(0);
  });

  it("scan mode item 2: pick_list_items.proof_level stores the value set at commitment and rejects invalid values and NULL", async () => {
    const [c] = await newPickLine({ proof_level: "carton" });
    expect(c.proof_level).toBe("carton");
    await expect(newPickLine({ proof_level: "pallet" })).rejects.toThrow(/pick_list_items_proof_level_valid/);
    await expect(newPickLine({ proof_level: null })).rejects.toMatchObject({ code: "23502" });
  });

  it("scan mode item 2: pick_list_items.proof_level cannot be changed after insert, even by a superuser", async () => {
    const [c] = await newPickLine({ proof_level: "carton" });
    await expect(sql`UPDATE pick_list_items SET proof_level = 'count' WHERE id = ${c.id}`).rejects.toThrow(
      /pick_list_item_proof_level_is_immutable/,
    );
    // An edit to another column is allowed and leaves the snapshot alone.
    await sql`UPDATE pick_list_items SET qty = 20, number_of_boxes = 2 WHERE id = ${c.id}`;
    const [r] = await sql`SELECT proof_level FROM pick_list_items WHERE id = ${c.id}`;
    expect(r.proof_level).toBe("carton");
  });

  it("scan mode item 2: a later edit to the customer's proof_requirement or the item's scan_mode does not change an existing proof_level", async () => {
    const [c] = await newPickLine();
    await asUser(sql, ADMIN, async (tx) => {
      await tx`UPDATE parties SET proof_requirement = 'carton' WHERE id = ${fx.partyId}`;
      await tx`UPDATE items SET scan_mode = 'carton' WHERE id = ${fx.itemId}`;
      await resetRole(tx);
      const [r] = await tx`SELECT proof_level FROM pick_list_items WHERE id = ${c.id}`;
      expect(r.proof_level).toBe("count");
    });
  });

  it("scan mode item 2: existing receiving_lot_groups are backfilled from items.scan_mode; groups on lines with no item_id get 'pallet' and are reported", async () => {
    const rows = await sql`SELECT id, scan_mode FROM receiving_lot_groups`;
    const byId = Object.fromEntries(rows.map((r) => [r.id, r.scan_mode]));
    expect(byId[legacyGroup]).toBe("pallet");
    expect(byId[unresolvedGroup]).toBe("pallet");
    expect(rows.every((r) => r.scan_mode === "pallet")).toBe(true);
    expect(notices.some((m) => /scan_mode backfill: 1 group\(s\) on lines with no item_id/.test(m))).toBe(true);
  });

  it("scan mode item 2: receiving_lot_groups.scan_mode is required with no default and rejects invalid values", async () => {
    await expect(newGroup("LOT-NODEFAULT")).rejects.toMatchObject({ code: "23502" });
    await expect(newGroup("LOT-BAD", { scan_mode: "count" })).rejects.toThrow(/receiving_lot_groups_scan_mode_valid/);
    const [g] = await newGroup("LOT-CARTON", { scan_mode: "carton" });
    expect(g.scan_mode).toBe("carton");
  });

  it("scan mode item 2: receiving_lot_groups.scan_mode cannot be changed after insert, and a later items.scan_mode edit does not change it", async () => {
    const [g] = await newGroup("LOT-FROZEN", { scan_mode: "pallet" });
    await expect(sql`UPDATE receiving_lot_groups SET scan_mode = 'carton' WHERE id = ${g.id}`).rejects.toThrow(
      /receiving_lot_group_scan_mode_is_immutable/,
    );
    await sql`UPDATE receiving_lot_groups SET carton_count = 2, quantity = 20 WHERE id = ${g.id}`;
    await asUser(sql, ADMIN, async (tx) => {
      await tx`UPDATE items SET scan_mode = 'carton' WHERE id = ${fx.itemId}`;
      await resetRole(tx);
      const [r] = await tx`SELECT scan_mode FROM receiving_lot_groups WHERE id = ${g.id}`;
      expect(r.scan_mode).toBe("pallet");
    });
  });

  // ---------------------------------------------------------------- item 3
  it("scan mode item 3: a user without items.manage cannot update items.scan_mode", async () => {
    await asUser(sql, SUPERVISOR, async (tx) => {
      const [{ visible }] = await tx`SELECT count(*)::int AS visible FROM items WHERE id = ${fx.itemId}`;
      expect(visible).toBe(1); // can read the row, so a zero-row update is the policy, not invisibility
      const res = await tx`UPDATE items SET scan_mode = 'carton' WHERE id = ${fx.itemId}`;
      expect(res.count).toBe(0);
      await resetRole(tx);
      const [r] = await tx`SELECT scan_mode FROM items WHERE id = ${fx.itemId}`;
      expect(r.scan_mode).toBe("pallet");
    });
  });

  it("scan mode item 3: a user with items.manage can update items.scan_mode", async () => {
    await asUser(sql, ADMIN, async (tx) => {
      const res = await tx`UPDATE items SET scan_mode = 'carton' WHERE id = ${fx.itemId}`;
      expect(res.count).toBe(1);
      const [r] = await tx`SELECT scan_mode FROM items WHERE id = ${fx.itemId}`;
      expect(r.scan_mode).toBe("carton");
    });
  });

  it("scan mode item 3: a user without parties.manage cannot update parties.proof_requirement", async () => {
    await asUser(sql, SUPERVISOR, async (tx) => {
      const [{ visible }] = await tx`SELECT count(*)::int AS visible FROM parties WHERE id = ${fx.partyId}`;
      expect(visible).toBe(1);
      const res = await tx`UPDATE parties SET proof_requirement = 'carton' WHERE id = ${fx.partyId}`;
      expect(res.count).toBe(0);
      await resetRole(tx);
      const [r] = await tx`SELECT proof_requirement FROM parties WHERE id = ${fx.partyId}`;
      expect(r.proof_requirement).toBe("count");
    });
  });

  it("scan mode item 3: a user with parties.manage can update parties.proof_requirement", async () => {
    await asUser(sql, ADMIN, async (tx) => {
      const res = await tx`UPDATE parties SET proof_requirement = 'carton' WHERE id = ${fx.partyId}`;
      expect(res.count).toBe(1);
      const [r] = await tx`SELECT proof_requirement FROM parties WHERE id = ${fx.partyId}`;
      expect(r.proof_requirement).toBe("carton");
    });
  });

  // ---------------------------------------------------------------- item 4
  it("scan mode item 4: a change to items.scan_mode writes one audit_log row with actor, before and after", async () => {
    await asUser(sql, ADMIN, async (tx) => {
      await tx`UPDATE items SET scan_mode = 'carton' WHERE id = ${fx.itemId}`;
      await resetRole(tx);
      const rows = await tx`SELECT actor_user_id, actor_role, action, entity_type, entity_id, before_data, after_data, correlation_id
        FROM audit_log WHERE entity_type = 'items' AND entity_id = ${fx.itemId}`;
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        actor_user_id: ADMIN,
        actor_role: "administrator",
        action: "scan_mode_changed",
        before_data: { scanMode: "pallet" },
        after_data: { scanMode: "carton" },
      });
      expect(String(rows[0].correlation_id).length).toBeGreaterThan(0);
    });
  });

  it("scan mode item 4: a change to parties.proof_requirement writes one audit_log row with actor, before and after", async () => {
    await asUser(sql, ADMIN, async (tx) => {
      await tx`UPDATE parties SET proof_requirement = 'carton' WHERE id = ${fx.partyId}`;
      await resetRole(tx);
      const rows = await tx`SELECT actor_user_id, actor_role, action, before_data, after_data
        FROM audit_log WHERE entity_type = 'parties' AND entity_id = ${fx.partyId}`;
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        actor_user_id: ADMIN,
        actor_role: "administrator",
        action: "proof_requirement_changed",
        before_data: { proofRequirement: "count" },
        after_data: { proofRequirement: "carton" },
      });
    });
  });

  it("scan mode item 4: a change through a BYPASSRLS session by a user without the manage permission is audited with the session role", async () => {
    await sql
      .begin(async (tx) => {
        // The local stub does not grant service_role what hosted Supabase does;
        // grant it inside this rolled-back transaction only.
        await tx.unsafe("GRANT USAGE ON SCHEMA public TO service_role");
        await tx.unsafe("GRANT SELECT, UPDATE ON public.items, public.parties TO service_role");
        await tx.unsafe("SET LOCAL ROLE service_role");
        await tx.unsafe(`SELECT set_config('request.jwt.claims', '${JSON.stringify({ sub: SUPERVISOR })}', true)`);
        await tx`UPDATE items SET scan_mode = 'carton' WHERE id = ${fx.itemId}`;
        await tx`UPDATE parties SET proof_requirement = 'carton' WHERE id = ${fx.partyId}`;
        await tx.unsafe("RESET ROLE");
        const rows = await tx`SELECT actor_user_id, actor_role, action FROM audit_log
          WHERE action IN ('scan_mode_changed', 'proof_requirement_changed') ORDER BY action`;
        expect(rows).toEqual([
          { actor_user_id: SUPERVISOR, actor_role: "service_role", action: "proof_requirement_changed" },
          { actor_user_id: SUPERVISOR, actor_role: "service_role", action: "scan_mode_changed" },
        ]);
        throw new Error("__rollback__");
      })
      .catch((e: Error) => {
        if (e.message !== "__rollback__") throw e;
      });
  });

  // Runs fn in a service_role (BYPASSRLS) session acting with `userId`'s claims,
  // after `setup` (as superuser), and always rolls back.
  const asServiceRole = async (userId: string, setup: (tx: Sql) => Promise<unknown>, fn: (tx: Sql) => Promise<void>) => {
    await sql
      .begin(async (tx) => {
        await tx.unsafe("GRANT USAGE ON SCHEMA public TO service_role");
        await tx.unsafe("GRANT SELECT, UPDATE ON public.items, public.parties TO service_role");
        await setup(tx as unknown as Sql);
        await tx.unsafe("SET LOCAL ROLE service_role");
        await tx.unsafe(`SELECT set_config('request.jwt.claims', '${JSON.stringify({ sub: userId })}', true)`);
        await fn(tx as unknown as Sql);
        throw new Error("__rollback__");
      })
      .catch((e: Error) => {
        if (e.message !== "__rollback__") throw e;
      });
  };
  const auditRolesAfterChange = async (tx: Sql) => {
    await tx`UPDATE items SET scan_mode = 'carton' WHERE id = ${fx.itemId}`;
    await tx`UPDATE parties SET proof_requirement = 'carton' WHERE id = ${fx.partyId}`;
    await tx.unsafe("RESET ROLE");
    const rows = await tx`SELECT actor_role FROM audit_log
      WHERE actor_user_id = ${ADMIN} AND action IN ('scan_mode_changed', 'proof_requirement_changed')`;
    return rows.map((r) => r.actor_role);
  };

  it("scan mode item 4: a role whose manage permission row is inactive is not recorded as actor_role", async () => {
    await asServiceRole(
      ADMIN,
      (tx) => tx`UPDATE permissions SET is_active = false WHERE resource IN ('items', 'parties') AND action = 'manage'`,
      async (tx) => {
        expect(await auditRolesAfterChange(tx)).toEqual(["service_role", "service_role"]);
      },
    );
  });

  it("scan mode item 4: an inactive user's role is not recorded as actor_role", async () => {
    await asServiceRole(
      ADMIN,
      (tx) => tx`UPDATE user_profiles SET status = 'inactive' WHERE id = ${ADMIN}`,
      async (tx) => {
        expect(await auditRolesAfterChange(tx)).toEqual(["service_role", "service_role"]);
      },
    );
  });

  it("scan mode item 4: with the role and permission active, the same service_role path records the granting role", async () => {
    await asServiceRole(
      ADMIN,
      async () => undefined,
      async (tx) => {
        expect(await auditRolesAfterChange(tx)).toEqual(["administrator", "administrator"]);
      },
    );
  });

  it("scan mode item 4: an update that does not change the field, or a refused update, writes no audit_log row", async () => {
    await asUser(sql, ADMIN, async (tx) => {
      await tx`UPDATE items SET scan_mode = 'pallet', name = 'Renamed' WHERE id = ${fx.itemId}`;
      await tx`UPDATE parties SET proof_requirement = 'count', name = 'Renamed' WHERE id = ${fx.partyId}`;
      await resetRole(tx);
      const [{ n }] = await tx`SELECT count(*)::int AS n FROM audit_log
        WHERE action IN ('scan_mode_changed', 'proof_requirement_changed')`;
      expect(n).toBe(0);
    });
    await asUser(sql, SUPERVISOR, async (tx) => {
      await tx`UPDATE items SET scan_mode = 'carton' WHERE id = ${fx.itemId}`;
      await tx`UPDATE parties SET proof_requirement = 'carton' WHERE id = ${fx.partyId}`;
      await resetRole(tx);
      const [{ n }] = await tx`SELECT count(*)::int AS n FROM audit_log
        WHERE action IN ('scan_mode_changed', 'proof_requirement_changed')`;
      expect(n).toBe(0);
    });
  });

  it("scan mode item 4: a change with no authenticated actor is refused rather than left unaudited", async () => {
    await expect(sql`UPDATE items SET scan_mode = 'carton' WHERE id = ${fx.itemId}`).rejects.toThrow(
      /scan_mode_change_requires_actor/,
    );
    await expect(sql`UPDATE parties SET proof_requirement = 'carton' WHERE id = ${fx.partyId}`).rejects.toThrow(
      /proof_requirement_change_requires_actor/,
    );
    const [i] = await sql`SELECT scan_mode FROM items WHERE id = ${fx.itemId}`;
    const [p] = await sql`SELECT proof_requirement FROM parties WHERE id = ${fx.partyId}`;
    expect(i.scan_mode).toBe("pallet");
    expect(p.proof_requirement).toBe("count");
  });

  // ---------------------------------------------------------------- re-run
  // Coordinator request 2026-12-11: 0086 must be re-runnable like 0078-0082 and
  // 0087-0093. What a re-run must preserve is scan mode item 2 (snapshots are
  // immutable and keep their value) and item 4 (one audit row per change).
  it("scan mode items 2 and 4: re-applying 0086 changes no snapshot or setting, reports no backfill, and keeps one guard and one audit trigger each", async () => {
    const [carton] = await newGroup("LOT-RERUN", { scan_mode: "carton" });
    const [cartonLine] = await newPickLine({ proof_level: "carton" });
    const snap = async () => ({
      groups: await sql`SELECT id, scan_mode FROM receiving_lot_groups ORDER BY id`,
      lines: await sql`SELECT id, proof_level FROM pick_list_items ORDER BY id`,
      items: await sql`SELECT id, scan_mode FROM items ORDER BY id`,
      parties: await sql`SELECT id, proof_requirement FROM parties ORDER BY id`,
    });
    const before = await snap();
    const noticesBefore = notices.length;

    await applyMigrations(sql, [target]);
    await applyMigrations(sql, [target]);

    expect(await snap()).toEqual(before);
    expect(before.groups.find((g) => g.id === carton.id)?.scan_mode).toBe("carton");
    expect(before.lines.find((l) => l.id === cartonLine.id)?.proof_level).toBe("carton");
    expect(notices.slice(noticesBefore).filter((m) => /scan_mode backfill/.test(m))).toEqual([]);

    const triggers = await sql`SELECT tgname, count(*)::int AS n FROM pg_trigger
      WHERE tgname IN ('pick_list_items_proof_level_immutable', 'receiving_lot_groups_scan_mode_immutable',
                       'items_scan_mode_audit', 'parties_proof_requirement_audit')
      GROUP BY tgname ORDER BY tgname`;
    expect(triggers).toEqual([
      { tgname: "items_scan_mode_audit", n: 1 },
      { tgname: "parties_proof_requirement_audit", n: 1 },
      { tgname: "pick_list_items_proof_level_immutable", n: 1 },
      { tgname: "receiving_lot_groups_scan_mode_immutable", n: 1 },
    ]);
    const [owner] = await sql`SELECT pg_get_userbyid(proowner) AS o FROM pg_proc WHERE proname = 'audit_item_scan_mode_change'`;
    expect(owner.o).toBe("master_data_audit_writer");

    await expect(sql`UPDATE receiving_lot_groups SET scan_mode = 'pallet' WHERE id = ${carton.id}`).rejects.toThrow(
      /receiving_lot_group_scan_mode_is_immutable/,
    );
    const [{ n: auditBefore }] = await sql`SELECT count(*)::int AS n FROM audit_log WHERE action = 'scan_mode_changed' AND entity_id = ${fx.itemId}`;
    await asUser(sql, ADMIN, async (tx) => {
      await tx`UPDATE items SET scan_mode = 'carton' WHERE id = ${fx.itemId}`;
      await resetRole(tx);
      const [{ n }] = await tx`SELECT count(*)::int AS n FROM audit_log WHERE action = 'scan_mode_changed' AND entity_id = ${fx.itemId}`;
      expect(n).toBe(auditBefore + 1);
    });
  });
});

// End-to-end real-Postgres check: a warehouse_staff picker completes a location
// shortage report (lib/actions/withdrawals.ts reportLocationShortage) through
// the RLS path (withRlsTransaction, authenticated role + JWT claims) on the full
// migration chain, including 0093_audit_log_insert_policies_narrowed.sql.
//
// Requirement covered ("08 SHORT"): specs/08-outgoing-withdrawal-and-two-stage-
// commitment shortage reporting - tasks.md "Shortage (v1)", requirements.md
// D-PK2 (a short stop records the quantity still missing). The audit row the
// action writes is accepted only by 0093's audit_log_insert_pick_list_shortage.
//
// Control: the same report with only that policy dropped must fail, so the
// pass is attributable to 0093. Requires TEST_DATABASE_URL.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Sql } from "postgres";
import type { AuthorizationContext, RequestAuthorizationResolver } from "@/lib/rbac/session";
import type { RlsTransactionDeps } from "@/lib/db/rls-transaction";
import {
  MIGRATIONS_DIR,
  replayMigrations,
  applyMigrations,
  connect,
  findMigration,
  hasLiveDb,
  resetDatabase,
} from "@/lib/db/__tests__/helpers/real-postgres";

if (process.env.TEST_DATABASE_URL && !process.env.DATABASE_URL) {
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
}

const SUPERVISOR = "cccccccc-0093-4000-8000-000000000001";
const PICKER = "cccccccc-0093-4000-8000-000000000002";

const resolverFor = (userId: string, roleKey: string, grants: Array<[string, string]>): RequestAuthorizationResolver => {
  const context: AuthorizationContext = {
    userId,
    profileStatus: "active",
    activeRoleKeys: [roleKey],
    grants: grants.map(([resource, action]) => ({ resource, action, scopeKind: "global" })),
    partyScopes: [],
  };
  return { getContext: async () => ({ kind: "authorized", context }) };
};

describe.skipIf(!hasLiveDb)("location shortage report end to end through RLS (0093, real Postgres)", () => {
  let sql: Sql;
  let pickListId: string;
  let pickListItemId: string;
  let lotId: string;

  const deps = async (userId: string): Promise<RlsTransactionDeps> => {
    const { rlsPool } = await import("@/lib/db/rls-pool");
    return { getAuthenticatedSession: async () => ({ userId }), pool: rlsPool };
  };
  const picker = resolverFor(PICKER, "warehouse_staff", [["pick_list", "execute"]]);

  beforeAll(async () => {
    sql = connect();
    await resetDatabase(sql);
    findMigration(/^0093_audit_log_insert_policies_narrowed\.sql$/, "audit_log insert policies narrowed");
    await applyMigrations(sql, replayMigrations());

    for (const [id, role] of [[SUPERVISOR, "supervisor"], [PICKER, "warehouse_staff"]]) {
      await sql`INSERT INTO user_profiles (id, display_name, status) VALUES (${id}, ${role}, 'active')`;
      await sql`INSERT INTO user_roles (user_id, role_id) SELECT ${id}, id FROM roles WHERE key = ${role}`;
    }
    const [party] = await sql`INSERT INTO parties (code, name) VALUES ('CUST-SH', 'Shortage Customer') RETURNING id`;
    const partyId = party.id as string;
    await sql`INSERT INTO party_roles (party_id, role) VALUES (${partyId}, 'customer'), (${partyId}, 'supplier')`;
    await sql`INSERT INTO party_flow_relationships (party_id, relationship) VALUES (${partyId}, 'trading_customer'), (${partyId}, 'trading_supplier')`;
    const [item] = await sql`INSERT INTO items (code, name, barcode, dsgc_item_number, default_supplier_party_id, volume_cbm)
      VALUES ('ITEM-SH', 'Shortage Item', 'BARCODE-SH', 'DSGC-SH', ${partyId}, 0.1) RETURNING id`;
    const itemId = item.id as string;
    await sql`INSERT INTO trading_policies (party_id, item_id, buy_cost, buy_currency, margin_type, margin_value,
        sell_price, sell_price_is_override, sell_currency, is_active, created_by_user_id)
      VALUES (${partyId}, ${itemId}, 100, 'PHP', 'percentage', 0, 100, true, 'PHP', true, ${SUPERVISOR})`;
    const [location] = await sql`INSERT INTO locations (zone, label, max_cbm_capacity) VALUES ('storage', 'SH-01', 100) RETURNING id`;
    const [wrr] = await sql`INSERT INTO wrr_documents (wrr_number, vendor_party_id, flow_type, status, staged_by_user_id)
      VALUES ('WRR-SH-01', ${partyId}, 'trading', 'confirmed', ${SUPERVISOR}) RETURNING id`;
    const [wrrItem] = await sql`INSERT INTO wrr_items (wrr_id, item_id, lot_number, expected_qty, scanned_qty, unit_cbm, uom, disposition)
      VALUES (${wrr.id}, ${itemId}, 'LOT-SH', 20, 20, 0.1, 'piece', 'store') RETURNING id`;
    const [lot] = await sql`INSERT INTO lots (lot_number, wrr_item_id, item_id, flow_type, status)
      VALUES ('LOT-SH', ${wrrItem.id}, ${itemId}, 'trading', 'available') RETURNING id`;
    lotId = lot.id as string;
    await sql`INSERT INTO lot_location_balances (lot_id, location_id, qty_received, qty_remaining, qty_committed)
      VALUES (${lotId}, ${location.id}, 20, 20, 0)`;
    await sql`INSERT INTO inventory_units (unit_id, carton_id, unit_index, wrr_item_id, lot_id, location_id, status)
      SELECT gen_random_uuid(), 'CTN-SH-' || g, g, ${wrrItem.id}, ${lotId}, ${location.id}, 'available' FROM generate_series(1, 20) g`;

    const { commitWithdrawal } = await import("../withdrawals");
    const supervisor = resolverFor(SUPERVISOR, "supervisor", [
      ["pick_list", "generate"], ["pick_list", "execute"], ["dispatch", "execute"],
    ]);
    const committed = await commitWithdrawal(supervisor, {
      partyId,
      flowType: "trading",
      lines: [{ itemId, lotId: "client-cannot-select", locationId: "client-cannot-select", qty: 10, itemCodeIsProvisional: false }],
    }, await deps(SUPERVISOR));
    if (!committed.ok) throw new Error(`setup commit failed: ${JSON.stringify(committed)}`);
    pickListId = committed.pickListId;
    [{ id: pickListItemId }] = (await sql`SELECT id FROM pick_list_items WHERE pick_list_id = ${pickListId}`) as unknown as Array<{ id: string }>;
  }, 120_000);

  afterAll(async () => {
    await sql?.end({ timeout: 5 });
    const { rlsPool } = await import("@/lib/db/rls-pool");
    await (rlsPool as unknown as { end?: () => Promise<void> }).end?.();
  });

  it("08 SHORT control: with only audit_log_insert_pick_list_shortage removed, the picker's report fails and changes nothing", async () => {
    await sql.unsafe(`DROP POLICY audit_log_insert_pick_list_shortage ON public.audit_log`);
    try {
      const { reportLocationShortage } = await import("../withdrawals");
      const r = await reportLocationShortage(picker, { pickListId, pickListItemId, actualFoundQty: 6 }, await deps(PICKER));
      expect(r.ok).toBe(false);
      expect((await sql`SELECT qty FROM pick_list_items WHERE id = ${pickListItemId}`)[0].qty).toBe(10);
      expect((await sql`SELECT count(*)::int AS n FROM audit_log WHERE action = 'pick_list_shortage_reported'`)[0].n).toBe(0);
    } finally {
      await sql.unsafe(readFileSync(path.join(MIGRATIONS_DIR, "0093_audit_log_insert_policies_narrowed.sql"), "utf8"));
    }
  });

  it("08 SHORT: a warehouse_staff picker completes the shortage report end to end; line, commitment, balance and audit row agree", async () => {
    const { reportLocationShortage } = await import("../withdrawals");
    const r = await reportLocationShortage(picker, { pickListId, pickListItemId, actualFoundQty: 6, notes: "only 6 at SH-01" }, await deps(PICKER));
    expect(r).toEqual({ ok: true });
    expect((await sql`SELECT qty FROM pick_list_items WHERE id = ${pickListItemId}`)[0].qty).toBe(6);
    expect((await sql`SELECT qty_committed FROM inventory_commitment_lines WHERE pick_list_item_id = ${pickListItemId}`)[0].qty_committed).toBe(6);
    expect((await sql`SELECT qty_committed FROM lot_location_balances WHERE lot_id = ${lotId}`)[0].qty_committed).toBe(6);
    const audit = await sql`SELECT actor_user_id, actor_role, entity_type, entity_id FROM audit_log WHERE action = 'pick_list_shortage_reported'`;
    expect(audit).toEqual([{ actor_user_id: PICKER, actor_role: "warehouse_staff", entity_type: "pick_list_item", entity_id: pickListItemId }]);
  });
});

// Real-Postgres integration tests for the receiving line loop actions
// (lib/actions/receiving-loop.ts) and migration 0081.
//
// Written AFTER the implementation (the backend was built first); revised after
// the fix round (0081 hardening, idempotent scan/split, server-only pallet ids).
// Every expectation is taken from the specs and the stated contract, not from the code:
//   specs/07-incoming-receiving/amendment-receiving-line-loop.md   R-RL-1..R-RL-11
//   specs/07-incoming-receiving/implementation-plan-scan-putaway-loop.md
//   specs/23-carton-level-traceability/amendment-scan-per-pallet.md  R-SP-1..R-SP-11
//   specs/23-carton-level-traceability/amendment-pallet-label-format.md R-PL-1, R-PL-2, R-PL-6, R-PL-7
//   specs/23-carton-level-traceability/amendment-one-pallet-per-position.md R-PP-2, R-PP-3, R-PP-5, R-PP-7
//   specs/00-steering/error-message-writing-guide.md (no database detail in messages)
//
// Requires a disposable Postgres: TEST_DATABASE_URL=postgres://...  Without it
// the whole file is skipped. The schema is dropped and rebuilt from the full
// migration chain (lib/db/__tests__/helpers/real-postgres.ts).
//
// Fixture arithmetic: item SPQ = 10 pieces per carton, expected_qty = 100
// pieces => 10 expected cartons per line. unit_cbm = 0.1 per carton => one
// carton = 0.1 CBM, so a 5-carton pallet is exactly 0.5 CBM.

import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Sql } from "postgres";
import type { AuthorizationContext, RequestAuthorizationResolver } from "@/lib/rbac/session";
import type { RlsTransactionDeps } from "@/lib/db/rls-transaction";
import {
  connect,
  hasLiveDb,
  connectionString,
  resetDatabase,
  replayMigrations,
  applyMigrations,
  truncateForTests,
  seedCapabilityUser,
} from "@/lib/db/__tests__/helpers/real-postgres";

if (process.env.TEST_DATABASE_URL && !process.env.DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
delete process.env.RECEIVING_SIMULATION_MODE; // the floor-network check must run in these tests

const net = vi.hoisted(() => ({ allowed: true }));
const alerts = vi.hoisted(() => ({
  quarantine: vi.fn(async (..._a: unknown[]) => undefined),
  lowStock: vi.fn(async (..._a: unknown[]) => undefined),
}));
vi.mock("@/app/(authenticated)/settings/security/actions", () => ({
  verifyFloorNetworkAccess: vi.fn(async () => ({ allowed: net.allowed })),
}));
vi.mock("@/lib/notifications/quarantine", () => ({ emitQuarantineAlert: alerts.quarantine }));
vi.mock("@/lib/notifications/low-stock", () => ({ emitLowStockAlerts: alerts.lowStock }));

const STAFF = "aaaaaaaa-0000-4000-8000-000000000001"; // warehouse_staff: scan + confirm + view
const SCAN_ONLY = "aaaaaaaa-0000-4000-8000-000000000002";
const CONFIRM_ONLY = "aaaaaaaa-0000-4000-8000-000000000003";
const VIEW_ONLY = "aaaaaaaa-0000-4000-8000-000000000004";
const NOBODY = "aaaaaaaa-0000-4000-8000-000000000005";
const NO_ITEMS_READ = "aaaaaaaa-0000-4000-8000-000000000006"; // scan + view + locations.read, no items.read
const NO_VIEW = "aaaaaaaa-0000-4000-8000-000000000007"; // scan + items.read + locations.read, no receiving.view
const NO_LOCATIONS_READ = "aaaaaaaa-0000-4000-8000-000000000008"; // scan + view + items.read, no locations.read

type Cap = "scan" | "confirm" | "view";
function ctx(userId: string, caps: Cap[]): AuthorizationContext {
  return {
    userId,
    profileStatus: "active",
    activeRoleKeys: ["test"],
    grants: caps.map((action) => ({ resource: "receiving", action, scopeKind: "global" as const })),
    partyScopes: [],
  };
}
const resolver = (c: AuthorizationContext): RequestAuthorizationResolver => ({ getContext: async () => ({ kind: "authorized", context: c }) });
const R = {
  staff: resolver(ctx(STAFF, ["scan", "confirm", "view"])),
  // "only" = no OTHER receiving write capability. Both also hold the read capabilities every seeded
  // role with scan/confirm has (receiving.view, items.read, locations.read; confirm also inventory.read, because the commit INSERT ... RETURNING needs SELECT visibility): the loop reads the WRR,
  // item and position under RLS, and without those reads it reports not_found / spq_invalid.
  scanOnly: resolver(ctx(SCAN_ONLY, ["scan", "view"])),
  confirmOnly: resolver(ctx(CONFIRM_ONLY, ["confirm", "view"])),
  viewOnly: resolver(ctx(VIEW_ONLY, ["view"])),
  nobody: resolver(ctx(NOBODY, [])),
  noItemsRead: resolver(ctx(NO_ITEMS_READ, ["scan", "view"])),
  noView: resolver(ctx(NO_VIEW, ["scan"])),
  noLocationsRead: resolver(ctx(NO_LOCATIONS_READ, ["scan", "view"])),
};
const DB_USER = new WeakMap<RequestAuthorizationResolver, string>([
  [R.staff, STAFF], [R.scanOnly, SCAN_ONLY], [R.confirmOnly, CONFIRM_ONLY], [R.viewOnly, VIEW_ONLY], [R.nobody, NOBODY],
  [R.noItemsRead, NO_ITEMS_READ], [R.noView, NO_VIEW], [R.noLocationsRead, NO_LOCATIONS_READ],
]);

const PALLET_ID = /^DSGC-PLT-20\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])-\d{6}$/;
const NO_DB_DETAIL = /(violates|constraint|relation "|duplicate key|sqlstate|23505|permission denied|row-level security|pg_|DETAIL|Key \()/i;

describe.skipIf(!hasLiveDb)("receiving line loop (real Postgres)", () => {
  let sql: Sql;
  let mod: typeof import("../receiving-loop");
  let errSpy: { mock: { calls: unknown[][] } };
  let vendorId: string;
  let itemId: string;
  let S1: string, S2: string, S3: string, S4: string, SMALL: string, INACTIVE: string, I1: string, I2: string;

  async function depsFor(r: RequestAuthorizationResolver): Promise<RlsTransactionDeps> {
    const { rlsPool } = await import("@/lib/db/rls-pool");
    return { getAuthenticatedSession: async () => ({ userId: DB_USER.get(r)! }), pool: rlsPool };
  }

  beforeAll(async () => {
    sql = connect();
    await resetDatabase(sql);
    await applyMigrations(sql, replayMigrations());
    await sql`INSERT INTO auth.users (id) VALUES (${STAFF}), (${SCAN_ONLY}), (${CONFIRM_ONLY}), (${VIEW_ONLY}), (${NOBODY})`;
    await sql`INSERT INTO user_profiles (id, display_name, status) VALUES (${STAFF}, 'staff', 'active'), (${NOBODY}, 'nobody', 'active')`;
    await sql`INSERT INTO user_roles (user_id, role_id) SELECT ${STAFF}, id FROM roles WHERE key = 'warehouse_staff'`;
    await seedCapabilityUser(sql, SCAN_ONLY, "loop_scan_only", [["receiving", "scan"], ["receiving", "view"], ["items", "read"], ["locations", "read"]]);
    await seedCapabilityUser(sql, CONFIRM_ONLY, "loop_confirm_only", [["receiving", "confirm"], ["receiving", "view"], ["items", "read"], ["locations", "read"], ["inventory", "read"]]);
    await seedCapabilityUser(sql, VIEW_ONLY, "loop_view_only", [["receiving", "view"]]);
    await seedCapabilityUser(sql, NO_ITEMS_READ, "loop_no_items_read", [["receiving", "scan"], ["receiving", "view"], ["locations", "read"]]);
    await seedCapabilityUser(sql, NO_VIEW, "loop_no_view", [["receiving", "scan"], ["items", "read"], ["locations", "read"]]);
    await seedCapabilityUser(sql, NO_LOCATIONS_READ, "loop_no_locations_read", [["receiving", "scan"], ["receiving", "view"], ["items", "read"]]);
    mod = await import("../receiving-loop");
    errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
  }, 120_000);

  afterAll(async () => {
    await sql?.end({ timeout: 5 });
  });

  beforeEach(async () => {
    net.allowed = true;
    alerts.quarantine.mockClear();
    alerts.lowStock.mockClear();
    await truncateForTests(
      sql,
      `receiving_pallet_scans, receiving_line_commits, receiving_lot_groups, inventory_units, inspection_cases,
       receiving_discrepancies, expiry_acknowledgements, wrr_item_putaway_allocations, inventory_transactions, lot_location_balances, lots,
       wrr_items, wrr_documents, items, locations, parties`,
    );
    const [v] = await sql`INSERT INTO parties (code, name) VALUES ('VEND-L', 'Loop Vendor') RETURNING id`;
    vendorId = v.id as string;
    const [i] = await sql`INSERT INTO items (code, name, barcode, volume_cbm, spq, default_supplier_party_id) VALUES ('ITEM-L', 'Loop Item', 'BC-L', 0.5, 10, ${vendorId}) RETURNING id`;
    itemId = i.id as string;
    const mkLoc = async (label: string | null, zone: string, type: string, cap: number | null, active = true) => {
      const [l] = await sql`
        INSERT INTO locations (zone, rack, level, position, label, location_type, max_cbm_capacity, is_active)
        VALUES (${zone}, ${label ? "A" : null}, ${label ? "1" : null}, ${label ? label.slice(-2) : null}, ${label}, ${type}, ${cap}, ${active})
        RETURNING id`;
      return l.id as string;
    };
    S1 = await mkLoc("A1-01", "A", "storage", 100);
    S2 = await mkLoc("A1-02", "storage", "storage", 100);
    S3 = await mkLoc("A1-03", "storage", "storage", 100);
    S4 = await mkLoc("A1-04", "storage", "storage", 100);
    SMALL = await mkLoc("A1-05", "storage", "storage", 0.5);
    INACTIVE = await mkLoc("A1-06", "storage", "storage", 100, false);
    I1 = await mkLoc(null, "hold", "inspection", null);
    I2 = await mkLoc(null, "hold", "inspection", null);
  });

  // ---------------------------------------------------------------- fixtures
  type Line = { wrrId: string; lineId: string };

  async function mkWrr(status = "receiving_in_progress"): Promise<string> {
    const [w] = await sql`
      INSERT INTO wrr_documents (wrr_number, vendor_party_id, flow_type, status, staged_by_user_id)
      VALUES (${"WRR-L-" + Math.random().toString(36).slice(2, 10)}, ${vendorId}, 'vmi', ${status}, ${STAFF}) RETURNING id`;
    return w.id as string;
  }
  async function mkLine(wrrId: string, o: { cartons?: number; qty?: number; item?: string | null; expiry?: string | null } = {}): Promise<string> {
    const qty = o.qty ?? (o.cartons ?? 10) * 10;
    const item = o.item === undefined ? itemId : o.item;
    const [l] = await sql`
      INSERT INTO wrr_items (wrr_id, item_id, lot_number, expected_qty, unit_cbm, uom, expiry_date)
      VALUES (${wrrId}, ${item}, NULL, ${qty}, 0.1, 'CTN', ${o.expiry ?? null}) RETURNING id`;
    return l.id as string;
  }
  async function newLine(o: { cartons?: number; qty?: number; item?: string | null; status?: string; expiry?: string | null } = {}): Promise<Line> {
    const wrrId = await mkWrr(o.status);
    return { wrrId, lineId: await mkLine(wrrId, o) };
  }

  // thin wrappers so each test reads as the operator flow
  // Every scan carries a fresh clientRequestId unless the test sets one (or sets it to undefined/null on purpose).
  const scan = async (L: Line, o: Partial<Parameters<typeof mod.scanReceivingPallet>[1]> = {}, r = R.staff) =>
    mod.scanReceivingPallet(r, { wrrId: L.wrrId, wrrItemId: L.lineId, lotNumber: "LOT-A", destination: "storage", cartonCount: 5, clientRequestId: randomUUID(), ...o } as never, await depsFor(r));
  const place = async (L: Line, palletId: string, where: { label?: string; locationId?: string }, r = R.staff) =>
    mod.placeReceivingPallet(r, { wrrId: L.wrrId, wrrItemId: L.lineId, palletId, ...where }, await depsFor(r));
  const resolvePos = async (L: Line, where: { label?: string; locationId?: string }, r = R.staff) =>
    mod.resolveReceivingPosition(r, { wrrId: L.wrrId, wrrItemId: L.lineId, ...where }, await depsFor(r));
  const split = async (L: Line, parentScanId: string, children: number[], remainderCount: number, r = R.staff, clientRequestId: string | null | undefined = randomUUID()) =>
    mod.splitReceivingPallet(r, { wrrId: L.wrrId, wrrItemId: L.lineId, parentScanId, children: children.map((cartonCount) => ({ cartonCount })), remainderCount, clientRequestId } as never, await depsFor(r));
  const state = async (L: Line, r = R.staff) => mod.getReceivingLineLoopState(r, { wrrId: L.wrrId, wrrItemId: L.lineId }, await depsFor(r));
  const reconcile = async (L: Line, r = R.staff) => mod.reconcileReceivingLine(r, { wrrId: L.wrrId, wrrItemId: L.lineId }, await depsFor(r));
  const confirm = async (L: Line, key: string, o: { presenceAttested?: boolean } = {}, r = R.staff) =>
    mod.confirmReceivingLinePlacement(r, { wrrId: L.wrrId, wrrItemId: L.lineId, idempotencyKey: key, presenceAttested: o.presenceAttested ?? true }, await depsFor(r));

  type Ok<T> = Extract<T, { ok: true }>;
  function mustOk<T extends { ok: boolean }>(res: T): Ok<T> {
    if (!res.ok) throw new Error("expected ok, got " + JSON.stringify(res) + " server log: " + JSON.stringify(errSpy.mock.calls.slice(-1)));
    return res as Ok<T>;
  }

  /** Scan one pallet and return its scan id + pallet id. */
  async function count(L: Line, cartons: number, o: Partial<Parameters<typeof mod.scanReceivingPallet>[1]> = {}) {
    const r = mustOk(await scan(L, { cartonCount: cartons, ...o }));
    return { scanId: r.pallet.scanId, palletId: r.pallet.palletId };
  }
  /** Scan + place at a location id. */
  async function countAndPlace(L: Line, cartons: number, loc: string, o: Partial<Parameters<typeof mod.scanReceivingPallet>[1]> = {}) {
    const p = await count(L, cartons, o);
    mustOk(await place(L, p.palletId, { locationId: loc }));
    return p;
  }

  async function snapshot(L: Line) {
    const n = async (q: Promise<{ n: number }[]>) => (await q)[0].n;
    return {
      scans: await n(sql`SELECT count(*)::int n FROM receiving_pallet_scans WHERE wrr_item_id = ${L.lineId}`),
      stagedScans: await n(sql`SELECT count(*)::int n FROM receiving_pallet_scans WHERE wrr_item_id = ${L.lineId} AND status = 'staged'`),
      groups: await n(sql`SELECT count(*)::int n FROM receiving_lot_groups WHERE wrr_item_id = ${L.lineId}`),
      groupCartons: await n(sql`SELECT coalesce(sum(carton_count),0)::int n FROM receiving_lot_groups WHERE wrr_item_id = ${L.lineId}`),
      scanCartons: await n(sql`SELECT coalesce(sum(carton_count),0)::int n FROM receiving_pallet_scans WHERE wrr_item_id = ${L.lineId}`),
      lots: await n(sql`SELECT count(*)::int n FROM lots WHERE wrr_item_id = ${L.lineId}`),
      balances: await n(sql`SELECT count(*)::int n FROM lot_location_balances b JOIN lots l ON l.id = b.lot_id WHERE l.wrr_item_id = ${L.lineId}`),
      txns: await n(sql`SELECT count(*)::int n FROM inventory_transactions t JOIN lots l ON l.id = t.lot_id WHERE l.wrr_item_id = ${L.lineId}`),
      units: await n(sql`SELECT count(*)::int n FROM inventory_units WHERE wrr_item_id = ${L.lineId}`),
      pallets: await n(sql`SELECT count(*)::int n FROM pallets WHERE wrr_item_id = ${L.lineId}`),
      cases: await n(sql`SELECT count(*)::int n FROM inspection_cases WHERE source_ref_id = ${L.lineId}`),
      discrepancies: await n(sql`SELECT count(*)::int n FROM receiving_discrepancies WHERE wrr_item_id = ${L.lineId}`),
      commits: await n(sql`SELECT count(*)::int n FROM receiving_line_commits WHERE wrr_item_id = ${L.lineId}`),
      allocations: await n(sql`SELECT count(*)::int n FROM wrr_item_putaway_allocations WHERE wrr_item_id = ${L.lineId}`),
      committedAt: (await sql`SELECT committed_at FROM wrr_items WHERE id = ${L.lineId}`)[0].committed_at as Date | null,
    };
  }
  const NO_STOCK = { lots: 0, balances: 0, txns: 0, units: 0, pallets: 0, cases: 0, discrepancies: 0, commits: 0, allocations: 0, committedAt: null };
  const stockOnly = (s: Awaited<ReturnType<typeof snapshot>>) => ({
    lots: s.lots, balances: s.balances, txns: s.txns, units: s.units, pallets: s.pallets, cases: s.cases,
    discrepancies: s.discrepancies, commits: s.commits, allocations: s.allocations, committedAt: s.committedAt,
  });

  function expectFail(res: { ok: boolean }, code: string) {
    expect(res.ok).toBe(false);
    expect((res as { code?: string }).code).toBe(code);
    const errors = (res as { errors?: string[] }).errors ?? [];
    expect(errors.length).toBeGreaterThan(0);
    for (const e of errors) expect(e).not.toMatch(NO_DB_DETAIL);
  }

  async function activePalletAt(locationId: string, palletId = "DSGC-PLT-20260101-900001") {
    const other = await newLine();
    const [lot] = await sql`INSERT INTO lots (lot_number, wrr_item_id, item_id, flow_type, spq_snapshot) VALUES ('LOT-OTHER', ${other.lineId}, ${itemId}, 'vmi', 10) RETURNING id`;
    await sql`INSERT INTO pallets (pallet_id, item_id, lot_number, lot_id, wrr_item_id, carton_count, status, location_id)
              VALUES (${palletId}, ${itemId}, 'LOT-OTHER', ${lot.id as string}, ${other.lineId}, 3, 'active', ${locationId})`;
    return palletId;
  }

  // ======================================================================
  // Blind count (R-SP-10)
  // ======================================================================
  describe("blind count (R-SP-10)", () => {
    function keysDeep(v: unknown, out: string[] = []): string[] {
      if (Array.isArray(v)) v.forEach((x) => keysDeep(x, out));
      else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { out.push(k); keysDeep(x, out); }
      return out;
    }

    it("(R-SP-10) getReceivingLineLoopState on an untouched line reports no expected quantity in any field", async () => {
      const L = await newLine({ cartons: 10 });
      const res = mustOk(await state(L));
      expect(keysDeep(res).filter((k) => /expect|target|remaining|difference|shortage|over/i.test(k))).toEqual([]);
      // The expected figure must not leak as a value either (10 cartons / 100 pieces).
      expect(JSON.stringify(res)).not.toMatch(/\b100\b/);
      expect(res.countedCartons).toBe(0);
      expect(res.lotGroups).toEqual([]);
      expect(res.line.committed).toBe(false);
    });

    it("(R-SP-10) the state after counting still carries no expected figure, only what was counted", async () => {
      const L = await newLine({ cartons: 10 });
      await count(L, 4);
      const res = mustOk(await state(L));
      expect(keysDeep(res).filter((k) => /expect|target|remaining|difference|shortage|over/i.test(k))).toEqual([]);
      expect(res.countedCartons).toBe(4);
      expect(res.lotGroups).toHaveLength(1);
      expect(res.lotGroups[0]).toMatchObject({ lotNumber: "LOT-A", destination: "storage", cartonCount: 4 });
      expect(res.lotGroups[0].pallets).toHaveLength(1);
      expect(res.unplacedPallets).toBe(1);
    });

    it("(R-SP-10) reconcileReceivingLine is refused until at least one count exists", async () => {
      const L = await newLine();
      expectFail(await reconcile(L), "count_required");
    });

    it("(R-SP-10, R-SP-3) after a count, reconcile shows expected, counted and a signed difference", async () => {
      const L = await newLine({ cartons: 10 });
      await count(L, 4);
      expect(mustOk(await reconcile(L))).toMatchObject({ expectedCartons: 10, countedCartons: 4, differenceCartons: -6, missingCartons: 0 });
      await count(L, 3, { lotNumber: "LOT-M", destination: "missing" });
      expect(mustOk(await reconcile(L))).toMatchObject({ expectedCartons: 10, countedCartons: 7, differenceCartons: -3, missingCartons: 3 });
    });

    it("(R-SP-10) the scan result reveals the expected count only after the entry is stored", async () => {
      const L = await newLine({ cartons: 10 });
      const res = mustOk(await scan(L, { cartonCount: 6 }));
      expect(res.reconciliation).toEqual({ expectedCartons: 10, countedCartons: 6, differenceCartons: -4, missingCartons: 0 });
      expect((await snapshot(L)).scans).toBe(1);
    });

    it("state/reconcile require receiving.scan: confirm-only, view-only and no-capability users are forbidden", async () => {
      const L = await newLine();
      await count(L, 2);
      for (const r of [R.confirmOnly, R.viewOnly, R.nobody]) {
        expectFail(await state(L, r), "forbidden");
        expectFail(await reconcile(L, r), "forbidden");
      }
    });

    it("state is still readable after the line is committed, and says so", async () => {
      const L = await newLine({ cartons: 5 });
      await countAndPlace(L, 5, S1);
      mustOk(await confirm(L, "k-state-committed"));
      const res = mustOk(await state(L));
      expect(res.line.committed).toBe(true);
    });
  });

  // ======================================================================
  // scanReceivingPallet
  // ======================================================================
  describe("scanReceivingPallet (R-SP-1, R-SP-2, R-SP-3, R-PL-1, R-PL-2, R-PL-6)", () => {
    it("(R-PL-1, R-PL-2) issues a DSGC-PLT-YYYYMMDD-NNNNNN pallet id when none is given, and stores staging only", async () => {
      const L = await newLine();
      const res = mustOk(await scan(L, { cartonCount: 4 }));
      expect(res.pallet.palletId).toMatch(PALLET_ID);
      expect(res.message).toContain(res.pallet.palletId);
      const rows = await sql`SELECT pallet_id, carton_count, status, location_id FROM receiving_pallet_scans WHERE wrr_item_id = ${L.lineId}`;
      expect(rows).toEqual([{ pallet_id: res.pallet.palletId, carton_count: 4, status: "staged", location_id: null }]);
      // staging is not inventory
      expect(stockOnly(await snapshot(L))).toEqual(NO_STOCK);
    });

    it("(R-PL-2) consecutive issued ids are distinct", async () => {
      const L = await newLine();
      const a = await count(L, 1);
      const b = await count(L, 1);
      expect(a.palletId).not.toBe(b.palletId);
    });

    it("(R-LG-5, R-SP-3) creates the lot group on first use and sums further pallets of the same lot+destination into it (cartons and pieces)", async () => {
      const L = await newLine();
      await count(L, 4);
      await count(L, 3);
      const groups = await sql`SELECT lot_number, destination, carton_count, quantity FROM receiving_lot_groups WHERE wrr_item_id = ${L.lineId}`;
      expect(groups).toEqual([{ lot_number: "LOT-A", destination: "storage", carton_count: 7, quantity: 70 }]);
    });

    it("(R-LG-2) the same lot to a different destination is a separate group; a lot number is trimmed", async () => {
      const L = await newLine();
      await count(L, 2, { lotNumber: "  LOT-A  " });
      await count(L, 2, { lotNumber: "LOT-A", destination: "inspection" });
      const groups = await sql`SELECT lot_number, destination, carton_count FROM receiving_lot_groups WHERE wrr_item_id = ${L.lineId} ORDER BY destination`;
      expect(groups).toEqual([
        { lot_number: "LOT-A", destination: "inspection", carton_count: 2 },
        { lot_number: "LOT-A", destination: "storage", carton_count: 2 },
      ]);
    });

    it("(R-PL-6) a vendor label is kept as external_reference and never becomes the pallet id", async () => {
      const L = await newLine();
      const res = mustOk(await scan(L, { externalReference: "  VENDOR-PLT-99  " }));
      expect(res.pallet.externalReference).toBe("VENDOR-PLT-99");
      expect(res.pallet.palletId).toMatch(PALLET_ID);
      expect(res.pallet.palletId).not.toContain("VENDOR");
    });

    it("(R-PL-1, R-PL-2) clients never choose a pallet id: a well-formed id the server never issued is invalid_pallet_id and writes nothing", async () => {
      const L = await newLine();
      const before = await snapshot(L);
      expectFail(await scan(L, { palletId: "DSGC-PLT-20261210-000777" }), "invalid_pallet_id");
      expectFail(await scan(L, { palletId: "dsgc-plt-20261210-000777" }), "invalid_pallet_id");
      expect(await snapshot(L)).toEqual(before);
    });

    it("(R-PL-6) a vendor-style id in palletId is refused: vendor labels go in externalReference", async () => {
      const L = await newLine();
      expectFail(await scan(L, { palletId: "VENDOR-PLT-99" }), "invalid_pallet_id");
      expect((await snapshot(L)).scans).toBe(0);
    });

    describe("system pallet id date part is validated (R-PL-2)", () => {
      const bad: Array<[string, string]> = [
        ["year 1999", "DSGC-PLT-19990101-000001"],
        ["year 2100", "DSGC-PLT-21000101-000001"],
        ["month 00", "DSGC-PLT-20260001-000001"],
        ["month 13", "DSGC-PLT-20261301-000001"],
        ["day 00", "DSGC-PLT-20260100-000001"],
        ["day 32", "DSGC-PLT-20260132-000001"],
        ["day 99", "DSGC-PLT-20260199-000001"],
      ];
      it.each(bad)("%s is invalid_pallet_id", async (_n, id) => {
        const L = await newLine();
        expectFail(await scan(L, { palletId: id }), "invalid_pallet_id");
        expect((await snapshot(L)).scans).toBe(0);
      });
      it.each([["year 2000", "DSGC-PLT-20000101-000001"], ["year 2099", "DSGC-PLT-20991231-000001"], ["day 31", "DSGC-PLT-20260131-000001"]])(
        "%s passes the date check (then is invalid_pallet_id only because the server never issued it)",
        async (_n, id) => {
          const L = await newLine();
          expectFail(await scan(L, { palletId: id }), "invalid_pallet_id");
        },
      );
    });

    it("(R-SP-2) re-scanning an id the server issued to a pallet on the same line is duplicate_pallet and writes nothing", async () => {
      const L = await newLine();
      const p = await count(L, 3);
      const before = await snapshot(L);
      expectFail(await scan(L, { palletId: p.palletId, cartonCount: 2 }), "duplicate_pallet");
      expect(await snapshot(L)).toEqual(before);
    });

    it("(R-SP-2) the duplicate check applies across lines and ignores case and surrounding whitespace, including NBSP", async () => {
      const A = await newLine();
      const B = await newLine();
      const p = await count(A, 3);
      const before = await snapshot(B);
      for (const variant of [p.palletId.toLowerCase(), `  ${p.palletId}  `, `\u00a0${p.palletId}\u00a0`, `\t${p.palletId.toLowerCase()}\n`]) {
        expectFail(await scan(B, { palletId: variant }), "duplicate_pallet");
      }
      expect(await snapshot(B)).toEqual(before);
    });

    it("(R-SP-2, R-PL-1) an id that already exists as a committed pallet (and committed staging row) is duplicate_pallet", async () => {
      const A = await newLine({ cartons: 5 });
      const p = await countAndPlace(A, 5, S1);
      mustOk(await confirm(A, "k-dup-committed"));
      const B = await newLine();
      expectFail(await scan(B, { palletId: p.palletId }), "duplicate_pallet");
      expect((await snapshot(B)).scans).toBe(0);
    });

    it("(R-SP-2) an id that exists only as a pallet row (no staging row) is duplicate_pallet", async () => {
      const L = await newLine();
      await activePalletAt(S4, "DSGC-PLT-20260101-900010");
      expectFail(await scan(L, { palletId: "DSGC-PLT-20260101-900010" }), "duplicate_pallet");
      expect((await snapshot(L)).scans).toBe(0);
    });

    it("(R-PL-2) a pallet row whose id differs only by case/whitespace from a client id still counts as a duplicate", async () => {
      const L = await newLine();
      await activePalletAt(S4, "dsgc-plt-20260101-900011");
      expectFail(await scan(L, { palletId: "DSGC-PLT-20260101-900011" }), "duplicate_pallet");
    });

    // ----------------------------------------------------------------------
    // Retry safety: clientRequestId (lost-response retry)
    // ----------------------------------------------------------------------
    describe("clientRequestId idempotency", () => {
      it("(retry) a missing, null, blank or non-string clientRequestId is client_request_id_required and writes nothing", async () => {
        const L = await newLine();
        const before = await snapshot(L);
        for (const v of [undefined, null, "", "   ", 42]) {
          expectFail(await scan(L, { clientRequestId: v as never }), "client_request_id_required");
        }
        expect(await snapshot(L)).toEqual(before);
      });

      it("(retry) a clientRequestId that is not a uuid is client_request_id_required and writes nothing", async () => {
        const L = await newLine();
        const before = await snapshot(L);
        for (const v of ["not-a-uuid", "12345", "00000000-0000-0000-0000-000000000000x"]) {
          expectFail(await scan(L, { clientRequestId: v }), "client_request_id_required");
        }
        expect(await snapshot(L)).toEqual(before);
      });

      it("(retry) a lost-response retry with the same id returns the first result with replayed:true and creates no second pallet or group total", async () => {
        const L = await newLine({ cartons: 10 });
        const key = randomUUID();
        const first = mustOk(await scan(L, { clientRequestId: key, cartonCount: 4, externalReference: "V-1" }));
        expect(first.replayed).toBe(false);
        const snap = await snapshot(L);
        const again = mustOk(await scan(L, { clientRequestId: key, cartonCount: 4, externalReference: "V-1" }));
        expect(again.replayed).toBe(true);
        expect(again.pallet.scanId).toBe(first.pallet.scanId);
        expect(again.pallet.palletId).toBe(first.pallet.palletId);
        expect(again.pallet.cartonCount).toBe(4);
        expect(again.lotGroup).toMatchObject({ id: first.lotGroup.id, lotNumber: "LOT-A", destination: "storage", cartonCount: 4 });
        expect(again.reconciliation).toEqual(first.reconciliation);
        expect(again.message).toContain(first.pallet.palletId);
        expect(await snapshot(L)).toEqual(snap);
        expect(snap).toMatchObject({ scans: 1, groups: 1, groupCartons: 4, scanCartons: 4 });
      });

      it("(retry) the retry does not trip over_quantity even when the line is now full", async () => {
        const L = await newLine({ cartons: 4 });
        const key = randomUUID();
        mustOk(await scan(L, { clientRequestId: key, cartonCount: 4 }));
        const again = mustOk(await scan(L, { clientRequestId: key, cartonCount: 4 }));
        expect(again.replayed).toBe(true);
      });

      it("(retry) a retry from a different user session on the same line still replays (same key)", async () => {
        const L = await newLine({ cartons: 10 });
        const key = randomUUID();
        const first = mustOk(await scan(L, { clientRequestId: key, cartonCount: 2 }));
        const again = mustOk(await scan(L, { clientRequestId: key, cartonCount: 2 }, R.scanOnly));
        expect(again.replayed).toBe(true);
        expect(again.pallet.scanId).toBe(first.pallet.scanId);
      });

      it("(retry) the key is matched case-insensitively and with surrounding whitespace", async () => {
        const L = await newLine({ cartons: 10 });
        const key = randomUUID();
        mustOk(await scan(L, { clientRequestId: key, cartonCount: 2 }));
        const again = mustOk(await scan(L, { clientRequestId: ` ${key.toUpperCase()} `, cartonCount: 2 }));
        expect(again.replayed).toBe(true);
        expect((await snapshot(L)).scans).toBe(1);
      });

      it.each([
        ["a different lot", { lotNumber: "LOT-OTHER" }],
        ["a different destination", { destination: "inspection" }],
        ["a different carton count", { cartonCount: 3 }],
      ])("(retry) the same id with %s is idempotency_key_conflict and changes nothing", async (_n, patch) => {
        const L = await newLine({ cartons: 10 });
        const key = randomUUID();
        mustOk(await scan(L, { clientRequestId: key, cartonCount: 4 }));
        const before = await snapshot(L);
        expectFail(await scan(L, { clientRequestId: key, ...(patch as object) }), "idempotency_key_conflict");
        expect(await snapshot(L)).toEqual(before);
      });

      it("(retry) the same id with a different lot number spelled with extra spaces is still the same lot (trimmed), so it replays", async () => {
        const L = await newLine({ cartons: 10 });
        const key = randomUUID();
        mustOk(await scan(L, { clientRequestId: key, cartonCount: 2, lotNumber: "LOT-A" }));
        const again = mustOk(await scan(L, { clientRequestId: key, cartonCount: 2, lotNumber: "  LOT-A " }));
        expect(again.replayed).toBe(true);
      });

      it("(retry) different ids are different requests: two scans of the same lot and count make two pallets", async () => {
        const L = await newLine({ cartons: 10 });
        const a = mustOk(await scan(L, { cartonCount: 2 }));
        const b = mustOk(await scan(L, { cartonCount: 2 }));
        expect(a.pallet.palletId).not.toBe(b.pallet.palletId);
        expect((await snapshot(L)).scans).toBe(2);
      });

      it("(retry) the same key used on another line is a separate request on that line (the key is scoped to the line)", async () => {
        const A = await newLine({ cartons: 10 });
        const B = await newLine({ cartons: 10 });
        const key = randomUUID();
        mustOk(await scan(A, { clientRequestId: key, cartonCount: 2 }));
        const onB = mustOk(await scan(B, { clientRequestId: key, cartonCount: 2 }));
        expect(onB.replayed).toBe(false);
        expect((await snapshot(B)).scans).toBe(1);
      });

      it("(retry) concurrent submissions of the same key create exactly one pallet (the loser replays or reports stale_state, never a second pallet)", async () => {
        const L = await newLine({ cartons: 10 });
        const key = randomUUID();
        const [a, b] = await Promise.all([scan(L, { clientRequestId: key, cartonCount: 3 }), scan(L, { clientRequestId: key, cartonCount: 3 })]);
        expect(a.ok && b.ok).toBe(true);
        expect([mustOk(a).replayed, mustOk(b).replayed].sort()).toEqual([false, true]);
        expect(await snapshot(L)).toMatchObject({ scans: 1, groupCartons: 3, scanCartons: 3 });
      });

      it("(retry) a retry after the pallet was split keeps replaying the original pallet, and is not an idempotency conflict", async () => {
        const L = await newLine({ cartons: 10 });
        const key = randomUUID();
        const first = mustOk(await scan(L, { clientRequestId: key, cartonCount: 6 }));
        mustOk(await split(L, first.pallet.scanId, [2], 4));
        const again = mustOk(await scan(L, { clientRequestId: key, cartonCount: 6 }));
        expect(again.replayed).toBe(true);
        expect(again.pallet.scanId).toBe(first.pallet.scanId);
        expect((await snapshot(L)).scans).toBe(2);
      });

      it("(retry) a retry on a line that has since been committed is line_committed (nothing to replay into)", async () => {
        const L = await newLine({ cartons: 5 });
        const key = randomUUID();
        const first = mustOk(await scan(L, { clientRequestId: key, cartonCount: 5 }));
        mustOk(await place(L, first.pallet.palletId, { locationId: S1 }));
        mustOk(await confirm(L, "k-after-scan-retry"));
        expectFail(await scan(L, { clientRequestId: key, cartonCount: 5 }), "line_committed");
      });
    });

    it("(R-SP-3) rejects a count that takes the line over its expected cartons, and writes nothing", async () => {
      const L = await newLine({ cartons: 10 });
      await count(L, 6);
      const before = await snapshot(L);
      expectFail(await scan(L, { cartonCount: 5 }), "over_quantity");
      expect(await snapshot(L)).toEqual(before);
    });

    it("(R-SP-3) accepts a count that lands exactly on the expected cartons, then rejects one more", async () => {
      const L = await newLine({ cartons: 10 });
      await count(L, 6);
      const r = mustOk(await scan(L, { cartonCount: 4 }));
      expect(r.reconciliation.differenceCartons).toBe(0);
      expectFail(await scan(L, { cartonCount: 1 }), "over_quantity");
    });

    it("(R-SP-3) a single pallet larger than the whole line is over_quantity", async () => {
      const L = await newLine({ cartons: 3 });
      expectFail(await scan(L, { cartonCount: 4 }), "over_quantity");
    });

    it("(R-LG-2) over-quantity counts across every destination, Missing included", async () => {
      const L = await newLine({ cartons: 10 });
      await count(L, 6);
      await count(L, 3, { lotNumber: "LOT-M", destination: "missing" });
      expectFail(await scan(L, { cartonCount: 2, lotNumber: "LOT-I", destination: "inspection" }), "over_quantity");
    });

    describe("input validation writes nothing", () => {
      const cases: Array<[string, Record<string, unknown>, string]> = [
        ["blank lot number", { lotNumber: "   " }, "invalid_lot_number"],
        ["empty lot number", { lotNumber: "" }, "invalid_lot_number"],
        ["101-character lot number", { lotNumber: "x".repeat(101) }, "invalid_lot_number"],
        ["non-string lot number", { lotNumber: 42 }, "invalid_lot_number"],
        ["unknown destination", { destination: "scrap" }, "invalid_destination"],
        ["upper-case destination", { destination: "Storage" }, "invalid_destination"],
        ["missing destination", { destination: undefined }, "invalid_destination"],
        ["zero count", { cartonCount: 0 }, "invalid_count"],
        ["negative count", { cartonCount: -2 }, "invalid_count"],
        ["fractional count", { cartonCount: 1.5 }, "invalid_count"],
        ["string count", { cartonCount: "3" }, "invalid_count"],
        ["NaN count", { cartonCount: Number.NaN }, "invalid_count"],
        ["vendor-style pallet id", { palletId: "PLT-12345" }, "invalid_pallet_id"],
        ["7-digit date in pallet id", { palletId: "DSGC-PLT-2026121-000001" }, "invalid_pallet_id"],
        ["5-digit sequence in pallet id", { palletId: "DSGC-PLT-20261210-00001" }, "invalid_pallet_id"],
        ["7-digit sequence in pallet id", { palletId: "DSGC-PLT-20261210-0000001" }, "invalid_pallet_id"],
        ["carton-prefixed id", { palletId: "DSGC-CTN-20261210-000001" }, "invalid_pallet_id"],
        ["pallet id with suffix", { palletId: "DSGC-PLT-20261210-000001X" }, "invalid_pallet_id"],
      ];
      it.each(cases)("%s", async (_name, patch, code) => {
        const L = await newLine();
        const before = await snapshot(L);
        expectFail(await scan(L, patch as never), code);
        expect(await snapshot(L)).toEqual(before);
      });
    });

    it("a blank pallet id string means 'no id supplied', not an invalid id; the server issues one", async () => {
      const L = await newLine();
      const res = mustOk(await scan(L, { palletId: "   " }));
      expect(res.pallet.palletId).toMatch(PALLET_ID);
    });

    describe("permission (receiving.scan required)", () => {
      it.each([
        ["no capability", () => R.nobody],
        ["confirm only", () => R.confirmOnly],
        ["view only", () => R.viewOnly],
      ])("%s is forbidden and writes nothing", async (_n, who) => {
        const L = await newLine();
        const before = await snapshot(L);
        expectFail(await scan(L, {}, who()), "forbidden");
        expect(await snapshot(L)).toEqual(before);
      });

      it("a scan-only user can count", async () => {
        const L = await newLine();
        const res = mustOk(await scan(L, { cartonCount: 2 }, R.scanOnly));
        expect(res.pallet.palletId).toMatch(PALLET_ID);
      });

      it("an unauthenticated resolver is forbidden", async () => {
        const L = await newLine();
        const anon: RequestAuthorizationResolver = { getContext: async () => ({ kind: "unauthenticated" }) as never };
        expectFail(await mod.scanReceivingPallet(anon, { wrrId: L.wrrId, wrrItemId: L.lineId, lotNumber: "L", destination: "storage", cartonCount: 1 }, await depsFor(R.staff)), "forbidden");
      });

      it("a resolver grant is not enough on its own: RLS still refuses a user the database does not know as a scanner", async () => {
        // Resolver claims receiving.scan, but the DB session user holds no role.
        const liar = resolver(ctx(NOBODY, ["scan"]));
        DB_USER.set(liar, NOBODY);
        const L = await newLine();
        const before = await snapshot(L);
        const res = await scan(L, {}, liar);
        expect(res.ok).toBe(false);
        expect((res as { errors: string[] }).errors.join(" ")).not.toMatch(NO_DB_DETAIL);
        expect(await snapshot(L)).toEqual(before);
      });
    });

    it("(floor-network check) is refused with network_restricted and writes nothing when the network is not allowed", async () => {
      const L = await newLine();
      net.allowed = false;
      const before = await snapshot(L);
      expectFail(await scan(L), "network_restricted");
      net.allowed = true;
      expect(await snapshot(L)).toEqual(before);
    });

    it("(floor-network check) every loop action honours the network guard", async () => {
      const L = await newLine();
      const p = await count(L, 4);
      net.allowed = false;
      const results = [
        await state(L), await reconcile(L), await split(L, p.scanId, [1], 3),
        await resolvePos(L, { label: "A1-01" }), await place(L, p.palletId, { label: "A1-01" }),
        await mod.discardReceivingPalletScan(R.staff, { wrrId: L.wrrId, wrrItemId: L.lineId, scanId: p.scanId }, await depsFor(R.staff)),
        await confirm(L, "k-net"),
      ];
      net.allowed = true;
      for (const r of results) expectFail(r, "network_restricted");
      expect((await snapshot(L)).scans).toBe(1);
    });

    describe("status gating", () => {
      it.each(["staged_pending_arrival", "confirmed", "cancelled"])("a WRR in status %s is invalid_status", async (status) => {
        const L = await newLine({ status });
        expectFail(await scan(L), "invalid_status");
        expect((await snapshot(L)).scans).toBe(0);
      });

      it("a committed line is line_committed", async () => {
        const L = await newLine({ cartons: 5 });
        await countAndPlace(L, 5, S1);
        mustOk(await confirm(L, "k-gate"));
        const before = await snapshot(L);
        expectFail(await scan(L, { cartonCount: 1, lotNumber: "LOT-Z" }), "line_committed");
        expect(await snapshot(L)).toEqual(before);
      });

      it("an unknown line id is not_found", async () => {
        const L = await newLine();
        expectFail(await scan({ wrrId: L.wrrId, lineId: "00000000-0000-4000-8000-000000000000" }), "not_found");
      });

      it("a line paired with another WRR's id is not_found (no cross-WRR access)", async () => {
        const A = await newLine();
        const B = await newLine();
        expectFail(await scan({ wrrId: B.wrrId, lineId: A.lineId }), "not_found");
        expect((await snapshot(A)).scans).toBe(0);
      });

      it("a malformed (non-UUID) id fails cleanly: not ok, no database detail, nothing written", async () => {
        const L = await newLine();
        const res = await scan({ wrrId: "not-a-uuid", lineId: L.lineId });
        expect(res.ok).toBe(false);
        for (const e of (res as { errors: string[] }).errors) expect(e).not.toMatch(NO_DB_DETAIL);
        expect((await snapshot(L)).scans).toBe(0);
      });

      it("missing ids are invalid_input", async () => {
        const res = await mod.scanReceivingPallet(R.staff, { wrrId: "", wrrItemId: "", lotNumber: "L", destination: "storage", cartonCount: 1 }, await depsFor(R.staff));
        expectFail(res, "invalid_input");
      });

      it("a line whose item is not enrolled is item_not_enrolled", async () => {
        const wrrId = await mkWrr();
        const [l] = await sql`INSERT INTO wrr_items (wrr_id, item_id, lot_number, expected_qty, unit_cbm, uom) VALUES (${wrrId}, NULL, NULL, 100, 0.1, 'CTN') RETURNING id`;
        expectFail(await scan({ wrrId, lineId: l.id as string }), "item_not_enrolled");
      });

      it("an expected quantity that is not a whole number of cartons is spq_invalid", async () => {
        const L = await newLine({ qty: 95 });
        expectFail(await scan(L), "spq_invalid");
      });
    });
  });

  // ======================================================================
  // discardReceivingPalletScan (mis-scan recovery; conservation with splits)
  // ======================================================================
  describe("discardReceivingPalletScan", () => {
    const discard = async (L: Line, scanId: string, r = R.staff) =>
      mod.discardReceivingPalletScan(r, { wrrId: L.wrrId, wrrItemId: L.lineId, scanId }, await depsFor(r));

    it("removes the pallet and reduces the lot group; the last pallet removes the group", async () => {
      const L = await newLine();
      const a = await count(L, 4);
      const b = await count(L, 3);
      mustOk(await discard(L, b.scanId));
      expect((await snapshot(L))).toMatchObject({ scans: 1, groups: 1, groupCartons: 4, scanCartons: 4 });
      mustOk(await discard(L, a.scanId));
      expect(await snapshot(L)).toMatchObject({ scans: 0, groups: 0, groupCartons: 0 });
    });

    it("a child's cartons go back to the parent, so the line total is conserved", async () => {
      const L = await newLine();
      const p = await count(L, 6);
      const s = mustOk(await split(L, p.scanId, [2], 4));
      mustOk(await discard(L, s.children[0].scanId));
      const rows = await sql`SELECT carton_count FROM receiving_pallet_scans WHERE wrr_item_id = ${L.lineId}`;
      expect(rows).toEqual([{ carton_count: 6 }]);
      expect((await snapshot(L)).groupCartons).toBe(6);
    });

    it("a parent that still has children cannot be removed", async () => {
      const L = await newLine();
      const p = await count(L, 6);
      mustOk(await split(L, p.scanId, [2], 4));
      expectFail(await discard(L, p.scanId), "has_child_pallets");
      expect((await snapshot(L)).scans).toBe(2);
    });

    it("an unknown scan id is pallet_not_on_line; another line's pallet cannot be removed", async () => {
      const A = await newLine();
      const B = await newLine();
      const p = await count(B, 2);
      expectFail(await discard(A, p.scanId), "pallet_not_on_line");
      expectFail(await discard(A, "00000000-0000-4000-8000-000000000000"), "pallet_not_on_line");
      expect((await snapshot(B)).scans).toBe(1);
    });

    it("requires receiving.scan", async () => {
      const L = await newLine();
      const p = await count(L, 2);
      expectFail(await discard(L, p.scanId, R.confirmOnly), "forbidden");
      expect((await snapshot(L)).scans).toBe(1);
    });
  });

  // ======================================================================
  // splitReceivingPallet (R-SP-11, R-PL-7, R-PP-5)
  // ======================================================================
  describe("splitReceivingPallet (R-SP-11, R-PL-7)", () => {
    it("(R-PL-7, R-SP-11) creates child pallets with new ids and a parent link; the parent keeps the remainder; the lot group total is unchanged", async () => {
      const L = await newLine();
      const p = await count(L, 6);
      const res = mustOk(await split(L, p.scanId, [2, 1], 3));
      expect(res.parent).toMatchObject({ palletId: p.palletId, cartonCount: 3 });
      expect(res.children).toHaveLength(2);
      expect(res.children.map((c) => c.cartonCount)).toEqual([2, 1]);
      for (const c of res.children) {
        expect(c.palletId).toMatch(PALLET_ID);
        expect(c.parentScanId).toBe(p.scanId);
      }
      expect(new Set([p.palletId, ...res.children.map((c) => c.palletId)]).size).toBe(3);
      expect(res.message).toMatch(/2 child pallets/);
      const snap = await snapshot(L);
      expect(snap).toMatchObject({ scans: 3, scanCartons: 6, groupCartons: 6, groups: 1 });
      expect(stockOnly(snap)).toEqual(NO_STOCK);
      // children share the parent's lot group (same item, lot, destination)
      const groupIds = await sql`SELECT DISTINCT lot_group_id FROM receiving_pallet_scans WHERE wrr_item_id = ${L.lineId}`;
      expect(groupIds).toHaveLength(1);
    });

    it("(R-SP-11) a child plus remainder total above the parent is split_count_mismatch with difference +1, and writes nothing", async () => {
      const L = await newLine();
      const p = await count(L, 6);
      const before = await snapshot(L);
      const res = await split(L, p.scanId, [2, 2], 3);
      expectFail(res, "split_count_mismatch");
      expect((res as { difference?: number }).difference).toBe(1);
      expect(await snapshot(L)).toEqual(before);
      expect((await sql`SELECT carton_count FROM receiving_pallet_scans WHERE id = ${p.scanId}`)[0].carton_count).toBe(6);
    });

    it("(R-SP-11) a total below the parent is split_count_mismatch with difference -2", async () => {
      const L = await newLine();
      const p = await count(L, 6);
      const res = await split(L, p.scanId, [1], 3);
      expectFail(res, "split_count_mismatch");
      expect((res as { difference?: number }).difference).toBe(-2);
      expect((await snapshot(L)).scans).toBe(1);
    });

    it.each([
      ["parent keeps zero", [6], 0],
      ["no children", [], 6],
      ["zero-count child", [0, 3], 3],
      ["fractional child", [1.5], 4.5],
    ])("(R-SP-11) %s is split_invalid and writes nothing", async (_n, children, remainder) => {
      const L = await newLine();
      const p = await count(L, 6);
      const before = await snapshot(L);
      expectFail(await split(L, p.scanId, children as number[], remainder as number), "split_invalid");
      expect(await snapshot(L)).toEqual(before);
    });

    it("(R-PP-5) a pallet that already has a position cannot be split", async () => {
      const L = await newLine();
      const p = await count(L, 6);
      mustOk(await place(L, p.palletId, { locationId: S1 }));
      const before = await snapshot(L);
      expectFail(await split(L, p.scanId, [2], 4), "split_after_placement");
      expect(await snapshot(L)).toEqual(before);
    });

    it("an unknown parent, or a parent from another line, is pallet_not_on_line", async () => {
      const A = await newLine();
      const B = await newLine();
      const p = await count(B, 6);
      expectFail(await split(A, p.scanId, [2], 4), "pallet_not_on_line");
      expectFail(await split(A, "00000000-0000-4000-8000-000000000000", [2], 4), "pallet_not_on_line");
    });

    it("children carry an optional vendor reference (R-PL-6)", async () => {
      const L = await newLine();
      const p = await count(L, 6);
      const res = mustOk(await mod.splitReceivingPallet(R.staff, {
        wrrId: L.wrrId, wrrItemId: L.lineId, parentScanId: p.scanId, remainderCount: 4, clientRequestId: randomUUID(),
        children: [{ cartonCount: 2, externalReference: " V-77 " }],
      }, await depsFor(R.staff)));
      expect(res.children[0].externalReference).toBe("V-77");
    });

    it("requires receiving.scan", async () => {
      const L = await newLine();
      const p = await count(L, 6);
      expectFail(await split(L, p.scanId, [2], 4, R.confirmOnly), "forbidden");
      expect((await snapshot(L)).scans).toBe(1);
    });

    describe("clientRequestId idempotency", () => {
      it("(retry) a missing, null, blank or non-string clientRequestId is client_request_id_required and writes nothing", async () => {
        const L = await newLine();
        const p = await count(L, 6);
        const before = await snapshot(L);
        for (const v of [null, "", "   ", 42 as never]) {
          expectFail(await split(L, p.scanId, [2], 4, R.staff, v), "client_request_id_required");
        }
        const raw = await mod.splitReceivingPallet(R.staff, { wrrId: L.wrrId, wrrItemId: L.lineId, parentScanId: p.scanId, children: [{ cartonCount: 2 }], remainderCount: 4 } as never, await depsFor(R.staff));
        expectFail(raw, "client_request_id_required");
        expect(await snapshot(L)).toEqual(before);
      });

      it("(retry) a clientRequestId that is not a uuid is client_request_id_required and writes nothing", async () => {
        const L = await newLine();
        const p = await count(L, 6);
        const before = await snapshot(L);
        expectFail(await split(L, p.scanId, [2], 4, R.staff, "not-a-uuid"), "client_request_id_required");
        expect(await snapshot(L)).toEqual(before);
      });

      it("(retry) a lost-response retry returns the first split with replayed:true, creates no second set of children, and is NOT split_count_mismatch", async () => {
        const L = await newLine();
        const p = await count(L, 6);
        const key = randomUUID();
        const first = mustOk(await split(L, p.scanId, [2, 1], 3, R.staff, key));
        expect(first.replayed).toBe(false);
        const snap = await snapshot(L);
        // the parent now holds 3 cartons: a naive re-run of 2+1+3 against it would be a count mismatch
        const again = mustOk(await split(L, p.scanId, [2, 1], 3, R.staff, key));
        expect(again.replayed).toBe(true);
        expect(again.children.map((c) => c.palletId)).toEqual(first.children.map((c) => c.palletId));
        expect(again.children.map((c) => c.scanId)).toEqual(first.children.map((c) => c.scanId));
        expect(again.children.map((c) => c.cartonCount)).toEqual([2, 1]);
        expect(again.parent).toMatchObject({ palletId: p.palletId, cartonCount: 3 });
        expect(await snapshot(L)).toEqual(snap);
        expect(snap).toMatchObject({ scans: 3, scanCartons: 6, groupCartons: 6 });
      });

      it("(retry) children keep their order (ordinal) on replay", async () => {
        const L = await newLine();
        const p = await count(L, 8);
        const key = randomUUID();
        const first = mustOk(await split(L, p.scanId, [1, 2, 3], 2, R.staff, key));
        const again = mustOk(await split(L, p.scanId, [1, 2, 3], 2, R.staff, key));
        expect(again.children.map((c) => c.cartonCount)).toEqual([1, 2, 3]);
        expect(again.children.map((c) => c.palletId)).toEqual(first.children.map((c) => c.palletId));
      });

      it("(retry) the same id against a different parent is idempotency_key_conflict and changes nothing", async () => {
        const L = await newLine({ cartons: 12 });
        const a = await count(L, 6);
        const b = await count(L, 6);
        const key = randomUUID();
        mustOk(await split(L, a.scanId, [2], 4, R.staff, key));
        const before = await snapshot(L);
        expectFail(await split(L, b.scanId, [2], 4, R.staff, key), "idempotency_key_conflict");
        expect(await snapshot(L)).toEqual(before);
      });

      it("(retry) the same id with a different child count or remainder is idempotency_key_conflict and changes nothing", async () => {
        const L = await newLine();
        const p = await count(L, 6);
        const key = randomUUID();
        mustOk(await split(L, p.scanId, [2], 4, R.staff, key));
        const before = await snapshot(L);
        expectFail(await split(L, p.scanId, [3], 3, R.staff, key), "idempotency_key_conflict");
        expectFail(await split(L, p.scanId, [2, 1], 3, R.staff, key), "idempotency_key_conflict");
        expect(await snapshot(L)).toEqual(before);
      });

      it("(retry) concurrent submissions of the same key create exactly one set of children", async () => {
        const L = await newLine();
        const p = await count(L, 6);
        const key = randomUUID();
        const [a, b] = await Promise.all([split(L, p.scanId, [2, 1], 3, R.staff, key), split(L, p.scanId, [2, 1], 3, R.staff, key)]);
        expect(a.ok && b.ok).toBe(true);
        expect([mustOk(a).replayed, mustOk(b).replayed].sort()).toEqual([false, true]);
        expect(await snapshot(L)).toMatchObject({ scans: 3, scanCartons: 6 });
      });

      it("(retry) a new key for a genuinely new split of the same parent is a new request, and is split_count_mismatch against the reduced parent when the numbers do not add up", async () => {
        const L = await newLine();
        const p = await count(L, 6);
        mustOk(await split(L, p.scanId, [2], 4));
        const res = await split(L, p.scanId, [2], 4);
        expectFail(res, "split_count_mismatch");
        expect((res as { difference?: number }).difference).toBe(2);
      });
    });

    it("a split is refused on a committed line", async () => {
      const L = await newLine({ cartons: 6 });
      const p = await countAndPlace(L, 6, S1);
      mustOk(await confirm(L, "k-split-gate"));
      const scanRow = (await sql`SELECT id FROM receiving_pallet_scans WHERE pallet_id = ${p.palletId}`)[0];
      expectFail(await split(L, scanRow.id as string, [2], 4), "line_committed");
    });
  });

  // ======================================================================
  // resolveReceivingPosition (R-PP-2, R-PP-3)
  // ======================================================================
  describe("resolveReceivingPosition (R-PP-2, R-PP-3)", () => {
    it("resolves an empty storage position by label, case-insensitively", async () => {
      const L = await newLine();
      const res = mustOk(await resolvePos(L, { label: "a1-01" }));
      expect(res.position).toMatchObject({ locationId: S1, label: "A1-01", zone: "A", locationType: "storage", maxCbmCapacity: 100, occupiedByPalletId: null });
    });

    it("resolves an unlabelled inspection position by location id", async () => {
      const L = await newLine();
      const res = mustOk(await resolvePos(L, { locationId: I1 }));
      expect(res.position).toMatchObject({ locationId: I1, label: null, locationType: "inspection", maxCbmCapacity: null });
    });

    it("a position with no capacity limit reports maxCbmCapacity null", async () => {
      const L = await newLine();
      expect(mustOk(await resolvePos(L, { locationId: I1 })).position.maxCbmCapacity).toBeNull();
    });

    it("(R-PP-2) names the active pallet already in an occupied storage position", async () => {
      const L = await newLine();
      await activePalletAt(S1, "DSGC-PLT-20260101-900002");
      expect(mustOk(await resolvePos(L, { label: "A1-01" })).position.occupiedByPalletId).toBe("DSGC-PLT-20260101-900002");
    });

    it("(R-PP-2) names a pallet staged (claimed) at the position on any line", async () => {
      const A = await newLine();
      const B = await newLine();
      const p = await countAndPlace(A, 3, S2);
      expect(mustOk(await resolvePos(B, { label: "A1-02" })).position.occupiedByPalletId).toBe(p.palletId);
    });

    it("a released/consumed pallet does not occupy a position", async () => {
      const L = await newLine();
      const id = await activePalletAt(S3, "DSGC-PLT-20260101-900003");
      await sql.begin(async (tx) => {
        await tx.unsafe(`SET LOCAL session_replication_role = replica`);
        await tx`UPDATE pallets SET status = 'released' WHERE pallet_id = ${id}`;
      });
      expect(mustOk(await resolvePos(L, { label: "A1-03" })).position.occupiedByPalletId).toBeNull();
    });

    it("(R-PP-1 scope) inspection positions are staging areas that may hold several pallets, so they are never occupied", async () => {
      const L = await newLine({ cartons: 10 });
      await countAndPlace(L, 2, I1, { destination: "inspection", lotNumber: "LOT-I" });
      await countAndPlace(L, 2, I1, { destination: "inspection", lotNumber: "LOT-I" });
      expect(mustOk(await resolvePos(L, { locationId: I1 })).position.occupiedByPalletId).toBeNull();
    });

    it("an unknown label, an unknown id, or no reference at all is position_not_found", async () => {
      const L = await newLine();
      expectFail(await resolvePos(L, { label: "ZZ-99" }), "position_not_found");
      expectFail(await resolvePos(L, { locationId: "00000000-0000-4000-8000-000000000000" }), "position_not_found");
      expectFail(await resolvePos(L, {}), "position_not_found");
      expectFail(await resolvePos(L, { label: "   " }), "position_not_found");
    });

    it("an inactive position is position_inactive", async () => {
      const L = await newLine();
      expectFail(await resolvePos(L, { label: "A1-06" }), "position_inactive");
    });

    it("requires receiving.scan and an open line", async () => {
      const L = await newLine();
      expectFail(await resolvePos(L, { label: "A1-01" }, R.confirmOnly), "forbidden");
      const C = await newLine({ status: "confirmed" });
      expectFail(await resolvePos(C, { label: "A1-01" }), "invalid_status");
    });
  });

  // ======================================================================
  // placeReceivingPallet (R-SP-5, R-PP-2, R-PP-3, R-PP-5, R-PP-7)
  // ======================================================================
  describe("placeReceivingPallet (R-SP-5, R-PP-2, R-PP-5, R-PP-7)", () => {
    it("(R-SP-5) stages the pallet at the position by label, writes no inventory, and reports what is still unplaced", async () => {
      const L = await newLine();
      const a = await count(L, 4);
      await count(L, 3);
      const res = mustOk(await place(L, a.palletId, { label: "A1-01" }));
      expect(res.placement).toMatchObject({ palletId: a.palletId, locationId: S1, locationLabel: "A1-01" });
      expect(res.unplacedPallets).toBe(1);
      expect(res.message).toContain("A1-01");
      const row = (await sql`SELECT location_id, placed_by, placed_at FROM receiving_pallet_scans WHERE pallet_id = ${a.palletId}`)[0];
      expect(row.location_id).toBe(S1);
      expect(row.placed_by).toBe(STAFF);
      expect(row.placed_at).not.toBeNull();
      expect(stockOnly(await snapshot(L))).toEqual(NO_STOCK);
    });

    it("(R-SP-5) the pallet id is matched case-insensitively", async () => {
      const L = await newLine();
      const a = await count(L, 4);
      mustOk(await place(L, a.palletId.toLowerCase(), { locationId: S1 }));
    });

    it("re-placing the same pallet moves its staged position and frees the old one", async () => {
      const L = await newLine();
      const a = await count(L, 4);
      mustOk(await place(L, a.palletId, { locationId: S1 }));
      mustOk(await place(L, a.palletId, { locationId: S2 }));
      expect((await sql`SELECT location_id FROM receiving_pallet_scans WHERE pallet_id = ${a.palletId}`)[0].location_id).toBe(S2);
      const B = await newLine();
      expect(mustOk(await resolvePos(B, { label: "A1-01" })).position.occupiedByPalletId).toBeNull();
    });

    it("re-placing a pallet at its own current position is not 'occupied'", async () => {
      const L = await newLine();
      const a = await count(L, 4);
      mustOk(await place(L, a.palletId, { locationId: S1 }));
      mustOk(await place(L, a.palletId, { locationId: S1 }));
    });

    it("a pallet not counted on this line is pallet_not_on_line (including another line's pallet)", async () => {
      const A = await newLine();
      const B = await newLine();
      const p = await count(B, 2);
      expectFail(await place(A, p.palletId, { locationId: S1 }), "pallet_not_on_line");
      expectFail(await place(A, "DSGC-PLT-20261210-424242", { locationId: S1 }), "pallet_not_on_line");
    });

    it("a blank pallet id is invalid_input", async () => {
      const L = await newLine();
      expectFail(await place(L, "  ", { locationId: S1 }), "invalid_input");
    });

    it("a pallet in a Missing group is not placeable", async () => {
      const L = await newLine();
      const m = await count(L, 2, { lotNumber: "LOT-M", destination: "missing" });
      expectFail(await place(L, m.palletId, { locationId: S1 }), "missing_not_placeable");
      expect((await sql`SELECT location_id FROM receiving_pallet_scans WHERE pallet_id = ${m.palletId}`)[0].location_id).toBeNull();
    });

    it("position_not_found for an unknown label/id; position_inactive for an inactive one; nothing staged", async () => {
      const L = await newLine();
      const a = await count(L, 2);
      expectFail(await place(L, a.palletId, { label: "NOPE-1" }), "position_not_found");
      expectFail(await place(L, a.palletId, { locationId: "00000000-0000-4000-8000-000000000000" }), "position_not_found");
      expectFail(await place(L, a.palletId, {}), "position_not_found");
      expectFail(await place(L, a.palletId, { label: "A1-06" }), "position_inactive");
      expectFail(await place(L, a.palletId, { locationId: INACTIVE }), "position_inactive");
      expect((await sql`SELECT location_id FROM receiving_pallet_scans WHERE pallet_id = ${a.palletId}`)[0].location_id).toBeNull();
    });

    it("a Storage pallet needs a storage position and an Inspection pallet needs an inspection position", async () => {
      const L = await newLine({ cartons: 10 });
      const s = await count(L, 2);
      const i = await count(L, 2, { lotNumber: "LOT-I", destination: "inspection" });
      expectFail(await place(L, s.palletId, { locationId: I1 }), "position_wrong_type");
      expectFail(await place(L, i.palletId, { locationId: S1 }), "position_wrong_type");
      mustOk(await place(L, s.palletId, { locationId: S1 }));
      mustOk(await place(L, i.palletId, { locationId: I1 }));
    });

    it("(R-PP-2) a position holding an active pallet is position_occupied, and the message does not leak database detail", async () => {
      const L = await newLine();
      await activePalletAt(S1);
      const a = await count(L, 2);
      expectFail(await place(L, a.palletId, { label: "A1-01" }), "position_occupied");
      expect((await sql`SELECT location_id FROM receiving_pallet_scans WHERE pallet_id = ${a.palletId}`)[0].location_id).toBeNull();
    });

    it("(R-PP-2) a position already staged for another pallet on the SAME line is position_occupied", async () => {
      const A = await newLine();
      await countAndPlace(A, 2, S1);
      const sameLine = await count(A, 2);
      expectFail(await place(A, sameLine.palletId, { locationId: S1 }), "position_occupied");
      expect((await sql`SELECT location_id FROM receiving_pallet_scans WHERE pallet_id = ${sameLine.palletId}`)[0].location_id).toBeNull();
    });

    it("(R-PP-2) a position staged by ANOTHER open line is position_claimed, names that WRR, refuses the placement, and leaks no database detail", async () => {
      const A = await newLine();
      const B = await newLine();
      await countAndPlace(A, 2, S1);
      const wrrA = (await sql`SELECT wrr_number FROM wrr_documents WHERE id = ${A.wrrId}`)[0].wrr_number as string;
      const otherLine = await count(B, 2);
      const res = await place(B, otherLine.palletId, { locationId: S1 });
      expectFail(res, "position_claimed");
      expect((res as { conflict?: { wrrNumber: string } }).conflict).toEqual({ wrrNumber: wrrA });
      expect((await sql`SELECT location_id FROM receiving_pallet_scans WHERE pallet_id = ${otherLine.palletId}`)[0].location_id).toBeNull();
      // the other line's claim is untouched
      expect((await sql`SELECT count(*)::int n FROM receiving_pallet_scans WHERE location_id = ${S1}`)[0].n).toBe(1);
    });

    it("(R-PP-2) once the other line's claim is released (pallet moved), the position can be claimed", async () => {
      const A = await newLine();
      const B = await newLine();
      const a = await countAndPlace(A, 2, S1);
      const b = await count(B, 2);
      expectFail(await place(B, b.palletId, { locationId: S1 }), "position_claimed");
      mustOk(await place(A, a.palletId, { locationId: S2 }));
      mustOk(await place(B, b.palletId, { locationId: S1 }));
    });

    it("(R-PP-2) a claim on a line whose WRR is no longer receiving does not hold the position", async () => {
      const A = await newLine();
      const B = await newLine();
      await countAndPlace(A, 2, S1);
      await sql`UPDATE wrr_documents SET status = 'cancelled' WHERE id = ${A.wrrId}`;
      const b = await count(B, 2);
      mustOk(await place(B, b.palletId, { locationId: S1 }));
    });

    it("(R-PP-5) two child pallets cannot share one position; each takes its own", async () => {
      const L = await newLine();
      const p = await count(L, 6);
      const s = mustOk(await split(L, p.scanId, [2, 1], 3));
      mustOk(await place(L, p.palletId, { locationId: S1 }));
      mustOk(await place(L, s.children[0].palletId, { locationId: S2 }));
      expectFail(await place(L, s.children[1].palletId, { locationId: S2 }), "position_occupied");
      expectFail(await place(L, s.children[1].palletId, { locationId: S1 }), "position_occupied");
      mustOk(await place(L, s.children[1].palletId, { locationId: S3 }));
    });

    it("(R-PP-7) a pallet whose CBM (cartons x per-carton CBM) is above the position's max is over_capacity; one exactly at the max fits", async () => {
      const L = await newLine();
      const big = await count(L, 6); // 6 x 0.1 = 0.6 CBM > 0.5
      expectFail(await place(L, big.palletId, { label: "A1-05" }), "over_capacity");
      expectFail(await place(L, big.palletId, { locationId: SMALL }), "over_capacity");
      expect((await sql`SELECT location_id FROM receiving_pallet_scans WHERE pallet_id = ${big.palletId}`)[0].location_id).toBeNull();
      const exact = await count(L, 4);
      const five = await split(L, big.scanId, [1], 5); // parent now 5 cartons = 0.5 CBM
      mustOk(five);
      mustOk(await place(L, big.palletId, { locationId: SMALL }));
      expect(exact.palletId).toBeTruthy();
    });

    it("(R-PP-7) capacity is for ONE pallet, not a sum: a second small pallet in a different position is not affected by the first", async () => {
      const L = await newLine();
      const a = await count(L, 4);
      const b = await count(L, 4);
      mustOk(await place(L, a.palletId, { label: "A1-05" })); // 0.4 <= 0.5
      mustOk(await place(L, b.palletId, { label: "A1-01" }));
    });

    it("(R-PP-7) a position without a capacity limit accepts any size", async () => {
      const L = await newLine();
      const a = await count(L, 10, { destination: "inspection", lotNumber: "LOT-I" });
      mustOk(await place(L, a.palletId, { locationId: I1 }));
    });

    it("requires receiving.scan", async () => {
      const L = await newLine();
      const a = await count(L, 2);
      expectFail(await place(L, a.palletId, { locationId: S1 }, R.confirmOnly), "forbidden");
      expectFail(await place(L, a.palletId, { locationId: S1 }, R.nobody), "forbidden");
    });

    it("is refused once the line is committed", async () => {
      const L = await newLine({ cartons: 5 });
      const p = await countAndPlace(L, 5, S1);
      mustOk(await confirm(L, "k-place-gate"));
      expectFail(await place(L, p.palletId, { locationId: S2 }), "line_committed");
    });
  });

  // ======================================================================
  // confirmReceivingLinePlacement (R-RL-5, R-RL-6, R-RL-9, R-RL-10, R-SP-7)
  // ======================================================================
  describe("confirmReceivingLinePlacement", () => {
    describe("guards", () => {
      it("(permission) requires receiving.confirm: scan-only, view-only and no-capability users are forbidden and nothing is written", async () => {
        const L = await newLine({ cartons: 5 });
        await countAndPlace(L, 5, S1);
        const before = await snapshot(L);
        for (const r of [R.scanOnly, R.viewOnly, R.nobody]) expectFail(await confirm(L, "k-perm", {}, r), "forbidden");
        expect(await snapshot(L)).toEqual(before);
      });

      it("a blank, whitespace-only or over-long idempotency key is idempotency_key_required, and an unauthorised caller still sees forbidden", async () => {
        const L = await newLine({ cartons: 5 });
        await countAndPlace(L, 5, S1);
        expectFail(await confirm(L, ""), "idempotency_key_required");
        expectFail(await confirm(L, "   "), "idempotency_key_required");
        expectFail(await confirm(L, "k".repeat(201)), "idempotency_key_required");
        expectFail(await confirm(L, "", {}, R.scanOnly), "forbidden");
        expect(stockOnly(await snapshot(L))).toEqual(NO_STOCK);
      });

      it("(R-SP-7) presence attestation must be exactly true; otherwise nothing is written and the line stays open", async () => {
        const L = await newLine({ cartons: 5 });
        await countAndPlace(L, 5, S1);
        for (const v of [false, undefined, "true", 1] as unknown[]) {
          const res = await mod.confirmReceivingLinePlacement(R.staff, { wrrId: L.wrrId, wrrItemId: L.lineId, idempotencyKey: "k-att", presenceAttested: v as boolean }, await depsFor(R.staff));
          expectFail(res, "presence_attestation_required");
        }
        expect(stockOnly(await snapshot(L))).toEqual(NO_STOCK);
        expect((await snapshot(L)).stagedScans).toBe(1);
      });

      it("a line with nothing counted at all is no_pallets, and writes nothing", async () => {
        const L = await newLine();
        expectFail(await confirm(L, "k-none"), "no_pallets");
        expect(stockOnly(await snapshot(L))).toEqual(NO_STOCK);
        expect((await sql`SELECT status FROM wrr_documents WHERE id = ${L.wrrId}`)[0].status).toBe("receiving_in_progress");
      });

      it("a counted-then-discarded line (nothing left counted) is no_pallets again", async () => {
        const L = await newLine();
        const p = await count(L, 2);
        mustOk(await mod.discardReceivingPalletScan(R.staff, { wrrId: L.wrrId, wrrItemId: L.lineId, scanId: p.scanId }, await depsFor(R.staff)));
        expectFail(await confirm(L, "k-discarded"), "no_pallets");
      });

      it("(R-RL-10) a line with an unplaced pallet is unplaced_pallets, writes no stock, and stays open; placing it then lets the same line confirm", async () => {
        const L = await newLine({ cartons: 10 });
        await countAndPlace(L, 5, S1);
        const waiting = await count(L, 5);
        const res = await confirm(L, "k-open");
        expectFail(res, "unplaced_pallets");
        const snap = await snapshot(L);
        expect(stockOnly(snap)).toEqual(NO_STOCK);
        expect(snap.stagedScans).toBe(2);
        expect((await sql`SELECT status FROM wrr_documents WHERE id = ${L.wrrId}`)[0].status).toBe("receiving_in_progress");
        mustOk(await place(L, waiting.palletId, { locationId: S2 }));
        const ok = mustOk(await confirm(L, "k-open"));
        expect(ok.summary.cartonsReceived).toBe(10);
      });

      it("(R-RL-10) a pallet for which no position exists leaves the line open; a Missing pallet does not need one", async () => {
        const L = await newLine({ cartons: 10 });
        await countAndPlace(L, 5, S1);
        await count(L, 2, { lotNumber: "LOT-M", destination: "missing" });
        const res = mustOk(await confirm(L, "k-missing-needs-none"));
        expect(res.summary.cartonsMissing).toBe(2);
      });

      it("an invalid WRR status without a prior commit is invalid_status", async () => {
        const L = await newLine({ cartons: 5, status: "staged_pending_arrival" });
        expectFail(await confirm(L, "k-status"), "invalid_status");
      });

      it("an unknown line is not_found", async () => {
        const L = await newLine();
        expectFail(await confirm({ wrrId: L.wrrId, lineId: "00000000-0000-4000-8000-000000000000" }, "k-nf"), "not_found");
      });

      it("a line whose WRR was confirmed by another route without a loop commit is invalid_status or line_committed, never silently succeeds", async () => {
        const L = await newLine({ cartons: 5 });
        await countAndPlace(L, 5, S1);
        await sql`UPDATE wrr_documents SET status = 'cancelled' WHERE id = ${L.wrrId}`;
        const res = await confirm(L, "k-cancelled");
        expect(res.ok).toBe(false);
        expect(stockOnly(await snapshot(L))).toEqual(NO_STOCK);
      });

      it("(position re-check) a position taken by an active pallet after placement is position_occupied at confirm; nothing is written; the line stays open", async () => {
        const L = await newLine({ cartons: 5 });
        await countAndPlace(L, 5, S1);
        await activePalletAt(S1);
        const res = await confirm(L, "k-taken");
        expectFail(res, "position_occupied");
        const snap = await snapshot(L);
        expect(stockOnly(snap)).toEqual(NO_STOCK);
        expect(snap.stagedScans).toBe(1);
      });

      it("(position re-check) a position deactivated after placement is position_inactive at confirm", async () => {
        const L = await newLine({ cartons: 5 });
        await countAndPlace(L, 5, S1);
        await sql`UPDATE locations SET is_active = false WHERE id = ${S1}`;
        expectFail(await confirm(L, "k-inactive"), "position_inactive");
        expect(stockOnly(await snapshot(L))).toEqual(NO_STOCK);
      });

      it("(capacity re-check) a reduced rack capacity rejects confirmation without stock writes", async () => {
        const L = await newLine({ cartons: 5 });
        await countAndPlace(L, 5, S1);
        await sql`UPDATE locations SET max_cbm_capacity = 0.1 WHERE id = ${S1}`;
        expectFail(await confirm(L, "k-capacity-recheck"), "over_capacity");
        expect(stockOnly(await snapshot(L))).toEqual(NO_STOCK);
      });

      it("(position re-check) two staged pallets forced onto one storage position are refused as position_occupied", async () => {
        const L = await newLine({ cartons: 10 });
        const a = await countAndPlace(L, 5, S1);
        const b = await countAndPlace(L, 5, S2);
        await sql`UPDATE receiving_pallet_scans SET location_id = ${S1} WHERE pallet_id = ${b.palletId}`;
        expect(a.palletId).toBeTruthy();
        expectFail(await confirm(L, "k-claim"), "position_occupied");
        expect(stockOnly(await snapshot(L))).toEqual(NO_STOCK);
      });
    });

    describe("happy path: Storage lots (R-RL-5, R-RL-6)", () => {
      it("creates one lot per group, balances per lot+position, receiving ledger rows, putaway allocations, one inventory unit per carton, one pallet row per counted pallet, and confirms the WRR", async () => {
        const L = await newLine({ cartons: 10 });
        const a1 = await countAndPlace(L, 4, S1, { lotNumber: "LOT-A" });
        const a2 = await countAndPlace(L, 2, S2, { lotNumber: "LOT-A" });
        const b1 = await countAndPlace(L, 4, S3, { lotNumber: "LOT-B", externalReference: "VEND-REF-1" });

        const res = mustOk(await confirm(L, "k-happy"));
        expect(res.replayed).toBe(false);
        expect(res.message).toMatch(/10 cartons/);
        expect(res.summary).toMatchObject({ palletCount: 3, cartonsReceived: 10, cartonsMissing: 0, inspectionCaseCount: 0 });
        expect(res.summary.lots.map((l) => [l.lotNumber, l.destination, l.cartons]).sort()).toEqual([["LOT-A", "storage", 6], ["LOT-B", "storage", 4]]);

        // one lot per group, available, owned by the VMI vendor
        const lots = await sql`SELECT id, lot_number, status, owner_party_id, flow_type, item_id FROM lots WHERE wrr_item_id = ${L.lineId} ORDER BY lot_number`;
        expect(lots.map((l) => [l.lot_number, l.status, l.owner_party_id, l.flow_type, l.item_id])).toEqual([
          ["LOT-A", "available", vendorId, "vmi", itemId],
          ["LOT-B", "available", vendorId, "vmi", itemId],
        ]);
        const lotA = lots[0].id as string;
        const lotB = lots[1].id as string;

        // balances: per (lot, location), in pieces (cartons x SPQ 10)
        const bal = await sql`SELECT lot_id, location_id, qty_received, qty_remaining, qty_committed FROM lot_location_balances WHERE lot_id IN ${sql([lotA, lotB])}`;
        const byKey = new Map(bal.map((b) => [`${b.lot_id}:${b.location_id}`, b]));
        expect(bal).toHaveLength(3);
        expect(byKey.get(`${lotA}:${S1}`)).toMatchObject({ qty_received: 40, qty_remaining: 40, qty_committed: 0 });
        expect(byKey.get(`${lotA}:${S2}`)).toMatchObject({ qty_received: 20, qty_remaining: 20 });
        expect(byKey.get(`${lotB}:${S3}`)).toMatchObject({ qty_received: 40, qty_remaining: 40 });

        // ledger: one 'receiving' row per (lot, position), to that position
        const tx = await sql`SELECT movement_type, to_location_id, qty, lot_id, wrr_id, performed_by_user_id FROM inventory_transactions WHERE lot_id IN ${sql([lotA, lotB])}`;
        expect(tx).toHaveLength(3);
        for (const t of tx) {
          expect(t.movement_type).toBe("receiving");
          expect(t.wrr_id).toBe(L.wrrId);
          expect(t.performed_by_user_id).toBe(STAFF);
        }
        expect(tx.reduce((n, t) => n + Number(t.qty), 0)).toBe(100);

        // putaway allocations in cartons per position
        const alloc = await sql`SELECT location_id, qty FROM wrr_item_putaway_allocations WHERE wrr_item_id = ${L.lineId}`;
        expect(Object.fromEntries(alloc.map((x) => [x.location_id as string, Number(x.qty)]))).toEqual({ [S1]: 4, [S2]: 2, [S3]: 4 });

        // one carton record per carton, unique, indexed 1..10 line-wide, at its pallet's position
        const units = await sql`SELECT unit_index, unit_id, carton_id, status, location_id, lot_id FROM inventory_units WHERE wrr_item_id = ${L.lineId} ORDER BY unit_index`;
        expect(units).toHaveLength(10);
        expect(units.map((u) => u.unit_index)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
        expect(new Set(units.map((u) => u.unit_id)).size).toBe(10);
        expect(new Set(units.map((u) => u.carton_id)).size).toBe(10);
        expect(units.every((u) => u.status === "available")).toBe(true);
        const perLoc = new Map<string, number>();
        for (const u of units) perLoc.set(u.location_id as string, (perLoc.get(u.location_id as string) ?? 0) + 1);
        expect(Object.fromEntries(perLoc)).toEqual({ [S1]: 4, [S2]: 2, [S3]: 4 });

        // pallets: one per counted pallet, active, at its position, with lot, line, count and vendor ref
        const pal = await sql`SELECT pallet_id, status, location_id, lot_id, wrr_item_id, carton_count, lot_number, item_id, external_reference FROM pallets WHERE wrr_item_id = ${L.lineId} ORDER BY pallet_id`;
        expect(pal).toHaveLength(3);
        const byId = new Map(pal.map((p) => [p.pallet_id as string, p]));
        expect(byId.get(a1.palletId)).toMatchObject({ status: "active", location_id: S1, lot_id: lotA, carton_count: 4, lot_number: "LOT-A", item_id: itemId });
        expect(byId.get(a2.palletId)).toMatchObject({ location_id: S2, lot_id: lotA, carton_count: 2 });
        expect(byId.get(b1.palletId)).toMatchObject({ location_id: S3, lot_id: lotB, carton_count: 4, external_reference: "VEND-REF-1" });

        // staged rows become committed and point at their pallet
        const scans = await sql`SELECT status, committed_pallet_uuid FROM receiving_pallet_scans WHERE wrr_item_id = ${L.lineId}`;
        expect(scans.every((s) => s.status === "committed" && s.committed_pallet_uuid)).toBe(true);

        // line + WRR state, idempotency record, no shortage, no inspection
        const line = (await sql`SELECT committed_at, scanned_qty, disposition FROM wrr_items WHERE id = ${L.lineId}`)[0];
        expect(line.committed_at).not.toBeNull();
        expect(line.scanned_qty).toBe(10);
        expect(line.disposition).toBe("store");
        expect((await sql`SELECT status FROM wrr_documents WHERE id = ${L.wrrId}`)[0].status).toBe("confirmed");
        const snap = await snapshot(L);
        expect(snap).toMatchObject({ commits: 1, discrepancies: 0, cases: 0 });
        const rec = (await sql`SELECT idempotency_key, committed_by, result FROM receiving_line_commits WHERE wrr_item_id = ${L.lineId}`)[0];
        expect(rec).toMatchObject({ idempotency_key: "k-happy", committed_by: STAFF });
        expect(rec.result).toMatchObject({ palletCount: 3, cartonsReceived: 10 });
        expect(alerts.quarantine).not.toHaveBeenCalled();
      });

      it("a confirm-only user can commit a line staged by a scanner (receiving.confirm is the commit capability)", async () => {
        const L = await newLine({ cartons: 5 });
        await countAndPlace(L, 5, S1);
        // Real RLS: the confirm-only user must be allowed every write the commit makes.
        const res = await confirm(L, "k-confirm-only", {}, R.confirmOnly);
        if (!res.ok) throw new Error("confirm-only commit failed: " + JSON.stringify(res) + " server log: " + JSON.stringify(errSpy.mock.calls.slice(-1)));
        expect((await snapshot(L)).lots).toBe(1);
      });

      it("the WRR becomes confirmed only after every line is committed", async () => {
        const wrrId = await mkWrr();
        const A: Line = { wrrId, lineId: await mkLine(wrrId, { cartons: 5 }) };
        const B: Line = { wrrId, lineId: await mkLine(wrrId, { cartons: 5 }) };
        await countAndPlace(A, 5, S1);
        await countAndPlace(B, 5, S2);
        mustOk(await confirm(A, "k-line-a"));
        expect((await sql`SELECT status FROM wrr_documents WHERE id = ${wrrId}`)[0].status).toBe("receiving_in_progress");
        mustOk(await confirm(B, "k-line-b"));
        expect((await sql`SELECT status FROM wrr_documents WHERE id = ${wrrId}`)[0].status).toBe("confirmed");
      });

      it("(R-RL-8, R-LG-4) the same lot number on another line creates its own lot (lot number is not unique)", async () => {
        const wrrId = await mkWrr();
        const A: Line = { wrrId, lineId: await mkLine(wrrId, { cartons: 3 }) };
        const B: Line = { wrrId, lineId: await mkLine(wrrId, { cartons: 3 }) };
        await countAndPlace(A, 3, S1, { lotNumber: "LOT-SAME" });
        await countAndPlace(B, 3, S2, { lotNumber: "LOT-SAME" });
        mustOk(await confirm(A, "k-same-a"));
        mustOk(await confirm(B, "k-same-b"));
        const lots = await sql`SELECT id FROM lots WHERE lot_number = 'LOT-SAME'`;
        expect(new Set(lots.map((l) => l.id)).size).toBe(2);
      });
    });

    describe("split pallets (R-SP-11, R-PL-4, R-PP-5)", () => {
      it("commits parent and children as separate pallets, parents first, each in its own position, with the parent link", async () => {
        const L = await newLine({ cartons: 6 });
        const p = await count(L, 6);
        const s = mustOk(await split(L, p.scanId, [2, 1], 3));
        mustOk(await place(L, p.palletId, { locationId: S1 }));
        mustOk(await place(L, s.children[0].palletId, { locationId: S2 }));
        mustOk(await place(L, s.children[1].palletId, { locationId: S3 }));
        const res = mustOk(await confirm(L, "k-split"));
        expect(res.summary).toMatchObject({ palletCount: 3, cartonsReceived: 6 });
        const pal = await sql`SELECT id, pallet_id, parent_pallet_id, carton_count, location_id, status FROM pallets WHERE wrr_item_id = ${L.lineId}`;
        expect(pal).toHaveLength(3);
        const parent = pal.find((x) => x.pallet_id === p.palletId)!;
        expect(parent.parent_pallet_id).toBeNull();
        expect(parent.carton_count).toBe(3);
        for (const c of s.children) {
          const row = pal.find((x) => x.pallet_id === c.palletId)!;
          expect(row.parent_pallet_id).toBe(parent.id);
          expect(row.status).toBe("active");
        }
        expect(pal.reduce((n, x) => n + (x.carton_count as number), 0)).toBe(6);
        expect(new Set(pal.map((x) => x.location_id)).size).toBe(3);
        expect((await snapshot(L)).units).toBe(6);
        // balances roll up per (lot, position): three positions, 30 + 20 + 10 pieces
        const bal = await sql`SELECT qty_received FROM lot_location_balances b JOIN lots l ON l.id = b.lot_id WHERE l.wrr_item_id = ${L.lineId} ORDER BY qty_received`;
        expect(bal.map((b) => b.qty_received)).toEqual([10, 20, 30]);
      });

      it("a split child left unplaced keeps the line open", async () => {
        const L = await newLine({ cartons: 6 });
        const p = await count(L, 6);
        mustOk(await split(L, p.scanId, [2], 4));
        mustOk(await place(L, p.palletId, { locationId: S1 }));
        expectFail(await confirm(L, "k-split-open"), "unplaced_pallets");
      });
    });

    describe("Inspection and Missing (R-RL-9, R-IN-1, R-RL-5)", () => {
      it("an Inspection group becomes a quarantined lot with quarantined cartons at the inspection position and one open inbound inspection case; a quarantine alert is sent once", async () => {
        const L = await newLine({ cartons: 4 });
        await countAndPlace(L, 4, I1, { lotNumber: "LOT-I", destination: "inspection" });
        const res = mustOk(await confirm(L, "k-insp"));
        expect(res.summary).toMatchObject({ inspectionCaseCount: 1, cartonsReceived: 4 });
        const lot = (await sql`SELECT id, status FROM lots WHERE wrr_item_id = ${L.lineId}`)[0];
        expect(lot.status).toBe("quarantined");
        const bal = (await sql`SELECT location_id, qty_received FROM lot_location_balances WHERE lot_id = ${lot.id as string}`)[0];
        expect(bal).toMatchObject({ location_id: I1, qty_received: 40 });
        const units = await sql`SELECT status, location_id FROM inventory_units WHERE wrr_item_id = ${L.lineId}`;
        expect(units).toHaveLength(4);
        expect(units.every((u) => u.status === "quarantined" && u.location_id === I1)).toBe(true);
        const cases = await sql`SELECT context_type, status, lot_id, item_id, party_id, source_ref_type FROM inspection_cases WHERE source_ref_id = ${L.lineId}`;
        expect(cases).toEqual([{ context_type: "inbound", status: "open", lot_id: lot.id, item_id: itemId, party_id: vendorId, source_ref_type: "wrr_item" }]);
        expect((await sql`SELECT disposition FROM wrr_items WHERE id = ${L.lineId}`)[0].disposition).toBe("inspect");
        // Inspection stock is not putaway to storage
        expect((await snapshot(L)).allocations).toBe(0);
        expect(alerts.quarantine).toHaveBeenCalledTimes(1);
      });

      it("(R-RL-9) two Inspection groups open two inspection cases, one per lot group", async () => {
        const L = await newLine({ cartons: 6 });
        await countAndPlace(L, 3, I1, { lotNumber: "LOT-I1", destination: "inspection" });
        await countAndPlace(L, 3, I2, { lotNumber: "LOT-I2", destination: "inspection" });
        const res = mustOk(await confirm(L, "k-two-cases"));
        expect(res.summary.inspectionCaseCount).toBe(2);
        const cases = await sql`SELECT lot_id FROM inspection_cases WHERE source_ref_id = ${L.lineId}`;
        expect(cases).toHaveLength(2);
        expect(new Set(cases.map((c) => c.lot_id)).size).toBe(2);
      });

      it("(R-RL-9) the same lot number going to Storage and to Inspection yields two lots, one available and one quarantined", async () => {
        const L = await newLine({ cartons: 5 });
        await countAndPlace(L, 3, S1, { lotNumber: "LOT-X" });
        await countAndPlace(L, 2, I1, { lotNumber: "LOT-X", destination: "inspection" });
        mustOk(await confirm(L, "k-x"));
        const lots = await sql`SELECT status FROM lots WHERE wrr_item_id = ${L.lineId} ORDER BY status`;
        expect(lots.map((l) => l.status)).toEqual(["available", "quarantined"]);
        expect((await snapshot(L)).cases).toBe(1);
      });

      it("(R-RL-5) Missing creates no lot, balance, ledger row, carton record or pallet, but the shortage is recorded; the pallets still close", async () => {
        const L = await newLine({ cartons: 10 });
        await countAndPlace(L, 5, S1, { lotNumber: "LOT-S" });
        await count(L, 2, { lotNumber: "LOT-M", destination: "missing" });
        const res = mustOk(await confirm(L, "k-short-missing"));
        expect(res.summary).toMatchObject({ palletCount: 1, cartonsReceived: 5, cartonsMissing: 2 });
        const snap = await snapshot(L);
        expect(snap).toMatchObject({ lots: 1, balances: 1, txns: 1, units: 5, pallets: 1, cases: 0 });
        const disc = await sql`SELECT expected_cartons, received_cartons, missing_cartons, status FROM receiving_discrepancies WHERE wrr_item_id = ${L.lineId}`;
        expect(disc).toEqual([{ expected_cartons: 10, received_cartons: 5, missing_cartons: 5, status: "open" }]);
        expect((await sql`SELECT status FROM receiving_pallet_scans WHERE wrr_item_id = ${L.lineId} AND status <> 'committed'`)).toHaveLength(0);
      });

      it("a line received short with nothing marked Missing still commits and records the shortage", async () => {
        const L = await newLine({ cartons: 10 });
        await countAndPlace(L, 8, S1);
        const res = mustOk(await confirm(L, "k-short"));
        expect(res.summary).toMatchObject({ cartonsReceived: 8, cartonsMissing: 0 });
        const disc = await sql`SELECT expected_cartons, received_cartons, missing_cartons FROM receiving_discrepancies WHERE wrr_item_id = ${L.lineId}`;
        expect(disc).toEqual([{ expected_cartons: 10, received_cartons: 8, missing_cartons: 2 }]);
      });

      it("a full count creates no discrepancy", async () => {
        const L = await newLine({ cartons: 4 });
        await countAndPlace(L, 4, S1);
        mustOk(await confirm(L, "k-full"));
        expect((await snapshot(L)).discrepancies).toBe(0);
      });

      it("(R-RL-5, R-RL-10) a line whose every counted pallet is Missing is a valid shortage: it commits as an OS&D shortage and creates no inventory", async () => {
        // Spec: R-RL-5 requires every pallet to have a position OR a Missing destination.
        // The older commitWrrLine test (AC 2026-11-04) also commits an all-Missing line.
        const L = await newLine({ cartons: 3 });
        await count(L, 3, { lotNumber: "LOT-M", destination: "missing" });
        const res = await confirm(L, "k-all-missing");
        expect(res.ok, JSON.stringify(res)).toBe(true);
        const snap = await snapshot(L);
        expect(snap).toMatchObject({ lots: 0, balances: 0, units: 0, pallets: 0, txns: 0 });
        expect((await sql`SELECT missing_cartons FROM receiving_discrepancies WHERE wrr_item_id = ${L.lineId}`)[0].missing_cartons).toBe(3);
      });
    });

    describe("idempotency (R-RL-6, 07 R2a(8))", () => {
      it("a repeat with the same key returns the original result with replayed:true and creates nothing a second time; alerts fire only for the first call", async () => {
        const L = await newLine({ cartons: 6 });
        await countAndPlace(L, 3, S1, { lotNumber: "LOT-1" });
        await countAndPlace(L, 3, I1, { lotNumber: "LOT-2", destination: "inspection" });
        const first = mustOk(await confirm(L, "k-idem"));
        const snap1 = await snapshot(L);
        const second = mustOk(await confirm(L, "k-idem"));
        expect(first.replayed).toBe(false);
        expect(second.replayed).toBe(true);
        expect(second.summary).toEqual(first.summary);
        expect(second.message).toMatch(/already confirmed/i);
        expect(await snapshot(L)).toEqual(snap1);
        expect(alerts.quarantine).toHaveBeenCalledTimes(1);
      });

      it("a different key for an already-committed line returns the first result, not a new commit", async () => {
        const L = await newLine({ cartons: 4 });
        await countAndPlace(L, 4, S1);
        const first = mustOk(await confirm(L, "k-first"));
        const snap1 = await snapshot(L);
        const second = mustOk(await confirm(L, "k-second"));
        expect(second.replayed).toBe(true);
        expect(second.summary).toEqual(first.summary);
        expect(await snapshot(L)).toEqual(snap1);
        expect((await sql`SELECT idempotency_key FROM receiving_line_commits WHERE wrr_item_id = ${L.lineId}`).map((r) => r.idempotency_key)).toEqual(["k-first"]);
      });

      it("a replay works for a user who did not make the first commit, and after the WRR itself is confirmed", async () => {
        const L = await newLine({ cartons: 4 });
        await countAndPlace(L, 4, S1);
        mustOk(await confirm(L, "k-who", {}, R.staff));
        expect((await sql`SELECT status FROM wrr_documents WHERE id = ${L.wrrId}`)[0].status).toBe("confirmed");
        const again = mustOk(await confirm(L, "k-who", {}, R.confirmOnly));
        expect(again.replayed).toBe(true);
      });

      it("a replay does not need a fresh attestation and does not re-validate positions", async () => {
        const L = await newLine({ cartons: 4 });
        await countAndPlace(L, 4, S1);
        mustOk(await confirm(L, "k-noatt"));
        const again = mustOk(await confirm(L, "k-noatt", { presenceAttested: false }));
        expect(again.replayed).toBe(true);
      });

      it("a key already used for another line is idempotency_key_conflict; the second line stays open and unwritten", async () => {
        const A = await newLine({ cartons: 4 });
        const B = await newLine({ cartons: 4 });
        await countAndPlace(A, 4, S1);
        await countAndPlace(B, 4, S2);
        mustOk(await confirm(A, "k-shared"));
        const res = await confirm(B, "k-shared");
        expectFail(res, "idempotency_key_conflict");
        expect(stockOnly(await snapshot(B))).toEqual(NO_STOCK);
        expect((await snapshot(B)).stagedScans).toBe(1);
        // B can still be committed with its own key
        mustOk(await confirm(B, "k-own"));
      });

      it("a failed attempt does not consume the key: the same key works on retry once the cause is fixed", async () => {
        const L = await newLine({ cartons: 4 });
        const p = await count(L, 4);
        expectFail(await confirm(L, "k-retry"), "unplaced_pallets");
        mustOk(await place(L, p.palletId, { locationId: S1 }));
        const ok = mustOk(await confirm(L, "k-retry"));
        expect(ok.replayed).toBe(false);
      });

      it("two simultaneous confirms of the same line commit exactly once", async () => {
        const L = await newLine({ cartons: 4 });
        await countAndPlace(L, 4, S1);
        const [a, b] = await Promise.all([confirm(L, "k-race"), confirm(L, "k-race")]);
        expect(a.ok && b.ok).toBe(true);
        expect([mustOk(a).replayed, mustOk(b).replayed].sort()).toEqual([false, true]);
        expect(await snapshot(L)).toMatchObject({ lots: 1, balances: 1, txns: 1, units: 4, pallets: 1, commits: 1 });
      });
    });

    describe("transaction integrity (all-or-nothing)", () => {
      it("(R-PP-1, R-PP-2) two lines racing for one position: the second line's placement is refused with position_claimed and the first line still commits", async () => {
        const A = await newLine({ cartons: 3 });
        const B = await newLine({ cartons: 3 });
        const pa = await count(A, 3);
        const pb = await count(B, 3);
        const [ra, rb] = await Promise.all([place(A, pa.palletId, { locationId: S1 }), place(B, pb.palletId, { locationId: S1 })]);
        const oks = [ra, rb].filter((r) => r.ok);
        const fails = [ra, rb].filter((r) => !r.ok);
        expect(oks).toHaveLength(1);
        expectFail(fails[0], "position_claimed");
        const [winner, loser] = ra.ok ? [A, B] : [B, A];
        mustOk(await confirm(winner, "k-race-winner"));
        expect((await snapshot(winner)).pallets).toBe(1);
        expect(stockOnly(await snapshot(loser))).toEqual(NO_STOCK);
        expect((await snapshot(loser)).stagedScans).toBe(1);
        // the loser can take another position and commit
        const loserPallet = (await sql`SELECT pallet_id FROM receiving_pallet_scans WHERE wrr_item_id = ${loser.lineId}`)[0].pallet_id as string;
        mustOk(await place(loser, loserPallet, { locationId: S2 }));
        mustOk(await confirm(loser, "k-race-loser"));
        expect((await sql`SELECT count(*)::int n FROM pallets WHERE location_id = ${S1} AND status = 'active'`)[0].n).toBe(1);
      });

      it("(R-PP-1) with both claims forced onto one position by SQL, two concurrent confirms never put two active pallets there; each refusal is position_claimed naming the other WRR, with no database detail, and nothing partial is written", async () => {
        // The action's pre-check sees the other open line's claim, so for a forced double claim BOTH confirms are
        // refused (neither wins) rather than one racing through to the 0080 index. The index itself is proven
        // directly in lib/db/__tests__/receiving-line-loop.integration.test.ts ("0080 commit-time backstop").
        const A = await newLine({ cartons: 3 });
        const B = await newLine({ cartons: 3 });
        const pa = await countAndPlace(A, 3, S1);
        const pb = await countAndPlace(B, 3, S2);
        await sql`UPDATE receiving_pallet_scans SET location_id = ${S1} WHERE pallet_id = ${pb.palletId}`;
        expect(pa.palletId).toBeTruthy();
        const [ra, rb] = await Promise.all([confirm(A, "k-race-a"), confirm(B, "k-race-b")]);
        expect([ra, rb].filter((r) => r.ok).length, JSON.stringify([ra, rb])).toBeLessThanOrEqual(1);
        for (const [res, other] of [[ra, B], [rb, A]] as const) {
          if (res.ok) continue;
          expectFail(res, "position_claimed");
          const otherWrr = (await sql`SELECT wrr_number FROM wrr_documents WHERE id = ${other.wrrId}`)[0].wrr_number as string;
          expect((res as { conflict?: { wrrNumber: string } }).conflict).toEqual({ wrrNumber: otherWrr });
        }
        for (const L of [A, B]) {
          const snap = await snapshot(L);
          // a line either committed completely or wrote nothing
          if (snap.pallets === 0) expect(stockOnly(snap)).toEqual(NO_STOCK);
          else expect(snap).toMatchObject({ pallets: 1, lots: 1, balances: 1, units: 3, commits: 1 });
        }
        expect((await sql`SELECT count(*)::int n FROM pallets WHERE location_id = ${S1} AND status = 'active'`)[0].n).toBeLessThanOrEqual(1);
        expect((await sql`SELECT count(*)::int n FROM lot_location_balances WHERE location_id = ${S1}`)[0].n).toBeLessThanOrEqual(1);
      });

      it("(R-PP-1) a position staged by another open line blocks the commit with position_claimed, names that WRR, and writes nothing", async () => {
        const A = await newLine({ cartons: 3 });
        const B = await newLine({ cartons: 3 });
        await countAndPlace(A, 3, S1);
        const pb = await countAndPlace(B, 3, S2);
        await sql`UPDATE receiving_pallet_scans SET location_id = ${S1} WHERE pallet_id = ${pb.palletId}`;
        const wrrA = (await sql`SELECT wrr_number FROM wrr_documents WHERE id = ${A.wrrId}`)[0].wrr_number as string;
        const res = await confirm(B, "k-claimed");
        expectFail(res, "position_claimed");
        expect((res as { conflict?: { wrrNumber: string } }).conflict).toEqual({ wrrNumber: wrrA });
        expect(stockOnly(await snapshot(B))).toEqual(NO_STOCK);
        expect((await snapshot(B)).stagedScans).toBe(1);
      });

      it("a failure at the last write (pallet id already used by a committed pallet) rolls back lots, balances, ledger, cartons, discrepancy and the line claim", async () => {
        const L = await newLine({ cartons: 10 });
        const a = await countAndPlace(L, 4, S1, { lotNumber: "LOT-A" });
        await countAndPlace(L, 2, S2, { lotNumber: "LOT-B" });
        // Another committed pallet takes the id of a staged one after staging (admin bypass).
        const other = await newLine();
        const [lot] = await sql`INSERT INTO lots (lot_number, wrr_item_id, item_id, flow_type, spq_snapshot) VALUES ('LOT-O', ${other.lineId}, ${itemId}, 'vmi', 10) RETURNING id`;
        await sql`INSERT INTO pallets (pallet_id, item_id, lot_number, lot_id, wrr_item_id, carton_count, status, location_id)
                  VALUES (${a.palletId}, ${itemId}, 'LOT-O', ${lot.id as string}, ${other.lineId}, 1, 'active', ${S4})`;
        const res = await confirm(L, "k-rollback");
        expectFail(res, "duplicate_pallet");
        const snap = await snapshot(L);
        expect(stockOnly(snap)).toEqual(NO_STOCK);
        expect(snap.stagedScans).toBe(2);
        expect((await sql`SELECT scanned_qty, disposition FROM wrr_items WHERE id = ${L.lineId}`)[0].scanned_qty).not.toBe(6);
        expect((await sql`SELECT status FROM wrr_documents WHERE id = ${L.wrrId}`)[0].status).toBe("receiving_in_progress");
        expect(alerts.quarantine).not.toHaveBeenCalled();
      });

      it("a failed commit sends no success side effects (no low-stock or quarantine alert)", async () => {
        const L = await newLine({ cartons: 4 });
        await count(L, 4);
        alerts.lowStock.mockClear();
        expectFail(await confirm(L, "k-noalert"), "unplaced_pallets");
        expect(alerts.lowStock).not.toHaveBeenCalled();
        expect(alerts.quarantine).not.toHaveBeenCalled();
      });
    });

    describe("terminal committed line (R-RL-7)", () => {
      it("after commit, count/split/place/discard are all refused and the line is unchanged", async () => {
        const L = await newLine({ cartons: 6 });
        const p = await countAndPlace(L, 6, S1);
        mustOk(await confirm(L, "k-term"));
        const before = await snapshot(L);
        const scanRow = (await sql`SELECT id FROM receiving_pallet_scans WHERE pallet_id = ${p.palletId}`)[0].id as string;
        expectFail(await scan(L, { cartonCount: 1, lotNumber: "NEW" }), "line_committed");
        expectFail(await split(L, scanRow, [1], 5), "line_committed");
        expectFail(await place(L, p.palletId, { locationId: S2 }), "line_committed");
        expectFail(await mod.discardReceivingPalletScan(R.staff, { wrrId: L.wrrId, wrrItemId: L.lineId, scanId: scanRow }, await depsFor(R.staff)), "line_committed");
        expect(await snapshot(L)).toEqual(before);
      });
    });
  });

  // ======================================================================
  // Read access (a role that can write but cannot read what the loop needs)
  // ======================================================================
  describe("read_access_missing", () => {
    function expectMissing(res: { ok: boolean }, capability: string) {
      expectFail(res, "read_access_missing");
      expect((res as { missing?: string }).missing).toBe(capability);
      // the capability name is data for the UI; it must not appear in the copy
      for (const e of (res as unknown as { errors: string[] }).errors) expect(e).not.toMatch(/receiving\.view|items\.read|locations\.read/);
    }

    it("a scan holder without receiving.view gets read_access_missing naming receiving.view, not not_found", async () => {
      const L = await newLine();
      const before = await snapshot(L);
      expectMissing(await scan(L, {}, R.noView), "receiving.view");
      expectMissing(await state(L, R.noView), "receiving.view");
      expectMissing(await reconcile(L, R.noView), "receiving.view");
      expect(await snapshot(L)).toEqual(before);
    });

    it("a scan holder without items.read gets read_access_missing naming items.read, not spq_invalid", async () => {
      const L = await newLine();
      const before = await snapshot(L);
      expectMissing(await scan(L, {}, R.noItemsRead), "items.read");
      expectMissing(await state(L, R.noItemsRead), "items.read");
      expect(await snapshot(L)).toEqual(before);
    });

    it("a scan holder without locations.read can count but not resolve or place positions (read_access_missing naming locations.read)", async () => {
      const L = await newLine();
      const p = mustOk(await scan(L, { cartonCount: 3 }, R.noLocationsRead));
      expect(p.pallet.palletId).toMatch(PALLET_ID);
      expectMissing(await resolvePos(L, { locationId: S1 }, R.noLocationsRead), "locations.read");
      expectMissing(await place(L, p.pallet.palletId, { locationId: S1 }, R.noLocationsRead), "locations.read");
      expect((await sql`SELECT location_id FROM receiving_pallet_scans WHERE pallet_id = ${p.pallet.palletId}`)[0].location_id).toBeNull();
    });

    it("the permission check still comes first: a user with no receiving capability is forbidden, not read_access_missing", async () => {
      const L = await newLine();
      expectFail(await scan(L, {}, R.nobody), "forbidden");
    });

    it("a user holding the read capabilities is not affected", async () => {
      const L = await newLine();
      mustOk(await scan(L, {}, R.scanOnly));
      mustOk(await resolvePos(L, { locationId: S1 }, R.scanOnly));
    });
  });

  // ======================================================================
  // Commit failure classification (known rollback vs ambiguous outcome)
  // ======================================================================
  describe("commit failure classification", () => {
    /** Pool wrapper whose COMMIT really happens, then the client sees a dropped connection. */
    async function lostResponseDeps(r: RequestAuthorizationResolver, mode: "after_commit" | "before_commit"): Promise<RlsTransactionDeps> {
      const base = await depsFor(r);
      return {
        getAuthenticatedSession: base.getAuthenticatedSession,
        pool: {
          connect: async () => {
            const conn = await base.pool.connect();
            return {
              begin: () => conn.begin(),
              rollback: () => conn.rollback(),
              release: () => conn.release(),
              commit: async () => {
                if (mode === "before_commit") {
                  await conn.rollback();
                } else {
                  await conn.commit();
                }
                throw Object.assign(new Error("Connection terminated unexpectedly"), { code: "CONNECTION_CLOSED" });
              },
            };
          },
        },
      };
    }
    const confirmWith = (L: Line, key: string, deps: RlsTransactionDeps) =>
      mod.confirmReceivingLinePlacement(R.staff, { wrrId: L.wrrId, wrrItemId: L.lineId, idempotencyKey: key, presenceAttested: true }, deps);

    it("a connection lost when the commit is acknowledged is commit_outcome_unknown (not commit_failed); the copy says refresh and retry with the same key; retrying the same key replays the result", async () => {
      const L = await newLine({ cartons: 4 });
      await countAndPlace(L, 4, S1);
      const res = await confirmWith(L, "k-unknown", await lostResponseDeps(R.staff, "after_commit"));
      expectFail(res, "commit_outcome_unknown");
      const text = (res as { errors: string[] }).errors.join(" ");
      expect(text).toMatch(/refresh/i);
      expect(text).toMatch(/same request is safe to repeat|same key|again/i);
      expect(text).not.toMatch(/nothing was stored/i);
      // The commit really happened server-side: the retry with the same key must not create a second one.
      const snap = await snapshot(L);
      expect(snap).toMatchObject({ lots: 1, pallets: 1, commits: 1 });
      const retry = mustOk(await confirm(L, "k-unknown"));
      expect(retry.replayed).toBe(true);
      expect(await snapshot(L)).toEqual(snap);
    });

    it("a connection lost before the server committed is also commit_outcome_unknown, and the same key then commits exactly once", async () => {
      const L = await newLine({ cartons: 4 });
      await countAndPlace(L, 4, S1);
      expectFail(await confirmWith(L, "k-unknown-2", await lostResponseDeps(R.staff, "before_commit")), "commit_outcome_unknown");
      expect(stockOnly(await snapshot(L))).toEqual(NO_STOCK);
      const retry = mustOk(await confirm(L, "k-unknown-2"));
      expect(retry.replayed).toBe(false);
      expect((await snapshot(L)).pallets).toBe(1);
    });

    it("an unexpected database error that Postgres rolled back is commit_failed, says nothing was stored, leaks no detail, and writes nothing", async () => {
      const L = await newLine({ cartons: 4 });
      await countAndPlace(L, 4, S1);
      await sql.unsafe(`
        CREATE OR REPLACE FUNCTION public.test_boom() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'boom: secret internal detail'; END $$;
        CREATE TRIGGER test_boom BEFORE INSERT ON public.inventory_units FOR EACH ROW EXECUTE FUNCTION public.test_boom();`);
      try {
        const res = await confirm(L, "k-boom");
        expectFail(res, "commit_failed");
        expect((res as { errors: string[] }).errors.join(" ")).toMatch(/nothing was stored/i);
        expect((res as { errors: string[] }).errors.join(" ")).not.toMatch(/boom|secret/i);
      } finally {
        await sql.unsafe(`DROP TRIGGER IF EXISTS test_boom ON public.inventory_units; DROP FUNCTION IF EXISTS public.test_boom()`);
      }
      expect(stockOnly(await snapshot(L))).toEqual(NO_STOCK);
      expect((await snapshot(L)).stagedScans).toBe(1);
      // nothing consumed the key: once the fault is gone the same key commits
      mustOk(await confirm(L, "k-boom"));
    });

    it("a non-confirm action's unexpected failure is action_failed (the ambiguous-commit wording is only for the confirm)", async () => {
      const L = await newLine();
      await sql.unsafe(`
        CREATE OR REPLACE FUNCTION public.test_boom2() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'boom2'; END $$;
        CREATE TRIGGER test_boom2 BEFORE INSERT ON public.receiving_lot_groups FOR EACH ROW EXECUTE FUNCTION public.test_boom2();`);
      try {
        expectFail(await scan(L), "action_failed");
      } finally {
        await sql.unsafe(`DROP TRIGGER IF EXISTS test_boom2 ON public.receiving_lot_groups; DROP FUNCTION IF EXISTS public.test_boom2()`);
      }
      expect((await snapshot(L)).scans).toBe(0);
    });
  });

  // ======================================================================
  // Post-commit alerts are best effort
  // ======================================================================
  describe("post-commit alert failure", () => {
    it("a failing quarantine alert and a failing low-stock alert do not turn a committed line into an error", async () => {
      const L = await newLine({ cartons: 4 });
      await countAndPlace(L, 4, I1, { lotNumber: "LOT-I", destination: "inspection" });
      alerts.quarantine.mockRejectedValueOnce(new Error("notification provider down"));
      alerts.lowStock.mockRejectedValueOnce(new Error("notification provider down"));
      const res = await confirm(L, "k-alert-fail");
      const ok = mustOk(res);
      expect(ok.replayed).toBe(false);
      expect(ok.message).toMatch(/Line confirmed/);
      expect(alerts.quarantine).toHaveBeenCalledTimes(1);
      expect(alerts.lowStock).toHaveBeenCalledTimes(1);
      expect(await snapshot(L)).toMatchObject({ lots: 1, pallets: 1, commits: 1, cases: 1 });
      expect((await sql`SELECT status FROM wrr_documents WHERE id = ${L.wrrId}`)[0].status).toBe("confirmed");
      // and a retry replays the committed line instead of failing or committing again
      expect(mustOk(await confirm(L, "k-alert-fail")).replayed).toBe(true);
    });

    it("a failing low-stock alert alone is also swallowed", async () => {
      const L = await newLine({ cartons: 2 });
      await countAndPlace(L, 2, S1);
      alerts.lowStock.mockRejectedValueOnce(new Error("down"));
      mustOk(await confirm(L, "k-lowstock-fail"));
    });
  });

  // ======================================================================
  // Expiry policy at the commit (same rules as commitWrrLine)
  // ======================================================================
  describe("expiry policy at commit", () => {
    const PAST = "2020-01-01";
    const FUTURE = "2099-01-01";
    async function perishableItem(policy: "block_release" | "allow_with_acknowledgement") {
      const [i] = await sql`
        INSERT INTO items (code, name, barcode, volume_cbm, spq, is_perishable, expiry_policy)
        VALUES (${"ITEM-X-" + policy}, 'Perishable', ${"BC-X-" + policy}, 0.5, 10, true, ${policy}) RETURNING id`;
      return i.id as string;
    }
    async function ackFor(L: Line, item: string, locations: Array<[string, number]>, policy: "block_release" | "allow_with_acknowledgement", reason = "Reviewed and approved") {
      const { expiryReviewKey } = await import("@/lib/inventory/expiry-policy");
      const lines = locations.map(([locationId, cartons]) => ({ itemId: item, lotId: L.lineId, locationId, qty: cartons * 10, expiryDate: PAST, expiryPolicy: policy, expiryPolicyVersion: 1 }));
      return { acknowledged: true, reason, reviewKey: expiryReviewKey(lines) };
    }
    const confirmAck = async (L: Line, key: string, expiryAcknowledgement: unknown) =>
      mod.confirmReceivingLinePlacement(R.staff, { wrrId: L.wrrId, wrrItemId: L.lineId, idempotencyKey: key, presenceAttested: true, expiryAcknowledgement: expiryAcknowledgement as never }, await depsFor(R.staff));

    it("(expiry_blocks_storage) expired Block-release material cannot be confirmed into Storage: nothing is written and the line stays open", async () => {
      const item = await perishableItem("block_release");
      const L = await newLine({ cartons: 4, item, expiry: PAST });
      await countAndPlace(L, 4, S1);
      const res = await confirm(L, "k-exp-block");
      expectFail(res, "expiry_blocks_storage");
      const snap = await snapshot(L);
      expect(stockOnly(snap)).toEqual(NO_STOCK);
      expect(snap.stagedScans).toBe(1);
      expect((await sql`SELECT count(*)::int n FROM expiry_acknowledgements`)[0].n).toBe(0);
    });

    it("expired Block-release material can still go to Inspection as quarantined stock (no acknowledgement needed)", async () => {
      const item = await perishableItem("block_release");
      const L = await newLine({ cartons: 4, item, expiry: PAST });
      await countAndPlace(L, 4, I1, { lotNumber: "LOT-I", destination: "inspection" });
      const res = mustOk(await confirm(L, "k-exp-insp"));
      expect(res.summary.inspectionCaseCount).toBe(1);
      expect((await sql`SELECT status FROM lots WHERE wrr_item_id = ${L.lineId}`)[0].status).toBe("quarantined");
      expect((await sql`SELECT count(*)::int n FROM expiry_acknowledgements`)[0].n).toBe(0);
    });

    it("a mixed line: the Storage part of an expired Block-release line blocks the whole commit even if the Inspection part is fine", async () => {
      const item = await perishableItem("block_release");
      const L = await newLine({ cartons: 6, item, expiry: PAST });
      await countAndPlace(L, 3, S1);
      await countAndPlace(L, 3, I1, { lotNumber: "LOT-I", destination: "inspection" });
      expectFail(await confirm(L, "k-exp-mixed"), "expiry_blocks_storage");
      expect(stockOnly(await snapshot(L))).toEqual(NO_STOCK);
    });

    it("(expiry_acknowledgement_required) expired Allow-with-acknowledgement material needs an acknowledgement for Storage: none, wrong, stale or blank-reason are all refused with nothing written", async () => {
      const item = await perishableItem("allow_with_acknowledgement");
      const L = await newLine({ cartons: 4, item, expiry: PAST });
      await countAndPlace(L, 4, S1);
      expectFail(await confirm(L, "k-ack-none"), "expiry_acknowledgement_required");
      expectFail(await confirmAck(L, "k-ack-false", { acknowledged: false, reason: "ok", reviewKey: "x" }), "expiry_acknowledgement_required");
      expectFail(await confirmAck(L, "k-ack-stale", { acknowledged: true, reason: "ok", reviewKey: "stale" }), "expiry_acknowledgement_required");
      const good = await ackFor(L, item, [[S1, 4]], "allow_with_acknowledgement");
      expectFail(await confirmAck(L, "k-ack-blank", { ...good, reason: "   " }), "expiry_acknowledgement_required");
      expectFail(await confirmAck(L, "k-ack-long", { ...good, reason: "x".repeat(1001) }), "expiry_acknowledgement_required");
      expect(stockOnly(await snapshot(L))).toEqual(NO_STOCK);
      expect((await sql`SELECT count(*)::int n FROM expiry_acknowledgements`)[0].n).toBe(0);
    });

    it("an acknowledgement for a different quantity split (stale review key) is refused", async () => {
      const item = await perishableItem("allow_with_acknowledgement");
      const L = await newLine({ cartons: 4, item, expiry: PAST });
      await countAndPlace(L, 4, S1);
      const wrong = await ackFor(L, item, [[S1, 3]], "allow_with_acknowledgement");
      expectFail(await confirmAck(L, "k-ack-wrongqty", wrong), "expiry_acknowledgement_required");
      expect(stockOnly(await snapshot(L))).toEqual(NO_STOCK);
    });

    it("a valid acknowledgement commits the line and records the evidence (stage receiving, the reason, the actor)", async () => {
      const item = await perishableItem("allow_with_acknowledgement");
      const L = await newLine({ cartons: 4, item, expiry: PAST });
      await countAndPlace(L, 2, S1);
      await countAndPlace(L, 2, S2);
      const ack = await ackFor(L, item, [[S1, 2], [S2, 2]], "allow_with_acknowledgement", "Customer approved expired material");
      const res = mustOk(await confirmAck(L, "k-ack-ok", ack));
      expect(res.summary.cartonsReceived).toBe(4);
      const rows = await sql`SELECT stage, source_id, actor_user_id, reason FROM expiry_acknowledgements`;
      expect(rows).toEqual([{ stage: "receiving", source_id: L.lineId, actor_user_id: STAFF, reason: "Customer approved expired material" }]);
      expect((await snapshot(L))).toMatchObject({ lots: 1, pallets: 2, commits: 1 });
    });

    it("an unexpired perishable line needs no acknowledgement", async () => {
      const item = await perishableItem("block_release");
      const L = await newLine({ cartons: 2, item, expiry: FUTURE });
      await countAndPlace(L, 2, S1);
      mustOk(await confirm(L, "k-exp-future"));
      expect((await sql`SELECT count(*)::int n FROM expiry_acknowledgements`)[0].n).toBe(0);
    });

    it("(expiry_date_required) a perishable item with no expiry date on the line cannot be confirmed: nothing is written and the line stays open", async () => {
      const item = await perishableItem("block_release");
      const L = await newLine({ cartons: 4, item, expiry: null });
      await countAndPlace(L, 4, S1);
      const res = await confirm(L, "k-exp-missing");
      expectFail(res, "expiry_date_required");
      const snap = await snapshot(L);
      expect(stockOnly(snap)).toEqual(NO_STOCK);
      expect(snap.stagedScans).toBe(1);
    });

    it("(expiry_date_required) also applies when the perishable line goes to Inspection only", async () => {
      const item = await perishableItem("allow_with_acknowledgement");
      const L = await newLine({ cartons: 4, item, expiry: null });
      await countAndPlace(L, 4, I1, { lotNumber: "LOT-I", destination: "inspection" });
      expectFail(await confirm(L, "k-exp-missing-insp"), "expiry_date_required");
      expect(stockOnly(await snapshot(L))).toEqual(NO_STOCK);
    });

    it("a non-perishable item with no expiry date still confirms (expiry_date_required is perishable-only)", async () => {
      const L = await newLine({ cartons: 2, expiry: null });
      await countAndPlace(L, 2, S1);
      mustOk(await confirm(L, "k-nonperishable-nodate"));
    });

    it("(expiry_date_invalid) an unreadable expiry date on the line is refused with nothing written and is not reported as a policy problem", async () => {
      const item = await perishableItem("block_release");
      const L = await newLine({ cartons: 4, item, expiry: FUTURE });
      await countAndPlace(L, 4, S1);
      // A date column cannot hold free text, but Postgres allows the special value 'infinity',
      // which the application reads back as the non-calendar string "infinity".
      await sql`UPDATE wrr_items SET expiry_date = 'infinity' WHERE id = ${L.lineId}`;
      const res = await confirm(L, "k-exp-invalid");
      expectFail(res, "expiry_date_invalid");
      expect(stockOnly(await snapshot(L))).toEqual(NO_STOCK);
    });
  });
});

// Keep connectionString referenced so a missing env var is obvious in the skip reason.
void connectionString;

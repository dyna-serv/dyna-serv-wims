// RED-step contract for the approved pallet-based handling-unit relationship.
//
// Traceability:
//   specs/23-carton-level-traceability/amendment-pallet-based-end-to-end-workflow.md
//     §1.2-1.4: immutable original pallet provenance, separate current handling
//     unit, valid HU reference, and no second quantity ledger.
//   specs/00-steering/revision-log.md: pending schema migration
//     0120_pallet_current_handling_unit.sql and 0121_inventory_transaction_transfer_line.sql.
//
// Requires TEST_DATABASE_URL pointing to a disposable Postgres database. The
// shared harness resets public/auth/rbac_internal/offline_internal schemas.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { listPalletMonitoring } from "@/lib/db/queries/pallet-monitoring";
import {
  allMigrations,
  applyMigrations,
  connect,
  findMigration,
  resetDatabase,
  seedAuthUsers,
  seedCapabilityUser,
  seedPalletFixtures,
  asUser,
  NOBODY_ID,
  type PalletFixtures,
} from "./helpers/real-postgres";

const REAL_CONSTRAINT_FAILURE = /^(?!.*does not exist)/s;
const hasDisposablePostgres = Boolean(process.env.TEST_DATABASE_URL);

describe.skipIf(!hasDisposablePostgres)("inventory_units current handling unit (real Postgres)", () => {
  let sql: Sql;
  let fx: PalletFixtures;
  let receivingLocationId: string;
  let fixturePartyId: string;
  let unitIndex = 0;
  const transferExecutorId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa4";

  async function pallet(
    palletId: string,
    cartonCount = 1,
    handlingUnitType: "pallet" | "tote" = "pallet",
    locationId: string | null = receivingLocationId,
  ): Promise<string> {
    // The full migration chain requires active pallets to have a matching
    // pallet_contents row. This suite isolates the current-HU relation rather
    // than the receiving-commit workflow, so suppress user triggers only for
    // creating fixture pallet rows. The constraint is restored before all
    // inventory-unit behavior under test.
    return sql.begin(async (tx) => {
      await tx.unsafe("SET LOCAL session_replication_role = replica");
      const [row] = await tx`
        INSERT INTO pallets (
          pallet_id, handling_unit_type, item_id, lot_number, lot_id,
          wrr_item_id, carton_count, status, location_id
        ) VALUES (
          ${palletId}, ${handlingUnitType}, ${fx.itemId}, 'LOT-A', ${fx.lotA},
          ${fx.wrrItemMain}, ${cartonCount}, 'active', ${locationId}
        ) RETURNING id`;
      return row.id as string;
    });
  }

  async function inventoryUnit(originalPalletId: string) {
    unitIndex += 1;
    const [source] = await sql`
      SELECT p.pallet_id,
        (SELECT count(*)::int + 1 FROM inventory_units WHERE pallet_ref = p.id) AS next_position
      FROM pallets p WHERE p.id = ${originalPalletId}`;
    return sql`
      INSERT INTO inventory_units (
        unit_id, unit_index, wrr_item_id, lot_id, location_id,
        carton_id, pallet_ref, pallet_position
      ) VALUES (
        gen_random_uuid(), ${unitIndex}, ${fx.wrrItemMain}, ${fx.lotA}, ${receivingLocationId},
        ${`${source.pallet_id}-${String(source.next_position).padStart(3, "0")}`}, ${originalPalletId}, ${source.next_position}
      ) RETURNING id, carton_id, pallet_ref, current_handling_unit_ref, lot_id, location_id, status`;
  }

  beforeAll(async () => {
    // Resolve the target before resetDatabase: a missing RED migration must
    // never cause the disposable database to be reset before failing clearly.
    const target = findMigration(/0121_inventory_transaction_transfer_line\.sql$/, "pallet handling unit and transfer ledger relationships");
    sql = connect();
    await resetDatabase(sql);
    await applyMigrations(sql, allMigrations().filter((file) => file <= target));

    const [party] = await sql`INSERT INTO parties (code, name) VALUES ('HU-CI', 'HU CI Party') RETURNING id`;
    fixturePartyId = party.id as string;
    fx = await seedPalletFixtures(sql, fixturePartyId);
    await seedAuthUsers(sql, fixturePartyId);
    await seedCapabilityUser(sql, transferExecutorId, "hu_transfer_executor", [
      ["transfer", "view"], ["transfer", "execute"], ["inventory", "read"],
    ]);
    const [location] = await sql`INSERT INTO locations (zone, location_type, is_active) VALUES ('rcv', 'receiving_bay', true) RETURNING id`;
    receivingLocationId = location.id as string;
  }, 120_000);

  afterAll(async () => {
    await sql?.end({ timeout: 5 });
  });

  it("adds a nullable current_handling_unit_ref foreign key while preserving legacy units", async () => {
    const columns = await sql`
      SELECT data_type, is_nullable FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'inventory_units' AND column_name = 'current_handling_unit_ref'`;
    expect(columns).toHaveLength(1);
    expect(columns[0].data_type).toBe("uuid");
    expect(columns[0].is_nullable).toBe("YES");

    const [fk] = await sql`
      SELECT c.confrelid::regclass::text AS target, c.confdeltype AS on_delete
      FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
      WHERE c.conrelid = 'public.inventory_units'::regclass
        AND c.contype = 'f' AND a.attname = 'current_handling_unit_ref'`;
    expect(fk.target).toBe("pallets");
    expect(fk.on_delete).toBe("r"); // retain HU history while inventory units reference it

    const [legacy] = await sql`
      INSERT INTO inventory_units (unit_id, unit_index, wrr_item_id, lot_id, location_id, carton_id)
      SELECT gen_random_uuid(), 900001, ${fx.wrrItemMain}, ${fx.lotA},
             (SELECT id FROM locations ORDER BY created_at LIMIT 1), 'LEGACY-HU-CI-900001'
      RETURNING pallet_ref, current_handling_unit_ref`;
    expect(legacy.pallet_ref).toBeNull();
    expect(legacy.current_handling_unit_ref).toBeNull();
  });

  it("installs tote/event and transfer-line schema contracts", async () => {
    const columns = await sql`
      SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND (
        (table_name = 'pallets' AND column_name = 'handling_unit_type')
        OR (table_name = 'inventory_transactions' AND column_name = 'transfer_line_id')
      )`;
    expect(columns.map((row) => `${row.table_name}.${row.column_name}`)).toEqual(expect.arrayContaining([
      "pallets.handling_unit_type",
      "inventory_transactions.transfer_line_id",
    ]));

    const [eventCheck] = await sql`
      SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
      WHERE conrelid = 'public.pallet_events'::regclass AND conname = 'pallet_events_type_check'`;
    expect(eventCheck.definition).toContain("outbound_created");
    expect(eventCheck.definition).toContain("outbound_dispatched");

    const [transferPolicy] = await sql`
      SELECT with_check FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'inventory_transactions'
        AND policyname = 'inventory_transactions_transfer_insert'`;
    expect(transferPolicy.with_check).toContain("transfer");

    const [lineFk] = await sql`
      SELECT c.confrelid::regclass::text AS target FROM pg_constraint c
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
      WHERE conrelid = 'public.inventory_transactions'::regclass
        AND c.contype = 'f' AND a.attname = 'transfer_line_id'`;
    expect(lineFk.target).toBe("transfer_lines");
  });

  it("allows transfer.execute to move current handling-unit identity and denies an unprivileged user", async () => {
    const originalPallet = await pallet("HU-CI-RLS-SOURCE");
    const destinationHu = await pallet("HU-CI-RLS-DESTINATION");
    const [unit] = await inventoryUnit(originalPallet);

    const deniedRows = await asUser(sql, NOBODY_ID, async (tx) => tx`
      UPDATE inventory_units SET current_handling_unit_ref = ${destinationHu}
      WHERE id = ${unit.id} RETURNING id`);
    expect(deniedRows).toHaveLength(0);

    const allowedRows = await asUser(sql, transferExecutorId, async (tx) => tx`
      UPDATE inventory_units SET current_handling_unit_ref = ${destinationHu}
      WHERE id = ${unit.id} RETURNING id`);
    expect(allowedRows).toHaveLength(1);
    const [persisted] = await sql`SELECT pallet_ref, current_handling_unit_ref FROM inventory_units WHERE id = ${unit.id}`;
    expect(persisted.pallet_ref).toBe(originalPallet);
    expect(persisted.current_handling_unit_ref).toBe(originalPallet);
  });

  it("defaults current handling unit to the receiving pallet, then allows it to move without rewriting provenance or stock identity", async () => {
    const originalPallet = await pallet("HU-CI-ORIGINAL");
    const outboundHu = await pallet("HU-CI-OUTBOUND");

    const [unit] = await inventoryUnit(originalPallet);
    expect(unit.pallet_ref).toBe(originalPallet);
    expect(unit.current_handling_unit_ref).toBe(originalPallet);

    await expect(sql`UPDATE inventory_units SET pallet_ref = ${outboundHu} WHERE id = ${unit.id}`)
      .rejects.toThrow(REAL_CONSTRAINT_FAILURE);
    await sql`UPDATE inventory_units SET current_handling_unit_ref = ${outboundHu} WHERE id = ${unit.id}`;

    const [moved] = await sql`
      SELECT carton_id, pallet_ref, current_handling_unit_ref, lot_id, location_id, status
      FROM inventory_units WHERE id = ${unit.id}`;
    expect(moved.current_handling_unit_ref).toBe(outboundHu);
    expect(moved.pallet_ref).toBe(originalPallet);
    expect(moved.carton_id).toBe(unit.carton_id);
    expect(moved.lot_id).toBe(unit.lot_id);
    expect(moved.location_id).toBe(unit.location_id);
    expect(moved.status).toBe(unit.status);
  });

  it("clears only the physical-unit link on a storage split while preserving the original pallet QR reference", async () => {
    const originalPallet = await pallet("HU-CI-STORAGE-SPLIT");
    const [unit] = await inventoryUnit(originalPallet);
    const [destination] = await sql`
      INSERT INTO locations (zone, label, location_type, max_cbm_capacity, is_active)
      VALUES ('split', 'HU-CI-SPLIT-01', 'storage', 10, true)
      RETURNING id`;

    await sql`UPDATE inventory_units SET location_id = ${destination.id} WHERE id = ${unit.id}`;

    const [split] = await sql`
      SELECT pallet_ref, current_handling_unit_ref, location_id, carton_id
      FROM inventory_units WHERE id = ${unit.id}`;
    expect(split.pallet_ref).toBe(originalPallet);
    expect(split.current_handling_unit_ref).toBeNull();
    expect(split.location_id).toBe(destination.id);
    expect(split.carton_id).toBe(unit.carton_id);
  });

  it("shows the original pallet's remaining cartons distributed across their current locations", async () => {
    const originalPallet = await pallet("HU-CI-MONITOR-DISTRIBUTION", 2);
    const [first] = await inventoryUnit(originalPallet);
    const [second] = await inventoryUnit(originalPallet);
    const [destination] = await sql`
      INSERT INTO locations (zone, label, location_type, max_cbm_capacity, is_active)
      VALUES ('rack-test', 'HU-CI-MONITOR-01', 'storage', 10, true)
      RETURNING id`;
    await sql`UPDATE inventory_units SET location_id = ${destination.id} WHERE id = ${second.id}`;

    const monitor = await listPalletMonitoring(drizzle(sql), { search: "HU-CI-MONITOR-DISTRIBUTION" });
    expect(monitor.rows).toHaveLength(1);
    expect(monitor.rows[0]).toMatchObject({
      palletId: "HU-CI-MONITOR-DISTRIBUTION",
      originalCartons: 2,
      onHandCartons: 2,
      currentLocations: expect.arrayContaining([
        { id: receivingLocationId, label: null, cartons: 1 },
        { id: destination.id as string, label: "HU-CI-MONITOR-01", cartons: 1 },
      ]),
    });
    const [stored] = await sql`SELECT carton_id, pallet_ref, current_handling_unit_ref FROM inventory_units WHERE id = ${second.id}`;
    expect(stored.carton_id).toBe(second.carton_id);
    expect(stored.pallet_ref).toBe(originalPallet);
    expect(stored.current_handling_unit_ref).toBeNull();
    expect(first.pallet_ref).toBe(originalPallet);
  });

  it("shows dispatched cartons on an outbound tote without counting them as on hand", async () => {
    const originalPallet = await pallet("HU-CI-TOTE-ORIGINAL");
    const outboundTote = await pallet("DSGC-HU-CI-TOTE", 1, "tote", null);
    const [unit] = await inventoryUnit(originalPallet);
    const [pickList] = await sql`
      INSERT INTO pick_lists (pick_list_number, customer_party_id, end_customer_party_id, flow_type, status)
      VALUES ('HU-CI-TOTE-PL', ${fixturePartyId}, ${fixturePartyId}, 'vmi', 'dispatched') RETURNING id`;
    const [pickLine] = await sql`
      INSERT INTO pick_list_items (
        pick_list_id, item_id, item_code, lot_id, lot_number, location_id,
        location_label, qty, spq, number_of_boxes
      ) VALUES (
        ${pickList.id}, ${fx.itemId}, 'ITEM-PF1', ${fx.lotA}, 'LOT-A', ${receivingLocationId},
        'Receiving', 10, 10, 1
      ) RETURNING id`;
    await sql.begin(async (tx) => {
      await tx.unsafe("SET LOCAL session_replication_role = replica");
      await tx`UPDATE inventory_units
        SET status = 'dispatched', pick_list_item_id = ${pickLine.id}, current_handling_unit_ref = ${outboundTote}
        WHERE id = ${unit.id}`;
    });
    await sql`UPDATE pallets SET status = 'consumed' WHERE id = ${outboundTote}`;

    const toteMonitor = await listPalletMonitoring(drizzle(sql), { search: "DSGC-HU-CI-TOTE" });
    expect(toteMonitor.rows).toHaveLength(1);
    expect(toteMonitor.rows[0]).toMatchObject({
      palletId: "DSGC-HU-CI-TOTE",
      handlingUnitType: "tote",
      status: "consumed",
      onHandCartons: 0,
      contents: [{ itemCode: "ITEM-PF1", lotNumber: "LOT-A", cartons: 1 }],
    });

    const originalMonitor = await listPalletMonitoring(drizzle(sql), { search: "HU-CI-TOTE-ORIGINAL" });
    expect(originalMonitor.rows.find((row) => row.palletId === "HU-CI-TOTE-ORIGINAL"))
      .toMatchObject({ palletId: "HU-CI-TOTE-ORIGINAL", onHandCartons: 0 });
    const [stored] = await sql`SELECT pallet_ref, current_handling_unit_ref, carton_id FROM inventory_units WHERE id = ${unit.id}`;
    expect(stored.pallet_ref).toBe(originalPallet);
    expect(stored.current_handling_unit_ref).toBe(outboundTote);
    expect(stored.carton_id).toBe(unit.carton_id);
  });

  it("rejects a nonexistent current handling unit and deletion of a referenced HU", async () => {
    const originalPallet = await pallet("HU-CI-FK-SOURCE");
    const outboundHu = await pallet("HU-CI-FK-OUTBOUND");
    const [unit] = await inventoryUnit(originalPallet);

    await expect(sql`
      UPDATE inventory_units SET current_handling_unit_ref = '00000000-0000-0000-0000-00000000f00d'
      WHERE id = ${unit.id}`,
    ).rejects.toThrow(REAL_CONSTRAINT_FAILURE);

    await sql`UPDATE inventory_units SET current_handling_unit_ref = ${outboundHu} WHERE id = ${unit.id}`;
    await expect(sql`DELETE FROM pallets WHERE id = ${outboundHu}`).rejects.toThrow(REAL_CONSTRAINT_FAILURE);
    const [stillThere] = await sql`SELECT id FROM pallets WHERE id = ${outboundHu}`;
    expect(stillThere.id).toBe(outboundHu);
  });
});

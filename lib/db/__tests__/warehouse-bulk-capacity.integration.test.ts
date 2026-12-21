import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "postgres";
import { applyMigrations, connect, findMigration, hasLiveDb, migrationsBefore, resetDatabase, seedCapabilityUser } from "./helpers/real-postgres";

const MANAGER = "dddddddd-dddd-dddd-dddd-000000000001";

describe.skipIf(!hasLiveDb)("warehouse bulk capacity updates (real Postgres)", () => {
  let sql: Sql;
  let rackId: string;
  let locationId: string;
  let layoutVersion: number;

  async function asManager<T>(run: (tx: Sql) => Promise<T>): Promise<T> {
    return sql.begin(async (tx) => {
      await tx.unsafe("SET LOCAL ROLE authenticated");
      await tx.unsafe(`SELECT set_config('request.jwt.claims', '${JSON.stringify({ sub: MANAGER })}', true)`);
      return run(tx as unknown as Sql);
    }) as Promise<T>;
  }

  beforeAll(async () => {
    sql = connect();
    await resetDatabase(sql);
    const bulkMigration = findMigration(/^20261220101546_bulk_storage_position_capacity\.sql$/, "bulk Storage position capacity");
    const limitMigration = findMigration(/^20261220101552_version_storage_position_limits\.sql$/, "versioned Storage physical limits");
    await applyMigrations(sql, migrationsBefore(bulkMigration));
    await applyMigrations(sql, [bulkMigration, limitMigration]);
    await seedCapabilityUser(sql, MANAGER, "bulk_capacity_manager", [["locations", "manage"]]);

    const [rack] = await sql`INSERT INTO warehouse_racks
      (code,name,level_count,position_count,map_x,map_y,map_width,map_height)
      VALUES ('BULKTEST','Bulk capacity test',1,1,5000,5000,100,100) RETURNING id`;
    rackId = rack.id as string;
    const [cell] = await sql`INSERT INTO warehouse_map_cells(rack_id,level_number,position_number)
      VALUES (${rackId},1,1) RETURNING id`;
    const [location] = await sql`INSERT INTO locations
      (zone,rack,level,position,label,location_type,max_cbm_capacity,length_cm,width_cm,height_cm,max_weight_kg,is_active)
      VALUES ('BULKTEST','BULKTEST','1','01','BULKTEST-1-01','storage',12,100,100,100,500,true) RETURNING id`;
    locationId = location.id as string;
    await sql`UPDATE warehouse_map_cells SET location_id=${locationId} WHERE id=${cell.id as string}`;
    layoutVersion = Number((await sql`SELECT version FROM warehouse_layout WHERE singleton=true`)[0]?.version);
  }, 120_000);

  afterAll(async () => { await sql?.end({ timeout: 5 }); });

  it("preserves effective CBM on a height-only edit, recalculates only when requested, and protects overrides", async () => {
    const heightEdit = await asManager(async (tx) => {
      const [heightEdit] = await tx`SELECT public.bulk_configure_warehouse_storage_positions(
        ${layoutVersion}, ARRAY[${rackId}]::uuid[], '[]'::jsonb, false,
        '{"heightCm":150}'::jsonb, false, false) AS result`;
      expect(heightEdit.result.updatedCount).toBe(1);
      return heightEdit.result.updatedCount;
    });
    expect(heightEdit).toBe(1);
    const [heightState] = await sql`SELECT max_cbm_capacity,height_cm FROM locations WHERE id=${locationId}`;
    expect(Number(heightState.max_cbm_capacity)).toBe(12);
    expect(Number(heightState.height_cm)).toBe(150);
    layoutVersion += 1;

    await asManager(async (tx) => {
      const [recalculation] = await tx`SELECT public.bulk_configure_warehouse_storage_positions(
        ${layoutVersion}, ARRAY[${rackId}]::uuid[], '[]'::jsonb, false,
        '{"lengthCm":200,"widthCm":100,"heightCm":100}'::jsonb, true, true) AS result`;
      expect(recalculation.result.updatedCount).toBe(1);
    });
    layoutVersion += 1;
    const [recalculatedState] = await sql`SELECT max_cbm_capacity FROM locations WHERE id=${locationId}`;
    expect(Number(recalculatedState.max_cbm_capacity)).toBe(2);

    await asManager(async (tx) => {
      const [weightEdit] = await tx`SELECT public.bulk_configure_warehouse_storage_positions(
        ${layoutVersion}, ARRAY[${rackId}]::uuid[], '[]'::jsonb, false,
        '{"maxWeightKg":700}'::jsonb, false, false) AS result`;
      expect(weightEdit.result.updatedCount).toBe(1);
      expect(weightEdit.result.skippedOverrides).toBe(0);
    });
    layoutVersion += 1;
    const [weightState] = await sql`SELECT max_cbm_capacity,length_cm,width_cm,height_cm,max_weight_kg
      FROM locations WHERE id=${locationId}`;
    expect(Number(weightState.max_cbm_capacity)).toBe(2);
    expect(Number(weightState.length_cm)).toBe(200);
    expect(Number(weightState.width_cm)).toBe(100);
    expect(Number(weightState.height_cm)).toBe(100);
    expect(Number(weightState.max_weight_kg)).toBe(700);

    await expect(asManager(async (tx) => {
      await tx`SELECT public.bulk_configure_warehouse_storage_positions(
          ${layoutVersion}, ARRAY[${rackId}]::uuid[], '[]'::jsonb, false,
          '{"heightCm":120}'::jsonb, false, false)`;
    })).rejects.toMatchObject({ code: "22023" });

    await asManager(async (tx) => {
      const [replacement] = await tx`SELECT public.bulk_configure_warehouse_storage_positions(
        ${layoutVersion}, ARRAY[${rackId}]::uuid[], '[]'::jsonb, false,
        '{"heightCm":120}'::jsonb, true, false) AS result`;
      expect(replacement.result.updatedCount).toBe(1);
    });
    layoutVersion += 1;

    const [replacementState] = await sql`SELECT max_cbm_capacity, height_cm FROM locations WHERE id=${locationId}`;
    expect(Number(replacementState.max_cbm_capacity)).toBe(2);
    expect(Number(replacementState.height_cm)).toBe(120);
  });

  it("rejects stale layout versions and audits each changed location", async () => {
    await expect(asManager(async (tx) => {
      await tx`SELECT public.bulk_configure_warehouse_storage_positions(
          ${layoutVersion - 1}, ARRAY[${rackId}]::uuid[], '[]'::jsonb, false,
          '{"maxWeightKg":400}'::jsonb, true, false)`;
    })).rejects.toMatchObject({ code: "40001" });

    await asManager(async (tx) => {
      const [limits] = await tx`SELECT public.configure_warehouse_storage_position_limits(
        ${layoutVersion},${locationId},600,1,NULL) AS result`;
      expect(limits.result.version).toBe(layoutVersion + 1);
      layoutVersion += 1;

    });
    const [audit] = await sql`SELECT count(*)::int AS count FROM audit_log
      WHERE entity_id=${locationId} AND action='warehouse_storage_capacity_bulk_configured'`;
    expect(audit.count).toBeGreaterThanOrEqual(3);
    const [stock] = await sql`SELECT count(*)::int AS count FROM pallets WHERE location_id=${locationId}`;
    expect(stock.count).toBe(0);
    const [savedLocation] = await sql`SELECT max_weight_kg,max_pallet_count,stacking_allowed FROM locations WHERE id=${locationId}`;
    expect(Number(savedLocation.max_weight_kg)).toBe(600);
    expect(savedLocation.max_pallet_count).toBe(1);
    expect(savedLocation.stacking_allowed).toBe(false);
  });
});

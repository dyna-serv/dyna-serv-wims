// Shared setup for the Phase 1 follow-up migration checks (0087 onward).
// Applies every migration before the target, lets the caller seed rows that
// must exist before the target, then applies the target. Collects NOTICEs.

import postgres, { type Sql } from "postgres";
import { applyMigrations, connectionString, findMigration, migrationsBefore, resetDatabase } from "./real-postgres";

export type Chain = { sql: Sql; notices: string[]; target: string };

export async function openChain(pattern: RegExp, description: string): Promise<Chain> {
  const notices: string[] = [];
  const sql = postgres(connectionString, {
    prepare: false,
    max: 1,
    onnotice: (n) => notices.push(String((n as { message?: string }).message ?? "")),
  });
  const target = findMigration(pattern, description);
  await resetDatabase(sql);
  await applyMigrations(sql, migrationsBefore(target));
  return { sql, notices, target };
}

export async function applyTarget(chain: Chain) {
  chain.notices.length = 0;
  await applyMigrations(chain.sql, [chain.target]);
}

let locSeq = 0;
/** Active storage location with a unique label. */
export async function newStorageLocation(sql: Sql, prefix = "FU-LOC"): Promise<string> {
  locSeq += 1;
  const [r] = await sql`INSERT INTO locations (zone, label, max_cbm_capacity, is_active)
    VALUES ('storage', ${`${prefix}-${locSeq}`}, 2, true) RETURNING id`;
  return r.id as string;
}

let unitSeq = 0;
/** Legacy (unlinked) available carton unit on a WRR line, inserted by the admin connection. */
export async function newUnit(
  sql: Sql,
  args: { wrrItemId: string; lotId: string; locationId: string; cartonId?: string },
): Promise<{ id: string; carton_id: string; location_id: string }> {
  unitSeq += 1;
  const cartonId = args.cartonId ?? `DSGC-CTN-FU-${unitSeq}`;
  const [u] = await sql`INSERT INTO inventory_units (unit_id, unit_index, wrr_item_id, lot_id, location_id, carton_id, status)
    VALUES (gen_random_uuid(), ${unitSeq}, ${args.wrrItemId}, ${args.lotId}, ${args.locationId}, ${cartonId}, 'available')
    RETURNING id, carton_id, location_id`;
  return u as unknown as { id: string; carton_id: string; location_id: string };
}

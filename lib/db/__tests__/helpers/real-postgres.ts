// Shared harness for real-Postgres migration integration tests
// (specs/00-steering/testing.md, "Before tasks.md sign-off" stage).
//
// Requires TEST_DATABASE_URL / DATABASE_URL pointing at a DISPOSABLE Postgres:
// resetDatabase() drops the public/auth/rbac_internal/offline_internal schemas.
//
// Migrations are located by NAME (regex), not by number, so the Phase 1 tests
// do not depend on whether pallets is 0079 or 0080.

import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import postgres, { type Sql } from "postgres";

export const connectionString = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? "";
export const hasLiveDb = connectionString.length > 0;

export const MIGRATIONS_DIR =
  process.env.WIMS_MIGRATIONS_DIR ?? path.resolve(__dirname, "../../../../supabase/migrations");

// A few local files retain a four-digit historical label even though the
// production ledger recorded them under a timestamp. Keep replay order tied
// to the reconciled production ledger instead of raw filename order.
const MIGRATION_VERSION_OVERRIDES: Record<string, string> = {
  "0126_dashboard_workspace.sql": "0126",
  "0127_repair_rbac_identity_helpers.sql": "0127",
  "20261216115135_policy_documents_and_acceptances.sql": "0141",
};

/**
 * Scoped integration-test fixture selection only. This is not a canonical
 * production-ledger replay: the archive baseline is incomplete, one exact
 * offline-scan source is outside this directory, and two timestamped
 * health/AI migrations have distinct SQL from similarly named numbered files.
 * Keep them out of these fixtures until their effects are reconciled; do not
 * interpret exclusions as proof that the production changes were duplicates.
 */
const MIGRATION_REPLAY_EXCLUSIONS = new Set([
  // Identical to archived 0072, which is outside this active-only scan. A
  // canonical replay must include that source in its selected baseline.
  "20261220100821_offline_scan_replay_receipts_baseline.sql",
  // Exact normalized-source duplicate of 0130_personal_reminders.sql.
  "20261216133941_0130_personal_reminders.sql",
  // Distinct SQL from numbered 0142/0143; effect-level replay is unresolved.
  "20261218092603_0133_sanitized_system_health_snapshots.sql",
  "20261218092732_0134_assistant_knowledge_vectors.sql",
  "20261218092946_0135_harden_assistant_vector_rpc_acl.sql",
  "20261218093047_0136_harden_internal_rpc_acls.sql",
  // Exact normalized-source duplicate of 0150_warehouse_layout_identity_helper.sql.
  "20261220102009_warehouse_layout_capacity_identity_fix.sql",
]);

export function migrationOrderKey(file: string): string {
  const override = MIGRATION_VERSION_OVERRIDES[file];
  if (override) return `N${String(Number(override) * 1000).padStart(14, "0")}`;
  const timestamp = file.match(/^(\d{14})_/);
  if (timestamp) {
    // Early timestamped sources carry their original four-digit migration
    // number after the timestamp. Replay those in that schema sequence so
    // 0120–0127 don't run before foundational migrations such as user_profiles.
    const embeddedVersion = file.match(/^\d{14}_(\d{4})_/);
    if (embeddedVersion && Number(timestamp[1]) < 20261218000000) {
      return `N${String(Number(embeddedVersion[1]) * 1000).padStart(14, "0")}`;
    }
    // Later production migrations were applied after the numbered migration
    // family and have no safe numeric alias in the local source history.
    return `Z${timestamp[1]}`;
  }

  const minorMigration = file.match(/^(\d{4})01_/);
  if (minorMigration) {
    return `N${String(Number(minorMigration[1]) * 1000 + 1).padStart(14, "0")}`;
  }
  const numbered = file.match(/^(\d{4})_/);
  if (numbered) {
    return `N${String(Number(numbered[1]) * 1000).padStart(14, "0")}`;
  }
  return `Z${file}`;
}

export const STAFF_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1";
export const NOBODY_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2";
export const PARTY_USER_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3";

export function connect(): Sql {
  return postgres(connectionString, { prepare: false, max: 1 });
}

export function allMigrations(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort((a, b) => migrationOrderKey(a).localeCompare(migrationOrderKey(b)) || a.localeCompare(b));
}

export function replayMigrations(): string[] {
  return allMigrations().filter((file) => !MIGRATION_REPLAY_EXCLUSIONS.has(file));
}

export function migrationsBefore(target: string): string[] {
  const targetKey = migrationOrderKey(target);
  return replayMigrations().filter((file) => migrationOrderKey(file) < targetKey);
}

export function migrationsThrough(target: string): string[] {
  const targetKey = migrationOrderKey(target);
  return replayMigrations().filter((file) => migrationOrderKey(file) <= targetKey);
}

/** Find exactly one migration file whose name matches; throws a clear RED message if absent. */
export function findMigration(pattern: RegExp, description: string): string {
  const hits = allMigrations().filter((f) => pattern.test(f));
  if (hits.length !== 1) {
    throw new Error(
      `MIGRATION FILE MISSING: expected exactly one migration for ${description} matching ${pattern}, found ${hits.length}.`,
    );
  }
  return hits[0];
}

export async function applyMigrations(sql: Sql, files: string[]) {
  for (const file of files) {
    const contents = readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
    try {
      await sql.unsafe(contents);
    } catch (err) {
      throw new Error(`Migration ${file} failed to apply: ${(err as Error).message}`);
    }
  }
}

/** Drop and recreate the Supabase-like stub schemas the migrations expect. */
export async function resetDatabase(sql: Sql) {
  await sql.unsafe(`DROP SCHEMA IF EXISTS public CASCADE`);
  await sql.unsafe(`DROP SCHEMA IF EXISTS auth CASCADE`);
  await sql.unsafe(`DROP SCHEMA IF EXISTS rbac_internal CASCADE`);
  await sql.unsafe(`DROP SCHEMA IF EXISTS offline_internal CASCADE`);
  await sql.unsafe(`DROP SCHEMA IF EXISTS wims_security CASCADE`);
  await sql.unsafe(`DROP SCHEMA IF EXISTS storage CASCADE`);
  await sql.unsafe(`CREATE SCHEMA public`);
  await sql.unsafe(`CREATE SCHEMA IF NOT EXISTS auth`);
  // The application migration chain installs the protected password policy
  // helper, so the disposable database only needs to pre-create its schema.
  // Defining the helper here would make the real migration fail with a duplicate.
  await sql.unsafe(`CREATE SCHEMA IF NOT EXISTS wims_security`);
  await sql.unsafe(`GRANT USAGE ON SCHEMA wims_security TO PUBLIC`);
  await sql.unsafe(`
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
    $$`);
  await sql.unsafe(
    `CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$`,
  );
  // Keep the vanilla-Postgres Auth stand-in aligned with the Supabase Auth
  // columns referenced by the migration chain. Password lifecycle migrations
  // install a trigger on encrypted_password; an id-only stub masks whether
  // that migration actually replays on PostgreSQL.
  await sql.unsafe(`CREATE TABLE IF NOT EXISTS auth.users (
    id uuid PRIMARY KEY,
    encrypted_password text
  )`);
  await sql.unsafe(`CREATE SCHEMA IF NOT EXISTS storage`);
  await sql.unsafe(`CREATE OR REPLACE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT string_to_array(trim(both '/' from name), '/') $$`);
  await sql.unsafe(`CREATE TABLE IF NOT EXISTS storage.buckets (
    id text PRIMARY KEY, name text NOT NULL, public boolean NOT NULL DEFAULT false,
    file_size_limit bigint, allowed_mime_types text[])`);
  await sql.unsafe(
    `CREATE TABLE IF NOT EXISTS storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text NOT NULL, name text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now())`,
  );
  await sql.unsafe(`DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role; END IF;
  END $$;`);
  // Mirror Supabase's default ability for authenticated callers to evaluate
  // auth.uid()/auth.jwt() from RLS policies and security-invoker guards.
  await sql.unsafe(`GRANT USAGE ON SCHEMA auth TO authenticated`);
  await sql.unsafe(`GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated`);
  await sql.unsafe(`GRANT EXECUTE ON FUNCTION auth.jwt() TO authenticated`);
}

/**
 * Test-only cleanup: TRUNCATE the listed tables (plus pallets, which is reached by
 * CASCADE and is protected by a BEFORE TRUNCATE trigger) with origin triggers
 * disabled for this one transaction (session_replication_role = replica, needs the
 * superuser test connection). SET LOCAL so the setting cannot leak past the tx.
 */
export async function truncateForTests(sql: Sql, tables: string, options = "RESTART IDENTITY CASCADE") {
  await sql.begin(async (tx) => {
    await tx.unsafe(`SET LOCAL session_replication_role = replica`);
    await tx.unsafe(`TRUNCATE TABLE ${tables}, pallets ${options}`);
  });
}

/** Seed one staff user (warehouse_staff), one user with no role, one party-scoped user. */
export async function seedAuthUsers(sql: Sql, otherPartyId: string) {
  for (const id of [STAFF_ID, NOBODY_ID, PARTY_USER_ID]) {
    await sql`INSERT INTO auth.users (id) VALUES (${id})`;
    await sql`INSERT INTO user_profiles (id, display_name, status) VALUES (${id}, ${"U-" + id.slice(-1)}, 'active')`;
  }
  await sql`INSERT INTO user_roles (user_id, role_id) SELECT ${STAFF_ID}, id FROM roles WHERE key = 'warehouse_staff'`;
  await sql`INSERT INTO user_roles (user_id, role_id) SELECT ${PARTY_USER_ID}, id FROM roles WHERE key = 'party_user'`;
  await sql`INSERT INTO user_party_scopes (user_id, party_id) VALUES (${PARTY_USER_ID}, ${otherPartyId})`;
}

/** Run fn as an authenticated user inside a transaction that is always rolled back. */
export async function asUser<T>(sql: Sql, userId: string, fn: (tx: Sql) => Promise<T>): Promise<T> {
  let result!: T;
  await sql
    .begin(async (tx) => {
      await tx.unsafe(`SET LOCAL ROLE authenticated`);
      await tx.unsafe(
        `SELECT set_config('request.jwt.claims', '${JSON.stringify({ sub: userId })}', true)`,
      );
      result = await fn(tx as unknown as Sql);
      throw new Error("__rollback__");
    })
    .catch((e: Error) => {
      if (e.message !== "__rollback__") throw e;
    });
  return result;
}

/** Run fn as the anon role (no JWT) in a transaction that is always rolled back. */
export async function asAnon<T>(sql: Sql, fn: (tx: Sql) => Promise<T>): Promise<T> {
  let result!: T;
  await sql
    .begin(async (tx) => {
      await tx.unsafe(`SET LOCAL ROLE anon`);
      result = await fn(tx as unknown as Sql);
      throw new Error("__rollback__");
    })
    .catch((e: Error) => {
      if (e.message !== "__rollback__") throw e;
    });
  return result;
}

/**
 * Create an active user whose ONLY capabilities are the listed (resource, action)
 * pairs at global scope, via a dedicated non-system role. Capability keys must
 * exist in the seeded catalog (0005_rbac_constraints_and_seed.sql); throws otherwise.
 */
export async function seedCapabilityUser(sql: Sql, userId: string, roleKey: string, caps: Array<[string, string]>) {
  await sql`INSERT INTO auth.users (id) VALUES (${userId}) ON CONFLICT DO NOTHING`;
  await sql`INSERT INTO user_profiles (id, display_name, status) VALUES (${userId}, ${roleKey}, 'active') ON CONFLICT DO NOTHING`;
  const [role] = await sql`
    INSERT INTO roles (key, name, description, is_system, is_active)
    VALUES (${roleKey}, ${roleKey}, 'test role', false, true) RETURNING id`;
  for (const [resource, action] of caps) {
    const rows = await sql`
      INSERT INTO role_permissions (role_id, permission_id, scope_kind)
      SELECT ${role.id as string}, id, 'global' FROM permissions WHERE resource = ${resource} AND action = ${action}
      RETURNING permission_id`;
    if (rows.length !== 1) throw new Error(`capability ${resource}.${action} is not in the seeded catalog`);
  }
  await sql`INSERT INTO user_roles (user_id, role_id) VALUES (${userId}, ${role.id as string})`;
}

export type PalletFixtures = {
  itemId: string;
  item2Id: string;
  lotA: string; // item1, LOT-A, main WRR line
  lotA2: string; // item1, LOT-A again (same number, different lot_id)
  lotB: string; // item1, LOT-B
  lotItem2: string; // item2, LOT-A
  wrrItemMain: string;
  wrrItemOther: string; // belongs to a WRR whose vendor is the party the party-user is scoped to
};

/** Seed parties, items, two WRR lines and four lots. Requires users already seeded (staff id used as stager). */
export async function seedPalletFixtures(sql: Sql, otherPartyId: string): Promise<PalletFixtures> {
  const [vend] = await sql`INSERT INTO parties (code, name) VALUES ('VEND-PF', 'Pallet Vendor') RETURNING id`;
  const [i1] = await sql`
    INSERT INTO items (code, name, barcode, volume_cbm, spq, default_supplier_party_id)
    VALUES ('ITEM-PF1', 'Pallet Item 1', 'BC-PF1', 0.5, 10, ${vend.id as string}) RETURNING id`;
  const [i2] = await sql`
    INSERT INTO items (code, name, barcode, volume_cbm, spq, default_supplier_party_id)
    VALUES ('ITEM-PF2', 'Pallet Item 2', 'BC-PF2', 0.5, 10, ${vend.id as string}) RETURNING id`;
  const mkWrr = async (num: string, party: string, item: string) => {
    const [w] = await sql`
      INSERT INTO wrr_documents (wrr_number, vendor_party_id, flow_type, status, staged_by_user_id)
      VALUES (${num}, ${party}, 'vmi', 'receiving_in_progress', ${STAFF_ID}) RETURNING id`;
    const [l] = await sql`
      INSERT INTO wrr_items (wrr_id, item_id, lot_number, expected_qty, unit_cbm, uom)
      VALUES (${w.id as string}, ${item}, NULL, 100, 0.5, 'CTN') RETURNING id`;
    return l.id as string;
  };
  const wrrItemMain = await mkWrr("WRR-PF-1", vend.id as string, i1.id as string);
  const wrrItemOther = await mkWrr("WRR-PF-2", otherPartyId, i1.id as string);
  const mkLot = async (num: string, wrrItem: string, item: string) => {
    const [l] = await sql`
      INSERT INTO lots (lot_number, wrr_item_id, item_id, flow_type, spq_snapshot)
      VALUES (${num}, ${wrrItem}, ${item}, 'vmi', 10) RETURNING id`;
    return l.id as string;
  };
  return {
    itemId: i1.id as string,
    item2Id: i2.id as string,
    lotA: await mkLot("LOT-A", wrrItemMain, i1.id as string),
    lotA2: await mkLot("LOT-A", wrrItemOther, i1.id as string),
    lotB: await mkLot("LOT-B", wrrItemMain, i1.id as string),
    lotItem2: await mkLot("LOT-A", wrrItemMain, i2.id as string),
    wrrItemMain,
    wrrItemOther,
  };
}

let palletSeq = 0;
export const nextPalletId = () => `DSGC-PLT-20261210-${String(++palletSeq).padStart(6, "0")}`;

/**
 * Insert a pallet. Terminal statuses are reached the legitimate way (insert
 * active, then transition with the admin connection) because inserting a
 * non-active pallet is itself rejected (B3).
 */
export async function insertPallet(
  fx: PalletFixtures,
  over: Partial<{
    pallet_id: string;
    lot_number: string | null;
    carton_count: number | null;
    status: string;
    parent_pallet_id: string | null;
    external_reference: string | null;
    item_id: string | null;
    lot_id: string | null;
    wrr_item_id: string | null;
    location_id: string | null;
  }> = {},
  db: Sql,
  admin: Sql = db,
) {
  const row = {
    pallet_id: nextPalletId(),
    lot_number: "LOT-A",
    carton_count: 10,
    status: "active",
    parent_pallet_id: null,
    external_reference: null,
    item_id: fx.itemId,
    lot_id: fx.lotA,
    wrr_item_id: null,
    location_id: null,
    ...over,
  };
  // lot_id / wrr_item_id are mandatory/available only once the S5 columns exist.
  // Detecting them keeps the pre-S5 baseline tests meaningful instead of failing
  // for an unrelated reason; the S5 tests assert the columns directly.
  // (use `db`, not `admin`: the harness pool has one connection, which an open tx holds)
  const colRows = await db`
    SELECT attname FROM pg_attribute
    WHERE attrelid = 'public.pallets'::regclass AND attname IN ('lot_id', 'wrr_item_id') AND NOT attisdropped`;
  const has = new Set(colRows.map((r) => r.attname as string));
  const res = has.has("lot_id") && has.has("wrr_item_id")
    ? await db`
        INSERT INTO pallets (pallet_id, item_id, lot_number, lot_id, wrr_item_id, carton_count, status, parent_pallet_id, external_reference, location_id)
        VALUES (${row.pallet_id}, ${row.item_id}, ${row.lot_number}, ${row.lot_id}, ${row.wrr_item_id}, ${row.carton_count},
                'active', ${row.parent_pallet_id}, ${row.external_reference}, ${row.location_id})
        RETURNING id, pallet_id`
    : await db`
        INSERT INTO pallets (pallet_id, item_id, lot_number, carton_count, status, parent_pallet_id, external_reference, location_id)
        VALUES (${row.pallet_id}, ${row.item_id}, ${row.lot_number}, ${row.carton_count},
                'active', ${row.parent_pallet_id}, ${row.external_reference}, ${row.location_id})
        RETURNING id, pallet_id`;
  if (row.status !== "active") {
    await admin`UPDATE pallets SET status = ${row.status} WHERE id = ${res[0].id as string}`;
  }
  return res;
}

/** True only when the statement changed at least one row without error. */
export async function updateSucceeds(db: Sql, setClause: string, id: string, params: unknown[] = []): Promise<boolean> {
  try {
    const rows = await db.unsafe(`UPDATE pallets SET ${setClause} WHERE id = '${id}' RETURNING id`, params as never[]);
    return rows.length > 0;
  } catch {
    return false;
  }
}

/** updateSucceeds, executed as an authenticated user in its own rolled-back transaction. */
export function userUpdateSucceeds(sql: Sql, userId: string, setClause: string, id: string): Promise<boolean> {
  return asUser(sql, userId, (tx) => updateSucceeds(tx, setClause, id));
}

/**
 * Run one statement in its own transaction that is ALWAYS rolled back, optionally
 * as another database role and/or with a JWT subject. ok=true means the statement
 * ran without error; rows is the affected/returned row count.
 */
export async function attempt(
  sql: Sql,
  role: string | null,
  statement: string,
  sub?: string,
): Promise<{ ok: boolean; rows: number; error?: string }> {
  let rows = 0;
  try {
    await sql.begin(async (tx) => {
      if (role) await tx.unsafe(`SET LOCAL ROLE ${role}`);
      if (sub) {
        await tx.unsafe(`SELECT set_config('request.jwt.claims', '${JSON.stringify({ sub })}', true)`);
      }
      const r = await tx.unsafe(statement);
      rows = (r as unknown as { count?: number }).count ?? r.length;
      throw new Error("__rollback__");
    });
  } catch (e) {
    if ((e as Error).message === "__rollback__") return { ok: true, rows };
    return { ok: false, rows: 0, error: (e as Error).message };
  }
  return { ok: true, rows };
}

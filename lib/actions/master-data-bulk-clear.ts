import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { RequestAuthorizationResolver } from "@/lib/rbac/session";
import { requirePermission } from "@/lib/rbac/guard";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import type { RlsTransactionDeps } from "@/lib/db/rls-transaction";
import { rlsPool } from "@/lib/db/rls-pool";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { auditLog } from "@/lib/db/schema/audit";

const defaultRlsDeps: RlsTransactionDeps = { getAuthenticatedSession, pool: rlsPool };
const TARGETS = {
  organization: { table: "parties", label: "Organization", permission: "parties.manage", auditTypes: ["party", "organization"] },
  material: { table: "items", label: "Material", permission: "items.manage", auditTypes: ["item", "material"] },
  location: { table: "locations", label: "Location", permission: "locations.manage", auditTypes: ["location"] },
  stock: { table: "lot_location_balances", label: "current stock balance", permission: "inventory.manage", auditTypes: ["lot_location_balance", "location_stock"] },
} as const;
export type BulkClearTarget = keyof typeof TARGETS;
export type BulkClearResult =
  | { ok: true; count: number }
  | { ok: false; error: string; blockers?: string[] };
type DbLike = {
  execute: (query: unknown) => Promise<unknown>;
  insert: (table: typeof auditLog) => { values: (values: Array<Record<string, unknown>>) => Promise<unknown> };
};

function rowsOf(value: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(value)) return value as Array<Record<string, unknown>>;
  const rows = (value as { rows?: unknown } | null)?.rows;
  return Array.isArray(rows) ? rows as Array<Record<string, unknown>> : [];
}
function quoteIdentifier(value: string): string { return `"${value.replaceAll('"', '""')}"`; }

async function clearInTransaction(db: DbLike, target: BulkClearTarget, reason: string, userId: string, role: string): Promise<BulkClearResult> {
  const definition = TARGETS[target];
  const table = `public.${quoteIdentifier(definition.table)}`;
  // Prevent concurrent inserts or edits from expanding the clear scope after
  // the blocker scan and audit snapshots have been collected.
  await db.execute(sql.raw(`LOCK TABLE ${table} IN SHARE ROW EXCLUSIVE MODE`));
  const records = rowsOf(await db.execute(sql.raw(target === "stock"
    ? `SELECT balance.id::text AS id, to_jsonb(balance) AS snapshot FROM public.lot_location_balances balance JOIN public.lots lot ON lot.id = balance.lot_id JOIN public.locations location ON location.id = balance.location_id ORDER BY balance.id FOR UPDATE OF balance, lot, location`
    : `SELECT id::text AS id, to_jsonb(master) AS snapshot FROM ${table} AS master ORDER BY id FOR UPDATE`)));
  if (!records.length) return { ok: true, count: 0 };
  const ids = records.map((record) => String(record.id));
  const blockersById = new Map<string, Set<string>>();
  const addBlocker = (id: string, category: string) => {
    const blockers = blockersById.get(id) ?? new Set<string>();
    blockers.add(category);
    blockersById.set(id, blockers);
  };

  if (target === "stock") {
    for (const record of records) {
      if (Number((record.snapshot as Record<string, unknown>)?.qty_committed ?? 0) > 0) addBlocker(String(record.id), "committed stock");
    }
  }

  const fkRows = rowsOf(await db.execute(sql.raw(`
    SELECT child_ns.nspname AS child_schema, child.relname AS child_table,
           array_agg(child_col.attname ORDER BY key_col.ord) AS child_columns,
           array_agg(parent_col.attname ORDER BY key_col.ord) AS parent_columns
    FROM pg_constraint fk
    JOIN pg_class parent ON parent.oid = fk.confrelid
    JOIN pg_namespace parent_ns ON parent_ns.oid = parent.relnamespace
    JOIN pg_class child ON child.oid = fk.conrelid
    JOIN pg_namespace child_ns ON child_ns.oid = child.relnamespace
    JOIN LATERAL unnest(fk.conkey, fk.confkey) WITH ORDINALITY key_col(child_attnum, parent_attnum, ord) ON true
    JOIN pg_attribute child_col ON child_col.attrelid = child.oid AND child_col.attnum = key_col.child_attnum
    JOIN pg_attribute parent_col ON parent_col.attrelid = parent.oid AND parent_col.attnum = key_col.parent_attnum
    WHERE fk.contype = 'f' AND parent_ns.nspname = 'public' AND parent.relname = '${definition.table}'
      AND child_ns.nspname = 'public'
    GROUP BY child_ns.nspname, child.relname, fk.oid
  `)));
  for (const fk of fkRows) {
    const childTable = String(fk.child_table);
    const childColumns = fk.child_columns as string[];
    const parentColumns = fk.parent_columns as string[];
    const predicate = childColumns.map((column, index) => `child.${quoteIdentifier(column)} = master.${quoteIdentifier(parentColumns[index])}`).join(" AND ");
    const referenced = rowsOf(await db.execute(sql.raw(`
      SELECT DISTINCT master.id::text AS id
      FROM public.${quoteIdentifier(childTable)} AS child
      JOIN ${table} AS master ON ${predicate}
    `)));
    for (const row of referenced) addBlocker(String(row.id), childTable.replaceAll("_", " "));
  }

  const auditRefs = rowsOf(await db.execute(sql`
    SELECT DISTINCT ${auditLog.entityId}::text AS id
    FROM ${auditLog}
    WHERE ${auditLog.entityId} = ANY(${ids}::uuid[])
      AND ${auditLog.entityType} = ANY(${[...definition.auditTypes]}::text[])
  `));
  for (const row of auditRefs) addBlocker(String(row.id), "audit history");

  if (target === "stock") {
    const palletRefs = rowsOf(await db.execute(sql`
      SELECT DISTINCT balance.id::text AS id
      FROM public.lot_location_balances balance
      JOIN public.pallet_location_allocations allocation
        ON allocation.lot_id = balance.lot_id AND allocation.location_id = balance.location_id
      WHERE balance.id = ANY(${ids}::uuid[])
    `));
    for (const row of palletRefs) addBlocker(String(row.id), "pallet QR allocation history");
  }

  if (blockersById.size > 0) {
    const byName = records.map((record) => {
      const snapshot = record.snapshot as Record<string, unknown>;
      const name = String(snapshot.name ?? snapshot.label ?? snapshot.code ?? record.id);
      const categories = [...(blockersById.get(String(record.id)) ?? [])];
      return categories.length ? `${name}: ${categories.join(", ")}` : "";
    }).filter(Boolean);
    return { ok: false, error: `Some ${definition.label} records are linked. No records were cleared.`, blockers: byName };
  }

  const correlationId = randomUUID();
  await db.insert(auditLog).values(records.map((record) => ({
    actorUserId: userId,
    actorRole: role,
    action: target === "stock" ? "location_stock_bulk_cleared" : "master_data_bulk_cleared",
    entityType: target,
    entityId: String(record.id),
    auditModule: target === "stock" ? "floor_stock" as const : "system_config" as const,
    auditSeverity: "critical" as const,
    beforeData: record.snapshot,
    diffData: { reason, scope: "all records", correlationId },
    correlationId,
  })));
  const deleted = rowsOf(await db.execute(sql`DELETE FROM ${sql.raw(table)} WHERE id = ANY(${ids}::uuid[]) RETURNING id`));
  if (deleted.length !== records.length) throw new Error(`Bulk clear scope changed for ${definition.label}.`);
  return { ok: true, count: deleted.length };
}

/** All-or-nothing clear of one full Data Management entity set. */
export async function clearAllMasterDataRecords(
  resolver: RequestAuthorizationResolver,
  target: BulkClearTarget,
  reason: string,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<BulkClearResult> {
  if (!Object.hasOwn(TARGETS, target)) return { ok: false, error: "Choose a valid Data Management section to clear." };
  const definition = TARGETS[target];
  if (!reason.trim()) return { ok: false, error: "Enter a reason before clearing records." };
  const permission = await requirePermission(resolver, definition.permission);
  if (permission.kind !== "authorized") return { ok: false, error: "You do not have permission to clear these records." };
  const result = await withRlsTransaction(rlsDeps, (tx) => clearInTransaction(tx.db as DbLike, target, reason.trim(), permission.context.userId, permission.context.activeRoleKeys[0] ?? "authorized_user"));
  return result.kind === "unauthenticated" ? { ok: false, error: "Sign in again before clearing records." } : result.value;
}

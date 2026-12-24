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
  organization: { table: "parties", permission: "parties.manage", label: "Organization" },
  material: { table: "items", permission: "items.manage", label: "Material" },
  location: { table: "locations", permission: "locations.manage", label: "Location" },
} as const;
type Target = keyof typeof TARGETS;
type DbLike = { execute: (query: unknown) => Promise<unknown>; insert: (...args: any[]) => any };
type Result = { ok: true } | { ok: false; error: string; blockers?: string[] };

function rowsOf(value: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(value)) return value as Array<Record<string, unknown>>;
  const rows = (value as { rows?: unknown } | null)?.rows;
  return Array.isArray(rows) ? rows as Array<Record<string, unknown>> : [];
}
function quoteIdentifier(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

/** Hard-delete only an unreferenced master record. FK references are inspected
 * in the same RLS transaction and the restrictive database constraints remain
 * the final guard against a concurrent reference. */
export async function hardDeleteMasterRecord(
  resolver: RequestAuthorizationResolver,
  target: Target,
  id: string,
  reason: string,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<Result> {
  const definition = TARGETS[target];
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return { ok: false, error: "This record is no longer available. Refresh the list and try again." };
  if (!reason.trim()) return { ok: false, error: "Enter a reason before deleting this record." };
  const permission = await requirePermission(resolver, definition.permission);
  if (permission.kind !== "authorized") return { ok: false, error: "You do not have permission to delete this record." };

  const result = await withRlsTransaction(rlsDeps, async (tx) => {
    const db = tx.db as DbLike;
    const table = `public.${quoteIdentifier(definition.table)}`;
    const locked = rowsOf(await db.execute(sql`SELECT id FROM ${sql.raw(table)} WHERE id = ${id}::uuid FOR UPDATE`));
    if (!locked.length) return { ok: false as const, error: `${definition.label} was not found. Refresh the list and try again.` };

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
    const blockers: string[] = [];
    for (const fk of fkRows) {
      const childTable = String(fk.child_table);
      const childColumns = fk.child_columns as string[];
      const parentColumns = fk.parent_columns as string[];
      const predicate = childColumns.map((column, index) => `${quoteIdentifier(column)} = master.${quoteIdentifier(parentColumns[index])}`).join(" AND ");
      const found = rowsOf(await db.execute(sql`SELECT EXISTS (SELECT 1 FROM ${sql.raw(`public.${quoteIdentifier(childTable)}`)} child JOIN ${sql.raw(table)} master ON ${sql.raw(predicate)} WHERE master.id = ${id}::uuid) AS found`));
      if (found[0]?.found === true) blockers.push(childTable.replaceAll("_", " "));
    }

    const entityTypes = target === "organization" ? ["party", "organization"] : target === "material" ? ["item", "material"] : ["location"];
    const auditRefs = await db.execute(sql`SELECT 1 FROM ${auditLog} WHERE ${auditLog.entityId} = ${id}::uuid AND ${auditLog.entityType} = ANY(${entityTypes}) LIMIT 1`);
    if (rowsOf(auditRefs).length) blockers.push("audit history");
    if (blockers.length) return { ok: false as const, error: `${definition.label} cannot be deleted because it has linked records.`, blockers: [...new Set(blockers)] };

    await db.insert(auditLog).values({
      actorUserId: permission.context.userId,
      actorRole: permission.context.activeRoleKeys[0] ?? "authorized_user",
      action: "master_data_hard_deleted",
      entityType: target,
      entityId: id,
      auditModule: "system_config",
      auditSeverity: "critical",
      correlationId: randomUUID(),
      beforeData: { id, type: target },
      diffData: { reason: reason.trim() },
    });
    const deleted = rowsOf(await db.execute(sql`DELETE FROM ${sql.raw(table)} WHERE id = ${id}::uuid RETURNING id`));
    if (!deleted.length) return { ok: false as const, error: `${definition.label} could not be deleted. Refresh the list and try again.` };
    return { ok: true as const };
  });
  return result.kind === "unauthenticated" ? { ok: false, error: "Sign in again before deleting this record." } : result.value;
}

"use server";

import { createPageResolver } from "@/lib/auth/page-resolver";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import { requirePermission } from "@/lib/rbac/guard";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import { rlsPool } from "@/lib/db/rls-pool";
import { and, eq } from "drizzle-orm";
import { items, itemOrganizationLinks } from "@/lib/db/schema/items";
import type { db } from "@/lib/db/client";

export async function refreshCiplItemOptions(organizationId: string) {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "receiving.confirm");
  const itemPermission = await requirePermission(resolver, "items.read");
  if (permission.kind !== "authorized" || itemPermission.kind !== "authorized" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(organizationId)) {
    return { ok: false as const };
  }
  try {
    const result = await withRlsTransaction({ getAuthenticatedSession, pool: rlsPool }, async (tx) => {
      const catalog = tx.db as typeof db;
      const options = await catalog.select({
        id: items.id,
        organizationPartyId: itemOrganizationLinks.partyId,
        code: items.code,
        name: items.name,
        description: items.description,
        supplierItemCode: items.supplierItemCode,
        customerItemCode: items.customerItemCode,
        dsgcItemNumber: items.dsgcItemNumber,
        uom: items.uom,
        volumeCbm: items.volumeCbm,
        spq: items.spq,
        isPerishable: items.isPerishable,
      }).from(items)
        .innerJoin(itemOrganizationLinks, eq(itemOrganizationLinks.itemId, items.id))
        .where(and(eq(items.isActive, true), eq(itemOrganizationLinks.partyId, organizationId)))
        .orderBy(items.code);
      return options.map((item) => ({ ...item, uom: item.uom.toLowerCase() === "pallet" ? "piece" : item.uom }));
    });
    return result.kind === "ok" ? { ok: true as const, items: result.value } : { ok: false as const };
  } catch {
    return { ok: false as const };
  }
}

"use server";

import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { permissions, rolePermissions, roles } from "@/lib/db/schema/rbac";
import { createPageResolver } from "@/lib/auth/page-resolver";

export type PreviewRoleKey = "warehouse_staff" | "administrator";

export type RolePreviewGrant = {
  resource: string;
  action: string;
  scopeKind: "global" | "assigned_party";
};

export async function getRolePreviewGrants(
  targetRole: PreviewRoleKey,
): Promise<{ ok: true; grants: RolePreviewGrant[] } | { ok: false }> {
  // This endpoint returns presentation metadata only. It never accepts a user
  // id, creates a session, or changes the caller's effective authorization.
  const resolver = await createPageResolver();
  const result = await resolver.getContext();
  if (result.kind !== "authorized" || !result.context.activeRoleKeys.includes("supervisor")) {
    return { ok: false };
  }
  if (targetRole !== "warehouse_staff" && targetRole !== "administrator") {
    return { ok: false };
  }

  try {
    const rows = await db
      .select({
        resource: permissions.resource,
        action: permissions.action,
        scopeKind: rolePermissions.scopeKind,
      })
      .from(roles)
      .innerJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
      .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
      .where(and(
        eq(roles.key, targetRole),
        eq(roles.isSystem, true),
        eq(roles.isActive, true),
        eq(permissions.isActive, true),
      ));

    return {
      ok: true,
      grants: rows.map((row) => ({
        resource: row.resource,
        action: row.action,
        scopeKind: row.scopeKind as RolePreviewGrant["scopeKind"],
      })),
    };
  } catch (error) {
    console.error("[role-preview] role permissions could not be resolved", error);
    return { ok: false };
  }
}

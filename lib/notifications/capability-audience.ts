import "server-only";

import { and, eq, gt, isNull, lte, ne, or } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { notifications } from "@/lib/db/schema/notifications";
import { permissions, rolePermissions, roles, userProfiles, userRoles } from "@/lib/db/schema/rbac";

export type NotificationCapability = { resource: string; action: string };

export type CapabilityAudienceNotice = {
  capability: NotificationCapability;
  category: string;
  title: string;
  body: string;
  sourceType: string;
  sourceId: string;
  flowType: "vmi" | "trading" | "supplies" | null;
  excludeUserId?: string;
};

/** Resolve currently active users holding a global grant for the capability. */
export async function resolveGlobalCapabilityAudience(
  capability: NotificationCapability,
  excludeUserId?: string,
): Promise<string[]> {
  const now = new Date();
  const conditions = [
    eq(userProfiles.status, "active"),
    eq(roles.isActive, true),
    isNull(userRoles.revokedAt),
    lte(userRoles.validFrom, now),
    or(isNull(userRoles.validUntil), gt(userRoles.validUntil, now)),
    eq(permissions.resource, capability.resource),
    eq(permissions.action, capability.action),
    eq(permissions.isActive, true),
    eq(rolePermissions.scopeKind, "global"),
    excludeUserId ? ne(userProfiles.id, excludeUserId) : undefined,
  ];

  const rows = await db
    .selectDistinct({ userId: userProfiles.id })
    .from(userProfiles)
    .innerJoin(userRoles, eq(userRoles.userId, userProfiles.id))
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .innerJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
    .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
    .where(and(...conditions));
  return rows.map((row) => row.userId);
}

/**
 * Persist one safe in-app notice per currently eligible global-capability
 * recipient. A partial unique index makes retries and concurrent fan-outs
 * idempotent for the contracted workflow categories.
 */
export async function notifyGlobalCapabilityAudience(
  notice: CapabilityAudienceNotice,
): Promise<number> {
  const recipients = await resolveGlobalCapabilityAudience(notice.capability, notice.excludeUserId);
  if (recipients.length === 0) return 0;

  const inserted = await db
    .insert(notifications)
    .values(recipients.map((recipientUserId) => ({
      recipientUserId,
      category: notice.category,
      title: notice.title,
      body: notice.body,
      sourceType: notice.sourceType,
      sourceId: notice.sourceId,
      flowType: notice.flowType,
      expiresAt: null,
    })))
    .onConflictDoNothing()
    .returning({ id: notifications.id });
  return inserted.length;
}

/** Hide a pending-work notice after its source item leaves that queue state. */
export async function expireWorkflowAudienceNotice(
  category: string,
  sourceType: string,
  sourceId: string,
): Promise<void> {
  await db
    .update(notifications)
    .set({ expiresAt: new Date() })
    .where(and(
      eq(notifications.category, category),
      eq(notifications.sourceType, sourceType),
      eq(notifications.sourceId, sourceId),
      isNull(notifications.expiresAt),
    ));
}

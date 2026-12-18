"use server";

// Server Actions backing `/settings/security` — Network-gated BYOD, 2FA/Auth policies,
// active session inspection & termination, and immutable whole-system audit trail.

import { cache } from "react";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { auditLog, systemSettings, userProfiles } from "@/lib/db/schema";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { requirePermission } from "@/lib/rbac/guard";
import { parseUserAgentDevice } from "@/lib/user-settings/device-parser";
import { withSettingsTimeout } from "@/lib/user-settings/with-timeout";
import { securitySettingsSchema } from "@/lib/user-settings/settings-schemas";
import { DEFAULT_SECURITY_SETTINGS, type SecuritySettingsData } from "@/lib/user-settings/defaults";
import { getFormatPreferences } from "@/lib/user-settings/shell-settings";
import { formatTime } from "@/lib/user-settings/format";
import { settingsAccessDenied } from "@/lib/ui/user-messages";

export interface ActiveSessionItem {
  id: string;
  userId: string;
  userName: string;
  employeeId: string;
  deviceAlias: string;
  browserUserAgent: string;
  ipAddress: string;
  connectedZone: string;
  sessionUuid: string;
  loginTime: string;
  lastActiveTime: string;
  status: "active" | "idle";
}

export interface SystemAuditEvent {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  targetEntity: string;
  targetId: string | null;
  module: "Floor & Stock" | "Financial & Billing" | "RBAC & Admin" | "Security & BYOD" | "System Configuration" | "Unclassified";
  severity: "info" | "warning" | "critical";
  deviceContext: string;
  changesDelta: Record<string, { before: unknown; after: unknown }> | null;
  rawDetails: string;
}

/**
 * Request-scoped read of the stored policy.
 *
 * This replaces a module-level mutable `runtimeSecuritySettings` singleton
 * (audit finding S3). On a serverless runtime each instance held its own copy
 * and a read mutated it as a side effect, so a transient database failure
 * could serve another request's policy — a silent authorization hazard.
 * `cache()` dedupes within a single request and nothing survives it; a failed
 * read now falls back to the documented defaults, never to leftover state.
 */
const loadSecuritySettings = cache(async (): Promise<SecuritySettingsData> => {
  try {
    const [stored] = await withSettingsTimeout(
      db.select({ value: systemSettings.value }).from(systemSettings).where(eq(systemSettings.key, "security")),
      [],
    );
    const parsed = securitySettingsSchema.safeParse(stored?.value);
    if (parsed.success) return parsed.data;
  } catch {
    // Fall through to the defaults below.
  }
  return DEFAULT_SECURITY_SETTINGS;
});

export async function getSecuritySettings(): Promise<{ ok: true; data: SecuritySettingsData } | { ok: false; error: string }> {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "settings.read");
  if (permission.kind !== "authorized") {
    return { ok: false, error: settingsAccessDenied("view", "security settings") };
  }

  return { ok: true, data: await loadSecuritySettings() };
}

export async function saveSecuritySettings(settings: SecuritySettingsData): Promise<
  { ok: true } | { ok: false; reason: "validation" | "access" }
> {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "settings.security_manage");
  if (permission.kind !== "authorized") {
    return { ok: false, reason: "access" };
  }

  const parsed = securitySettingsSchema.safeParse(settings);
  if (!parsed.success) {
    return { ok: false, reason: "validation" };
  }

  await db.insert(systemSettings).values({
    key: "security",
    value: parsed.data,
    updatedBy: permission.context.userId,
  }).onConflictDoUpdate({
    target: systemSettings.key,
    set: { value: parsed.data, updatedAt: new Date(), updatedBy: permission.context.userId },
  });

  // Write audit record with full policy snapshot
  try {
    await db.insert(auditLog).values({
      actorUserId: permission.context.userId,
      actorRole: permission.context.activeRoleKeys[0] ?? "administrator",
      action: "security_policy_updated",
      auditModule: "system_config",
      auditSeverity: "warning",
      entityType: "system_security",
      entityId: permission.context.userId,
      diffData: {
        settings: parsed.data as unknown as Record<string, unknown>,
        wifiEnforcement: parsed.data.network.wifiEnforcementEnabled,
        allowedIpRangesCount: parsed.data.network.allowedIpRanges.length,
        passwordMinLength: parsed.data.authRules.passwordMinLength,
        mfaPolicy: parsed.data.authRules.mfaPolicy,
        mobileIdleTimeoutMinutes: parsed.data.sessionConfig.mobileIdleTimeoutMinutes,
      },
      correlationId: `SEC-${Date.now()}`,
    });
  } catch {
    // ignore logging failure
  }

  revalidatePath("/settings/security");
  return { ok: true };
}

function isIpInCidr(ip: string, cidr: string): boolean {
  try {
    const cleanIp = ip.trim();
    const cleanCidr = cidr.trim();
    if (cleanIp === cleanCidr) return true;
    if (cleanIp === "127.0.0.1" || cleanIp === "::1" || cleanIp === "localhost") return true;

    if (!cleanCidr.includes("/")) {
      return cleanIp === cleanCidr;
    }

    const [range, bitsStr] = cleanCidr.split("/");
    const bits = parseInt(bitsStr, 10);
    if (isNaN(bits) || bits < 0 || bits > 32) return false;

    const ipToLong = (addr: string) =>
      addr
        .split(".")
        .reduce((acc, octet) => ((acc << 8) + parseInt(octet, 10)) >>> 0, 0);

    const ipLong = ipToLong(cleanIp);
    const rangeLong = ipToLong(range);
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;

    return (ipLong & mask) === (rangeLong & mask);
  } catch {
    return false;
  }
}

/**
 * Reads the effective policy without requiring the caller to have the admin
 * settings capability. Operational enforcement points use this function;
 * the page-facing getSecuritySettings remains permission-gated.
 */
export async function getEffectiveSecuritySettings(): Promise<SecuritySettingsData> {
  return loadSecuritySettings();
}

export async function verifyFloorNetworkAccess(): Promise<{ allowed: boolean; reason?: string }> {
  const effectiveSettings = await getEffectiveSecuritySettings();

  if (!effectiveSettings.network.wifiEnforcementEnabled) {
    return { allowed: true };
  }

  try {
    const headersList = await headers();
    const forwarded = headersList.get("x-forwarded-for");
    const realIp = headersList.get("x-real-ip");
    const clientIp = (forwarded ? forwarded.split(",")[0].trim() : realIp) || "127.0.0.1";

    if (clientIp === "127.0.0.1" || clientIp === "::1" || clientIp.startsWith("::ffff:127.0.0.1")) {
      return { allowed: true };
    }

    const isAllowed = effectiveSettings.network.allowedIpRanges.some((cidr) => isIpInCidr(clientIp, cidr));
    if (!isAllowed) {
      return {
        allowed: false,
        reason: `Floor scanning and stock operations are restricted to internal warehouse Wi-Fi. (Client IP: ${clientIp})`,
      };
    }
  } catch {
    // Non-request context
  }

  return { allowed: true };
}



export async function listActiveSessions(): Promise<{ ok: true; data: ActiveSessionItem[] } | { ok: false; error: string }> {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "settings.read");
  if (permission.kind !== "authorized") {
    return { ok: false, error: "You do not have access to view active sessions. Ask an administrator for access." };
  }

  try {
    const settingsRes = await getSecuritySettings();
    const allowedRanges = settingsRes.ok ? settingsRes.data.network.allowedIpRanges : [];
    const mobileTimeoutMinutes = settingsRes.ok ? settingsRes.data.sessionConfig.mobileIdleTimeoutMinutes : 15;
    const desktopTimeoutMinutes = settingsRes.ok ? settingsRes.data.sessionConfig.desktopIdleTimeoutMinutes : 60;

    // Query real active sessions from PostgreSQL auth.sessions joined with auth.users & user_profiles
    const rawSessions = await withSettingsTimeout((db.execute(sql`
      SELECT 
        s.id as session_id,
        s.user_id,
        s.created_at,
        s.updated_at,
        s.user_agent,
        s.ip::text as ip_address,
        u.email,
        u.raw_user_meta_data,
        p.display_name,
        p.status as profile_status
      FROM auth.sessions s
      LEFT JOIN auth.users u ON u.id = s.user_id
      LEFT JOIN public.user_profiles p ON p.id = s.user_id
      ORDER BY s.updated_at DESC
      LIMIT 50;
    `)) as Promise<Array<{
      session_id: string;
      user_id: string;
      created_at: string | Date;
      updated_at: string | Date;
      user_agent: string | null;
      ip_address: string | null;
      email: string | null;
      raw_user_meta_data: Record<string, unknown> | null;
      display_name: string | null;
      profile_status: string | null;
    }>>, []);

    const now = Date.now();
    // `created_at` / `updated_at` are timestamptz instants: the clock time shown
    // must be the facility's, not the server's.
    const formatPreferences = await getFormatPreferences();
    const sessions: ActiveSessionItem[] = rawSessions.map((s) => {
      const shortId = (s.user_id || "").replace(/-/g, "").substring(0, 4).toUpperCase();
      const parsed = parseUserAgentDevice(s.user_agent);
      const rawIp = s.ip_address?.replace(/\/32$/, "").trim() || "127.0.0.1";
      const isAllowed = allowedRanges.some((cidr) => isIpInCidr(rawIp, cidr));

      const updatedTime = new Date(s.updated_at).getTime();
      const diffMinutes = (now - updatedTime) / (60 * 1000);
      const timeoutLimit = parsed.isMobile ? mobileTimeoutMinutes : desktopTimeoutMinutes;
      const isSessionActive = diffMinutes <= timeoutLimit;

      return {
        id: s.session_id,
        userId: s.user_id,
        userName: s.display_name || (s.raw_user_meta_data?.displayName as string) || s.email?.split("@")[0] || "Operator",
        employeeId: (s.raw_user_meta_data?.employee_id as string) || `EMP-${shortId}`,
        deviceAlias: parsed.deviceAlias,
        browserUserAgent: parsed.browserSummary,
        ipAddress: rawIp,
        connectedZone: isAllowed ? "Authorized Warehouse Wi-Fi" : "External / Remote Network",
        sessionUuid: `SESS-${s.session_id.substring(0, 8).toUpperCase()}`,
        loginTime: formatTime(s.created_at, formatPreferences),
        lastActiveTime: formatTime(s.updated_at, formatPreferences),
        status: isSessionActive ? "active" : "idle",
      };
    });

    return { ok: true, data: sessions };
  } catch (err) {
    console.error("Failed to query real sessions:", err);
    return { ok: true, data: [] };
  }
}

/**
 * Revokes one specific session.
 *
 * The session inspector previously offered only the all-mobile kill switch
 * (audit finding S4), so disconnecting a single lost or suspicious handset
 * meant disconnecting the entire floor.
 */
export async function terminateSession(
  sessionId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "settings.security_manage");
  if (permission.kind !== "authorized") {
    return { ok: false, error: "You do not have access to disconnect sessions. Ask an administrator for access." };
  }

  // Reject anything that is not a UUID before it reaches the delete.
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sessionId)) {
    return { ok: false, error: "That session reference is not valid. Refresh the list and try again." };
  }

  try {
    await db.execute(sql`DELETE FROM auth.sessions WHERE id = ${sessionId}::uuid;`);

    await db
      .insert(auditLog)
      .values({
        actorUserId: permission.context.userId,
        actorRole: permission.context.activeRoleKeys[0] ?? "administrator",
        action: "session_revoked",
        auditModule: "security_byod",
        auditSeverity: "warning",
        entityType: "system_sessions",
        entityId: permission.context.userId,
        diffData: { terminatedSessionId: sessionId, event: "single_session_terminated" },
        correlationId: `SESSION-${Date.now()}`,
      })
      .catch(() => {});

    revalidatePath("/settings/security");
    return { ok: true };
  } catch (err) {
    console.error("Failed to terminate session:", err);
    return { ok: false, error: "That session could not be disconnected. Refresh the list and try again." };
  }
}

export async function terminateAllMobileSessions(): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "settings.security_manage");
  if (permission.kind !== "authorized") {
    return { ok: false, error: "You do not have access to disconnect mobile sessions. Ask an administrator for access." };
  }

  // Real emergency kill-switch: identify mobile sessions and delete from auth.sessions
  try {
    const rawSessions = (await db.execute(sql`
      SELECT id, user_id, user_agent FROM auth.sessions;
    `)) as Array<{ id: string; user_id: string; user_agent: string | null }>;

    const mobileSessionIds = rawSessions
      .filter((s) => parseUserAgentDevice(s.user_agent).isMobile)
      .map((s) => s.id);

    let count = 0;
    if (mobileSessionIds.length > 0) {
      await db.execute(sql`
        DELETE FROM auth.sessions WHERE id = ANY(${mobileSessionIds}::uuid[]);
      `);
      count = mobileSessionIds.length;
    }

    // Write audit record
    await db.insert(auditLog).values({
      actorUserId: permission.context.userId,
      actorRole: permission.context.activeRoleKeys[0] ?? "administrator",
      action: "emergency_killswitch_executed",
      auditModule: "security_byod",
      auditSeverity: "critical",
      entityType: "system_sessions",
      entityId: permission.context.userId,
      diffData: {
        disconnectedDeviceCount: count,
        terminatedSessionIds: mobileSessionIds,
        event: "floor_mobile_sessions_terminated",
      },
      correlationId: `KILLSWITCH-${Date.now()}`,
    }).catch(() => {});

    revalidatePath("/settings/security");
    return { ok: true, count };
  } catch (err) {
    console.error("Failed to terminate mobile sessions:", err);
    revalidatePath("/settings/security");
    return { ok: false, error: "Mobile sessions could not be ended. Try again. If the problem continues, contact an administrator." };
  }
}

/** Hard ceiling on one audit read, so an export cannot pull the whole ledger into memory. */
const AUDIT_EXPORT_MAX = 5000;
const AUDIT_PAGE_DEFAULT = 100;
const AUDIT_MODULE_LABELS = {
  floor_stock: "Floor & Stock",
  financial_billing: "Financial & Billing",
  rbac_admin: "RBAC & Admin",
  security_byod: "Security & BYOD",
  system_config: "System Configuration",
  unclassified: "Unclassified",
} as const;

type AuditModuleKey = keyof typeof AUDIT_MODULE_LABELS;
type AuditSeverityKey = "info" | "warning" | "critical";

/**
 * Reads the system audit ledger.
 *
 * `limit` exists because the ledger view used to be capped at 100 rows with no
 * way to see past them, while its export button promised the "Full Audit Log"
 * and in fact wrote only those same <=100 client-filtered rows (audit findings
 * S6 and S7). The view now asks for more rows explicitly, and the export path
 * asks for AUDIT_EXPORT_MAX.
 */
export async function getSystemAuditEvents(
  options: { limit?: number; search?: string; module?: AuditModuleKey | "all"; severity?: AuditSeverityKey | "all" } = {},
): Promise<{ ok: true; data: SystemAuditEvent[]; total: number; truncated: boolean } | { ok: false; error: string }> {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "settings.read");
  if (permission.kind !== "authorized") {
    return { ok: false, error: "You do not have access to view the audit log. Ask an administrator for access." };
  }

  const limit = Math.min(Math.max(1, Math.floor(options.limit ?? AUDIT_PAGE_DEFAULT)), AUDIT_EXPORT_MAX);
  const search = options.search?.trim() ?? "";
  if (search.length > 0 && search.length < 3) {
    return { ok: false, error: "Enter at least 3 characters to search the audit ledger." };
  }

  const conditions = [];
  if (options.module && options.module !== "all") {
    conditions.push(eq(auditLog.auditModule, options.module));
  }
  if (options.severity && options.severity !== "all") {
    conditions.push(eq(auditLog.auditSeverity, options.severity));
  }
  if (search.length >= 3) {
    const contains = `%${search}%`;
    conditions.push(or(
      ilike(auditLog.action, contains),
      ilike(auditLog.entityType, contains),
      ilike(userProfiles.displayName, contains),
      ilike(auditLog.correlationId, `${search}%`),
      sql`${auditLog.entityId}::text ILIKE ${`${search}%`}`,
    ));
  }
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  let dbEventsList: SystemAuditEvent[] = [];
  try {
    const rawEvents = await withSettingsTimeout(
      db
        .select({
        id: auditLog.id,
        actorUserId: auditLog.actorUserId,
        actorRole: auditLog.actorRole,
        action: auditLog.action,
        entityType: auditLog.entityType,
        entityId: auditLog.entityId,
        beforeData: auditLog.beforeData,
        afterData: auditLog.afterData,
        diffData: auditLog.diffData,
        auditModule: auditLog.auditModule,
        auditSeverity: auditLog.auditSeverity,
        correlationId: auditLog.correlationId,
        createdAt: auditLog.createdAt,
        actorName: userProfiles.displayName,
      })
      .from(auditLog)
      .leftJoin(userProfiles, eq(auditLog.actorUserId, userProfiles.id))
      .where(where)
      .orderBy(desc(auditLog.createdAt))
        .limit(limit),
      [],
    );

    if (rawEvents.length > 0) {
      dbEventsList = rawEvents.map((e) => {
        let changesDelta: Record<string, { before: unknown; after: unknown }> | null = null;
        if (e.diffData && typeof e.diffData === "object") {
          changesDelta = e.diffData as Record<string, { before: unknown; after: unknown }>;
        } else if (e.beforeData || e.afterData) {
          changesDelta = {
            snapshot: {
              before: e.beforeData,
              after: e.afterData,
            },
          };
        }

        return {
          id: e.id,
          timestamp: e.createdAt.toISOString(),
          actor: e.actorName ? `${e.actorName} (${e.actorRole})` : `System (${e.actorRole})`,
          action: e.action,
          targetEntity: `${e.entityType.toUpperCase()}-${e.entityId ? e.entityId.substring(0, 8) : "REF"}`,
          targetId: e.entityId,
          module: AUDIT_MODULE_LABELS[e.auditModule as AuditModuleKey] ?? "Unclassified",
          severity: e.auditSeverity as SystemAuditEvent["severity"],
          deviceContext: `System (${e.correlationId.substring(0, 8)})`,
          changesDelta,
          rawDetails: JSON.stringify({
            action: e.action,
            entityType: e.entityType,
            entityId: e.entityId,
            diff: e.diffData,
          }),
        };
      });
    }
  } catch {
    // Database initial state
  }

  // Total is reported separately so the view can say "showing N of M" instead
  // of silently implying the page is the whole ledger.
  let total = dbEventsList.length;
  try {
    const [counted] = await withSettingsTimeout(
      db.select({ value: sql<number>`count(*)::int` }).from(auditLog).leftJoin(userProfiles, eq(auditLog.actorUserId, userProfiles.id)).where(where),
      [] as Array<{ value: number }>,
    );
    if (counted) total = counted.value;
  } catch {
    // Keep the page length as the best known total.
  }

  return { ok: true, data: dbEventsList, total, truncated: total > dbEventsList.length };
}

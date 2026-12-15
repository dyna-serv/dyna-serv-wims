"use server";

import { and, eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { revalidatePath } from "next/cache";
import { createPageResolver } from "@/lib/auth/page-resolver";
import { getAuthenticatedSession } from "@/lib/auth/get-authenticated-session";
import * as schema from "@/lib/db/schema";
import { requirePermission } from "@/lib/rbac/guard";
import { withRlsTransaction } from "@/lib/db/rls-transaction";
import type { RlsTransactionDeps } from "@/lib/db/rls-transaction";
import { rlsPool } from "@/lib/db/rls-pool";
import { canUseDashboardWidget, getDashboardWidgetCapabilities } from "@/lib/dashboard/authorization";
import { dashboardConfigurations } from "@/lib/db/schema";
import {
  DEFAULT_DASHBOARD_CONFIGURATION,
  parseDashboardConfiguration,
  type DashboardConfiguration,
} from "@/lib/dashboard/config";
import { parseDashboardWorkspace, type DashboardWorkspace } from "@/lib/dashboard/workspace";

const defaultRlsDeps: RlsTransactionDeps = { getAuthenticatedSession, pool: rlsPool };
type DashboardDatabase = PostgresJsDatabase<typeof schema>;

type DashboardActionResult =
  | { ok: true; configuration: DashboardConfiguration; updatedAt: string }
  | { ok: false; error: "forbidden" | "invalid" | "conflict" | "unavailable" };

function iso(value: Date): string {
  return value.toISOString();
}

function isExpectedRevision(value: Date | string, expected: string | null): boolean {
  if (!expected) return false;
  const current = value instanceof Date ? value : new Date(value);
  const expectedDate = new Date(expected);
  return !Number.isNaN(current.valueOf()) && !Number.isNaN(expectedDate.valueOf()) && current.toISOString() === expectedDate.toISOString();
}

async function authorizeDashboardCustomization() {
  const resolver = await createPageResolver();
  const permission = await requirePermission(resolver, "dashboard.customize");
  return { resolver, permission };
}

async function authorizeDashboardConfiguration(configuration: DashboardConfiguration) {
  const { resolver, permission: customization } = await authorizeDashboardCustomization();
  if (customization.kind !== "authorized") return customization;

  // The widget picker is a convenience filter, not an authorization
  // boundary. Recheck every requested widget on the server before storing
  // the user's configuration.
  const capabilities = getDashboardWidgetCapabilities(configuration.widgets.map((widget) => widget.widgetKey));
  const widgetPermissions = await Promise.all(
    capabilities.map((capability) =>
      requirePermission(resolver, capability),
    ),
  );
  const granted = new Set(capabilities.filter((_, index) => widgetPermissions[index]?.kind === "authorized"));
  if (configuration.widgets.some((widget) => !canUseDashboardWidget(widget.widgetKey, granted))) {
    return { kind: "forbidden" as const, reason: "missing_grant" as const };
  }
  return customization;
}

export async function saveDashboardConfiguration(
  input: unknown,
  expectedUpdatedAt: string | null,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<DashboardActionResult> {
  const parsed = parseDashboardConfiguration(input);
  if (!parsed.success) return { ok: false, error: "invalid" };

  const permission = await authorizeDashboardConfiguration(parsed.data);
  if (permission.kind !== "authorized") return { ok: false, error: "forbidden" };

  const result = await withRlsTransaction(rlsDeps, async (tx, session) => {
    const scopedDb = tx.db as DashboardDatabase;
    const [existing] = await scopedDb
      .select({ id: dashboardConfigurations.id, updatedAt: dashboardConfigurations.updatedAt })
      .from(dashboardConfigurations)
      .where(eq(dashboardConfigurations.userId, session.userId))
      .limit(1);

    if (!existing && expectedUpdatedAt !== null) {
      return { ok: false as const, error: "conflict" as const };
    }
    if (existing && !isExpectedRevision(existing.updatedAt, expectedUpdatedAt)) {
      return { ok: false as const, error: "conflict" as const };
    }

    const updatedAt = new Date(Math.max(Date.now(), existing ? existing.updatedAt.valueOf() + 1 : 0));
    if (existing) {
      const rows = await scopedDb
        .update(dashboardConfigurations)
        .set({
          title: parsed.data.title,
          description: parsed.data.description,
          widgets: parsed.data.widgets,
          workspace: null,
          schemaVersion: parsed.data.schemaVersion,
          isCustomized: true,
          updatedAt,
        })
        .where(and(eq(dashboardConfigurations.id, existing.id), eq(dashboardConfigurations.userId, session.userId),
          sql`date_trunc('milliseconds', ${dashboardConfigurations.updatedAt}) = ${iso(existing.updatedAt)}::timestamptz`))
        .returning({ updatedAt: dashboardConfigurations.updatedAt });
      if (!rows[0]) return { ok: false as const, error: "conflict" as const };
    } else {
      const rows = await scopedDb.insert(dashboardConfigurations).values({
        userId: session.userId,
        title: parsed.data.title,
        description: parsed.data.description,
        widgets: parsed.data.widgets,
        schemaVersion: parsed.data.schemaVersion,
        isCustomized: true,
        updatedAt,
      }).onConflictDoNothing({ target: dashboardConfigurations.userId }).returning({ id: dashboardConfigurations.id });
      if (!rows.length) return { ok: false as const, error: "conflict" as const };
    }

    return { ok: true as const, configuration: parsed.data, updatedAt: iso(updatedAt) };
  });

  if (result.kind === "unauthenticated") return { ok: false, error: "forbidden" };
  if (!result.value.ok) return result.value;
  revalidatePath("/");
  return result.value;
}

export async function resetDashboardConfiguration(
  expectedUpdatedAt: string | null,
  rlsDeps: RlsTransactionDeps = defaultRlsDeps,
): Promise<DashboardActionResult> {
  const { permission } = await authorizeDashboardCustomization();
  if (permission.kind !== "authorized") return { ok: false, error: "forbidden" };

  const result = await withRlsTransaction(rlsDeps, async (tx, session) => {
    const scopedDb = tx.db as DashboardDatabase;
    const [existing] = await scopedDb
      .select({ id: dashboardConfigurations.id, updatedAt: dashboardConfigurations.updatedAt })
      .from(dashboardConfigurations)
      .where(eq(dashboardConfigurations.userId, session.userId))
      .limit(1);
    if (existing ? !isExpectedRevision(existing.updatedAt, expectedUpdatedAt) : expectedUpdatedAt !== null) {
      return { ok: false as const, error: "conflict" as const };
    }

    const updatedAt = new Date(Math.max(Date.now(), existing ? existing.updatedAt.valueOf() + 1 : 0));
    if (existing) {
      const rows = await scopedDb.update(dashboardConfigurations).set({
        title: DEFAULT_DASHBOARD_CONFIGURATION.title,
        description: DEFAULT_DASHBOARD_CONFIGURATION.description,
        widgets: DEFAULT_DASHBOARD_CONFIGURATION.widgets,
        workspace: null,
        schemaVersion: DEFAULT_DASHBOARD_CONFIGURATION.schemaVersion,
        isCustomized: false,
        updatedAt,
      }).where(and(eq(dashboardConfigurations.id, existing.id), eq(dashboardConfigurations.userId, session.userId),
        sql`date_trunc('milliseconds', ${dashboardConfigurations.updatedAt}) = ${iso(existing.updatedAt)}::timestamptz`))
        .returning({ id: dashboardConfigurations.id });
      if (!rows.length) return { ok: false as const, error: "conflict" as const };
    } else {
      const rows = await scopedDb.insert(dashboardConfigurations).values({
        userId: session.userId,
        title: DEFAULT_DASHBOARD_CONFIGURATION.title,
        description: DEFAULT_DASHBOARD_CONFIGURATION.description,
        widgets: DEFAULT_DASHBOARD_CONFIGURATION.widgets,
        schemaVersion: DEFAULT_DASHBOARD_CONFIGURATION.schemaVersion,
        isCustomized: false,
        updatedAt,
      }).onConflictDoNothing({ target: dashboardConfigurations.userId }).returning({ id: dashboardConfigurations.id });
      if (!rows.length) return { ok: false as const, error: "conflict" as const };
    }
    return { ok: true as const, configuration: DEFAULT_DASHBOARD_CONFIGURATION, updatedAt: iso(updatedAt) };
  });

  if (result.kind === "unauthenticated") return { ok: false, error: "forbidden" };
  if (!result.value.ok) return result.value;
  revalidatePath("/");
  return result.value;
}

/** Save all personal layouts and views under the caller's owner-only RLS row. */
export async function saveDashboardWorkspace(
  input: unknown,
  expectedUpdatedAt: string | null,
): Promise<
  | { ok: true; workspace: DashboardWorkspace; updatedAt: string }
  | { ok: false; error: "forbidden" | "invalid" | "conflict" | "unavailable" }
> {
  const parsed = parseDashboardWorkspace(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const { resolver, permission } = await authorizeDashboardCustomization();
  if (permission.kind !== "authorized") return { ok: false, error: "forbidden" };
  const keys = parsed.data.layouts.flatMap((layout) => layout.configuration.widgets.map((widget) => widget.widgetKey));
  const capabilities = getDashboardWidgetCapabilities(keys);
  const grants = await Promise.all(capabilities.map((capability) => requirePermission(resolver, capability)));
  const granted = new Set(capabilities.filter((_, index) => grants[index]?.kind === "authorized"));
  if (keys.some((key) => !canUseDashboardWidget(key, granted))) return { ok: false, error: "forbidden" };
  const active = parsed.data.layouts.find((layout) => layout.id === parsed.data.activeLayoutId)!;
  try {
    const result = await withRlsTransaction(defaultRlsDeps, async (tx, session) => {
      const db = tx.db as DashboardDatabase;
      const [existing] = await db.select({
        id: dashboardConfigurations.id,
        updatedAt: dashboardConfigurations.updatedAt,
      }).from(dashboardConfigurations).where(eq(dashboardConfigurations.userId, session.userId)).limit(1);
      if (existing ? !isExpectedRevision(existing.updatedAt, expectedUpdatedAt) : expectedUpdatedAt !== null) {
        return { ok: false as const, error: "conflict" as const };
      }
      const updatedAt = new Date(Math.max(Date.now(), existing ? new Date(existing.updatedAt).valueOf() + 1 : 0));
      const values = {
        title: active.configuration.title,
        description: active.configuration.description,
        widgets: active.configuration.widgets,
        schemaVersion: active.configuration.schemaVersion,
        workspace: parsed.data,
        isCustomized: true,
        updatedAt,
      };
      if (existing) {
        // Compare inside the write as well, so simultaneous saves cannot both win.
        const rows = await db.update(dashboardConfigurations).set(values).where(and(
          eq(dashboardConfigurations.id, existing.id),
          eq(dashboardConfigurations.userId, session.userId),
          sql`date_trunc('milliseconds', ${dashboardConfigurations.updatedAt}) = ${iso(existing.updatedAt)}::timestamptz`,
        )).returning({ updatedAt: dashboardConfigurations.updatedAt });
        if (!rows.length) return { ok: false as const, error: "conflict" as const };
      } else {
        const rows = await db.insert(dashboardConfigurations).values({
          ...values, userId: session.userId,
        }).onConflictDoNothing({ target: dashboardConfigurations.userId }).returning({ id: dashboardConfigurations.id });
        if (!rows.length) return { ok: false as const, error: "conflict" as const };
      }
      return { ok: true as const, workspace: parsed.data, updatedAt: iso(updatedAt) };
    });
    if (result.kind === "unauthenticated") return { ok: false, error: "forbidden" };
    if (result.value.ok) revalidatePath("/");
    return result.value;
  } catch {
    return { ok: false, error: "unavailable" };
  }
}

